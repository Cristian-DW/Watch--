/**
 * Extractor estructurado de hojas de vida en memoria (Iteración 3.4b).
 *
 * - Soporta lectura en memoria (sin persistir binarios en disco ni BD) de archivos
 *   `.pdf`, `.docx`, `.txt` y `.md` (<= 3 MB) o texto pegado directamente.
 * - Extrae de manera determinista ES/EN todos los campos de `CandidateProfiles`,
 *   `ProfileExperiences`, `ProfileEducations` y `ProfileSkills`.
 * - Aplica estrictamente `guardrails.js` / `inspectResumePrivacy` antes de construir
 *   campos para no extraer atributos sensibles ni direcciones exactas (ADR-005).
 */
const path = require('path');
const mammoth = require('mammoth');
const pdfParse = require('pdf-parse/lib/pdf-parse');

const catalog = require('../monitoring/catalog');
const { normalize } = require('../monitoring/matching');
const { inferWorkMode, inferSeniority } = require('../monitoring/job-enricher');
const { extractSkillsFromText } = require('../ai/skills-taxonomy');
const { inspectResumePrivacy } = require('./resume-analyzer');

const MAX_FILE_BYTES = 3 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md']);

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'application/octet-stream'
]);

const SECTION_HEADINGS = [
  { key: 'summary', regex: /^(?:#{1,4}\s*)?(?:resumen(?:\s+profesional)?|perfil(?:\s+profesional)?|sobre\s+m[ií]|extracto|objetivo(?:\s+profesional)?|summary|professional\s+summary|professional\s+profile|profile|about\s+me|objective)\s*:?$/i },
  { key: 'experience', regex: /^(?:#{1,4}\s*)?(?:experiencia(?:\s+laboral|\s+profesional)?|trayectoria(?:\s+laboral)?|historial\s+laboral|work\s+experience|professional\s+experience|experience|employment(?:\s+history)?|career\s+history)\s*:?$/i },
  { key: 'education', regex: /^(?:#{1,4}\s*)?(?:educaci[oó]n|formaci[oó]n(?:\s+acad[eé]mica)?|estudios|t[ií]tulos\s+acad[eé]micos|education|academic\s+background)\s*:?$/i },
  { key: 'skills', regex: /^(?:#{1,4}\s*)?(?:habilidades(?:\s+y\s+competencias|\s+t[eé]cnicas)?|competencias(?:\s+clave|\s+t[eé]cnicas)?|conocimientos|herramientas|tecnolog[ií]as|skills|technical\s+skills|core\s+competencies|competencies|tools|tech\s+stack)\s*:?$/i },
  { key: 'languages', regex: /^(?:#{1,4}\s*)?(?:idiomas|lenguas|languages)\s*:?$/i },
  { key: 'certifications', regex: /^(?:#{1,4}\s*)?(?:certificaciones|cursos\s+y\s+certificaciones|licencias(?:\s+y\s+certificaciones)?|certifications|licenses(?:\s+&\s+certifications)?|credentials)\s*:?$/i }
];

const MONTH_MAP = {
  ene: '01', enero: '01', jan: '01', january: '01',
  feb: '02', febrero: '02', february: '02',
  mar: '03', marzo: '03', march: '03',
  abr: '04', abril: '04', apr: '04', april: '04',
  may: '05', mayo: '05',
  jun: '06', junio: '06', june: '06',
  jul: '07', julio: '07', july: '07',
  ago: '08', agosto: '08', aug: '08', august: '08',
  sep: '09', sept: '09', septiembre: '09', september: '09',
  oct: '10', octubre: '10', october: '10',
  nov: '11', noviembre: '11', november: '11',
  dic: '12', diciembre: '12', dec: '12', december: '12'
};

const VALID_JOB_SECTORS = new Set(
  catalog.CATEGORIES.filter((c) => c.kind === 'JOB' || c.kind === 'ALL').map((c) => c.code)
);

const TAXONOMY_SECTOR_TO_CATEGORY = {
  SOFTWARE_IT: 'JOB_SOFTWARE_DEV',
  BUSINESS_FINANCE: 'JOB_BUSINESS_FINANCE',
  MARKETING_SALES: 'JOB_MARKETING_SALES',
  OPERATIONS_LOGISTICS: 'JOB_OPERATIONS_LOGISTICS',
  EDUCATION_HEALTH: 'JOB_EDUCATION_LEGAL'
};

function createBadRequestError(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function cleanExtractedText(text) {
  return String(text || '')
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extrae texto plano en memoria desde un archivo (`.pdf`, `.docx`, `.txt`, `.md`)
 * o desde texto pegado, validando formato, firma binaria y tamaño máximo de 3 MB.
 */
async function extractTextFromUpload({ fileName, mimeType, contentBase64, rawText } = {}) {
  if (contentBase64 && String(contentBase64).trim()) {
    const safeName = String(fileName || '').trim();
    const ext = path.extname(safeName).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw createBadRequestError('Formato de archivo no permitido. Usa PDF, DOCX, TXT o MD.');
    }

    const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
    if (cleanMime && !ALLOWED_MIME_TYPES.has(cleanMime)) {
      throw createBadRequestError(`Tipo MIME no soportado (${cleanMime}). Usa PDF, DOCX, TXT o MD.`);
    }

    const rawBase64 = String(contentBase64).replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
    const estimatedBytes = Math.floor((rawBase64.length * 3) / 4);
    if (estimatedBytes > MAX_FILE_BYTES) {
      throw createBadRequestError('El archivo supera el límite máximo permitido de 3 MB.');
    }

    const buffer = Buffer.from(rawBase64, 'base64');
    if (!buffer.length) {
      throw createBadRequestError('El archivo cargado está vacío.');
    }
    if (buffer.length > MAX_FILE_BYTES) {
      throw createBadRequestError('El archivo supera el límite máximo permitido de 3 MB.');
    }

    let extracted = '';
    let sourceFormat = 'PLAIN_TEXT';

    if (ext === '.txt' || ext === '.md') {
      extracted = buffer.toString('utf8');
      sourceFormat = ext === '.md' ? 'MARKDOWN' : 'PLAIN_TEXT';
    } else if (ext === '.pdf') {
      if (buffer.subarray(0, 4).toString('ascii') !== '%PDF') {
        throw createBadRequestError('El archivo .pdf no tiene una cabecera PDF válida.');
      }
      try {
        const parsed = await pdfParse(new Uint8Array(buffer));
        extracted = parsed && parsed.text ? parsed.text : '';
      } catch (e) {
        throw createBadRequestError(`No fue posible leer el contenido del PDF: ${e.message}`);
      }
    } else if (ext === '.docx') {
      if (buffer.length < 2 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
        throw createBadRequestError('El archivo .docx no tiene un formato Word válido.');
      }
      try {
        const result = await mammoth.extractRawText({ buffer });
        extracted = result && result.value ? result.value : '';
      } catch (e) {
        throw createBadRequestError(`No fue posible leer el archivo DOCX: ${e.message}`);
      }
    }

    const clean = cleanExtractedText(extracted);
    if (clean.length < 20) {
      throw createBadRequestError(
        'No se pudo extraer texto legible suficiente del archivo (mínimo 20 caracteres). Si es un PDF escaneado como imagen, pega el texto directamente.'
      );
    }

    return {
      rawText: clean,
      sourceFormat,
      fileName: safeName,
      byteSize: buffer.length
    };
  }

  const pasted = cleanExtractedText(rawText);
  if (pasted.length < 20) {
    throw createBadRequestError('Debes subir un archivo válido o pegar al menos 20 caracteres de tu hoja de vida.');
  }
  const sourceFormat = /(?:^|\n)\s*#{1,3}\s+/.test(pasted) ? 'MARKDOWN' : 'PLAIN_TEXT';
  return {
    rawText: pasted,
    sourceFormat,
    fileName: fileName || null,
    byteSize: Buffer.byteLength(pasted, 'utf8')
  };
}

function segmentSections(sanitizedText) {
  const sections = {
    header: [],
    summary: [],
    experience: [],
    education: [],
    skills: [],
    languages: [],
    certifications: []
  };

  let current = 'header';
  for (const rawLine of String(sanitizedText || '').split(/\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (sections[current].length && sections[current][sections[current].length - 1] !== '') {
        sections[current].push('');
      }
      continue;
    }

    const normalizedHeading = trimmed.replace(/^#+\s*/, '').replace(/:$/, '').trim();
    let matchedSection = null;
    if (normalizedHeading.length <= 48) {
      for (const def of SECTION_HEADINGS) {
        if (def.regex.test(trimmed) || def.regex.test(normalizedHeading)) {
          matchedSection = def.key;
          break;
        }
      }
    }

    if (matchedSection) {
      current = matchedSection;
      continue;
    }
    sections[current].push(trimmed);
  }

  return sections;
}

function parseSingleDate(token, isEnd = false) {
  const raw = normalize(String(token || '')).replace(/[.,]/g, ' ').trim();
  if (!raw) return null;
  if (/^(?:actualidad|presente|present|current|hoy|ahora|actual|currently)$/.test(raw)) {
    return { isCurrent: true, date: null };
  }

  let m = /^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/.exec(raw);
  if (m) {
    const y = m[1];
    const mo = String(Math.min(12, Math.max(1, Number(m[2])))).padStart(2, '0');
    const da = m[3] ? String(Math.min(28, Math.max(1, Number(m[3])))).padStart(2, '0') : '01';
    return { isCurrent: false, date: `${y}-${mo}-${da}` };
  }

  m = /^(\d{1,2})[-/](\d{4})$/.exec(raw);
  if (m) {
    const mo = String(Math.min(12, Math.max(1, Number(m[1])))).padStart(2, '0');
    return { isCurrent: false, date: `${m[2]}-${mo}-01` };
  }

  m = /^([a-z]{3,10})\s+(?:de\s+)?(\d{4})$/.exec(raw);
  if (m && MONTH_MAP[m[1]]) {
    return { isCurrent: false, date: `${m[2]}-${MONTH_MAP[m[1]]}-01` };
  }

  m = /^(\d{4})$/.exec(raw);
  if (m) {
    const y = Number(m[1]);
    if (y >= 1960 && y <= 2035) {
      return { isCurrent: false, date: isEnd ? `${y}-12-01` : `${y}-01-01` };
    }
  }
  return null;
}

function extractDateRangeFromLine(line) {
  const s = String(line || '');
  const rangePattern = /(\d{4}-\d{2}(?:-\d{2})?|\d{1,2}\/\d{4}|[A-Za-zÁÉÍÓÚáéíóú]{3,10}\s+(?:de\s+)?\d{4}|\b(?:19|20)\d{2}\b)\s*(?:-|–|—|\ba\b|\bto\b|\bhasta\b)\s*(\d{4}-\d{2}(?:-\d{2})?|\d{1,2}\/\d{4}|[A-Za-zÁÉÍÓÚáéíóú]{3,10}\s+(?:de\s+)?\d{4}|Actualidad|Presente|Present|Current|Actualmente|Hoy|\b(?:19|20)\d{2}\b)/i;
  const match = rangePattern.exec(s);
  if (!match) return null;

  const startParsed = parseSingleDate(match[1], false);
  const endParsed = parseSingleDate(match[2], true);
  if (!startParsed || !endParsed) return null;

  let startDate = startParsed.date;
  let endDate = endParsed.isCurrent ? null : endParsed.date;
  if (startDate && endDate && endDate < startDate) {
    endDate = startDate;
  }

  const strippedLine = `${s.slice(0, match.index)} ${s.slice(match.index + match[0].length)}`
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s|·\-–—,:]+|[\s|·\-–—,:]+$/g, '')
    .trim();

  return {
    startDate,
    endDate,
    isCurrent: endParsed.isCurrent,
    cleanedHeader: strippedLine
  };
}

function splitRoleAndOrganization(headerText) {
  const clean = String(headerText || '').replace(/^#+\s*/, '').trim();
  if (!clean) return { roleTitle: '', organization: null };

  const separators = [' | ', ' — ', ' – ', ' - ', ' @ ', ' en ', ' at '];
  for (const sep of separators) {
    const idx = clean.indexOf(sep);
    if (idx > 1) {
      return {
        roleTitle: clean.slice(0, idx).trim().slice(0, 200),
        organization: clean.slice(idx + sep.length).trim().slice(0, 200) || null
      };
    }
  }
  return { roleTitle: clean.slice(0, 200), organization: null };
}

function hasQuantitativeMetric(text) {
  return /(?:\b\d+(?:[.,]\d+)?\s*%|\$\s*\d|\b(?:USD|COP|EUR)\s*\d|\b\d+x\b|\b\d+\s+(?:usuarios|clientes|proyectos|horas|d[ií]as|personas|equipos|users|clients|projects))/i.test(text);
}

function parseExperiences(expLines, defaultSector) {
  const experiences = [];
  let current = null;

  const flushCurrent = () => {
    if (!current || !current.roleTitle) return;
    const resp = current.respLines.join('\n').trim();
    const ach = current.achLines.join('\n').trim();
    experiences.push({
      roleTitle: current.roleTitle.slice(0, 200),
      organization: current.organization ? current.organization.slice(0, 200) : null,
      sector: current.sector || defaultSector || null,
      startDate: current.startDate || null,
      endDate: current.isCurrent ? null : (current.endDate || null),
      isCurrent: Boolean(current.isCurrent),
      responsibilities: resp ? resp.slice(0, 2000) : null,
      achievements: ach ? ach.slice(0, 2000) : null
    });
  };

  for (const line of expLines) {
    if (!line) continue;
    const isBullet = /^(?:[-*•▪]|\d+[.)])\s+/.test(line);
    const isSubHeading = /^#{2,4}\s+/.test(line);
    const dateRange = !isBullet ? extractDateRangeFromLine(line) : null;

    if (isSubHeading || dateRange) {
      if (dateRange && !dateRange.cleanedHeader && current && !current.startDate) {
        // Línea únicamente de rango de fechas perteneciente al encabezado inmediato anterior
        current.startDate = dateRange.startDate;
        current.endDate = dateRange.endDate;
        current.isCurrent = dateRange.isCurrent;
        continue;
      }

      if (current) flushCurrent();

      const headerWithoutDates = dateRange ? dateRange.cleanedHeader : line.replace(/^#+\s*/, '').trim();
      const { roleTitle, organization } = splitRoleAndOrganization(headerWithoutDates);
      current = {
        roleTitle: roleTitle || headerWithoutDates,
        organization,
        sector: defaultSector || null,
        startDate: dateRange ? dateRange.startDate : null,
        endDate: dateRange ? dateRange.endDate : null,
        isCurrent: dateRange ? dateRange.isCurrent : false,
        respLines: [],
        achLines: []
      };
      continue;
    }

    if (!current) {
      const { roleTitle, organization } = splitRoleAndOrganization(line.replace(/^(?:[-*•▪])\s+/, ''));
      current = {
        roleTitle,
        organization,
        sector: defaultSector || null,
        startDate: null,
        endDate: null,
        isCurrent: false,
        respLines: [],
        achLines: []
      };
      continue;
    }

    const bodyLine = line.replace(/^(?:[-*•▪]|\d+[.)])\s+/, '').trim();
    if (!bodyLine) continue;

    // Segunda línea sin fecha que solo indica empresa (cuando el rol estaba arriba solo)
    if (!current.organization && !isBullet && current.respLines.length === 0 && bodyLine.length <= 80 && !hasQuantitativeMetric(bodyLine)) {
      current.organization = bodyLine.slice(0, 200);
      continue;
    }

    if (/^logros?\s*:/i.test(bodyLine) || /^achievements?\s*:/i.test(bodyLine)) {
      current.achLines.push(bodyLine.replace(/^(?:logros?|achievements?)\s*:\s*/i, '').trim());
    } else if (hasQuantitativeMetric(bodyLine)) {
      current.achLines.push(bodyLine);
    } else {
      current.respLines.push(bodyLine);
    }
  }

  flushCurrent();
  return experiences.slice(0, 15);
}

const INSTITUTION_HINTS = /\b(?:universidad|university|instituto|institute|college|school|escuela|polit[eé]cnico|politecnico|sena|unad|mit|stanford|harvard|tec\s+de|corporaci[oó]n\s+universitaria|fundaci[oó]n\s+universitaria|academia|academy|bootcamp)\b/i;

function parseEducations(eduLines) {
  const educations = [];

  for (const rawLine of eduLines) {
    const line = rawLine.replace(/^(?:[-*•▪]|\d+[.)]|#{2,4})\s+/, '').trim();
    if (!line || line.length < 4) continue;

    const years = (line.match(/\b(19\d{2}|20\d{2})\b/g) || []).map(Number).filter((y) => y >= 1960 && y <= 2035);
    const startYear = years.length >= 2 ? Math.min(years[0], years[1]) : null;
    const endYear = years.length >= 2 ? Math.max(years[0], years[1]) : (years.length === 1 ? years[0] : null);

    const noYears = line
      .replace(/\(\s*(?:19|20)\d{2}(?:\s*[-–—a]\s*(?:(?:19|20)\d{2}|Actualidad|Present))?\s*\)/gi, '')
      .replace(/\b(?:19|20)\d{2}\s*[-–—]\s*(?:(?:19|20)\d{2}|Actualidad|Present)\b/gi, '')
      .replace(/\b(?:19|20)\d{2}\b/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s|·\-–—,]+|[\s|·\-–—,]+$/g, '')
      .trim();

    const parts = noYears.split(/\s*(?:\||—|–| - |,)\s*/).map((p) => p.trim()).filter(Boolean);
    let institution = '';
    let degree = '';
    let fieldOfStudy = null;

    if (parts.length >= 2) {
      const instIdx = parts.findIndex((p) => INSTITUTION_HINTS.test(p));
      if (instIdx === 0) {
        institution = parts[0];
        degree = parts[1];
        fieldOfStudy = parts[2] || null;
      } else if (instIdx > 0) {
        institution = parts[instIdx];
        degree = parts[0];
        fieldOfStudy = parts.find((_, i) => i !== 0 && i !== instIdx) || null;
      } else {
        degree = parts[0];
        institution = parts[1];
        fieldOfStudy = parts[2] || null;
      }
    } else if (INSTITUTION_HINTS.test(noYears)) {
      institution = noYears;
    } else {
      degree = noYears;
      institution = 'Institución académica';
    }

    if (!fieldOfStudy && degree) {
      const enMatch = /\b(?:en|in)\s+([^,|()]{3,80})$/i.exec(degree);
      if (enMatch) fieldOfStudy = enMatch[1].trim();
    }

    if (institution) {
      educations.push({
        institution: institution.slice(0, 200),
        degree: degree ? degree.slice(0, 200) : null,
        fieldOfStudy: fieldOfStudy ? fieldOfStudy.slice(0, 200) : null,
        startYear,
        endYear
      });
    }
  }

  return educations.slice(0, 10);
}

function estimateSkillYearsAndLevel(sanitizedText, skill) {
  const escaped = skill.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(?:${escaped})[^\\n]{0,25}?(\\d{1,2})\\s*(?:a[ñn]os|anos|years?|yrs?)`, 'i');
  const match = rx.exec(sanitizedText);
  const years = match ? Math.min(40, Math.max(0.5, Number(match[1]))) : null;

  let level = 'INTERMEDIATE';
  if (years !== null) {
    level = years >= 5 ? 'EXPERT' : (years >= 3 ? 'ADVANCED' : (years < 1 ? 'BASIC' : 'INTERMEDIATE'));
  } else {
    const levelRx = new RegExp(`(?:${escaped})[^\\n]{0,25}?(experto|expert|avanzado|advanced|b[aá]sico|basic)`, 'i');
    const lm = levelRx.exec(sanitizedText);
    if (lm) {
      const tok = normalize(lm[1]);
      if (tok.startsWith('expert')) level = 'EXPERT';
      else if (tok.startsWith('avanz') || tok.startsWith('advanc')) level = 'ADVANCED';
      else if (tok.startsWith('bas')) level = 'BASIC';
    }
  }
  return { years, level };
}

function inferLanguages(sanitizedText, langLines) {
  const results = [];
  const seenLang = new Set();
  const scopeText = langLines.length ? langLines.join('\n') : sanitizedText;

  const langDefs = [
    { label: 'Español', regex: /\b(?:espa[ñn]ol|spanish)\b(?:\s*[:(\-]\s*(nativo|native|c[12]|b[12]|a[12]|avanzado|fluent|intermedio))?/gi },
    { label: 'Inglés', regex: /\b(?:ingl[eé]s|english)\b(?:\s*[:(\-]\s*(nativo|native|c[12]|b[12]|a[12]|avanzado|advanced|fluent|biling[üu]e|bilingual|intermedio|intermediate|b[aá]sico|basic))?/gi },
    { label: 'Portugués', regex: /\b(?:portugu[eé]s|portuguese)\b(?:\s*[:(\-]\s*(nativo|native|c[12]|b[12]|a[12]|avanzado|fluent|intermedio|b[aá]sico))?/gi },
    { label: 'Francés', regex: /\b(?:franc[eé]s|french)\b(?:\s*[:(\-]\s*(nativo|native|c[12]|b[12]|a[12]|avanzado|fluent|intermedio|b[aá]sico))?/gi }
  ];

  for (const def of langDefs) {
    let m;
    while ((m = def.regex.exec(scopeText)) !== null) {
      const level = m[1] ? m[1].trim().toUpperCase() : null;
      const formatted = level ? `${def.label} (${level})` : def.label;
      if (!seenLang.has(def.label)) {
        seenLang.add(def.label);
        results.push(formatted);
      }
      break;
    }
  }
  return results;
}

function inferCertifications(certLines) {
  const items = [];
  const seen = new Set();
  for (const raw of certLines) {
    const clean = raw.replace(/^(?:[-*•▪]|\d+[.)])\s+/, '').trim();
    if (!clean) continue;
    for (const part of clean.split(/\s*[;|]\s*/)) {
      const p = part.trim();
      const norm = normalize(p);
      if (p.length >= 3 && !seen.has(norm)) {
        seen.add(norm);
        items.push(p.slice(0, 180));
      }
    }
  }
  return items.slice(0, 15);
}

function inferTargetSector({ sanitizedText, headline, skills }) {
  const headText = normalize(headline || '');
  const headTokens = new Set(headText.split(/[^a-z0-9+#]+/).filter(Boolean));
  const headlineScores = new Map();

  for (const cat of catalog.CATEGORIES) {
    if (cat.kind !== 'JOB') continue;
    let hScore = 0;
    for (const kw of cat.keywords || []) {
      const nkw = normalize(kw);
      if (headTokens.has(nkw) || (nkw.length >= 4 && headText.includes(nkw))) {
        hScore += nkw.includes(' ') ? 3 : 2;
      }
    }
    if (hScore > 0) headlineScores.set(cat.code, hScore);
  }

  const sortedHeadline = [...headlineScores.entries()].sort((a, b) => b[1] - a[1]);
  if (sortedHeadline.length && (!sortedHeadline[1] || sortedHeadline[0][1] > sortedHeadline[1][1])) {
    return sortedHeadline[0][0];
  }

  const scores = new Map();
  const addScore = (cat, weight) => {
    if (cat && VALID_JOB_SECTORS.has(cat)) {
      scores.set(cat, (scores.get(cat) || 0) + weight);
    }
  };

  for (const s of skills || []) {
    if (/^sap\b/i.test(s.name) && s.sector === 'SOFTWARE_IT') {
      addScore('JOB_SAP_ERP', 3);
    } else {
      addScore(TAXONOMY_SECTOR_TO_CATEGORY[s.sector], 2);
    }
  }

  const bodyText = normalize(`${headline || ''} ${String(sanitizedText || '').slice(0, 1200)}`);
  const bodyTokens = new Set(bodyText.split(/[^a-z0-9+#]+/).filter(Boolean));

  for (const cat of catalog.CATEGORIES) {
    if (cat.kind !== 'JOB') continue;
    for (const kw of cat.keywords || []) {
      const nkw = normalize(kw);
      if (bodyTokens.has(nkw) || (nkw.length >= 4 && bodyText.includes(nkw))) {
        addScore(cat.code, 1);
      }
    }
  }

  let bestCat = 'OTHER';
  let bestScore = 0;
  for (const [cat, score] of scores.entries()) {
    if (score > bestScore) {
      bestScore = score;
      bestCat = cat;
    }
  }
  return bestCat;
}

function inferPreferredLocations(headerLines, sanitizedText) {
  const locLine = headerLines.find((l) => /\b(?:ubicaci[oó]n|ciudad|location|city)\s*:/i.test(l));
  if (locLine) {
    const val = locLine.replace(/^.*?\b(?:ubicaci[oó]n|ciudad|location|city)\s*:\s*/i, '').trim();
    if (val) return val.slice(0, 250);
  }

  const cityMatches = [];
  const candidates = [
    /\bBogot[aá]\b/i, /\bMedell[ií]n\b/i, /\bCali\b/i, /\bBarranquilla\b/i, /\bColombia\b/i,
    /\bCiudad\s+de\s+M[eé]xico\b/i, /\bM[eé]xico\b/i, /\bMadrid\b/i, /\bBarcelona\b/i,
    /\bBuenos\s+Aires\b/i, /\bLima\b/i, /\bSantiago\b/i, /\bRemoto\b/i, /\bRemote\b/i
  ];
  const scope = `${headerLines.join(' ')} ${sanitizedText.slice(0, 400)}`;
  for (const rx of candidates) {
    const m = rx.exec(scope);
    if (m && !cityMatches.includes(m[0])) cityMatches.push(m[0]);
  }
  return cityMatches.length ? cityMatches.slice(0, 3).join(', ') : null;
}

function totalExperienceYears(experiences = []) {
  let totalMonths = 0;
  const now = new Date();
  for (const exp of experiences) {
    if (!exp.startDate) continue;
    const start = new Date(exp.startDate);
    const end = exp.isCurrent ? now : (exp.endDate ? new Date(exp.endDate) : null);
    if (!end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    const months = Math.max(0, (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()));
    totalMonths += months;
  }
  return totalMonths / 12;
}

/**
 * Extrae todos los campos estructurados de `CandidateProfiles` y colecciones hijas
 * (`ProfileExperiences`, `ProfileEducations`, `ProfileSkills`) desde un CV en ES/EN.
 */
function parseResumeToProfile(rawText) {
  const { sanitizedText, privacyWarnings } = inspectResumePrivacy(rawText);
  const sections = segmentSections(sanitizedText);

  const nonMetaHeaderLines = sections.header
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .filter((l) => l && !/@|https?:\/\/|linkedin\.com|github\.com|\+?\d[\d\s\-()]{7,}/i.test(l))
    .filter((l) => !/^(?:roles?\s+objetivo|nivel|modalidad|ubicaci[oó]n|location|target\s+roles?)\s*:/i.test(l));

  const extractedRawSkills = extractSkillsFromText(sanitizedText, { limit: 35 });
  const skills = [];
  const seenSkillNorm = new Set();
  for (const sk of extractedRawSkills) {
    if (!sk.normalizedName || seenSkillNorm.has(sk.normalizedName)) continue;
    seenSkillNorm.add(sk.normalizedName);
    const est = estimateSkillYearsAndLevel(sanitizedText, sk);
    skills.push({
      name: sk.name,
      normalizedName: sk.normalizedName,
      category: sk.category || 'TECHNICAL',
      level: est.level,
      years: est.years,
      sector: sk.sector
    });
  }

  let headline = nonMetaHeaderLines[0] || '';
  if (headline && /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){1,3}$/.test(headline) && nonMetaHeaderLines[1]) {
    // Línea 0 parece nombre del candidato y línea 1 es el titular profesional
    headline = nonMetaHeaderLines[1];
  }

  const summary = sections.summary.filter(Boolean).join(' ').trim()
    || nonMetaHeaderLines.slice(1, 4).join(' ').trim();

  const targetSector = inferTargetSector({ sanitizedText, headline, skills });
  const experiences = parseExperiences(sections.experience, targetSector);
  const educations = parseEducations(sections.education);

  if (!headline && experiences[0]) {
    headline = experiences[0].roleTitle;
  }

  const rolesLine = sections.header.find((l) => /\b(?:roles?\s+objetivo|target\s+roles?)\s*:/i.test(l));
  let targetRoles = rolesLine
    ? rolesLine.replace(/^.*?\b(?:roles?\s+objetivo|target\s+roles?)\s*:\s*/i, '').trim()
    : '';
  if (!targetRoles) {
    const roleSet = [headline, ...experiences.map((e) => e.roleTitle)].filter(Boolean);
    targetRoles = [...new Set(roleSet)].slice(0, 3).join(', ');
  }

  let seniority = inferSeniority({
    title: `${headline} ${targetRoles}`,
    description: summary
  });
  if (!seniority && experiences.length) {
    const yrs = totalExperienceYears(experiences);
    if (yrs >= 6) seniority = 'SENIOR';
    else if (yrs >= 2.5) seniority = 'MID';
    else if (yrs >= 0.5) seniority = 'JUNIOR';
  }

  const preferredWorkMode = inferWorkMode({
    title: sections.header.join(' '),
    description: summary
  });
  const preferredLocations = inferPreferredLocations(sections.header, sanitizedText);
  const languages = inferLanguages(sanitizedText, sections.languages);
  const certifications = inferCertifications(sections.certifications);

  return {
    profile: {
      headline: headline ? headline.slice(0, 255) : null,
      summary: summary ? summary.slice(0, 2000) : null,
      targetRoles: targetRoles ? targetRoles.slice(0, 500) : null,
      targetSector,
      seniority: seniority || null,
      preferredWorkMode: preferredWorkMode || 'ANY',
      preferredLocations: preferredLocations || null,
      languages,
      certifications,
      languagesJson: languages.length ? JSON.stringify(languages) : null,
      certificationsJson: certifications.length ? JSON.stringify(certifications) : null
    },
    experiences,
    educations,
    skills: skills.map(({ sector: _s, ...rest }) => rest),
    privacyWarnings,
    sanitizedText
  };
}

module.exports = {
  MAX_FILE_BYTES,
  ALLOWED_EXTENSIONS,
  extractTextFromUpload,
  parseResumeToProfile,
  parseSingleDate,
  extractDateRangeFromLine
};
