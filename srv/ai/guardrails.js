/**
 * Guardrails de privacidad y uso responsable de IA (ADR-005).
 *
 *  - Excluye atributos sensibles del esquema, del scoring y de prompts opcionales.
 *  - Sanea declaraciones explícitas de datos sensibles en texto libre sin alterar
 *    términos laborales válidos (p. ej. "Seguridad y Salud en el Trabajo", "Educación").
 *  - Provee el disclaimer orientativo estándar de WATCH.
 */

const CAREER_SUPPORT_DISCLAIMER =
  'Las recomendaciones, puntajes y sugerencias de WATCH son apoyo informativo para tu desarrollo profesional; '
  + 'no constituyen decisiones automatizadas de contratación, predicción salarial ni garantías de empleo.';

const SENSITIVE_FIELD_KEYS = new Set([
  'age', 'edad',
  'birthdate', 'fechanacimiento', 'birth_date', 'fecha_nacimiento',
  'gender', 'genero', 'sex', 'sexo',
  'ethnicity', 'etnia', 'race', 'raza',
  'photo', 'foto', 'photourl', 'fotourl', 'avatar', 'picture',
  'maritalstatus', 'estadocivil', 'civilstatus',
  'religion', 'creencia', 'belief',
  'health', 'salud', 'healthcondition', 'condicionsalud', 'medicalcondition',
  'disability', 'discapacidad',
  'sexualorientation', 'orientacionsexual',
  'politicalaffiliation', 'afiliacionpolitica', 'politics', 'politica',
  'socioeconomicstratum', 'estrato', 'stratum',
  'nationalid', 'cedula', 'documentoidentidad', 'dni', 'passport', 'pasaporte'
]);

const SENSITIVE_TEXT_RULES = [
  {
    label: 'edad',
    regex: /\b(?:edad|age)\s*[:=\-]?\s*\d{1,3}(?:\s*(?:años|anos|years?|yrs?))?\b/gi
  },
  {
    label: 'fecha_nacimiento',
    regex: /\b(?:fecha\s+de\s+nacimiento|f\.?\s*nacimiento|birth\s*date|date\s+of\s+birth|dob)\s*[:=\-]?\s*[^\n,;.|]{3,30}/gi
  },
  {
    label: 'estado_civil',
    regex: /\b(?:estado\s+civil|marital\s+status)\s*[:=\-]?\s*(?:solter[oa]|casad[oa]|divorciad[oa]|viud[oa]|uni[oó]n\s+libre|single|married|divorced|widowed)\b/gi
  },
  {
    label: 'genero',
    regex: /\b(?:g[eé]nero|sexo|gender)\s*[:=\-]?\s*(?:masculino|femenino|hombre|mujer|no\s+binario|male|female|non[\s-]binary)\b/gi
  },
  {
    label: 'documento_identidad',
    regex: /\b(?:c[eé]dula(?:\s+de\s+ciudadan[ií]a)?|c\.?c\.?|documento\s+de\s+identidad|dni|national\s+id)\s*[:=#.\-]?\s*\d[\d.\-]{4,18}\b/gi
  },
  {
    label: 'estrato',
    regex: /\bestrato\s*(?:socioecon[oó]mico)?\s*[:=\-]?\s*[1-6]\b/gi
  },
  {
    label: 'religion',
    regex: /\b(?:religi[oó]n|credo)\s*[:=\-]?\s*[^\n,;.|]{2,30}/gi
  },
  {
    label: 'orientacion_sexual',
    regex: /\b(?:orientaci[oó]n\s+sexual|sexual\s+orientation)\s*[:=\-]?\s*[^\n,;.|]{2,30}/gi
  },
  {
    label: 'afiliacion_politica',
    regex: /\b(?:afiliaci[oó]n\s+pol[ií]tica|partido\s+pol[ií]tico|political\s+affiliation)\s*[:=\-]?\s*[^\n,;.|]{2,30}/gi
  }
];

function normalizeKeyName(key) {
  return String(key || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

/**
 * Detecta claves sensibles prohibidas en un objeto de entrada.
 */
function findForbiddenSensitiveKeys(obj) {
  if (!obj || typeof obj !== 'object') return [];
  const found = [];
  for (const key of Object.keys(obj)) {
    const norm = normalizeKeyName(key);
    if (SENSITIVE_FIELD_KEYS.has(norm) || SENSITIVE_FIELD_KEYS.has(key.toLowerCase())) {
      found.push(key);
    }
  }
  return found;
}

/**
 * Sanea declaraciones explícitas de atributos sensibles en texto libre,
 * conservando términos laborales válidos como "Seguridad y Salud en el Trabajo".
 */
function sanitizeSensitiveText(input) {
  if (input === null || input === undefined) {
    return { text: input, stripped: [] };
  }
  let text = String(input);
  const stripped = [];

  for (const rule of SENSITIVE_TEXT_RULES) {
    const next = text.replace(rule.regex, () => {
      if (!stripped.includes(rule.label)) stripped.push(rule.label);
      return '';
    });
    text = next;
  }

  text = text
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,;.|])/g, '$1')
    .replace(/^[\s,;.|]+|[\s,;.|]+$/g, '')
    .trim();

  return { text, stripped };
}

module.exports = {
  CAREER_SUPPORT_DISCLAIMER,
  SENSITIVE_FIELD_KEYS,
  findForbiddenSensitiveKeys,
  sanitizeSensitiveText
};
