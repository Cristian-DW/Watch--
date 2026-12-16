/**
 * Pruebas unitarias y de integración HTTP OData (Iteración 3.4):
 *  1. Evaluación de calidad estructural del CV (secciones, verbos ES/EN, métricas cuantificables, claridad).
 *  2. Detección de advertencias de privacidad (edad, cédula, estado civil, dirección) sin alterar puntaje.
 *  3. Comparación CV vs. vacante: `PROFILE_SYNC` vs. brecha real, `keywordGaps`, sugerencias honestas,
 *     `aiMode` (`HYBRID_EMBEDDINGS` vs. `RULES_LOCAL`) y `CAREER_SUPPORT_DISCLAIMER`.
 *  4. Generación desde perfil (`generateResumeFromProfile`), versionado, `isPrimary`, `expiresAt`.
 *  5. Aislamiento estricto multiusuario (`alice` vs. `bob`) en `Resumes`, `ResumeAnalyses` y `analyzeResumeForJob`.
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
  evaluateResumeQuality,
  buildStructuredResumeText,
  analyzeResumeAgainstJob
} = require('../srv/resume/resume-analyzer');
const { CAREER_SUPPORT_DISCLAIMER } = require('../srv/ai/guardrails');
const providers = require('../srv/monitoring/providers');

const PROJECT_ROOT = path.join(__dirname, '..');
const AS_ALICE = { auth: { username: 'alice', password: 'secret' } };
const AS_BOB = { auth: { username: 'bob', password: 'secret' } };

const jobFeed = { items: [] };
providers.register({
  name: 'resume-test-jobs',
  kind: 'JOB',
  label: 'Resume Test Jobs',
  async search() {
    return jobFeed.items;
  }
});

function deterministicVectorEmbedder(text) {
  const lower = String(text || '').toLowerCase();
  const a = /(sap btp|sap cap|node\.js|typescript|cloud|microservicios)/.test(lower) ? 1 : 0.1;
  const b = /(logistica|inventarios|supply chain)/.test(lower) ? 1 : 0.1;
  const norm = Math.sqrt(a * a + b * b);
  return [a / norm, b / norm];
}
deterministicVectorEmbedder.modelId = 'resume-test-embedder-2d';

describe('Módulo de análisis de hoja de vida (3.4)', () => {

  const { GET, POST, PATCH, DELETE } = cds.test(PROJECT_ROOT);

  afterAll(() => {
    providers.unregister('resume-test-jobs');
  });

  beforeEach(() => {
    jobFeed.items = [];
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

  // ── 1. Calidad estructural y privacidad ─────────────────

  it('evalúa calidad estructural ES/EN y detecta datos sensibles sin contaminar el puntaje', () => {
    const cleanCv = [
      '# Perfil Profesional',
      'Ingeniero de software con enfoque en arquitectura cloud y automatización.',
      '',
      '## Experiencia Laboral',
      '- Lideré el diseño de APIs empresariales en SAP BTP, SAP CAP y Node.js atendiendo 12000 usuarios activos.',
      '- Optimicé consultas SQL y PostgreSQL reduciendo en 38% la latencia de respuesta.',
      '- Implementé pipelines CI/CD y pruebas automatizadas incrementando en 25% la cobertura de calidad.',
      '- Coordiné 4 equipos ágiles bajo Scrum entregando 3 lanzamientos en tiempo récord.',
      '- Desarrollé microservicios con TypeScript y Docker garantizando 99.9% de disponibilidad operativa.',
      '',
      '## Educación',
      '- Ingeniería de Software — Universidad Nacional',
      '',
      '## Habilidades',
      '- SAP BTP, SAP CAP, Node.js, TypeScript, SQL, PostgreSQL, Docker, Scrum'
    ].join('\n');

    const leakyCv = [
      'Edad: 31 años',
      'Cédula: 1020304050',
      'Estado civil: Soltero',
      'Dirección: Calle 45 # 12-34',
      cleanCv
    ].join('\n');

    const cleanRes = evaluateResumeQuality(cleanCv);
    const leakyRes = evaluateResumeQuality(leakyCv);

    expect(cleanRes.qualityScore).toBeGreaterThanOrEqual(80);
    expect(cleanRes.breakdown.sections.score).toBe(35);
    expect(cleanRes.breakdown.actionVerbs.score).toBe(20);
    expect(cleanRes.breakdown.quantifiableMetrics.score).toBe(25);
    expect(cleanRes.privacyWarnings).toHaveLength(0);
    expect(cleanRes.extractedSkills.map((s) => s.name)).toEqual(
      expect.arrayContaining(['SAP BTP', 'SAP CAP', 'Node.js', 'SQL'])
    );

    // El texto sensible dispara advertencias no bloqueantes, pero el puntaje y habilidades quedan intactos
    expect(leakyRes.privacyWarnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(['EDAD', 'DOCUMENTO_IDENTIDAD', 'ESTADO_CIVIL', 'DIRECCION_EXACTA'])
    );
    expect(leakyRes.qualityScore).toBe(cleanRes.qualityScore);
    expect(leakyRes.sanitizedText).not.toMatch(/1020304050|Calle 45|31 años|Soltero/i);

    // CV pobre recibe puntaje bajo y desglose verificable
    const weakRes = evaluateResumeQuality('Desarrollador junior buscando oportunidad laboral.');
    expect(weakRes.qualityScore).toBeLessThan(35);
  });

  // ── 2. Comparación CV vs. Vacante y cruce con ProfileSkills ─

  it('diferencia PROFILE_SYNC de brechas reales, extrae keywordGaps y respeta aiMode y disclaimer', async () => {
    const resume = {
      rawText: [
        '## Resumen Profesional',
        'Consultor backend con experiencia en desarrollo de servicios REST API y SAP CAP.',
        '## Experiencia',
        '- Implementé servicios con Node.js y SQL en proyectos empresariales.',
        '## Educación',
        '- Ingeniería de Sistemas'
      ].join('\n')
    };

    const jobPosting = {
      ID: 'job-demo-1',
      title: 'SAP BTP Cloud Architect Kubernetes',
      company: 'Andina Cloud',
      description: 'Buscamos arquitecto para soluciones en SAP BTP, SAP CAP, Node.js, Kubernetes, observabilidad y gobierno cloud.',
      extractedSkillsJson: JSON.stringify([
        { name: 'SAP BTP', normalizedName: 'sap btp' },
        { name: 'SAP CAP', normalizedName: 'sap cap' },
        { name: 'Node.js', normalizedName: 'node.js' },
        { name: 'Kubernetes', normalizedName: 'kubernetes' }
      ])
    };

    // SAP BTP SÍ está en ProfileSkills del usuario, pero NO lo mencionó en este CV -> debe marcarse como PROFILE_SYNC
    const profileSkills = [
      { name: 'SAP BTP', normalizedName: 'sap btp' },
      { name: 'Node.js', normalizedName: 'node.js' }
    ];

    const hybridRes = await analyzeResumeAgainstJob({
      resume,
      jobPosting,
      profileSkills,
      embeddingOptions: {
        provider: 'auto',
        useDbCache: false,
        customEmbedder: deterministicVectorEmbedder
      }
    });

    expect(hybridRes.overallFitScore).toBeGreaterThan(0);
    expect(hybridRes.overallFitScore).toBeLessThanOrEqual(100);
    expect(hybridRes.aiMode).toBe('HYBRID_EMBEDDINGS');
    expect(hybridRes.matchedSkills).toEqual(expect.arrayContaining(['SAP CAP', 'Node.js']));
    expect(hybridRes.missingInProfile).toContain('SAP BTP');
    expect(hybridRes.realGaps).toContain('Kubernetes');
    expect(hybridRes.keywordGaps).toEqual(expect.arrayContaining(['kubernetes', 'observabilidad']));
    expect(hybridRes.suggestions.map((s) => s.category)).toEqual(
      expect.arrayContaining(['PROFILE_SYNC', 'SKILLS', 'KEYWORDS', 'ACHIEVEMENTS'])
    );
    expect(hybridRes.disclaimer).toBe(CAREER_SUPPORT_DISCLAIMER);

    // Con respaldo TF-IDF registra aiMode = RULES_LOCAL
    const localRes = await analyzeResumeAgainstJob({
      resume,
      jobPosting,
      profileSkills,
      embeddingOptions: { provider: 'tfidf', useDbCache: false }
    });
    expect(localRes.aiMode).toBe('RULES_LOCAL');
  });

  it('construye Markdown limpio al generar texto estructurado desde el perfil', () => {
    const md = buildStructuredResumeText({
      profile: {
        headline: 'Analista Financiera Senior',
        summary: 'Especialista en FP&A y modelación financiera.',
        targetRoles: 'Analista FP&A',
        seniority: 'SENIOR',
        preferredWorkMode: 'HYBRID',
        preferredLocations: 'Bogotá'
      },
      experiences: [{ roleTitle: 'Analista Financiera', organization: 'Andina SA', isCurrent: true, achievements: 'Reduje 15% costos.' }],
      educations: [{ institution: 'Universidad Nacional', degree: 'Finanzas', startYear: 2016, endYear: 2020 }],
      skills: [{ name: 'FP&A', years: 4 }, { name: 'Microsoft Excel', years: 6 }]
    });
    expect(md).toContain('## Resumen Profesional');
    expect(md).toContain('## Experiencia Laboral');
    expect(md).toContain('## Educación');
    expect(md).toContain('## Habilidades y Competencias');
    expect(md).toContain('Reduje 15% costos.');
  });

  // ── 3. Integración OData multiusuario ───────────────────

  it('gestiona versiones de CV, generación desde perfil, análisis frente a vacante y aislamiento alice vs bob', async () => {
    await POST('/api/initMyProfile', {
      headline: 'Especialista SAP BTP & Cloud',
      summary: 'Construcción de aplicaciones cloud empresariales y microservicios escalables.',
      targetRoles: 'SAP BTP Architect',
      targetSector: 'JOB_SAP_ERP',
      seniority: 'SENIOR',
      preferredWorkMode: 'REMOTE',
      preferredLocations: 'Colombia, Remote',
      acceptPrivacyConsent: true,
      retentionDays: 90
    }, AS_ALICE);

    const { data: aliceProfile } = await GET('/api/myProfile()', AS_ALICE);
    const aliceProfileId = aliceProfile.profile.ID;

    await POST('/api/ProfileSkills', {
      profile_ID: aliceProfileId,
      name: 'SAP BTP',
      category: 'TECHNICAL',
      level: 'EXPERT',
      years: 4
    }, AS_ALICE);
    await POST('/api/ProfileSkills', {
      profile_ID: aliceProfileId,
      name: 'Kubernetes',
      category: 'TOOL',
      level: 'INTERMEDIATE',
      years: 2
    }, AS_ALICE);
    await POST('/api/ProfileExperiences', {
      profile_ID: aliceProfileId,
      roleTitle: 'SAP BTP Developer',
      organization: 'Cloud Andes',
      startDate: '2022-01-01',
      isCurrent: true,
      achievements: 'Implementé 4 aplicaciones CAP reduciendo tiempos operativos en 30%.'
    }, AS_ALICE);

    // 1. Generar CV estructurado v1 desde el perfil -> isPrimary = true, expiresAt ~90 días
    const { status: genStatus, data: genRes } = await POST('/api/generateResumeFromProfile', {
      title: 'CV Estructurado SAP BTP'
    }, AS_ALICE);
    expect(genStatus).toBe(200);
    expect(genRes.resume.version).toBe(1);
    expect(genRes.resume.isPrimary).toBe(true);
    expect(genRes.resume.sourceFormat).toBe('STRUCTURED');
    expect(genRes.qualityScore).toBeGreaterThan(40);
    const diffDays = (new Date(genRes.resume.expiresAt).getTime() - Date.now()) / 86400000;
    expect(diffDays).toBeGreaterThan(85);
    expect(diffDays).toBeLessThan(92);

    // 2. Crear manualmente v2 con isPrimary=true -> desmarca v1 y recalcula calidad al editar
    const { status: cv2Status, data: cv2 } = await POST('/api/Resumes', {
      profile_ID: aliceProfileId,
      title: 'CV Markdown Técnico v2',
      sourceFormat: 'MARKDOWN',
      isPrimary: true,
      rawText: '## Resumen\nDesarrollador SAP CAP y Node.js.\n## Experiencia\n- Implementé APIs REST con 20% menos latencia.'
    }, AS_ALICE);
    expect(cv2Status).toBe(201);
    expect(cv2.version).toBe(2);
    expect(cv2.isPrimary).toBe(true);

    const { data: cv1Check } = await GET(`/api/Resumes(${genRes.resume.ID})`, AS_ALICE);
    expect(cv1Check.isPrimary).toBe(false);

    // Marcar v1 nuevamente como principal vía acción setAsPrimary
    const { data: promoted } = await POST(`/api/Resumes(${genRes.resume.ID})/WatchService.setAsPrimary`, {}, AS_ALICE);
    expect(promoted.isPrimary).toBe(true);

    // 3. Alice crea una vacante y analiza automáticamente su CV principal (sin enviar resumeId)
    const { data: aliceWatch } = await POST('/api/Watches', {
      name: 'SAP BTP Watch',
      type: 'JOB',
      query: 'SAP BTP',
      location: 'Colombia'
    }, AS_ALICE);

    jobFeed.items = [{
      id: 'res-job-1',
      source: 'Remotive',
      title: 'Senior SAP BTP Architect',
      company: 'Enterprise Cloud SAS',
      location: 'Remote · Colombia',
      remote: true,
      description: 'Require SAP BTP, SAP CAP, Kubernetes and PostgreSQL experience for global projects.',
      url: 'https://remotive.com/remote-jobs/software-dev/senior-sap-btp-arch-1',
      publishedAt: new Date().toISOString()
    }];
    await POST(`/api/Watches(${aliceWatch.ID})/WatchService.checkNow`, {}, AS_ALICE);

    const { data: aliceWatchDetail } = await GET(`/api/Watches(${aliceWatch.ID})?$expand=jobs`, AS_ALICE);
    const aliceJobId = aliceWatchDetail.jobs[0].ID;

    // PATCH v2 y analizar v2 explícitamente: PostgreSQL falta (brecha real), Kubernetes está en perfil pero no en v2 (PROFILE_SYNC)
    await PATCH(`/api/Resumes(${cv2.ID})`, {
      rawText: '## Resumen\nArquitecto SAP BTP y SAP CAP.\n## Experiencia\n- Optimicé microservicios en 35% para 5000 usuarios.\n## Educación\n- Ingeniería de Sistemas\n## Habilidades\n- SAP BTP, SAP CAP, Node.js'
    }, AS_ALICE);

    const { status: anaStatus, data: analysis } = await POST('/api/analyzeResumeForJob', {
      resumeId: cv2.ID,
      jobPostingId: aliceJobId
    }, AS_ALICE);
    expect(anaStatus).toBe(200);
    expect(analysis.analysisId).toBeTruthy();
    expect(analysis.matchedSkills).toEqual(expect.arrayContaining(['SAP BTP', 'SAP CAP']));
    expect(analysis.missingInProfile).toContain('Kubernetes');
    expect(analysis.realGaps).toContain('PostgreSQL');
    expect(analysis.disclaimer).toBe(CAREER_SUPPORT_DISCLAIMER);

    // Análisis sin enviar resumeId usa automáticamente el CV principal (v1)
    const { data: autoAnalysis } = await POST('/api/analyzeResumeForJob', {
      jobPostingId: aliceJobId
    }, AS_ALICE);
    expect(autoAnalysis.resumeId).toBe(genRes.resume.ID);

    // myResumes() devuelve los CVs y el historial reciente
    const { data: overview } = await GET('/api/myResumes()', AS_ALICE);
    expect(overview.resumes).toHaveLength(2);
    expect(overview.recentAnalyses.length).toBeGreaterThanOrEqual(2);

    // 4. Aislamiento estricto: Bob no puede leer, modificar, borrar ni analizar usando datos de Alice
    await POST('/api/initMyProfile', { headline: 'Perfil Bob' }, AS_BOB);
    const { data: bobProfile } = await GET('/api/myProfile()', AS_BOB);
    const { data: bobCv } = await POST('/api/Resumes', {
      profile_ID: bobProfile.profile.ID,
      title: 'CV Bob',
      rawText: 'Experiencia general en operaciones y logística en proyectos de bodega con métricas del 15%.'
    }, AS_BOB);

    await expectDenied(GET(`/api/Resumes(${cv2.ID})`, AS_BOB));
    await expectDenied(PATCH(`/api/Resumes(${cv2.ID})`, { title: 'Hack' }, AS_BOB));
    await expectDenied(DELETE(`/api/Resumes(${cv2.ID})`, AS_BOB));
    await expectDenied(POST(`/api/Resumes(${cv2.ID})/WatchService.setAsPrimary`, {}, AS_BOB));
    await expectDenied(GET(`/api/ResumeAnalyses(${analysis.analysisId})`, AS_BOB));
    await expectDenied(DELETE(`/api/ResumeAnalyses(${analysis.analysisId})`, AS_BOB));
    await expectDenied(POST('/api/analyzeResumeForJob', { resumeId: cv2.ID, jobPostingId: aliceJobId }, AS_BOB));
    await expectDenied(POST('/api/analyzeResumeForJob', { resumeId: bobCv.ID, jobPostingId: aliceJobId }, AS_BOB));
  });

});
