# ADR-002: Motor de Monitoreo Multi-Provider, Autocompletado e Inteligencia de Retención

**Estado:** Aceptado  
**Fecha:** 2026-12-04  
**Decisores:** Cristian Castro  

---

## Contexto

Tras establecer la base CRUD en `ADR-001`, WATCH necesitaba evolucionar de un monitor genérico de URLs a una plataforma enfocada en dos casos de uso de alto valor diario:

1. **Búsqueda continua de empleo** (ej. *"SAP Architect BTP"*) sin obligar al usuario a configurar scrapers por portal.
2. **Comparación multi-plataforma de productos y alertas de super descuento** (ej. *"tenis New Balance 550"* en `COP`), filtrando accesorios o precios atípicos.
3. **Retención y experiencia sin fricción**: permitir crear Watches escribiendo solo parte del nombre (sin pegar URL), organizar por categorías y convertir los hallazgos en decisiones accionables.

---

## Decisiones de diseño

### 1. Arquitectura de Providers con Adaptadores (`srv/monitoring/providers/`)
En lugar de acoplar el engine a una sola API o hacer scraping frágil contra sitios protegidos, cada fuente implementa un contrato uniforme `{ name, kind, label, requiresEnv, defaultCacheMinutes, search(params, ctx) }`:
- Los providers gratuitos con rate limits (`remotive`, `arbeitnow`) usan caché en memoria por TTL.
- Los agregadores con API key (`serpapi-google-jobs`, `serpapi-google-shopping`, `jsearch`, `mercadolibre`) se activan dinámicamente según variables de entorno.
- En desarrollo (`[development]`), `mock-jobs` y `mock-shop` permiten simular publicaciones periódicas y flash sales de forma determinista sin tráfico externo.

### 2. Matching de palabras clave y filtrado de Outliers (`srv/monitoring/matching.js`, `engine.js`)
- `parseQuery` soporta frases exactas (`"New Balance 550"`), exclusiones (`-niño -replica`), normalización de tildes y sinónimos ES/EN (`architect` ↔ `arquitecto`, `tenis` ↔ `sneakers`).
- Los tokens numéricos (modelos de producto como `550`) se tratan como obligatorios para evitar falsos positivos.
- Cuando existen 3 o más ofertas comparables en la misma moneda, se calcula la mediana; precios por debajo de `mediana * outlierRatio` (`0.35`) se marcan como `outlier = true` y se excluyen del cálculo de `bestPrice` y de las alertas `TARGET_PRICE`.

### 3. Catálogo, Categorización y Autocompletado sin URL (`srv/monitoring/catalog.js`)
- Para Watches de tipo `JOB` y `PRODUCT`, `url` es opcional y `query` se autocompleta desde `name` si el usuario no la especifica por separado.
- La función OData `suggest(term, type, category)` combina plantillas curadas con una sugerencia dinámica auto-categorizada cuando el usuario escribe un término libre.
- `inferCategory()` asigna automáticamente una categoría de empleabilidad (`JOB_*`) o tipo de producto (`PROD_*`) si no se envía explícitamente.

### 4. Inteligencia de Compra y Job Application Tracker
- **Smart Deal Score (`0–100`) y Veredicto (`DealVerdict`)**: `evaluateOffer()` combina el porcentaje de descuento real, la distancia frente a `targetPrice` y el mínimo histórico (`lowestPrice`) para clasificar cada oferta como `BUY_NOW`, `GOOD_DEAL`, `WAIT` u `OUTLIER`.
- **Job Application Tracker (`ApplicationStatus`)**: `JobPostings` permite actualizar únicamente `isSaved` y `applicationStatus` (`NEW`, `SAVED`, `APPLIED`, `INTERVIEWING`, `OFFER`, `DISCARDED`), manteniendo el resto de campos inmutables (`@readonly` en lógica de servicio).
- **Observabilidad y Retención**: cada ejecución registra `WatchRuns` y `PriceSnapshots` solo cuando hay variación de precio; `insights()` agrega métricas de ahorro detectado en `COP`, oportunidades `BUY_NOW`, alertas sin leer y postulaciones activas para el dashboard UI5.

---

## Consecuencias

- **Extensibilidad**: agregar una nueva fuente de empleo o tienda requiere un único archivo en `srv/monitoring/providers/` y su registro en `BUILTIN`.
- **Resiliencia**: el uso de `Promise.allSettled` garantiza que el fallo de un provider se registre en `lastError` / `WatchRuns.errors` (`PARTIAL`) sin detener los demás providers.
- **Escalabilidad futura**: el scheduler in-process está pensado para 1 instancia (`instances: 1` en `mta.yaml`); para múltiples réplicas se podrá migrar a SAP BTP Job Scheduling Service invocando `Watches(<ID>)/WatchService.checkNow`.
