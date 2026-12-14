using watch from '../db/schema';
using from '../db/employability';

/**
 * WatchService — Servicio OData v4 para gestionar Watches.
 *
 * Expone operaciones CRUD estándar sobre la entidad Watches.
 * Lógica custom (validaciones, side-effects) se implementa
 * en watch-service.js.
 *
 * Los resultados del monitoreo (empleos, ofertas, histórico, ejecuciones)
 * son de solo lectura: los produce el engine (srv/monitoring).
 */
service WatchService @(path: '/api') @(requires: 'WatchUser') {

  @(restrict: [
    { grant: 'CREATE', to: 'WatchUser' },
    { grant: ['READ', 'UPDATE', 'DELETE', 'checkNow', 'duplicate', 'rerank'], to: 'WatchUser', where: 'createdBy = $user' }
  ])
  entity Watches as projection on watch.Watches actions {
    /** Ejecuta el monitoreo inmediatamente (búsqueda en todos los providers). */
    action checkNow() returns RunResult;
    /** Crea una copia activa del Watch para monitorear una variante. */
    action duplicate() returns Watches;
    /** Recalcula puntajes y explicabilidad de las vacantes activas sin consultar fuentes externas. */
    action rerank(rankingMode : watch.RankingMode) returns RerankResult;
  };

  @(restrict: [
    { grant: ['READ', 'UPDATE', 'reportClosed'], to: 'WatchUser', where: 'watch.createdBy = $user' }
  ])
  @(Capabilities: {
    InsertRestrictions.Insertable: false,
    UpdateRestrictions.Updatable : true,
    DeleteRestrictions.Deletable : false
  })
  entity JobPostings as projection on watch.JobPostings actions {
    /** Marca manualmente una vacante como cerrada o con enlace roto. */
    action reportClosed(reason : String) returns JobPostings;
  };

  @(restrict: [{ grant: 'READ', to: 'WatchUser', where: 'watch.createdBy = $user' }])
  @readonly entity Offers         as projection on watch.Offers;

  @(restrict: [{ grant: 'READ', to: 'WatchUser', where: 'offer.watch.createdBy = $user' }])
  @readonly entity PriceSnapshots as projection on watch.PriceSnapshots;

  @(restrict: [{ grant: 'READ', to: 'WatchUser', where: 'watch.createdBy = $user' }])
  @readonly entity WatchRuns      as projection on watch.WatchRuns;

  @(restrict: [
    { grant: ['READ', 'UPDATE', 'DELETE'], to: 'WatchUser', where: 'watch.createdBy = $user' }
  ])
  @(Capabilities: {
    InsertRestrictions.Insertable: false,
    UpdateRestrictions.Updatable : true,
    DeleteRestrictions.Deletable : true
  })
  entity Notifications as projection on watch.Notifications;

  /** Marca como leídas todas las notificaciones (opcionalmente de un Watch). */
  action markAllNotificationsRead(watchId : UUID) returns Integer;

  /** Ejecuta el monitoreo inmediato de todos los Watches de búsqueda activos. */
  action checkAllNow() returns BulkRunResult;

  /** Resumen ejecutivo de retención y ahorro para el usuario. */
  function insights() returns InsightsSummary;

  /** Providers de búsqueda registrados y si están habilitados. */
  function providers() returns array of ProviderInfo;

  /**
   * Autocompletado y sugerencias inteligentes de productos, empleos y plantillas de Watch.
   * Permite que el usuario solo escriba parte del nombre sin necesidad de pegar una URL.
   */
  function suggest(term : String, type : String, category : String) returns array of WatchSuggestion;

  /** Catálogo de categorías por áreas de empleabilidad y tipos de producto. */
  function categories(type : String) returns array of CategoryInfo;

  /** Packs curados de Watches para configuración rápida en 1 clic. */
  function starterPacks() returns array of StarterPack;

  /** Instala todos los Watches de un Starter Pack omitiendo duplicados. */
  action installPack(packId : String) returns ImportResult;

  /** Exporta la configuración portable de los Watches activos/pausados. */
  function exportWatches() returns array of WatchBackupItem;

  /** Importa una lista de Watches validando y evitando duplicados. */
  action importWatches(items : array of WatchBackupItem) returns ImportResult;

  // ── Perfil profesional, preferencias y privacidad (Iteración 3.1) ──

  @(restrict: [
    { grant: 'CREATE', to: 'WatchUser' },
    { grant: ['READ', 'UPDATE', 'DELETE'], to: 'WatchUser', where: 'ownerId = $user or createdBy = $user' }
  ])
  entity CandidateProfiles as projection on watch.CandidateProfiles;

  @(restrict: [
    { grant: 'CREATE', to: 'WatchUser' },
    { grant: ['READ', 'UPDATE', 'DELETE'], to: 'WatchUser', where: 'profile.ownerId = $user or profile.createdBy = $user' }
  ])
  entity ProfileExperiences as projection on watch.ProfileExperiences;

  @(restrict: [
    { grant: 'CREATE', to: 'WatchUser' },
    { grant: ['READ', 'UPDATE', 'DELETE'], to: 'WatchUser', where: 'profile.ownerId = $user or profile.createdBy = $user' }
  ])
  entity ProfileEducations as projection on watch.ProfileEducations;

  @(restrict: [
    { grant: 'CREATE', to: 'WatchUser' },
    { grant: ['READ', 'UPDATE', 'DELETE'], to: 'WatchUser', where: 'profile.ownerId = $user or profile.createdBy = $user' }
  ])
  entity ProfileSkills as projection on watch.ProfileSkills;

  /** Devuelve el perfil profesional completo, composiciones y resumen de completitud del usuario autenticado. */
  function myProfile() returns ProfilePayload;

  /** Inicializa o recupera el perfil único del usuario autenticado con preferencias y consentimiento opcional. */
  action initMyProfile(
    headline             : String,
    summary              : String,
    targetRoles          : String,
    targetSector         : String,
    seniority            : String,
    preferredWorkMode    : String,
    preferredLocations   : String,
    acceptPrivacyConsent : Boolean,
    retentionDays        : Integer
  ) returns ProfilePayload;

  /** Registra o actualiza consentimiento de privacidad (Ley 1581 de 2012) y días de retención (30-365). */
  action updatePrivacyConsent(accepted : Boolean, retentionDays : Integer) returns PrivacyConsentStatus;

  /** Borrado integral bajo demanda de perfil y composiciones en cascada, desvinculando Watches del usuario. */
  action deleteMyProfileData() returns DeleteProfileResult;

  type RunResult {
    status   : String;
    found    : Integer;
    newItems : Integer;
    notified : Integer;
    errors   : String;
  }

  type RerankResult {
    watchId        : UUID;
    rankingMode    : String;
    rankingBackend : String;
    coldStartMode  : String;
    rerankedCount  : Integer;
    avgScore       : Decimal(5, 4);
  }

  type BulkRunResult {
    checked   : Integer;
    succeeded : Integer;
    failed    : Integer;
    notified  : Integer;
  }

  type ProviderInfo {
    name     : String;
    kind     : String;
    label    : String;
    enabled  : Boolean;
    reason   : String;
  }

  type WatchSuggestion {
    id          : String;
    title       : String;
    query       : String;
    type        : String;
    category    : String;
    subcategory : String;
    location    : String;
    targetPrice : Decimal(15, 2);
    currency    : String;
    url         : String;
    description : String;
  }

  type CategoryInfo {
    code          : String;
    kind          : String;
    label         : String;
    icon          : String;
    subcategories : array of String;
  }

  type InsightsSummary {
    unreadNotifications : Integer;
    totalSavingsCop     : Decimal(15, 2);
    buyNowDeals         : Integer;
    totalJobMatches     : Integer;
    appliedJobs         : Integer;
    savedJobs           : Integer;
  }

  type StarterPack {
    id          : String;
    title       : String;
    description : String;
    icon        : String;
    kind        : String;
    watchCount  : Integer;
  }

  type WatchBackupItem {
    name        : String;
    type        : String;
    category    : String;
    subcategory : String;
    query       : String;
    location    : String;
    targetPrice : Decimal(15, 2);
    currency    : String;
    url         : String;
    condition   : String;
    frequency   : String;
    notifyEmail : String;
  }

  type ImportResult {
    created : Integer;
    skipped : Integer;
    errors  : array of String;
  }

  type ProfileCompleteness {
    completenessPct : Integer;
    coldStartMode   : String;
    missingSections : array of String;
    experienceCount : Integer;
    educationCount  : Integer;
    skillCount      : Integer;
  }

  type CandidateProfileData {
    ID                 : UUID;
    ownerId            : String;
    headline           : String;
    summary            : String;
    targetRoles        : String;
    targetSector       : String;
    seniority          : String;
    preferredWorkMode  : String;
    preferredLocations : String;
    languagesJson      : String;
    certificationsJson : String;
    privacyConsentAt   : Timestamp;
    retentionDays      : Integer;
    createdAt          : Timestamp;
    modifiedAt         : Timestamp;
  }

  type ExperienceItem {
    ID               : UUID;
    profile_ID       : UUID;
    roleTitle        : String;
    organization     : String;
    sector           : String;
    startDate        : Date;
    endDate          : Date;
    isCurrent        : Boolean;
    responsibilities : String;
    achievements     : String;
  }

  type EducationItem {
    ID           : UUID;
    profile_ID   : UUID;
    institution  : String;
    degree       : String;
    fieldOfStudy : String;
    startYear    : Integer;
    endYear      : Integer;
  }

  type SkillItem {
    ID             : UUID;
    profile_ID     : UUID;
    name           : String;
    normalizedName : String;
    category       : String;
    level          : String;
    years          : Decimal(4, 1);
  }

  type ProfilePayload {
    ![exists]    : Boolean;
    profile      : CandidateProfileData;
    experiences  : array of ExperienceItem;
    educations   : array of EducationItem;
    skills       : array of SkillItem;
    completeness : ProfileCompleteness;
    disclaimer   : String;
  }

  type PrivacyConsentStatus {
    hasConsent       : Boolean;
    privacyConsentAt : Timestamp;
    retentionDays    : Integer;
  }

  type DeleteProfileResult {
    deleted         : Boolean;
    unlinkedWatches : Integer;
  }
}
