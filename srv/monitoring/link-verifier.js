/**
 * Verificador ligero de vigencia y enlace directo de vacantes reales.
 *
 * Comprueba que la URL de cada vacante:
 *  - Sea un permalink directo válido tras seguir redirecciones (sin homepages ni listados).
 *  - No supere la antigüedad máxima configurable ni tenga fecha de expiración vencida.
 *  - No devuelva HTTP 404/410 ni textos explícitos de vacante cerrada/llenada.
 *  - Clasifique honestamente bloqueos anti-bot (401/403/429) como `UNVERIFIED`
 *    sin intentar evadir protecciones externas.
 */
const { validateJobUrl } = require('./url-validator');

const CLOSED_JOB_PATTERNS = [
  /vacante\s+(cerrada|finalizada|expirada|no\s+disponible)/i,
  /oferta\s+(cerrada|finalizada|vencida)/i,
  /proceso\s+de\s+selecci[oó]n\s+(cerrado|finalizado)/i,
  /no\s+longer\s+accepting\s+applications/i,
  /this\s+(job|position|role|opening|posting)\s+(has\s+expired|is\s+closed|is\s+no\s+longer\s+available|has\s+been\s+filled)/i,
  /position\s+has\s+been\s+filled/i,
  /sorry,?\s+this\s+job\s+is\s+no\s+longer/i
];

const verificationCache = new Map();

function clearVerificationCache() {
  verificationCache.clear();
}

/**
 * Evalúa si la vacante está vigente según `expiresAt` y `publishedAt`.
 */
function checkFreshness({ publishedAt, expiresAt } = {}, { maxAgeDays = 60, now = Date.now() } = {}) {
  if (expiresAt) {
    const expMs = Date.parse(expiresAt);
    if (!Number.isNaN(expMs) && expMs < now) {
      return { fresh: false, linkStatus: 'EXPIRED', reason: 'Fecha de expiración vencida.' };
    }
  }
  if (publishedAt && maxAgeDays > 0) {
    const pubMs = Date.parse(publishedAt);
    if (!Number.isNaN(pubMs) && now - pubMs > maxAgeDays * 86400000) {
      return { fresh: false, linkStatus: 'EXPIRED', reason: 'Vacante supera la antigüedad máxima permitida.' };
    }
  }
  return { fresh: true, linkStatus: null, reason: null };
}

/**
 * Verifica una URL candidata realizando una petición HTTP con timeout corto y caché.
 */
async function verifyJobUrl(rawUrl, {
  timeoutMs = 3500,
  cacheTtlMinutes = 180,
  fetchImpl = global.fetch
} = {}) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const initial = validateJobUrl(rawUrl);

  if (!initial.valid) {
    return {
      keep: false,
      linkStatus: 'INVALID_LINK',
      url: null,
      verifiedAt: nowIso,
      reason: initial.reason
    };
  }

  const cached = verificationCache.get(initial.url);
  if (cached && cacheTtlMinutes > 0 && nowMs - cached.cachedAt < cacheTtlMinutes * 60000) {
    return { ...cached.result };
  }

  const saveAndReturn = (result) => {
    if (cacheTtlMinutes > 0) {
      verificationCache.set(initial.url, { cachedAt: nowMs, result });
    }
    return result;
  };

  if (typeof fetchImpl !== 'function') {
    return saveAndReturn({
      keep: true,
      linkStatus: 'UNVERIFIED',
      url: initial.url,
      verifiedAt: nowIso,
      reason: 'Cliente fetch no disponible en este entorno.'
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(initial.url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'WATCH-Employability-Verifier/0.1',
        Accept: 'text/html,application/xhtml+xml'
      }
    });

    const finalCheck = validateJobUrl(res.url || initial.url);
    if (!finalCheck.valid) {
      return saveAndReturn({
        keep: false,
        linkStatus: 'INVALID_LINK',
        url: null,
        verifiedAt: nowIso,
        reason: 'Redirección a página no directa.'
      });
    }

    if (res.status === 404 || res.status === 410) {
      return saveAndReturn({
        keep: false,
        linkStatus: 'EXPIRED',
        url: finalCheck.url,
        verifiedAt: nowIso,
        reason: `HTTP ${res.status}`
      });
    }

    if (res.status === 401 || res.status === 403 || res.status === 429) {
      return saveAndReturn({
        keep: true,
        linkStatus: 'UNVERIFIED',
        url: finalCheck.url,
        verifiedAt: nowIso,
        reason: `HTTP ${res.status} (protección anti-bot)`
      });
    }

    if (res.status >= 500 || !res.ok) {
      return saveAndReturn({
        keep: false,
        linkStatus: 'INVALID_LINK',
        url: finalCheck.url,
        verifiedAt: nowIso,
        reason: `HTTP ${res.status}`
      });
    }

    const bodyText = typeof res.text === 'function'
      ? String((await res.text()) || '').slice(0, 40000)
      : '';

    if (CLOSED_JOB_PATTERNS.some((re) => re.test(bodyText))) {
      return saveAndReturn({
        keep: false,
        linkStatus: 'EXPIRED',
        url: finalCheck.url,
        verifiedAt: nowIso,
        reason: 'Texto de vacante cerrada detectado.'
      });
    }

    return saveAndReturn({
      keep: true,
      linkStatus: 'ACTIVE',
      url: finalCheck.url,
      verifiedAt: nowIso,
      reason: null
    });
  } catch (err) {
    const reason = err && err.name === 'AbortError'
      ? 'Timeout verificando enlace.'
      : (err && err.message) || 'Error verificando enlace.';
    const urlOnFail = err && err.name === 'AbortError' ? initial.url : null;
    return saveAndReturn({
      keep: false,
      linkStatus: 'INVALID_LINK',
      url: urlOnFail,
      verifiedAt: nowIso,
      reason
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Verifica vigencia por fecha y evalúa la(s) URL(s) candidata(s) de una vacante.
 */
async function verifyJobPosting(job, options = {}) {
  const nowMs = options.now ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const freshness = checkFreshness(job, {
    maxAgeDays: options.maxAgeDays ?? 60,
    now: nowMs
  });
  if (!freshness.fresh) {
    return {
      keep: false,
      linkStatus: freshness.linkStatus,
      url: null,
      verifiedAt: nowIso,
      reason: freshness.reason
    };
  }

  const candidates = [...new Set([...(job.candidateUrls || []), job.url].filter(Boolean))];
  if (!candidates.length) {
    return {
      keep: false,
      linkStatus: 'INVALID_LINK',
      url: null,
      verifiedAt: nowIso,
      reason: 'URL ausente.'
    };
  }

  if (options.enabled === false) {
    for (const candidate of candidates) {
      const check = validateJobUrl(candidate);
      if (check.valid) {
        return {
          keep: true,
          linkStatus: 'UNVERIFIED',
          url: check.url,
          verifiedAt: null,
          reason: null
        };
      }
    }
    return {
      keep: false,
      linkStatus: 'INVALID_LINK',
      url: null,
      verifiedAt: null,
      reason: 'Ninguna URL candidata es un enlace directo válido.'
    };
  }

  let firstUnverified = null;
  let lastStatus = 'INVALID_LINK';
  let lastReason = 'Ninguna URL candidata superó la verificación.';

  for (const candidate of candidates) {
    const res = await verifyJobUrl(candidate, options);
    if (res.keep && res.linkStatus === 'ACTIVE') {
      return res;
    }
    if (res.keep && res.linkStatus === 'UNVERIFIED' && !firstUnverified) {
      firstUnverified = res;
    }
    if (!res.keep) {
      lastStatus = res.linkStatus || lastStatus;
      lastReason = res.reason || lastReason;
    }
  }

  if (firstUnverified) {
    return firstUnverified;
  }

  return {
    keep: false,
    linkStatus: lastStatus,
    url: null,
    verifiedAt: nowIso,
    reason: lastReason
  };
}

/**
 * Ejecuta una función asíncrona sobre una lista con concurrencia acotada.
 */
async function mapWithConcurrency(items, concurrency, fn) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return [];
  const limit = Math.max(1, Number(concurrency) || 5);
  const results = new Array(list.length);
  let cursor = 0;

  async function worker() {
    while (cursor < list.length) {
      const index = cursor++;
      results[index] = await fn(list[index], index);
    }
  }

  const workers = Array.from({ length: Math.min(limit, list.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

module.exports = {
  CLOSED_JOB_PATTERNS,
  checkFreshness,
  verifyJobUrl,
  verifyJobPosting,
  mapWithConcurrency,
  clearVerificationCache
};
