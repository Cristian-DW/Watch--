/**
 * Pruebas unitarias para validación estricta de URLs directas de vacantes
 * y desactivación estricta de mock-jobs en la aplicación.
 */
const { validateJobUrl, hasMinimumJobInfo } = require('../srv/monitoring/url-validator');
const providers = require('../srv/monitoring/providers');

describe('URL Validator y bloqueo estricto de mock-jobs en la aplicación', () => {

  it('rechaza URLs vacías, malformadas o de búsqueda genérica (elempleo, Computrabajo, LinkedIn search, Indeed, Google)', () => {
    const invalidUrls = [
      null,
      '',
      'not-a-url',
      'https://www.elempleo.com/co/ofertas-empleo/?trabajo=Analista+Financiero',
      'https://co.computrabajo.com/trabajo-de-sap-architect-btp',
      'https://www.linkedin.com/jobs/search/?keywords=SAP+BTP&location=Colombia',
      'https://co.indeed.com/jobs?q=Marketing+Digital&l=Bogota',
      'https://www.google.com/search?q=vacantes+logistica',
      'https://www.elempleo.com/'
    ];

    for (const url of invalidUrls) {
      const res = validateJobUrl(url);
      expect(res.valid).toBe(false);
      expect(res.linkStatus).toBe('INVALID_LINK');
      expect(res.url).toBeNull();
    }
  });

  it('acepta permalinks directos a vacantes específicas y los marca como UNVERIFIED antes de la verificación HTTP', () => {
    const directUrls = [
      'https://remotive.com/remote-jobs/software-dev/senior-node-developer-123456',
      'https://www.arbeitnow.com/jobs/companies/acme/senior-backend-engineer-12345',
      'https://jobicy.com/jobs/168126-azure-data-engineer-with-databricks',
      'https://www.linkedin.com/jobs/view/4012345678/',
      'https://co.indeed.com/viewjob?jk=abc123def456',
      'https://www.elempleo.com/co/ofertas-trabajo/analista-financiero-1889923456'
    ];

    for (const url of directUrls) {
      const res = validateJobUrl(url);
      expect(res.valid).toBe(true);
      expect(res.linkStatus).toBe('UNVERIFIED');
      expect(res.url).toBe(url);
    }
  });

  it('verifica información mínima utilizable (título y empresa)', () => {
    expect(hasMinimumJobInfo({ title: 'Analista Financiero', company: 'ACME' })).toBe(true);
    expect(hasMinimumJobInfo({ title: 'Analista Financiero', company: '' })).toBe(false);
    expect(hasMinimumJobInfo({ title: 'AB', company: 'ACME' })).toBe(false);
    expect(hasMinimumJobInfo(null)).toBe(false);
  });

  it('mantiene mock-jobs deshabilitado permanentemente incluso si ENABLE_DEMO_PROVIDERS=true y registra jobicy y themuse', () => {
    const prev = process.env.ENABLE_DEMO_PROVIDERS;
    process.env.ENABLE_DEMO_PROVIDERS = 'true';
    try {
      const byName = Object.fromEntries(providers.listProviders().map((p) => [p.name, p]));
      expect(byName['mock-jobs']).toBeDefined();
      expect(byName['mock-jobs'].enabled).toBe(false);
      expect(byName.jobicy).toBeDefined();
      expect(byName.themuse).toBeDefined();
    } finally {
      if (prev === undefined) delete process.env.ENABLE_DEMO_PROVIDERS;
      else process.env.ENABLE_DEMO_PROVIDERS = prev;
    }
  });

});
