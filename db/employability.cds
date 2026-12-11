namespace watch;

using { cuid, managed } from '@sap/cds/common';
using { watch.JobPostings, watch.WatchCategory } from './schema';

/**
 * Niveles de experiencia laboral soportados en perfil, vacantes y entrevistas.
 */
type SeniorityLevel : String enum {
  INTERN;
  JUNIOR;
  MID;
  SENIOR;
  LEAD;
  EXECUTIVE;
}

/**
 * Modalidad de trabajo.
 */
type WorkMode : String enum {
  ![ANY];
  REMOTE;
  HYBRID;
  ONSITE;
}

/**
 * Modos de ejecución del motor de ranking (estudio de ablación B0 / B1 / H1).
 */
type RankingMode : String enum {
  BASELINE_B0;
  PROFILE_B1;
  HYBRID_TFIDF;
  HYBRID;
}

/**
 * Categoría de competencia o habilidad del perfil profesional.
 */
type SkillCategory : String enum {
  TECHNICAL;
  DOMAIN;
  TOOL;
  SOFT;
  LANGUAGE;
}

/**
 * Nivel de dominio de una habilidad.
 */
type SkillLevel : String enum {
  BASIC;
  INTERMEDIATE;
  ADVANCED;
  EXPERT;
}

/**
 * Formato de origen de la hoja de vida ingresada por el candidato.
 */
type ResumeFormat : String enum {
  STRUCTURED;
  PLAIN_TEXT;
  MARKDOWN;
}

/**
 * Trazabilidad del método de ejecución de IA (ADR-005).
 */
type AiExecutionMode : String enum {
  RULES_LOCAL;
  HYBRID_TFIDF;
  HYBRID_EMBEDDINGS;
  LLM_ASSISTED;
}

/**
 * Tipos de simulación de entrevista escrita.
 */
type InterviewType : String enum {
  BEHAVIORAL;
  TECHNICAL;
  ROLE_SPECIFIC;
  MIXED;
}

/**
 * Estado de una sesión de entrenamiento de entrevista escrita.
 */
type InterviewStatus : String enum {
  IN_PROGRESS;
  COMPLETED;
  ARCHIVED;
}

/**
 * Tipos de acción sugerida por el mentor inteligente de carrera.
 */
type RecommendationType : String enum {
  UPDATE_RESUME;
  LEARN_SKILL;
  APPLY_JOB;
  PRACTICE_INTERVIEW;
  ADJUST_PREFERENCES;
  COMPLETE_PROFILE;
}

/**
 * Estado de control humano sobre cada recomendación del mentor (ADR-005).
 */
type RecommendationStatus : String enum {
  PENDING;
  ACCEPTED;
  COMPLETED;
  DISMISSED;
}

/**
 * CandidateProfiles — Perfil profesional estructurado y preferencias del usuario.
 *
 * Cumple con minimización de datos, consentimiento informado (privacyConsentAt),
 * retención configurable (retentionDays) y borrado en cascada (Ley 1581 / ADR-005).
 * No almacena atributos sensibles (edad, género, etnia, foto, estado civil, salud).
 */
entity CandidateProfiles : cuid, managed {
  ownerId            : String(255);
  headline           : String(255);
  summary            : String(2000);
  targetRoles        : String(500);
  targetSector       : WatchCategory;
  seniority          : SeniorityLevel;
  preferredWorkMode  : WorkMode default 'ANY';
  preferredLocations : String(500);
  languagesJson      : String(1000);
  certificationsJson : String(2000);
  privacyConsentAt   : Timestamp;
  retentionDays      : Integer default 180;

  experiences       : Composition of many ProfileExperiences    on experiences.profile = $self;
  educations        : Composition of many ProfileEducations     on educations.profile = $self;
  skills            : Composition of many ProfileSkills         on skills.profile = $self;
  resumes           : Composition of many Resumes               on resumes.profile = $self;
  resumeAnalyses    : Composition of many ResumeAnalyses        on resumeAnalyses.profile = $self;
  interviewSessions : Composition of many InterviewSessions     on interviewSessions.profile = $self;
  recommendations   : Composition of many CareerRecommendations on recommendations.profile = $self;
}

/**
 * ProfileExperiences — Experiencia laboral y logros cuantificables del candidato.
 */
entity ProfileExperiences : cuid {
  profile          : Association to CandidateProfiles;
  roleTitle        : String(200) @mandatory;
  organization     : String(200);
  sector           : String(120);
  startDate        : Date;
  endDate          : Date;
  isCurrent        : Boolean default false;
  responsibilities : String(2000);
  achievements     : String(2000);
}

/**
 * ProfileEducations — Formación académica del candidato.
 */
entity ProfileEducations : cuid {
  profile      : Association to CandidateProfiles;
  institution  : String(200) @mandatory;
  degree       : String(200);
  fieldOfStudy : String(200);
  startYear    : Integer;
  endYear      : Integer;
}

/**
 * ProfileSkills — Competencias estructuradas y normalizadas del candidato.
 */
entity ProfileSkills : cuid {
  profile        : Association to CandidateProfiles;
  name           : String(120) @mandatory;
  normalizedName : String(120);
  category       : SkillCategory default 'TECHNICAL';
  level          : SkillLevel default 'INTERMEDIATE';
  years          : Decimal(4, 1);
}

/**
 * Resumes — Hojas de vida en texto plano o estructurado con política de retención.
 */
entity Resumes : cuid, managed {
  profile             : Association to CandidateProfiles;
  title               : String(200) @mandatory;
  version             : Integer default 1;
  isPrimary           : Boolean default false;
  sourceFormat        : ResumeFormat default 'PLAIN_TEXT';
  rawText             : LargeString;
  extractedSkillsJson : LargeString;
  qualityScore        : Integer;
  expiresAt           : Timestamp;
}

/**
 * ResumeAnalyses — Análisis comparativo y explicable de hoja de vida frente a una vacante.
 */
entity ResumeAnalyses : cuid, managed {
  profile           : Association to CandidateProfiles;
  resume            : Association to Resumes;
  jobPosting        : Association to JobPostings;
  overallFitScore   : Integer;
  skillCoveragePct  : Decimal(5, 2);
  matchedSkillsJson : LargeString;
  missingSkillsJson : LargeString;
  keywordGapsJson   : LargeString;
  suggestionsJson   : LargeString;
  explanation       : LargeString;
  aiMode            : AiExecutionMode default 'RULES_LOCAL';
  sourceTrace       : String(255);
  disclaimer        : String(500);
}

/**
 * InterviewSessions — Sesiones de simulación de entrevistas escritas (sin audio/video).
 */
entity InterviewSessions : cuid, managed {
  profile         : Association to CandidateProfiles;
  jobPosting      : Association to JobPostings;
  targetRole      : String(200) @mandatory;
  seniority       : SeniorityLevel;
  interviewType   : InterviewType default 'MIXED';
  status          : InterviewStatus default 'IN_PROGRESS';
  overallScore    : Decimal(5, 2);
  summaryFeedback : LargeString;
  aiMode          : AiExecutionMode default 'RULES_LOCAL';
  sourceTrace     : String(255);

  questions : Composition of many InterviewQuestions on questions.session = $self;
}

/**
 * InterviewQuestions — Preguntas, respuestas escritas y rúbrica STAR por sesión.
 */
entity InterviewQuestions : cuid {
  session             : Association to InterviewSessions;
  orderIndex          : Integer default 1;
  competency          : String(120);
  questionText        : String(1000) @mandatory;
  expectedSignalsJson : String(1000);
  userAnswer          : LargeString;
  answeredAt          : Timestamp;
  rubricScoresJson    : String(1000);
  feedbackText        : LargeString;
  improvementTipsJson : LargeString;
  sourceTrace         : String(255);
}

/**
 * CareerRecommendations — Plan de acciones priorizadas del mentor inteligente de carrera.
 */
entity CareerRecommendations : cuid, managed {
  profile      : Association to CandidateProfiles;
  jobPosting   : Association to JobPostings;
  actionType   : RecommendationType;
  priority     : Integer default 2;
  title        : String(255) @mandatory;
  description  : String(1500);
  rationale    : String(1500);
  evidenceJson : LargeString;
  sourceTrace  : String(255);
  aiMode       : AiExecutionMode default 'RULES_LOCAL';
  status       : RecommendationStatus default 'PENDING';
  userNote     : String(1000);
}

/**
 * EmbeddingCache — Persistencia de vectores semánticos para evitar recálculo en CPU
 * tras reinicios o ejecuciones repetidas del benchmark (ADR-004).
 */
entity EmbeddingCache {
  key contentHash : String(64);
  key modelId     : String(120);
  dimensions      : Integer;
  vectorJson      : LargeString;
  updatedAt       : Timestamp;
}
