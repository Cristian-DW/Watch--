/**
 * Pruebas unitarias y de integración (Iteración 3.3):
 *  1. 4 configuraciones del estudio de ablación (BASELINE_B0, PROFILE_B1, HYBRID_TFIDF, HYBRID).
 *  2. Redistribución de pesos ante arranque en frío (QUERY_ONLY, PARTIAL_PROFILE, FULL_PROFILE).
 *  3. Política de desempate determinista (ADR-004 §3.2).
 *  4. Caché de 2 niveles en `EmbeddingCache` sobre SQLite + fallback automático a `TFIDF_FALLBACK`.
 *  5. Persistencia de puntajes en ingestión (`engine.js`), acción OData `Watches.rerank`,
 *     exclusión de atributos sensibles (`ADR-005`) y aislamiento estricto multiusuario (`alice` vs. `bob`).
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
  embedText,
  clearMemoryCache
} = require('../srv/ai/embeddings');
const {
  rankJobs,
  resolveEffectiveWeights,
  buildCandidateSemanticText
} = require('../srv/ai/hybrid-ranker');
const { CAREER_SUPPORT_DISCLAIMER } = require('../srv/ai/guardrails');
const providers = require('../srv/monitoring/providers');

const PROJECT_ROOT = path.join(__dirname, '..');
const AS_ALICE = { auth: { username: 'alice', password: 'secret' } };
const AS_BOB = { auth: { username: 'bob', password: 'secret' } };

const rankFeed = { items: [] };
providers.register({
  name: 'hybrid-rank-jobs',
  kind: 'JOB',
  label: 'Hybrid Rank Test Jobs',
  async search() {
    return rankFeed.items;
  }
});

// Embedder vectorial determinista en 3D para pruebas rápidas sin descargar pesos ONNX en Jest
function deterministicVectorEmbedder(text) {
  const lower = String(text || '').toLowerCase();
  const isSapCloud = /(sap btp|node\.js|cap|microservicios|microservices|cloud|typescript)/.test(lower) ? 1 : 0.05;
  const isFinance = /(financ|fpa|fp&a|niif|excel|tesoreria)/.test(lower) ? 1 : 0.05;
  const isOther = /(pasteleria|chef|cocina|enfermeria)/.test(lower) ? 1 : 0.05;
  const norm = Math.sqrt(isSapCloud ** 2 + isFinance ** 2 + isOther ** 2);
  return [isSapCloud / norm, isFinance / norm, isOther / norm];
}
deterministicVectorEmbedder.modelId = 'test-deterministic-minilm-3d';

describe('Motor híbrido de ranking explicable y caché de embeddings (3.3)', () => {

  const { GET, POST } = cds.test(PROJECT_ROOT);

  afterAll(() => {
    providers.unregister('hybrid-rank-jobs');
  });

  beforeEach(() => {
    clearMemoryCache();
    rankFeed.items = [];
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

  // ── 1. Arranque en frío y pesos efectivos ──────────────

  it('redistribuye pesos dinámicamente en QUERY_ONLY, PARTIAL_PROFILE y FULL_PROFILE', () => {
    const qOnly = resolveEffectiveWeights('HYBRID', 'QUERY_ONLY');
    expect(qOnly.w3).toBe(0);
    expect(qOnly.w4).toBe(0);
    expect(qOnly.w1 + qOnly.w2).toBeCloseTo(1, 3);

    const partial = resolveEffectiveWeights('HYBRID', 'PARTIAL_PROFILE');
    expect(partial.w3).toBe(0);
    expect(partial.w4).toBeGreaterThan(0);
    expect(partial.w1 + partial.w2 + partial.w4).toBeCloseTo(1, 3);

    const b1Full = resolveEffectiveWeights('PROFILE_B1', 'FULL_PROFILE');
    expect(b1Full.w2).toBe(0);
    expect(b1Full.w1 + b1Full.w3 + b1Full.w4).toBeCloseTo(1, 3);

    const b0 = resolveEffectiveWeights('BASELINE_B0', 'FULL_PROFILE');
    expect(b0).toEqual({ w1: 1, w2: 0, w3: 0, w4: 0 });
  });

  // ── 2. Estudio de ablación (B0 / B1 / H1-tfidf / H1-embeddings) ─

  it('evalúa y compara las 4 configuraciones de ablación con explicabilidad completa y sanea atributos sensibles', async () => {
    const context = {
      watch: {
        name: 'SAP BTP Developer',
        query: 'SAP BTP Developer',
        location: 'Colombia',
        workMode: 'REMOTE',
        seniority: 'SENIOR'
      },
      profile: {
        headline: 'Senior Cloud Engineer · edad 29 años · género masculino',
        summary: 'Experiencia desarrollando soluciones cloud y microservicios en plataforma SAP.',
        targetRoles: 'SAP BTP Architect, Backend Node.js Lead',
        targetSector: 'JOB_SAP_ERP',
        seniority: 'SENIOR',
        preferredWorkMode: 'REMOTE',
        preferredLocations: 'Bogotá, Colombia, Remote',
        privacyConsentAt: new Date().toISOString()
      },
      skills: [
        { name: 'SAP BTP', normalizedName: 'sap btp' },
        { name: 'SAP CAP', normalizedName: 'sap cap' },
        { name: 'Node.js', normalizedName: 'node.js' },
        { name: 'TypeScript', normalizedName: 'typescript' }
      ],
      experiences: [{ roleTitle: 'Cloud Developer' }],
      educations: [{ institution: 'Universidad Nacional' }]
    };

    // Asegurar que guardrail limpia edad/género del texto semántico del candidato
    const semText = buildCandidateSemanticText(context, 'FULL_PROFILE');
    expect(semText).not.toMatch(/29 años|masculino/i);

    const jobs = [
      {
        ID: 'job-weak-title',
        externalId: 'src:100',
        title: 'SAP BTP Developer Junior',
        company: 'Empresa Genérica',
        location: 'Madrid, España',
        remote: false,
        workMode: 'ONSITE',
        seniority: 'JUNIOR',
        linkStatus: 'UNVERIFIED',
        publishedAt: '2026-12-10T10:00:00.000Z',
        description: 'Soporte técnico básico onsite en Madrid.',
        extractedSkillsJson: JSON.stringify([{ name: 'SAP BTP', normalizedName: 'sap btp' }, { name: 'Java', normalizedName: 'java' }])
      },
      {
        ID: 'job-strong-semantic',
        externalId: 'src:200',
        title: 'Cloud Architect Enterprise Platform',
        company: 'Andina Tech',
        location: 'Remote · Colombia',
        remote: true,
        workMode: 'REMOTE',
        seniority: 'SENIOR',
        linkStatus: 'ACTIVE',
        publishedAt: '2026-12-12T10:00:00.000Z',
        description: 'Diseño de aplicaciones cloud empresariales con SAP BTP, SAP CAP, Node.js, TypeScript y microservicios.',
        extractedSkillsJson: JSON.stringify([
          { name: 'SAP BTP', normalizedName: 'sap btp' },
          { name: 'SAP CAP', normalizedName: 'sap cap' },
          { name: 'Node.js', normalizedName: 'node.js' },
          { name: 'TypeScript', normalizedName: 'typescript' }
        ])
      }
    ];

    // B0: solo consulta léxica -> gana 'SAP BTP Developer Junior' por coincidencia exacta de palabras en título
    const resB0 = await rankJobs(jobs, context, { mode: 'BASELINE_B0' });
    expect(resB0.ablationVariant).toBe('B0');
    expect(resB0.rankingBackend).toBe('LEXICAL');
    expect(resB0.ranked[0].job.ID).toBe('job-weak-title');

    // B1: perfil + preferencias + skills (sin semántica) -> la cobertura total de skills y modalidad REMOTE Senior invierte el orden
    const resB1 = await rankJobs(jobs, context, { mode: 'PROFILE_B1' });
    expect(resB1.ablationVariant).toBe('B1');
    expect(resB1.ranked[0].signals.semantic).toBe(0);
    expect(resB1.ranked[0].job.ID).toBe('job-strong-semantic');

    // H1-tfidf: activa similitud coseno TF-IDF ES/EN
    const resTfIdf = await rankJobs(jobs, context, { mode: 'HYBRID_TFIDF' });
    expect(resTfIdf.ablationVariant).toBe('H1_TFIDF');
    expect(resTfIdf.rankingBackend).toBe('TFIDF');
    expect(resTfIdf.ranked[0].signals.semantic).toBeGreaterThan(0);

    // H1-embeddings: activa embedder vectorial + genera explicación completa conforme a ADR-004
    const resHybrid = await rankJobs(jobs, context, {
      mode: 'HYBRID',
      embeddingProvider: 'auto',
      customEmbedder: deterministicVectorEmbedder,
      useDbCache: false
    });
    expect(resHybrid.ablationVariant).toBe('H1_EMBEDDINGS');
    expect(resHybrid.rankingBackend).toBe('ONNX_MINILM');
    expect(resHybrid.coldStartMode).toBe('FULL_PROFILE');
    expect(resHybrid.ranked[0].job.ID).toBe('job-strong-semantic');

    const topExp = JSON.parse(resHybrid.ranked[0].scoreExplanationJson);
    expect(topExp.matchedSkills).toEqual(expect.arrayContaining(['SAP BTP', 'SAP CAP', 'Node.js', 'TypeScript']));
    expect(topExp.missingSkills).toEqual([]);
    expect(topExp.disclaimer).toBe(CAREER_SUPPORT_DISCLAIMER);
  });

  // ── 3. Desempate determinista ──────────────────────────

  it('aplica política de desempate determinista: S_skills > linkStatus > publishedAt > externalId', async () => {
    const context = {
      watch: { name: 'Data Analyst', query: 'Data Analyst', workMode: 'REMOTE' },
      profile: { headline: 'Data Analyst', preferredWorkMode: 'REMOTE' },
      skills: [{ name: 'SQL', normalizedName: 'sql' }]
    };

    const tiedJobs = [
      {
        ID: 'b',
        externalId: 'src:b',
        title: 'Data Analyst',
        location: 'Remote',
        remote: true,
        workMode: 'REMOTE',
        linkStatus: 'UNVERIFIED',
        publishedAt: '2026-12-10T00:00:00.000Z',
        extractedSkillsJson: JSON.stringify([{ name: 'SQL', normalizedName: 'sql' }])
      },
      {
        ID: 'a',
        externalId: 'src:a',
        title: 'Data Analyst',
        location: 'Remote',
        remote: true,
        workMode: 'REMOTE',
        linkStatus: 'ACTIVE',
        publishedAt: '2026-12-10T00:00:00.000Z',
        extractedSkillsJson: JSON.stringify([{ name: 'SQL', normalizedName: 'sql' }])
      }
    ];

    const res = await rankJobs(tiedJobs, context, { mode: 'PROFILE_B1' });
    expect(res.ranked[0].job.ID).toBe('a');
    expect(res.ranked[1].job.ID).toBe('b');
  });

  // ── 4. Caché persistente en EmbeddingCache + Fallback TF-IDF ─

  it('persiste y reutiliza vectores en EmbeddingCache tras limpiar memoria y activa fallback ante fallo ONNX', async () => {
    let calls = 0;
    const countedEmbedder = (text) => {
      calls++;
      return deterministicVectorEmbedder(text);
    };
    countedEmbedder.modelId = 'counted-cache-test-v1';

    const sample = 'Arquitecto SAP BTP con experiencia en SAP CAP, Node.js y SQL';

    // 1.ª llamada: cache MISS -> calcula y guarda en memoria + EmbeddingCache SQLite
    const first = await embedText(sample, {
      provider: 'auto',
      useDbCache: true,
      customEmbedder: countedEmbedder
    });
    expect(first.cacheHit).toBe('MISS');
    expect(first.dimensions).toBe(3);
    expect(calls).toBe(1);

    // 2.ª llamada inmediata: hit en LRU memoria (0 cómputos nuevos)
    const second = await embedText(sample, {
      provider: 'auto',
      useDbCache: true,
      customEmbedder: countedEmbedder
    });
    expect(second.cacheHit).toBe('MEMORY');
    expect(calls).toBe(1);

    // Limpiar LRU en memoria: debe recuperar desde SQLite (`EmbeddingCache`) sin recomputar
    clearMemoryCache();
    const third = await embedText(sample, {
      provider: 'auto',
      useDbCache: true,
      customEmbedder: countedEmbedder
    });
    expect(third.cacheHit).toBe('DB');
    expect(third.vector).toEqual(first.vector);
    expect(calls).toBe(1);

    // Simular fallo de ONNX -> fallback automático documentado a TFIDF_FALLBACK
    const failingEmbedder = () => {
      throw new Error('ONNX runtime memory limit simulated');
    };
    failingEmbedder.modelId = 'failing-onnx-v1';

    const fallbackRank = await rankJobs(
      [{ ID: 'j1', title: 'SAP BTP Engineer', description: 'SAP BTP y Node.js', remote: true }],
      { watch: { query: 'SAP BTP Engineer' } },
      { mode: 'HYBRID', embeddingProvider: 'auto', customEmbedder: failingEmbedder, useDbCache: false }
    );
    expect(fallbackRank.rankingBackend).toBe('TFIDF_FALLBACK');
    expect(fallbackRank.fallbackReason).toContain('ONNX runtime memory limit');
  });

  // ── 5. Integración OData: engine, rerank y aislamiento ─

  it('persiste puntajes al monitorear, recalcula vía Watches.rerank y mantiene aislamiento entre alice y bob', async () => {
    await POST('/api/initMyProfile', {
      headline: 'Especialista SAP BTP & Node.js',
      summary: 'Construcción de APIs CAP, integraciones en nube y microservicios empresariales.',
      targetRoles: 'SAP BTP Architect',
      targetSector: 'JOB_SAP_ERP',
      seniority: 'SENIOR',
      preferredWorkMode: 'REMOTE',
      preferredLocations: 'Colombia, Remote',
      acceptPrivacyConsent: true,
      retentionDays: 180
    }, AS_ALICE);

    const { data: aliceProfile } = await GET('/api/myProfile()', AS_ALICE);
    await POST('/api/ProfileSkills', {
      profile_ID: aliceProfile.profile.ID,
      name: 'SAP BTP',
      category: 'TECHNICAL',
      level: 'EXPERT',
      years: 4
    }, AS_ALICE);
    await POST('/api/ProfileSkills', {
      profile_ID: aliceProfile.profile.ID,
      name: 'Node.js',
      category: 'TECHNICAL',
      level: 'ADVANCED',
      years: 5
    }, AS_ALICE);

    const { data: aliceWatch } = await POST('/api/Watches', {
      name: 'SAP BTP Colombia',
      type: 'JOB',
      query: 'SAP BTP',
      location: 'Colombia',
      rankingMode: 'HYBRID_TFIDF'
    }, AS_ALICE);

    rankFeed.items = [
      {
        id: 'rk-1',
        source: 'Remotive',
        title: 'SAP BTP Lead Architect',
        company: 'Global Cloud SAS',
        location: 'Remote · Colombia',
        remote: true,
        description: 'Architect solutions using SAP BTP, Node.js and PostgreSQL.',
        url: 'https://remotive.com/remote-jobs/software-dev/sap-btp-lead-1',
        publishedAt: '2026-12-13T10:00:00.000Z'
      },
      {
        id: 'rk-2',
        source: 'Arbeitnow',
        title: 'SAP BTP Junior',
        company: 'Local Onsite Ltda',
        location: 'Bogotá, Colombia',
        remote: false,
        description: 'Rol junior presencial SAP BTP.',
        url: 'https://www.arbeitnow.com/jobs/companies/local/sap-btp-jr-2',
        publishedAt: '2026-12-12T10:00:00.000Z'
      }
    ];

    await POST(`/api/Watches(${aliceWatch.ID})/WatchService.checkNow`, {}, AS_ALICE);

    const { data: afterIngest } = await GET(
      `/api/Watches(${aliceWatch.ID})?$expand=jobs($orderby=hybridScore desc)`,
      AS_ALICE
    );
    expect(afterIngest.jobs).toHaveLength(2);
    expect(Number(afterIngest.jobs[0].hybridScore)).toBeGreaterThan(Number(afterIngest.jobs[1].hybridScore));
    expect(afterIngest.jobs[0].title).toBe('SAP BTP Lead Architect');
    const exp0 = JSON.parse(afterIngest.jobs[0].scoreExplanationJson);
    expect(exp0.rankingBackend).toBe('TFIDF');
    expect(exp0.coldStartMode).toBe('FULL_PROFILE');
    expect(exp0.disclaimer).toBe(CAREER_SUPPORT_DISCLAIMER);

    // Recalcular en modo PROFILE_B1 mediante acción OData Watches.rerank
    const { status: rerankStatus, data: rerankRes } = await POST(
      `/api/Watches(${aliceWatch.ID})/WatchService.rerank`,
      { rankingMode: 'PROFILE_B1' },
      AS_ALICE
    );
    expect(rerankStatus).toBe(200);
    expect(rerankRes.rankingMode).toBe('PROFILE_B1');
    expect(rerankRes.rankingBackend).toBe('LEXICAL');
    expect(rerankRes.rerankedCount).toBe(2);
    expect(Number(rerankRes.avgScore)).toBeGreaterThan(0);

    const { data: updatedWatch } = await GET(`/api/Watches(${aliceWatch.ID})?$expand=jobs`, AS_ALICE);
    expect(updatedWatch.rankingMode).toBe('PROFILE_B1');
    expect(Number(updatedWatch.jobs[0].semanticScore)).toBe(0);

    // Bob no puede invocar rerank sobre la alerta de Alice
    await expectDenied(
      POST(`/api/Watches(${aliceWatch.ID})/WatchService.rerank`, { rankingMode: 'BASELINE_B0' }, AS_BOB)
    );
  });

});
