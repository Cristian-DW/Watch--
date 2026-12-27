namespace watch;

using {cuid,managed} from '@sap/cds/common';
using from './auth';
using {
  watch.CandidateProfiles,
  watch.WorkMode,
  watch.SeniorityLevel,
  watch.RankingMode
} from './employability';

/**
 * Watches — Entidades que el usuario desea monitorear.
 *
 * Cada Watch representa una URL o recurso en Internet
 * que será monitoreado periódicamente para detectar cambios
 * según la condición definida por el usuario.
 *
 * Existen dos familias de Watches:
 *  - Basados en URL   (PRICE, STOCK, CONTENT, CUSTOM): monitorean una página concreta.
 *  - Basados en búsqueda (JOB, PRODUCT): ejecutan una búsqueda por palabras clave
 *    contra múltiples providers (bolsas de empleo, tiendas) y notifican novedades.
 */
entity Watches : cuid, managed {
  name            : String(255)  @mandatory;
  /** Obligatoria para Watches basados en URL; opcional para JOB / PRODUCT. */
  url             : String(2048);
  type            : WatchType     default 'PRICE';
  condition       : String(1024);
  frequency       : Frequency     default 'DAILY';
  status          : Status        default 'ACTIVE';

  // ── Búsqueda y Categorización (JOB / PRODUCT) ──────────
  /** Categoría principal: áreas de empleabilidad o tipos de producto. */
  category        : WatchCategory;
  /** Subcategoría o vertical específica (ej. SAP BTP, Sneakers, Smartphones). */
  subcategory     : String(120);
  /** Palabras clave. Soporta "frase exacta" y -exclusión. Ej: SAP Architect BTP -junior */
  query           : String(255);
  /** Ubicación deseada para empleos (vacío = global). Ej: Colombia, Remote */
  location        : String(255);
  workMode        : WorkMode;
  seniority       : SeniorityLevel;
  rankingMode     : RankingMode default 'HYBRID';
  profile         : Association to CandidateProfiles;
  /** Precio objetivo: se notifica cuando una oferta lo iguala o lo mejora. */
  targetPrice     : Decimal(15, 2);
  currency        : String(3)     default 'COP';
  /** Email opcional para recibir las notificaciones además de la bandeja in-app. */
  notifyEmail     : String(255);

  // ── Estado del monitoreo (lo mantiene el engine) ───────
  lastCheckedAt   : Timestamp     @readonly;
  lastError       : String(1024)  @readonly;
  resultCount     : Integer       @readonly default 0;
  bestPrice       : Decimal(15, 2) @readonly;
  bestPriceSource : String(255)   @readonly;
  bestPriceUrl    : String(2048)  @readonly;

  jobs            : Composition of many JobPostings   on jobs.watch = $self;
  offers          : Composition of many Offers        on offers.watch = $self;
  notifications   : Composition of many Notifications on notifications.watch = $self;
  runs            : Composition of many WatchRuns     on runs.watch = $self;
}

/**
 * JobPostings — Ofertas de empleo encontradas para un Watch de tipo JOB.
 * Se deduplican por (watch, externalId).
 */
entity JobPostings : cuid {
  watch       : Association to Watches;
  externalId  : String(512);
  provider    : String(60);
  source      : String(255);
  title       : String(512);
  company     : String(255);
  location    : String(255);
  remote      : Boolean default false;
  workMode    : WorkMode;
  seniority   : SeniorityLevel;
  salary      : String(255);
  description : LargeString;
  url         : String(2048);
  isSimulated : Boolean default false;
  /** Estado de validación del enlace de la vacante (ACTIVE, EXPIRED, INVALID_LINK, UNVERIFIED, SIMULATED). */
  linkStatus  : LinkStatus default 'UNVERIFIED';
  canonicalHash        : String(64);
  isDuplicateOf        : Association to JobPostings;
  extractedSkillsJson  : LargeString;
  baselineScore        : Decimal(5, 4);
  semanticScore        : Decimal(5, 4);
  profileFitScore      : Decimal(5, 4);
  hybridScore          : Decimal(5, 4);
  scoreExplanationJson : LargeString;
  postedAt    : Timestamp;
  publishedAt : Timestamp;
  expiresAt   : Timestamp;
  verifiedAt  : Timestamp;
  firstSeenAt : Timestamp;
  /** Estado del candidato en su embudo de postulación (Job Application Tracker). */
  applicationStatus : ApplicationStatus default 'NEW';
  /** Favorito / guardado para revisar después. */
  isSaved           : Boolean default false;
  appliedAt         : Timestamp;
  userNotes         : String(1000);
}

/**
 * Offers — [LEGACY / FUERA DE ALCANCE] Publicaciones comerciales de productos.
 * Conservada temporalmente por compatibilidad de esquema y pruebas de regresión;
 * oculta en la interfaz de empleabilidad.
 */
entity Offers : cuid {
  watch         : Association to Watches;
  externalId    : String(512);
  provider      : String(60);
  /** Plataforma/tienda donde se vende (Amazon, MercadoLibre, Falabella...). */
  source        : String(255);
  title         : String(512);
  url           : String(2048);
  imageUrl      : String(2048);
  price         : Decimal(15, 2);
  /** Precio "antes" declarado por la tienda (precio tachado), si existe. */
  originalPrice : Decimal(15, 2);
  currency      : String(3);
  lowestPrice   : Decimal(15, 2);
  /** Último precio por el que se notificó (evita repetir la misma alerta). */
  notifiedPrice : Decimal(15, 2);
  available     : Boolean default true;
  /** Precio atípicamente bajo frente a la mediana (posible accesorio / error). */
  outlier       : Boolean default false;
  /** Índice de oportunidad 0..100 calculado por el motor (descuento + brecha vs meta + mínimo histórico). */
  dealScore     : Integer default 0;
  /** Porcentaje de descuento real respecto al precio original o a la mediana del mercado. */
  discountPct   : Integer default 0;
  /** Veredicto inteligente: BUY_NOW (Compra inmediata), GOOD_DEAL (Buena oferta), WAIT (Esperar), OUTLIER. */
  recommendation : DealVerdict default 'WAIT';
  firstSeenAt   : Timestamp;
  lastSeenAt    : Timestamp;
  history       : Composition of many PriceSnapshots on history.offer = $self;
}

/**
 * PriceSnapshots — [LEGACY / FUERA DE ALCANCE] Histórico de precios de ofertas comerciales.
 */
entity PriceSnapshots : cuid {
  offer      : Association to Offers;
  price      : Decimal(15, 2);
  capturedAt : Timestamp;
}

/**
 * Notifications — Bandeja in-app. Opcionalmente se replica por email.
 */
entity Notifications : cuid, managed {
  watch       : Association to Watches;
  kind        : NotificationKind;
  title       : String(255);
  message     : String(2048);
  url         : String(2048);
  isRead      : Boolean default false;
  emailStatus : EmailStatus default 'SKIPPED';
}

/**
 * WatchRuns — Bitácora de ejecuciones del engine (observabilidad).
 */
entity WatchRuns : cuid {
  watch      : Association to Watches;
  startedAt  : Timestamp;
  finishedAt : Timestamp;
  trigger    : String(20);  // SCHEDULER | MANUAL | CREATE
  status     : RunStatus;
  found      : Integer default 0;
  newItems   : Integer default 0;
  notified   : Integer default 0;
  errors     : String(2048);
}

/**
 * Tipos de monitoreo soportados.
 */
type WatchType  : String enum {
  PRICE;
  STOCK;
  CONTENT;
  CUSTOM;
  JOB;
  PRODUCT;
}

/**
 * Frecuencia de chequeo del Watch.
 */
type Frequency  : String enum {
  HOURLY;
  DAILY;
  WEEKLY;
}

/**
 * Estado del Watch.
 */
type Status     : String enum {
  ACTIVE;
  PAUSED;
  TRIGGERED;
  ARCHIVED;
}

type NotificationKind : String enum {
  NEW_JOB;
  JOBS_BASELINE;
  TARGET_PRICE;
  SUPER_DEAL;
  MENTOR_ACTION;
  PROFILE_GAP;
}

type EmailStatus : String enum {
  SKIPPED;
  SENT;
  FAILED;
}

type RunStatus : String enum {
  SUCCESS;
  PARTIAL;
  FAILED;
  SKIPPED;
}

/**
 * Categorías de empleabilidad multisectorial (JOB) y tipos legacy de producto (ocultos en UI).
 */
type WatchCategory : String enum {
  // Áreas de empleabilidad — Sector Piloto 1: Software / TI
  JOB_SAP_ERP;
  JOB_SOFTWARE_DEV;
  JOB_CLOUD_DEVOPS;
  JOB_DATA_AI;
  JOB_CYBERSECURITY;
  JOB_PRODUCT_AGILE;
  // Áreas de empleabilidad — Sectores Piloto 2 a 5 y extensibilidad multisectorial
  JOB_BUSINESS_FINANCE;
  JOB_ADMIN_HR;
  JOB_MARKETING_SALES;
  JOB_OPERATIONS_LOGISTICS;
  JOB_ENGINEERING_INDUSTRIAL;
  JOB_EDUCATION_LEGAL;
  JOB_HEALTH_SCIENCE;
  JOB_DESIGN_CREATIVE;
  // Legacy: tipos de producto (fuera de alcance del trabajo de grado; ocultos en UI)
  PROD_FOOTWEAR;
  PROD_TECH;
  PROD_GAMING;
  PROD_HOME;
  PROD_FASHION;
  PROD_SPORTS;
  // General
  OTHER;
}

/**
 * Veredicto inteligente de compra para una oferta de producto.
 */
type DealVerdict : String enum {
  BUY_NOW;
  GOOD_DEAL;
  WAIT;
  OUTLIER;
}

/**
 * Estado del candidato frente a una vacante de empleo (Job Tracker).
 */
type ApplicationStatus : String enum {
  NEW;
  SAVED;
  APPLIED;
  INTERVIEWING;
  OFFER;
  DISCARDED;
}

/**
 * Estado de validez y vigencia del enlace externo de una vacante.
 */
type LinkStatus : String enum {
  ACTIVE;
  EXPIRED;
  INVALID_LINK;
  UNVERIFIED;
  SIMULATED;
}


