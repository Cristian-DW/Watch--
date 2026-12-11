# ADR-005: Privacidad desde el Diseño, Protección de Datos Personales y Uso Responsable de Inteligencia Artificial

**Estado:** Aceptado  
**Fecha:** 2026-12-09  
**Autor:** Cristian Castro  
**Relacionado con:** ADR-003 (Aislamiento multiusuario y calidad de fuentes) y ADR-004 (Motor híbrido y explicabilidad)

---

## 1. Contexto normativo y ético

La evolución de WATCH hacia una plataforma de mentoría y empleabilidad implica recolectar, analizar y almacenar información sensible de carácter personal y profesional: perfiles de trayectoria, experiencias laborales, formación académica, hojas de vida, respuestas escritas en simulaciones de entrevista y seguimiento de postulaciones. En consecuencia, el diseño del sistema debe responder desde su arquitectura a tres marcos de referencia complementarios:

1. **Marco legal nacional e internacional:** La **Ley Estatutaria 1581 de 2012** (Congreso de la República de Colombia, 2012), que consagra los principios de finalidad, libertad (consentimiento previo e informado), veracidad, transparencia, acceso y circulación restringida, seguridad y confidencialidad; así como los principios de minimización de datos y limitación del plazo de conservación establecidos en el Reglamento General de Protección de Datos (Parlamento Europeo y Consejo de la Unión Europea, 2016).
2. **Gobernanza y gestión de riesgos en IA:** El *Artificial Intelligence Risk Management Framework (AI RMF 1.0)* del National Institute of Standards and Technology (NIST, 2023) y la *Recomendación sobre la Ética de la Inteligencia Artificial* de la Organización de las Naciones Unidas para la Educación, la Ciencia y la Cultura (UNESCO, 2021), que exigen explicabilidad, equidad, supervisión humana (*human oversight*) y prohibición de decisiones automatizadas opacas sobre personas.
3. **Seguridad a nivel de objeto:** La mitigación de fallos *Broken Object Level Authorization (BOLA)* en APIs web (Open Worldwide Application Security Project [OWASP], 2023).

---

## 2. Decisiones de privacidad desde el diseño

### 2.1 Minimización, consentimiento informado, retención y supresión
WATCH aplica las siguientes reglas obligatorias en el dominio de perfil, hoja de vida y entrevistas (`db/employability.cds` y `srv/profile/`):

- **Minimización de datos:** Solo se capturan datos estrictamente necesarios para el análisis de empleabilidad (roles objetivo, habilidades, experiencia en texto estructurado, educación, idiomas, certificaciones, preferencias de ubicación/modalidad y contenido textual de hoja de vida). Quedan fuera del modelo números de identificación nacional, dirección física domiciliaria, archivos binarios no justificados, firma o fotografía personal.
- **Consentimiento explícito verificable (`privacyConsentAt`):** Ninguna hoja de vida ni sesión de entrevista puede persistirse hasta que el usuario registre su aceptación informada mediante marca temporal `privacyConsentAt` en `CandidateProfiles`, con explicación legible de que los datos se utilizan exclusivamente para orientar su búsqueda laboral.
- **Retención configurable (`retentionDays` y `expiresAt`):** Cada perfil define `retentionDays` (valor por defecto `180` días) y cada hoja de vida calcula su fecha `expiresAt`; el sistema soporta depuración periódica de registros expirados.
- **Derecho de supresión bajo demanda:** El usuario dispone de una acción explícita para eliminar de forma definitiva e irreversible su perfil profesional, hojas de vida, análisis de compatibilidad, sesiones de entrevista y recomendaciones generadas, conservando únicamente los registros que decida mantener activos.
- **Aislamiento multiusuario verificado:** Tal como se implementó en la Fase 1 (`ADR-003`), todas las entidades del servicio único `/api` aplican anotaciones `@restrict` (`createdBy = $user`) siguiendo la guía de seguridad de SAP CAP (SAP SE, 2025a), complementadas por validación de propietario en lógica de servicio y deduplicación aislada por cuenta.

**Tabla 1**

*Inventario de datos personales tratados en WATCH, finalidad, retención y mecanismo de supresión*

| Entidad / Recurso | Datos almacenados | Finalidad exclusiva | Retención y control | Mecanismo de supresión |
|---|---|---|---|---|
| `CandidateProfiles` | Titular profesional, resumen, roles objetivo, idiomas, preferencias | Personalizar ranking y mentoría | `privacyConsentAt` + `retentionDays` (default 180 d) | Borrado en cascada bajo demanda (`createdBy = $user`). |
| `ProfileExperiences` / `Educations` / `Skills` | Cargos, organizaciones, logros, títulos, habilidades | Calcular $S_{\text{skills}}$, brechas de CV y entrevistas | Vinculada al ciclo de vida del perfil | Eliminación individual y en cascada con el perfil. |
| `Resumes` | Título, versión, formato y texto plano/estructurado del CV | Análisis comparativo frente a vacantes | `expiresAt` configurable según `retentionDays` | Eliminación de versiones o borrado total inmediato. |
| `ResumeAnalyses` | Puntajes orientativos, habilidades faltantes, sugerencias | Explicar ajuste frente a una vacante | Vinculada a la vigencia del CV / perfil | Eliminación automática al borrar CV o vacante asociada. |
| `InterviewSessions` / `Questions` | Preguntas, respuestas escritas del candidato y rúbrica STAR | Entrenamiento escrito autodirigido | Sin audio/video/biometría; sujeta a `retentionDays` | Eliminación de sesión o borrado integral por el usuario. |
| `CareerRecommendations` | Acciones sugeridas, evidencia, notas y estado (`PENDING`, `ACCEPTED`, `DISMISSED`) | Plan de mejora profesional trazable | Controlada por el usuario | Descarte explícito o borrado con el perfil. |

*Nota.* Elaboración propia alineada con la Ley Estatutaria 1581 de 2012 (Congreso de la República de Colombia, 2012) y el RGPD (Parlamento Europeo y Consejo de la Unión Europea, 2016).

---

## 3. Exclusión estricta de atributos sensibles (`srv/ai/guardrails.js`)

Para prevenir sesgos algorítmicos y discriminación directa o indirecta (NIST, 2023; UNESCO, 2021), WATCH prohíbe capturar, inferir o utilizar atributos protegidos en cualquier etapa de procesamiento. Además, el módulo `srv/ai/guardrails.js` inspecciona textos ingresados en hojas de vida o respuestas escritas antes de su envío a analizadores o prompts opcionales para evitar que atributos accidentales influyan en el cálculo de puntajes.

**Tabla 2**

*Atributos sensibles excluidos del esquema de datos, del motor de ranking y de los prompts de IA*

| Categoría sensible | Atributos explícitamente excluidos | Regla técnica en esquema y pipeline (`guardrails.js`) |
|---|---|---|
| Identidad y demografía | Edad, fecha de nacimiento, género, identidad de género, orientación sexual | Ausentes en CDS; bloqueados de extractores de entidades y prompts. |
| Origen y apariencia | Etnia, raza, nacionalidad como filtro discriminatorio, fotografía, estado civil | Sin almacenamiento de imágenes personales ni campos de estado civil. |
| Creencias y afiliaciones | Religión, convicciones filosóficas, afiliación política o sindical | Filtrados si aparecen incidentalmente en texto libre de CV antes de scoring. |
| Salud y situación social | Condición médica, discapacidad, historial clínico, estrato o barrio residencial | Prohibición absoluta de ingesta; nunca usados para clasificar o descartar. |

*Nota.* El ranking y análisis de WATCH utilizan exclusivamente competencias, trayectoria profesional/académica, idiomas, modalidad de trabajo y ubicación laboral deseada.

---

## 4. Política de uso responsable de IA, trazabilidad y control humano

1. **Asistencia orientativa, nunca decisión automatizada:**  
   WATCH actúa como **mentor personal de apoyo**, no como sistema de selección de personal ni herramienta de predicción laboral. En consecuencia:
   - Queda prohibido presentar porcentajes de compatibilidad (`overallFitScore`, `hybridScore`, puntaje STAR) como garantías de contratación o predictores de salario.
   - Todas las interfaces de ranking, análisis de CV, simulador de entrevistas y mentor muestran un *disclaimer* visible indicando que los resultados son recomendaciones técnicas orientativas y que no reemplazan el criterio humano ni la orientación profesional especializada.
2. **Control humano efectivo:**  
   El candidato puede revisar, aceptar (`ACCEPTED`), marcar como completada (`COMPLETED`), editar notas (`userNote`) o ignorar (`DISMISSED`) cualquier recomendación emitida por el mentor (`CareerRecommendations`), así como ajustar manualmente las habilidades detectadas en su perfil.
3. **Trazabilidad explícita (`aiMode` y `sourceTrace`):**  
   Cada análisis de hoja de vida, retroalimentación de entrevista y recomendación persiste obligatoriamente:
   - `aiMode`: distingue con transparencia si el resultado provino de reglas deterministas locales (`RULES_LOCAL`), modelo híbrido con embeddings locales (`HYBRID_EMBEDDINGS`) o asistencia generativa opcional (`LLM_ASSISTED`).
   - `sourceTrace`: identifica el identificador exacto de regla, plantilla de rúbrica, versión de taxonomía, ID de vacante o modelo utilizado.
4. **Regla estricta de cero envío de datos personales a LLMs externos:**  
   Por defecto el sistema opera con `AI_LLM_PROVIDER=none`, lo que garantiza operación 100 % local sin salida de datos personales ni costos externos. Cualquier activación futura de un proveedor generativo externo requiere simultáneamente: (a) configuración explícita de credenciales por el usuario fuera del repositorio (`.env`), (b) consentimiento expreso adicional en el perfil, y (c) ejecución previa de anonimización/minimización en `guardrails.js` eliminando nombres propios, correos electrónicos y teléfonos del texto enviado.
5. **Restricción de modalidad en entrevistas:**  
   El módulo de entrevistas opera exclusivamente sobre respuestas escritas; audio, video, análisis facial, biometría y detección de emociones quedan excluidos por diseño.

**Tabla 3**

*Controles técnicos de IA responsable en WATCH mapeados al marco NIST AI RMF 1.0 y la UNESCO*

| Principio (NIST / UNESCO) | Control concreto en la arquitectura de WATCH | Evidencia técnica verificable |
|---|---|---|
| Gobernanza y responsabilidad (*Govern*) | Exclusión de usos de alto riesgo (selección automatizada, biometría, predicción salarial) | Alcance acotado y *disclaimers* persistidos en `ResumeAnalyses` y UI5. |
| Mapeo de riesgos (*Map*) | Inventario de sesgos lingüísticos ES/EN, atributos sensibles y fallos de fuentes | `guardrails.js` y estado honesto `UNVERIFIED` ante bloqueos anti-bot. |
| Medición verificable (*Measure*) | Estudio de ablación `B0 / B1 / H1` y métricas reproducibles sin datos inventados | Protocolo `docs/evaluation/protocol.md` y suite automatizada Jest. |
| Mitigación y supervisión humana (*Manage*) | Control de usuario (`ACCEPT`/`DISMISS`/`EDIT`), modo local por defecto y trazabilidad | Campos `aiMode`, `sourceTrace` y política `AI_LLM_PROVIDER=none`. |

*Nota.* Mapeo adaptado de National Institute of Standards and Technology (NIST, 2023) y UNESCO (2021).

---

## 5. Limitaciones conocidas y riesgos de sesgo residual

- **Sesgo de idioma en fuentes y modelos:** Las APIs gratuitas activas (`jobicy`, `remotive`, `arbeitnow`) publican mayoritariamente en inglés, mientras los candidatos en Colombia buscan con frecuencia en español. Aunque `paraphrase-multilingual-MiniLM-L12-v2` (Reimers & Gurevych, 2020) mitiga la brecha bilingüe, persiste posible diferencia de calibración entre pares en español puro y en inglés que será medida en Fase 4.
- **No sustituye asesoría laboral humana:** El análisis de hoja de vida evalúa estructura, cobertura léxica/semántica de habilidades y presencia de logros cuantificables, pero no conoce factores contextuales privados de cada empresa ni dinámicas reales de mercado oculto.

---

## Referencias

*(Lista completa y compartida disponible en [docs/references.md](../references.md)).*

Congreso de la República de Colombia. (2012, 17 de octubre). *Ley Estatutaria 1581 de 2012, por la cual se dictan disposiciones generales para la protección de datos personales*. Diario Oficial n.º 48.587. https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981

National Institute of Standards and Technology. (2023). *Artificial Intelligence Risk Management Framework (AI RMF 1.0)* (NIST AI 100-1). U.S. Department of Commerce. https://doi.org/10.6028/NIST.AI.100-1

Open Worldwide Application Security Project. (2023). *OWASP API Security Top 10 — 2023: API1:2023 Broken Object Level Authorization*. https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/

Organización de las Naciones Unidas para la Educación, la Ciencia y la Cultura. (2021). *Recomendación sobre la ética de la inteligencia artificial*. UNESCO. https://unesdoc.unesco.org/ark:/48223/pf0000381137_spa [VERIFICAR]

Parlamento Europeo y Consejo de la Unión Europea. (2016, 27 de abril). *Reglamento (UE) 2016/679 relativo a la protección de las personas físicas en lo que respecta al tratamiento de datos personales y a la libre circulación de estos datos (RGPD)*. Diario Oficial de la Unión Europea. https://eur-lex.europa.eu/eli/reg/2016/679/oj

Reimers, N., & Gurevych, I. (2020). Making monolingual sentence embeddings multilingual using knowledge distillation. En *Proceedings of the 2020 Conference on Empirical Methods in Natural Language Processing (EMNLP)* (pp. 4512–4525). Association for Computational Linguistics. https://doi.org/10.18653/v1/2020.emnlp-main.365

SAP SE. (2025a). *SAP Cloud Application Programming Model (CAP) — Authorization and access control* (Versión 9) [Documentación de software]. https://cap.cloud.sap/docs/guides/security/authorization
