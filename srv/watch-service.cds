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
    { grant: ['READ', 'UPDATE', 'DELETE'], to: 'WatchUser', where: 'createdBy = $user or watch.createdBy = $user' }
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

  // ── Hojas de vida y análisis comparativo frente a vacantes (Iteración 3.4) ──

  @(restrict: [
    { grant: 'CREATE', to: 'WatchUser' },
    { grant: ['READ', 'UPDATE', 'DELETE', 'setAsPrimary'], to: 'WatchUser', where: 'profile.ownerId = $user or profile.createdBy = $user' }
  ])
  entity Resumes as projection on watch.Resumes actions {
    /** Marca esta versión de hoja de vida como principal del candidato. */
    action setAsPrimary() returns Resumes;
  };

  @(restrict: [
    { grant: ['READ', 'DELETE'], to: 'WatchUser', where: 'profile.ownerId = $user or profile.createdBy = $user' }
  ])
  @(Capabilities: {
    InsertRestrictions.Insertable: false,
    UpdateRestrictions.Updatable : false,
    DeleteRestrictions.Deletable : true
  })
  entity ResumeAnalyses as projection on watch.ResumeAnalyses;

  /** Devuelve las versiones de CV del usuario, advertencias de privacidad e historial de análisis. */
  function myResumes() returns ResumesOverviewPayload;

  /** Genera automáticamente una versión estructurada de CV desde el perfil profesional actual. */
  action generateResumeFromProfile(title : String) returns ResumeOperationResult;

  /** Analiza una versión de CV (o la principal si se omite) frente a una vacante del usuario. */
  action analyzeResumeForJob(resumeId : UUID, jobPostingId : UUID) returns ResumeAnalysisPayload;

  /** Extrae texto y estructura completa de perfil desde un archivo (.pdf, .docx, .txt, .md) o texto pegado. */
  action parseUploadedResume(
    fileName      : String,
    mimeType      : String,
    contentBase64 : LargeString,
    rawText       : LargeString
  ) returns ParsedResumePreviewPayload;

  /** Guarda el CV importado y diligencia el perfil profesional y sus colecciones en modo MERGE o REPLACE. */
  action applyResumeToProfile(
    title             : String,
    rawText           : LargeString,
    sourceFormat      : String,
    parsedProfileJson : LargeString,
    mergeMode         : String,
    setAsPrimary      : Boolean
  ) returns ApplyResumeResult;

  // ── Simulador de entrevistas escritas (Iteración 3.5) ──

  @(restrict: [
    { grant: 'CREATE', to: 'WatchUser' },
    { grant: ['READ', 'UPDATE', 'DELETE'], to: 'WatchUser', where: 'profile.ownerId = $user or profile.createdBy = $user' }
  ])
  entity InterviewSessions as projection on watch.InterviewSessions;

  @(restrict: [
    { grant: 'READ', to: 'WatchUser', where: 'session.profile.ownerId = $user or session.profile.createdBy = $user' }
  ])
  @(Capabilities: {
    InsertRestrictions.Insertable: false,
    UpdateRestrictions.Updatable : false,
    DeleteRestrictions.Deletable : false
  })
  entity InterviewQuestions as projection on watch.InterviewQuestions;

  /** Devuelve las sesiones de entrevista del usuario autenticado, vacantes disponibles y defaults del perfil. */
  function myInterviewSessions() returns InterviewOverviewPayload;

  /** Inicia una nueva sesión de entrevista escrita vinculada a una vacante o de práctica libre. */
  action startInterviewSession(
    jobPostingId  : UUID,
    targetRole    : String,
    targetSector  : String,
    seniority     : String,
    interviewType : String,
    questionCount : Integer
  ) returns InterviewSessionPayload;

  /** Envía y evalúa una respuesta escrita bajo rúbrica STAR de 4 dimensiones. */
  action submitInterviewAnswer(questionId : UUID, userAnswer : LargeString) returns SubmitInterviewAnswerResult;

  /** Finaliza una sesión de entrevista calculando el resumen consolidado. */
  action completeInterviewSession(sessionId : UUID) returns InterviewSessionPayload;

  /** Archiva una sesión de entrevista escrita. */
  action archiveInterviewSession(sessionId : UUID) returns InterviewSessionPayload;

  // ── Mentor inteligente de carrera y panel de progreso (Iteración 3.6) ──

  @(restrict: [
    { grant: 'CREATE', to: 'WatchUser' },
    { grant: ['READ', 'UPDATE', 'DELETE'], to: 'WatchUser', where: 'profile.ownerId = $user or profile.createdBy = $user' }
  ])
  entity CareerRecommendations as projection on watch.CareerRecommendations;

  /** Devuelve el panel consolidado de progreso y recomendaciones priorizadas del usuario autenticado. */
  function myMentorDashboard() returns MentorDashboardPayload;

  /** Recalcula el plan del mentor reconciliando por sourceTrace sin revivir acciones completadas ni descartadas. */
  action refreshMentorPlan() returns MentorRefreshResult;

  /** Actualiza estado (PENDING/ACCEPTED/COMPLETED/DISMISSED) y nota personal saneada de una recomendación. */
  action updateRecommendation(recommendationId : UUID, status : String, userNote : String) returns MentorRecommendationItem;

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
    unreadNotifications      : Integer;
    totalSavingsCop          : Decimal(15, 2);
    buyNowDeals              : Integer;
    totalJobMatches          : Integer;
    appliedJobs              : Integer;
    savedJobs                : Integer;
    profileCompletenessPct   : Integer;
    resumeCount              : Integer;
    interviewSessionsCount   : Integer;
    pendingRecommendations   : Integer;
    completedRecommendations : Integer;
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

  type PrivacyWarningItem {
    code    : String;
    label   : String;
    message : String;
  }

  type ResumeItem {
    ID                     : UUID;
    profile_ID             : UUID;
    title                  : String;
    version                : Integer;
    isPrimary              : Boolean;
    sourceFormat           : String;
    rawText                : String;
    qualityScore           : Integer;
    extractedSkillsJson    : String;
    privacyWarnings        : array of PrivacyWarningItem;
    generalRecommendations : array of ResumeSuggestionItem;
    expiresAt              : Timestamp;
    createdAt              : Timestamp;
    modifiedAt             : Timestamp;
  }

  type ResumeSuggestionItem {
    category  : String;
    priority  : Integer;
    title     : String;
    rationale : String;
    evidence  : String;
    actionTip : String;
  }

  type MissingSkillDetail {
    name           : String;
    normalizedName : String;
    status         : String;
  }

  type ResumeAnalysisItem {
    ID               : UUID;
    resume_ID        : UUID;
    resumeTitle      : String;
    jobPosting_ID    : UUID;
    jobTitle         : String;
    jobCompany       : String;
    overallFitScore  : Integer;
    skillCoveragePct : Decimal(5, 2);
    matchedSkills    : array of String;
    missingSkills    : array of String;
    keywordGaps      : array of String;
    suggestions      : array of ResumeSuggestionItem;
    explanation      : String;
    aiMode           : String;
    sourceTrace      : String;
    disclaimer       : String;
    createdAt        : Timestamp;
  }

  type ResumesOverviewPayload {
    hasProfile        : Boolean;
    hasPrivacyConsent : Boolean;
    retentionDays     : Integer;
    resumes           : array of ResumeItem;
    recentAnalyses    : array of ResumeAnalysisItem;
    disclaimer        : String;
  }

  type ResumeOperationResult {
    resume          : ResumeItem;
    qualityScore    : Integer;
    privacyWarnings : array of PrivacyWarningItem;
  }

  type ResumeAnalysisPayload {
    analysisId            : UUID;
    resumeId              : UUID;
    resumeTitle           : String;
    jobPostingId          : UUID;
    jobTitle              : String;
    jobCompany            : String;
    overallFitScore       : Integer;
    skillCoveragePct      : Decimal(5, 2);
    qualityScore          : Integer;
    semanticSimilarity    : Decimal(5, 4);
    semanticBackend       : String;
    matchedSkills         : array of String;
    missingInProfile      : array of String;
    realGaps              : array of String;
    missingSkillsDetailed : array of MissingSkillDetail;
    keywordGaps           : array of String;
    suggestions           : array of ResumeSuggestionItem;
    privacyWarnings       : array of PrivacyWarningItem;
    explanation           : String;
    aiMode                : String;
    sourceTrace           : String;
    disclaimer            : String;
  }

  type ParsedProfilePreview {
    headline           : String;
    summary            : String;
    targetRoles        : String;
    targetSector       : String;
    seniority          : String;
    preferredWorkMode  : String;
    preferredLocations : String;
    languages          : array of String;
    certifications     : array of String;
    languagesJson      : String;
    certificationsJson : String;
  }

  type ParsedExperiencePreview {
    roleTitle        : String;
    organization     : String;
    sector           : String;
    startDate        : Date;
    endDate          : Date;
    isCurrent        : Boolean;
    responsibilities : String;
    achievements     : String;
  }

  type ParsedEducationPreview {
    institution  : String;
    degree       : String;
    fieldOfStudy : String;
    startYear    : Integer;
    endYear      : Integer;
  }

  type ParsedSkillPreview {
    name           : String;
    normalizedName : String;
    category       : String;
    level          : String;
    years          : Decimal(4, 1);
  }

  type QualityBreakdownSection {
    score : Integer;
    max   : Integer;
  }

  type ParsedResumeQualitySummary {
    wordCount           : Integer;
    sections            : QualityBreakdownSection;
    actionVerbs         : QualityBreakdownSection;
    quantifiableMetrics : QualityBreakdownSection;
    clarity             : QualityBreakdownSection;
  }

  type ParsedResumePreviewPayload {
    suggestedTitle   : String;
    sourceFormat     : String;
    rawText          : String;
    qualityScore     : Integer;
    qualitySummary   : ParsedResumeQualitySummary;
    profile          : ParsedProfilePreview;
    experiences      : array of ParsedExperiencePreview;
    educations       : array of ParsedEducationPreview;
    skills           : array of ParsedSkillPreview;
    privacyWarnings  : array of PrivacyWarningItem;
    recommendations  : array of ResumeSuggestionItem;
    disclaimer       : String;
  }

  type ApplyResumeStats {
    mergeMode         : String;
    experiencesAdded  : Integer;
    educationsAdded   : Integer;
    skillsAdded       : Integer;
    skillsSkipped     : Integer;
  }

  type ApplyResumeResult {
    profile         : CandidateProfileData;
    resume          : ResumeItem;
    completeness    : ProfileCompleteness;
    stats           : ApplyResumeStats;
    privacyWarnings : array of PrivacyWarningItem;
    recommendations : array of ResumeSuggestionItem;
    disclaimer      : String;
  }

  type InterviewStarComponents {
    situation : Boolean;
    task      : Boolean;
    action    : Boolean;
    result    : Boolean;
  }

  type InterviewRubricScores {
    clarity            : Integer;
    competencyCoverage : Integer;
    starStructure      : Integer;
    quantifiableImpact : Integer;
    overallScore       : Decimal(5, 2);
    wordCount          : Integer;
    star               : InterviewStarComponents;
    coveredSignals     : array of String;
    missingSignals     : array of String;
    aiMode             : String;
    semanticBackend    : String;
  }

  type InterviewQuestionItem {
    ID              : UUID;
    session_ID      : UUID;
    orderIndex      : Integer;
    competency      : String;
    questionText    : String;
    expectedSignals : array of String;
    userAnswer      : LargeString;
    answeredAt      : Timestamp;
    rubricScores    : InterviewRubricScores;
    feedbackText    : LargeString;
    improvementTips : array of String;
    sourceTrace     : String;
  }

  type InterviewSessionPayload {
    ID              : UUID;
    profile_ID      : UUID;
    jobPosting_ID   : UUID;
    jobTitle        : String;
    jobCompany      : String;
    targetRole      : String;
    seniority       : String;
    interviewType   : String;
    status          : String;
    overallScore    : Decimal(5, 2);
    summaryFeedback : LargeString;
    aiMode          : String;
    sourceTrace     : String;
    answeredCount   : Integer;
    totalQuestions  : Integer;
    createdAt       : Timestamp;
    modifiedAt      : Timestamp;
    questions       : array of InterviewQuestionItem;
    disclaimer      : String;
  }

  type InterviewSessionSummaryItem {
    ID              : UUID;
    jobPosting_ID   : UUID;
    jobTitle        : String;
    jobCompany      : String;
    targetRole      : String;
    seniority       : String;
    interviewType   : String;
    status          : String;
    overallScore    : Decimal(5, 2);
    aiMode          : String;
    answeredCount   : Integer;
    totalQuestions  : Integer;
    createdAt       : Timestamp;
    modifiedAt      : Timestamp;
  }

  type InterviewJobOption {
    ID        : UUID;
    title     : String;
    company   : String;
    seniority : String;
    workMode  : String;
  }

  type InterviewProfileDefaults {
    targetRole   : String;
    targetSector : String;
    seniority    : String;
  }

  type InterviewOverviewPayload {
    sessions        : array of InterviewSessionSummaryItem;
    activeSession   : InterviewSessionPayload;
    availableJobs   : array of InterviewJobOption;
    profileDefaults : InterviewProfileDefaults;
    llmProvider     : String;
    disclaimer      : String;
  }

  type SubmitInterviewAnswerResult {
    question        : InterviewQuestionItem;
    session         : InterviewSessionPayload;
    privacyWarnings : array of PrivacyWarningItem;
    disclaimer      : String;
  }

  type MentorMissingSkillItem {
    name           : String;
    normalizedName : String;
    count          : Integer;
    fromAnalyses   : Integer;
    fromJobs       : Integer;
  }

  type MentorDimensionScore {
    ![key] : String;
    label  : String;
    score  : Integer;
  }

  type MentorDimensionAverages {
    clarity            : Integer;
    competencyCoverage : Integer;
    starStructure      : Integer;
    quantifiableImpact : Integer;
  }

  type MentorInterviewStats {
    totalSessions      : Integer;
    completedSessions  : Integer;
    inProgressSessions : Integer;
    answeredQuestions  : Integer;
    avgOverallScore    : Decimal(5, 2);
    dimensionAverages  : MentorDimensionAverages;
    strongestDimension : MentorDimensionScore;
    weakestDimension   : MentorDimensionScore;
  }

  type MentorFunnelStats {
    totalActive : Integer;
    newCount    : Integer;
    saved       : Integer;
    applied     : Integer;
    interview   : Integer;
    offer       : Integer;
    discarded   : Integer;
  }

  type MentorPlanStats {
    total     : Integer;
    pending   : Integer;
    accepted  : Integer;
    completed : Integer;
    dismissed : Integer;
  }

  type MentorProgressSummary {
    profileCompletenessPct    : Integer;
    coldStartMode             : String;
    missingSections           : array of String;
    resumeCount               : Integer;
    primaryResumeQualityScore : Integer;
    primaryResumeTitle        : String;
    primaryResumeExpiresAt    : Timestamp;
    activeWatchCount          : Integer;
    funnel                    : MentorFunnelStats;
    topMissingSkills          : array of MentorMissingSkillItem;
    interviewStats            : MentorInterviewStats;
    mentorPlanStats           : MentorPlanStats;
    disclaimer                : String;
  }

  type MentorNavigationTarget {
    route        : String;
    watchId      : UUID;
    jobPostingId : UUID;
  }

  type MentorRecommendationItem {
    ID                 : UUID;
    profile_ID         : UUID;
    jobPosting_ID      : UUID;
    actionType         : String;
    priority           : Integer;
    title              : String;
    description        : String;
    rationale          : String;
    evidenceHighlights : array of String;
    navigationTarget   : MentorNavigationTarget;
    sourceTrace        : String;
    aiMode             : String;
    status             : String;
    userNote           : String;
    createdAt          : Timestamp;
    modifiedAt         : Timestamp;
  }

  type MentorDashboardPayload {
    progress        : MentorProgressSummary;
    recommendations : array of MentorRecommendationItem;
    llmProvider     : String;
    disclaimer      : String;
  }

  type MentorRefreshResult {
    createdCount         : Integer;
    updatedCount         : Integer;
    resolvedCount        : Integer;
    notificationsCreated : Integer;
    progress             : MentorProgressSummary;
    recommendations      : array of MentorRecommendationItem;
    disclaimer           : String;
  }
}
