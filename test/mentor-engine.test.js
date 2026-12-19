/**
 * Pruebas unitarias y de integración HTTP OData (Iteración 3.6):
 *  1. Generación determinista y explicable de los 6 tipos de recomendación del mentor:
 *     `COMPLETE_PROFILE`, `UPDATE_RESUME`, `LEARN_SKILL`, `APPLY_JOB`,
 *     `PRACTICE_INTERVIEW` y `ADJUST_PREFERENCES`.
 *  2. Cálculo de métricas de progreso (`computeCareerProgress`: embudo, top brechas,
 *     desempeño STAR y avance del plan).
 *  3. Reconciliación segura en `refreshMentorPlan()`: preserva `COMPLETED`, `DISMISSED`
 *     y `userNote` (saneado con `guardrails.js`), y elimina `PENDING` ya resueltos.
 *  4. Notificaciones in-app (`MENTOR_ACTION` / `PROFILE_GAP`) sin duplicados.
 *  5. Aislamiento estricto multiusuario (`alice` vs. `bob`) en `myMentorDashboard`,
 *     `refreshMentorPlan`, `CareerRecommendations`, `Notifications` e `insights()`.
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
  computeCareerProgress,
  generateMentorRecommendations
} = require('../srv/mentor/mentor-engine');
const { CAREER_SUPPORT_DISCLAIMER } = require('../srv/ai/guardrails');
const providers = require('../srv/monitoring/providers');

const PROJECT_ROOT = path.join(__dirname, '..');
const AS_ALICE = { auth: { username: 'alice', password: 'secret' } };
const AS_BOB = { auth: { username: 'bob', password: 'secret' } };

const jobFeed = { items: [] };
providers.register({
  name: 'mentor-test-jobs',
  kind: 'JOB',
  label: 'Mentor Test Jobs',
  async search() {
    return jobFeed.items;
  }
});

describe('Mentor inteligente de carrera y panel de progreso (3.6)', () => {

  const { GET, POST, PATCH, DELETE } = cds.test(PROJECT_ROOT);

  afterAll(() => {
    providers.unregister('mentor-test-jobs');
  });

  beforeEach(() => {
    jobFeed.items = [
      {
        title: 'SAP CAP & BTP Architect',
        company: 'Andes Tech SAS',
        location: 'Bogotá (Remoto)',
        salary: '$15.000.000 COP',
        url: 'https://boards.example.org/jobs/sap-cap-mentor-36-a',
        description: 'SAP CAP, Node.js, Docker, Kubernetes, SAP HANA y pruebas automatizadas en la nube.'
      },
      {
        title: 'Backend Cloud Developer',
        company: 'Cloud Sur SAS',
        location: 'Remoto',
        salary: '$12.000.000 COP',
        url: 'https://boards.example.org/jobs/backend-cloud-mentor-36-b',
        description: 'Desarrollo Node.js, TypeScript, Docker, Kubernetes y microservicios REST API.'
      }
    ];
  });

  test('el motor genera los 6 tipos de recomendación con evidencia verificable y métricas de progreso', async () => {
    const context = {
      profile: { ID: 'p-1', headline: 'Dev Backend', targetRoles: 'SAP CAP Dev', seniority: 'MID', preferredWorkMode: 'REMOTE' },
      experiences: [],
      educations: [],
      skills: [], // dispara COMPLETE_PROFILE (skills)
      resumes: [{ ID: 'r-1', title: 'CV Borrador', isPrimary: true, qualityScore: 38, extractedSkillsJson: '[]', expiresAt: new Date(Date.now() + 10 * 86400000).toISOString() }],
      resumeAnalyses: [
        { ID: 'a-1', jobPosting_ID: 'j-1', missingSkillsJson: JSON.stringify(['Docker', 'Kubernetes']) },
        { ID: 'a-2', jobPosting_ID: 'j-2', missingSkillsJson: JSON.stringify(['Docker']) }
      ],
      watches: [
        { ID: 'w-1', name: 'SAP CAP', type: 'JOB', status: 'ACTIVE', lastCheckedAt: '2026-12-19T08:00:00Z', resultCount: 2, lastError: null },
        { ID: 'w-2', name: 'Arquitecto IA Nicho', type: 'JOB', status: 'ACTIVE', lastCheckedAt: '2026-12-19T08:00:00Z', resultCount: 0, lastError: null }
      ],
      jobs: [
        {
          ID: 'j-1',
          watch_ID: 'w-1',
          title: 'SAP CAP Architect',
          company: 'Andes Tech',
          workMode: 'REMOTE',
          applicationStatus: 'NEW',
          hybridScore: 0.84,
          linkStatus: 'ACTIVE',
          isDuplicateOf_ID: null,
          extractedSkillsJson: JSON.stringify([{ name: 'Docker' }, { name: 'SAP CAP' }])
        },
        {
          ID: 'j-2',
          watch_ID: 'w-1',
          title: 'Backend Node.js Senior',
          company: 'Cloud Sur',
          workMode: 'REMOTE',
          applicationStatus: 'INTERVIEWING',
          hybridScore: 0.72,
          linkStatus: 'ACTIVE',
          isDuplicateOf_ID: null,
          extractedSkillsJson: JSON.stringify([{ name: 'Docker' }])
        }
      ],
      interviewSessions: [
        { ID: 's-1', jobPosting_ID: null, targetRole: 'Backend Dev', status: 'IN_PROGRESS' }
      ],
      interviewQuestions: [
        {
          ID: 'q-1',
          session_ID: 's-1',
          answeredAt: '2026-12-19T09:00:00Z',
          rubricScoresJson: JSON.stringify({
            clarity: 80,
            competencyCoverage: 72,
            starStructure: 50,
            quantifiableImpact: 40,
            overallScore: 60.5
          })
        },
        {
          ID: 'q-2',
          session_ID: 's-1',
          answeredAt: null,
          rubricScoresJson: null
        }
      ],
      recommendations: []
    };

    const progress = computeCareerProgress(context);
    expect(progress.funnel.totalActive).toBe(2);
    expect(progress.funnel.interview).toBe(1);
    expect(progress.topMissingSkills[0].normalizedName).toBe('docker');
    expect(progress.interviewStats.weakestDimension.key).toBe('quantifiableImpact');
    expect(progress.interviewStats.strongestDimension.key).toBe('clarity');
    expect(progress.disclaimer).toBe(CAREER_SUPPORT_DISCLAIMER);

    const generated = await generateMentorRecommendations(context);
    const types = new Set(generated.recommendations.map((r) => r.actionType));
    expect(types.has('COMPLETE_PROFILE')).toBe(true);
    expect(types.has('UPDATE_RESUME')).toBe(true);
    expect(types.has('LEARN_SKILL')).toBe(true);
    expect(types.has('APPLY_JOB')).toBe(true);
    expect(types.has('PRACTICE_INTERVIEW')).toBe(true);
    expect(types.has('ADJUST_PREFERENCES')).toBe(true);

    for (const rec of generated.recommendations) {
      expect([1, 2, 3]).toContain(rec.priority);
      expect(rec.sourceTrace.startsWith('MENTOR:')).toBe(true);
      expect(rec.rationale.length).toBeGreaterThan(10);
      expect(rec.evidenceHighlights.length).toBeGreaterThan(0);
      expect(() => JSON.parse(rec.evidenceJson)).not.toThrow();
    }
  });

  test('reconciliación en refreshMentorPlan preserva COMPLETED/DISMISSED/userNote, elimina resueltos, evita notificaciones duplicadas y aísla usuarios', async () => {
    // 1. Alice crea perfil incompleto (sin habilidades, sin CV) y una alerta + vacantes
    await POST('/api/initMyProfile', {
      headline: 'Desarrolladora SAP CAP',
      targetRoles: 'SAP CAP Developer',
      targetSector: 'JOB_SAP_ERP',
      seniority: 'SENIOR',
      preferredWorkMode: 'REMOTE',
      acceptPrivacyConsent: true
    }, AS_ALICE);

    const wRes = await POST('/api/Watches', {
      name: 'SAP CAP Mentor Alice',
      type: 'JOB',
      query: 'SAP CAP',
      location: 'Bogotá'
    }, AS_ALICE);
    const watchId = wRes.data.ID;
    await POST(`/api/Watches(${watchId})/WatchService.checkNow`, {}, AS_ALICE);

    const jobsRes = await GET(`/api/Watches(${watchId})/jobs`, AS_ALICE);
    const aliceJobId = jobsRes.data.value[0].ID;

    // Marcar la vacante como APPLIED sin entrevista previa para disparar PRACTICE_INTERVIEW (priority 1)
    await PATCH(`/api/JobPostings(${aliceJobId})`, { applicationStatus: 'APPLIED' }, AS_ALICE);

    // 2. Primer refreshMentorPlan -> crea recomendaciones y notificaciones de prioridad 1
    const firstRefresh = await POST('/api/refreshMentorPlan', {}, AS_ALICE);
    expect(firstRefresh.status).toBe(200);
    expect(firstRefresh.data.createdCount).toBeGreaterThanOrEqual(2);
    expect(firstRefresh.data.notificationsCreated).toBeGreaterThanOrEqual(2);
    expect(firstRefresh.data.disclaimer).toBe(CAREER_SUPPORT_DISCLAIMER);

    const recs1 = firstRefresh.data.recommendations;
    const profileGapRec = recs1.find((r) => r.sourceTrace === 'MENTOR:PROFILE_GAP:skills');
    const resumeMissingRec = recs1.find((r) => r.sourceTrace === 'MENTOR:RESUME:missing');
    const interviewJobRec = recs1.find((r) => r.sourceTrace === `MENTOR:INTERVIEW_JOB:${aliceJobId}`);

    expect(profileGapRec).toBeDefined();
    expect(resumeMissingRec).toBeDefined();
    expect(interviewJobRec).toBeDefined();

    // 3. Segundo refreshMentorPlan inmediato -> NO duplica notificaciones ni recomendaciones
    const secondRefresh = await POST('/api/refreshMentorPlan', {}, AS_ALICE);
    expect(secondRefresh.data.createdCount).toBe(0);
    expect(secondRefresh.data.notificationsCreated).toBe(0);

    // 4. Alice descarta una, completa otra y agrega nota (con dato sensible para probar saneamiento) a otra
    const dismissedRes = await POST('/api/updateRecommendation', {
      recommendationId: resumeMissingRec.ID,
      status: 'DISMISSED',
      userNote: 'Usaré mi CV actualizado la próxima semana.'
    }, AS_ALICE);
    expect(dismissedRes.data.status).toBe('DISMISSED');

    const completedRes = await POST('/api/updateRecommendation', {
      recommendationId: interviewJobRec.ID,
      status: 'COMPLETED',
      userNote: 'Practiqué con un colega. Cédula: 1020304050.'
    }, AS_ALICE);
    expect(completedRes.data.status).toBe('COMPLETED');
    expect(completedRes.data.userNote).not.toContain('1020304050');

    // 5. Alice resuelve la brecha de habilidades (agrega skill al perfil)
    const { data: aliceProfile } = await GET('/api/myProfile()', AS_ALICE);
    await POST('/api/ProfileSkills', {
      profile_ID: aliceProfile.profile.ID,
      name: 'SAP CAP',
      category: 'TECHNICAL',
      level: 'ADVANCED',
      years: 3
    }, AS_ALICE);

    // 6. Tercer refreshMentorPlan:
    //    - NO revive DISMISSED ni COMPLETED ni borra userNote
    //    - Elimina PENDING obsoleta (MENTOR:PROFILE_GAP:skills)
    const thirdRefresh = await POST('/api/refreshMentorPlan', {}, AS_ALICE);
    const recs3 = thirdRefresh.data.recommendations;

    expect(recs3.find((r) => r.sourceTrace === 'MENTOR:PROFILE_GAP:skills')).toBeUndefined();
    const stillDismissed = recs3.find((r) => r.ID === resumeMissingRec.ID);
    const stillCompleted = recs3.find((r) => r.ID === interviewJobRec.ID);
    expect(stillDismissed.status).toBe('DISMISSED');
    expect(stillDismissed.userNote).toBe(dismissedRes.data.userNote);
    expect(stillDismissed.userNote).toContain('Usaré mi CV actualizado la próxima semana');
    expect(stillCompleted.status).toBe('COMPLETED');
    expect(stillCompleted.userNote).toContain('Practiqué con un colega');

    // 7. Verificar insights() enriquecido para Alice
    const { data: aliceInsights } = await GET('/api/insights()', AS_ALICE);
    expect(aliceInsights.profileCompletenessPct).toBeGreaterThan(0);
    expect(aliceInsights.completedRecommendations).toBeGreaterThanOrEqual(1);
    expect(aliceInsights.unreadNotifications).toBeGreaterThanOrEqual(2);

    // 8. Aislamiento estricto: Bob NO puede ver ni modificar recomendaciones ni notificaciones de Alice
    const { data: bobDash } = await GET('/api/myMentorDashboard()', AS_BOB);
    expect(bobDash.recommendations.every((r) => r.profile_ID !== aliceProfile.profile.ID)).toBe(true);

    const { data: bobNotifs } = await GET('/api/Notifications', AS_BOB);
    expect(bobNotifs.value.every((n) => n.createdBy !== 'alice')).toBe(true);

    try {
      await GET(`/api/CareerRecommendations(${resumeMissingRec.ID})`, AS_BOB);
      throw new Error('Bob no debería leer la recomendación de Alice');
    } catch (e) {
      expect([403, 404]).toContain(e.response.status);
    }

    try {
      await POST('/api/updateRecommendation', {
        recommendationId: resumeMissingRec.ID,
        status: 'ACCEPTED'
      }, AS_BOB);
      throw new Error('Bob no debería actualizar la recomendación de Alice');
    } catch (e) {
      expect([403, 404]).toContain(e.response.status);
    }

    try {
      await DELETE(`/api/CareerRecommendations(${resumeMissingRec.ID})`, AS_BOB);
      throw new Error('Bob no debería eliminar la recomendación de Alice');
    } catch (e) {
      expect([403, 404]).toContain(e.response.status);
    }

    // markAllNotificationsRead de Bob no afecta las notificaciones de mentor de Alice
    await POST('/api/markAllNotificationsRead', {}, AS_BOB);
    const { data: aliceInsightsAfter } = await GET('/api/insights()', AS_ALICE);
    expect(aliceInsightsAfter.unreadNotifications).toBe(aliceInsights.unreadNotifications);
  });
});
