using watch from '../db/schema';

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
    { grant: ['READ', 'UPDATE', 'DELETE', 'checkNow', 'duplicate'], to: 'WatchUser', where: 'createdBy = $user' }
  ])
  entity Watches as projection on watch.Watches actions {
    /** Ejecuta el monitoreo inmediatamente (búsqueda en todos los providers). */
    action checkNow() returns RunResult;
    /** Crea una copia activa del Watch para monitorear una variante. */
    action duplicate() returns Watches;
  };

  @(restrict: [
    { grant: ['READ', 'UPDATE'], to: 'WatchUser', where: 'watch.createdBy = $user' }
  ])
  @(Capabilities: {
    InsertRestrictions.Insertable: false,
    UpdateRestrictions.Updatable : true,
    DeleteRestrictions.Deletable : false
  })
  entity JobPostings    as projection on watch.JobPostings;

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

  type RunResult {
    status   : String;
    found    : Integer;
    newItems : Integer;
    notified : Integer;
    errors   : String;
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
}
