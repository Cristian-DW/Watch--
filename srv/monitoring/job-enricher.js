/**
 * Enriquecedor uniforme de vacantes laborales (Iteración 3.2).
 *
 * Normaliza de forma consistente `workMode`, `seniority`, `postedAt`, `publishedAt`
 * y `extractedSkillsJson` combinando metadatos estructurados del proveedor con
 * extractores deterministas bilingües ES/EN sobre título, ubicación y descripción.
 */
const { extractSkillsFromText } = require('../ai/skills-taxonomy');

const VALID_WORK_MODES = new Set(['REMOTE', 'HYBRID', 'ONSITE', 'ANY']);
const VALID_SENIORITIES = new Set(['INTERN', 'JUNIOR', 'MID', 'SENIOR', 'LEAD', 'EXECUTIVE']);

function stripAccents(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function toIsoTimestamp(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

/**
 * Infiere modalidad laboral (`REMOTE | HYBRID | ONSITE | ANY`) priorizando
 * señales explícitas de modalidad híbrida antes que remoto general.
 */
function inferWorkMode({ workMode, remote, location, title, description, tags = [] } = {}) {
  const explicit = String(workMode || '').trim().toUpperCase();
  if (VALID_WORK_MODES.has(explicit) && explicit !== 'ANY') {
    return explicit;
  }

  const headerText = stripAccents([title, location, ...(Array.isArray(tags) ? tags : [])].join(' '));
  const fullText = stripAccents([headerText, description].join(' '));

  if (/\b(?:hybrid|hibrid[oa]|semi[\s-]?presencial|mixt[oa])\b/.test(headerText)
    || /\b(?:hybrid work|trabajo hibrido|modalidad hibrida)\b/.test(fullText)) {
    return 'HYBRID';
  }

  if (remote === true
    || /\b(?:remote|remoto|remota|work from home|teletrabajo|home office|wfh|100%\s*remoto)\b/.test(headerText)) {
    return 'REMOTE';
  }

  if (/\b(?:onsite|on-site|presencial|in[- ]office)\b/.test(headerText)) {
    return 'ONSITE';
  }

  if (remote === false && String(location || '').trim().length > 0 && !/flexible|any/i.test(location)) {
    return 'ONSITE';
  }

  return 'ANY';
}

const SENIORITY_RULES = [
  { level: 'EXECUTIVE', regex: /\b(?:executive|c-level|cto|ceo|cfo|coo|vp|vice president|director|directora|gerente general)\b/ },
  { level: 'LEAD', regex: /\b(?:lead|lider tecnico|tech lead|team lead|principal|staff engineer|architect|arquitecto|arquitecta|head of)\b/ },
  { level: 'SENIOR', regex: /\b(?:senior|sr\.?|sennior|especialista senior|experto)\b/ },
  { level: 'MID', regex: /\b(?:mid[- ]?level|mid|semi[- ]?senior|ssr|intermedio|intermediate|analista)\b/ },
  { level: 'JUNIOR', regex: /\b(?:junior|jr\.?|entry[- ]?level|trainee|asociado|associate|inicial)\b/ },
  { level: 'INTERN', regex: /\b(?:intern|internship|practicante|pasante|pasantia|aprendiz|becario)\b/ }
];

function matchSeniorityText(raw) {
  const text = stripAccents(raw);
  if (!text) return null;
  for (const { level, regex } of SENIORITY_RULES) {
    if (regex.test(text)) return level;
  }
  return null;
}

/**
 * Infiere seniority (`INTERN | JUNIOR | MID | SENIOR | LEAD | EXECUTIVE | null`)
 * priorizando metadatos estructurados, título y etiquetas antes de la descripción.
 */
function inferSeniority({ seniority, jobLevel, title, tags = [], description } = {}) {
  const explicit = String(seniority || '').trim().toUpperCase();
  if (VALID_SENIORITIES.has(explicit)) return explicit;

  const fromStructured = matchSeniorityText([jobLevel, ...(Array.isArray(tags) ? tags : [])].join(' '));
  if (fromStructured) return fromStructured;

  const fromTitle = matchSeniorityText(title);
  if (fromTitle) return fromTitle;

  // Fallback acotado en los primeros 400 caracteres de la descripción
  const snippet = String(description || '').slice(0, 400);
  return matchSeniorityText(snippet);
}

/**
 * Enriquece de forma uniforme un ítem laboral con modalidad, seniority,
 * marcas temporales (`postedAt`, `publishedAt`) y competencias extraídas (`extractedSkillsJson`).
 */
function enrichJobPosting(item = {}) {
  const workMode = inferWorkMode(item);
  const seniority = inferSeniority(item);
  const publishedAt = toIsoTimestamp(item.publishedAt || item.postedAt);
  const postedAt = toIsoTimestamp(item.postedAt || publishedAt);

  let extractedSkills = Array.isArray(item.extractedSkills) ? item.extractedSkills : null;
  if (!extractedSkills && item.extractedSkillsJson) {
    try {
      const parsed = JSON.parse(item.extractedSkillsJson);
      if (Array.isArray(parsed)) extractedSkills = parsed;
    } catch {
      extractedSkills = null;
    }
  }
  if (!extractedSkills) {
    const combinedText = [item.title, item.description].filter(Boolean).join(' ');
    extractedSkills = extractSkillsFromText(combinedText, { tags: item.tags || [] });
  }

  return {
    ...item,
    remote: Boolean(item.remote || workMode === 'REMOTE'),
    workMode,
    seniority,
    postedAt,
    publishedAt,
    verifiedAt: toIsoTimestamp(item.verifiedAt),
    extractedSkills,
    extractedSkillsJson: JSON.stringify(extractedSkills)
  };
}

module.exports = {
  VALID_WORK_MODES,
  VALID_SENIORITIES,
  inferWorkMode,
  inferSeniority,
  toIsoTimestamp,
  enrichJobPosting
};
