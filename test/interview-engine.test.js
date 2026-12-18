/**
 * Pruebas unitarias y de integración HTTP OData (Iteración 3.5):
 *  1. Banco curado multisectorial de preguntas en los 5 sectores piloto (`question-bank.js`).
 *  2. Generación contextual desde `JobPosting` + `ResumeAnalysis` (`JOB_GAP` y `JOB_SKILL`).
 *  3. Evaluador STAR de respuestas escritas: contraste entre respuesta sólida con métricas
 *     vs. respuesta vaga/corta + advertencias de privacidad no bloqueantes sin alterar puntaje.
 *  4. Gobernanza de `llm-adapter.js`: `none` por defecto, bloqueo externo sin consentimiento,
 *     anonimización de PII/sensibles y degradación limpia ante timeout/fallo/JSON inválido.
 *  5. Integración HTTP OData multiusuario (`alice` vs. `bob`): flujo completo + aislamiento estricto.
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
  PILOT_SECTORS,
  selectQuestionsForSession
} = require('../srv/interviews/question-bank');
const {
  generateSessionQuestions,
  evaluateAnswer,
  buildSessionSummary
} = require('../srv/interviews/interview-engine');
const {
  getLlmConfig,
  anonymizeForLlm,
  checkLlmGovernance,
  generateStructuredJson
} = require('../srv/ai/llm-adapter');
const { CAREER_SUPPORT_DISCLAIMER } = require('../srv/ai/guardrails');
const providers = require('../srv/monitoring/providers');

const PROJECT_ROOT = path.join(__dirname, '..');
const AS_ALICE = { auth: { username: 'alice', password: 'secret' } };
const AS_BOB = { auth: { username: 'bob', password: 'secret' } };

const jobFeed = { items: [] };
providers.register({
  name: 'interview-test-jobs',
  kind: 'JOB',
  label: 'Interview Test Jobs',
  async search() {
    return jobFeed.items;
  }
});

describe('Simulador de entrevistas escritas y adaptador LLM (3.5)', () => {

  const { GET, POST, PATCH, DELETE } = cds.test(PROJECT_ROOT);

  afterAll(() => {
    providers.unregister('interview-test-jobs');
  });

  beforeEach(() => {
    jobFeed.items = [
      {
        title: 'SAP CAP & BTP Senior Developer',
        company: 'Cloud Andes SAS',
        location: 'Bogotá (Remoto)',
        salary: '$14.000.000 COP',
        url: 'https://boards.example.org/jobs/sap-cap-btp-senior-35',
        description: 'Desarrollo de servicios OData v4 con SAP CAP, Node.js, TypeScript, Docker y SAP HANA Cloud en arquitectura modular.'
      }
    ];
  });

  test('el banco de preguntas cubre los 5 sectores piloto y acota questionCount entre 3 y 6', () => {
    for (const sector of PILOT_SECTORS) {
      const qs = selectQuestionsForSession({
        targetRole: `Especialista ${sector}`,
        targetSector: sector,
        seniority: 'MID',
        interviewType: 'MIXED',
        questionCount: 5
      });
      expect(qs).toHaveLength(5);
      expect(qs[0].orderIndex).toBe(1);
      expect(qs.some((q) => q.sourceTrace.startsWith(`QUESTION_BANK:${sector}:`))).toBe(true);
    }

    const minClamped = selectQuestionsForSession({ questionCount: 1 });
    const maxClamped = selectQuestionsForSession({ questionCount: 12 });
    expect(minClamped).toHaveLength(3);
    expect(maxClamped).toHaveLength(6);
  });

  test('generación contextual prioriza brechas JOB_GAP y competencias JOB_SKILL de la vacante', async () => {
    const res = await generateSessionQuestions({
      jobPosting: {
        title: 'SAP CAP Developer',
        description: 'SAP CAP, Node.js, Docker, SAP HANA',
        seniority: 'SENIOR',
        extractedSkillsJson: JSON.stringify([{ name: 'SAP CAP' }, { name: 'Node.js' }, { name: 'Docker' }])
      },
      latestResumeAnalysis: {
        missingSkillsJson: JSON.stringify(['Docker', 'SAP HANA'])
      },
      profile: { targetSector: 'JOB_SAP_ERP', seniority: 'SENIOR' },
      interviewType: 'MIXED',
      questionCount: 5
    });

    expect(res.aiMode).toBe('RULES_LOCAL');
    expect(res.questions).toHaveLength(5);
    expect(res.questions[0].sourceTrace).toBe('JOB_GAP:Docker');
    expect(res.questions[1].sourceTrace).toBe('JOB_GAP:SAP HANA');
    expect(res.questions[2].sourceTrace).toBe('JOB_SKILL:SAP CAP');
  });

  test('evaluador STAR distingue respuesta sólida con métricas vs. respuesta vaga y aplica barrera de privacidad sin alterar puntaje', async () => {
    const question = {
      competency: 'SAP CAP & Optimización API',
      questionText: 'Describe un incidente o cuello de botella técnico en una API o base de datos.',
      expectedSignalsJson: JSON.stringify(['diagnostico', 'api', 'base de datos', 'latencia', 'pruebas', 'resultado'])
    };

    const strongAnswer =
      'Cuando trabajaba en el proyecto de facturación en Cloud Andes enfrentábamos demoras en la API OData. '
      + 'Mi objetivo era estabilizar las consultas en base de datos antes del cierre mensual. '
      + 'Primero analicé los trazados de diagnóstico y refactoricé las proyecciones CDS; además implementé caché y pruebas automatizadas en Node.js. '
      + 'Como resultado, reduje la latencia en un 45 % para 12000 usuarios y ahorramos 18 horas semanales de soporte operativo.';

    const weakAnswer = 'Sí, una vez revisé un problema rápido en el sistema y se arregló.';

    const strongEval = await evaluateAnswer({ question, userAnswer: strongAnswer, interviewType: 'BEHAVIORAL' });
    const weakEval = await evaluateAnswer({ question, userAnswer: weakAnswer, interviewType: 'BEHAVIORAL' });

    expect(strongEval.overallScore).toBeGreaterThanOrEqual(75);
    expect(strongEval.rubricScores.starStructure).toBeGreaterThanOrEqual(75);
    expect(strongEval.rubricScores.quantifiableImpact).toBeGreaterThanOrEqual(75);
    expect(strongEval.rubricScores.star.situation).toBe(true);
    expect(strongEval.rubricScores.star.task).toBe(true);
    expect(strongEval.rubricScores.star.action).toBe(true);
    expect(strongEval.rubricScores.star.result).toBe(true);

    expect(weakEval.overallScore).toBeLessThanOrEqual(40);
    expect(weakEval.improvementTips.length).toBeGreaterThanOrEqual(2);
    expect(strongEval.disclaimer).toBe(CAREER_SUPPORT_DISCLAIMER);

    const noisyStrong = `Cédula: 1020304050. Edad: 31 años.\n${strongAnswer}`;
    const noisyEval = await evaluateAnswer({ question, userAnswer: noisyStrong, interviewType: 'BEHAVIORAL' });
    expect(noisyEval.privacyWarnings.length).toBeGreaterThanOrEqual(2);
    expect(noisyEval.overallScore).toBe(strongEval.overallScore);
    expect(noisyEval.sanitizedAnswer).not.toContain('1020304050');
  });

  test('adaptador LLM desactivado por defecto, bloquea externos sin consentimiento, anonimiza y degrada ante fallos', async () => {
    expect(getLlmConfig().provider).toBe('none');

    const disabledRes = await generateStructuredJson({
      systemPrompt: 'Test',
      userPayload: { text: 'Hola' }
    });
    expect(disabledRes.usedLlm).toBe(false);
    expect(disabledRes.fallbackReason).toMatch(/none/i);

    const blockedExternal = await generateStructuredJson({
      systemPrompt: 'Test',
      userPayload: { text: 'Mi correo es ana@ejemplo.com' },
      allowExternalLlm: false,
      hasPrivacyConsent: false,
      configOverride: {
        provider: 'openai-compatible',
        baseUrl: 'https://api.example.invalid/v1',
        model: 'gpt-test',
        apiKey: 'secret-test'
      }
    });
    expect(blockedExternal.usedLlm).toBe(false);
    expect(blockedExternal.fallbackReason).toMatch(/ADR-005/i);

    const cleanPromptText = anonymizeForLlm('Edad: 29 años. Cédula: 10102020. Contacto ana.perez@correo.co, tel +57 300-123-4567, https://perfil.ejemplo.co/ana');
    expect(cleanPromptText).not.toContain('10102020');
    expect(cleanPromptText).not.toContain('ana.perez@correo.co');
    expect(cleanPromptText).toContain('[EMAIL]');
    expect(cleanPromptText).toContain('[PHONE]');
    expect(cleanPromptText).toContain('[URL]');

    // Falla simulada (HTTP 500) -> degradación limpia sin lanzar error
    const failingFetch = async () => ({ ok: false, status: 500 });
    const failRes = await generateStructuredJson({
      systemPrompt: 'Test',
      userPayload: { answer: 'Detalle técnico' },
      allowExternalLlm: true,
      hasPrivacyConsent: true,
      configOverride: {
        provider: 'openai-compatible',
        baseUrl: 'https://api.example.invalid/v1',
        model: 'gpt-test',
        apiKey: 'secret-test'
      },
      fetchImpl: failingFetch
    });
    expect(failRes.usedLlm).toBe(false);
    expect(failRes.data).toBeNull();

    // Timeout simulado (AbortError) -> degradación limpia
    const timeoutFetch = async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    };
    const timeoutRes = await generateStructuredJson({
      systemPrompt: 'Test',
      userPayload: { answer: 'Detalle técnico' },
      configOverride: { provider: 'ollama', model: 'llama3.2', timeoutMs: 500 },
      fetchImpl: timeoutFetch
    });
    expect(timeoutRes.usedLlm).toBe(false);
    expect(timeoutRes.fallbackReason).toMatch(/Timeout/i);

    // Respuesta JSON válida con ollama mock
    const okGov = checkLlmGovernance({
      config: { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'llama3.2', timeoutMs: 3000 }
    });
    expect(okGov.allowed).toBe(true);
    const okFetch = async () => ({
      ok: true,
      json: async () => ({ message: { content: '```json\n{"feedbackText":"Buen análisis técnico con métricas claras.","improvementTips":["Agregar SLA"]}\n```' } })
    });
    const okRes = await generateStructuredJson({
      systemPrompt: 'Test',
      userPayload: { answer: 'Optimicé SAP CAP.' },
      configOverride: { provider: 'ollama', model: 'llama3.2' },
      validateOutput: (p) => typeof p.feedbackText === 'string',
      fetchImpl: okFetch
    });
    expect(okRes.usedLlm).toBe(true);
    expect(okRes.provider).toBe('ollama');
    expect(okRes.data.feedbackText).toContain('métricas claras');
  });

  test('buildSessionSummary consolida promedio y siempre incluye disclaimer', () => {
    const summary = buildSessionSummary({
      session: { targetRole: 'Analista Logístico', interviewType: 'MIXED' },
      questions: [
        { orderIndex: 1, competency: 'Inventarios', answeredAt: '2026-12-17T10:00:00Z', rubricScoresJson: JSON.stringify({ clarity: 80, competencyCoverage: 80, starStructure: 75, quantifiableImpact: 90, overallScore: 80.5 }) },
        { orderIndex: 2, competency: 'Lean', answeredAt: null, rubricScoresJson: null }
      ]
    });
    expect(summary.answeredCount).toBe(1);
    expect(summary.totalQuestions).toBe(2);
    expect(summary.overallScore).toBe(80.5);
    expect(summary.summaryFeedback).toContain(CAREER_SUPPORT_DISCLAIMER);
  });

  test('flujo OData completo multiusuario (alice vs. bob) con aislamiento estricto', async () => {
    await POST('/api/initMyProfile', {
      headline: 'Desarrollador SAP CAP & Node.js',
      targetRoles: 'SAP CAP Developer',
      targetSector: 'JOB_SAP_ERP',
      seniority: 'SENIOR',
      preferredWorkMode: 'REMOTE',
      acceptPrivacyConsent: true
    }, AS_ALICE);

    const watchRes = await POST('/api/Watches', {
      name: 'SAP CAP Alice',
      type: 'JOB',
      query: 'SAP CAP',
      location: 'Bogotá'
    }, AS_ALICE);
    const watchId = watchRes.data.ID;
    await POST(`/api/Watches(${watchId})/WatchService.checkNow`, {}, AS_ALICE);

    const jobsRes = await GET(`/api/Watches(${watchId})/jobs`, AS_ALICE);
    const jobId = jobsRes.data.value[0].ID;

    // Generar CV y análisis para sembrar brechas antes de la entrevista
    await POST('/api/generateResumeFromProfile', { title: 'CV Base Alice' }, AS_ALICE);
    const analysisRes = await POST('/api/analyzeResumeForJob', { jobPostingId: jobId }, AS_ALICE);
    expect(analysisRes.status).toBe(200);

    // 1. Iniciar sesión de entrevista vinculada a la vacante
    const startRes = await POST('/api/startInterviewSession', {
      jobPostingId: jobId,
      interviewType: 'MIXED',
      questionCount: 4
    }, AS_ALICE);
    expect(startRes.status).toBe(200);
    const session = startRes.data;
    expect(session.status).toBe('IN_PROGRESS');
    expect(session.questions).toHaveLength(4);
    expect(session.questions.some((q) => q.sourceTrace.startsWith('JOB_GAP:') || q.sourceTrace.startsWith('JOB_SKILL:'))).toBe(true);

    const q1 = session.questions[0];

    // 2. Responder primera pregunta escrita
    const submitRes = await POST('/api/submitInterviewAnswer', {
      questionId: q1.ID,
      userAnswer:
        'Cuando trabajaba en el proyecto SAP CAP enfrentábamos latencia en OData. '
        + 'Mi objetivo era optimizar las consultas HANA en 2 semanas. '
        + 'Implementé índices y pruebas con Jest en Node.js y Docker. '
        + 'Como resultado redujimos la latencia en 40 % atendiendo 5000 usuarios diarios.'
    }, AS_ALICE);
    expect(submitRes.status).toBe(200);
    expect(submitRes.data.question.answeredAt).toBeTruthy();
    expect(submitRes.data.question.rubricScores.overallScore).toBeGreaterThanOrEqual(65);
    expect(submitRes.data.session.answeredCount).toBe(1);
    expect(submitRes.data.disclaimer).toBe(CAREER_SUPPORT_DISCLAIMER);

    // 3. Finalizar sesión -> COMPLETED + resumen consolidado
    const completeRes = await POST('/api/completeInterviewSession', {
      sessionId: session.ID
    }, AS_ALICE);
    expect(completeRes.status).toBe(200);
    expect(completeRes.data.status).toBe('COMPLETED');
    expect(completeRes.data.summaryFeedback).toContain(CAREER_SUPPORT_DISCLAIMER);

    // 4. Práctica libre sin jobPostingId
    const freeRes = await POST('/api/startInterviewSession', {
      targetRole: 'Arquitecto Cloud',
      targetSector: 'SOFTWARE_IT',
      seniority: 'LEAD',
      interviewType: 'BEHAVIORAL',
      questionCount: 3
    }, AS_ALICE);
    expect(freeRes.status).toBe(200);
    expect(freeRes.data.questions).toHaveLength(3);

    // 5. Listado myInterviewSessions() para Alice
    const overviewRes = await GET('/api/myInterviewSessions()', AS_ALICE);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.data.sessions.length).toBeGreaterThanOrEqual(2);
    expect(overviewRes.data.llmProvider).toBe('none');

    // 6. Aislamiento estricto: Bob NO puede ver, responder, completar, archivar ni borrar sesiones/vacantes de Alice
    const bobOverview = await GET('/api/myInterviewSessions()', AS_BOB);
    expect(bobOverview.data.sessions).toHaveLength(0);

    try {
      await GET(`/api/InterviewSessions(${session.ID})`, AS_BOB);
      throw new Error('Bob no debería leer la sesión de Alice');
    } catch (e) {
      expect([403, 404]).toContain(e.response.status);
    }

    try {
      await POST('/api/startInterviewSession', { jobPostingId: jobId }, AS_BOB);
      throw new Error('Bob no debería iniciar entrevista con vacante de Alice');
    } catch (e) {
      expect([403, 404]).toContain(e.response.status);
    }

    try {
      await POST('/api/submitInterviewAnswer', {
        questionId: q1.ID,
        userAnswer: 'Intento no autorizado'
      }, AS_BOB);
      throw new Error('Bob no debería responder pregunta de Alice');
    } catch (e) {
      expect([403, 404]).toContain(e.response.status);
    }

    try {
      await POST('/api/completeInterviewSession', { sessionId: session.ID }, AS_BOB);
      throw new Error('Bob no debería completar sesión de Alice');
    } catch (e) {
      expect([403, 404]).toContain(e.response.status);
    }

    try {
      await POST('/api/archiveInterviewSession', { sessionId: session.ID }, AS_BOB);
      throw new Error('Bob no debería archivar sesión de Alice');
    } catch (e) {
      expect([403, 404]).toContain(e.response.status);
    }

    try {
      await DELETE(`/api/InterviewSessions(${session.ID})`, AS_BOB);
      throw new Error('Bob no debería borrar sesión de Alice');
    } catch (e) {
      expect([403, 404]).toContain(e.response.status);
    }

    // 7. Alice archiva y elimina su sesión de práctica libre
    const archRes = await POST('/api/archiveInterviewSession', { sessionId: freeRes.data.ID }, AS_ALICE);
    expect(archRes.status).toBe(200);
    expect(archRes.data.status).toBe('ARCHIVED');

    const delRes = await DELETE(`/api/InterviewSessions(${freeRes.data.ID})`, AS_ALICE);
    expect([200, 204]).toContain(delRes.status);
  });
});
