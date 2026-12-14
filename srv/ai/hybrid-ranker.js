/**
 * Motor híbrido de ranking explicable con soporte de estudio de ablación (Iteración 3.3).
 *
 * Implementa ADR-004 y ADR-005 preservando intacto `srv/monitoring/matching.js`:
 *  - BASELINE_B0  (B0):            S_lex únicamente.
 *  - PROFILE_B1   (B1):            S_lex + S_skills + S_pref (sin similitud semántica).
 *  - HYBRID_TFIDF (H1-tfidf):      4 señales usando vectorizador TF-IDF ES/EN.
 *  - HYBRID       (H1-embeddings): 4 señales usando embeddings densos ONNX MiniLM-L12-v2
 *                                  (con respaldo automático a TFIDF_FALLBACK).
 *
 * Incluye redistribución dinámica de pesos en arranque en frío (QUERY_ONLY,
 * PARTIAL_PROFILE, FULL_PROFILE), desempate determinista y generación de
 * `scoreExplanationJson` auditado con `CAREER_SUPPORT_DISCLAIMER`.
 */
const cds = require('@sap/cds');
const { parseQuery, matchText, matchLocation } = require('../monitoring/matching');
const { normalizeSkill, findCanonicalSkill, extractSkillsFromText } = require('./skills-taxonomy');
const { computeProfileCompleteness } = require('../profile/profile-service');
const { CAREER_SUPPORT_DISCLAIMER, sanitizeSensitiveText } = require('./guardrails');
const { computeSemanticSimilarities } = require('./embeddings');

const RANKING_MODES = ['BASELINE_B0', 'PROFILE_B1', 'HYBRID_TFIDF', 'HYBRID'];

const ABLATION_VARIANT_MAP = {
  BASELINE_B0: 'B0',
  PROFILE_B1: 'B1',
  HYBRID_TFIDF: 'H1_TFIDF',
  HYBRID: 'H1_EMBEDDINGS'
};

const DEFAULT_WEIGHTS = Object.freeze({ w1: 0.25, w2: 0.35, w3: 0.25, w4: 0.15 });

const SENIORITY_ORDER = {
  INTERN: 0,
  JUNIOR: 1,
  MID: 2,
  SENIOR: 3,
  LEAD: 4,
  EXECUTIVE: 5
};

const LINK_STATUS_RANK = {
  ACTIVE: 3,
  UNVERIFIED: 2,
  SIMULATED: 1,
  EXPIRED: 0,
  INVALID_LINK: 0
};

const round4 = (n) => Number(Math.max(0, Math.min(1, Number(n) || 0)).toFixed(4));

function normalizeWeightsObject(raw = DEFAULT_WEIGHTS) {
  const w1 = Math.max(0, Number(raw.w1 ?? DEFAULT_WEIGHTS.w1) || 0);
  const w2 = Math.max(0, Number(raw.w2 ?? DEFAULT_WEIGHTS.w2) || 0);
  const w3 = Math.max(0, Number(raw.w3 ?? DEFAULT_WEIGHTS.w3) || 0);
  const w4 = Math.max(0, Number(raw.w4 ?? DEFAULT_WEIGHTS.w4) || 0);
  const sum = w1 + w2 + w3 + w4;
  if (sum <= 0) return { ...DEFAULT_WEIGHTS };
  return {
    w1: w1 / sum,
    w2: w2 / sum,
    w3: w3 / sum,
    w4: w4 / sum
  };
}

/**
 * Calcula los pesos efectivos `(w1, w2, w3, w4)` según el modo de ablación
 * y el escenario de arranque en frío (ADR-004 Tabla 1 y Tabla 2).
 */
function resolveEffectiveWeights(mode = 'HYBRID', coldStartMode = 'QUERY_ONLY', baseWeights = DEFAULT_WEIGHTS) {
  if (mode === 'BASELINE_B0') {
    return { w1: 1, w2: 0, w3: 0, w4: 0 };
  }

  const base = normalizeWeightsObject(baseWeights);
  let { w1, w2, w3, w4 } = base;

  if (mode === 'PROFILE_B1') {
    w2 = 0;
  }

  if (coldStartMode === 'QUERY_ONLY') {
    w3 = 0;
    w4 = 0;
  } else if (coldStartMode === 'PARTIAL_PROFILE') {
    w3 = 0;
  }

  const activeSum = w1 + w2 + w3 + w4;
  if (activeSum <= 0) {
    return { w1: 1, w2: 0, w3: 0, w4: 0 };
  }

  return {
    w1: round4(w1 / activeSum),
    w2: round4(w2 / activeSum),
    w3: round4(w3 / activeSum),
    w4: round4(w4 / activeSum)
  };
}

function parseJobExtractedSkills(job) {
  let list = [];
  if (Array.isArray(job.extractedSkills)) {
    list = job.extractedSkills;
  } else if (typeof job.extractedSkillsJson === 'string' && job.extractedSkillsJson.trim()) {
    try {
      const parsed = JSON.parse(job.extractedSkillsJson);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }

  if (!list.length) {
    const combined = [job.title, job.description].filter(Boolean).join(' ');
    list = extractSkillsFromText(combined, { tags: job.tags || [] });
  }

  const dedup = new Map();
  for (const item of list) {
    const rawName = typeof item === 'string' ? item : item && item.name;
    const norm = (item && item.normalizedName) || normalizeSkill(rawName);
    if (!norm || dedup.has(norm)) continue;
    const canonical = findCanonicalSkill(norm);
    dedup.set(norm, {
      name: (canonical && canonical.name) || rawName || norm,
      normalizedName: canonical ? canonical.normalizedName : norm
    });
  }
  return [...dedup.values()];
}

function buildNormalizedUserSkills(skills = []) {
  const userNormSet = new Set();
  for (const s of skills || []) {
    const raw = typeof s === 'string' ? s : (s.normalizedName || s.name);
    const norm = normalizeSkill(raw);
    if (!norm) continue;
    userNormSet.add(norm);
    const canonical = findCanonicalSkill(norm);
    if (canonical) userNormSet.add(canonical.normalizedName);
  }
  return userNormSet;
}

/**
 * Señal léxica S_lex ∈ [0, 1] usando `srv/monitoring/matching.js`.
 */
function computeLexicalSignal(spec, job, jobSkills = []) {
  if (!spec || (spec.terms.length === 0 && spec.phrases.length === 0 && spec.excludes.length === 0)) {
    return 0.5;
  }
  const skillText = jobSkills.map((s) => s.name).join(' ');
  const tagText = Array.isArray(job.tags) ? job.tags.join(' ') : '';
  const text = [job.title, tagText, skillText, String(job.description || '').slice(0, 600)].filter(Boolean).join(' ');
  const res = matchText(spec, text, 0);
  if (!res.matched) return 0;
  return round4(res.score);
}

/**
 * Señal de cobertura de habilidades S_skills ∈ [0, 1] (ADR-004 §2.1).
 */
function computeSkillsSignal(userSkillsSet, jobSkills = []) {
  if (!jobSkills.length) {
    return { score: 0.5, matchedSkills: [], missingSkills: [] };
  }
  const matchedSkills = [];
  const missingSkills = [];
  for (const js of jobSkills) {
    if (userSkillsSet.has(js.normalizedName)) {
      matchedSkills.push(js.name);
    } else {
      missingSkills.push(js.name);
    }
  }
  return {
    score: round4(matchedSkills.length / jobSkills.length),
    matchedSkills,
    missingSkills
  };
}

function inferJobWorkModeValue(job = {}) {
  if (job.workMode && ['REMOTE', 'HYBRID', 'ONSITE', 'ANY'].includes(job.workMode)) {
    return job.workMode;
  }
  if (job.remote) return 'REMOTE';
  return 'ANY';
}

/**
 * Señal de preferencias operativas S_pref ∈ [0, 1] (ADR-004 §2.1):
 *   S_pref = 0.45 * s_mod + 0.30 * s_loc + 0.25 * s_sen
 */
function computePreferencesSignal(profile, watch, job) {
  const prefWorkMode = (profile && profile.preferredWorkMode) || (watch && watch.workMode) || 'ANY';
  const jobWorkMode = inferJobWorkModeValue(job);

  let sMod = 1.0;
  if (prefWorkMode !== 'ANY' && jobWorkMode !== 'ANY' && prefWorkMode !== jobWorkMode) {
    if (prefWorkMode === 'HYBRID' && jobWorkMode === 'REMOTE') sMod = 0.7;
    else if (prefWorkMode === 'ONSITE' && jobWorkMode === 'HYBRID') sMod = 0.7;
    else sMod = 0.2;
  }

  const rawLocations = String((profile && profile.preferredLocations) || (watch && watch.location) || '').trim();
  let sLoc = 1.0;
  if (rawLocations) {
    const locList = rawLocations.split(/[;,|]+/).map((s) => s.trim()).filter(Boolean);
    const matched = locList.some((want) => matchLocation(want, job.location || '', jobWorkMode === 'REMOTE' || Boolean(job.remote)));
    sLoc = matched ? 1.0 : 0.0;
  }

  const prefSen = (profile && profile.seniority) || (watch && watch.seniority) || null;
  const jobSen = job.seniority || null;
  let sSen = 1.0;
  if (prefSen && jobSen && prefSen in SENIORITY_ORDER && jobSen in SENIORITY_ORDER) {
    const diff = Math.abs(SENIORITY_ORDER[prefSen] - SENIORITY_ORDER[jobSen]);
    sSen = diff === 0 ? 1.0 : (diff === 1 ? 0.6 : 0.2);
  }

  const score = round4(0.45 * sMod + 0.30 * sLoc + 0.25 * sSen);
  const notes = [];

  if (prefWorkMode === 'ANY') {
    notes.push(`Modalidad flexible (${jobWorkMode === 'ANY' ? 'no especificada' : jobWorkMode}).`);
  } else if (sMod === 1.0) {
    notes.push(`Modalidad compatible (${jobWorkMode} frente a preferencia ${prefWorkMode}).`);
  } else if (sMod >= 0.7) {
    notes.push(`Modalidad parcialmente compatible (${jobWorkMode} frente a preferencia ${prefWorkMode}).`);
  } else {
    notes.push(`Diferencia de modalidad (vacante ${jobWorkMode}, preferencia ${prefWorkMode}).`);
  }

  if (rawLocations) {
    notes.push(sLoc === 1.0
      ? `Ubicación compatible (${job.location || 'Remoto'}).`
      : `Ubicación fuera de preferencias (${job.location || 'sin especificar'} vs. ${rawLocations}).`);
  }

  if (prefSen && jobSen) {
    notes.push(sSen === 1.0
      ? `Seniority alineado (${jobSen}).`
      : `Seniority ${jobSen} frente a nivel objetivo ${prefSen} (ajuste ${Math.round(sSen * 100)} %).`);
  }

  return {
    score,
    detail: { modality: round4(sMod), location: round4(sLoc), seniority: round4(sSen) },
    notes
  };
}

/**
 * Construye el texto representativo del candidato para vectorización semántica
 * cumpliendo ADR-004 Tabla 2 y saneado por `guardrails.sanitizeSensitiveText`.
 */
function buildCandidateSemanticText(context = {}, coldStartMode = 'QUERY_ONLY') {
  const { watch = {}, profile = null, skills = [], experiences = [], primaryResume = null } = context;
  const queryParts = [watch.query || watch.name, watch.subcategory, watch.category].filter(Boolean);

  let raw = '';
  if (coldStartMode === 'QUERY_ONLY' || !profile) {
    raw = queryParts.join(' · ');
  } else if (coldStartMode === 'PARTIAL_PROFILE') {
    raw = [
      profile.targetRoles,
      profile.headline,
      profile.summary,
      ...queryParts
    ].filter(Boolean).join(' · ');
  } else {
    const skillNames = (skills || []).map((s) => (typeof s === 'string' ? s : s.name)).filter(Boolean);
    const expTitles = (experiences || []).slice(0, 3).map((e) => e.roleTitle).filter(Boolean);
    const resumeSnippet = primaryResume && primaryResume.rawText
      ? String(primaryResume.rawText).slice(0, 800)
      : '';
    raw = [
      profile.headline,
      profile.targetRoles,
      profile.summary,
      skillNames.join(', '),
      expTitles.join(', '),
      resumeSnippet,
      ...queryParts
    ].filter(Boolean).join(' · ');
  }

  return sanitizeSensitiveText(raw).text || '';
}

function buildJobSemanticText(job = {}, jobSkills = []) {
  const skillNames = jobSkills.map((s) => s.name).join(', ');
  const raw = [
    job.title,
    job.company,
    job.location,
    skillNames,
    String(job.description || '').slice(0, 1200)
  ].filter(Boolean).join(' · ');
  return sanitizeSensitiveText(raw).text || '';
}

/**
 * Política de desempate determinista (ADR-004 §3.2):
 *  1) finalScore descendente (diferencia >= 1e-4)
 *  2) S_skills descendente
 *  3) linkStatus ('ACTIVE' > 'UNVERIFIED' > 'SIMULATED' > 'EXPIRED')
 *  4) publishedAt || postedAt descendente
 *  5) externalId || ID ascendente
 */
function compareRankedItems(a, b) {
  const scoreA = Number(a.finalScore ?? a.hybridScore ?? 0);
  const scoreB = Number(b.finalScore ?? b.hybridScore ?? 0);
  if (Math.abs(scoreA - scoreB) >= 1e-4) {
    return scoreB - scoreA;
  }

  const skillsA = Number(a.signals?.skills ?? 0);
  const skillsB = Number(b.signals?.skills ?? 0);
  if (Math.abs(skillsA - skillsB) >= 1e-4) {
    return skillsB - skillsA;
  }

  const linkA = LINK_STATUS_RANK[a.job?.linkStatus || 'UNVERIFIED'] ?? 0;
  const linkB = LINK_STATUS_RANK[b.job?.linkStatus || 'UNVERIFIED'] ?? 0;
  if (linkA !== linkB) {
    return linkB - linkA;
  }

  const dateA = String(a.job?.publishedAt || a.job?.postedAt || '');
  const dateB = String(b.job?.publishedAt || b.job?.postedAt || '');
  if (dateA !== dateB) {
    return dateB.localeCompare(dateA);
  }

  const idA = String(a.job?.externalId || a.job?.ID || a.job?.id || '');
  const idB = String(b.job?.externalId || b.job?.ID || b.job?.id || '');
  return idA.localeCompare(idB);
}

function buildHumanSummary({
  mode,
  coldStartMode,
  finalScore,
  signals,
  matchedSkills,
  missingSkills,
  rankingBackend
}) {
  const pct = Math.round(finalScore * 100);
  if (mode === 'BASELINE_B0') {
    return `Ajuste léxico base de ${pct} % según coincidencia directa con los términos de búsqueda.`;
  }

  const parts = [`Ajuste orientativo de ${pct} % (${rankingBackend}, perfil ${coldStartMode}).`];
  if (matchedSkills.length) {
    parts.push(`Coincidencias en competencias: ${matchedSkills.slice(0, 4).join(', ')}.`);
  }
  if (missingSkills.length) {
    parts.push(`Brechas detectadas: ${missingSkills.slice(0, 3).join(', ')}.`);
  }
  if (mode !== 'PROFILE_B1') {
    parts.push(`Similitud semántica: ${Math.round(signals.semantic * 100)} %.`);
  }
  return parts.join(' ');
}

/**
 * Carga de forma segura y estrictamente acotada al propietario el perfil profesional,
 * habilidades, experiencias, formación y CV principal para rankear un Watch.
 */
async function loadRankingContextForWatch(watch = {}) {
  const ownerId = watch.createdBy || null;
  if (!ownerId || !cds.entities) {
    return { watch, profile: null, skills: [], experiences: [], educations: [], primaryResume: null };
  }

  try {
    const entities = cds.entities('watch');
    if (!entities || !entities.CandidateProfiles) {
      return { watch, profile: null, skills: [], experiences: [], educations: [], primaryResume: null };
    }

    const { CandidateProfiles, ProfileSkills, ProfileExperiences, ProfileEducations, Resumes } = entities;
    let profile = null;
    if (watch.profile_ID) {
      profile = await SELECT.one.from(CandidateProfiles).where({ ID: watch.profile_ID, ownerId });
    }
    if (!profile) {
      profile = await SELECT.one.from(CandidateProfiles).where({ ownerId });
    }
    if (!profile) {
      return { watch, profile: null, skills: [], experiences: [], educations: [], primaryResume: null };
    }

    const [skills, experiences, educations, resumes] = await Promise.all([
      SELECT.from(ProfileSkills).where({ profile_ID: profile.ID }),
      SELECT.from(ProfileExperiences).where({ profile_ID: profile.ID }),
      SELECT.from(ProfileEducations).where({ profile_ID: profile.ID }),
      Resumes
        ? SELECT.from(Resumes).where({ profile_ID: profile.ID }).orderBy('isPrimary desc', 'version desc', 'modifiedAt desc').limit(1)
        : Promise.resolve([])
    ]);

    return {
      watch,
      profile,
      skills: skills || [],
      experiences: experiences || [],
      educations: educations || [],
      primaryResume: (resumes && resumes[0]) || null
    };
  } catch {
    return { watch, profile: null, skills: [], experiences: [], educations: [], primaryResume: null };
  }
}

/**
 * Motor puro y parametrizable de ranking explicable para vacantes (ADR-004).
 *
 * @param {Array<object>} jobs
 * @param {{ watch?: object, profile?: object, skills?: Array, experiences?: Array, educations?: Array, primaryResume?: object }} context
 * @param {{ mode?: string, weights?: object, embeddingProvider?: string, modelId?: string, useDbCache?: boolean, customEmbedder?: Function }} [options]
 */
async function rankJobs(jobs = [], context = {}, options = {}) {
  const mode = RANKING_MODES.includes(options.mode) ? options.mode : 'HYBRID';
  const watch = context.watch || {};
  const profile = context.profile || null;
  const skills = context.skills || [];
  const experiences = context.experiences || [];
  const educations = context.educations || [];

  const completeness = computeProfileCompleteness(profile, { experiences, educations, skills });
  const coldStartMode = completeness.coldStartMode;
  const effectiveWeights = resolveEffectiveWeights(mode, coldStartMode, options.weights || DEFAULT_WEIGHTS);
  const spec = parseQuery(watch.query || watch.name || '');
  const userSkillsSet = buildNormalizedUserSkills(skills);

  const parsedJobSkills = jobs.map((job) => parseJobExtractedSkills(job));
  const candidateSemText = buildCandidateSemanticText(context, coldStartMode);

  let semanticResult = {
    scores: jobs.map(() => 0),
    backend: mode === 'BASELINE_B0' || mode === 'PROFILE_B1' ? 'LEXICAL' : 'TFIDF',
    modelId: null,
    cacheHits: { memory: 0, db: 0, miss: 0 },
    fallbackReason: null
  };

  if ((mode === 'HYBRID_TFIDF' || mode === 'HYBRID') && jobs.length > 0) {
    const jobTexts = jobs.map((job, idx) => buildJobSemanticText(job, parsedJobSkills[idx]));
    semanticResult = await computeSemanticSimilarities(candidateSemText, jobTexts, {
      mode,
      provider: options.embeddingProvider,
      modelId: options.modelId,
      useDbCache: options.useDbCache !== false,
      customEmbedder: options.customEmbedder
    });
  }

  const baseWeights = normalizeWeightsObject(options.weights || DEFAULT_WEIGHTS);
  const profDenom = baseWeights.w3 + baseWeights.w4;

  const ranked = jobs.map((job, idx) => {
    const jobSkills = parsedJobSkills[idx];
    const sLex = computeLexicalSignal(spec, job, jobSkills);
    const sSem = (mode === 'HYBRID_TFIDF' || mode === 'HYBRID') ? round4(semanticResult.scores[idx]) : 0;
    const skillStats = computeSkillsSignal(userSkillsSet, jobSkills);
    const sSkills = skillStats.score;
    const prefStats = computePreferencesSignal(profile, watch, job);
    const sPref = prefStats.score;

    const finalScore = round4(
      effectiveWeights.w1 * sLex
      + effectiveWeights.w2 * sSem
      + effectiveWeights.w3 * sSkills
      + effectiveWeights.w4 * sPref
    );

    const profileFitScore = coldStartMode === 'QUERY_ONLY'
      ? round4(sPref)
      : round4(profDenom > 0 ? (baseWeights.w3 * sSkills + baseWeights.w4 * sPref) / profDenom : 0.5 * sSkills + 0.5 * sPref);

    const signals = {
      lexical: sLex,
      semantic: sSem,
      skills: sSkills,
      preferences: sPref
    };

    const explanation = {
      rankingMode: ABLATION_VARIANT_MAP[mode] || mode,
      rankingModeCode: mode,
      rankingBackend: semanticResult.backend,
      modelId: semanticResult.modelId || null,
      fallbackReason: semanticResult.fallbackReason || null,
      coldStartMode,
      finalScore,
      weights: effectiveWeights,
      signals,
      matchedSkills: skillStats.matchedSkills,
      missingSkills: skillStats.missingSkills,
      preferenceNotes: prefStats.notes,
      preferenceDetail: prefStats.detail,
      humanSummary: buildHumanSummary({
        mode,
        coldStartMode,
        finalScore,
        signals,
        matchedSkills: skillStats.matchedSkills,
        missingSkills: skillStats.missingSkills,
        rankingBackend: semanticResult.backend
      }),
      disclaimer: CAREER_SUPPORT_DISCLAIMER
    };

    return {
      job,
      baselineScore: sLex,
      semanticScore: sSem,
      profileFitScore,
      hybridScore: finalScore,
      finalScore,
      signals,
      weights: effectiveWeights,
      explanation,
      scoreExplanationJson: JSON.stringify(explanation)
    };
  });

  ranked.sort(compareRankedItems);

  return {
    ranked,
    mode,
    ablationVariant: ABLATION_VARIANT_MAP[mode] || mode,
    rankingBackend: semanticResult.backend,
    modelId: semanticResult.modelId,
    coldStartMode,
    weights: effectiveWeights,
    fallbackReason: semanticResult.fallbackReason,
    cacheHits: semanticResult.cacheHits
  };
}

module.exports = {
  RANKING_MODES,
  ABLATION_VARIANT_MAP,
  DEFAULT_WEIGHTS,
  SENIORITY_ORDER,
  LINK_STATUS_RANK,
  resolveEffectiveWeights,
  computeLexicalSignal,
  computeSkillsSignal,
  computePreferencesSignal,
  buildCandidateSemanticText,
  compareRankedItems,
  loadRankingContextForWatch,
  rankJobs
};
