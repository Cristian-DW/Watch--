# WATCH

**WATCH** es una plataforma inteligente de monitoreo de empleo, precios y ofertas imperdibles en Internet construida sobre **SAP CAP (Node.js)**, **SAP UI5**, **OData v4** y **SAP HANA Cloud / SQLite**.

> *"Avísame siempre que se publique una vacante de SAP Architect BTP o cuando unos tenis New Balance 550 bajen de \$450.000 COP."*

---

## Capacidades principales

- **Creación sin URL + Autocompletado inteligente (`suggest`)**: escribe parte del nombre del producto o rol (ej. `sap`, `new balance`, `iphone`) y selecciona una plantilla lista con categoría, subcategoría, consulta optimizada y precio objetivo sugerido en `COP`, o deja que el motor clasifique tu búsqueda automáticamente.
- **Categorización por Áreas de Empleabilidad y Tipos de Producto**:
  - **Empleos (`JOB`)**: `JOB_SAP_ERP`, `JOB_SOFTWARE_DEV`, `JOB_CLOUD_DEVOPS`, `JOB_DATA_AI`, `JOB_CYBERSECURITY`, `JOB_PRODUCT_AGILE`.
  - **Productos (`PRODUCT`)**: `PROD_FOOTWEAR`, `PROD_TECH`, `PROD_GAMING`, `PROD_HOME`, `PROD_FASHION`, `PROD_SPORTS` (y `OTHER`).
- **Monitoreo Multi-Provider con Adaptadores**:
  - **Empleos**: `remotive`, `arbeitnow`, `serpapi-google-jobs` (`SERPAPI_KEY`), `jsearch` (`RAPIDAPI_KEY`) y `mock-jobs` (desarrollo).
  - **Productos**: `mercadolibre` (`MELI_ACCESS_TOKEN`), `serpapi-google-shopping` (`SERPAPI_KEY`) y `mock-shop` (desarrollo).
- **Smart Deal Score (0–100) y Veredicto IA (`evaluateOffer`)**: evalúa cada publicación considerando descuento real (`discountPct`), brecha frente a `targetPrice`, mediana del mercado (detección de `outlier`) y mínimo histórico (`lowestPrice`), asignando `BUY_NOW`, `GOOD_DEAL`, `WAIT` u `OUTLIER`.
- **Job Application Tracker**: gestiona tus vacantes encontradas con favorito (`isSaved`) y estado en el embudo (`NEW`, `SAVED`, `APPLIED`, `INTERVIEWING`, `OFFER`, `DISCARDED`).
- **Centro de Alertas In-App + Email opcional**: campana con contador de no leídas, marcado individual o masivo (`markAllNotificationsRead`), historial por Watch y envío opcional por correo vía `nodemailer` (`SMTP_URL`).
- **Histórico de Precios (`PriceSnapshots`) y Bitácora (`WatchRuns`)**: línea de tiempo de variaciones de precio por oferta y registro de ejecuciones (`MANUAL`, `SCHEDULER`, `CREATE`).

---

## Arquitectura

```
┌──────────────────────────────────────────────────────────┐
│                     SAP UI5 (Frontend)                   │
│  WatchList · WatchDetail · Create/Edit · Notifications   │
├──────────────────────────────────────────────────────────┤
│                  SAP CAP (Node.js)                       │
│     OData v4 (/api) — WatchService + Monitoring Engine   │
│  catalog · matching · providers · scheduler · notifier   │
├──────────────────────────────────────────────────────────┤
│                   CDS Data Model                         │
│  Watches · JobPostings · Offers · PriceSnapshots · Runs  │
├──────────────────────────────────────────────────────────┤
│          SQLite (dev/test) │ SAP HANA Cloud (prod)       │
└──────────────────────────────────────────────────────────┘
```

**Patrón arquitectónico:** Modular Monolith (ver [ADR-001](docs/architecture/ADR-001-modular-monolith.md) y [ADR-002](docs/architecture/ADR-002-search-monitoring-and-intelligence.md)).

---

## Estructura del proyecto

```
Watch/
├── app/watches/webapp/           # Frontend SAP UI5
│   ├── controller/               # WatchList, WatchDetail
│   ├── i18n/                     # Español / Inglés
│   ├── model/                    # formatter.js (categorías, COP, Deal Score, runs)
│   └── view/                     # Vistas XML y fragmentos (Create/Edit/Notifications/PriceHistory)
├── db/
│   └── schema.cds                # Modelo CDS (Watches, JobPostings, Offers, PriceSnapshots, Notifications, WatchRuns)
├── srv/
│   ├── server.js                 # Bootstrap de lifecycle CAP (arranque/parada del scheduler)
│   ├── watch-service.cds         # API OData v4, acciones y funciones
│   ├── watch-service.js          # Validaciones, hooks y handlers
│   └── monitoring/
│       ├── catalog.js            # Categorías, inferencia y sugerencias
│       ├── config.js             # Configuración por perfiles (cds.env.watch)
│       ├── engine.js             # Motor de recolección, Deal Score y reglas de alerta
│       ├── http.js               # Cliente HTTP con timeout (AbortController)
│       ├── matching.js           # Tokenización, sinónimos ES/EN, frases exactas y exclusiones
│       ├── notifier.js           # Entrega in-app y email (SMTP)
│       ├── scheduler.js          # Ejecución periódica (HOURLY, DAILY, WEEKLY)
│       └── providers/            # Adaptadores de empleo, tiendas y mocks
├── docs/architecture/            # Decisiones de arquitectura (ADR-001, ADR-002)
├── test/                         # Suites Jest (watch-service, matching, monitoring)
├── mta.yaml                      # Descriptor Multi-Target Application (SAP BTP)
└── xs-security.json              # Seguridad XSUAA (WatchUser)
```

---

## Cómo ejecutar

### Prerrequisitos

- **Node.js** ≥ 18
- **@sap/cds-dk** instalado globalmente (`npm install -g @sap/cds-dk`)

### Instalación y desarrollo

```bash
npm install
npm run dev   # equivalente a: cds watch
```

Recursos disponibles en desarrollo (`http://localhost:4004`):

| Recurso | URL |
|---|---|
| UI5 App | `http://localhost:4004/watches/webapp/index.html` |
| OData Metadata | `http://localhost:4004/api/$metadata` |
| Watches (CRUD + `checkNow`) | `http://localhost:4004/api/Watches` |
| Sugerencias | `http://localhost:4004/api/suggest(term='sap',type='',category='')` |
| Categorías | `http://localhost:4004/api/categories(type='')` |
| Insights de retención | `http://localhost:4004/api/insights()` |
| Providers activos | `http://localhost:4004/api/providers()` |

### Variables de entorno opcionales (Providers reales y Email)

| Variable | Uso |
|---|---|
| `SERPAPI_KEY` | Habilita `serpapi-google-jobs` y `serpapi-google-shopping` (por defecto `gl=co` / `COP`) |
| `RAPIDAPI_KEY` | Habilita `jsearch` (LinkedIn, Indeed, Glassdoor, etc.) |
| `MELI_ACCESS_TOKEN` | Habilita `mercadolibre` (por defecto sitio `MCO` / `COP`) |
| `SMTP_URL` | Habilita envío de alertas por email (ej. `smtps://user:pass@smtp.gmail.com:465`) |

En perfil `[development]`, `mock-jobs` y `mock-shop` vienen habilitados por defecto para probar todo el flujo sin claves externas.

---

## Pruebas

```bash
npm test
```

Ejecuta las 3 suites en Jest (`test/watch-service.test.js`, `test/matching.test.js` y `test/monitoring.test.js`) sobre SQLite en memoria con providers deterministas.

---

## License

UNLICENSED — Proyecto privado.
