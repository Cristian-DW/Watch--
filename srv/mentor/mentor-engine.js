/**
 * Motor explicable del Mentor Inteligente de Carrera y Panel de Progreso (Iteración 3.6).
 *
 * Cruza señales reales del propietario en los 4 módulos del MVP:
 *  - Perfil profesional (`CandidateProfiles`, `ProfileSkills`, `ProfileExperiences`, `ProfileEducations`).
 *  - Hoja de vida (`Resumes`, `ResumeAnalyses`).
 *  - Descubrimiento y postulaciones (`Watches`, `JobPostings`).
 *  - Entrevistas escritas (`InterviewSessions`, `InterviewQuestions`).
 *
 * Cumple ADR-004 y ADR-005: cero atributos sensibles, cero promesas de contratación,
 * evidencia verificable y trazabilidad determinista por `sourceTrace`.
 */
const { computeProfileCompleteness } = require('../profile/profile-service');
const { normalizeSkill } = require('../ai/skills-taxonomy');
const { CAREER_SUPPORT_DISCLAIMER } = require('../ai/guardrails');
const { generateStructuredJson } = require('../ai/llm-adapter');
const { parseJsonArraySafe, parseJsonObjectSafe } = require('../interviews/interview-engine');

const ACTION_ORDER = {
  COMPLETE_PROFILE: 1,
  UPDATE_RESUME: 2,
  APPLY_JOB: 3,
  PRACTICE_INTERVIEW: 4,
  LEARN_SKILL: 5,
  ADJUST_PREFERENCES: 6
};

const DIMENSION_LABELS = {
  clarity: 'Claridad y desarrollo',
  competencyCoverage: 'Cobertura de competencias',
  starStructure: 'Estructura STAR',
  quantifiableImpact: 'Impacto cuantificable'
};

const MISSING_SECTION_LABELS = {
  headline: 'titular profesional',
  summary: 'resumen profesional',
  targetRoles: 'roles objetivo',
  targetSector: 'sector objetivo',
  seniority: 'nivel de experiencia',
  preferredLocations: 'ubicaciones preferidas',
  skills: 'habilidades clave',
  experiences: 'experiencia laboral',
  educations: 'formación académica',
  privacyConsent: 'consentimiento de privacidad'
};

const round2 = (n) => Number((Number(n) || 0).toFixed(2));

function filterActiveUniqueJobs(jobs = []) {
  return (jobs || []).filter((j) => !j.isDuplicateOf_ID
    && j.linkStatus !== 'EXPIRED'
    && j.linkStatus !== 'INVALID_LINK');
}

function selectPrimaryResume(resumes = []) {
  if (!resumes || !resumes.length) return null;
  const primary = resumes.find((r) => Boolean(r.isPrimary));
  if (primary) return primary;
  const sorted = [...resumes].sort((a, b) => {
    const tA = new Date(a.modifiedAt || a.createdAt || 0).getTime();
    const tB = new Date(b.modifiedAt || b.createdAt || 0).getTime();
    return tB - tA;
  });
  return sorted[0];
}

function computeTopMissingSkills({ skills = [], resumeAnalyses = [], activeJobs = [] }) {
  const profileSkillSet = new Set(
    (skills || [])
      .map((s) => s.normalizedName || normalizeSkill(s.name || ''))
      .filter(Boolean)
  );

  const counter = new Map();
  const touch = (rawName, source, jobTitle) => {
    const name = typeof rawName === 'string' ? rawName.trim() : (rawName && rawName.name ? String(rawName.name).trim() : '');
    if (!name) return;
    const norm = normalizeSkill(name);
    if (!norm || profileSkillSet.has(norm)) return;

    if (!counter.has(norm)) {
      counter.set(norm, {
        name,
        normalizedName: norm,
        count: 0,
        fromAnalyses: 0,
        fromJobs: 0,
        sampleJobTitles: []
      });
    }
    const entry = counter.get(norm);
    entry.count += 1;
    if (source === 'ANALYSIS') entry.fromAnalyses += 1;
    if (source === 'JOB') entry.fromJobs += 1;
    if (jobTitle && entry.sampleJobTitles.length < 3 && !entry.sampleJobTitles.includes(jobTitle)) {
      entry.sampleJobTitles.push(jobTitle);
    }
  };

  const jobById = new Map((activeJobs || []).map((j) => [j.ID, j]));

  for (const analysis of resumeAnalyses || []) {
    const job = analysis.jobPosting_ID ? jobById.get(analysis.jobPosting_ID) : null;
    const title = job ? job.title : null;
    const missing = parseJsonArraySafe(analysis.missingSkillsJson);
    for (const item of missing) {
      touch(item, 'ANALYSIS', title);
    }
  }

  for (const job of activeJobs || []) {
    const extracted = parseJsonArraySafe(job.extractedSkillsJson);
    for (const item of extracted) {
      touch(item, 'JOB', job.title || null);
    }
  }

  return [...counter.values()]
    .sort((a, b) => (b.count - a.count) || (b.fromAnalyses - a.fromAnalyses) || a.name.localeCompare(b.name))
    .slice(0, 5);
}

function computeInterviewStats(interviewSessions = [], interviewQuestions = []) {
  const sessions = interviewSessions || [];
  const totalSessions = sessions.length;
  const completedSessions = sessions.filter((s) => s.status === 'COMPLETED').length;
  const inProgressSessions = sessions.filter((s) => s.status === 'IN_PROGRESS').length;

  let answeredQuestions = 0;
  let sumOverall = 0;
  let sumClarity = 0;
  let sumCompetency = 0;
  let sumStar = 0;
  let sumImpact = 0;

  for (const q of interviewQuestions || []) {
    const rubric = parseJsonObjectSafe(q.rubricScoresJson);
    if (q.answeredAt && rubric) {
      answeredQuestions += 1;
      sumOverall += Number(rubric.overallScore || 0);
      sumClarity += Number(rubric.clarity || 0);
      sumCompetency += Number(rubric.competencyCoverage || 0);
      sumStar += Number(rubric.starStructure || 0);
      sumImpact += Number(rubric.quantifiableImpact || 0);
    }
  }

  const avgOverallScore = answeredQuestions > 0 ? round2(sumOverall / answeredQuestions) : null;
  const dimensionAverages = answeredQuestions > 0
    ? {
        clarity: Math.round(sumClarity / answeredQuestions),
        competencyCoverage: Math.round(sumCompetency / answeredQuestions),
        starStructure: Math.round(sumStar / answeredQuestions),
        quantifiableImpact: Math.round(sumImpact / answeredQuestions)
      }
    : { clarity: 0, competencyCoverage: 0, starStructure: 0, quantifiableImpact: 0 };

  let strongestDimension = null;
  let weakestDimension = null;

  if (answeredQuestions > 0) {
    const ranked = Object.entries(dimensionAverages)
      .map(([key, score]) => ({ key, label: DIMENSION_LABELS[key] || key, score }))
      .sort((a, b) => b.score - a.score);
    strongestDimension = ranked[0];
    weakestDimension = ranked[ranked.length - 1];
  }

  return {
    totalSessions,
    completedSessions,
    inProgressSessions,
    answeredQuestions,
    avgOverallScore,
    dimensionAverages,
    strongestDimension,
    weakestDimension
  };
}

/**
 * Calcula las métricas consolidadas de progreso de empleabilidad del usuario.
 */
function computeCareerProgress({
  profile = null,
  experiences = [],
  educations = [],
  skills = [],
  resumes = [],
  resumeAnalyses = [],
  watches = [],
  jobs = [],
  interviewSessions = [],
  interviewQuestions = [],
  recommendations = []
} = {}) {
  const completeness = computeProfileCompleteness(profile, { experiences, educations, skills });
  const primaryResume = selectPrimaryResume(resumes);
  const activeJobs = filterActiveUniqueJobs(jobs);

  const funnel = {
    totalActive: activeJobs.length,
    newCount: 0,
    saved: 0,
    applied: 0,
    interview: 0,
    offer: 0,
    discarded: 0
  };

  for (const job of activeJobs) {
    const st = job.applicationStatus || 'NEW';
    if (st === 'DISCARDED') {
      funnel.discarded += 1;
    } else if (st === 'OFFER') {
      funnel.offer += 1;
    } else if (st === 'INTERVIEWING' || st === 'INTERVIEW') {
      funnel.interview += 1;
    } else if (st === 'APPLIED') {
      funnel.applied += 1;
    } else if (st === 'SAVED' || (job.isSaved && st === 'NEW')) {
      funnel.saved += 1;
    } else {
      funnel.newCount += 1;
    }
  }

  const topMissingSkills = computeTopMissingSkills({ skills, resumeAnalyses, activeJobs });
  const interviewStats = computeInterviewStats(interviewSessions, interviewQuestions);

  const mentorPlanStats = {
    total: (recommendations || []).length,
    pending: 0,
    accepted: 0,
    completed: 0,
    dismissed: 0
  };
  for (const rec of recommendations || []) {
    const st = rec.status || 'PENDING';
    if (st === 'ACCEPTED') mentorPlanStats.accepted += 1;
    else if (st === 'COMPLETED') mentorPlanStats.completed += 1;
    else if (st === 'DISMISSED') mentorPlanStats.dismissed += 1;
    else mentorPlanStats.pending += 1;
  }

  return {
    profileCompletenessPct: completeness.completenessPct,
    coldStartMode: completeness.coldStartMode,
    missingSections: completeness.missingSections,
    resumeCount: (resumes || []).length,
    primaryResumeQualityScore: primaryResume && primaryResume.qualityScore !== null && primaryResume.qualityScore !== undefined
      ? Number(primaryResume.qualityScore)
      : null,
    primaryResumeTitle: primaryResume ? primaryResume.title : null,
    primaryResumeExpiresAt: primaryResume ? (primaryResume.expiresAt || null) : null,
    activeWatchCount: (watches || []).filter((w) => w.type === 'JOB' && (w.status === 'ACTIVE' || w.status === 'TRIGGERED')).length,
    funnel,
    topMissingSkills: topMissingSkills.map((s) => ({
      name: s.name,
      normalizedName: s.normalizedName,
      count: s.count,
      fromAnalyses: s.fromAnalyses,
      fromJobs: s.fromJobs
    })),
    interviewStats,
    mentorPlanStats,
    disclaimer: CAREER_SUPPORT_DISCLAIMER
  };
}

/**
 * Transforma un objeto `evidenceJson` persistido en frases legibles para UI5 (nunca JSON crudo).
 */
function formatEvidenceHighlights(actionType, evidenceObj) {
  const ev = evidenceObj && typeof evidenceObj === 'object' ? evidenceObj : {};
  const lines = [];

  if (actionType === 'COMPLETE_PROFILE') {
    if (ev.completenessPct !== undefined) {
      lines.push(`Completitud actual del perfil: ${ev.completenessPct} % (modo ${ev.coldStartMode || 'QUERY_ONLY'}).`);
    }
    if (Array.isArray(ev.missingSections) && ev.missingSections.length) {
      const labels = ev.missingSections.map((k) => MISSING_SECTION_LABELS[k] || k);
      lines.push(`Secciones pendientes: ${labels.join(', ')}.`);
    }
  } else if (actionType === 'UPDATE_RESUME') {
    if (ev.resumeCount === 0) {
      lines.push('Aún no tienes ninguna versión de hoja de vida registrada.');
    }
    if (ev.qualityScore !== undefined && ev.qualityScore !== null) {
      lines.push(`Calidad estructural del CV principal: ${ev.qualityScore}/100.`);
    }
    if (Array.isArray(ev.unsyncedSkills) && ev.unsyncedSkills.length) {
      lines.push(`Competencias en tu perfil ausentes en el CV: ${ev.unsyncedSkills.join(', ')}.`);
    }
    if (ev.daysUntilExpiry !== undefined && ev.daysUntilExpiry !== null) {
      lines.push(`Fecha de retención próxima a vencer en ${ev.daysUntilExpiry} días.`);
    }
  } else if (actionType === 'LEARN_SKILL') {
    if (ev.skillName) {
      lines.push(`Brecha recurrente detectada: ${ev.skillName} (${ev.count || 1} apariciones).`);
    }
    if (ev.fromAnalyses || ev.fromJobs) {
      lines.push(`Evidencia: ${ev.fromAnalyses || 0} análisis de CV y ${ev.fromJobs || 0} vacantes activas.`);
    }
    if (Array.isArray(ev.sampleJobTitles) && ev.sampleJobTitles.length) {
      lines.push(`Vacantes relacionadas: ${ev.sampleJobTitles.join(' · ')}.`);
    }
  } else if (actionType === 'APPLY_JOB') {
    if (ev.jobTitle) {
      lines.push(`Vacante: ${ev.jobTitle}${ev.company ? ` — ${ev.company}` : ''}.`);
    }
    if (ev.hybridScorePct !== undefined && ev.hybridScorePct !== null) {
      lines.push(`Ajuste híbrido informativo: ${ev.hybridScorePct} % (estado: ${ev.applicationStatus || 'NEW'}).`);
    }
    if (ev.workMode && ev.workMode !== 'ANY') {
      lines.push(`Modalidad: ${ev.workMode}.`);
    }
  } else if (actionType === 'PRACTICE_INTERVIEW') {
    if (ev.jobTitle) {
      lines.push(`Postulación sin simulación previa: ${ev.jobTitle}${ev.company ? ` (${ev.company})` : ''}.`);
    }
    if (ev.pendingQuestions !== undefined && ev.pendingQuestions !== null) {
      lines.push(`Sesión en progreso con ${ev.pendingQuestions} preguntas pendientes por responder.`);
    }
    if (ev.dimensionLabel && ev.dimensionScore !== undefined) {
      lines.push(`Dimensión STAR más débil: ${ev.dimensionLabel} (${ev.dimensionScore}/100 en ${ev.answeredQuestions || 0} respuestas).`);
    }
  } else if (actionType === 'ADJUST_PREFERENCES') {
    if (ev.watchName) {
      lines.push(`Alerta revisada: "${ev.watchName}"${ev.lastError ? ` (error reciente: ${ev.lastError})` : ' (0 vacantes activas)'}.`);
    }
    if (ev.avgFitPct !== undefined && ev.avgFitPct !== null) {
      lines.push(`Ajuste promedio actual en ${ev.evaluatedJobs || 0} vacantes activas: ${ev.avgFitPct} %.`);
    }
  }

  return lines;
}

function buildNavigationTarget(actionType, evidenceObj, jobPostingId = null) {
  const ev = evidenceObj && typeof evidenceObj === 'object' ? evidenceObj : {};
  if (actionType === 'COMPLETE_PROFILE' || actionType === 'UPDATE_RESUME' || actionType === 'LEARN_SKILL') {
    return { route: 'ProfileResume', watchId: null, jobPostingId: null };
  }
  if (actionType === 'APPLY_JOB') {
    return {
      route: ev.watchId ? 'WatchDetail' : 'WatchList',
      watchId: ev.watchId || null,
      jobPostingId: jobPostingId || ev.jobId || null
    };
  }
  if (actionType === 'PRACTICE_INTERVIEW') {
    const targetJob = jobPostingId || ev.jobId || null;
    return {
      route: targetJob ? 'InterviewSimulatorForJob' : 'InterviewSimulator',
      watchId: ev.watchId || null,
      jobPostingId: targetJob
    };
  }
  if (actionType === 'ADJUST_PREFERENCES') {
    return {
      route: ev.watchId ? 'WatchDetail' : 'ProfileResume',
      watchId: ev.watchId || null,
      jobPostingId: null
    };
  }
  return { route: 'ProfileResume', watchId: null, jobPostingId: null };
}

/**
 * Genera la lista priorizada y auditable de recomendaciones del mentor de carrera.
 */
async function generateMentorRecommendations(context = {}, { llmOptions = {} } = {}) {
  const {
    profile = null,
    experiences = [],
    educations = [],
    skills = [],
    resumes = [],
    resumeAnalyses = [],
    watches = [],
    jobs = [],
    interviewSessions = [],
    interviewQuestions = []
  } = context;

  const progress = computeCareerProgress(context);
  const activeJobs = filterActiveUniqueJobs(jobs);
  const primaryResume = selectPrimaryResume(resumes);
  const recommendations = [];

  const pushRec = (rec) => {
    const evidence = rec.evidence || {};
    recommendations.push({
      actionType: rec.actionType,
      priority: rec.priority,
      jobPosting_ID: rec.jobPosting_ID || null,
      title: String(rec.title || '').slice(0, 255),
      description: String(rec.description || '').slice(0, 1500),
      rationale: String(rec.rationale || '').slice(0, 1500),
      evidence,
      evidenceJson: JSON.stringify(evidence),
      evidenceHighlights: formatEvidenceHighlights(rec.actionType, evidence),
      navigationTarget: buildNavigationTarget(rec.actionType, evidence, rec.jobPosting_ID || null),
      sourceTrace: String(rec.sourceTrace || '').slice(0, 255),
      aiMode: rec.aiMode || 'RULES_LOCAL'
    });
  };

  // ── 1. COMPLETE_PROFILE ──────────────────────────────────
  if ((skills || []).length === 0) {
    pushRec({
      actionType: 'COMPLETE_PROFILE',
      priority: 1,
      title: 'Agrega tus habilidades clave al perfil profesional',
      description: 'Registra al menos 3 competencias técnicas, funcionales o blandas que domines para habilitar el ranking híbrido completo (FULL_PROFILE).',
      rationale: `Tu perfil está al ${progress.profileCompletenessPct} % en modo ${progress.coldStartMode}; sin habilidades registradas el motor no puede medir tu brecha real frente a las vacantes.`,
      evidence: {
        completenessPct: progress.profileCompletenessPct,
        coldStartMode: progress.coldStartMode,
        missingSections: progress.missingSections
      },
      sourceTrace: 'MENTOR:PROFILE_GAP:skills'
    });
  } else if (progress.profileCompletenessPct < 80) {
    pushRec({
      actionType: 'COMPLETE_PROFILE',
      priority: progress.profileCompletenessPct < 50 ? 1 : 2,
      title: 'Completa las secciones pendientes de tu perfil',
      description: 'Agrega titular, resumen, experiencias, educación o preferencias faltantes para mejorar la personalización de vacantes y entrevistas.',
      rationale: `Tu perfil se encuentra en ${progress.profileCompletenessPct} % de completitud; completar la información restante fortalece las recomendaciones del mentor y del evaluador de CV.`,
      evidence: {
        completenessPct: progress.profileCompletenessPct,
        coldStartMode: progress.coldStartMode,
        missingSections: progress.missingSections
      },
      sourceTrace: 'MENTOR:PROFILE_GAP:completeness'
    });
  }

  // ── 2. UPDATE_RESUME ─────────────────────────────────────
  if (!primaryResume) {
    pushRec({
      actionType: 'UPDATE_RESUME',
      priority: 1,
      title: 'Crea o importa tu primera hoja de vida en WATCH',
      description: 'Sube tu CV (.pdf, .docx, .txt o .md) o genéralo desde tu perfil para analizar su calidad estructural y compararlo con tus vacantes objetivo.',
      rationale: 'No se encontró ninguna hoja de vida guardada en tu cuenta; contar con un CV principal habilita la detección de brechas y palabras clave por vacante.',
      evidence: { resumeCount: 0, qualityScore: null },
      sourceTrace: 'MENTOR:RESUME:missing'
    });
  } else {
    const qScore = Number(primaryResume.qualityScore ?? 0);
    if (qScore < 65) {
      pushRec({
        actionType: 'UPDATE_RESUME',
        priority: qScore < 45 ? 1 : 2,
        title: `Fortalece la estructura y métricas de "${primaryResume.title}"`,
        description: 'Revisa secciones esenciales, utiliza verbos de acción concretos e incorpora logros cuantificables reales (porcentajes, tiempos, volúmenes) sin inventar experiencia.',
        rationale: `Tu CV principal obtuvo ${qScore}/100 en calidad estructural; mejorar su claridad y evidencia medible facilita su lectura técnica frente a las ofertas.`,
        evidence: { resumeTitle: primaryResume.title, qualityScore: qScore },
        sourceTrace: 'MENTOR:RESUME:low_quality'
      });
    }

    // Desfase PROFILE_SYNC: skills del perfil ausentes en el CV principal y pedidas en el mercado
    const resumeSkillSet = new Set(
      parseJsonArraySafe(primaryResume.extractedSkillsJson)
        .map((s) => (typeof s === 'string' ? normalizeSkill(s) : (s && (s.normalizedName || normalizeSkill(s.name || '')))))
        .filter(Boolean)
    );
    const marketSkillSet = new Set();
    for (const job of activeJobs) {
      for (const s of parseJsonArraySafe(job.extractedSkillsJson)) {
        const norm = typeof s === 'string' ? normalizeSkill(s) : (s && (s.normalizedName || normalizeSkill(s.name || '')));
        if (norm) marketSkillSet.add(norm);
      }
    }
    for (const analysis of resumeAnalyses || []) {
      for (const s of parseJsonArraySafe(analysis.missingSkillsJson)) {
        const norm = normalizeSkill(String(s || ''));
        if (norm) marketSkillSet.add(norm);
      }
    }
    const unsyncedSkills = (skills || [])
      .filter((s) => {
        const norm = s.normalizedName || normalizeSkill(s.name || '');
        return norm && !resumeSkillSet.has(norm) && (marketSkillSet.size === 0 || marketSkillSet.has(norm));
      })
      .map((s) => s.name)
      .slice(0, 5);

    if (unsyncedSkills.length > 0) {
      pushRec({
        actionType: 'UPDATE_RESUME',
        priority: 2,
        title: 'Visibiliza en tu CV habilidades que ya tienes en tu perfil',
        description: `Actualiza tu CV principal para evidenciar experiencia real con: ${unsyncedSkills.join(', ')}.`,
        rationale: 'Estas competencias están registradas en tu perfil profesional pero no aparecen detectadas en tu CV principal, afectando tu cobertura en el análisis de vacantes.',
        evidence: { resumeTitle: primaryResume.title, unsyncedSkills },
        sourceTrace: 'MENTOR:RESUME:profile_sync'
      });
    }

    // Vencimiento próximo de retención (Ley 1581 / ADR-005)
    if (primaryResume.expiresAt) {
      const msLeft = new Date(primaryResume.expiresAt).getTime() - Date.now();
      const daysLeft = Math.ceil(msLeft / 86400000);
      if (Number.isFinite(daysLeft) && daysLeft <= 30) {
        pushRec({
          actionType: 'UPDATE_RESUME',
          priority: 2,
          title: 'Revisa la retención de tu hoja de vida principal',
          description: 'Actualiza o confirma la retención de tu CV principal antes de su fecha programada de vencimiento conforme a tu política de privacidad.',
          rationale: `Tu hoja de vida "${primaryResume.title}" está próxima a cumplir su periodo de retención (${Math.max(0, daysLeft)} días restantes).`,
          evidence: { resumeTitle: primaryResume.title, daysUntilExpiry: Math.max(0, daysLeft) },
          sourceTrace: 'MENTOR:RESUME:expiring_soon'
        });
      }
    }
  }

  // ── 3. LEARN_SKILL ───────────────────────────────────────
  const fullMissingList = computeTopMissingSkills({ skills, resumeAnalyses, activeJobs });
  const recurringGaps = fullMissingList.filter((g) => g.count >= 2).slice(0, 2);
  const gapTargets = recurringGaps.length ? recurringGaps : fullMissingList.filter((g) => g.fromAnalyses >= 1).slice(0, 1);

  for (const gap of gapTargets) {
    pushRec({
      actionType: 'LEARN_SKILL',
      priority: gap.count >= 3 ? 1 : 2,
      title: `Refuerza la competencia recurrente: ${gap.name}`,
      description: `Diseña un plan práctico o proyecto breve para fortalecer "${gap.name}" y documenta evidencia verificable cuando la domines.`,
      rationale: `"${gap.name}" aparece como brecha en ${gap.count} registro(s) (${gap.fromAnalyses} análisis de CV y ${gap.fromJobs} vacantes activas) y aún no figura en tu perfil profesional.`,
      evidence: {
        skillName: gap.name,
        normalizedName: gap.normalizedName,
        count: gap.count,
        fromAnalyses: gap.fromAnalyses,
        fromJobs: gap.fromJobs,
        sampleJobTitles: gap.sampleJobTitles
      },
      sourceTrace: `MENTOR:RECURRING_GAP:${gap.normalizedName}`
    });
  }

  // ── 4. APPLY_JOB ─────────────────────────────────────────
  const highFitJobs = activeJobs
    .filter((j) => (j.applicationStatus === 'NEW' || j.applicationStatus === 'SAVED' || !j.applicationStatus)
      && j.hybridScore !== null && j.hybridScore !== undefined && Number(j.hybridScore) >= 0.65)
    .sort((a, b) => Number(b.hybridScore || 0) - Number(a.hybridScore || 0))
    .slice(0, 2);

  for (const job of highFitJobs) {
    const scorePct = Math.round(Number(job.hybridScore) * 100);
    pushRec({
      actionType: 'APPLY_JOB',
      priority: Number(job.hybridScore) >= 0.78 ? 1 : 2,
      jobPosting_ID: job.ID,
      title: `Revisa y considera postularte a ${job.title}`,
      description: `Valida requisitos, adapta tu CV si es necesario y actualiza el estado de seguimiento de esta vacante${job.company ? ` en ${job.company}` : ''}.`,
      rationale: `Esta oferta activa registra un ajuste híbrido informativo de ${scorePct} % frente a tu búsqueda y perfil, y aún está en estado ${job.applicationStatus || 'NEW'}.`,
      evidence: {
        jobId: job.ID,
        watchId: job.watch_ID,
        jobTitle: job.title,
        company: job.company || null,
        hybridScorePct: scorePct,
        applicationStatus: job.applicationStatus || 'NEW',
        workMode: job.workMode || 'ANY'
      },
      sourceTrace: `MENTOR:HIGH_FIT_JOB:${job.ID}`
    });
  }

  // ── 5. PRACTICE_INTERVIEW ────────────────────────────────
  const sessionsByJobId = new Set(
    (interviewSessions || []).map((s) => s.jobPosting_ID).filter(Boolean)
  );
  const appliedWithoutInterview = activeJobs
    .filter((j) => (j.applicationStatus === 'APPLIED' || j.applicationStatus === 'INTERVIEWING' || j.applicationStatus === 'INTERVIEW')
      && !sessionsByJobId.has(j.ID))
    .slice(0, 2);

  for (const job of appliedWithoutInterview) {
    pushRec({
      actionType: 'PRACTICE_INTERVIEW',
      priority: 1,
      jobPosting_ID: job.ID,
      title: `Prepara entrevista escrita para ${job.title}`,
      description: 'Inicia una simulación escrita STAR vinculada a esta postulación para practicar sus competencias y brechas detectadas.',
      rationale: `Tienes esta vacante en estado ${job.applicationStatus} y aún no registras ninguna sesión de preparación para este proceso.`,
      evidence: {
        jobId: job.ID,
        watchId: job.watch_ID,
        jobTitle: job.title,
        company: job.company || null,
        applicationStatus: job.applicationStatus
      },
      sourceTrace: `MENTOR:INTERVIEW_JOB:${job.ID}`
    });
  }

  const inProgressSession = (interviewSessions || []).find((s) => s.status === 'IN_PROGRESS');
  if (inProgressSession) {
    const pendingQuestions = (interviewQuestions || [])
      .filter((q) => q.session_ID === inProgressSession.ID && !q.answeredAt).length;
    if (pendingQuestions > 0) {
      pushRec({
        actionType: 'PRACTICE_INTERVIEW',
        priority: 2,
        jobPosting_ID: inProgressSession.jobPosting_ID || null,
        title: `Retoma tu entrevista en progreso: ${inProgressSession.targetRole}`,
        description: 'Completa las preguntas pendientes y finaliza la sesión para obtener tu resumen consolidado STAR.',
        rationale: `Dejaste una simulación escrita activa con ${pendingQuestions} pregunta(s) sin responder.`,
        evidence: {
          sessionId: inProgressSession.ID,
          jobId: inProgressSession.jobPosting_ID || null,
          pendingQuestions
        },
        sourceTrace: `MENTOR:INTERVIEW_RESUME:${inProgressSession.ID}`
      });
    }
  }

  const weakest = progress.interviewStats.weakestDimension;
  if (weakest && weakest.score < 70 && progress.interviewStats.answeredQuestions >= 1) {
    pushRec({
      actionType: 'PRACTICE_INTERVIEW',
      priority: weakest.score < 55 ? 1 : 2,
      title: `Refuerza "${weakest.label}" en entrevistas`,
      description: `Realiza una práctica escrita enfocada en mejorar ${weakest.label.toLowerCase()} usando casos reales estructurados.`,
      rationale: `Tu promedio actual en ${weakest.label} es ${weakest.score}/100 sobre ${progress.interviewStats.answeredQuestions} respuesta(s) evaluada(s), siendo la dimensión con mayor margen de mejora.`,
      evidence: {
        dimensionKey: weakest.key,
        dimensionLabel: weakest.label,
        dimensionScore: weakest.score,
        answeredQuestions: progress.interviewStats.answeredQuestions
      },
      sourceTrace: `MENTOR:STAR_WEAKNESS:${weakest.key}`
    });
  }

  // ── 6. ADJUST_PREFERENCES ────────────────────────────────
  const emptyWatch = (watches || []).find((w) => w.type === 'JOB'
    && (w.status === 'ACTIVE' || w.status === 'TRIGGERED')
    && w.lastCheckedAt
    && (Number(w.resultCount || 0) === 0 || Boolean(w.lastError)));

  if (emptyWatch) {
    pushRec({
      actionType: 'ADJUST_PREFERENCES',
      priority: 2,
      title: `Ajusta los filtros de la alerta "${emptyWatch.name}"`,
      description: 'Prueba ampliar palabras clave, flexibilizar ubicación o revisar el estado de proveedores externos para capturar vacantes vigentes.',
      rationale: emptyWatch.lastError
        ? 'Tu alerta registró un error o bloqueo reciente en proveedores externos durante su última ejecución.'
        : 'Tu alerta ya se ejecutó pero no encontró vacantes activas recientes con los criterios actuales.',
      evidence: {
        watchId: emptyWatch.ID,
        watchName: emptyWatch.name,
        resultCount: Number(emptyWatch.resultCount || 0),
        lastError: emptyWatch.lastError ? String(emptyWatch.lastError).slice(0, 180) : null
      },
      sourceTrace: `MENTOR:PREFS_EMPTY_WATCH:${emptyWatch.ID}`
    });
  }

  const scoredJobs = activeJobs.filter((j) => j.hybridScore !== null && j.hybridScore !== undefined);
  if (scoredJobs.length >= 2) {
    const avgFit = scoredJobs.reduce((acc, j) => acc + Number(j.hybridScore || 0), 0) / scoredJobs.length;
    if (avgFit < 0.45) {
      const avgFitPct = Math.round(avgFit * 100);
      pushRec({
        actionType: 'ADJUST_PREFERENCES',
        priority: 2,
        title: 'Calibra tus preferencias o roles objetivo',
        description: 'Revisa tus palabras clave de búsqueda, modalidad preferida y seniority para alinear mejor las ofertas descubiertas con tu trayectoria.',
        rationale: `El ajuste promedio de tus ${scoredJobs.length} vacantes activas es ${avgFitPct} %, lo cual sugiere revisar si las alertas o preferencias reflejan tu perfil actual.`,
        evidence: { avgFitPct, evaluatedJobs: scoredJobs.length },
        sourceTrace: 'MENTOR:PREFS_LOW_FIT'
      });
    }
  }

  recommendations.sort((a, b) => (a.priority - b.priority)
    || ((ACTION_ORDER[a.actionType] || 9) - (ACTION_ORDER[b.actionType] || 9)));

  // Enriquecimiento opcional gobernado de redacción (desactivado por defecto)
  if (llmOptions && llmOptions.useLlmIfConfigured && recommendations.length > 0) {
    const llmRes = await generateStructuredJson({
      systemPrompt:
        'Eres un mentor de empleabilidad responsable. Mejora brevemente la claridad del campo rationale en español sin alterar prioridades, cifras ni prometer empleo. Devuelve JSON: {"items":[{"sourceTrace":"...","rationale":"..."}]}.',
      userPayload: {
        items: recommendations.map((r) => ({
          sourceTrace: r.sourceTrace,
          title: r.title,
          rationale: r.rationale
        }))
      },
      allowExternalLlm: Boolean(llmOptions.allowExternalLlm),
      hasPrivacyConsent: Boolean(profile && profile.privacyConsentAt),
      configOverride: llmOptions.configOverride,
      fetchImpl: llmOptions.fetchImpl,
      validateOutput: (parsed) => Array.isArray(parsed.items) && parsed.items.length > 0
    });

    if (llmRes.usedLlm && llmRes.data && Array.isArray(llmRes.data.items)) {
      const mapRationale = new Map(
        llmRes.data.items
          .filter((it) => it && it.sourceTrace && typeof it.rationale === 'string' && it.rationale.trim().length >= 15)
          .map((it) => [String(it.sourceTrace), it.rationale.trim().slice(0, 1500)])
      );
      for (const rec of recommendations) {
        if (mapRationale.has(rec.sourceTrace)) {
          rec.rationale = mapRationale.get(rec.sourceTrace);
          rec.aiMode = 'LLM_ASSISTED';
        }
      }
    }
  }

  return {
    progress,
    recommendations,
    disclaimer: CAREER_SUPPORT_DISCLAIMER
  };
}

module.exports = {
  DIMENSION_LABELS,
  ACTION_ORDER,
  computeCareerProgress,
  formatEvidenceHighlights,
  buildNavigationTarget,
  generateMentorRecommendations
};
