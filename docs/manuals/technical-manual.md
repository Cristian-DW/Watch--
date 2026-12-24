# Manual Técnico de Arquitectura, Operación y Despliegue de WATCH

**Versión:** 1.0  
**Fecha:** 2026-12-23  
**Autor:** Cristian Castro  
**Relacionado con:** [ADR-003](../architecture/ADR-003-employability-redirection-and-legacy-isolation.md), [ADR-004](../architecture/ADR-004-hybrid-ranking-and-explainability.md), [ADR-005](../architecture/ADR-005-privacy-and-responsible-ai.md), [results.md](../evaluation/results.md) y [references.md](../references.md)

---

## 1. Arquitectura modular de software

WATCH adopta el estilo arquitectónico de **monolito modular** (Richards & Ford, 2020) sobre **SAP Cloud Application Programming Model (CAP) v9** (SAP SE, 2025a) y **SAP UI5**, exponiendo un único servicio OData v4 (`/api`) para simplificar los *bindings* del cliente y reducir el consumo de memoria en entornos gratuitos de nube (SAP SE, 2025b).

```mermaid
flowchart TD
  subgraph Client["Capa de presentación — SAP UI5 (app/watches)"]
    WL["WatchList & WatchDetail"]
    PR["ProfileResume & ImportResumeDialog"]
    IS["InterviewSimulator (STAR)"]
    MD["MentorDashboard"]
    APIJS["model/api.js (CSRF-safe)"]
  end

  subgraph Service["Capa de servicio — SAP CAP (/api)"]
    GW["WatchService (watch-service.cds / .js)\n@restrict multiusuario"]
    M1["srv/monitoring\n(engine, scheduler, providers, url-validator, link-verifier, deduplicator)"]
    M2["srv/profile\n(profile-service)"]
    M3["srv/resume\n(resume-parser, resume-analyzer, resume-service)"]
    M4["srv/interviews\n(question-bank, interview-engine, interview-service)"]
    M5["srv/mentor\n(mentor-engine, mentor-service)"]
    AI["srv/ai\n(hybrid-ranker, embeddings, skills-taxonomy, guardrails, llm-adapter)"]
  end

  subgraph Data["Capa de persistencia dual"]
    DB["SQLite (dev/test) | SAP HANA Cloud HDI (prod)"]
  end

  subgraph External["Fuentes externas opcionales"]
    APIS["Jobicy · Remotive · Arbeitnow\n(+ opcionales JSearch / SerpApi)"]
  end

  WL --> APIJS
  PR --> APIJS
  IS --> APIJS
  MD --> APIJS
  APIJS --> GW
  GW --> M1
  GW --> M2
  GW --> M3
  GW --> M4
  GW --> M5
  M1 --> AI
  M3 --> AI
  M4 --> AI
  M5 --> AI
  M1 --> APIS
  M1 --> DB
  M2 --> DB
  M3 --> DB
  M4 --> DB
  M5 --> DB
  AI --> DB
```

*Figura 1.* Arquitectura modular de WATCH sobre SAP CAP v9 y SAP UI5.

---

## 2. Modelo de datos CDS de empleabilidad

El modelo persistente combina `db/schema.cds` (entidades base de alertas, vacantes, notificaciones y bitácoras; entidades legacy `Offers` y `PriceSnapshots` aisladas y ocultas en UI) con `db/employability.cds` (perfil, CV, análisis, entrevistas, mentor y caché de embeddings).

```mermaid
erDiagram
  CandidateProfiles ||--o{ ProfileExperiences : "experiences"
  CandidateProfiles ||--o{ ProfileEducations : "educations"
  CandidateProfiles ||--o{ ProfileSkills : "skills"
  CandidateProfiles ||--o{ Resumes : "resumes"
  CandidateProfiles ||--o{ ResumeAnalyses : "resumeAnalyses"
  CandidateProfiles ||--o{ InterviewSessions : "interviewSessions"
  CandidateProfiles ||--o{ CareerRecommendations : "recommendations"
  CandidateProfiles ||--o{ Watches : "profile"
  Watches ||--o{ JobPostings : "jobs"
  Watches ||--o{ Notifications : "notifications"
  Watches ||--o{ WatchRuns : "runs"
  JobPostings ||--o| JobPostings : "isDuplicateOf"
  Resumes ||--o{ ResumeAnalyses : "resume"
  JobPostings ||--o{ ResumeAnalyses : "jobPosting"
  JobPostings ||--o{ InterviewSessions : "jobPosting"
  InterviewSessions ||--o{ InterviewQuestions : "questions"
  JobPostings ||--o{ CareerRecommendations : "jobPosting"
```

*Figura 2.* Diagrama entidad-relación simplificado del dominio de empleabilidad en CDS.

**Tabla 1**

*Entidades principales del modelo de datos, ámbito de aislamiento y estrategia de borrado*

| Entidad | Archivo | Clave / aislamiento | Propósito |
|---|---|---|---|
| `Watches` | `db/schema.cds` | `ID` / `createdBy = $user` | Alertas de empleo configuradas por el candidato. |
| `JobPostings` | `db/schema.cds` | `ID` / `watch.createdBy = $user` | Vacantes reales, `linkStatus`, `canonicalHash` y puntajes explicables. |
| `Notifications` | `db/schema.cds` | `ID` / `createdBy = $user or watch.createdBy = $user` | Alertas in-app de empleo (`NEW_JOB`) y mentor (`MENTOR_ACTION`, `PROFILE_GAP`). |
| `CandidateProfiles` | `db/employability.cds` | `ID` / `ownerId = $user` | Perfil único, consentimiento (`privacyConsentAt`) y `retentionDays` (30–365). |
| `Resumes` / `ResumeAnalyses` | `db/employability.cds` | `ID` / `profile.ownerId = $user` | Versiones de CV en texto (sin binarios), `expiresAt` y brechas frente a vacantes. |
| `InterviewSessions` / `InterviewQuestions` | `db/employability.cds` | `ID` / `profile.ownerId = $user` | Simulaciones escritas, trazabilidad `sourceTrace` y rúbrica STAR (`Decimal(5,2)`). |
| `CareerRecommendations` | `db/employability.cds` | `ID` / `profile.ownerId = $user` | Acciones priorizadas del mentor, `evidenceJson`, `status` y `userNote`. |
| `EmbeddingCache` | `db/employability.cds` | `(contentHash, modelId)` | Caché persistente de vectores 384D para evitar recálculo en CPU. |

*Nota.* El borrado integral bajo demanda (`deleteMyProfileData`) desvincula primero `Watches.profile_ID = null` y luego elimina en cascada `CandidateProfiles` y sus composiciones (Congreso de la República de Colombia, 2012).

---

## 3. Motor híbrido de ranking y `EmbeddingCache`

El motor `srv/ai/hybrid-ranker.js` implementa cuatro configuraciones seleccionables (`BASELINE_B0`, `PROFILE_B1`, `HYBRID_TFIDF`, `HYBRID`) preservando intacto `srv/monitoring/matching.js` como línea base. Los vectores neuronales se calculan con `Xenova/paraphrase-multilingual-MiniLM-L12-v2` vía ONNX Runtime (Hugging Face, 2025a, 2025b), respaldado por un caché de dos niveles y conmutación automática a `TFIDF_FALLBACK`.

```mermaid
flowchart LR
  IN["Vacante + Perfil + Consulta"] --> CS["computeProfileCompleteness\n(QUERY_ONLY | PARTIAL_PROFILE | FULL_PROFILE)"]
  CS --> LEX["S_lex (matching.js)"]
  CS --> SK["S_skills (skills-taxonomy.js)"]
  CS --> PF["S_pref (modalidad, ubicación, seniority)"]
  CS --> PROV{"EMBEDDINGS_PROVIDER"}
  PROV -->|tfidf| TF["TF-IDF ES/EN\n(136.22 MB RSS)"]
  PROV -->|auto / onnx| LRU{"LRU memoria\n(max 500)"}
  LRU -->|hit| VEC["Vector 384D"]
  LRU -->|miss| DBC{"EmbeddingCache\nSQLite / HANA"}
  DBC -->|hit| VEC
  DBC -->|miss| ONNX["ONNX MiniLM-L12-v2\n(757.00 MB RSS)"]
  ONNX -->|error / sin RAM| TF
  ONNX --> VEC
  VEC --> SEM["S_sem (coseno)"]
  TF --> SEM
  LEX --> AGG["Puntaje ponderado + Desempate determinista"]
  SK --> AGG
  PF --> AGG
  SEM --> AGG
  AGG --> EXP["scoreExplanationJson + CAREER_SUPPORT_DISCLAIMER"]
```

*Figura 3.* Flujo del motor híbrido de ranking, caché de dos niveles y respaldo `TFIDF_FALLBACK`.

---

## 4. Pipeline de fuentes reales y calidad de enlaces

En ejecución normal (`development` y `production`), `mock-jobs` permanece **deshabilitado** (`enabled: false`). Todos los resultados provienen de fuentes reales públicas (Jobicy, 2026; Remotive; Arbeitnow) o conectores opcionales por variables de entorno (`serpapi-google-jobs`, `jsearch`). El adaptador `themuse` se conserva deshabilitado por defecto debido al bloqueo anti-bot de Cloudflare observado en vivo durante la Iteración 1.2b.

```mermaid
flowchart LR
  P["Proveedores activos\n(jobicy · remotive · arbeitnow\n+ opcionales serpapi / jsearch)"] --> U["url-validator.js\n(rechaza homepages y búsquedas)"]
  U --> L["link-verifier.js\n(HTTP 404/410/HTML cerrado -> EXPIRED;\n401/403/429 -> UNVERIFIED)"]
  L --> E["job-enricher.js\n(workMode, seniority, skills-taxonomy)"]
  E --> D["deduplicator.js\n(SHA-256 canonicalHash\naislado por createdBy)"]
  D --> R["hybrid-ranker.js\n(puntajes + explicación)"]
  R --> DB["JobPostings + Notifications"]
```

*Figura 4.* Pipeline de ingestión, validación de vigencia y deduplicación aislada por usuario.

---

## 5. Flujo de privacidad, seguridad e IA responsable

En alineación con la Ley Estatutaria 1581 de 2012 (Congreso de la República de Colombia, 2012), el marco NIST AI RMF 1.0 (National Institute of Standards and Technology, 2023) y OWASP API1:2023 BOLA (Open Worldwide Application Security Project, 2023), toda entrada textual y toda invocación opcional de modelos pasa por compuertas estrictas.

```mermaid
sequenceDiagram
  actor U as "Usuario autenticado (WatchUser)"
  participant UI as "SAP UI5 (api.js)"
  participant API as "WatchService (/api)"
  participant G as "guardrails.js"
  participant LLM as "llm-adapter.js"
  participant DB as "SQLite / HANA Cloud"

  U->>UI: "Sube CV / envía respuesta / actualiza perfil"
  UI->>API: "HTTP + token CSRF"
  API->>API: "Valida @restrict (ownerId = $user)"
  API->>G: "findForbiddenSensitiveKeys + sanitizeSensitiveText"
  G-->>API: "Texto saneado + advertencias no bloqueantes"
  alt "AI_LLM_PROVIDER = none o sin consentimiento"
    API->>API: "Motor local determinista (RULES_LOCAL)"
  else "LLM autorizado + privacyConsentAt != null"
    API->>LLM: "anonymizePayload (enmascara email, tel, URL)"
    LLM-->>API: "JSON validado o fallback local ante error/timeout"
  end
  API->>DB: "Persiste solo datos minimizados + sourceTrace + disclaimer"
  API-->>UI: "Respuesta explicable"
```

*Figura 5.* Secuencia de control de acceso, saneamiento de datos sensibles y gobernanza de LLM opcional.

---

## 6. Guía de despliegue

### 6.1 Ejecución local sobre SQLite (`\$0`)

1. Requisitos: Node.js ≥ 22 (`v22.19.0` verificado), `@sap/cds-dk`.
2. Comandos:
   ```bash
   npm install
   npm run dev
   ```
3. URLs locales:
   - Aplicación SAP UI5: `http://localhost:4004/watches/webapp/index.html`
   - Metadatos OData v4: `http://localhost:4004/api/$metadata`
   - Diagnóstico de proveedores: `http://localhost:4004/api/providers()`
4. En local, `EMBEDDINGS_PROVIDER=auto` permite cargar `ONNX_MINILM` (si está instalado) con caché persistente en SQLite; también puede forzarse `EMBEDDINGS_PROVIDER=tfidf`.

### 6.2 Despliegue en SAP BTP Trial (`\$0`)

El descriptor `mta.yaml` está optimizado empíricamente con base en PI4 ([results.md](../evaluation/results.md)):

- **`watch-srv`:** `memory: 256M`, `disk-quota: 512M`, `EMBEDDINGS_PROVIDER: tfidf` (`136.22 MB` RSS frente a `757.00 MB` de `ONNX_MINILM`), `AI_LLM_PROVIDER: none`, `cds_watch_legacyProducts_enabled: "false"`.
- **`watch-db`:** `hana` / plan `hdi-shared`.
- **`watch-auth`:** `xsuaa` / plan `application` usando `xs-security.json` (rol `WatchUser`).
- **`watch-destination`:** plan `lite`; **`watch-html5-repo-host`:** plan `app-host`.

Secuencia de empaquetado y despliegue:

```bash
npm run build        # Genera artefactos de producción en gen/
mbt build            # Genera el archivo .mtar en mta_archives/
cf login             # Autenticación en Cloud Foundry Trial
cf deploy mta_archives/watch_0.1.0.mtar
```

*Nota.* Para habilitar `EMBEDDINGS_PROVIDER=onnx` en producción se recomienda un entorno Cloud Foundry o contenedor con **≥ 1 GB de RAM**.

---

## 7. Mantenimiento y solución de problemas frecuentes

**Tabla 2**

*Guía rápida de incidencias operativas conocidas y mitigaciones*

| Incidencia | Causa raíz | Mitigación aplicada / acción recomendada |
|---|---|---|
| `themuse` devuelve HTML `403`/`404` | Protección anti-bot Cloudflare sobre tráfico automatizado | Deshabilitado por defecto en `package.json`; se conserva el adaptador para pruebas de resiliencia PI4. |
| *Out of Memory (OOM)* en SAP BTP Trial | `ONNX_MINILM` consume `757.00 MB` RSS y el contenedor Trial ofrece `256 MB` | Mantener `EMBEDDINGS_PROVIDER: tfidf` en `mta.yaml` (`136.22 MB` RSS). |
| Fallo de conexión a HANA Cloud en Trial | Pausa nocturna automática de instancias HANA Cloud Trial | Reactivar la instancia en SAP BTP Cockpit antes de ejecutar `cf deploy` o demostraciones. |
| Error `403 CSRF token validation failed` en UI5 | Expiración de sesión o ausencia de token en llamadas mutantes | Usar siempre `app/watches/webapp/model/api.js`, que gestiona `x-csrf-token: Fetch` y reintento automático. |
| `remotive` responde `429` o sin resultados | Límite público de ~2 peticiones por minuto | Respetar la frecuencia `DAILY`/`HOURLY` del scheduler y la caché de adaptador. |
| Falta de resultados en sectores no TI | Cobertura limitada de APIs gratuitas en inglés | Configurar opcionalmente `SERPAPI_KEY` o `RAPIDAPI_KEY` en variables de entorno fuera de Git. |

*Nota.* Elaboración propia a partir de observaciones operativas y evidencia experimental de las Fases 1 a 4.

---

## Referencias

*(Lista maestra completa en [docs/references.md](../references.md)).*

Congreso de la República de Colombia. (2012, 17 de octubre). *Ley Estatutaria 1581 de 2012*. https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981

Hugging Face. (2025a). *sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2* [Modelo preentrenado]. https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2

Hugging Face. (2025b). *Transformers.js* [Documentación de software]. https://huggingface.co/docs/transformers.js

Jobicy. (2026). *Jobicy Remote Jobs API (v2)*. https://jobicy.com/api/v2/remote-jobs

National Institute of Standards and Technology. (2023). *Artificial Intelligence Risk Management Framework (AI RMF 1.0)*. https://doi.org/10.6028/NIST.AI.100-1

Open Worldwide Application Security Project. (2023). *API1:2023 Broken Object Level Authorization*. https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/

Richards, M., & Ford, N. (2020). *Fundamentals of software architecture: An engineering approach*. O'Reilly Media.

SAP SE. (2025a). *SAP Cloud Application Programming Model (CAP) — Authorization and access control* (Versión 9). https://cap.cloud.sap/docs/guides/security/authorization

SAP SE. (2025b). *SAP Business Technology Platform (BTP) Trial*. https://help.sap.com/docs/btp
