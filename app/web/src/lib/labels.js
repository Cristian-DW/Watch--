/**
 * Traducción de valores del dominio a lenguaje cercano y libre de jerga técnica.
 */
export const CAREER_STAGES = [
  {
    id: 'FIRST_JOB',
    title: 'Busco mi primer empleo',
    subtitle: 'Te guiamos paso a paso para armar tu perfil y postularte con confianza.',
    greeting: 'Demos tus primeros pasos hacia tu oportunidad ideal',
    firstStepLabel: 'Explorar empleos iniciales',
    firstStepRoute: '/empleos'
  },
  {
    id: 'GROW_CAREER',
    title: 'Quiero crecer en mi carrera',
    subtitle: 'Encuentra roles con mayor impacto y descubre qué habilidades potenciar.',
    greeting: 'Sigamos impulsando tu crecimiento profesional',
    firstStepLabel: 'Ver oportunidades clave',
    firstStepRoute: '/empleos'
  },
  {
    id: 'CAREER_CHANGE',
    title: 'Quiero cambiar de área o explorar',
    subtitle: 'Identifica roles afines a tu experiencia y nuevas áreas para ti.',
    greeting: 'Exploremos nuevos caminos para tu talento',
    firstStepLabel: 'Descubrir vacantes afines',
    firstStepRoute: '/empleos'
  },
  {
    id: 'IMPROVE_CV_INTERVIEW',
    title: 'Quiero mejorar mi CV y entrevistas',
    subtitle: 'Enfócate en destacar tus logros y prepararte mejor para cada proceso.',
    greeting: 'Fortalezcamos tu presentación y confianza',
    firstStepLabel: 'Revisar próximos pasos',
    firstStepRoute: '/empleos'
  }
];

export const SECTOR_OPTIONS = [
  { value: 'JOB_SOFTWARE_DEV', label: 'Tecnología y software' },
  { value: 'JOB_BUSINESS_FINANCE', label: 'Administración y finanzas' },
  { value: 'JOB_MARKETING_SALES', label: 'Marketing y ventas' },
  { value: 'JOB_OPERATIONS_LOGISTICS', label: 'Operaciones y logística' },
  { value: 'JOB_EDUCATION_LEGAL', label: 'Educación o salud' }
];

export const WORK_MODE_LABELS = {
  ANY: 'Cualquiera',
  REMOTE: 'Remoto',
  HYBRID: 'Híbrido',
  ONSITE: 'Presencial'
};

export const SENIORITY_LABELS = {
  INTERN: 'Práctica / Pasantía',
  JUNIOR: 'Inicial / Junior',
  MID: 'Intermedio',
  SENIOR: 'Sénior',
  LEAD: 'Líder / Coordinación',
  EXECUTIVE: 'Dirección / Ejecutiva'
};

export const RANKING_MODES = [
  {
    value: 'HYBRID',
    label: 'Ajuste inteligente',
    hint: 'Combina tu búsqueda, afinidad del rol, habilidades y preferencias.'
  },
  {
    value: 'HYBRID_TFIDF',
    label: 'Híbrido rápido',
    hint: 'Prioriza relevancia por contenido, habilidades y preferencias en menos tiempo.'
  },
  {
    value: 'PROFILE_B1',
    label: 'Por perfil',
    hint: 'Da más peso a las habilidades y preferencias de tu perfil.'
  },
  {
    value: 'BASELINE_B0',
    label: 'Búsqueda clásica',
    hint: 'Ordena principalmente según coincidencia exacta de palabras clave.'
  }
];

export const APPLICATION_STATUSES = [
  { value: 'NEW', label: 'Nueva' },
  { value: 'SAVED', label: 'Guardada' },
  { value: 'APPLIED', label: 'Postulada' },
  { value: 'INTERVIEWING', label: 'Entrevista' },
  { value: 'OFFER', label: 'Oferta' },
  { value: 'DISCARDED', label: 'Descartada' }
];

export const PRIORITY_META = {
  1: { label: 'Prioridad alta', badgeClass: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' },
  2: { label: 'Prioridad media', badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' },
  3: { label: 'Sugerencia', badgeClass: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300' }
};

export const ACTION_TYPE_LABELS = {
  COMPLETE_PROFILE: 'Completar perfil',
  UPDATE_RESUME: 'Mejorar hoja de vida',
  LEARN_SKILL: 'Fortalecer habilidad',
  APPLY_JOB: 'Postularte',
  PRACTICE_INTERVIEW: 'Practicar entrevista',
  ADJUST_PREFERENCES: 'Ajustar búsqueda'
};

export function getCareerStage(id) {
  return CAREER_STAGES.find((s) => s.id === id) || CAREER_STAGES[1];
}

export function cleanUserFacingText(text) {
  if (!text) return '';
  return String(text)
    .replace(/\bWATCHES\b|\bWatches\b|\bWatch\b/g, 'búsquedas')
    .replace(/\bCOLD_START\b|\bQUERY_ONLY\b/g, 'perfil inicial')
    .replace(/\bPARTIAL_PROFILE\b/g, 'perfil en construcción')
    .replace(/\bFULL_PROFILE\b/g, 'perfil completo')
    .replace(/\bONNX_MINILM\b|\bONNX\b/g, 'análisis inteligente')
    .replace(/\bTFIDF_FALLBACK\b|\bTFIDF\b|\bTF-IDF\b/g, 'análisis rápido')
    .replace(/\bBASELINE_B0\b|\bPROFILE_B1\b|\bHYBRID_TFIDF\b|\bHYBRID\b/g, 'ordenamiento elegido')
    .replace(/\bOData\b|\bBTP Trial\b/gi, '');
}

export function safeParseJson(value, fallback = null) {
  if (!value) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function formatScorePct(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return 0;
  if (n > 1) return Math.min(100, Math.round(n));
  return Math.max(0, Math.min(100, Math.round(n * 100)));
}

export function mapRouteFromTarget(target) {
  if (!target || !target.route) return '/empleos';
  const r = String(target.route).toLowerCase();
  if (r.includes('profile') || r.includes('resume')) return '/perfil';
  if (r.includes('interview')) return '/entrevistas';
  if (r.includes('mentor')) return '/';
  if (r.includes('watch') || r.includes('job')) {
    return target.watchId ? `/empleos?busqueda=${encodeURIComponent(target.watchId)}` : '/empleos';
  }
  return '/empleos';
}

export function sanitizeCategoryLabel(label) {
  if (!label) return 'General';
  return String(label).replace(/^SAP\s*&\s*/i, 'Sistemas y ').replace(/\bSAP\b/gi, 'ERP');
}
