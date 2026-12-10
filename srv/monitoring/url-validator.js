/**
 * Validador de URLs directas y calidad mínima de vacantes.
 *
 * Evita que entren al sistema enlaces que apunten a páginas de inicio,
 * listados genéricos de búsqueda (ej. /ofertas-empleo/?trabajo=...,
 * /trabajo-de-..., /jobs/search, /jobs?q=..., /search) o vacantes sin
 * información mínima utilizable.
 *
 * Las vacantes simuladas (isSimulated = true) se marcan explícitamente como
 * SIMULATED sin URL externa para consultarse internamente en WATCH.
 */

const GENERIC_LISTING_PATHS = [
  /^\/?$/i,
  /\/ofertas-empleo\/?$/i,
  /\/ofertas-de-empleo\/?$/i,
  /\/trabajo-de-[^/]+\/?$/i,
  /\/empleos-de-[^/]+\/?$/i,
  /\/jobs\/search\/?$/i,
  /\/jobs\/?$/i,
  /\/vacantes\/?$/i,
  /\/empleos\/?$/i,
  /\/ofertas\/?$/i,
  /\/careers\/?$/i,
  /\/search\/?$/i,
  /\/buscar\/?$/i,
  /\/resultados\/?$/i,
  /\/job-search\/?$/i
];

const SEARCH_QUERY_KEYS = [
  'q', 'query', 'keywords', 'keyword', 'trabajo', 'search', 'busqueda', 'k'
];

/**
 * Evalúa si una URL apunta a una vacante directa y no a un listado de búsqueda
 * o página de inicio. Exige siempre una URL http/https directa.
 *
 * @param {string|null|undefined} rawUrl
 * @returns {{ valid: boolean, url: string|null, linkStatus: string, reason: string|null }}
 */
function validateJobUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, url: null, linkStatus: 'INVALID_LINK', reason: 'URL ausente.' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, url: null, linkStatus: 'INVALID_LINK', reason: 'Formato de URL inválido.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, url: null, linkStatus: 'INVALID_LINK', reason: 'Protocolo no permitido.' };
  }

  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';

  // 1. Rechazar páginas de inicio sin ruta de vacante
  if (pathname === '/') {
    return {
      valid: false,
      url: null,
      linkStatus: 'INVALID_LINK',
      reason: 'La URL apunta a la página de inicio, no a una vacante directa.'
    };
  }

  // 2. Rechazar rutas genéricas de búsqueda o listados
  if (GENERIC_LISTING_PATHS.some((re) => re.test(pathname))) {
    return {
      valid: false,
      url: null,
      linkStatus: 'INVALID_LINK',
      reason: 'La URL apunta a un listado de búsqueda genérico, no a una vacante directa.'
    };
  }

  // 3. Rechazar URLs con parámetros de búsqueda que no tienen identificador de oferta
  const hasSearchParam = SEARCH_QUERY_KEYS.some((key) => parsed.searchParams.has(key));
  const looksLikeDetailId = /\/\d{4,}|\/view\/|\/viewjob|\/job\/|\/vacante\/|\/oferta\/|\/[a-f0-9-]{8,}/i.test(pathname)
    || parsed.searchParams.has('jk')
    || parsed.searchParams.has('jobId')
    || parsed.searchParams.has('id');

  if (hasSearchParam && !looksLikeDetailId) {
    return {
      valid: false,
      url: null,
      linkStatus: 'INVALID_LINK',
      reason: 'La URL contiene parámetros de búsqueda sin identificador directo de vacante.'
    };
  }

  return {
    valid: true,
    url: parsed.toString(),
    linkStatus: 'UNVERIFIED',
    reason: null
  };
}

/**
 * Verifica que una vacante contenga información mínima utilizable
 * (título y empresa no vacíos).
 */
function hasMinimumJobInfo(item) {
  if (!item || typeof item !== 'object') return false;
  const title = String(item.title || '').trim();
  const company = String(item.company || '').trim();
  return title.length >= 3 && company.length >= 2;
}

module.exports = {
  validateJobUrl,
  hasMinimumJobInfo,
  GENERIC_LISTING_PATHS,
  SEARCH_QUERY_KEYS
};
