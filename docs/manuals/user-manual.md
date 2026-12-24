# Manual de Usuario y Guión de Demostración — WATCH

**Versión:** 1.0  
**Fecha:** 2026-12-23  
**Idioma principal:** Español (interfaz bilingüe ES/EN)  
**Aviso de uso responsable:** Las recomendaciones, puntajes y sugerencias de WATCH son apoyo informativo para tu desarrollo profesional; no constituyen decisiones automatizadas de contratación, predicción salarial ni garantías de empleo.

---

## 1. Primeros pasos y navegación

Al abrir WATCH (`http://localhost:4004/watches/webapp/index.html` en local, o la URL del launchpad en SAP BTP Trial), dispones de una barra superior unificada con acceso a los cuatro módulos del MVP:

- **Panel Mentor:** resumen de progreso y plan de acciones priorizadas.
- **Alertas y Empleos:** búsqueda, monitoreo, ranking explicable y seguimiento de postulaciones.
- **Mi Perfil y CV:** perfil profesional, carga/autocompletado de hoja de vida y privacidad.
- **Entrevistas:** simulador de entrevistas escritas con retroalimentación STAR.

---

## 2. Módulo 1: Alertas y Empleos

1. **Crear una alerta sin pegar URLs:** pulsa **Nueva alerta**, escribe parte del cargo (por ejemplo, `SAP`, `analista financiero`, `logística`) para recibir sugerencias automáticas, o elige un paquete rápido en **Starter Packs** filtrado a perfiles laborales.
2. **Ejecutar búsqueda en fuentes reales:** pulsa el botón de sincronización (**Buscar ahora**) para consultar proveedores reales activos (`jobicy`, `remotive`, `arbeitnow` y opcionales configurados).
3. **Comparar modos de ranking:** dentro del detalle de la alerta (`WatchDetail`), selecciona entre **Híbrido (Embeddings)**, **Híbrido TF-IDF**, **Léxico + Perfil (B1)** y **Línea Base Léxica (B0)** para observar cómo se reordenan las vacantes.
4. **Explicabilidad y enlace directo:**
   - Haz clic en el título de una vacante para abrir directamente la página real de la oferta en una pestaña nueva.
   - Pulsa el icono de detalle para ver el desglose de las 4 señales ($S_{\text{lex}}$, $S_{\text{sem}}$, $S_{\text{skills}}$, $S_{\text{pref}}$), competencias coincidentes, brechas y estado de verificación (`ACTIVE` o `UNVERIFIED` si el portal aplica protección anti-bot).
5. **Gestionar postulaciones y vacantes cerradas:** actualiza el estado (`NEW`, `SAVED`, `APPLIED`, `INTERVIEWING`, `OFFER`, `DISCARDED`), agrupa/inspecciona duplicados detectados o pulsa **Reportar vacante cerrada / enlace roto** para ocultarla de tus resultados activos.

---

## 3. Módulo 2: Mi Perfil y Hoja de Vida

1. **Completar tu perfil profesional:** edita titular, resumen, roles objetivo, sector (entre los 5 sectores piloto), seniority, modalidad preferida, ubicaciones, experiencias, educación y habilidades. Observa el indicador de completitud y el modo de ranking (`QUERY_ONLY`, `PARTIAL_PROFILE` o `FULL_PROFILE`).
2. **Subir hoja de vida y autocompletar el perfil:**
   - Pulsa **Subir hoja de vida (autocompletar perfil)**.
   - Elige un archivo `.pdf`, `.docx`, `.txt` o `.md` (máximo **3 MB**) o pega el texto de tu CV.
   - Pulsa **Analizar CV y extraer datos**: verás una **vista previa editable** de los campos extraídos y un **diagnóstico inmediato** con puntaje de calidad (`0–100`), alertas de privacidad (si el CV incluía cédula, edad, dirección exacta, etc.) y recomendaciones accionables.
   - Elige **Combinar sin borrar datos actuales (`MERGE`)** o **Reemplazar perfil actual (`REPLACE`)** y confirma **Guardar CV y diligenciar perfil**.
3. **Analizar tu CV frente a una vacante:** desde el detalle de cualquier vacante pulsa el icono de documento (**Analizar mi CV**). El reporte separa:
   - Competencias coincidentes.
   - Competencias **en tu perfil pero ausentes en el CV** (`PROFILE_SYNC`).
   - Brechas reales (ausentes en ambos).
   - Palabras clave recomendadas sin sugerir jamás inventar experiencia.

---

## 4. Módulo 3: Simulador de Entrevistas Escritas (STAR)

> **Alcance explícito:** Este simulador opera **únicamente por texto escrito**. No utiliza audio, video, cámara, evaluación biométrica ni detección de emociones.

1. **Configurar simulación:** ingresa desde el menú **Entrevistas** (práctica libre) o desde cualquier vacante con **Practicar entrevista** (prioriza brechas reales `JOB_GAP:<habilidad>` detectadas en tu análisis de CV). Escoge tipo (`MIXED`, `BEHAVIORAL`, `TECHNICAL`, `ROLE_SPECIFIC`) y cantidad de preguntas (`3–6`).
2. **Responder y recibir evaluación:** redacta tu respuesta aplicando la estructura **STAR** (*Situación*, *Tarea*, *Acción* personal directa y *Resultado* con métricas reales) y pulsa **Enviar respuesta y evaluar**.
3. **Interpretar la rúbrica:** revisa los 4 indicadores (`0–100`): claridad, cobertura de competencias, estructura STAR (badges S/T/A/R) e impacto cuantificable, junto con señales cubiertas, faltantes y consejos de mejora.
4. **Resumen e historial:** pulsa **Finalizar y ver resumen** para obtener el consolidado de la sesión. Puedes retomar, archivar o eliminar sesiones anteriores.

---

## 5. Módulo 4: Panel del Mentor Inteligente

1. **Progreso de empleabilidad:** consulta completitud de perfil, calidad del CV principal, promedio de entrevistas STAR (con dimensión más fuerte y más débil), embudo de postulaciones y top de habilidades faltantes recurrentes.
2. **Actualizar plan:** pulsa **Actualizar plan** para recalcular acciones priorizadas. WATCH **nunca** revive recomendaciones que ya marcaste como completadas o ignoradas y conserva tus notas personales.
3. **Control humano total:** filtra por estado o tipo de acción y utiliza **Aceptar**, **Completar**, **Ignorar**, **Nota**, **Eliminar** o **Ir a la acción** para saltar directamente al módulo correspondiente.

---

## 6. Privacidad y control de datos (Ley 1581 de 2012)

En **Mi Perfil y CV → Privacidad y Control de Datos** puedes:

- Registrar o actualizar tu consentimiento informado (`privacyConsentAt`).
- Ajustar el periodo de retención de tus hojas de vida entre **30 y 365 días** (`retentionDays`).
- Verificar que WATCH **no solicita ni utiliza** atributos sensibles (edad, género, foto, estado civil, religión, salud, estrato, cédula) y emite advertencias si detecta alguno en tu CV o respuesta.
- Ejecutar **Eliminar todos mis datos de perfil** (derecho de supresión): borra en cascada perfil, experiencias, educación, habilidades, CVs, análisis, sesiones de entrevista y recomendaciones, conservando tus alertas de empleo desvinculadas (`profile_ID = null`).

---

## Anexo: Guión de demostración en vivo (10–15 minutos)

**Tabla 1**

*Secuencia recomendada para la demostración en vivo durante la sustentación (2027)*

| Bloque | Duración | Módulo / comando | Qué mostrar y explicar al jurado |
|---|---:|---|---|
| 1. Problema y visión | 1–2 min | `README.md` / `MentorDashboard` | Propósito de empleabilidad, costo `\$0`, aislamiento legacy y aviso de uso responsable (sin promesas ni biometría). |
| 2. Perfil y CV inteligente | 2–3 min | `ProfileResume` → `ImportResumeDialog` | Carga de CV de prueba con un dato sensible (muestra alerta no bloqueante), autocompletado en modo `MERGE` y cambio de `QUERY_ONLY` a `FULL_PROFILE`. |
| 3. Descubrimiento y ranking explicable | 3 min | `WatchList` → `WatchDetail` | Creación sin URL, vacantes reales con estado `ACTIVE`/`UNVERIFIED`, cambio de modo `B0` vs `HYBRID` y apertura del desglose `scoreExplanationJson`. |
| 4. Análisis CV vs. vacante | 1–2 min | `ResumeAnalysisDialog` | Diferencia entre `PROFILE_SYNC` y brecha real, más palabras clave sugeridas con trazabilidad. |
| 5. Entrevista escrita STAR | 2–3 min | `InterviewSimulator` | Pregunta `JOB_GAP`, envío de respuesta sólida con métricas vs. respuesta corta y barras de las 4 dimensiones STAR. |
| 6. Mentor y agencia humana | 1–2 min | `MentorDashboard` | `refreshMentorPlan`, evidencia legible, edición de nota personal e ignorar/completar una acción sin que reaparezca. |
| 7. Rigor académico y cierre | 1–2 min | Terminal: `npm test` + `results.md` | Mostrar **17/17 suites (93/93 tests)**, tabla PI1 (`p_Holm = 0.0078` vs `B0`) y hallazgo RSS PI4 (`136.22 MB` TF-IDF vs `757.00 MB` ONNX en BTP Trial). |

*Nota.* Como respaldo si hay fallos de red externa durante la sustentación, tenga ejecutado previamente `npm run eval` y abiertas las pestañas de [results.md](../evaluation/results.md) y [traceability-matrix.md](../traceability-matrix.md). Para verificar referencias éticas y normativas, véase Congreso de la República de Colombia (2012), National Institute of Standards and Technology (2023) y Organización de las Naciones Unidas para la Educación, la Ciencia y la Cultura (2021) en [docs/references.md](../references.md).
