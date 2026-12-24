# WATCH — Plataforma Inteligente de Empleabilidad y Mentor de Carrera

**WATCH** es una plataforma inteligente y explicable de empleabilidad construida como arquitectura de **monolito modular** sobre **SAP CAP v9 (Node.js)**, **SAP UI5**, **OData v4** y **SQLite / SAP HANA Cloud**. Actúa como asistente personal para ayudar a las personas a descubrir vacantes vigentes de múltiples sectores, fortalecer su hoja de vida, practicar entrevistas escritas (método STAR) y ejecutar un plan de mejora profesional trazable.

> **Contexto académico:** Trabajo de grado en Ingeniería de Software (2027), enfoque en inteligencia artificial aplicada y desarrollo de software, diseñado para ejecutarse con **costo \$0** en local (SQLite) y en **SAP BTP Trial** (`256 MB` RAM / `512 MB` disco).

---

## Arquitectura general

```mermaid
flowchart TD
  UI["SAP UI5 Frontend (app/watches)\nES/EN · CSRF-safe api.js"]
  API["SAP CAP OData v4 — Servicio único (/api)\n@restrict por usuario autenticado"]
  MON["srv/monitoring\nProviders reales · url-validator · link-verifier · deduplicator · scheduler"]
  PROF["srv/profile\nPerfil profesional · skills · consentimiento Ley 1581"]
  RES["srv/resume\nParser in-memory (.pdf/.docx/.txt/.md) · analizador CV vs vacante"]
  INT["srv/interviews\nBanco 5 sectores · rúbrica STAR escrita"]
  MNT["srv/mentor\nReconciliación sourceTrace · progreso · notificaciones"]
  AI["srv/ai\nhybrid-ranker · embeddings + EmbeddingCache · skills-taxonomy · guardrails · llm-adapter"]
  DB["SQLite (local/test) | SAP HANA Cloud (BTP Trial)\ndb/schema.cds + db/employability.cds"]
  EXT["Fuentes reales públicas\nJobicy · Remotive · Arbeitnow (+ opcionales JSearch / SerpApi)"]

  UI --> API
  API --> MON
  API --> PROF
  API --> RES
  API --> INT
  API --> MNT
  MON --> AI
  RES --> AI
  INT --> AI
  MNT --> AI
  MON --> EXT
  MON --> DB
  PROF --> DB
  RES --> DB
  INT --> DB
  MNT --> DB
  AI --> DB
```

---

## Los 4 módulos del MVP

1. **Alertas y Empleos (`WatchList` y `WatchDetail`)**
   - Búsqueda y monitoreo sin URL obligatoria mediante autocompletado y Starter Packs filtrados a empleabilidad.
   - Fuentes reales activas verificadas (`jobicy`, `remotive`, `arbeitnow`; opcionales por env vars: `serpapi-google-jobs` y `jsearch`; `themuse` deshabilitado por bloqueo Cloudflare).
   - Validación de enlace directo (`url-validator.js`), verificación de vigencia (`link-verifier.js`), deduplicación cross-fuente aislada por usuario (`canonicalHash`) y acción manual para reportar vacantes cerradas (`reportClosed`).
   - Ranking explicable con selector en vivo entre las 4 configuraciones del estudio de ablación (`BASELINE_B0`, `PROFILE_B1`, `HYBRID_TFIDF`, `HYBRID`) y seguimiento de postulaciones (`NEW`, `SAVED`, `APPLIED`, `INTERVIEWING`, `OFFER`, `DISCARDED`).

2. **Mi Perfil y Hoja de Vida (`ProfileResume`)**
   - Gestión estructurada de perfil, experiencias, educación, habilidades normalizadas y preferencias en los **5 sectores piloto** (Software/TI, Administración/Finanzas, Marketing/Ventas, Operaciones/Logística y Educación/Salud).
   - Importación de CV (`.pdf`, `.docx`, `.txt`, `.md` ≤ 3 MB) en memoria sin almacenar binarios pesados, con vista previa editable y modos `MERGE` / `REPLACE`.
   - Análisis estructural de calidad (`0–100`), recomendaciones inmediatas, generación de CV desde perfil y comparación CV frente a vacante diferenciando habilidades `PROFILE_SYNC` (en perfil pero ausentes en CV) de brechas reales.
   - Control de privacidad Ley 1581 de 2012: consentimiento informado (`privacyConsentAt`), retención configurable (30–365 días), exclusión de atributos sensibles y borrado en cascada bajo demanda.

3. **Simulador de Entrevistas Escritas STAR (`InterviewSimulator`)**
   - Exclusivamente **entrevistas escritas** (sin audio, video, cámara, biometría ni detección emocional).
   - Sesiones ligadas a una vacante (priorizando brechas `JOB_GAP:<skill>` del análisis de CV y competencias `JOB_SKILL:<skill>`) o práctica libre desde el perfil.
   - Evaluación en 4 dimensiones (`clarity`, `competencyCoverage`, `starStructure` con marcadores S/T/A/R normalizados en español/inglés, y `quantifiableImpact`), consejos accionables y resumen consolidado.
   - Adaptador LLM opcional (`srv/ai/llm-adapter.js`) desactivado por defecto (`AI_LLM_PROVIDER=none`) con compuerta dura de privacidad.

4. **Mentor Inteligente de Carrera y Panel de Progreso (`MentorDashboard`)**
   - Cruza señales reales de perfil, CV, vacantes/postulaciones y entrevistas STAR generando los 6 tipos de recomendación (`COMPLETE_PROFILE`, `UPDATE_RESUME`, `LEARN_SKILL`, `APPLY_JOB`, `PRACTICE_INTERVIEW`, `ADJUST_PREFERENCES`) con evidencia legible y `sourceTrace` determinista.
   - Reconciliación segura en `refreshMentorPlan()`: preserva agencia humana (no revive `COMPLETED` ni `DISMISSED`, conserva `userNote` saneado) y limpia pendientes resueltos.
   - Notificaciones in-app deduplicadas (`MENTOR_ACTION` / `PROFILE_GAP`) y panel de progreso (`insights()` + embudo + brechas recurrentes + desempeño STAR).

---

## Alcance explícito del MVP

| Categoría | Elementos |
|---|---|
| **Implementado y verificado** | Descubrimiento con fuentes reales verificadas y deduplicación aislada; perfil profesional y privacidad Ley 1581; parser/analizador de CV; ranking híbrido dual (`ONNX_MINILM` + `TFIDF_FALLBACK` + `EmbeddingCache`); simulador de entrevistas escritas STAR; mentor inteligente y panel de progreso; interfaz UI5 bilingüe ES/EN; 17 suites Jest (93 tests); build de producción y empaquetado MTA (`mta.yaml`). |
| **Simulado (solo en `test/` y `evaluation/`)** | `mock-jobs.js` (deshabilitado en dev y PRD); 141 vacantes sintéticas documentadas ES/EN (`SYNTHETIC_DOCUMENTED`) para equilibrar sectores no tecnológicos en el benchmark; 15 perfiles sintéticos sin PII; servidor HTTP local efímero para PI2 e inyección de fallos para PI4. |
| **Fuera de alcance / Trabajo futuro** | Monitoreo comercial de productos y precios (`legacyProducts.enabled = false`, oculto en UI); audio, video, cámara, biometría o detección de emociones; aplicación móvil nativa; red social o publicación por empresas; garantías de contratación o predicciones salariales; integración obligatoria con LLMs de pago; revisión humana por pares de PI3 (kit listo en `evaluation/human-review/` en estado `PENDING_HUMAN_REVIEW`). |

---

## Resumen de resultados empíricos (PI1–PI4)

Resultados reales ejecutados con `npm run eval` el `2026-12-21` sobre **220 vacantes** (`79` reales públicas + `141` sintéticas documentadas) y **15 perfiles** (`5 validation` + `10 test`). Detalle completo y análisis en [docs/evaluation/results.md](docs/evaluation/results.md).

- **PI1 — Ranking y ablación ($N = 10$, pesos congelados `w1=0.20, w2=0.45, w3=0.05, w4=0.30`):**
  - `BASELINE_B0`: `nDCG@10 = 0.8683`, `P@5 = 0.92`, `P@5 estricto (rel=2) = 0.76`.
  - `PROFILE_B1`: `nDCG@10 = 0.9068`, `P@5 = 0.98`, `P@5 estricto = 0.88`.
  - `HYBRID_TFIDF`: `nDCG@10 = 0.9322`, `P@5 = 0.98`, `P@5 estricto = 0.90`.
  - `HYBRID` (`ONNX_MINILM` real): `nDCG@10 = 0.9244`, `P@5 = 0.98`, **`P@5 estricto = 0.92`**.
  - Wilcoxon exacto pareado `H1-embeddings` vs `B0`: **$W = 0$, $p_{\text{exact}} = 0.001953$, $p_{\text{Holm}} = 0.007812$ (significativo)**, efecto $r = 0.8864$.
  - Arranque en frío (`H1-embeddings`): `QUERY_ONLY = 0.8439` → `PARTIAL_PROFILE = 0.9169` → `FULL_PROFILE = 0.9244`.
- **PI2 — Consolidación y enlaces (contratos controlados):** deduplicación `F1 = 1.0000` (28 pares); rechazo de enlaces inválidos/cerrados `F1 = 1.0000` (26 casos, `0 %` falsos rechazos, `3/3` bloqueos anti-bot clasificados honestamente como `UNVERIFIED`).
- **PI3 — Auditoría automatizada:** extracción de habilidades en CV `F1 = 0.9670` (`R = 1.0000`), detección de PII `2/2` (`100 %`), STAR monotónico (`STRONG = 92.47 > MEDIUM = 41.88 > WEAK = 16.03`), trazabilidad del mentor `25/25` (`0` promesas de contratación). Validación humana: `PENDING_HUMAN_REVIEW` (14 ítems + 40 pares).
- **PI4 — Latencia, memoria RSS y resiliencia:** carga fría `3857.19 ms` → caché SQLite `205.48 ms` media (`p95 = 208.76 ms`) → caché LRU `184.74 ms` media. **Huella RSS:** `TFIDF_FALLBACK = 136.22 MB` (**cabe en 256 MB de SAP BTP Trial**) vs. `ONNX_MINILM = 757.00 MB` (**excede 256 MB**, justificando la arquitectura dual configurada en `mta.yaml`). Resiliencia: escenarios `PARTIAL` y `FAILED` controlados sin caídas.

---

## Instalación y comandos verificados

### Prerrequisitos
- **Node.js** ≥ 22 (probado en `v22.19.0`)
- **@sap/cds-dk** (`npm install -g @sap/cds-dk`)
- Opcional para empaquetado SAP BTP: **Cloud MTA Build Tool (`mbt`)**

### Ejecución local

```bash
npm install
npm run dev     # cds watch -> http://localhost:4004/watches/webapp/index.html
```

### Verificación, evaluación y build

```bash
npm test        # 17 suites Jest, 93 pruebas automatizadas
npm run eval    # Benchmark real PI1-PI4 (ONNX_MINILM + EmbeddingCache SQLite)
npm run build   # cds build --production (artefactos HANA + Node.js)
mbt build       # Empaquetado Multi-Target Application (.mtar) para SAP BTP Trial
```

### Variables de entorno opcionales (fuera de Git)

| Variable | Default | Uso |
|---|---|---|
| `EMBEDDINGS_PROVIDER` | `auto` (local) / `tfidf` (`mta.yaml`) | `auto`, `onnx` o `tfidf` (recomendado `tfidf` en contenedores ≤ 256 MB RAM). |
| `AI_LLM_PROVIDER` | `none` | `none`, `ollama` (local) u `openai-compatible` (requiere consentimiento explícito). |
| `AI_LLM_BASE_URL` / `AI_LLM_MODEL` / `AI_LLM_API_KEY` | — | Credenciales opcionales del proveedor LLM externo o local. |
| `SERPAPI_KEY` | — | Habilita cobertura local opcional vía `serpapi-google-jobs`. |
| `RAPIDAPI_KEY` | — | Habilita cobertura adicional opcional vía `jsearch`. |
| `SMTP_URL` | — | Habilita replicación opcional de notificaciones por correo (`nodemailer`). |

---

## Mapa de documentación

- **Manuales:**
  - [Manual técnico (APA 7 + diagramas Mermaid + despliegue BTP Trial)](docs/manuals/technical-manual.md)
  - [Manual de usuario y guión de demostración (10–15 min)](docs/manuals/user-manual.md)
- **Trazabilidad y referencias:**
  - [Matriz de trazabilidad OE1–OE8 / PI1–PI4 / pruebas / resultados](docs/traceability-matrix.md)
  - [Lista maestra de referencias (APA 7.ª edición)](docs/references.md)
- **Evaluación experimental:**
  - [Protocolo experimental reproducible](docs/evaluation/protocol.md)
  - [Resultados empíricos PI1–PI4 y análisis de errores](docs/evaluation/results.md)
  - [Kit de revisión por pares humanos](evaluation/human-review/rubric-template.json)
- **Decisiones de arquitectura (ADR):**
  - [ADR-001: Monolito modular](docs/architecture/ADR-001-modular-monolith.md)
  - [ADR-002: Motor de monitoreo y búsqueda](docs/architecture/ADR-002-search-monitoring-and-intelligence.md)
  - [ADR-003: Redirección a empleabilidad y aislamiento legacy](docs/architecture/ADR-003-employability-redirection-and-legacy-isolation.md)
  - [ADR-004: Ranking híbrido, ablación y `EmbeddingCache`](docs/architecture/ADR-004-hybrid-ranking-and-explainability.md)
  - [ADR-005: Privacidad (Ley 1581) e IA responsable](docs/architecture/ADR-005-privacy-and-responsible-ai.md)
