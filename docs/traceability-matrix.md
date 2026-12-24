# Matriz de Trazabilidad del Trabajo de Grado — WATCH

**Versión:** 1.0  
**Fecha:** 2026-12-23  
**Autor:** Cristian Castro  
**Relacionado con:** [protocol.md](../evaluation/protocol.md), [results.md](../evaluation/results.md), [ADR-003](../architecture/ADR-003-employability-redirection-and-legacy-isolation.md), [ADR-004](../architecture/ADR-004-hybrid-ranking-and-explainability.md), [ADR-005](../architecture/ADR-005-privacy-and-responsible-ai.md) y [references.md](../references.md)

---

## 1. Trazabilidad principal: objetivos, preguntas, implementación y evidencia

El objetivo general —*diseñar e implementar una plataforma inteligente y explicable de empleabilidad que apoye el descubrimiento de vacantes, el fortalecimiento de hojas de vida, la preparación de entrevistas y la recomendación de acciones de desarrollo profesional*— se descompone en ocho objetivos específicos (**OE1–OE8**) verificados mediante **17 suites automatizadas (93 pruebas)** y el benchmark reproducible `npm run eval`.

**Tabla 1**

*Matriz de trazabilidad entre objetivos específicos (OE1–OE8), preguntas de investigación (PI1–PI4), módulos, pruebas y evidencia empírica*

| Objetivo específico | PI | Módulos / archivos principales | Suites Jest | Evidencia / resultado verificado | Estado |
|---|---|---|---|---|---|
| **OE1.** Adaptar WATCH al dominio de empleabilidad aislando el enfoque comercial. | PI2 | `db/schema.cds`, `srv/monitoring/catalog.js`, `srv/monitoring/providers/*`, `url-validator.js`, `link-verifier.js`, `ADR-003` | `watch-service`, `monitoring`, `url-validator`, `link-verifier`, `privacy-and-isolation` | `legacyProducts.enabled = false`, `mock-jobs` desactivado en app; `jobicy`/`remotive`/`arbeitnow` reales verificados; PI2 `F1 = 1.0000` (contratos controlados). | **Cumplido** |
| **OE2.** Diseñar el modelo de perfil, CV, vacantes, postulaciones, entrevistas, mentor y caché de vectores. | PI1, PI4 | `db/employability.cds`, `db/schema.cds`, `srv/profile/profile-service.js` | `employability-schema`, `profile` | Entidades compiladas en SQLite y SAP HANA (`.hdbtable`/`.hdbview`), `EmbeddingCache` con clave compuesta `(contentHash, modelId)` y borrado en cascada. | **Cumplido** |
| **OE3.** Implementar motor híbrido evaluable frente a la línea base actual. | PI1, PI4 | `srv/monitoring/matching.js` (`B0`), `srv/ai/skills-taxonomy.js`, `srv/ai/embeddings.js`, `srv/ai/hybrid-ranker.js`, `WatchDetail` | `matching`, `skills-and-dedup`, `hybrid-ranker` | Ablación real en prueba ($N = 10$): `B0=0.8683`, `B1=0.9068`, `H1-tfidf=0.9322`, `H1-embeddings=0.9244` ($p_{\text{Holm}}=0.0078$ vs `B0`); `P@5` estricto `0.92`. | **Cumplido** |
| **OE4.** Implementar análisis y recomendaciones de mejora de hoja de vida. | PI3 | `srv/resume/resume-parser.js`, `srv/resume/resume-analyzer.js`, `srv/resume/resume-service.js`, `ProfileResume`, `ImportResumeDialog`, `ResumeAnalysisDialog` | `resume-analyzer`, `resume-parser` | Parser in-memory (`.pdf`/`.docx`/`.txt`/`.md` ≤ 3 MB), autocompletado `MERGE`/`REPLACE`, extracción habilidades `F1 = 0.9670` (`R = 1.0000`), PII `2/2`. | **Cumplido** |
| **OE5.** Implementar simulación de entrevistas escritas con retroalimentación estructurada. | PI3 | `srv/interviews/question-bank.js`, `srv/interviews/interview-engine.js`, `srv/interviews/interview-service.js`, `srv/ai/llm-adapter.js`, `InterviewSimulator` | `interview-engine` | 5 sectores piloto, preguntas `JOB_GAP`/`JOB_SKILL`, normalización NFD STAR; separación monotónica (`STRONG=92.47 > MEDIUM=41.88 > WEAK=16.03`). | **Cumplido** |
| **OE6.** Diseñar un mentor de carrera priorizado y explicable con panel de progreso. | PI3 | `srv/mentor/mentor-engine.js`, `srv/mentor/mentor-service.js`, `MentorDashboard` | `mentor-engine` | 6 tipos de recomendación, reconciliación segura por `sourceTrace`, notificaciones `MENTOR_ACTION`/`PROFILE_GAP` sin duplicados; trazabilidad `25/25` (`0` promesas). | **Cumplido** |
| **OE7.** Evaluar desempeño del ranking y utilidad frente a la línea base. | PI1–PI4 | `evaluation/datasets/*`, `evaluation/metrics.js`, `evaluation/run-benchmark.js`, `evaluation/human-review/*`, `docs/evaluation/results.md` | `evaluation-metrics` | Benchmark real reproducible con Wilcoxon exacto + Holm-Bonferroni, análisis de errores y kit humano listo (`PENDING_HUMAN_REVIEW`, 14 ítems + 40 pares). | **Cumplido técnico** *(pares humanos pendientes para defensa 2027)* |
| **OE8.** Garantizar calidad, pruebas, privacidad, control de errores y documentación. | PI4 | `srv/ai/guardrails.js`, `mta.yaml`, `xs-security.json`, `README.md`, `docs/manuals/*`, `docs/architecture/ADR-*` | `privacy-and-isolation`, `notifier`, `packs-and-io` | 17/17 suites Jest (93/93 tests), `cds build --production` y `mbt build` verificados; Ley 1581, RSS `136.22 MB` en `mta.yaml` (`TFIDF_FALLBACK`). | **Cumplido** |

*Nota.* Todos los valores experimentales proceden de la ejecución real registrada en `evaluation/results/benchmark-results.json` (2026-12-21). Véase el detalle metodológico en [results.md](../evaluation/results.md) y los referentes en [references.md](../references.md) (APA, 2020; Cohen, 1960; Holm, 1979; Järvelin & Kekäläinen, 2002; Landis & Koch, 1977; Reimers & Gurevych, 2019, 2020; SAP SE, 2025a, 2025b; Wilcoxon, 1945; Wohlin et al., 2012).

---

## 2. Inventario de suites automatizadas (Jest)

**Tabla 2**

*Cobertura de las 17 suites de pruebas automatizadas del repositorio*

| Suite (`test/`) | Alcance principal verificado | Relación con OE |
|---|---|---|
| `watch-service.test.js` | Validaciones CRUD, estados, duplicación y acciones base de `Watches` en `/api`. | OE1, OE8 |
| `matching.test.js` | Tokenización, sinónimos ES/EN, frases exactas y exclusiones de la línea base `B0`. | OE3 |
| `monitoring.test.js` | Ciclo completo de monitoreo, notificaciones, `WatchRuns`, embudo e `insights()`. | OE1, OE8 |
| `notifier.test.js` | Renderizado HTML escapado y envío opcional SMTP con degradación controlada. | OE8 |
| `packs-and-io.test.js` | Catálogo filtrado, Starter Packs, exportación e importación de alertas. | OE1, OE8 |
| `url-validator.test.js` | Rechazo de homepages y listados genéricos (`elempleo`, `/search`, `/jobs?q=`). | OE1 |
| `link-verifier.test.js` | Vigencia HTTP `404`/`410`, HTML cerrado ES/EN, caché y `403`/`429` como `UNVERIFIED`. | OE1, OE8 |
| `privacy-and-isolation.test.js` | Aislamiento estricto `alice` vs. `bob`, `scheduler.js` y filtrado de simuladas. | OE1, OE8 |
| `employability-schema.test.js` | Persistencia de entidades CDS de empleabilidad, `EmbeddingCache` y borrado en cascada. | OE2, OE8 |
| `profile.test.js` | Perfil único por usuario, normalización de skills, completitud, consentimiento y supresión. | OE2, OE8 |
| `skills-and-dedup.test.js` | Taxonomía en 5 sectores sin colisiones, deduplicación aislada por usuario y `reportClosed`. | OE1, OE3 |
| `hybrid-ranker.test.js` | 4 modos (`B0`, `B1`, `HYBRID_TFIDF`, `HYBRID`), cold start, `EmbeddingCache` y `rerank`. | OE3, OE7 |
| `resume-analyzer.test.js` | Calidad estructural, PII no bloqueante, `PROFILE_SYNC` vs. brecha real y aislamiento OData. | OE4, OE8 |
| `resume-parser.test.js` | Lectura in-memory `.pdf`/`.docx`/`.txt`/`.md`, modos `MERGE`/`REPLACE` y recomendaciones. | OE4, OE8 |
| `interview-engine.test.js` | Banco 5 sectores, `JOB_GAP`, rúbrica STAR, gobernanza `llm-adapter.js` y aislamiento. | OE5, OE8 |
| `mentor-engine.test.js` | 6 tipos de recomendación, reconciliación segura, notificaciones únicas e `insights()`. | OE6, OE8 |
| `evaluation-metrics.test.js` | Fórmulas de `metrics.js`, integridad ética del corpus y `score-human-review.js`. | OE7, OE8 |

*Nota.* Resultado verificado en la Iteración 4.2: **17/17 suites, 93/93 pruebas en verde**.

---

## 3. Lista de verificación de criterios de aceptación

**Tabla 3**

*Estado final frente a los criterios de aceptación del proyecto de grado*

| Criterio de aceptación | Estado | Evidencia en el repositorio |
|---|---|---|
| Enfoque visible exclusivamente de empleabilidad | Cumplido | UI5 con 4 módulos laborales; `legacyProducts.enabled = false` y oculto en interfaz. |
| Encontrar, priorizar y monitorear vacantes reales | Cumplido | `jobicy`, `remotive`, `arbeitnow`, `link-verifier.js`, `deduplicator.js`, `scheduler.js`. |
| Gestionar perfil, hoja de vida y postulaciones | Cumplido | `ProfileResume`, parser in-memory, `JobPostings.applicationStatus`. |
| Recomendaciones explicables de mejora de perfil y CV | Cumplido | `resume-analyzer.js` + `mentor-engine.js` con `evidenceHighlights` y `sourceTrace`. |
| Practicar entrevistas escritas con retroalimentación estructurada | Cumplido | `InterviewSimulator` (solo texto, sin audio/video/biometría) y rúbrica STAR. |
| Ranking híbrido evaluable frente a la línea base | Cumplido | `B0` vs. `B1` vs. `H1-tfidf` vs. `H1-embeddings` ejecutados en `npm run eval`. |
| Funciona localmente con SQLite y costo `\$0` en BTP Trial | Cumplido | SQLite local (`npm run dev`) + `mta.yaml` configurado con `TFIDF_FALLBACK` (`136.22 MB`). |
| Claves y configuraciones externas fuera del repositorio | Cumplido | Sin `.env` ni secretos rastreados en Git; variables documentadas en `README.md`. |
| Pruebas automatizadas para toda la lógica nueva | Cumplido | 17 suites Jest / 93 pruebas en verde. |
| Distinción clara entre implementado, simulado y futuro | Cumplido | Tabla de alcance explícita en `README.md` y estado `PENDING_HUMAN_REVIEW` en `results.md`. |
| Documentación de privacidad, sesgos, ADRs y resultados | Cumplido | `ADR-003` a `ADR-005`, `protocol.md`, `results.md`, manuales y esta matriz en APA 7. |

*Nota.* El único paso pendiente de naturaleza **humana y no automatizable** para la defensa final en 2027 es diligenciar `evaluation/human-review/rubric-template.json` con 2–3 evaluadores independientes y procesar $\kappa$ de Cohen real mediante `score-human-review.js`.
