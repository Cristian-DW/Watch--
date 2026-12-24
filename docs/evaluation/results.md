# Resultados Experimentales Reproducibles de Evaluación de WATCH (PI1–PI4)

**Versión:** 1.0  
**Fecha de ejecución:** 2026-12-21 (`2026-12-22T01:51:47.303Z`)  
**Entorno de ejecución:** Node.js `v22.19.0`, `darwin-arm64`, SQLite en memoria (`EmbeddingCache` real), `ONNX_MINILM` (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`)  
**Comando reproducible:** `npm run eval`  
**Artefactos crudos:** [`evaluation/results/benchmark-results.json`](../../evaluation/results/benchmark-results.json) y [`evaluation/results/ranking-summary.csv`](../../evaluation/results/ranking-summary.csv)  
**Relacionado con:** [protocol.md](protocol.md), [ADR-004](../architecture/ADR-004-hybrid-ranking-and-explainability.md), [ADR-005](../architecture/ADR-005-privacy-and-responsible-ai.md) y [references.md](../references.md)

---

## 1. Resumen ejecutivo

Este informe presenta los resultados empíricos reales obtenidos al ejecutar el protocolo experimental reproducible de WATCH (`PI1`–`PI4`) sobre un corpus versionado de **220 vacantes** (79 reales capturadas desde APIs públicas gratuitas y 141 sintéticas documentadas ES/EN) y **15 perfiles profesionales sintéticos** sin atributos sensibles, distribuidos en los cinco sectores piloto. Ningún número ni evaluación humana fue inventado o simulado: la validación por pares humanos con rúbrica 1–5 y la doble anotación con $\kappa$ de Cohen (Cohen, 1960) se reportan explícitamente en estado `PENDING_HUMAN_REVIEW`, acompañadas de su plantilla ejecutable en `evaluation/human-review/`.

Los hallazgos principales muestran que:

1. **PI1 (Ranking y ablación):** `H1-embeddings` (`ONNX_MINILM`) superó de forma estadísticamente significativa a la línea base léxica `B0` en `nDCG@10` (`0.9244` frente a `0.8683`, $W = 0$, $p_{\text{exact}} = 0.001953$, $p_{\text{Holm}} = 0.007812$, $r = 0.8864$). Sin embargo, la diferencia frente a `B1` (`0.9068`) no alcanzó significación tras corrección de Holm-Bonferroni ($p_{\text{Holm}} = 0.234375$), y `H1-tfidf` obtuvo un promedio ligeramente mayor en `nDCG@10` (`0.9322`) mientras `H1-embeddings` lideró en precisión estricta `P@5` para `rel = 2` (`0.92` frente a `0.90`).
2. **PI2 (Consolidación y enlaces):** El deduplicador `canonicalHash` logró `F1 = 1.0000` sobre los 28 pares etiquetados, y la cadena `url-validator` + `link-verifier` filtró el `100 %` de los enlaces inválidos o cerrados (`15/15`) con `0 %` de falsos rechazos y clasificación honesta de los `3/3` bloqueos anti-bot como `UNVERIFIED`.
3. **PI3 (Auditoría automatizada):** La extracción de habilidades en CV alcanzó `F1 = 0.9670` (`R = 1.0000`), la detección de datos sensibles fue `2/2` (`100 %`), las respuestas escritas STAR se separaron de forma monotónica (`92.47 > 41.88 > 16.03`) y el mentor registró `100 %` de trazabilidad (`25/25`) con `0` promesas de contratación.
4. **PI4 (Latencia, memoria y resiliencia):** La caché persistente `EmbeddingCache` redujo la latencia de `3857.19 ms` (carga fría de modelo + 220 vacantes) a `205.48 ms` (SQLite) y `184.74 ms` (LRU). La huella de memoria RSS pasó de **`136.22 MB`** (TF-IDF) a **`757.00 MB`** (`ONNX_MINILM`), demostrando empíricamente que el modelo neuronal local **excede el techo de `256 MB` de SAP BTP Trial** y justifica mantener `TFIDF_FALLBACK` para despliegues gratuitos en la nube (SAP SE, 2025b).

---

## 2. Composición y procedencia del corpus experimental

El corpus se construyó de manera transparente separando instantáneas públicas reales capturadas el `2026-12-21` y registros sintéticos documentados diseñados para cubrir sectores no tecnológicos, escenarios bilingües ES→EN y *hard negatives* del mismo sector.

**Tabla 1**

*Composición del corpus experimental por sector piloto, procedencia y partición de perfiles*

| Sector piloto | Vacantes totales | `REAL_PUBLIC_SNAPSHOT` (API) | `SYNTHETIC_DOCUMENTED` | Perfiles validación | Perfiles prueba |
|---|---:|---:|---:|---:|---:|
| Software y TI | 67 | 39 | 28 | 1 | 2 |
| Administración y Finanzas | 40 | 12 | 28 | 1 | 2 |
| Marketing y Ventas | 43 | 15 | 28 | 1 | 2 |
| Operaciones y Logística | 33 | 5 | 28 | 1 | 2 |
| Educación y Salud | 37 | 8 | 29 | 1 | 2 |
| **Total** | **220** | **79 (35.9 %)** | **141 (64.1 %)** | **5** | **10** |

*Nota.* Desglose real de proveedores públicos en `REAL_PUBLIC_SNAPSHOT`: `jobicy` ($n = 40$), `arbeitnow` ($n = 26$) y `remotive` ($n = 13$). Los juicios de relevancia (`0`, `1`, `2`) corresponden a la anotación inicial de referencia del autor siguiendo la Tabla 2 de [protocol.md](protocol.md) (`AUTHOR_GOLD_STANDARD_INITIAL`), con doble anotación independiente pendiente.

---

## 3. Resultados PI1: calibración, estudio de ablación y pruebas estadísticas

Siguiendo `ADR-004`, la búsqueda en grilla acotada (`969` combinaciones con paso `0.05`, $w_k \ge 0.05$, $\sum w_k = 1$) se ejecutó **exclusivamente sobre `split: "validation"`** ($N = 5$). Los pesos semilla `(0.25, 0.35, 0.25, 0.15)` obtuvieron `nDCG@10 = 0.8833` en validación; la grilla óptima congelada fue **`(w1 = 0.20, w2 = 0.45, w3 = 0.05, w4 = 0.30)`**, alcanzando `nDCG@10 = 0.9197` en validación (+0.0364).

**Tabla 2**

*Comparativa global del estudio de ablación en el subconjunto de prueba ($N = 10$, pesos congelados)*

| Variante | `P@5` media (med.) | `P@10` media | `R@10` media | `F1@10` media | `nDCG@10` media (med.) | `P@5` estricto (`rel = 2`) | `P@10` estricto (`rel = 2`) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **`BASELINE_B0` (`B0`)** | 0.9200 (1.00) | 0.6700 | 0.6966 | 0.6694 | 0.8683 (0.8842) | 0.7600 | 0.5300 |
| **`PROFILE_B1` (`B1`)** | 0.9800 (1.00) | 0.6900 | 0.7148 | 0.6884 | 0.9068 (0.9170) | 0.8800 | 0.5600 |
| **`HYBRID_TFIDF` (`H1-tfidf`)** | 0.9800 (1.00) | **0.7400** | **0.7524** | **0.7307** | **0.9322** (0.9416) | 0.9000 | **0.5700** |
| **`HYBRID` (`H1-embeddings`)** | **0.9800** (1.00) | 0.7300 | 0.7461 | 0.7230 | 0.9244 (0.9344) | **0.9200** | 0.5600 |

*Nota.* Métricas calculadas conforme a Järvelin y Kekäläinen (2002) y Manning et al. (2008). Para las variantes binarias el umbral estándar es `rel >= 1`; las columnas estrictas evalúan únicamente vacantes altamente relevantes (`rel = 2`). `H1-embeddings` se ejecutó con `ONNX_MINILM` real.

**Tabla 3**

*Pruebas pareadas de rangos con signo de Wilcoxon con ajuste de Holm-Bonferroni ($\alpha = 0.05$)*

| Comparación | Métrica | $n$ (no nulos) | $W$ | $Z$ | $\Delta$ media | $r$ (efecto) | $p$ exacto | $p_{\text{Holm}}$ | Significativo |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| `H1-embeddings` vs `B0` | `nDCG@10` | 10 | 0.0 | +2.8031 | +0.0560 | 0.8864 | 0.001953 | **0.007812** | **Sí** |
| `H1-embeddings` vs `B1` | `nDCG@10` | 7 | 3.0 | +1.8593 | +0.0176 | 0.7028 | 0.078125 | 0.234375 | No |
| `H1-embeddings` vs `H1-tfidf` | `nDCG@10` | 8 | 10.0 | -1.1202 | -0.0078 | 0.3961 | 0.312500 | 0.312500 | No |
| `B1` vs `B0` | `nDCG@10` | 9 | 8.0 | +1.7193 | +0.0384 | 0.5731 | 0.093750 | 0.234375 | No |
| `H1-embeddings` vs `B0` | `P@5` | 3 | 0.0 | +1.7321 | +0.0600 | 1.0000 | 0.250000 | 1.000000 | No |
| `H1-embeddings` vs `B1` | `P@5` | 0 | 0.0 | 0.0000 | 0.0000 | 0.0000 | 1.000000 | 1.000000 | No |
| `H1-embeddings` vs `H1-tfidf` | `P@5` | 0 | 0.0 | 0.0000 | 0.0000 | 0.0000 | 1.000000 | 1.000000 | No |
| `B1` vs `B0` | `P@5` | 3 | 0.0 | +1.7321 | +0.0600 | 1.0000 | 0.250000 | 1.000000 | No |

*Nota.* Valores $p$ bilaterales calculados de forma exacta enumerando $2^n$ asignaciones de signo (Wilcoxon, 1945) y corregidos por el procedimiento secuencial descendente de Holm-Bonferroni (Holm, 1979). El efecto `r = |Z| / sqrt(n)`.

### 3.1 Desglose por sector piloto y comportamiento ante arranque en frío

**Tabla 4**

*Desempeño medio de `nDCG@10` y `P@5` por sector piloto y evaluación de arranque en frío (`H1-embeddings`)*

| Dimensión | `B0` (`nDCG@10` / `P@5`) | `B1` (`nDCG@10` / `P@5`) | `H1-tfidf` (`nDCG@10` / `P@5`) | `H1-embeddings` (`nDCG@10` / `P@5`) |
|---|---:|---:|---:|---:|
| Software y TI | 0.8907 / 1.00 | 0.8760 / 1.00 | 0.9638 / 1.00 | 0.9212 / 1.00 |
| Administración y Finanzas | 0.8842 / 0.90 | 0.9046 / 1.00 | 0.9160 / 1.00 | 0.9175 / 1.00 |
| Marketing y Ventas | 0.7430 / 1.00 | 0.8478 / 1.00 | 0.8577 / 1.00 | 0.8503 / 1.00 |
| Operaciones y Logística | 0.8922 / 0.80 | 0.9667 / 1.00 | 0.9680 / 1.00 | 0.9667 / 1.00 |
| Educación y Salud | 0.9315 / 0.90 | 0.9388 / 0.90 | 0.9554 / 0.90 | 0.9661 / 0.90 |
| **Arranque en frío (`QUERY_ONLY`)** | — | — | — | 0.8439 / 0.90 |
| **Arranque en frío (`PARTIAL_PROFILE`)** | — | — | — | 0.9169 / 0.98 |
| **Arranque en frío (`FULL_PROFILE`)** | — | — | — | 0.9244 / 0.98 |

*Nota.* En la evaluación de arranque en frío se promedió sobre los 10 perfiles de prueba ocultando progresivamente las habilidades (`PARTIAL_PROFILE`) y todo el perfil (`QUERY_ONLY`). Se observa una mejora monótona de `+0.0805` en `nDCG@10` al completar el perfil profesional.

---

## 4. Resultados PI2: consolidación de duplicados y vigencia de enlaces

**Tabla 5**

*Resultados de precisión, recall y F1 en deduplicación cross-fuente y verificación de enlaces (PI2)*

| Subtarea PI2 | Casos evaluados | TP / FP / FN / TN | Precisión | Recall | F1 | Métrica operativa clave |
|---|---:|---|---:|---:|---:|---|
| Deduplicación (`canonicalHash`) | 28 pares | 14 / 0 / 0 / 14 | 1.0000 | 1.0000 | 1.0000 | 0 errores con sufijos legales y ruido |
| Rechazo de enlaces inválidos/cerrados | 26 casos | 15 / 0 / 0 / 11 | 1.0000 | 1.0000 | 1.0000 | Falsos rechazos: 0.00 %; exactitud de estado: 100.00 % |

*Nota.* El verificador se evaluó contra un servidor HTTP local efímero (`127.0.0.1`). Los `6/6` listados genéricos/homepages (`elempleo`, `/jobs?q=`, `/search`, `/`) fueron rechazados como `INVALID_LINK`, y los `3/3` bloqueos anti-bot (`403`, `429`, `401`) se clasificaron honestamente como `UNVERIFIED` manteniendo el acceso directo.

---

## 5. Resultados PI3: auditoría automatizada y validación humana pendiente

**Tabla 6**

*Auditoría reproducible de análisis de CV, entrevistas escritas STAR, mentor y revisión por pares humanos (PI3)*

| Componente | Indicador medido | Resultado real | Estado / cumplimiento |
|---|---|---|---|
| Extracción de habilidades en CV (10 pares) | Precisión / Recall / F1 | 0.9362 / 1.0000 / 0.9670 (`TP=44, FP=3, FN=0`) | Sin omisiones de habilidades esperadas |
| Detección de PII / atributos sensibles | Tasa de alerta | 2 / 2 (`100 %`) | No bloqueante y sin contaminar puntaje |
| Disclaimers en análisis de CV | Cumplimiento | 10 / 10 (`100 %`) | `CAREER_SUPPORT_DISCLAIMER` presente |
| Entrevistas escritas STAR (9 respuestas) | Promedios por nivel (`STRONG` / `MEDIUM` / `WEAK`) | **92.47** / **41.88** / **16.03** | Separación monotónica verificada |
| Mentor de carrera (5 sectores piloto) | Trazabilidad (`sourceTrace` + `evidenceJson`) | 25 / 25 (`100 %`) | `0` promesas de contratación detectadas |
| Revisión por pares humanos (rúbrica 1–5 y $\kappa$) | Ítems preparados / pares doble anotación | 14 ítems / 40 pares estratificados | **`PENDING_HUMAN_REVIEW`** (sin simular) |

*Nota.* La plantilla lista para revisión humana independiente se encuentra en [`evaluation/human-review/rubric-template.json`](../../evaluation/human-review/rubric-template.json) y se procesa con [`score-human-review.js`](../../evaluation/human-review/score-human-review.js) para calcular medianas y $\kappa$ de Cohen una vez se incorporen evaluadores reales.

---

## 6. Resultados PI4: latencia, memoria RSS y resiliencia

**Tabla 7**

*Métricas de rendimiento en CPU, huella de memoria RSS frente a SAP BTP Trial y resiliencia ante fallos (PI4)*

| Dimensión PI4 | Escenario medido | Valor obtenido | Referencia / criterio |
|---|---|---|---|
| Latencia fría (`ONNX_MINILM`, carga + 220 vacantes) | Primera corrida | 3857.19 ms | Incluye inicialización del modelo |
| Latencia caliente (`EmbeddingCache` SQLite, 232 vectores) | Media / `p50` / `p95` | 205.48 / 204.70 / 208.76 ms | $\le 500$ ms (cumple) |
| Latencia caliente (LRU en memoria) | Media / `p50` / `p95` | 184.74 / 184.92 / 185.40 ms | $\le 500$ ms (cumple) |
| Memoria RSS (solo `TFIDF_FALLBACK` / pre-ONNX) | Proceso Node.js | **136.22 MB** | **Cabe en 256 MB (SAP BTP Trial)** |
| Memoria RSS (`ONNX_MINILM` cargado) | Proceso Node.js | **757.00 MB** (`+620.78 MB`) | **Excede 256 MB (SAP BTP Trial)** |
| Heap V8 usado tras carga ONNX | Proceso Node.js | 350.08 MB | Memoria nativa ONNX adicional en RSS |
| Resiliencia escenario 1 (`ok` + `timeout` + `500` + `403`) | `engine.runWatch` | Estado `PARTIAL` (`1/1` hallada, `0` caídas) | Sin inyección de simuladas |
| Resiliencia escenario 2 (todos los proveedores fallando) | `engine.runWatch` | Estado `FAILED` (`0/0` halladas, `0` caídas) | Degradación controlada |

*Nota.* El delta de memoria RSS (`+620.78 MB`) demuestra que `ONNX_MINILM` (Reimers & Gurevych, 2020; Hugging Face, 2025a, 2025b) es viable en ejecución local (SQLite + CPU), pero **no debe forzarse en el contenedor de `256 MB` de SAP BTP Trial** (SAP SE, 2025b), donde corresponde activar `EMBEDDINGS_PROVIDER=tfidf` o permitir el respaldo automático `TFIDF_FALLBACK`.

---

## 7. Análisis de errores reales, limitaciones y amenazas a la validez

### 7.1 Casos concretos de mejora de `H1-embeddings` frente a `B0`

1. **Perfil `p-ms-test-2` (`MARKETING_SALES`, consulta `"contenido redes analitica"`):** `nDCG@10` subió de `0.5418` (`B0`) a **`0.7559`** (`+0.2141`). `B0` degradó ofertas altamente relevantes como `syn-ms-19` (`rel = 2`, puntaje léxico `0.3333`) porque no contenían exactamente todos los tokens de la consulta, mientras `HYBRID` las recuperó al top-5 con puntaje `0.7402`.
2. **Perfil `p-ol-test-1` (`OPERATIONS_LOGISTICS`, consulta `"mejora continua lean calidad"`):** `nDCG@10` subió de `0.8541` (`B0`) a **`0.9659`** (`+0.1118`). `B0` ubicó en la posición 2 una vacante de otro sector (`syn-eh-19`, `rel = 0`, `s = 0.5000`) por coincidencia parcial de palabras, mientras `H1-embeddings` colocó cinco vacantes `rel = 2` de `OPERATIONS_LOGISTICS` en las cinco primeras posiciones (`P@5` estricto `1.00`).

### 7.2 Casos de error y empates por debajo observados

1. **Falso positivo semántico en `p-eh-test-2` (`EDUCATION_HEALTH`, `"docente tutor virtual"`):** `HYBRID` mejoró a `B0` (`0.9366` frente a `0.8787`), pero ubicó en el puesto 4 a `syn-eh-03` (*Especialista en Virtualización de Cursos*, `rel = 0`, `s = 0.8235`). La similitud semántica entre diseño instruccional y docencia virtual fue alta (`sSem = 0.8115`) y se sumó a `sPref = 1.0`, evidenciando que los embeddings generales no distinguen siempre roles adyacentes dentro del mismo sector educativo.
2. **Ventaja de `H1-tfidf` sobre `H1-embeddings` en `p-sw-test-1` (`SOFTWARE_IT`, `"desarrollador backend"`):** `HYBRID_TFIDF` alcanzó `nDCG@10 = 0.9901` (`P@10 = 1.00`), mientras `HYBRID` (`ONNX_MINILM`) obtuvo `0.9102` (`P@10 = 0.90`). Dos factores explican esta brecha: (a) la calibración en validación redujo el peso de habilidades a $w_3 = 0.05$ y elevó $w_2 = 0.45$, y (b) en dominios técnicos con vocabulario compartido (`Node.js`, `TypeScript`, `REST API`, `Docker`), TF-IDF preserva discriminación léxica más nítida que la representación densa genérica.

### 7.3 Limitaciones conocidas y amenazas a la validez

Siguiendo a Wohlin et al. (2012):

- **Validez de conclusión ($N = 10$):** Aunque `H1-embeddings` superó a `B0` en los 10 perfiles de prueba ($W = 0$, $p_{\text{Holm}} = 0.007812$), la muestra acotada limita la potencia estadística para detectar diferencias pequeñas como `H1-embeddings` vs. `B1` (`p_Holm = 0.234375`) o `H1-embeddings` vs. `H1-tfidf` (`p_Holm = 0.312500`).
- **Validez externa (proporción sintética):** El `64.1 %` de las vacantes del corpus son sintéticas documentadas debido a la escasez de APIs gratuitas abiertas en español para sectores como Educación/Salud y Operaciones/Logística. Los puntajes absolutos altos en PI1 (`> 0.90`) y PI2 (`1.00`) reflejan parcialmente la regularidad del subconjunto controlado y no deben extrapolarse sin cautela a portales ruidosos del mundo real.
- **Validez interna (anotación inicial única):** `relevance-judgments.json` refleja la anotación inicial de referencia del autor; antes de la defensa final de tesis se debe completar la submuestra de 40 pares en `evaluation/human-review/rubric-template.json` con un segundo evaluador independiente y reportar $\kappa$ de Cohen.
- **Validez de constructo:** `nDCG@10` y las rúbricas evalúan pertinencia documental y calidad de preparación, no tasas reales de contratación ni decisiones de selección humana.
- **Calibración del peso $w_3$:** El peso bajo $w_3 = 0.05$ sugiere revisar restricciones de piso mínimo (por ejemplo, $w_3 \ge 0.15$) cuando se amplíe el corpus de validación en iteraciones futuras.

### 7.4 Nota metodológica ante evaluación por jurados

Para la sustentación académica conviene precisar explícitamente dos interpretaciones de los resultados reportados:

1. **Colinealidad del peso $w_3 = 0.05$ y valor real de `skills-taxonomy.js`:** La búsqueda en grilla sobre el subconjunto de validación ($N = 5$) asignó $w_3 = 0.05$ porque la señal de cobertura explícita de habilidades ($S_{\text{skills}}$) comparte varianza (colinealidad) con la similitud semántica ($S_{\text{sem}}$) y la señal léxica ($S_{\text{lex}}$) cuando los títulos y descripciones ya enumeran las competencias clave. Este resultado **no** indica que la taxonomía carezca de aporte: `srv/ai/skills-taxonomy.js` cumple funciones estructurales insustituibles fuera del escalar final de ranking, en particular la explicabilidad legible al candidato (`matchedSkills` y `missingSkills`), la distinción entre brechas de visibilidad (`PROFILE_SYNC`) y brechas reales en el análisis de CV, y la generación de preguntas dirigidas `JOB_GAP` en el simulador de entrevistas.
2. **Alcance real de $F_1 = 1.0000$ en PI2:** Las métricas perfectas obtenidas en deduplicación (28 pares) y verificación de enlaces (26 casos sobre servidor HTTP local efímero) demuestran **cumplimiento determinista de contrato** sobre los patrones explícitamente modelados (sufijos societarios, ruido de género/modalidad, rutas genéricas conocidas, HTTP `404`/`410`/`403`/`429` y textos cerrados ES/EN). No deben interpretarse como garantía de cobertura irrestricta frente a cualquier portal laboral externo del mundo real, donde los cambios de DOM, los bloqueos anti-bot dinámicos y las variantes lingüísticas no previstas pueden generar falsos negativos o estados `UNVERIFIED`.

---

## 8. Protocolo operativo para la revisión por pares humanos (PI3 y $\kappa$ de Cohen)

Con el fin de cerrar la validación humana antes de la sustentación del trabajo de grado (2027) sin inventar ni simular anotaciones, se dispone del paquete reproducible en `evaluation/human-review/`:

1. **Convocatoria de evaluadores:** Seleccionar entre **2 y 3 evaluadores humanos independientes** (por ejemplo, par académico de Ingeniería de Software y docente/asesor de empleabilidad), distintos al autor del repositorio.
2. **Instrucción y calibración previa:** Compartir la Tabla 2 y Tabla 3 de [protocol.md](protocol.md) junto con una copia de [`evaluation/human-review/rubric-template.json`](../../evaluation/human-review/rubric-template.json) (sin mostrar los juicios `authorLabel` al segundo anotador durante la etapa ciega).
3. **Diligenciamiento:**
   - Calificar en escala Likert **1 a 5** los **14 ítems** de salida real (`5` de análisis de CV, `4` de entrevistas escritas STAR y `5` del mentor de carrera) en las cinco dimensiones (`pertinence`, `technicalAccuracy`, `actionability`, `explainability`, `responsibleUse`).
   - Etiquetar de manera independiente (`0`, `1` o `2`) los **40 pares estratificados** (`doubleAnnotationSample`) en `peerReviewerLabel`.
4. **Cálculo auditable de métricas:** Consolidar la plantilla diligenciada y ejecutar:
   ```bash
   node evaluation/human-review/score-human-review.js evaluation/human-review/rubric-template-filled.json
   ```
   El script calcula promedios y medianas por dimensión (criterio objetivo: mediana $\ge 4.0/5.0$) y el coeficiente **Kappa de Cohen ($\kappa$)** (Cohen, 1960) interpretado según Landis y Koch (1977) (criterio objetivo: acuerdo sustancial $\kappa \ge 0.70$).
5. **Resolución de discrepancias e incorporación:** Documentar la adjudicación de desacuerdos de relevancia, actualizar los resultados finales en este informe y conservar el JSON anonimizado como anexo de tesis.

---

## Referencias

*(Lista maestra completa en [docs/references.md](../references.md)).*

Cohen, J. (1960). A coefficient of agreement for nominal scales. *Educational and Psychological Measurement*, *20*(1), 37–46. https://doi.org/10.1177/001316446002000104

Holm, S. (1979). A simple sequentially rejective multiple test procedure. *Scandinavian Journal of Statistics*, *6*(2), 65–70. https://www.jstor.org/stable/4615733

Hugging Face. (2025a). *sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2* [Modelo preentrenado]. Hugging Face Hub. https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2

Hugging Face. (2025b). *Transformers.js: State-of-the-art machine learning for the web and Node.js* [Documentación de software]. https://huggingface.co/docs/transformers.js

Järvelin, K., & Kekäläinen, J. (2002). Cumulated gain-based evaluation of IR techniques. *ACM Transactions on Information Systems*, *20*(4), 422–446. https://doi.org/10.1145/582415.582418

Landis, J. R., & Koch, G. G. (1977). The measurement of observer agreement for categorical data. *Biometrics*, *33*(1), 159–174. https://doi.org/10.2307/2529310

Manning, C. D., Raghavan, P., & Schütze, H. (2008). *Introduction to information retrieval*. Cambridge University Press. https://doi.org/10.1017/CBO9780511809071

Reimers, N., & Gurevych, I. (2019). Sentence-BERT: Sentence embeddings using Siamese BERT-networks. En *Proceedings of the 2019 Conference on Empirical Methods in Natural Language Processing and the 9th International Joint Conference on Natural Language Processing (EMNLP-IJCNLP)* (pp. 3982–3992). Association for Computational Linguistics. https://doi.org/10.18653/v1/D19-1410

Reimers, N., & Gurevych, I. (2020). Making monolingual sentence embeddings multilingual using knowledge distillation. En *Proceedings of the 2020 Conference on Empirical Methods in Natural Language Processing (EMNLP)* (pp. 4512–4525). Association for Computational Linguistics. https://doi.org/10.18653/v1/2020.emnlp-main.365

SAP SE. (2025b). *SAP Business Technology Platform (BTP) Trial — Cloud Foundry runtime and MTA deployment* [Documentación de software]. https://help.sap.com/docs/btp

Wilcoxon, F. (1945). Individual comparisons by ranking methods. *Biometrics Bulletin*, *1*(6), 80–83. https://doi.org/10.2307/3001968

Wohlin, C., Runeson, P., Höst, M., Ohlsson, M. C., Regnell, B., & Wesslén, A. (2012). *Experimentation in software engineering*. Springer. https://doi.org/10.1007/978-3-642-29044-2
