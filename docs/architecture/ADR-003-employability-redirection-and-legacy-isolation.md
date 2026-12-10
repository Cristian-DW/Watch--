# ADR-003: Redirección de WATCH hacia Empleabilidad Multisectorial, Aislamiento Legacy, Privacidad Multiusuario y Calidad de Enlaces Laborales

**Estado:** Aceptado  
**Fecha:** 2026-12-08  
**Autor:** Cristian Castro  
**Relacionado con:** ADR-001 (Monolito modular) y ADR-002 (Motor multi-provider)

---

## 1. Contexto y planteamiento del problema

En sus iteraciones iniciales documentadas en ADR-001 y ADR-002, el repositorio WATCH se concibió como un monitor genérico de páginas web que evolucionó hacia dos dominios distintos: monitoreo de vacantes laborales y comparación comercial de precios de productos. Sin embargo, para consolidar el proyecto como trabajo de grado en Ingeniería de Software con horizonte de finalización en 2027, el enfoque dual dispersa el alcance técnico, diluye el valor evaluable ante jurados académicos y mezcla requisitos de comercio electrónico ajenos al problema de investigación.

El problema de investigación delimitado establece que las personas en búsqueda de empleo enfrentan información dispersa, vacantes duplicadas o caducas y ausencia de orientación personalizada para fortalecer su hoja de vida y preparación de entrevistas. Adicionalmente, durante las pruebas manuales locales de la Iteración 1.1 se identificaron dos riesgos técnicos críticos que deben resolverse desde la arquitectura base:

1. **Aislamiento de datos personales:** Al evolucionar hacia perfiles profesionales, hojas de vida y simulaciones de entrevistas, el servicio OData carecía de restricción por propietario (`createdBy`), lo que expondría datos entre usuarios en despliegues multiusuario y contravendría principios de privacidad desde el diseño y control de acceso por objeto (Congreso de la República de Colombia, 2012; Open Worldwide Application Security Project [OWASP], 2023; Parlamento Europeo y Consejo de la Unión Europea, 2016).
2. **Calidad y vigencia de enlaces laborales:** Los proveedores simulados generaban enlaces externos hacia páginas genéricas de búsqueda (por ejemplo, listados filtrados de portales como *elempleo* o *LinkedIn Search*) en lugar de vacantes específicas, y las fuentes reales pueden retornar enlaces caducos, redirecciones a páginas de inicio o publicaciones sin información mínima utilizable (*stale jobs*).

Siguiendo la práctica de registros de decisiones de arquitectura (Nygard, 2011), este documento formaliza la redirección de WATCH hacia una plataforma integral de empleabilidad con inteligencia artificial explicable, el aislamiento no destructivo del código comercial legacy, el modelo de aislamiento por usuario y las reglas de calidad de enlaces laborales.

---

## 2. Decisiones de arquitectura

### 2.1 Redirección del producto visible hacia empleabilidad y cinco sectores piloto

WATCH se reorienta de manera exclusiva a la empleabilidad multisectorial. Aunque el tipo enumerado `WatchCategory` en `db/schema.cds` permanece abierto a múltiples áreas profesionales para preservar extensibilidad arquitectónica, los recursos curados del proyecto (`catalog.js`, futuros `skills-taxonomy.js` y `question-bank.js`, `mock-jobs.js` y el corpus experimental) se delimitan a **cinco sectores piloto representativos** con el fin de garantizar profundidad temática y viabilidad académica hacia 2027:

1. Software y Tecnologías de la Información (incluyendo ecosistema SAP).
2. Administración y Finanzas.
3. Marketing y Ventas.
4. Operaciones y Logística.
5. Educación y Salud (incluyendo Seguridad y Salud en el Trabajo).

### 2.2 Aislamiento no destructivo de la funcionalidad comercial legacy

En lugar de eliminar abruptamente entidades y adaptadores comerciales que aún respaldan pruebas de regresión históricas, se adopta una estrategia de aislamiento progresivo (Richards & Ford, 2020):

- La interfaz de usuario SAP UI5 (`app/watches`) elimina por completo los elementos comerciales (`Offers`, `PriceHistoryDialog`, `kpiBuyNow`, precios objetivo y categorías `PROD_*`) y opera únicamente sobre alertas laborales (`type = 'JOB'`).
- En backend se incorpora la bandera `cds.watch.legacyProducts.enabled` (valor por defecto `false`), que deshabilita los proveedores comerciales (`mercadolibre`, `serpapi-google-shopping`, `mock-shop`) y excluye categorías y *Starter Packs* comerciales de las respuestas por defecto del servicio.
- En desarrollo, pruebas y producción, `mock-jobs` permanece **deshabilitado de forma estricta** (`enabled: false` sin *overrides* por variable de entorno), restringiéndose los datos simulados únicamente a la suite de pruebas (`test/`) y al corpus estático de evaluación (`evaluation/`).
- El producto visible opera 100 % con fuentes laborales reales (`remotive`, `arbeitnow`, `jobicy`, `themuse`, más `serpapi-google-jobs` y `jsearch` mediante credenciales opcionales fuera del repositorio). Cuando ningún proveedor real retorna vacantes vigentes, la interfaz muestra un estado vacío transparente con el diagnóstico real de proveedores, sin inyectar ofertas simuladas.
- Las entidades `Offers` y `PriceSnapshots` se conservan temporalmente en `db/schema.cds` documentadas como legacy fuera de alcance hasta la limpieza final de Fase 4.

**Tabla 1**

*Clasificación de componentes existentes frente a la redirección de WATCH hacia empleabilidad*

| Componente / Capacidad | Estado previo | Clasificación | Decisión arquitectónica adoptada |
|---|---|---|---|
| Monolito modular SAP CAP + UI5 + SQLite/HANA | Operativo (BTP Trial \$0) | Se conserva | Mantiene despliegue sin costo y paridad dev/producción sobre fuentes reales. |
| Scheduler, `WatchRuns` y motor `engine.js` | Operativo | Se adapta | Preserva propietario original en segundo plano, rechaza ofertas simuladas y verifica enlaces reales. |
| Proveedores laborales (`remotive`, `arbeitnow`, `jobicy`, `themuse`, `jsearch`, `serpapi-google-jobs`) | Operativos / Nuevos gratuitos | Se adapta / Se incorpora | Amplían cobertura multisectorial sin API key obligatoria y pasan por validación de vigencia y permalink directo. |
| Proveedor simulado `mock-jobs.js` | Generaba vacantes demo en `[development]` | Se desactiva en la app | Queda `enabled: false` en todos los perfiles de ejecución; uso exclusivo en pruebas automatizadas (`test/`). |
| Matching léxico (`matching.js`) | Operativo | Se conserva (Línea Base B0) | Incorpora equivalencias ES/EN multisectoriales como línea base reproducible frente a B1, H1-tfidf y H1-embeddings. |
| Catálogo, categorías y *Starter Packs* | Sesgado a TI y retail | Se adapta | Cubre los 5 sectores piloto y expone únicamente packs laborales por defecto. |
| Monitoreo comercial (`Offers`, `PriceSnapshots`, `mock-shop`, `PriceHistoryDialog`) | Activo en UI y backend | Se retira de UI / Se aísla | Oculto en UI5 y deshabilitado tras `legacyProducts.enabled = false`. |
| Aislamiento multiusuario (`createdBy`), `url-validator.js` y `link-verifier.js` | Ausente | Se incorpora | Aplicado en `@restrict`, handlers `/api` y verificación HTTP de vigencia desde Fase 1. |

*Nota.* Elaboración propia a partir del inventario técnico del repositorio WATCH (versión 0.1.0).

### 2.3 Servicio único OData v4 (`/api`) y scoping estricto por usuario

Para simplificar los enlaces de datos (*bindings*) entre alertas laborales, vacantes, perfil profesional, análisis de hoja de vida, entrevistas y mentoría en SAP UI5 (SAP SE, 2025a), todas las capacidades de backend se exponen bajo un **único servicio OData v4 en `/api`**, manteniendo la separación interna mediante módulos de dominio en `srv/`.

Respecto al control de acceso por objeto (OWASP, 2023):

- Se aplican anotaciones declarativas `@restrict` en `srv/watch-service.cds` exigiendo el rol `WatchUser` y la condición `createdBy = $user` en `Watches` (y `watch.createdBy = $user` en entidades dependientes como `JobPostings`, `Notifications`, `WatchRuns`, `Offers` y `PriceSnapshots`).
- Cada acción y función personalizada de `srv/watch-service.js` (`checkNow`, `duplicate`, `checkAllNow`, `markAllNotificationsRead`, `insights`, `exportWatches`, `importWatches`, `installPack`) filtra y asigna explícitamente `createdBy = req.user.id`.
- El proceso en segundo plano `scheduler.js` consulta la capa de persistencia sin quedar bloqueado por el contexto HTTP, mientras `engine.js` preserva explícitamente `watch.createdBy` al generar `Notifications` y mantiene la deduplicación acotada al propietario del `Watch` para impedir cualquier fuga de información entre cuentas.

### 2.4 Calidad de fuentes laborales, verificación de vigencia y paridad dev/producción

Para eliminar redirecciones rotas, listados genéricos o vacantes inactivas observadas en pruebas locales y garantizar el mismo comportamiento en desarrollo y producción, se adopta una arquitectura de validación en vivo en tres capas:

1. **Paridad estricta con fuentes reales (Iteración 1.2b):**
   - `mock-jobs.js` queda desactivado permanentemente (`enabled: false`) tanto en desarrollo local como en producción; ningún entorno ejecutable de la aplicación inyecta vacantes simuladas.
   - Se incorporan los proveedores gratuitos multisectoriales sin API key obligatoria **Jobicy** (`https://jobicy.com/api/v2/remote-jobs`) y **The Muse** (`https://www.themuse.com/api/public/jobs`, con `THEMUSE_API_KEY` opcional) junto con **Remotive** y **Arbeitnow**, manteniendo `serpapi-google-jobs` y `jsearch` configurables vía `.env`.
2. **Validador de enlace directo y verificador HTTP de vigencia (`url-validator.js` y `link-verifier.js`, adelantados en Iteración 1.2b):**
   - **Validación estructural:** Descarta páginas de inicio (`/`), listados genéricos de búsqueda (`/ofertas-empleo/?`, `/trabajo-de-...`, `/jobs/search`, `/jobs?q=`, `/search`) y registros sin título o empresa mínima.
   - **Verificación HTTP con *timeout* corto y caché (`link-verifier.js`):** Sigue redirecciones con `timeoutMs = 3500` y caché en memoria (`cacheTtlMinutes = 180`), evalúa los enlaces candidatos en `apply_options` cuando aplica, rechaza redirecciones a home/búsqueda (`INVALID_LINK`), códigos `404`/`410`, vacantes vencidas por fecha (`expiresAt` o antigüedad superior a `maxAgeDays = 60`) y páginas con frases explícitas de cierre (*"vacante cerrada"*, *"no longer accepting applications"*, *"this job has expired"*, *"position has been filled"*), marcándolas como `EXPIRED`.
   - **Manejo honesto de bloqueos anti-bot (`401`/`403`/`429`):** Cuando un portal o proveedor responde con bloqueo anti-bot o límite de tasa, WATCH no evade protecciones ni simula éxito: marca la vacante con URL directa reciente como `UNVERIFIED` (permitiendo la redirección directa real) o reporta el diagnóstico limpio del proveedor sin volcar HTML crudo en `WatchRuns.errors`.
   - **Redirección directa en SAP UI5:** El clic principal sobre toda vacante en `WatchDetail.view.xml` abre directamente la oferta original (`target="_blank"`), manteniendo el diálogo interno `JobPreviewDialog.fragment.xml` como acción secundaria para consultar descripción completa y fecha de verificación (`verifiedAt`).
3. **Reporte manual de vacantes cerradas (planificado en Fase 3):**
   - Habilitación en UI5 de una acción directa para que el usuario reporte manualmente una oferta cerrada o con enlace roto (`EXPIRED`), ocultándola de sus resultados activos mediante el filtro permanente de tabla ya implementado.

**Tabla 2**

*Estados del ciclo de vida de enlaces laborales (`LinkStatus`) y comportamiento esperado en WATCH*

| Estado (`LinkStatus`) | Significado técnico | Visibilidad por defecto | Comportamiento en SAP UI5 |
|---|---|---|---|
| `ACTIVE` | Permalink directo verificado (`HTTP 2xx`) sin redirecciones genéricas ni señales de cierre | Visible | Enlace principal redirige directo a la oferta con insignia verde `Vacante activa verificada`. |
| `UNVERIFIED` | Permalink directo válido bloqueado para verificación automática (`401`/`403`/`429`) | Visible | Enlace principal redirige directo a la oferta indicando honestamente estado sin verificar. |
| `EXPIRED` | Vacante cerrada (`404`/`410`, fecha vencida, texto de cierre o reporte del usuario) | Excluida de activos | Filtrada automáticamente del listado activo; trazable para métricas de calidad. |
| `INVALID_LINK` | Página de inicio, listado genérico de búsqueda, timeout o URL malformada | Rechazada en ingesta | No ingresa al listado activo de vacantes. |
| `SIMULATED` | Estado reservado únicamente a fixtures internos de pruebas unitarias (`test/`) | No permitido en la app | Rechazado por `engine.js` en ejecución real de la aplicación. |

*Nota.* El verificador HTTP (`srv/monitoring/link-verifier.js`), la persistencia de `expiresAt` y `verifiedAt` y el filtrado activo en UI5 operan desde la Iteración 1.2b; la acción de reporte manual ciudadano se completará en la Fase 3.

### 2.5 Lineamientos para Fase 2 y evaluación experimental

Las decisiones de diseño acordadas para las siguientes fases quedan fijadas como restricciones arquitectónicas:

- **Estudio de ablación del ranking:** Se compararán cuatro configuraciones sobre el corpus de los cinco sectores piloto: **B0** (léxico actual), **B1** (léxico + perfil/habilidades/preferencias sin similitud semántica), **H1-tfidf** (híbrido con vectores TF-IDF) y **H1-embeddings** (híbrido con embeddings multilingües locales), calibrando los pesos $w_1 \dots w_4$ en un subconjunto de validación separado del conjunto de prueba final.
- **Persistencia de vectores:** Se añadirá la entidad `EmbeddingCache (contentHash, modelId, vectorJson, updatedAt)` en `db/employability.cds` para evitar recálculos en CPU tras reinicios y ejecuciones repetidas del benchmark.
- **Métricas de calidad de consolidación (PI2 y PI4):** Además del porcentaje de duplicados detectados y la latencia ante fallos de red, el protocolo experimental medirá la tasa de enlaces no directos rechazados y la proporción de vacantes verificadas frente a vacantes caducas o bloqueadas por anti-bot.

---

## 3. Consecuencias y limitaciones conocidas

### Beneficios
- **Coherencia académica y de producto:** El usuario final y los evaluadores interactúan únicamente con una plataforma de empleabilidad en español/inglés, sin ruido comercial.
- **Seguridad y privacidad verificables:** El aislamiento por propietario en dos capas (`@restrict` + handlers) y la preservación del dueño en el scheduler permiten sustentar pruebas automatizadas de no interferencia entre usuarios.
- **Integridad de enlaces:** Se eliminan desde la Iteración 1.2 las redirecciones engañosas hacia buscadores externos en modo demo y se bloquean listados genéricos provenientes de proveedores reales.
- **Viabilidad económica (\$0):** El sistema opera completamente en local sobre SQLite y mantiene descriptor MTA compatible con SAP BTP Trial (SAP SE, 2025b).

### Limitaciones y riesgos aceptados
- **Bloqueos anti-bot de portales externos:** Algunos sitios de empleo impiden peticiones automatizadas (`403`/`429`) o exigen inicio de sesión; por lineamiento ético y técnico, WATCH no implementará evasión de anti-bot y reportará dichos enlaces como `UNVERIFIED`.
- **Cobertura sectorial inicial:** Acotar los datos curados a cinco sectores piloto limita la generalización inmediata a industrias especializadas fuera de esa muestra, amenaza a la validez externa que deberá reportarse en la evaluación final.
- **Entorno de desarrollo local:** El modo `auth: "dummy"` facilita el desarrollo sin credenciales, por lo que las pruebas automatizadas de aislamiento multiusuario se ejecutan explícitamente con estrategia `mocked` (usuarios independientes `alice` y `bob`) replicando el comportamiento de XSUAA en producción.

---

## Referencias

American Psychological Association. (2020). *Publication manual of the American Psychological Association* (7.ª ed.). https://doi.org/10.1037/0000165-000

Congreso de la República de Colombia. (2012, 17 de octubre). *Ley Estatutaria 1581 de 2012, por la cual se dictan disposiciones generales para la protección de datos personales*. Diario Oficial n.º 48.587. https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981

Jobicy. (2026). *Jobicy Remote Jobs API (v2)* [API pública y documentación]. https://jobicy.com/api/v2/remote-jobs

Nygard, M. (2011, 15 de noviembre). *Documenting architecture decisions*. Cognitect Blog. https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions

Open Worldwide Application Security Project. (2023). *OWASP API Security Top 10 — 2023: API1:2023 Broken Object Level Authorization*. https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/

Parlamento Europeo y Consejo de la Unión Europea. (2016, 27 de abril). *Reglamento (UE) 2016/679 relativo a la protección de las personas físicas en lo que respecta al tratamiento de datos personales y a la libre circulación de estos datos (RGPD)*. Diario Oficial de la Unión Europea. https://eur-lex.europa.eu/eli/reg/2016/679/oj

Richards, M., & Ford, N. (2020). *Fundamentals of software architecture: An engineering approach*. O'Reilly Media.

SAP SE. (2025a). *SAP Cloud Application Programming Model (CAP) — Authorization and access control* (Versión 9) [Documentación de software]. https://cap.cloud.sap/docs/guides/security/authorization

SAP SE. (2025b). *SAP Business Technology Platform (BTP) Trial — Cloud Foundry runtime and MTA deployment* [Documentación de software]. https://help.sap.com/docs/btp
