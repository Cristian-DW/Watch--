/**
 * Pruebas unitarias del verificador de vigencia y enlaces directos (`link-verifier.js`).
 */
const {
  checkFreshness,
  verifyJobUrl,
  verifyJobPosting,
  clearVerificationCache
} = require('../srv/monitoring/link-verifier');

describe('Link Verifier — vigencia y detección de enlaces rotos/cerrados', () => {

  beforeEach(() => {
    clearVerificationCache();
  });

  it('marca como ACTIVE una vacante directa que responde HTTP 200 sin textos de cierre', async () => {
    const fetchMock = async (url) => ({
      ok: true,
      status: 200,
      url,
      async text() {
        return '<html><title>Senior Node Engineer</title><body>Apply now to join our team.</body></html>';
      }
    });

    const res = await verifyJobUrl('https://remotive.com/remote-jobs/software-dev/senior-node-98765', {
      fetchImpl: fetchMock,
      cacheTtlMinutes: 0
    });
    expect(res.keep).toBe(true);
    expect(res.linkStatus).toBe('ACTIVE');
    expect(res.url).toBe('https://remotive.com/remote-jobs/software-dev/senior-node-98765');
    expect(res.verifiedAt).toBeTruthy();
  });

  it('marca como EXPIRED respuestas HTTP 404/410 y textos explícitos de vacante cerrada', async () => {
    const res404 = await verifyJobUrl('https://remotive.com/remote-jobs/software-dev/old-role-11111', {
      fetchImpl: async (url) => ({ ok: false, status: 404, url, async text() { return ''; } }),
      cacheTtlMinutes: 0
    });
    expect(res404.keep).toBe(false);
    expect(res404.linkStatus).toBe('EXPIRED');

    const resClosedEs = await verifyJobUrl('https://www.arbeitnow.com/jobs/companies/acme/dev-22222', {
      fetchImpl: async (url) => ({
        ok: true,
        status: 200,
        url,
        async text() { return '<html><body>Lo sentimos, esta vacante cerrada ya no recibe hojas de vida.</body></html>'; }
      }),
      cacheTtlMinutes: 0
    });
    expect(resClosedEs.keep).toBe(false);
    expect(resClosedEs.linkStatus).toBe('EXPIRED');

    const resClosedEn = await verifyJobUrl('https://www.arbeitnow.com/jobs/companies/acme/dev-33333', {
      fetchImpl: async (url) => ({
        ok: true,
        status: 200,
        url,
        async text() { return '<html><body>No longer accepting applications for this role.</body></html>'; }
      }),
      cacheTtlMinutes: 0
    });
    expect(resClosedEn.keep).toBe(false);
    expect(resClosedEn.linkStatus).toBe('EXPIRED');
  });

  it('rechaza redirecciones a páginas de inicio o listados de búsqueda (INVALID_LINK)', async () => {
    const resHome = await verifyJobUrl('https://www.portal.com/job/998877', {
      fetchImpl: async () => ({ ok: true, status: 200, url: 'https://www.portal.com/', async text() { return ''; } }),
      cacheTtlMinutes: 0
    });
    expect(resHome.keep).toBe(false);
    expect(resHome.linkStatus).toBe('INVALID_LINK');

    const resSearch = await verifyJobUrl('https://www.portal.com/job/998878', {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        url: 'https://www.portal.com/jobs/search?q=developer',
        async text() { return ''; }
      }),
      cacheTtlMinutes: 0
    });
    expect(resSearch.keep).toBe(false);
    expect(resSearch.linkStatus).toBe('INVALID_LINK');
  });

  it('clasifica bloqueos anti-bot 403/429 sobre URL directa como UNVERIFIED sin bloquear la oferta', async () => {
    const res403 = await verifyJobUrl('https://www.linkedin.com/jobs/view/4012345678/', {
      fetchImpl: async (url) => ({ ok: false, status: 403, url, async text() { return 'Just a moment...'; } }),
      cacheTtlMinutes: 0
    });
    expect(res403.keep).toBe(true);
    expect(res403.linkStatus).toBe('UNVERIFIED');
    expect(res403.url).toBe('https://www.linkedin.com/jobs/view/4012345678/');
  });

  it('detecta vacantes vencidas por fecha de expiración o antigüedad máxima', () => {
    const now = Date.UTC(2026, 11, 8);
    expect(checkFreshness({ expiresAt: '2026-12-01T00:00:00Z' }, { now }).fresh).toBe(false);
    expect(checkFreshness({ publishedAt: '2026-08-01T00:00:00Z' }, { maxAgeDays: 60, now }).fresh).toBe(false);
    expect(checkFreshness({
      publishedAt: '2026-12-01T00:00:00Z',
      expiresAt: '2027-01-01T00:00:00Z'
    }, { maxAgeDays: 60, now }).fresh).toBe(true);
  });

  it('selecciona el primer enlace directo ACTIVE dentro de candidateUrls (caso SerpAPI apply_options)', async () => {
    const fetchMock = async (url) => {
      if (url.includes('404')) return { ok: false, status: 404, url, async text() { return ''; } };
      return { ok: true, status: 200, url, async text() { return '<html><body>Open role, apply today</body></html>'; } };
    };

    const res = await verifyJobPosting({
      url: 'https://www.elempleo.com/co/ofertas-empleo/?trabajo=sap',
      candidateUrls: [
        'https://www.elempleo.com/co/ofertas-empleo/?trabajo=sap',
        'https://company.example.com/jobs/404-closed',
        'https://company.example.com/jobs/sap-btp-architect-5555'
      ],
      publishedAt: new Date().toISOString()
    }, { fetchImpl: fetchMock, cacheTtlMinutes: 0 });

    expect(res.keep).toBe(true);
    expect(res.linkStatus).toBe('ACTIVE');
    expect(res.url).toBe('https://company.example.com/jobs/sap-btp-architect-5555');
  });

});
