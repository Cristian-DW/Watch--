# ADR-006: Desacoplamiento Cloud-Agnostic, Migración a PWA Mobile-First y Ecosistema de Crecimiento (v2.0)

- **Estado:** Aceptado
- **Fecha:** 2026-12-27
- **Decisores:** Equipo de arquitectura y desarrollo WATCH (Trabajo de Grado en Ingeniería de Software)
- **Relación con decisiones previas:** Congela y preserva intacta la línea base académica **`v1.0.0-thesis-core`** (Fases 1–4, ADR-003, ADR-004 y ADR-005); inaugura la Fase 5 (`v2.0`).

---

## 1. Contexto

Al cierre de la Fase 4 se completó y validó la versión `v1.0.0-thesis-core` de **WATCH**, con evidencia experimental reproducible sobre las preguntas de investigación PI1–PI4 (17 suites automatizadas, 93 pruebas en verde y *benchmark* ejecutado con `ONNX_MINILM` real y `TFIDF_FALLBACK`). Esa línea base quedó diseñada para ejecutarse sin costo sobre **SAP BTP Trial** con interfaz **SAP UI5**, autenticación **XSUAA** y persistencia **SAP HANA Cloud** (SAP SE, 2025a, 2025b).

Sin embargo, orientar el producto hacia un público general —estudiantes, personas en busca de su primer empleo, profesionales de múltiples sectores y personas en transición de carrera— exige superar tres restricciones estructurales de la versión `v1.0`:

1. **Dependencia de nube y restricciones de cuenta de prueba:** SAP BTP Trial impone pausas nocturnas de HANA Cloud, límites estrictos de memoria (256 MB en Cloud Foundry) y una curva de registro corporativa ajena al usuario final o a evaluadores independientes (SAP SE, 2025b).
2. **Estética y experiencia corporativa (ERP):** SAP UI5 está optimizado para aplicaciones empresariales de escritorio; su lenguaje visual, densidad de controles y terminología técnica (*Watches*, *OData*, *SAP*, *BTP*) generan fricción en navegación móvil y alejan a audiencias no técnicas.
3. **Evolución hacia un ecosistema de crecimiento continuo:** Más allá del monitoreo de vacantes, análisis de CV y simulación de entrevistas, la plataforma necesita un recorrido guiado de incorporación (*onboarding*), orientación profesional adaptada al momento de carrera y módulos extensibles de formación práctica.

Siguiendo la convención de registros de decisión arquitectónica (Nygard, 2011; Richards & Ford, 2020), este documento formaliza la transición hacia **WATCH v2.0** preservando el 100 % de la integridad del núcleo académico evaluado en `v1.0.0-thesis-core`.

---

## 2. Decisiones arquitectónicas

### 2.1 Congelación de línea base y desacoplamiento cloud-agnostic

Se crea la etiqueta anotada de Git `v1.0.0-thesis-core` sobre el *commit* de cierre de la Fase 4 (`23b77b6`) para garantizar reproducibilidad histórica de los resultados PI1–PI4. Los artefactos específicos de SAP BTP (`mta.yaml` y `xs-security.json`) se conservan como documentación histórica congelada fuera del flujo principal de despliegue `v2.0`.

El backend modular en Node.js y CAP (`srv/`) se empaqueta en un contenedor **Docker** multi-etapa liviano (Docker Inc., 2025), desacoplado de XSUAA y HANA Cloud. La Tabla 1 resume la comparación entre ambas arquitecturas de despliegue.

**Tabla 1**

*Comparativa técnica de infraestructura entre la línea base v1.0 y la arquitectura cloud-agnostic v2.0*

| Dimensión | Línea base `v1.0.0-thesis-core` (SAP BTP Trial) | Arquitectura `v2.0` (Cloud-Agnostic) | Justificación técnica y empírica |
|---|---|---|---|
| Empaquetado y despliegue | Descriptor `mta.yaml` + `mbt build` | `Dockerfile` multi-etapa + `docker-compose.yml` + `.env.example` | Portabilidad total a local, Render, Railway o Fly.io a costo \$0 |
| Persistencia de datos | SAP HANA Cloud (pausa nocturna) / SQLite en local | SQLite persistente en volumen (`/app/data/watch.sqlite`), listo para migrar a PostgreSQL | Elimina pausas automáticas y mantiene el modelo CDS intacto |
| Autenticación | SAP XSUAA (`xs-security.json`) | Registro/inicio de sesión estándar (`crypto.scrypt` + cookie `HttpOnly` JWT HS256) | Acceso abierto al público general sin depender de un *tenant* corporativo |
| Huella de memoria IA | 256 MB Cloud Foundry; `EMBEDDINGS_PROVIDER=tfidf` | `npm ci --omit=dev --omit=optional` + `tfidf` por defecto (~136,22 MB RSS) | Evidencia PI4: evita los ~757,00 MB RSS de `ONNX_MINILM` en tiers gratuitos |
| Compatibilidad de pruebas | Perfil `[test]` con `dummy` / `mocked` | Perfil `[test]` preservado intacto + nueva suite `test/web-auth.test.js` | Cero regresiones sobre las 17 suites (93 pruebas) de la tesis |

*Nota.* Elaboración propia con base en las mediciones empíricas de PI4 registradas en `docs/evaluation/results.md`. `xs-security.json` no admite comentarios JSON y se documenta como artefacto histórico exclusivamente en esta tabla y en la sección 2.1.

### 2.2 Autenticación web estándar y aislamiento multiusuario

En cumplimiento de `ADR-005`, la Ley Estatutaria 1581 de 2012 (Congreso de la República de Colombia, 2012) y las recomendaciones de seguridad de OWASP (2023, 2024):

- Se introduce la entidad interna `watch.WebUsers` (`db/auth.cds`), **no expuesta** en el servicio `/api`, con los campos mínimos necesarios: `email`, `fullName`, `passwordHash`, `careerStage` y `onboardingCompleted`. No se recolecta ni almacena ningún atributo sensible (edad, género, etnia, foto, estado civil, salud o afiliación política).
- Las contraseñas se almacenan mediante **`crypto.scrypt`** nativo de Node.js con parámetros $N = 16384$, $r = 8$, $p = 1$, *salt* aleatoria de 16 bytes y comparación en tiempo constante con `crypto.timingSafeEqual` (Node.js Foundation, 2025; OWASP, 2024).
- Las sesiones se firman con HMAC-SHA256 (`HS256`) y se entregan exclusivamente en una cookie `HttpOnly`, `SameSite=Lax` (y `Secure` bajo HTTPS en producción), reduciendo exposición frente a XSS.
- El adaptador `srv/auth/cap-auth.js` traduce la sesión validada a un objeto `cds.User` con rol `WatchUser` e identificador `req.user.id = userId`, preservando íntegramente el aislamiento multiusuario existente (`createdBy` / `ownerId`) en todas las entidades y acciones de `/api` (OWASP, 2023).
- El perfil `[test]` conserva `auth: { kind: 'dummy', impl: false }` para mantener compatibilidad total con las 17 suites de evaluación existentes sin modificaciones destructivas.

### 2.3 Migración de UX/UI a PWA Mobile-First accesible

Se incorpora `app/web/` como una aplicación web progresiva (**PWA**) construida con **React, Vite, Tailwind CSS y Lucide Icons**, servida en `/` desde `srv/server.js` con respaldo SPA para rutas del cliente y manifiesto instalable (`manifest.webmanifest` y `sw.js` limitado al *shell* estático, **sin cachear jamás** respuestas de `/api` ni `/auth` para proteger la privacidad). La interfaz histórica SAP UI5 permanece accesible temporalmente bajo `/legacy-ui5`.

El diseño sigue un enfoque *Mobile-First* con barra de navegación inferior fija en dispositivos móviles (*Inicio*, *Empleos*, *Perfil*, *Entrevistas*, *Explorar*), barra lateral colapsable en escritorio, modo claro/oscuro, contraste y foco visible acordes a **WCAG 2.1 nivel AA** (World Wide Web Consortium [W3C], 2018), y un *Service Worker* respetuoso de los estándares de *Web App Manifest* (W3C, 2025). La Tabla 2 detalla la traducción del lenguaje técnico hacia un tono cercano y libre de jerga.

**Tabla 2**

*Migración de experiencia de usuario y sustitución de terminología técnica entre v1.0 y v2.0*

| Elemento | Interfaz histórica `v1.0` (SAP UI5) | Nueva PWA `v2.0` (`app/web/`) | Beneficio para el usuario final |
|---|---|---|---|
| Nomenclatura de alertas | *Watches* / *WatchService* | *Búsquedas laborales* / *Radar de Empleos* | Comprensión inmediata para públicos no técnicos |
| Modos de ordenamiento | `HYBRID`, `HYBRID_TFIDF`, `PROFILE_B1`, `BASELINE_B0` | *Ajuste inteligente*, *Híbrido rápido*, *Por perfil*, *Búsqueda clásica* | Explicabilidad comprensible sin exponer códigos internos |
| Estado de perfil | `COLD_START`, `QUERY_ONLY`, `FULL_PROFILE` | Porcentaje visual de preparación y pasos accionables | Reduce ansiedad y orienta el primer paso |
| Arquitectura de información | Pestañas densas tipo escritorio ERP | Barra inferior móvil (5 rutas) + tarjetas limpias | Uso fluido en teléfonos y tabletas |
| Entrada inicial | Usuario *mocked* o XSUAA | Login/registro web + *onboarding* de 1 minuto (4 momentos) | Saludo y primera acción adaptados desde el minuto 1 |

*Nota.* Elaboración propia. Los códigos internos continúan operando en la capa de servicio y en la suite de evaluación para preservar trazabilidad académica.

### 2.4 Diseño del ecosistema de crecimiento (Fase 5)

La arquitectura modular de `app/web/` deja preparadas cinco rutas integradas sobre el mismo servicio `/api`, permitiendo entregar de forma incremental las capacidades de `v2.0` sin reescribir la base. La Tabla 3 presenta la hoja de ruta de la Fase 5.

**Tabla 3**

*Hoja de ruta modular del ecosistema de crecimiento en Fase 5 (v2.0)*

| Iteración | Módulo principal | Ruta PWA | Alcance funcional |
|---|---|---|---|
| 5.1 (actual) | Base Cloud-Agnostic, Auth Web, Onboarding, Inicio/Mentor y Radar de Empleos | `/`, `/empleos`, `/acceso`, `/onboarding` | Desacoplamiento Docker, auth `scrypt`/JWT, `ADR-006` y 2 vistas productivas conectadas a `/api` |
| 5.2 | *Profile Studio* y Entrenador de Entrevistas | `/perfil`, `/entrevistas` | Carga de CV (PDF/DOCX/TXT/MD), autocompletado, análisis frente a vacante y simulación STAR |
| 5.3 | Enfoque Profesional (*Career Compass*) | `/explorar` | Mapa de intereses y afinidades por sector con rutas sugeridas |
| 5.4 | Academia Curada y Retos Evaluables | `/explorar` | Cápsulas de aprendizaje alineadas a brechas reales y micro-retos con retroalimentación |
| 5.5 | Auditoría integral de calidad | Transversal | Verificación WCAG 2.1 AA, instalabilidad PWA, rendimiento móvil y preparación de despliegue público |

*Nota.* Elaboración propia. Cada iteración reutilizará la API `/api`, el motor de explicabilidad de `ADR-004` y las salvaguardas de privacidad de `ADR-005`.

---

## 3. Consecuencias, riesgos y mitigaciones

### 3.1 Consecuencias positivas
- **Independencia tecnológica y costo \$0:** La aplicación se ejecuta de manera uniforme en desarrollo local, Docker y plataformas PaaS modernas (Render, Railway, Fly.io).
- **Mayor inclusión y usabilidad:** La migración a PWA *Mobile-First* elimina jerga ERP y permite instalación directa en dispositivos móviles.
- **Trazabilidad académica intacta:** El tag `v1.0.0-thesis-core` y la preservación del perfil `[test]` garantizan que la evidencia PI1–PI4 siga siendo auditable y reproducible.

### 3.2 Riesgos y mitigaciones
- **Pérdida del secreto de sesión tras reinicio:** Si `SESSION_SECRET` no se configura en producción, las sesiones se invalidan al reiniciar. *Mitigación:* advertencia explícita en logs y variable documentada en `.env.example` y `docker-compose.yml`.
- **Caché indebida de datos personales en PWA:** Un *Service Worker* mal configurado podría almacenar respuestas autenticadas. *Mitigación:* `sw.js` ignora explícitamente rutas `/api/` y `/auth/`, aplicando caché únicamente a recursos estáticos del *shell*.
- **Límites de SQLite ante concurrencia alta:** SQLite es óptimo para MVP y bajo tráfico; si la adopción escala, *Mitigación:* el modelo CDS permite migrar a PostgreSQL (`@cap-js/postgres`) cambiando únicamente variables de entorno, como se documenta en `docker-compose.yml`.

---

## 4. Referencias

Congreso de la República de Colombia. (2012, 17 de octubre). *Ley Estatutaria 1581 de 2012, por la cual se dictan disposiciones generales para la protección de datos personales*. Diario Oficial n.º 48.587. https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981

Docker Inc. (2025). *Docker documentation: Multi-stage builds* [Documentación de software]. https://docs.docker.com/build/building/multi-stage/

Node.js Foundation. (2025). *Node.js v22 LTS documentation: Crypto (`crypto.scrypt` and `crypto.timingSafeEqual`)* [Documentación de software]. https://nodejs.org/api/crypto.html

Nygard, M. (2011, 15 de noviembre). *Documenting architecture decisions*. Cognitect Blog. https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions

Open Worldwide Application Security Project. (2023). *OWASP API Security Top 10 — 2023: API1:2023 Broken Object Level Authorization*. https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/

Open Worldwide Application Security Project. (2024). *Password storage cheat sheet*. https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

Richards, M., & Ford, N. (2020). *Fundamentals of software architecture: An engineering approach*. O'Reilly Media.

SAP SE. (2025a). *SAP Cloud Application Programming Model (CAP) — Authorization and access control* (Versión 9) [Documentación de software]. https://cap.cloud.sap/docs/guides/security/authorization

SAP SE. (2025b). *SAP Business Technology Platform (BTP) Trial — Cloud Foundry runtime and MTA deployment* [Documentación de software]. https://help.sap.com/docs/btp

World Wide Web Consortium. (2018, 5 de junio). *Web Content Accessibility Guidelines (WCAG) 2.1*. https://www.w3.org/TR/WCAG21/

World Wide Web Consortium. (2025). *Web Application Manifest* [Especificación técnica]. https://www.w3.org/TR/appmanifest/ [VERIFICAR]
