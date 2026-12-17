/**
 * Motor de análisis de hoja de vida (Iteración 3.4).
 *
 * Evalúa calidad estructural ES/EN, detecta datos sensibles/personales innecesarios
 * (ADR-005 / Ley 1581), extrae competencias con `skills-taxonomy.js`, calcula similitud
 * semántica con `embeddings.js`, diferencia brechas de visibilidad (`PROFILE_SYNC`) frente
 * a brechas reales y genera sugerencias accionables trazables sin inventar experiencia.
 */
const { tokenize, normalize } = require('../monitoring/matching');
const { normalizeSkill, findCanonicalSkill, extractSkillsFromText } = require('../ai/skills-taxonomy');
const { computeSemanticSimilarities } = require('../ai/embeddings');
const { CAREER_SUPPORT_DISCLAIMER, sanitizeSensitiveText } = require('../ai/guardrails');

const SECTOR_CORE_SKILLS = {
  SOFTWARE_IT: ['SAP BTP', 'Node.js', 'TypeScript', 'Python', 'SQL', 'REST API', 'Docker', 'Git', 'Scrum', 'CI/CD'],
  BUSINESS_FINANCE: ['FP&A', 'Financial Modeling', 'Microsoft Excel', 'NIIF / IFRS', 'KPIs', 'Financial Audit', 'Power BI'],
  MARKETING_SALES: ['Digital Marketing', 'SEO', 'SEM', 'Google Analytics', 'CRM', 'B2B Sales', 'Content Marketing'],
  OPERATIONS_LOGISTICS: ['Supply Chain', 'Inventory Management', 'Logistics', 'Lean Manufacturing', 'Quality Management', 'KPIs', 'Procurement'],
  EDUCATION_HEALTH: ['Instructional Design', 'E-Learning', 'Teaching & Pedagogy', 'Occupational Health & Safety', 'Clinical Care', 'Communication']
};

function mapCategoryToPilotSector(targetSector) {
  const code = String(targetSector || '').toUpperCase();
  if (['JOB_SAP_ERP', 'JOB_SOFTWARE_DEV', 'JOB_CLOUD_DEVOPS', 'JOB_DATA_AI', 'JOB_CYBERSECURITY', 'JOB_PRODUCT_AGILE'].includes(code)) {
    return 'SOFTWARE_IT';
  }
  if (['JOB_BUSINESS_FINANCE', 'JOB_ADMIN_HR'].includes(code)) return 'BUSINESS_FINANCE';
  if (['JOB_MARKETING_SALES', 'JOB_DESIGN_CREATIVE'].includes(code)) return 'MARKETING_SALES';
  if (['JOB_OPERATIONS_LOGISTICS', 'JOB_ENGINEERING_INDUSTRIAL'].includes(code)) return 'OPERATIONS_LOGISTICS';
  if (['JOB_EDUCATION_LEGAL', 'JOB_HEALTH_SCIENCE'].includes(code)) return 'EDUCATION_HEALTH';
  return null;
}

const ADDRESS_LINE_REGEX = /\b(?:direcci[oó]n(?:\s+de\s+residencia)?|domicilio|home\s+address|street\s+address|address)\s*[:=\-]?\s*(?:calle|cll?\.?|carrera|cra?\.?|avenida|av\.?|transversal|tv\.?|diagonal|dg\.?|manzana|mz\.?|apt\.?|#)?[^\n;|]{4,60}/gi;
const STREET_PATTERN_REGEX = /\b(?:calle|cll\.?|carrera|cra\.?|transversal|diagonal|avenida)\s+\d{1,3}[a-z]?(?:\s*(?:#|no\.?|nro\.?)\s*\d{1,3}[a-z]?(?:\s*-\s*\d{1,3})?)\b/gi;

const PRIVACY_WARNING_MESSAGES = {
  edad: 'Evita incluir tu edad en la hoja de vida; WATCH la excluye del análisis para prevenir sesgos.',
  fecha_nacimiento: 'Retira tu fecha de nacimiento; no aporta valor profesional y no se utiliza en el ranking.',
  estado_civil: 'No es necesario incluir el estado civil en tu hoja de vida.',
  genero: 'Evita declarar género o sexo explícitamente en el CV; no influye en recomendaciones.',
  documento_identidad: 'Por seguridad, elimina números de cédula o documento de identidad de tu hoja de vida.',
  estrato: 'El estrato socioeconómico es un dato sensible innecesario y debe omitirse del CV.',
  religion: 'Evita incluir afiliación o creencias religiosas en tu hoja de vida.',
  orientacion_sexual: 'Evita incluir orientación sexual en el contenido de tu hoja de vida.',
  afiliacion_politica: 'Evita incluir afiliación política o sindical en el CV.',
  direccion_exacta: 'Por privacidad, reemplaza direcciones domiciliarias exactas por solo ciudad y país.'
};

const SECTION_PATTERNS = {
  summary: /(?:^|\n|\b)(?:resumen|perfil(?:\s+profesional)?|sobre\s+m[ií]|extracto|summary|professional\s+profile|about\s+me|objective)\b/i,
  experience: /(?:^|\n|\b)(?:experiencia(?:\s+laboral|\s+profesional)?|trayectoria|historial\s+laboral|work\s+experience|professional\s+experience|experience|employment)\b/i,
  education: /(?:^|\n|\b)(?:educaci[oó]n|formaci[oó]n(?:\s+acad[eé]mica)?|estudios|t[ií]tulos|certificaciones|education|academic\s+background|certifications)\b/i,
  skills: /(?:^|\n|\b)(?:habilidades|competencias|conocimientos|herramientas|tecnolog[ií]as|skills|technical\s+skills|competencies|tools|tech\s+stack)\b/i
};

const ACTION_VERBS_REGEX = /\b(?:lidere|liderar|disene|disenar|implemente|implementar|optimice|optimizar|reduje|reducir|incremente|aumente|automatice|automatizar|gestione|gestionar|coordine|coordinar|desarrolle|desarrollar|construi|construir|dirigi|dirigir|analice|analizar|mejore|mejorar|negocie|negociar|capacite|mentore|entregue|lance|estructure|logre|led|designed|implemented|optimized|reduced|increased|automated|managed|coordinated|developed|built|directed|analyzed|improved|negotiated|mentored|delivered|launched|architected|achieved|spearheaded|streamlined)\b/gi;

const METRIC_PATTERNS = [
  /\b\d+(?:[.,]\d+)?\s*%/g,
  /(?:\$|USD|COP|EUR|MXN)\s*\d[\d.,]*(?:\s*[kKmMbB])?/gi,
  /\b\d+(?:[.,]\d+)?x\b/gi,
  /\b\d[\d.,]*\+?\s+(?:usuarios|clientes|proyectos|horas|d[ií]as|semanas|meses|a[ñn]os|personas|equipos|tickets|transacciones|ordenes|órdenes|estudiantes|pacientes|entregas|users|clients|customers|projects|hours|days|weeks|months|years|people|teams|tickets|transactions|orders|students|patients|deliverables)\b/gi
];

const KEYWORD_STOPWORDS = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'en', 'y', 'o', 'u', 'para', 'por', 'con', 'sin', 'sobre', 'entre',
  'un', 'una', 'unos', 'unas', 'al', 'se', 'su', 'sus', 'es', 'son', 'ser', 'como', 'mas', 'pero', 'que',
  'este', 'esta', 'estos', 'estas', 'nos', 'tu', 'te', 'mi', 'mis', 'muy', 'bien', 'cada', 'donde', 'quien',
  'empresa', 'vacante', 'oferta', 'equipo', 'trabajo', 'buscamos', 'requisitos', 'requisito', 'experiencia',
  'funciones', 'responsabilidades', 'habilidades', 'conocimientos', 'perfil', 'cargo', 'rol', 'area', 'modalidad',
  'remoto', 'remota', 'hibrido', 'hibrida', 'presencial', 'tiempo', 'completo', 'contrato', 'salario', 'beneficios',
  'the', 'of', 'and', 'or', 'for', 'in', 'a', 'an', 'with', 'to', 'on', 'at', 'by', 'from', 'is', 'are', 'be',
  'as', 'this', 'that', 'these', 'those', 'will', 'you', 'we', 'our', 'your', 'their', 'about', 'into', 'across',
  'company', 'team', 'role', 'position', 'job', 'work', 'looking', 'seeking', 'requirements', 'required',
  'preferred', 'responsibilities', 'skills', 'experience', 'years', 'year', 'ability', 'strong', 'good',
  'apply', 'remote', 'hybrid', 'onsite', 'full', 'time', 'part', 'plus', 'bonus', 'join', 'based'
]);

const round2 = (n) => Number((Number(n) || 0).toFixed(2));

/**
 * Inspecciona y sanea posibles datos personales/sensibles innecesarios en el CV
 * preservando saltos de línea para no destruir el análisis estructural.
 */
function inspectResumePrivacy(rawText) {
  const input = String(rawText || '');
  const strippedLabels = new Set();
  const cleanLines = [];

  for (const originalLine of input.split(/\r?\n/)) {
    let line = originalLine;

    const addrStripped = line
      .replace(ADDRESS_LINE_REGEX, () => {
        strippedLabels.add('direccion_exacta');
        return '';
      })
      .replace(STREET_PATTERN_REGEX, () => {
        strippedLabels.add('direccion_exacta');
        return '';
      });
    line = addrStripped;

    const { text: guardText, stripped } = sanitizeSensitiveText(line);
    for (const lbl of stripped || []) {
      strippedLabels.add(lbl);
    }

    const effectiveLine = (stripped && stripped.length > 0) ? guardText : line;
    const normalizedLine = String(effectiveLine || '').replace(/\s{2,}/g, ' ').trim();

    if (normalizedLine) {
      cleanLines.push(normalizedLine);
    }
  }

  const sanitizedText = cleanLines.join('\n').trim();
  const privacyWarnings = [...strippedLabels].map((label) => ({
    code: label.toUpperCase(),
    label,
    message: PRIVACY_WARNING_MESSAGES[label] || `Se detectó un posible dato sensible (${label}) que conviene omitir.`
  }));

  return { sanitizedText, privacyWarnings };
}

/**
 * Evalúa la calidad estructural (0–100) y extrae competencias normalizadas de un CV.
 */
function evaluateResumeQuality(rawText) {
  const { sanitizedText, privacyWarnings } = inspectResumePrivacy(rawText);
  const extractedSkills = extractSkillsFromText(sanitizedText, { limit: 40 });

  // 1. Cobertura de secciones esenciales (0–35 pts)
  const detectedSections = {
    summary: SECTION_PATTERNS.summary.test(sanitizedText),
    experience: SECTION_PATTERNS.experience.test(sanitizedText),
    education: SECTION_PATTERNS.education.test(sanitizedText),
    skills: SECTION_PATTERNS.skills.test(sanitizedText) || extractedSkills.length >= 3
  };
  let sectionScore = 0;
  if (detectedSections.summary) sectionScore += 9;
  if (detectedSections.experience) sectionScore += 9;
  if (detectedSections.education) sectionScore += 8;
  if (detectedSections.skills) sectionScore += 9;

  // 2. Verbos de acción ES/EN (normalizado sin tildes para límites \b exactos)
  const normalizedForVerbs = normalize(sanitizedText);
  const verbMatches = new Set(
    (normalizedForVerbs.match(ACTION_VERBS_REGEX) || []).map((v) => v.trim())
  );
  const actionVerbCount = verbMatches.size;
  const actionVerbScore = actionVerbCount >= 5 ? 20
    : actionVerbCount >= 3 ? 14
      : actionVerbCount >= 1 ? 8
        : 0;

  // 3. Logros cuantificables (0–25 pts)
  const metricMatches = new Set();
  for (const rx of METRIC_PATTERNS) {
    for (const m of sanitizedText.match(rx) || []) {
      metricMatches.add(normalize(m).trim());
    }
  }
  const metricsCount = metricMatches.size;
  const metricsScore = metricsCount >= 3 ? 25
    : metricsCount === 2 ? 18
      : metricsCount === 1 ? 10
        : 0;

  // 4. Claridad y extensión adecuada (0–20 pts)
  const words = sanitizedText ? sanitizedText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const lines = sanitizedText ? sanitizedText.split(/\n+/).filter(Boolean) : [];
  const hasBullets = /(?:^|\n)\s*(?:[-*•▪]|\d+[.)])\s+/.test(sanitizedText);

  let clarityScore = 4;
  if (wordCount >= 120 && wordCount <= 900) clarityScore = 15;
  else if (wordCount >= 60 && wordCount < 120) clarityScore = 10;
  else if (wordCount > 900) clarityScore = 10;

  if (wordCount >= 40 && (hasBullets || lines.length >= 5)) {
    clarityScore = Math.min(20, clarityScore + 5);
  }

  const qualityScore = Math.max(0, Math.min(100, sectionScore + actionVerbScore + metricsScore + clarityScore));

  return {
    qualityScore,
    wordCount,
    breakdown: {
      sections: { score: sectionScore, max: 35, detected: detectedSections },
      actionVerbs: { score: actionVerbScore, max: 20, count: actionVerbCount, samples: [...verbMatches].slice(0, 6) },
      quantifiableMetrics: { score: metricsScore, max: 25, count: metricsCount, samples: [...metricMatches].slice(0, 5) },
      clarity: { score: clarityScore, max: 20, wordCount, lineCount: lines.length, hasBullets }
    },
    extractedSkills,
    extractedSkillsJson: JSON.stringify(extractedSkills),
    privacyWarnings,
    sanitizedText
  };
}

function parseJsonStringArray(rawJson) {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
  } catch {
    return [];
  }
}

/**
 * Construye una hoja de vida estructurada en Markdown limpio a partir del perfil del candidato.
 */
function buildStructuredResumeText({ profile = {}, experiences = [], educations = [], skills = [] } = {}) {
  const lines = [];
  if (profile.headline) {
    lines.push(`# ${profile.headline}`);
  } else if (profile.targetRoles) {
    lines.push(`# ${profile.targetRoles}`);
  } else {
    lines.push('# Perfil Profesional');
  }

  const meta = [];
  if (profile.targetRoles) meta.push(`Roles objetivo: ${profile.targetRoles}`);
  if (profile.seniority) meta.push(`Nivel: ${profile.seniority}`);
  if (profile.preferredWorkMode) meta.push(`Modalidad: ${profile.preferredWorkMode}`);
  if (profile.preferredLocations) meta.push(`Ubicación: ${profile.preferredLocations}`);
  if (meta.length) lines.push(meta.join(' · '));

  if (profile.summary) {
    lines.push('', '## Resumen Profesional', profile.summary.trim());
  }

  if (skills.length) {
    lines.push('', '## Habilidades y Competencias');
    const skillText = skills
      .map((s) => (s.years !== null && s.years !== undefined ? `${s.name} (${s.years} años)` : s.name))
      .join(', ');
    lines.push(`- ${skillText}`);
  }

  if (experiences.length) {
    lines.push('', '## Experiencia Laboral');
    for (const exp of experiences) {
      const period = `${exp.startDate || 'Inicio'} - ${exp.isCurrent ? 'Actualidad' : (exp.endDate || 'Fin')}`;
      const org = exp.organization ? ` | ${exp.organization}` : '';
      lines.push(`### ${exp.roleTitle}${org} (${period})`);
      if (exp.responsibilities) lines.push(`- ${exp.responsibilities.trim()}`);
      if (exp.achievements) lines.push(`- Logros: ${exp.achievements.trim()}`);
    }
  }

  if (educations.length) {
    lines.push('', '## Educación');
    for (const edu of educations) {
      const years = [edu.startYear, edu.endYear].filter(Boolean).join(' - ');
      const deg = [edu.degree, edu.fieldOfStudy].filter(Boolean).join(' en ');
      lines.push(`- ${deg || 'Formación'} — ${edu.institution}${years ? ` (${years})` : ''}`);
    }
  }

  const languages = parseJsonStringArray(profile.languagesJson);
  const certifications = parseJsonStringArray(profile.certificationsJson);
  if (languages.length) {
    lines.push('', '## Idiomas', `- ${languages.join(', ')}`);
  }
  if (certifications.length) {
    lines.push('', '## Certificaciones', `- ${certifications.join(', ')}`);
  }

  const rawText = lines.join('\n').trim();
  return inspectResumePrivacy(rawText).sanitizedText;
}

/**
 * Extrae palabras clave relevantes de la vacante ausentes en el CV.
 */
function extractKeywordGaps(jobPosting = {}, sanitizedResumeText = '', matchedSkills = [], limit = 10) {
  const resumeTokenSet = new Set(tokenize(sanitizedResumeText));
  const resumeHaystack = normalize(sanitizedResumeText);
  const matchedNormSet = new Set((matchedSkills || []).map((s) => normalizeSkill(s)));

  const scores = new Map();
  const addTokens = (text, weight) => {
    for (const tok of tokenize(text)) {
      if (!tok || tok.length < 3 || /^\d+$/.test(tok)) continue;
      if (KEYWORD_STOPWORDS.has(tok)) continue;
      if (resumeTokenSet.has(tok) || resumeHaystack.includes(tok)) continue;
      if (matchedNormSet.has(tok)) continue;
      scores.set(tok, (scores.get(tok) || 0) + weight);
    }
  };

  addTokens(jobPosting.title || '', 3);
  addTokens(String(jobPosting.description || '').slice(0, 4000), 1);

  return [...scores.entries()]
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([keyword]) => keyword);
}

function parseJobSkills(jobPosting = {}) {
  let list = [];
  if (typeof jobPosting.extractedSkillsJson === 'string' && jobPosting.extractedSkillsJson.trim()) {
    try {
      const parsed = JSON.parse(jobPosting.extractedSkillsJson);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  if (!list.length) {
    list = extractSkillsFromText([jobPosting.title, jobPosting.description].filter(Boolean).join(' '));
  }
  const byNorm = new Map();
  for (const s of list) {
    const rawName = typeof s === 'string' ? s : s && s.name;
    const norm = (s && s.normalizedName) || normalizeSkill(rawName);
    if (!norm || byNorm.has(norm)) continue;
    const canonical = findCanonicalSkill(norm);
    byNorm.set(norm, {
      name: (canonical && canonical.name) || rawName || norm,
      normalizedName: canonical ? canonical.normalizedName : norm
    });
  }
  return [...byNorm.values()];
}

function buildSkillNormalizedSet(skillItems = []) {
  const set = new Set();
  for (const item of skillItems || []) {
    const raw = typeof item === 'string' ? item : (item.normalizedName || item.name);
    const norm = normalizeSkill(raw);
    if (!norm) continue;
    set.add(norm);
    const canonical = findCanonicalSkill(norm);
    if (canonical) set.add(canonical.normalizedName);
  }
  return set;
}

/**
 * Compara una hoja de vida (+ perfil del candidato) contra una vacante seleccionada
 * y produce un análisis trazable, explicable y respetuoso de la privacidad.
 */
async function analyzeResumeAgainstJob({
  resume = {},
  jobPosting = {},
  profile = null,
  profileSkills = [],
  embeddingOptions = {}
} = {}) {
  const evalRes = evaluateResumeQuality(resume.rawText || '');
  const jobSkills = parseJobSkills(jobPosting);
  const resumeSkillSet = buildSkillNormalizedSet(evalRes.extractedSkills);
  const profileSkillSet = buildSkillNormalizedSet(profileSkills);

  const matchedSkills = [];
  const missingInProfile = [];
  const realGaps = [];
  const missingSkillsDetailed = [];

  for (const js of jobSkills) {
    if (resumeSkillSet.has(js.normalizedName)) {
      matchedSkills.push(js.name);
    } else if (profileSkillSet.has(js.normalizedName)) {
      missingInProfile.push(js.name);
      missingSkillsDetailed.push({ name: js.name, normalizedName: js.normalizedName, status: 'IN_PROFILE_NOT_IN_CV' });
    } else {
      realGaps.push(js.name);
      missingSkillsDetailed.push({ name: js.name, normalizedName: js.normalizedName, status: 'GAP' });
    }
  }

  const skillCoveragePct = jobSkills.length > 0
    ? round2((matchedSkills.length / jobSkills.length) * 100)
    : 50;

  const keywordGaps = extractKeywordGaps(jobPosting, evalRes.sanitizedText, matchedSkills, 10);
  const jobKeywordTotal = Math.max(1, keywordGaps.length + matchedSkills.length);
  const keywordCoverage = Math.max(0, Math.min(1, 1 - (keywordGaps.length / (jobKeywordTotal + 4))));

  // Similitud semántica reutilizando embeddings.js (soporte ONNX + respaldo TF-IDF)
  const sanitizedJobText = sanitizeSensitiveText(
    [jobPosting.title, jobPosting.company, String(jobPosting.description || '').slice(0, 1500)].filter(Boolean).join(' · ')
  ).text;

  const semRes = await computeSemanticSimilarities(evalRes.sanitizedText, [sanitizedJobText], {
    mode: 'HYBRID',
    ...embeddingOptions
  });
  const semanticSimilarity = Number((semRes.scores && semRes.scores[0]) || 0);

  // Gancho preparado para LLM_ASSISTED en 3.5 cuando AI_LLM_PROVIDER != 'none'
  const aiMode = semRes.backend === 'ONNX_MINILM' ? 'HYBRID_EMBEDDINGS' : 'RULES_LOCAL';
  const sourceTrace = `resume-analyzer@3.4|semantic:${semRes.backend}|taxonomy:5-sectors|job:${jobPosting.ID || 'ad-hoc'}`;

  const overallFitScore = Math.round(Math.max(0, Math.min(100, (
    0.45 * (skillCoveragePct / 100)
    + 0.30 * semanticSimilarity
    + 0.15 * (evalRes.qualityScore / 100)
    + 0.10 * keywordCoverage
  ) * 100)));

  // Recomendaciones priorizadas y trazables (sin inventar experiencia ni habilidades)
  const suggestions = [];

  if (missingInProfile.length) {
    suggestions.push({
      category: 'PROFILE_SYNC',
      priority: 1,
      title: `Visibiliza competencias de tu perfil en el CV (${missingInProfile.slice(0, 4).join(', ')})`,
      rationale: 'Estas competencias ya figuran en tu Perfil Profesional y son solicitadas por la vacante, pero no aparecen explícitas en esta versión del CV.',
      evidence: `Perfil: ${missingInProfile.join(', ')} · Vacante: ${jobPosting.title || 'Sin título'}`,
      actionTip: 'Si las aplicaste realmente en proyectos o cargos previos, redacta viñetas concretas mostrando cómo las usaste.'
    });
  }

  if (realGaps.length) {
    suggestions.push({
      category: 'SKILLS',
      priority: 1,
      title: `Brechas técnicas/funcionales detectadas (${realGaps.slice(0, 4).join(', ')})`,
      rationale: 'No se detectaron ni en el CV ni en tu perfil frente a los requisitos de la oferta.',
      evidence: `Requisitos detectados en la vacante: ${realGaps.join(', ')}`,
      actionTip: 'Prioriza formación o práctica demostrable en estas brechas; nunca agregues herramientas que no hayas utilizado.'
    });
  }

  if (keywordGaps.length) {
    suggestions.push({
      category: 'KEYWORDS',
      priority: 2,
      title: 'Alinea vocabulario clave con el lenguaje real de la vacante',
      rationale: 'Varios términos relevantes del anuncio no aparecen en tu CV, lo que puede reducir coincidencia en filtros ATS.',
      evidence: `Términos ausentes del anuncio: ${keywordGaps.slice(0, 6).join(', ')}`,
      actionTip: 'Reformula tus logros reales usando la terminología equivalente del sector cuando refleje exactamente lo que ya hiciste.'
    });
  }

  if (evalRes.breakdown.quantifiableMetrics.count < 2) {
    suggestions.push({
      category: 'ACHIEVEMENTS',
      priority: 2,
      title: 'Agrega evidencia cuantificable a tus logros reales',
      rationale: `Solo se identificaron ${evalRes.breakdown.quantifiableMetrics.count} métrica(s) medible(s) en esta versión del CV.`,
      evidence: `Puntaje de logros cuantificables: ${evalRes.breakdown.quantifiableMetrics.score}/25`,
      actionTip: 'Si cuentas con datos verificables de tu experiencia, incorpora porcentajes de mejora, tiempos reducidos, volúmenes atendidos o presupuestos gestionados.'
    });
  }

  const missingSecNames = Object.entries(evalRes.breakdown.sections.detected)
    .filter(([, ok]) => !ok)
    .map(([sec]) => sec);
  if (missingSecNames.length || evalRes.breakdown.actionVerbs.count < 3 || evalRes.wordCount < 120) {
    suggestions.push({
      category: 'STRUCTURE',
      priority: 3,
      title: 'Fortalece estructura, secciones y verbos de acción',
      rationale: 'Una estructura clara con encabezados estándar y verbos de acción facilita la lectura técnica y humana.',
      evidence: `Secciones faltantes: ${missingSecNames.join(', ') || 'ninguna'} · Verbos: ${evalRes.breakdown.actionVerbs.count} · Palabras: ${evalRes.wordCount}`,
      actionTip: 'Organiza en Resumen, Experiencia, Educación y Habilidades usando viñetas que inicien con verbos en primera persona o pasado (lideré, diseñé, optimicé).'
    });
  }

  suggestions.sort((a, b) => a.priority - b.priority);

  const explanationParts = [
    `Ajuste informativo orientativo de ${overallFitScore} % frente a "${jobPosting.title || 'Vacante'}"`
    + ` (cobertura de competencias: ${skillCoveragePct} %, similitud semántica: ${Math.round(semanticSimilarity * 100)} %, calidad estructural del CV: ${evalRes.qualityScore}/100).`
  ];
  if (matchedSkills.length) {
    explanationParts.push(`Competencias ya cubiertas en el CV: ${matchedSkills.slice(0, 5).join(', ')}.`);
  }
  if (missingInProfile.length) {
    explanationParts.push(`En tu perfil pero ausentes en el CV: ${missingInProfile.slice(0, 4).join(', ')}.`);
  }
  if (realGaps.length) {
    explanationParts.push(`Brechas reales identificadas: ${realGaps.slice(0, 4).join(', ')}.`);
  }

  return {
    overallFitScore,
    skillCoveragePct,
    qualityScore: evalRes.qualityScore,
    qualityBreakdown: evalRes.breakdown,
    semanticSimilarity: Number(semanticSimilarity.toFixed(4)),
    semanticBackend: semRes.backend,
    matchedSkills,
    missingSkills: [...missingInProfile, ...realGaps],
    missingInProfile,
    realGaps,
    missingSkillsDetailed,
    keywordGaps,
    suggestions,
    privacyWarnings: evalRes.privacyWarnings,
    explanation: explanationParts.join(' '),
    aiMode,
    sourceTrace,
    disclaimer: CAREER_SUPPORT_DISCLAIMER
  };
}

/**
 * Genera recomendaciones generales accionables e inmediatas para fortalecer un CV
 * sin requerir compararlo previamente contra una vacante específica.
 */
function generateGeneralResumeRecommendations({ rawText, qualityReport = null, parsedProfile = null } = {}) {
  const evalRes = qualityReport || evaluateResumeQuality(rawText || '');
  const recommendations = [];
  const breakdown = evalRes.breakdown || {};
  const detectedSections = (breakdown.sections && breakdown.sections.detected) || {};

  // 1. Privacidad (prioridad alta)
  if ((evalRes.privacyWarnings || []).length > 0) {
    recommendations.push({
      category: 'PRIVACY',
      priority: 1,
      title: `Retira datos personales o sensibles innecesarios (${evalRes.privacyWarnings.length})`,
      rationale: 'La hoja de vida incluye atributos que no aportan a la evaluación profesional y pueden introducir sesgos o riesgos de seguridad.',
      evidence: evalRes.privacyWarnings.map((w) => w.label).join(', '),
      actionTip: 'Elimina cédula/documento, edad, fecha de nacimiento, estado civil y dirección domiciliaria exacta; conserva solo ciudad y país.'
    });
  }

  // 2. Secciones esenciales faltantes
  const missingCore = Object.entries(detectedSections)
    .filter(([, ok]) => !ok)
    .map(([sec]) => sec);
  if (missingCore.length > 0) {
    const labelMap = {
      summary: 'Resumen profesional',
      experience: 'Experiencia laboral',
      education: 'Educación / formación',
      skills: 'Habilidades y herramientas'
    };
    recommendations.push({
      category: 'STRUCTURE',
      priority: 1,
      title: `Completa las secciones esenciales faltantes (${missingCore.map((k) => labelMap[k] || k).join(', ')})`,
      rationale: 'Un CV sin estas secciones dificulta la lectura por reclutadores y sistemas ATS, reduciendo el puntaje estructural.',
      evidence: `Secciones detectadas: ${breakdown.sections ? breakdown.sections.score : 0}/35 pts`,
      actionTip: 'Agrega encabezados claros para Resumen Profesional, Experiencia Laboral, Educación y Habilidades.'
    });
  }

  // 3. Ausencia de logros cuantificables (señalando cargos sin métricas si están disponibles)
  const metricsInfo = breakdown.quantifiableMetrics || { count: 0, score: 0 };
  if (metricsInfo.count < 2) {
    const experiences = (parsedProfile && Array.isArray(parsedProfile.experiences)) ? parsedProfile.experiences : [];
    const rolesWithoutMetrics = experiences
      .filter((exp) => {
        const text = `${exp.responsibilities || ''} ${exp.achievements || ''}`;
        return !METRIC_PATTERNS.some((rx) => {
          rx.lastIndex = 0;
          return rx.test(text);
        });
      })
      .map((exp) => exp.roleTitle)
      .filter(Boolean)
      .slice(0, 3);

    const evidenceRoles = rolesWithoutMetrics.length
      ? `Cargos sin métricas detectadas: ${rolesWithoutMetrics.join(', ')}.`
      : `Métricas cuantificables detectadas en el CV: ${metricsInfo.count}.`;

    recommendations.push({
      category: 'ACHIEVEMENTS',
      priority: metricsInfo.count === 0 ? 1 : 2,
      title: 'Incorpora logros cuantificables basados en resultados reales',
      rationale: 'Las cifras verificables (porcentajes de mejora, ahorro en $, tiempos reducidos o volúmenes atendidos) demuestran impacto concreto frente a listas genéricas de funciones.',
      evidence: `${evidenceRoles} Puntaje actual de logros: ${metricsInfo.score}/25.`,
      actionTip: 'Revisa tus experiencias reales e incluye al menos 2 a 3 indicadores medibles que puedas respaldar en entrevista.'
    });
  }

  // 4. Verbos de acción débiles, extensión o falta de viñetas
  const verbsInfo = breakdown.actionVerbs || { count: 0, score: 0 };
  const clarityInfo = breakdown.clarity || { wordCount: 0, hasBullets: false, score: 0 };
  if (verbsInfo.count < 3 || clarityInfo.wordCount < 120 || clarityInfo.wordCount > 900 || !clarityInfo.hasBullets) {
    const issues = [];
    if (verbsInfo.count < 3) issues.push(`pocos verbos de acción (${verbsInfo.count} detectados)`);
    if (clarityInfo.wordCount < 120) issues.push(`extensión muy breve (${clarityInfo.wordCount} palabras)`);
    if (clarityInfo.wordCount > 900) issues.push(`extensión densa (${clarityInfo.wordCount} palabras; conviene sintetizar a 1-2 páginas)`);
    if (!clarityInfo.hasBullets) issues.push('párrafos extensos sin viñetas');

    recommendations.push({
      category: 'CLARITY',
      priority: 2,
      title: 'Mejora la redacción con verbos de acción y viñetas escaneables',
      rationale: `Se identificaron oportunidades de claridad: ${issues.join(', ')}.`,
      evidence: `Verbos de acción: ${verbsInfo.score}/20 · Claridad y extensión: ${clarityInfo.score}/20 (${clarityInfo.wordCount} palabras).`,
      actionTip: 'Redacta cada logro con viñetas breves iniciando con verbos directos (Lideré, Diseñé, Optimicé, Reduje, Implementé).'
    });
  }

  // 5. Idiomas o certificaciones faltantes en perfil estructurado
  if (parsedProfile) {
    const hasLang = parsedProfile.languages && parsedProfile.languages.length > 0;
    const hasCert = parsedProfile.certifications && parsedProfile.certifications.length > 0;
    if (!hasLang || !hasCert) {
      const missingOpt = [!hasLang && 'Idiomas (con nivel CEFR)', !hasCert && 'Certificaciones relevantes'].filter(Boolean);
      recommendations.push({
        category: 'STRUCTURE',
        priority: 3,
        title: `Incluye secciones complementarias de alto valor (${missingOpt.join(' y ')})`,
        rationale: 'Explicitar idiomas y certificaciones reales mejora la precisión del perfil y el filtro frente a vacantes bilingües o especializadas.',
        evidence: `No se detectaron en el CV: ${missingOpt.join(', ')}.`,
        actionTip: 'Si cuentas con certificaciones oficiales o dominio de otro idioma, agrégalos indicando nivel o entidad emisora.'
      });
    }
  }

  // 6. Competencias clave del sector detectado (sin inventar)
  const sectorKey = mapCategoryToPilotSector(
    parsedProfile && parsedProfile.profile && parsedProfile.profile.targetSector
  );
  if (sectorKey && SECTOR_CORE_SKILLS[sectorKey]) {
    const presentSet = new Set((evalRes.extractedSkills || []).map((s) => s.normalizedName));
    const missingSectorSkills = SECTOR_CORE_SKILLS[sectorKey]
      .filter((name) => !presentSet.has(normalizeSkill(name)))
      .slice(0, 4);

    if (missingSectorSkills.length) {
      recommendations.push({
        category: 'SECTOR_SKILLS',
        priority: 3,
        title: `Verifica si posees competencias frecuentes del sector (${missingSectorSkills.join(', ')})`,
        rationale: `En el sector ${sectorKey}, estas herramientas y competencias suelen exigirse con frecuencia y no aparecen visibles en tu texto.`,
        evidence: `Competencias detectadas actualmente: ${(evalRes.extractedSkills || []).length}.`,
        actionTip: 'Visibilízalas en tu CV o perfil ÚNICAMENTE si realmente las dominas y las has aplicado; nunca agregues habilidades que no poseas.'
      });
    }
  }

  recommendations.sort((a, b) => a.priority - b.priority);

  return {
    qualityScore: evalRes.qualityScore,
    breakdown: evalRes.breakdown,
    privacyWarnings: evalRes.privacyWarnings,
    recommendations,
    disclaimer: CAREER_SUPPORT_DISCLAIMER
  };
}

module.exports = {
  inspectResumePrivacy,
  evaluateResumeQuality,
  buildStructuredResumeText,
  extractKeywordGaps,
  analyzeResumeAgainstJob,
  generateGeneralResumeRecommendations
};
