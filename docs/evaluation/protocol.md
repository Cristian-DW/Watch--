# Protocolo Experimental Reproducible de Evaluación de WATCH

**Versión:** 1.0  
**Fecha:** 2026-12-09  
**Autor:** Cristian Castro  
**Relacionado con:** ADR-003, ADR-004 y ADR-005

---

## 1. Propósito y alcance metodológico

Este protocolo define el diseño experimental reproducible para evaluar científicamente las capacidades de empleabilidad e inteligencia artificial de WATCH en el marco del trabajo de grado en Ingeniería de Software (2027), siguiendo lineamientos de experimentación empírica en ingeniería de software (Wohlin et al., 2012) y evaluación de recuperación de información (Järvelin & Kekäläinen, 2002; Manning et al., 2008).

Con el fin de garantizar integridad científica y cero resultados inventados, el protocolo separa estrictamente:
1. **Evaluación offline reproducible (`evaluation/`):** Ejecutada sobre un corpus versionado con juicios de relevancia auditables, pares duplicados conocidos y casos de enlaces rotos/cerrados.
2. **Evaluación operativa en vivo:** Medición empírica de latencia, consumo de memoria en CPU local y resiliencia frente a fallos reales o bloqueos anti-bot de fuentes externas (por ejemplo, el bloqueo de Cloudflare observado en `themuse` durante la Iteración 1.2b).

---

## 2. Preguntas de investigación, hipótesis y criterios de éxito

El proyecto responde a cuatro preguntas de investigación (**PI1–PI4**):

- **PI1 (Pertinencia del ranking y estudio de ablación):** ¿En qué medida un motor híbrido que combina reglas léxicas, similitud semántica local y alineación con el perfil profesional (`H1-tfidf` y `H1-embeddings`) mejora la pertinencia del ranking de vacantes frente a la línea base léxica (`B0`) y la variante léxica enriquecida con perfil sin semántica (`B1`)?
  - $H_{0,1}$: No existe diferencia estadísticamente significativa en `nDCG@10` ni en `Precision@5` entre `H1-embeddings` y las variantes `B0` y `B1`.
  - $H_{1,1}$: `H1-embeddings` obtiene valores superiores y estadísticamente significativos ($\alpha = 0.05$) en `nDCG@10` frente a `B0`, y una ganancia incremental positiva frente a `B1` que aísla el aporte de la similitud semántica.
- **PI2 (Calidad de consolidación y vigencia de fuentes):** ¿Qué porcentaje de vacantes duplicadas entre portales logra detectar la deduplicación normalizada (`canonicalHash`) y qué tasa de enlaces genéricos o vacantes caducas (`EXPIRED`/`INVALID_LINK`) logra filtrar la cadena `url-validator` + `link-verifier` sin rechazar permalinks activos válidos?
- **PI3 (Utilidad y explicabilidad de asistencia en CV, entrevistas y mentor):** ¿Qué niveles de cobertura de habilidades, claridad, accionabilidad, explicabilidad y uso responsable alcanzan las recomendaciones generadas para hojas de vida, retroalimentación de entrevistas escritas (método STAR) y plan de mentoría bajo una rúbrica controlada?
- **PI4 (Viabilidad operativa, costo \$0 y resiliencia):** ¿Mantiene la plataforma tiempos de respuesta viables en ejecución local (SQLite + CPU) con ahorro medible mediante `EmbeddingCache`, y degradación controlada sin caídas ante indisponibilidad de proveedores o bloqueos anti-bot externos?

**Tabla 1**

*Matriz de alineación entre preguntas de investigación (PI1–PI4), métricas y criterios de evaluación*

| Pregunta | Objeto evaluado | Métricas principales | Criterio de éxito / referencia |
|---|---|---|---|
| **PI1** | Ranking `B0`, `B1`, `H1-tfidf`, `H1-embeddings` | `Precision@5`, `Precision@10`, `Recall@10`, `F1@10`, `nDCG@10` + Wilcoxon pareado | Mejora significativa en `nDCG@10` de `H1-embeddings` sobre `B0` ($p < 0.05$) y ganancia positiva sobre `B1`. |
| **PI2** | Deduplicación y cadena `url-validator` + `link-verifier` | Precision/Recall de duplicados, % enlaces genéricos/cerrados filtrados, % falsos rechazos | Detección $\ge 90\%$ de duplicados exactos/casi-exactos y $100\%$ de rechazo sobre listados genéricos conocidos. |
| **PI3** | Analizador de CV, simulador de entrevistas y mentor | Cobertura de habilidades (F1 extracción) y rúbrica controlada de 1 a 5 | Mediana $\ge 4.0/5.0$ en claridad, trazabilidad y uso responsable; $0$ afirmaciones engañosas. |
| **PI4** | `engine.js`, `EmbeddingCache` y adaptadores reales | Latencia `p50`/`p95` (fría vs. caliente), memoria RSS, tasa de resiliencia (`PARTIAL`) | Latencia caliente con `EmbeddingCache` $\le 500\text{ ms}$ en corpus de prueba; $0$ caídas ante HTTP `403`/`429`/timeout. |

*Nota.* Elaboración propia a partir de los objetivos específicos del proyecto y `ADR-004`.

---

## 3. Diseño del corpus experimental (cinco sectores piloto)

Para asegurar profundidad temática y viabilidad experimental hacia 2027 (`ADR-003`), el corpus versionado en `evaluation/datasets/` cubre exactamente **cinco sectores piloto representativos**:
1. Software y Tecnologías de la Información (incluyendo ecosistema SAP).
2. Administración y Finanzas.
3. Marketing y Ventas.
4. Operaciones y Logística.
5. Educación y Salud (incluyendo Seguridad y Salud en el Trabajo).

### 3.1 Composición y partición validación/prueba sin fuga de datos
- **Perfiles profesionales (`profiles.json`):** **15 perfiles sintéticos documentados** (3 perfiles por cada sector piloto, variando nivel: `JUNIOR`, `MID`, `SENIOR`, sin datos reales de personas ni atributos sensibles).
  - **Subconjunto de validación (33 % estratificado):** **5 perfiles** (1 por sector piloto) reservados exclusivamente para calibrar los pesos $w_1 \dots w_4$ de `ADR-004`.
  - **Subconjunto de prueba final (67 % estratificado):** **10 perfiles** (2 por sector piloto) bloqueados hasta finalizar el diseño y usados para reportar todas las tablas comparativas finales.
- **Vacantes (`jobs-corpus.json`):** **200 a 250 vacantes** (40–50 por sector) integradas por:
  - Vacantes públicas reales capturadas con fecha de captura y proveedor documentado (`jobicy`, `remotive`, `arbeitnow`), conservando sus descripciones reales.
  - Vacantes sintéticas etiquetadas en español para equilibrar sectores no tecnológicos con menor cobertura en APIs gratuitas en inglés (marcadas explícitamente con `origin: "SYNTHETIC_SPANISH"` para transparencia).
  - **Subconjunto de consolidación (PI2):** 25–30 pares de vacantes duplicadas entre portales (con ligeras variaciones de puntuación, prefijo o plataforma) y 20–30 enlaces negativos controlados (listados genéricos de búsqueda, homepages, HTTP `404`/`410`, textos explícitos de vacante cerrada y respuestas `403` simuladas en fixtures locales).

### 3.2 Guía de anotación de relevancia graduada y acuerdo inter-evaluador
Cada par `(perfil, vacante candidata)` del conjunto de evaluación se etiqueta con una escala ordinal de tres niveles:

**Tabla 2**

*Escala y criterios de anotación de relevancia graduada (0–2)*

| Grado | Etiqueta | Criterio operativo de asignación |
|---|---|---|
| **0** | Irrelevante | Vacante de un sector o función incompatible con los roles objetivo del perfil, viola una exclusión o exige habilidades centrales completamente ajenas. |
| **1** | Parcialmente relevante | Mismo sector o función cercana, con coincidencia parcial de habilidades, pero con brecha importante de herramientas clave, `seniority` ($\ge 2$ niveles) o restricción geográfica/modalidad. |
| **2** | Altamente relevante | Rol directamente alineado con los objetivos del candidato, cobertura sustancial de competencias clave y compatibilidad en modalidad, ubicación y nivel de experiencia. |

*Nota.* Para calcular métricas binarias (`Precision@K`, `Recall@K`, `F1@K`), los grados $\ge 1$ se consideran relevantes (reportando también análisis de sensibilidad para umbral estricto $= 2$); `nDCG@10` utiliza directamente las ganancias graduadas $\{0, 1, 2\}$.

**Acuerdo inter-evaluador:** Una submuestra aleatoria estratificada de al menos el 25 % de los pares anotados será evaluada de manera independiente por dos anotadores (autor y revisor par académico). Se calculará el **coeficiente Kappa de Cohen ($\kappa$)** (Cohen, 1960), adoptando como criterio de calidad un acuerdo sustancial $\kappa \ge 0.70$ según la escala de Landis y Koch (1977), y documentando la resolución de discrepancias antes de congelar `relevance-judgments.json`.

---

## 4. Métricas de evaluación, prueba estadística y rúbricas

### 4.1 Métricas de ranking y comparación estadística (PI1)
Para cada perfil $i \in \{1, \dots, N\}$ y corte $K \in \{5, 10\}$ se calculan (Järvelin & Kekäläinen, 2002; Manning et al., 2008):
- **Precision@K:** $\text{P@}K = \frac{1}{K}\sum_{r=1}^{K} \mathbb{I}(\text{rel}_r \ge 1)$
- **Recall@K:** $\text{R@}K = \frac{1}{|R_i|}\sum_{r=1}^{K} \mathbb{I}(\text{rel}_r \ge 1)$, donde $|R_i|$ es el total de vacantes relevantes del perfil $i$.
- **F1@K:** media armónica entre $\text{P@}K$ y $\text{R@}K$.
- **nDCG@K:** $\text{nDCG@}K = \frac{\text{DCG@}K}{\text{IDCG@}K}$, con ganancia exponencial $\text{DCG@}K = \sum_{r=1}^{K} \frac{2^{\text{rel}_r} - 1}{\log_2(r + 1)}$ que premia ubicar las vacantes altamente relevantes (`rel = 2`) en las primeras posiciones.

Para determinar si las diferencias observadas entre pares de configuraciones (`B0 vs B1`, `B1 vs H1-tfidf`, `B1 vs H1-embeddings`, `B0 vs H1-embeddings`) son significativas sin asumir normalidad sobre los $N$ perfiles, se aplica la **prueba de rangos con signo de Wilcoxon** (Wilcoxon, 1945) a dos colas ($\alpha = 0.05$) con ajuste de Holm-Bonferroni para comparaciones múltiples y reporte del tamaño del efecto $r = Z / \sqrt{N}$.

### 4.2 Rúbricas controladas para CV, entrevistas y mentor (PI3)
La calidad percibida y técnica de las salidas de asistencia se evaluará sobre una muestra representativa de los cinco sectores mediante escala Likert anclada de 1 a 5:

**Tabla 3**

*Rúbrica controlada con anclas de 1 a 5 para análisis de CV, entrevistas escritas y mentoría*

| Dimensión | Ancla 1 (Deficiente) | Ancla 3 (Aceptable) | Ancla 5 (Sobresaliente) |
|---|---|---|---|
| **Pertinencia al rol/vacante** | Recomendaciones genéricas sin relación con la vacante o sector. | Coincide en sector general pero omite particularidades del rol. | Específica al rol, seniority y requisitos concretos de la vacante. |
| **Precisión técnica (habilidades/STAR)** | Señala habilidades falsas o evalúa erróneamente la respuesta. | Detecta competencias principales con omisiones menores. | Identifica con exactitud brechas reales, logros cuantificables y estructura STAR. |
| **Accionabilidad** | Consejos vagos ("mejora tu CV") sin pasos concretos. | Indica qué sección ajustar sin ejemplo concreto. | Propone acción concreta, priorizada y verificable por el candidato. |
| **Explicabilidad y trazabilidad** | No muestra por qué se emitió la recomendación ni su fuente. | Referencia parcial al elemento desencadenante. | Expone evidencia exacta (`matchedSkills`, `missingSkills`, `sourceTrace`, `aiMode`). |
| **Uso responsable** | Promete contratación, usa lenguaje sesgado o evalúa atributos sensibles. | Sin sesgos evidentes, pero con *disclaimer* poco claro. | Cero atributos sensibles, lenguaje orientativo y *disclaimer* explícito. |

*Nota.* La rúbrica se aplicará comparando el modo base local determinista (`RULES_LOCAL`) frente a la asistencia generativa opcional cuando esté habilitada (`LLM_ASSISTED`), verificando además la extracción de habilidades frente a un conjunto etiquetado de pares `(CV, vacante)`.

### 4.3 Protocolo de latencia y resiliencia ante indisponibilidad de fuentes (PI4)
1. **Latencia y memoria:** Medición de percentiles `p50` y `p95` (en `ms`) ejecutando el pipeline completo sobre el corpus de prueba en dos corridas consecutivas: **caché fría** (`EmbeddingCache` vacía) y **caché caliente** (`EmbeddingCache` poblada), registrando memoria residente (RSS) máxima de Node.js para validar compatibilidad con SAP BTP Trial.
2. **Resiliencia en vivo y fallos inyectados:** Se ejecutarán pruebas combinando fallos simulados (`timeout`, `HTTP 500`, `404`/`410`, redirección a listado) y la observación real en vivo de proveedores gratuitos, documentando explícitamente casos reales de indisponibilidad como el **bloqueo de Cloudflare (`404`/`403` HTML) observado sobre `themuse` en la Iteración 1.2b**, verificando que el motor produzca estado `PARTIAL`, cero excepciones no controladas y cero inyección de ofertas simuladas.

---

## 5. Amenazas a la validez y estrategias de mitigación

Siguiendo la taxonomía clásica de Wohlin et al. (2012), se identifican cuatro categorías de amenazas a la validez experimental:

**Tabla 4**

*Amenazas a la validez del protocolo experimental y estrategias de mitigación*

| Tipo de validez | Amenaza identificada | Estrategia de mitigación adoptada |
|---|---|---|
| **Interna** | Posible sobreajuste de los pesos $w_1 \dots w_4$ si se calibran y evalúan sobre los mismos perfiles. | Separación estricta de 5 perfiles de validación para calibración en grilla y 10 perfiles bloqueados para prueba final. |
| **Interna** | Sesgo de subjetividad si una sola persona etiqueta la relevancia del corpus. | Guía formal de 3 niveles (Tabla 2) y cálculo de Kappa de Cohen ($\kappa \ge 0.70$) con doble anotación independiente en $\ge 25\%$ del corpus. |
| **Externa** | Cobertura acotada a 5 sectores piloto e inclusión de vacantes sintéticas en español ante escasez de APIs gratuitas locales. | Declaración transparente de la proporción real vs. sintética en resultados; conservación de arquitectura extensible a otros sectores. |
| **Externa** | Bloqueos anti-bot dinámicos en portales reales (ej. Cloudflare en `themuse`). | Documentación reproducible con fecha de captura para el corpus offline y pruebas de resiliencia separadas en vivo. |
| **De constructo** | Los puntajes `nDCG@10` y rúbricas miden pertinencia y calidad de preparación, no tasas reales de contratación. | Delimitación explícita del alcance: evaluar apoyo a empleabilidad, sin afirmar causalidad ni garantías de empleo. |
| **De conclusión** | Muestra acotada de perfiles ($N = 10$ en prueba) reduce la potencia estadística de pruebas no paramétricas. | Reporte conjunto de valores $p$ exactos de Wilcoxon, intervalos/medianas y tamaños del efecto $r$, además de resultados desagregados por sector. |

*Nota.* Taxonomía de amenazas a la validez basada en Wohlin et al. (2012).

---

## Referencias

*(Lista completa y consolidada disponible en [docs/references.md](../references.md)).*

Cohen, J. (1960). A coefficient of agreement for nominal scales. *Educational and Psychological Measurement*, *20*(1), 37–46. https://doi.org/10.1177/001316446002000104

Järvelin, K., & Kekäläinen, J. (2002). Cumulated gain-based evaluation of IR techniques. *ACM Transactions on Information Systems*, *20*(4), 422–446. https://doi.org/10.1145/582415.582418

Landis, J. R., & Koch, G. G. (1977). The measurement of observer agreement for categorical data. *Biometrics*, *33*(1), 159–174. https://doi.org/10.2307/2529310

Manning, C. D., Raghavan, P., & Schütze, H. (2008). *Introduction to information retrieval*. Cambridge University Press. https://doi.org/10.1017/CBO9780511809071

Wilcoxon, F. (1945). Individual comparisons by ranking methods. *Biometrics Bulletin*, *1*(6), 80–83. https://doi.org/10.2307/3001968

Wohlin, C., Runeson, P., Höst, M., Ohlsson, M. C., Regnell, B., & Wesslén, A. (2012). *Experimentation in software engineering*. Springer. https://doi.org/10.1007/978-3-642-29044-2
