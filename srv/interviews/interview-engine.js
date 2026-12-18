/**
 * Motor de simulación de entrevistas escritas y evaluación por rúbrica STAR (Iteración 3.5).
 *
 * Alcance estricto (ADR-005):
 *  - Evalúa únicamente respuestas escritas (sin audio, video, biometría ni detección emocional).
 *  - Aplica barrera de privacidad no bloqueante antes de analizar/vectorizar.
 *  - Evalúa 4 dimensiones normalizadas (0–100): claridad, cobertura de competencias
 *    (taxonomía + embeddings), estructura STAR (Situación, Tarea, Acción, Resultado)
 *    e impacto cuantificable.
 */
const { normalize } = require('../monitoring/matching');
const { extractSkillsFromText, normalizeSkill } = require('../ai/skills-taxonomy');
const { computeSemanticSimilarities } = require('../ai/embeddings');
const { CAREER_SUPPORT_DISCLAIMER } = require('../ai/guardrails');
const { generateStructuredJson } = require('../ai/llm-adapter');
const { inspectResumePrivacy } = require('../resume/resume-analyzer');
const {
  mapToPilotSector,
  VALID_INTERVIEW_TYPES,
  VALID_SENIORITIES,
  selectQuestionsForSession
} = require('./question-bank');

const round2 = (n) => Number((Number(n) || 0).toFixed(2));
const clamp100 = (n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

const DISCOURSE_CONNECTORS_REGEX = /\b(?:primero|luego|despues|ademas|por ejemplo|sin embargo|debido a|por lo tanto|finalmente|como resultado|en primer lugar|para ello|con el fin de|first|then|second|however|because|therefore|for example|finally|as a result|in addition)\b/gi;

// RegEx ejecutadas SIEMPRE sobre texto normalizado NFD sin acentos (evita fallo de \b tras tildes en ES)
const STAR_REGEX = {
  situation: /\b(?:cuando|en el proyecto|en mi rol|en la empresa|en el equipo|enfrentabamos|enfrente|situacion|contexto|escenario|teniamos|surgio|problema|necesidad|cliente|cuando trabajaba|when|while|during|in my role|context|situation|faced|project|scenario)\b/i,
  task: /\b(?:mi objetivo|objetivo|responsabilidad|responsable|debia|tenia que|meta|reto|desafio|encargado|mi rol era|se requeria|asignaron|task|goal|objective|responsible|challenge|needed to|assigned)\b/i,
  action: /\b(?:lidere|disene|implemente|optimice|coordine|analice|construi|cree|propuse|decidi|automatice|gestione|negocie|ejecute|desarrolle|refactorice|capacite|realice|aplique|configure|elabore|estructure|revise|estableci|diagnostique|led|designed|implemented|optimized|coordinated|analyzed|built|created|proposed|decided|automated|managed|developed|resolved|executed|defined)\b/i,
  result: /\b(?:logre|logramos|resultado|reduje|redujimos|aumente|incremente|mejore|mejoramos|conseguimos|impacto|entregue|entregamos|ahorramos|evitamos|finalmente|alcanzamos|permitio|se obtuvo|result|outcome|achieved|reduced|increased|improved|delivered|saved|impact)\b/i
};

const METRIC_EVIDENCE_REGEXES = [
  /\b\d+(?:[.,]\d+)?\s*(?:%|por ciento|percent|puntos porcentuales)\b/gi,
  /(?:\$|usd|cop|eur|mxn)\s*\d[\d.,]*(?:\s*[kKmMbB])?/gi,
  /\b\d+(?:[.,]\d+)?x\b/gi,
  /\b\d[\d.,]*\+?\s+(?:usuarios|clientes|personas|equipos|proyectos|horas|dias|semanas|meses|anos|tickets|transacciones|ordenes|estudiantes|pacientes|entregas|solicitudes|endpoints|pruebas|unidades|users|clients|customers|projects|hours|days|weeks|months|years|people|teams|tickets|transactions|orders|students|patients|deliverables|requests)\b/gi
];

const DELIVERABLE_EVIDENCE_REGEX = /\b(?:dashboard|arquitectura|protocolo|pipeline|manual|reporte|informe|kpi|sla|roi|presupuesto|cronograma|plan|modelo|api|microservicio|pruebas automatizadas|documentacion|tablero|politica|auditoria|playbook|workflow|script)\b/gi;

const QUALITATIVE_OUTCOME_REGEX = /\b(?:exito|satisfaccion|cumplimos|puntual|estable|estabilidad|adopcion|calidad|confianza|eficiencia|sin incidentes|cero errores|on time|quality|efficiency|adoption|stable)\b/i;

function parseJsonArraySafe(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseJsonObjectSafe(raw) {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function serializeRubricCompact(rubricObj) {
  const clone = JSON.parse(JSON.stringify(rubricObj));
  let json = JSON.stringify(clone);
  if (json.length <= 950) return json;

  while (json.length > 950 && (clone.missingSignals.length > 2 || clone.coveredSignals.length > 2)) {
    if (clone.missingSignals.length >= clone.coveredSignals.length && clone.missingSignals.length > 2) {
      clone.missingSignals.pop();
    } else if (clone.coveredSignals.length > 2) {
      clone.coveredSignals.pop();
    }
    json = JSON.stringify(clone);
  }
  if (json.length > 950) {
    clone.coveredSignals = clone.coveredSignals.slice(0, 2);
    clone.missingSignals = clone.missingSignals.slice(0, 2);
    json = JSON.stringify(clone);
  }
  return json.slice(0, 950);
}

/**
 * Genera una lista parametrizada de 3 a 6 preguntas escritas para una sesión
 * de entrevista vinculada a una vacante (priorizando brechas del CV) o de práctica libre.
 */
async function generateSessionQuestions({
  jobPosting = null,
  latestResumeAnalysis = null,
  profile = null,
  profileSkills = [],
  targetRole = null,
  targetSector = null,
  seniority = null,
  interviewType = 'MIXED',
  questionCount = 5,
  llmOptions = {}
} = {}) {
  const effectiveRole = String(
    targetRole
    || (jobPosting && jobPosting.title)
    || (profile && profile.targetRoles && String(profile.targetRoles).split(',')[0])
    || (profile && profile.headline)
    || 'Profesional'
  ).trim().slice(0, 200);

  const pilotSector = mapToPilotSector(
    targetSector
    || (profile && profile.targetSector)
    || (jobPosting && `${jobPosting.title || ''} ${jobPosting.description || ''}`)
  );

  const rawSeniority = String(
    seniority
    || (jobPosting && jobPosting.seniority)
    || (profile && profile.seniority)
    || 'MID'
  ).toUpperCase();
  const effectiveSeniority = VALID_SENIORITIES.includes(rawSeniority) ? rawSeniority : 'MID';

  const rawType = String(interviewType || 'MIXED').toUpperCase();
  const effectiveType = VALID_INTERVIEW_TYPES.includes(rawType) ? rawType : 'MIXED';

  const gapSkills = latestResumeAnalysis
    ? parseJsonArraySafe(latestResumeAnalysis.missingSkillsJson)
    : [];

  let jobSkills = [];
  if (jobPosting) {
    const parsedJobSkills = parseJsonArraySafe(jobPosting.extractedSkillsJson)
      .map((s) => (typeof s === 'string' ? s : s && s.name))
      .filter(Boolean);
    if (parsedJobSkills.length) {
      jobSkills = parsedJobSkills;
    } else {
      jobSkills = extractSkillsFromText(`${jobPosting.title || ''} ${jobPosting.description || ''}`, { limit: 10 })
        .map((s) => s.name);
    }
  }

  const profileSkillNames = (profileSkills || [])
    .map((s) => (typeof s === 'string' ? s : s && s.name))
    .filter(Boolean);

  let questions = selectQuestionsForSession({
    targetRole: effectiveRole,
    targetSector: pilotSector,
    seniority: effectiveSeniority,
    interviewType: effectiveType,
    questionCount,
    gapSkills,
    jobSkills,
    profileSkills: profileSkillNames
  });

  let aiMode = 'RULES_LOCAL';
  let sessionSourceTrace = jobPosting
    ? `JOB:${pilotSector}:${effectiveSeniority}${gapSkills.length ? ':CV_GAPS' : ''}`
    : `PROFILE:${pilotSector}:${effectiveSeniority}`;

  // Gancho opcional gobernado para refinar preguntas con LLM (desactivado por defecto)
  if (llmOptions && llmOptions.useLlmIfConfigured) {
    const llmRes = await generateStructuredJson({
      systemPrompt:
        'Eres un mentor de empleabilidad. Refina ligeramente la claridad de las preguntas de entrevista escrita manteniendo su competencia objetivo y devuelve {"questions":[{"orderIndex":1,"questionText":"..."}]}.',
      userPayload: {
        role: effectiveRole,
        sector: pilotSector,
        seniority: effectiveSeniority,
        interviewType: effectiveType,
        questions: questions.map((q) => ({
          orderIndex: q.orderIndex,
          competency: q.competency,
          questionText: q.questionText
        }))
      },
      allowExternalLlm: Boolean(llmOptions.allowExternalLlm),
      hasPrivacyConsent: Boolean(profile && profile.privacyConsentAt),
      configOverride: llmOptions.configOverride,
      fetchImpl: llmOptions.fetchImpl,
      validateOutput: (parsed) => Array.isArray(parsed.questions) && parsed.questions.length > 0
    });

    if (llmRes.usedLlm && llmRes.data && Array.isArray(llmRes.data.questions)) {
      const byOrder = new Map(
        llmRes.data.questions
          .filter((item) => item && item.orderIndex && typeof item.questionText === 'string' && item.questionText.trim().length >= 15)
          .map((item) => [Number(item.orderIndex), item.questionText.trim().slice(0, 1000)])
      );
      if (byOrder.size > 0) {
        questions = questions.map((q) => (byOrder.has(q.orderIndex)
          ? {
              ...q,
              questionText: byOrder.get(q.orderIndex),
              sourceTrace: `LLM_ASSISTED:${llmRes.provider}`.slice(0, 255)
            }
          : q));
        aiMode = 'LLM_ASSISTED';
        sessionSourceTrace = `${sessionSourceTrace}|LLM_ASSISTED:${llmRes.provider}`.slice(0, 255);
      }
    }
  }

  return {
    questions,
    aiMode,
    sessionSourceTrace: sessionSourceTrace.slice(0, 255),
    pilotSector,
    effectiveRole,
    effectiveSeniority,
    effectiveType
  };
}

function scoreClarity(sanitizedText, normText) {
  const words = normText ? normText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  if (wordCount === 0) return { score: 0, wordCount: 0, sentenceCount: 0 };

  const uniqueRatio = new Set(words).size / wordCount;
  const sentences = sanitizedText
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);
  const sentenceCount = Math.max(sentences.length, wordCount >= 12 ? 1 : 0);

  const connectorMatches = normText.match(DISCOURSE_CONNECTORS_REGEX) || [];
  let score = 0;

  if (wordCount < 8) {
    score = 12;
  } else if (wordCount < 15) {
    score = 26;
  } else if (wordCount < 30) {
    score = 45 + Math.min(10, sentenceCount * 5);
  } else {
    // Base 52 + longitud (hasta 22) + estructura de oraciones (hasta 14) + conectores (hasta 12)
    const lengthBonus = Math.min(22, Math.round(((wordCount - 30) / 70) * 22));
    const structureBonus = Math.min(14, sentenceCount * 5);
    const connectorBonus = Math.min(12, connectorMatches.length * 4);
    score = 52 + lengthBonus + structureBonus + connectorBonus;
  }

  if (wordCount >= 15 && uniqueRatio < 0.35) {
    score = Math.max(15, score - 25);
  }

  return { score: clamp100(score), wordCount, sentenceCount };
}

function scoreStarStructure(normText, wordCount) {
  if (!normText || wordCount < 6) {
    return {
      score: 0,
      components: { situation: false, task: false, action: false, result: false }
    };
  }

  const components = {
    situation: STAR_REGEX.situation.test(normText),
    task: STAR_REGEX.task.test(normText),
    action: STAR_REGEX.action.test(normText),
    result: STAR_REGEX.result.test(normText)
  };

  let hitCount = Object.values(components).filter(Boolean).length;
  let score = hitCount * 25;
  if (wordCount < 15) {
    score = Math.min(score, 25);
  } else if (wordCount < 25) {
    score = Math.min(score, 50);
  }

  return { score: clamp100(score), components };
}

function scoreQuantifiableImpact(sanitizedText, normText, wordCount) {
  if (!normText || wordCount < 6) {
    return { score: 0, metricHits: 0, deliverableHits: 0 };
  }

  let metricHits = 0;
  for (const regex of METRIC_EVIDENCE_REGEXES) {
    const matches = sanitizedText.match(regex) || normText.match(regex) || [];
    metricHits += matches.length;
  }
  const deliverableMatches = normText.match(DELIVERABLE_EVIDENCE_REGEX) || [];
  const deliverableHits = new Set(deliverableMatches.map((m) => m.toLowerCase())).size;
  const hasQualitativeResult = QUALITATIVE_OUTCOME_REGEX.test(normText) || STAR_REGEX.result.test(normText);

  let score = 0;
  if (metricHits >= 2) {
    score = Math.min(100, 88 + Math.min(12, deliverableHits * 6));
  } else if (metricHits === 1) {
    score = Math.min(92, 75 + Math.min(15, deliverableHits * 7));
  } else if (deliverableHits >= 2) {
    score = 52;
  } else if (deliverableHits === 1) {
    score = 40;
  } else if (hasQualitativeResult) {
    score = 22;
  } else {
    score = 5;
  }

  if (wordCount < 15) {
    score = Math.min(score, 25);
  }

  return { score: clamp100(score), metricHits, deliverableHits };
}

async function scoreCompetencyCoverage(question, sanitizedText, normText, wordCount, embeddingOptions = {}) {
  const expectedSignals = parseJsonArraySafe(question && (question.expectedSignalsJson || question.expectedSignals));
  const competency = String((question && question.competency) || '').trim();
  const extractedSkills = extractSkillsFromText(sanitizedText, { limit: 25 });
  const extractedSet = new Set(extractedSkills.map((s) => s.normalizedName));

  const coveredSignals = [];
  const missingSignals = [];

  for (const signal of expectedSignals) {
    const normSig = normalize(String(signal || ''));
    if (!normSig) continue;
    const skillNorm = normalizeSkill(String(signal));
    const tokens = normSig.split(/\s+/).filter((t) => t.length >= 3);
    const matchedDirect = normText.includes(normSig)
      || (skillNorm && extractedSet.has(skillNorm))
      || (tokens.length >= 2 && tokens.every((t) => normText.includes(t)));

    if (matchedDirect) coveredSignals.push(String(signal));
    else missingSignals.push(String(signal));
  }

  const lexicalRatio = expectedSignals.length > 0
    ? coveredSignals.length / expectedSignals.length
    : (extractedSkills.length > 0 ? Math.min(1, extractedSkills.length / 3) : (wordCount >= 30 ? 0.5 : 0.2));

  const referenceText = [competency, question && question.questionText, expectedSignals.join(', ')]
    .filter(Boolean)
    .join('. ');

  const simRes = await computeSemanticSimilarities(sanitizedText, [referenceText], {
    mode: embeddingOptions.mode || 'HYBRID',
    ...embeddingOptions
  });

  const semanticSim = (simRes.scores && simRes.scores[0]) || 0;
  // Escala práctica de similitud coseno: >= 0.65 ya es muy alta en textos de respuesta vs pregunta
  const semanticNorm = Math.min(1, semanticSim / 0.65);

  let rawPct = (0.60 * lexicalRatio + 0.40 * semanticNorm) * 100;
  if (extractedSkills.length > 0 && expectedSignals.length > 0) {
    rawPct = Math.min(100, rawPct + Math.min(12, extractedSkills.length * 4));
  }
  if (wordCount < 12) {
    rawPct = Math.min(rawPct, 32);
  }

  return {
    score: clamp100(rawPct),
    coveredSignals,
    missingSignals,
    semanticSimilarity: Number(semanticSim.toFixed(4)),
    semanticBackend: simRes.backend || 'TFIDF_FALLBACK',
    aiMode: simRes.backend === 'ONNX_MINILM' ? 'HYBRID_EMBEDDINGS' : 'RULES_LOCAL'
  };
}

function getWeightsForType(interviewType) {
  const t = String(interviewType || 'MIXED').toUpperCase();
  if (t === 'BEHAVIORAL') {
    return { clarity: 0.20, competency: 0.25, star: 0.35, impact: 0.20 };
  }
  if (t === 'TECHNICAL') {
    return { clarity: 0.20, competency: 0.45, star: 0.15, impact: 0.20 };
  }
  return { clarity: 0.20, competency: 0.35, star: 0.25, impact: 0.20 };
}

function buildImprovementTips({
  clarityRes,
  competencyRes,
  starRes,
  impactRes,
  interviewType,
  privacyWarnings
}) {
  const tips = [];

  if (clarityRes.wordCount < 35) {
    tips.push('Amplía tu respuesta (ideal entre 60 y 180 palabras) conectando contexto, decisión personal y resultado en párrafos claros.');
  }

  const missingStarLabels = [];
  if (!starRes.components.situation) missingStarLabels.push('Situación/Contexto');
  if (!starRes.components.task) missingStarLabels.push('Tarea/Objetivo');
  if (!starRes.components.action) missingStarLabels.push('Acción personal directa');
  if (!starRes.components.result) missingStarLabels.push('Resultado obtenido');

  if (missingStarLabels.length > 0 && (interviewType !== 'TECHNICAL' || starRes.score < 50)) {
    tips.push(`Completa la estructura STAR reforzando: ${missingStarLabels.join(', ')}.`);
  }

  if (competencyRes.missingSignals.length > 0 && competencyRes.score < 80) {
    tips.push(`Integra explícitamente en tu explicación aspectos clave esperados para esta competencia: ${competencyRes.missingSignals.slice(0, 3).join(', ')}.`);
  }

  if (impactRes.score < 65) {
    tips.push('Agrega evidencia cuantificable real (porcentajes de mejora, tiempos ahorrados, presupuesto, volumen de usuarios o entregable verificado) sin inventar cifras.');
  }

  if (privacyWarnings && privacyWarnings.length > 0) {
    tips.push('Evita mencionar datos personales o sensibles en tus respuestas de entrevista (cédula, edad, dirección exacta o estado civil); no aportan valor ni se evalúan.');
  }

  if (!tips.length) {
    tips.push('Excelente respuesta estructurada; como práctica adicional, prepara una versión resumida de 45 segundos manteniendo tus métricas clave.');
  }

  return tips;
}

function buildFeedbackText({ overallScore, clarityRes, competencyRes, starRes, impactRes }) {
  const strengths = [];
  const gaps = [];

  if (clarityRes.score >= 70) strengths.push('buena claridad y desarrollo');
  else gaps.push('mayor desarrollo y cohesión');

  if (competencyRes.score >= 70) strengths.push('sólida cobertura de la competencia objetivo');
  else gaps.push('profundizar en las señales técnicas/funcionales esperadas');

  if (starRes.score >= 75) strengths.push('estructura STAR completa');
  else gaps.push('completar los 4 pasos STAR (Situación, Tarea, Acción, Resultado)');

  if (impactRes.score >= 70) strengths.push('respaldo con impacto cuantificable');
  else gaps.push('incorporar métricas o entregables verificables');

  const bandLabel = overallScore >= 75
    ? 'Respuesta sólida'
    : (overallScore >= 50 ? 'Respuesta en progreso' : 'Respuesta inicial por fortalecer');

  const posText = strengths.length ? `Destaca por: ${strengths.join(', ')}.` : '';
  const negText = gaps.length ? `Oportunidades de mejora: ${gaps.join('; ')}.` : 'Sin brechas críticas detectadas en la rúbrica.';

  return `${bandLabel} (${overallScore}/100). ${posText} ${negText}`.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Evalúa una respuesta escrita de entrevista bajo la rúbrica STAR de 4 dimensiones.
 */
async function evaluateAnswer({
  question,
  userAnswer,
  interviewType = 'MIXED',
  embeddingOptions = {},
  llmOptions = {}
} = {}) {
  const { sanitizedText, privacyWarnings } = inspectResumePrivacy(String(userAnswer || ''));
  const normText = normalize(sanitizedText);

  const clarityRes = scoreClarity(sanitizedText, normText);
  const starRes = scoreStarStructure(normText, clarityRes.wordCount);
  const impactRes = scoreQuantifiableImpact(sanitizedText, normText, clarityRes.wordCount);
  const competencyRes = await scoreCompetencyCoverage(
    question,
    sanitizedText,
    normText,
    clarityRes.wordCount,
    embeddingOptions
  );

  const w = getWeightsForType(interviewType);
  const overallScore = round2(
    w.clarity * clarityRes.score
    + w.competency * competencyRes.score
    + w.star * starRes.score
    + w.impact * impactRes.score
  );

  let aiMode = competencyRes.aiMode;
  let feedbackText = buildFeedbackText({
    overallScore,
    clarityRes,
    competencyRes,
    starRes,
    impactRes
  });
  let improvementTips = buildImprovementTips({
    clarityRes,
    competencyRes,
    starRes,
    impactRes,
    interviewType,
    privacyWarnings
  });

  // Refinamiento opcional y gobernado de redacción de retroalimentación (desactivado por defecto)
  if (llmOptions && llmOptions.useLlmIfConfigured) {
    const llmRes = await generateStructuredJson({
      systemPrompt:
        'Eres un mentor de entrevistas laborales. Redacta retroalimentación constructiva en español sin inventar habilidades ni prometer contratación. Devuelve JSON: {"feedbackText":"...","improvementTips":["..."]}.',
      userPayload: {
        competency: question && question.competency,
        rubricScores: {
          clarity: clarityRes.score,
          competencyCoverage: competencyRes.score,
          starStructure: starRes.score,
          quantifiableImpact: impactRes.score,
          overallScore
        },
        answer: sanitizedText,
        draftTips: improvementTips
      },
      allowExternalLlm: Boolean(llmOptions.allowExternalLlm),
      hasPrivacyConsent: Boolean(llmOptions.hasPrivacyConsent),
      configOverride: llmOptions.configOverride,
      fetchImpl: llmOptions.fetchImpl,
      validateOutput: (parsed) => typeof parsed.feedbackText === 'string' && parsed.feedbackText.trim().length >= 10
    });
    if (llmRes.usedLlm && llmRes.data) {
      feedbackText = llmRes.data.feedbackText.trim();
      if (Array.isArray(llmRes.data.improvementTips) && llmRes.data.improvementTips.length) {
        improvementTips = llmRes.data.improvementTips
          .map((t) => String(t || '').trim())
          .filter(Boolean)
          .slice(0, 5);
      }
      aiMode = 'LLM_ASSISTED';
    }
  }

  const rubricScores = {
    clarity: clarityRes.score,
    competencyCoverage: competencyRes.score,
    starStructure: starRes.score,
    quantifiableImpact: impactRes.score,
    overallScore,
    wordCount: clarityRes.wordCount,
    star: starRes.components,
    coveredSignals: competencyRes.coveredSignals,
    missingSignals: competencyRes.missingSignals,
    aiMode,
    semanticBackend: competencyRes.semanticBackend
  };

  return {
    sanitizedAnswer: sanitizedText,
    rubricScores,
    rubricScoresJson: serializeRubricCompact(rubricScores),
    overallScore,
    feedbackText,
    improvementTips,
    improvementTipsJson: JSON.stringify(improvementTips),
    privacyWarnings,
    aiMode,
    semanticBackend: competencyRes.semanticBackend,
    disclaimer: CAREER_SUPPORT_DISCLAIMER
  };
}

/**
 * Consolida el resumen de sesión de entrevista a partir de las preguntas respondidas.
 */
function buildSessionSummary({ session = {}, questions = [] } = {}) {
  const ordered = [...(questions || [])].sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
  const answered = [];
  const strengths = [];
  const areasToImprove = [];

  let sumOverall = 0;
  let sumClarity = 0;
  let sumCompetency = 0;
  let sumStar = 0;
  let sumImpact = 0;

  for (const q of ordered) {
    const rubric = parseJsonObjectSafe(q.rubricScoresJson);
    if (q.answeredAt && rubric) {
      const qScore = Number(rubric.overallScore || 0);
      answered.push(q);
      sumOverall += qScore;
      sumClarity += Number(rubric.clarity || 0);
      sumCompetency += Number(rubric.competencyCoverage || 0);
      sumStar += Number(rubric.starStructure || 0);
      sumImpact += Number(rubric.quantifiableImpact || 0);

      if (qScore >= 70 && q.competency) strengths.push(q.competency);
      else if (qScore < 65 && q.competency) areasToImprove.push(q.competency);
    } else if (q.competency) {
      areasToImprove.push(`${q.competency} (sin responder)`);
    }
  }

  const answeredCount = answered.length;
  const overallScore = answeredCount > 0 ? round2(sumOverall / answeredCount) : 0;
  const dimensionAverages = answeredCount > 0
    ? {
        clarity: Math.round(sumClarity / answeredCount),
        competencyCoverage: Math.round(sumCompetency / answeredCount),
        starStructure: Math.round(sumStar / answeredCount),
        quantifiableImpact: Math.round(sumImpact / answeredCount)
      }
    : { clarity: 0, competencyCoverage: 0, starStructure: 0, quantifiableImpact: 0 };

  const lines = [];
  lines.push(
    `Simulación escrita para "${session.targetRole || 'Rol objetivo'}" (${session.interviewType || 'MIXED'}): `
    + `${answeredCount}/${ordered.length} preguntas respondidas — Puntaje consolidado: ${overallScore}/100.`
  );
  if (answeredCount > 0) {
    lines.push(
      `Promedios por dimensión: Claridad ${dimensionAverages.clarity}/100, `
      + `Competencias ${dimensionAverages.competencyCoverage}/100, `
      + `Estructura STAR ${dimensionAverages.starStructure}/100, `
      + `Impacto cuantificable ${dimensionAverages.quantifiableImpact}/100.`
    );
  }
  if (strengths.length) {
    lines.push(`Fortalezas observadas: ${[...new Set(strengths)].join(', ')}.`);
  }
  if (areasToImprove.length) {
    lines.push(`Competencias sugeridas para reforzar: ${[...new Set(areasToImprove)].join(', ')}.`);
  }
  if (answeredCount > 0 && dimensionAverages.starStructure < 70) {
    lines.push('Siguiente paso recomendado: estructura tus casos explicando explícitamente Situación, Tarea, tu Acción directa y el Resultado.');
  } else if (answeredCount > 0 && dimensionAverages.quantifiableImpact < 65) {
    lines.push('Siguiente paso recomendado: respalda tus logros con cifras verificables o entregables concretos.');
  } else if (answeredCount === 0) {
    lines.push('Siguiente paso recomendado: responde al menos una pregunta escrita para recibir evaluación detallada por rúbrica STAR.');
  } else {
    lines.push('Siguiente paso recomendado: practica preguntas sobre las competencias que aún tienen oportunidades de refuerzo.');
  }
  lines.push(CAREER_SUPPORT_DISCLAIMER);

  return {
    overallScore,
    answeredCount,
    totalQuestions: ordered.length,
    dimensionAverages,
    strengths: [...new Set(strengths)],
    areasToImprove: [...new Set(areasToImprove)],
    summaryFeedback: lines.join('\n'),
    disclaimer: CAREER_SUPPORT_DISCLAIMER
  };
}

module.exports = {
  generateSessionQuestions,
  evaluateAnswer,
  buildSessionSummary,
  parseJsonArraySafe,
  parseJsonObjectSafe
};
