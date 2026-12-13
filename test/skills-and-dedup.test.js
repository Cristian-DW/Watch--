/**
 * Pruebas unitarias y de integración (Iteración 3.2):
 *  1. Taxonomía multisectorial ES/EN en los 5 sectores piloto sin colisiones por subcadena.
 *  2. Normalización compartida con `ProfileSkills.normalizedName`.
 *  3. Deduplicación cross-fuente (`remotive` vs. `jobicy`) aislada estrictamente por usuario.
 *  4. Estado deshabilitado por defecto de `themuse` con diagnóstico explícito Cloudflare.
 *  5. Acción acotada al propietario `reportClosed` y filtros OData v4 de vacantes activas/duplicadas.
 */
const cds = require('@sap/cds');
const path = require('path');

cds.env.requires.auth = {
  kind: 'mocked',
  users: {
    alice: { password: 'secret', roles: ['WatchUser'] },
    bob: { password: 'secret', roles: ['WatchUser'] }
  }
};

const {
  normalizeSkill,
  extractSkillsFromText,
  extractSkillNames
} = require('../srv/ai/skills-taxonomy');
const { normalizeSkillName } = require('../srv/profile/profile-service');
const {
  normalizeTitleForDedup,
  normalizeCompanyForDedup,
  computeCanonicalHash
} = require('../srv/monitoring/deduplicator');
const { enrichJobPosting } = require('../srv/monitoring/job-enricher');
const providers = require('../srv/monitoring/providers');
const themuse = require('../srv/monitoring/providers/themuse');

const PROJECT_ROOT = path.join(__dirname, '..');
const AS_ALICE = { auth: { username: 'alice', password: 'secret' } };
const AS_BOB = { auth: { username: 'bob', password: 'secret' } };

const feedRemotive = { items: [] };
const feedJobicy = { items: [] };

providers.register({
  name: 'dedup-remotive',
  kind: 'JOB',
  label: 'Dedup Remotive',
  async search() {
    return feedRemotive.items;
  }
});

providers.register({
  name: 'dedup-jobicy',
  kind: 'JOB',
  label: 'Dedup Jobicy',
  async search() {
    return feedJobicy.items;
  }
});

describe('Taxonomía multisectorial, deduplicación cross-fuente y reporte de cierre (3.2)', () => {

  const { GET, POST, PATCH } = cds.test(PROJECT_ROOT);

  afterAll(() => {
    providers.unregister('dedup-remotive');
    providers.unregister('dedup-jobicy');
  });

  beforeEach(() => {
    feedRemotive.items = [];
    feedJobicy.items = [];
  });

  async function expectDenied(promise) {
    try {
      await promise;
      throw new Error('Se esperaba rechazo de acceso (403 o 404)');
    } catch (e) {
      expect(e.response).toBeDefined();
      expect([403, 404]).toContain(e.response.status);
    }
  }

  // ── 1. Taxonomía de habilidades ─────────────────────────

  it('comparte exactamente la misma normalización con ProfileSkills.normalizedName', () => {
    expect(normalizeSkill('  Planeación   Financiera  ')).toBe(normalizeSkillName('Planeación Financiera'));
    expect(normalizeSkill('Gestión de Inventarios')).toBe('gestion de inventarios');
    expect(normalizeSkill('SAP BTP')).toBe('sap btp');
  });

  it('extrae competencias ES/EN en los 5 sectores piloto sin colisiones de subcadena', () => {
    // Software/TI: JavaScript NO debe activar Java; NoSQL NO debe activar SQL; CSS/C++ NO deben activar C; palabras comunes con R o Go no falsos positivos
    const swNames = extractSkillNames(
      'Senior Full Stack Engineer using JavaScript, TypeScript, CSS, C++, NoSQL databases and SAP BTP. Ready to go and report results for global teams.',
      { tags: ['Node.js', 'SAP CAP'] }
    );
    expect(swNames).toContain('JavaScript');
    expect(swNames).toContain('TypeScript');
    expect(swNames).toContain('CSS');
    expect(swNames).toContain('C++');
    expect(swNames).toContain('NoSQL');
    expect(swNames).toContain('SAP BTP');
    expect(swNames).toContain('Node.js');
    expect(swNames).toContain('SAP CAP');
    expect(swNames).not.toContain('Java');
    expect(swNames).not.toContain('SQL');
    expect(swNames).not.toContain('C');
    expect(swNames).not.toContain('R');
    expect(swNames).not.toContain('Go');

    // Java explícito + SQL explícito sí se extraen juntos cuando están presentes de verdad
    const explicitNames = extractSkillNames('Backend developer with Java, Spring Boot and SQL optimization plus RStudio.');
    expect(explicitNames).toContain('Java');
    expect(explicitNames).toContain('SQL');
    expect(explicitNames).toContain('R');

    // Administración / Finanzas
    const finSkills = extractSkillsFromText('Analista FP&A con dominio de NIIF, Excel avanzado, tesorería y auditoría financiera.');
    expect(finSkills.map((s) => s.name)).toEqual(
      expect.arrayContaining(['FP&A', 'NIIF / IFRS', 'Microsoft Excel', 'Treasury', 'Financial Audit'])
    );

    // Marketing / Ventas
    const mktSkills = extractSkillNames('Especialista en Marketing Digital, SEO, pauta digital en Google Ads, GA4 y HubSpot para ventas B2B.');
    expect(mktSkills).toEqual(
      expect.arrayContaining(['Digital Marketing', 'SEO', 'SEM', 'Google Analytics', 'CRM', 'B2B Sales'])
    );

    // Operaciones / Logística
    const opsSkills = extractSkillNames('Coordinador de cadena de suministro con experiencia en gestión de inventarios, SAP MM/SD, Lean Six Sigma e ISO 9001.');
    expect(opsSkills).toEqual(
      expect.arrayContaining(['Supply Chain', 'Inventory Management', 'SAP MM/SD', 'Lean Manufacturing', 'Quality Management'])
    );

    // Educación / Salud
    const eduHealthSkills = extractSkillNames('Coordinador académico y HSEQ con experiencia en diseño instruccional, Moodle, SG-SST e historia clínica electrónica FHIR.');
    expect(eduHealthSkills).toEqual(
      expect.arrayContaining(['Instructional Design', 'E-Learning', 'Occupational Health & Safety', 'Electronic Health Records'])
    );
  });

  // ── 2. Deduplicador y enriquecedor ──────────────────────

  it('normaliza ruido de título, razón social y modalidad generando hash idéntico cross-fuente', () => {
    const fromRemotive = {
      title: 'Senior Backend Node.js Engineer (All genders) - Remoto',
      company: 'Andina Tech S.A.S.',
      location: 'Remote - Colombia',
      remote: true,
      tags: ['Node.js', 'TypeScript']
    };
    const fromJobicy = {
      title: 'Senior Backend Node.js Engineer (m/f/d) URGENTE',
      company: 'Andina Tech Inc.',
      location: 'Colombia (Teletrabajo)',
      remote: true,
      tags: ['Node.js']
    };

    expect(normalizeTitleForDedup(fromRemotive.title)).toBe('senior backend node js engineer');
    expect(normalizeTitleForDedup(fromJobicy.title)).toBe('senior backend node js engineer');
    expect(normalizeCompanyForDedup(fromRemotive.company)).toBe('andina tech');
    expect(normalizeCompanyForDedup(fromJobicy.company)).toBe('andina tech');
    expect(computeCanonicalHash(fromRemotive)).toBe(computeCanonicalHash(fromJobicy));

    const enriched = enrichJobPosting({
      title: 'Híbrido · Analista Financiero Senior',
      company: 'Banco Demo',
      location: 'Bogotá · Híbrido',
      remote: false,
      description: 'Modelación financiera y NIIF',
      publishedAt: '2026-12-12T10:00:00.000Z'
    });
    expect(enriched.workMode).toBe('HYBRID');
    expect(enriched.seniority).toBe('SENIOR');
    expect(enriched.postedAt).toBe('2026-12-12T10:00:00.000Z');
    expect(JSON.parse(enriched.extractedSkillsJson).map((s) => s.name)).toEqual(
      expect.arrayContaining(['Financial Modeling', 'NIIF / IFRS'])
    );
  });

  it('mantiene deshabilitado themuse por defecto con diagnóstico explícito de Cloudflare', () => {
    const info = providers.availability(themuse);
    expect(info.enabled).toBe(false);
    expect(info.reason).toMatch(/Cloudflare|Deshabilitado/i);

    const pkg = require('../package.json');
    expect(pkg.cds.watch.providers.themuse.enabled).toBe(false);
  });

  // ── 3. Deduplicación aislada por usuario y reportClosed ─

  it('deduplica vacantes cross-fuente por usuario sin fugas entre cuentas y permite reportClosed acotado al propietario', async () => {
    const { data: aliceWatch } = await POST('/api/Watches', {
      name: 'Node.js Backend',
      type: 'JOB',
      query: 'Backend Node.js Engineer',
      location: 'Colombia'
    }, AS_ALICE);

    const { data: bobWatch } = await POST('/api/Watches', {
      name: 'Bob Node.js Backend',
      type: 'JOB',
      query: 'Backend Node.js Engineer',
      location: 'Colombia'
    }, AS_BOB);

    feedRemotive.items = [{
      id: 'rem-9001',
      source: 'Remotive',
      title: 'Senior Backend Node.js Engineer (All genders)',
      company: 'Andina Tech S.A.S.',
      location: 'Remote · Colombia',
      remote: true,
      description: 'Build scalable microservices in Node.js, TypeScript and PostgreSQL.',
      url: 'https://remotive.com/remote-jobs/software-dev/senior-backend-nodejs-9001',
      publishedAt: '2026-12-12T08:00:00.000Z'
    }];

    feedJobicy.items = [{
      id: 'job-4402',
      source: 'Jobicy',
      title: 'Senior Backend Node.js Engineer (m/f/d) Urgente',
      company: 'Andina Tech Inc.',
      location: 'Remote',
      remote: true,
      description: 'Remote role building Node.js and TypeScript APIs.',
      url: 'https://jobicy.com/jobs/4402-senior-backend-nodejs-engineer',
      publishedAt: '2026-12-12T09:00:00.000Z'
    }];

    // Ejecución para Alice: ingesta ambas vacantes para trazabilidad, enlaza duplicado, notifica solo 1 y resultCount = 1
    const { data: runAlice } = await POST(`/api/Watches(${aliceWatch.ID})/WatchService.checkNow`, {}, AS_ALICE);
    expect(runAlice.status).toBe('SUCCESS');
    expect(runAlice.found).toBe(2);
    expect(runAlice.newItems).toBe(1);
    expect(runAlice.notified).toBe(1);

    const { data: aliceDetail } = await GET(`/api/Watches(${aliceWatch.ID})?$expand=jobs`, AS_ALICE);
    expect(aliceDetail.resultCount).toBe(1);
    expect(aliceDetail.jobs).toHaveLength(2);

    const canonicalJob = aliceDetail.jobs.find((j) => !j.isDuplicateOf_ID);
    const duplicateJob = aliceDetail.jobs.find((j) => Boolean(j.isDuplicateOf_ID));
    expect(canonicalJob).toBeDefined();
    expect(duplicateJob).toBeDefined();
    expect(duplicateJob.isDuplicateOf_ID).toBe(canonicalJob.ID);
    expect(duplicateJob.canonicalHash).toBe(canonicalJob.canonicalHash);
    expect(canonicalJob.workMode).toBe('REMOTE');
    expect(canonicalJob.seniority).toBe('SENIOR');
    expect(JSON.parse(canonicalJob.extractedSkillsJson).map((s) => s.name)).toEqual(
      expect.arrayContaining(['Node.js', 'TypeScript', 'PostgreSQL', 'Microservices'])
    );

    // Filtro OData por defecto en WatchDetail oculta duplicados agrupados
    const { data: aliceVisibleOnly } = await GET(
      `/api/Watches(${aliceWatch.ID})?$expand=jobs($filter=isDuplicateOf_ID eq null and linkStatus ne 'EXPIRED')`,
      AS_ALICE
    );
    expect(aliceVisibleOnly.jobs).toHaveLength(1);
    expect(aliceVisibleOnly.jobs[0].ID).toBe(canonicalJob.ID);

    // Ejecución para Bob con exactamente los mismos ítems: Bob DEBE recibir su propio registro canónico (cero cruce con Alice)
    const { data: runBob } = await POST(`/api/Watches(${bobWatch.ID})/WatchService.checkNow`, {}, AS_BOB);
    expect(runBob.newItems).toBe(1);
    expect(runBob.notified).toBe(1);
    const { data: bobDetail } = await GET(`/api/Watches(${bobWatch.ID})?$expand=jobs`, AS_BOB);
    const bobCanonical = bobDetail.jobs.find((j) => !j.isDuplicateOf_ID);
    expect(bobCanonical).toBeDefined();
    expect(bobCanonical.ID).not.toBe(canonicalJob.ID);

    // Aislamiento de reportClosed y PATCH userNotes: Bob no puede reportar la vacante de Alice
    await expectDenied(
      POST(`/api/JobPostings(${canonicalJob.ID})/WatchService.reportClosed`, { reason: 'Intento externo' }, AS_BOB)
    );

    // Alice actualiza notas con texto sensible saneado y luego reporta su propia vacante como cerrada
    const { status: patchStatus, data: noted } = await PATCH(`/api/JobPostings(${canonicalJob.ID})`, {
      applicationStatus: 'APPLIED',
      userNotes: 'Postulada hoy, contacto cédula 123456789'
    }, AS_ALICE);
    expect(patchStatus).toBe(200);
    expect(noted.appliedAt).toBeTruthy();
    expect(noted.userNotes).not.toContain('123456789');

    const { status: repStatus, data: closedJob } = await POST(
      `/api/JobPostings(${canonicalJob.ID})/WatchService.reportClosed`,
      { reason: 'Portal devuelve 404 y vacante cerrada' },
      AS_ALICE
    );
    expect(repStatus).toBe(200);
    expect(closedJob.linkStatus).toBe('EXPIRED');
    expect(closedJob.verifiedAt).toBeTruthy();
    expect(closedJob.userNotes).toBe('Portal devuelve 404 y vacante cerrada');

    const { data: afterCloseWatch } = await GET(
      `/api/Watches(${aliceWatch.ID})?$expand=jobs($filter=isDuplicateOf_ID eq null and linkStatus ne 'EXPIRED')`,
      AS_ALICE
    );
    expect(afterCloseWatch.resultCount).toBe(0);
    expect(afterCloseWatch.jobs).toHaveLength(0);
  });

});
