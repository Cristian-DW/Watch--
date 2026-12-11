# ADR-004: Motor Híbrido de Ranking de Vacantes, Estudio de Ablación, Caché de Embeddings y Explicabilidad

**Estado:** Aceptado  
**Fecha:** 2026-12-09  
**Autor:** Cristian Castro  
**Relacionado con:** ADR-001 (Monolito modular), ADR-002 (Motor multi-provider), ADR-003 (Redirección a empleabilidad) y ADR-005 (Privacidad e IA responsable)

---

## 1. Contexto y motivación

Durante la Fase 1 (`ADR-003`), WATCH se reorientó exclusivamente hacia la empleabilidad multisectorial operando con fuentes reales verificadas y preservando el motor de coincidencia léxica en `srv/monitoring/matching.js`. Dicho motor actual combina tokenización normalizada, exclusiones (`-termino`), frases exactas (`"..."`), tokens numéricos obligatorios y grupos reducidos de sinónimos ES/EN. Si bien este enfoque constituye una **línea base transparente y reproducible (B0)**, presenta tres limitaciones fundamentales como solución de empleabilidad:

1. **Insensibilidad semántica:** No captura afinidades conceptuales entre descripciones reales de vacantes y perfiles o hojas de vida cuando varían la redacción, el idioma o las herramientas equivalentes (Reimers & Gurevych, 2019).
2. **Desconexión con el perfil profesional:** Evalúa únicamente la consulta de búsqueda $q$ contra el título y etiquetas de la oferta, ignorando las competencias acumuladas del candidato, sus preferencias de modalidad (`REMOTE`, `HYBRID`, `ONSITE`) y su nivel de experiencia (`seniority`).
3. **Ausencia de explicabilidad:** Devuelve un booleano `matched` y un cociente léxico agregado sin desglosar qué habilidades coinciden, qué brechas existen o por qué una vacante ocupa un lugar superior a otra.

Desde la perspectiva académica del trabajo de grado (2027), resulta indispensable evitar presentar heurísticas simples como inteligencia artificial avanzada y demostrar cuantitativamente, mediante un **estudio de ablación controlado**, cuál es la contribución real de cada componente bajo una restricción estricta de costo `\$0` (ejecución local sobre SQLite y CPU, y compatibilidad de despliegue en SAP BTP Trial).

---

## 2. Formulación matemática del estudio de ablación

Para cada par usuario-vacante $(u, j)$, donde el usuario $u$ aporta una consulta $q$ y opcionalmente un perfil/hoja de vida estructurado $p_u$, el sistema computa hasta cuatro señales normalizadas en el intervalo $[0, 1]$:

### 2.1 Señales base normalizadas

1. **Señal léxica ($S_{\text{lex}}(q, j) \in [0, 1]$):**  
   Preserva las reglas exactas de `srv/monitoring/matching.js` (`hits / |terms|` con expansión de sinónimos ES/EN). Si una vacante contiene un término excluido (`-termino`), omite una frase exacta obligatoria o carece de un token numérico exigido, se aplica un veto duro ($S_{\text{lex}} = 0$ y la vacante es descartada). Si la consulta no tiene términos libres tras frases exactas válidas, $S_{\text{lex}} = 1$.

2. **Señal semántica ($S_{\text{sem}}(p_u, j) \in [0, 1]$):**  
   Mide la similitud coseno reescalada al intervalo unitario entre el texto representativo del candidato/consulta $\mathbf{v}_u$ y el texto normalizado de título más descripción de la vacante $\mathbf{v}_j$ (Manning et al., 2008):
   $$S_{\text{sem}}(p_u, j) = \max\!\left(0, \; \frac{\mathbf{v}_u \cdot \mathbf{v}_j}{\|\mathbf{v}_u\|_2 \, \|\mathbf{v}_j\|_2}\right)$$
   Esta señal se implementa sobre dos representaciones vectoriales comparables:
   - **Representación `H1-tfidf`:** vectores dispersos TF-IDF con ponderación sublinear ($1 + \ln \text{tf}$) sobre unigramas/bigramas normalizados y normalización $L_2$ (Manning et al., 2008). Sirve tanto como variante de ablación intermedia como respaldo determinista de baja huella de memoria.
   - **Representación `H1-embeddings`:** embeddings densos de 384 dimensiones calculados localmente en CPU vía ONNX Runtime con `Transformers.js` y el modelo multilingüe `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`, destilado para preservar cercanía semántica entre más de 50 idiomas incluyendo español e inglés (Reimers & Gurevych, 2019, 2020; Hugging Face, 2025a, 2025b).

3. **Señal de cobertura de habilidades ($S_{\text{skills}}(p_u, j) \in [0, 1]$):**  
   Sea $K_u$ el conjunto normalizado de habilidades declaradas en el perfil/CV del usuario y $K_j$ el conjunto de habilidades requeridas extraídas de la vacante mediante la taxonomía controlada de los cinco sectores piloto (`skills-taxonomy.js`). La cobertura se define como:
   $$S_{\text{skills}}(p_u, j) = \begin{cases} \dfrac{|K_u \cap K_j|}{|K_j|} & \text{si } |K_j| > 0 \\ 0.5 & \text{si } |K_j| = 0 \text{ (vacante sin requisitos estructurados detectables)} \end{cases}$$

4. **Señal de preferencias y ajuste operativo ($S_{\text{pref}}(u, j) \in [0, 1]$):**  
   Evalúa tres dimensiones de compatibilidad laboral no dependientes de similitud textual:
   $$S_{\text{pref}}(u, j) = 0.45 \cdot s_{\text{mod}}(u, j) + 0.30 \cdot s_{\text{loc}}(u, j) + 0.25 \cdot s_{\text{sen}}(u, j)$$
   donde:
   - $s_{\text{mod}}(u, j) \in \{0.2, 0.7, 1.0\}$ evalúa compatibilidad entre modalidad preferida (`ANY`, `REMOTE`, `HYBRID`, `ONSITE`) y modalidad inferida de la vacante (`1.0` si coincide o usuario eligió `ANY`; `0.7` si vacante es `REMOTE` y usuario acepta `HYBRID`; `0.2` en incompatibilidad directa).
   - $s_{\text{loc}}(u, j) \in \{0.0, 1.0\}$ reutiliza `matchLocation(u.location, j.location, j.remote)`.
   - $s_{\text{sen}}(u, j)$ mide cercanía ordinal en la escala `INTERN (0) < JUNIOR (1) < MID (2) < SENIOR (3) < LEAD (4) < EXECUTIVE (5)`: vale `1.0` si $|r_u - r_j| = 0$ o no especificado, `0.6` si $|r_u - r_j| = 1$, y `0.2` si $|r_u - r_j| \ge 2$.

### 2.2 Configuraciones del estudio de ablación

Para aislar de forma rigurosa el aporte de los datos del perfil frente al aporte real de la similitud semántica (TF-IDF y embeddings densos), el motor implementa y expone cuatro configuraciones seleccionables:

**Tabla 1**

*Configuraciones del estudio de ablación del motor de ranking de WATCH*

| Variante | Descripción conceptual | Fórmula de puntuación | Señales activas | Propósito en evaluación |
|---|---|---|---|---|
| **B0** | Línea base léxica actual | $S_{B0} = S_{\text{lex}}(q, j)$ | Léxica + filtro ubicación | Referencia histórica del repositorio antes de la evolución IA. |
| **B1** | Léxico + reglas de perfil/preferencias (sin semántica) | $S_{B1} = \alpha_1 S_{\text{lex}} + \alpha_3 S_{\text{skills}} + \alpha_4 S_{\text{pref}}$ | Léxica, Skills, Preferencias ($w_2 = 0$) | Aísla cuánto aporta incorporar perfil y taxonomía sin vectores semánticos. |
| **H1-tfidf** | Híbrido con similitud léxico-vectorial TF-IDF | $S_{H1\text{-tfidf}} = w_1 S_{\text{lex}} + w_2 S_{\text{sem}}^{\text{tfidf}} + w_3 S_{\text{skills}} + w_4 S_{\text{pref}}$ | Todas (vector disperso TF-IDF) | Evalúa similitud estadística clásica y opera como fallback liviano en CPU/RAM limitada. |
| **H1-embeddings** | Híbrido con embeddings multilingües locales ONNX | $S_{H1\text{-emb}} = w_1 S_{\text{lex}} + w_2 S_{\text{sem}}^{\text{emb}} + w_3 S_{\text{skills}} + w_4 S_{\text{pref}}$ | Todas (embeddings 384D MiniLM) | Propuesta principal semántica multilingüe (ES/EN) con costo `\$0`. |

*Nota.* En todas las configuraciones compuestas se cumple $\sum w_k = 1$ con $w_k \ge 0$, y $\alpha_1 + \alpha_3 + \alpha_4 = 1$ (normalizando proporcionalmente los pesos no nulos respecto a la configuración calibrada).

---

## 3. Calibración de pesos, desempate y arranque en frío (*cold start*)

### 3.1 Calibración sin fuga de datos (*data leakage*)
Los pesos $(w_1, w_2, w_3, w_4)$ no se ajustan manualmente sobre el conjunto de prueba final. Se parte de una configuración semilla equilibrada $(w_1 = 0.25, w_2 = 0.35, w_3 = 0.25, w_4 = 0.15)$ y se ejecuta una **búsqueda en grilla acotada** (paso $0.05$, sujeto a $\sum w_k = 1$, $w_k \ge 0.05$) maximizando `nDCG@10` **exclusivamente sobre el subconjunto de validación** (30 %–33 % estratificado de los perfiles del corpus experimental, separado antes de evaluar). Los pesos resultantes se congelan para el subconjunto de prueba final (Wohlin et al., 2012). Para **B1**, $\alpha_1, \alpha_3, \alpha_4$ se derivan renormalizando $(w_1, w_3, w_4)$ sobre $1 - w_2$ (con referencia inicial $\alpha_1 = 0.38, \alpha_3 = 0.39, \alpha_4 = 0.23$) para evitar sobreoptimización asimétrica.

### 3.2 Política de desempate determinista
Cuando dos vacantes obtienen puntajes finales con diferencia $|S_A - S_B| < 10^{-4}$, el ordenamiento aplica secuencialmente cuatro criterios deterministas:
1. Mayor cobertura explícita de habilidades ($S_{\text{skills}}$ descendente).
2. Mejor estado de verificación de enlace (`linkStatus = 'ACTIVE'` por encima de `'UNVERIFIED'`).
3. Fecha de publicación más reciente (`publishedAt` descendente).
4. Orden lexicográfico de `externalId` ascendente, garantizando reproducibilidad idéntica en cada ejecución de benchmark.

### 3.3 Manejo explícito de arranque en frío (*cold start*) y límite de memoria
Un candidato recién registrado suele iniciar búsquedas antes de cargar su hoja de vida o completar habilidades. En lugar de penalizar su puntaje con un cero artificial en $S_{\text{skills}}$, el ranker detecta el nivel de completitud del perfil y redistribuye dinámicamente los pesos:

**Tabla 2**

*Estrategia de redistribución de pesos ante arranque en frío del perfil y respaldo operativo*

| Escenario de perfil | Condición observada | Texto usado para $S_{\text{sem}}$ | Redistribución de pesos | Indicador en explicación |
|---|---|---|---|---|
| **Caso A: Solo consulta** | No existe `CandidateProfiles` ni habilidades ($K_u = \emptyset$) | Consulta $q$ + área de alerta | $w_3 \leftarrow 0$, $w_4 \leftarrow 0$; pesos repartidos proporcionalmente entre $w_1$ y $w_2$ | `coldStartMode: "QUERY_ONLY"` |
| **Caso B: Perfil parcial** | Existen preferencias/resumen, pero $K_u = \emptyset$ | Título objetivo + resumen + consulta $q$ | $w_3 \leftarrow 0$; peso de $w_3$ repartido proporcionalmente entre $w_1, w_2, w_4$ | `coldStartMode: "PARTIAL_PROFILE"` |
| **Caso C: Perfil completo** | Perfil con preferencias y $|K_u| > 0$ (y/o CV cargado) | Resumen + roles + habilidades + último CV | Pesos calibrados completos $(w_1, w_2, w_3, w_4)$ | `coldStartMode: "FULL_PROFILE"` |

*Nota.* Adicionalmente, si `EMBEDDINGS_PROVIDER=tfidf` o si la carga de ONNX falla por restricción de memoria en contenedores de SAP BTP Trial (256–512 MB de RAM; SAP SE, 2025b), el motor conmuta automáticamente a `H1-tfidf` y registra `rankingBackend: "TFIDF_FALLBACK"` sin interrumpir la búsqueda.

---

## 4. Persistencia de vectores (`EmbeddingCache`)

Calcular embeddings en CPU con modelos basados en Transformers toma del orden de decenas de milisegundos por texto; repetir ese cálculo para cientos de vacantes tras reinicios del servidor o múltiples iteraciones del benchmark degradaría la latencia y elevaría el uso de CPU. Por ello se incorpora la entidad `EmbeddingCache` en `db/employability.cds`:

```cds
entity EmbeddingCache {
  key contentHash : String(64);
  key modelId     : String(120);
  dimensions      : Integer;
  vectorJson      : LargeString;
  updatedAt       : Timestamp;
}
```

- **Clave compuesta determinista:** `contentHash` corresponde al resumen `SHA-256` del texto normalizado y recortado; `modelId` identifica la versión exacta del modelo (por ejemplo, `Xenova/paraphrase-multilingual-MiniLM-L12-v2`).
- **Caché de dos niveles:** El módulo `srv/ai/embeddings.js` consulta primero una caché LRU en memoria acotada (máximo 500 vectores para proteger el techo de RAM en BTP Trial) y, ante un fallo de caché (*cache miss*), consulta `EmbeddingCache` en SQLite o SAP HANA Cloud antes de invocar el modelo ONNX.
- **Invalidación limpia:** Cambiar el modelo en configuración modifica `modelId`, evitando colisiones entre espacios vectoriales incompatibles.

---

## 5. Esquema de explicabilidad (`scoreExplanationJson`)

Cada registro persistido en `JobPostings` almacenará los campos escalares comparables (`baselineScore`, `semanticScore`, `profileFitScore`, `hybridScore`) junto con una explicación estructurada en `scoreExplanationJson` consumida directamente por SAP UI5:

**Tabla 3**

*Contrato estructural de `scoreExplanationJson` para trazabilidad y explicabilidad al candidato*

| Campo JSON | Tipo | Descripción y propósito |
|---|---|---|
| `rankingMode` | String | Configuración activa (`B0`, `B1`, `H1_TFIDF`, `H1_EMBEDDINGS`). |
| `rankingBackend` | String | Motor efectivo ejecutado (`LEXICAL`, `TFIDF`, `ONNX_MINILM`, `TFIDF_FALLBACK`). |
| `coldStartMode` | String | Estado de arranque en frío aplicado (`QUERY_ONLY`, `PARTIAL_PROFILE`, `FULL_PROFILE`). |
| `finalScore` | Number | Puntaje compuesto resultante en $[0, 1]$ (mostrado como porcentaje orientativo 0–100 %). |
| `weights` | Object | Pesos efectivos aplicados tras redistribución (`{ w1, w2, w3, w4 }`). |
| `signals` | Object | Valores individuales en $[0, 1]$ de `lexical`, `semantic`, `skills` y `preferences`. |
| `matchedSkills` | Array\<String\> | Habilidades requeridas encontradas tanto en la vacante como en el perfil/CV. |
| `missingSkills` | Array\<String\> | Habilidades identificadas en la vacante ausentes en el perfil/CV (insumo del mentor). |
| `preferenceNotes` | Array\<String\> | Motivos legibles sobre ubicación, modalidad (`REMOTE`/`HYBRID`/`ONSITE`) y `seniority`. |
| `humanSummary` | String | Síntesis comprensible en lenguaje natural generada deterministamente desde la evidencia. |
| `disclaimer` | String | Aviso de apoyo informativo (no constituye predicción ni decisión de contratación). |

*Nota.* El contrato JSON se genera mediante plantillas auditables deterministas sin requerir llamadas a modelos generativos externos.

---

## 6. Consecuencias y riesgos técnicos

### Beneficios
- **Comparabilidad científica directa:** Las cuatro variantes (`B0`, `B1`, `H1-tfidf`, `H1-embeddings`) comparten interfaz y señales normalizadas, permitiendo ejecutar estudios de ablación reproducibles y pruebas estadísticas pareadas.
- **Explicabilidad nativa sin caja negra:** Todo ordenamiento se respalda en la contribución explícita de cada peso, habilidades presentes/faltantes y notas de modalidad/ubicación.
- **Eficiencia operativa:** `EmbeddingCache` elimina recomputación redundante y permite operar localmente con costo `\$0`.

### Riesgos y mitigaciones
- **Consumo de memoria en SAP BTP Trial:** Las dependencias ONNX pueden acercarse al límite de 256–512 MB en contenedores gratuitos. Se mitiga cargando modelos cuantizados bajo demanda, acotando la LRU en memoria y habilitando `TFIDF_FALLBACK` automático.
- **Extracción ruidosa de habilidades en textos no estructurados:** Se acota `skills-taxonomy.js` a los cinco sectores piloto con sinónimos curados ES/EN para priorizar precisión sobre cobertura improvisada.

---

## Referencias

*(Lista completa y compartida disponible en [docs/references.md](../references.md)).*

Hugging Face. (2025a). *sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2* [Modelo preentrenado]. Hugging Face Hub. https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2

Hugging Face. (2025b). *Transformers.js: State-of-the-art machine learning for the web and Node.js* [Documentación de software]. https://huggingface.co/docs/transformers.js

Manning, C. D., Raghavan, P., & Schütze, H. (2008). *Introduction to information retrieval*. Cambridge University Press. https://doi.org/10.1017/CBO9780511809071

Reimers, N., & Gurevych, I. (2019). Sentence-BERT: Sentence embeddings using Siamese BERT-networks. En *Proceedings of the 2019 Conference on Empirical Methods in Natural Language Processing and the 9th International Joint Conference on Natural Language Processing (EMNLP-IJCNLP)* (pp. 3982–3992). Association for Computational Linguistics. https://doi.org/10.18653/v1/D19-1410

Reimers, N., & Gurevych, I. (2020). Making monolingual sentence embeddings multilingual using knowledge distillation. En *Proceedings of the 2020 Conference on Empirical Methods in Natural Language Processing (EMNLP)* (pp. 4512–4525). Association for Computational Linguistics. https://doi.org/10.18653/v1/2020.emnlp-main.365

SAP SE. (2025b). *SAP Business Technology Platform (BTP) Trial — Cloud Foundry runtime and MTA deployment* [Documentación de software]. https://help.sap.com/docs/btp

Wohlin, C., Runeson, P., Höst, M., Ohlsson, M. C., Regnell, B., & Wesslén, A. (2012). *Experimentation in software engineering*. Springer. https://doi.org/10.1007/978-3-642-29044-2
