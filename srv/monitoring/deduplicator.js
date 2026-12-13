/**
 * Deduplicador cross-fuente de vacantes (Iteración 3.2).
 *
 * Genera una huella canónica determinista (`canonicalHash`, SHA-256)
 * normalizando título, empresa y ubicación/modalidad base para detectar
 * ofertas duplicadas entre distintos proveedores del mismo usuario sin
 * filtrar ni cruzar información entre cuentas distintas.
 */
const crypto = require('crypto');

const TITLE_BRACKET_NOISE = [
  /\((?:all\s+genders|m\/f\/d|f\/m\/d|m\/w\/d|w\/m\/d|d\/f\/m|m\/f\/x|m\/f|h\/m|w\/m)\)/gi,
  /\[(?:remoto|remote|h[ií]brido|hybrid|presencial|urgente|urgent)\]/gi,
  /\((?:remoto|remote|h[ií]brido|hybrid|presencial|urgente|urgent|100%\s*remoto)\)/gi
];

const TITLE_NOISE_WORDS = new Set([
  'urgente', 'urgent', 'inmediato', 'inmediata', 'immediate',
  'remoto', 'remota', 'remote', 'hibrido', 'hibrida', 'hybrid',
  'presencial', 'onsite', 'teletrabajo', 'tiempo', 'completo',
  'full', 'time', 'part', 'medio', 'vacante', 'oferta', '100'
]);

const COMPANY_SUFFIX_REGEX = /\b(?:s\.?\s*a\.?\s*s\.?|s\.?\s*a\.?\s*de\s*c\.?\s*v\.?|s\.?\s*de\s*r\.?\s*l\.?|s\.?\s*a\.?|ltda\.?|s\.?\s*r\.?\s*l\.?|s\.?\s*l\.?|inc\.?|l\.?\s*l\.?\s*c\.?|gmbh|ltd\.?|limited|corp\.?|corporation|plc|b\.?\s*v\.?|s\.?\s*p\.?\s*a\.?|ag)\b/gi;

function stripDiacritics(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Normaliza el título eliminando ruido de género, modalidad, urgencia y puntuación.
 */
function normalizeTitleForDedup(title) {
  let clean = stripDiacritics(title);
  for (const rx of TITLE_BRACKET_NOISE) {
    clean = clean.replace(rx, ' ');
  }
  clean = clean
    .replace(/\b(?:full[- ]time|part[- ]time|tiempo completo|medio tiempo|on[- ]site)\b/gi, ' ')
    .replace(/[^a-z0-9+#\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok && !TITLE_NOISE_WORDS.has(tok))
    .join(' ')
    .trim();
  return clean;
}

/**
 * Normaliza la razón social eliminando sufijos societarios y puntuación.
 */
function normalizeCompanyForDedup(company) {
  const clean = stripDiacritics(company)
    .replace(COMPANY_SUFFIX_REGEX, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean;
}

/**
 * Normaliza la ubicación base o 'remote' cuando la vacante es remota.
 */
function normalizeLocationForDedup(location, workMode) {
  const norm = stripDiacritics(location);
  const mode = String(workMode || '').toUpperCase();
  if (mode === 'REMOTE' || (mode !== 'HYBRID' && /\b(?:remote|remoto|remota|anywhere|worldwide|teletrabajo)\b/.test(norm))) {
    return 'remote';
  }
  if (!norm) return '';
  const firstPart = norm.split(/[,/·|-]/)[0] || '';
  return firstPart
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Construye la clave canónica legible previa al hash SHA-256.
 */
function buildCanonicalKey(job = {}) {
  const normTitle = normalizeTitleForDedup(job.title);
  const normCompany = normalizeCompanyForDedup(job.company);
  const inferredMode = job.workMode || (job.remote ? 'REMOTE' : '');
  const normLocation = normalizeLocationForDedup(job.location, inferredMode);
  return `${normTitle}|${normCompany}|${normLocation}`;
}

/**
 * Genera el hash SHA-256 (64 caracteres hex) para deduplicación cross-fuente por usuario.
 */
function computeCanonicalHash(job = {}) {
  const key = buildCanonicalKey(job);
  return crypto.createHash('sha256').update(key).digest('hex');
}

module.exports = {
  normalizeTitleForDedup,
  normalizeCompanyForDedup,
  normalizeLocationForDedup,
  buildCanonicalKey,
  computeCanonicalHash
};
