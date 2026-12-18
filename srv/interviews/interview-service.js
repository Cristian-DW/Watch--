/**
 * Servicio OData de Simulación de Entrevistas Escritas (Iteración 3.5).
 *
 * Expone sobre `/api`:
 *  - CRUD acotado de `InterviewSessions` e `InterviewQuestions` (`profile.ownerId = $user`).
 *  - `myInterviewSessions()`, `startInterviewSession(...)`, `submitInterviewAnswer(...)`,
 *    `completeInterviewSession(...)` y `archiveInterviewSession(...)`.
 *  - Aislamiento estricto multiusuario verificando propiedad sobre perfil, sesiones,
 *    preguntas y vacantes (`Watch.createdBy`).
 */
const cds = require('@sap/cds');
const { CAREER_SUPPORT_DISCLAIMER, sanitizeSensitiveText } = require('../ai/guardrails');
const { getLlmConfig } = require('../ai/llm-adapter');
const { VALID_INTERVIEW_TYPES, VALID_SENIORITIES, mapToPilotSector } = require('./question-bank');
const {
  generateSessionQuestions,
  evaluateAnswer,
  buildSessionSummary,
  parseJsonArraySafe,
  parseJsonObjectSafe
} = require('./interview-engine');

const VALID_SESSION_STATUSES = ['IN_PROGRESS', 'COMPLETED', 'ARCHIVED'];

function registerInterviewHandlers(srv, { ownerOf }) {
  const {
    CandidateProfiles,
    ProfileSkills,
    JobPostings,
    Watches,
    ResumeAnalyses,
    InterviewSessions,
    InterviewQuestions
  } = cds.entities('watch');

  async function ensureOwnedProfile(ownerId) {
    const existing = await SELECT.one.from(CandidateProfiles).where({ ownerId });
    if (existing) return existing;

    const now = new Date().toISOString();
    const id = cds.utils.uuid();
    await INSERT.into(CandidateProfiles).entries({
      ID: id,
      ownerId,
      preferredWorkMode: 'ANY',
      retentionDays: 180,
      createdAt: now,
      modifiedAt: now,
      createdBy: ownerId,
      modifiedBy: ownerId
    });
    return SELECT.one.from(CandidateProfiles).where({ ID: id });
  }

  function formatQuestionItem(q) {
    return {
      ID: q.ID,
      session_ID: q.session_ID,
      orderIndex: q.orderIndex || 1,
      competency: q.competency || null,
      questionText: q.questionText,
      expectedSignals: parseJsonArraySafe(q.expectedSignalsJson),
      userAnswer: q.userAnswer || null,
      answeredAt: q.answeredAt || null,
      rubricScores: parseJsonObjectSafe(q.rubricScoresJson),
      feedbackText: q.feedbackText || null,
      improvementTips: parseJsonArraySafe(q.improvementTipsJson),
      sourceTrace: q.sourceTrace || null
    };
  }

  async function loadSessionPayload(sessionId) {
    const session = await SELECT.one.from(InterviewSessions).where({ ID: sessionId });
    if (!session) return null;

    const rawQuestions = await SELECT.from(InterviewQuestions)
      .where({ session_ID: sessionId })
      .orderBy('orderIndex asc');
    const questions = rawQuestions.map(formatQuestionItem);
    const answeredCount = questions.filter((q) => Boolean(q.answeredAt)).length;

    let jobTitle = null;
    let jobCompany = null;
    if (session.jobPosting_ID) {
      const job = await SELECT.one.from(JobPostings)
        .columns('title', 'company')
        .where({ ID: session.jobPosting_ID });
      if (job) {
        jobTitle = job.title || null;
        jobCompany = job.company || null;
      }
    }

    return {
      ID: session.ID,
      profile_ID: session.profile_ID,
      jobPosting_ID: session.jobPosting_ID || null,
      jobTitle,
      jobCompany,
      targetRole: session.targetRole,
      seniority: session.seniority || 'MID',
      interviewType: session.interviewType || 'MIXED',
      status: session.status || 'IN_PROGRESS',
      overallScore: session.overallScore !== null && session.overallScore !== undefined ? Number(session.overallScore) : null,
      summaryFeedback: session.summaryFeedback || null,
      aiMode: session.aiMode || 'RULES_LOCAL',
      sourceTrace: session.sourceTrace || null,
      answeredCount,
      totalQuestions: questions.length,
      createdAt: session.createdAt,
      modifiedAt: session.modifiedAt,
      questions,
      disclaimer: CAREER_SUPPORT_DISCLAIMER
    };
  }

  async function assertOwnedSession(req, sessionId) {
    const ownerId = ownerOf(req);
    const session = await SELECT.one.from(InterviewSessions).where({ ID: sessionId });
    if (!session) {
      req.reject(404, 'Sesión de entrevista no encontrada.');
      return null;
    }
    const profile = await SELECT.one.from(CandidateProfiles)
      .columns('ID', 'ownerId', 'createdBy', 'privacyConsentAt')
      .where({ ID: session.profile_ID });
    if (!profile || (profile.ownerId !== ownerId && profile.createdBy !== ownerId)) {
      req.reject(403, 'No tienes permisos para acceder a esta sesión de entrevista.');
      return null;
    }
    return { session, profile };
  }

  // ── Guards CRUD sobre InterviewSessions ────────────────

  srv.before('CREATE', 'InterviewSessions', async (req) => {
    const ownerId = ownerOf(req);
    const profile = await ensureOwnedProfile(ownerId);
    req.data.profile_ID = profile.ID;
    if (!req.data.targetRole || !String(req.data.targetRole).trim()) {
      req.error(400, 'El rol objetivo es obligatorio para crear una sesión de entrevista.', 'targetRole');
      return;
    }
    req.data.targetRole = sanitizeSensitiveText(String(req.data.targetRole).trim()).text.slice(0, 200);
    if (req.data.interviewType && !VALID_INTERVIEW_TYPES.includes(req.data.interviewType)) {
      req.error(400, 'Tipo de entrevista inválido.', 'interviewType');
    }
    if (req.data.seniority && !VALID_SENIORITIES.includes(req.data.seniority)) {
      req.error(400, 'Nivel de seniority inválido.', 'seniority');
    }
    if (req.data.jobPosting_ID) {
      const job = await SELECT.one.from(JobPostings).columns('ID', 'watch_ID').where({ ID: req.data.jobPosting_ID });
      const watch = job ? await SELECT.one.from(Watches).columns('ID', 'createdBy').where({ ID: job.watch_ID }) : null;
      if (!job || !watch || watch.createdBy !== ownerId) {
        req.error(403, 'La vacante seleccionada no pertenece al usuario autenticado.', 'jobPosting_ID');
      }
    }
  });

  srv.before('UPDATE', 'InterviewSessions', async (req) => {
    const id = req.data && req.data.ID;
    if (!id) return;
    const owned = await assertOwnedSession(req, id);
    if (!owned) return;

    const allowed = ['ID', 'status', 'targetRole', 'seniority', 'interviewType'];
    const invalid = Object.keys(req.data).filter((k) => !allowed.includes(k));
    if (invalid.length) {
      req.error(400, `Campos no modificables directamente en sesión de entrevista: ${invalid.join(', ')}.`);
      return;
    }
    if (req.data.status && !VALID_SESSION_STATUSES.includes(req.data.status)) {
      req.error(400, 'Estado de sesión inválido.', 'status');
    }
  });

  srv.before('DELETE', 'InterviewSessions', async (req) => {
    const key = req.params && req.params[0];
    const id = (typeof key === 'object' ? key.ID : key) || (req.data && req.data.ID);
    if (!id) return;
    await assertOwnedSession(req, id);
  });

  // ── Función de resumen y listado ───────────────────────

  srv.on('myInterviewSessions', async (req) => {
    const ownerId = ownerOf(req);
    const profile = await SELECT.one.from(CandidateProfiles).where({ ownerId });

    const watches = await SELECT.from(Watches)
      .columns('ID', 'type')
      .where({ createdBy: ownerId });
    const jobWatchIds = watches.filter((w) => w.type === 'JOB').map((w) => w.ID);

    let availableJobs = [];
    if (jobWatchIds.length) {
      const jobs = await SELECT.from(JobPostings)
        .columns('ID', 'title', 'company', 'seniority', 'workMode', 'linkStatus', 'isDuplicateOf_ID', 'hybridScore', 'firstSeenAt')
        .where({ watch_ID: { in: jobWatchIds } })
        .orderBy('hybridScore desc', 'firstSeenAt desc');

      availableJobs = jobs
        .filter((j) => !j.isDuplicateOf_ID && j.linkStatus !== 'EXPIRED' && j.linkStatus !== 'INVALID_LINK')
        .slice(0, 40)
        .map((j) => ({
          ID: j.ID,
          title: j.title,
          company: j.company || '',
          seniority: j.seniority || 'MID',
          workMode: j.workMode || 'ANY'
        }));
    }

    const defaultRole = profile && profile.targetRoles
      ? String(profile.targetRoles).split(',')[0].trim()
      : (profile && profile.headline) || '';
    const profileDefaults = {
      targetRole: defaultRole,
      targetSector: mapToPilotSector(profile && profile.targetSector),
      seniority: (profile && profile.seniority) || 'MID'
    };

    if (!profile) {
      return {
        sessions: [],
        activeSession: null,
        availableJobs,
        profileDefaults,
        llmProvider: getLlmConfig().provider,
        disclaimer: CAREER_SUPPORT_DISCLAIMER
      };
    }

    const sessions = await SELECT.from(InterviewSessions)
      .where({ profile_ID: profile.ID })
      .orderBy('createdAt desc');

    const sessionIds = sessions.map((s) => s.ID);
    const allQuestions = sessionIds.length
      ? await SELECT.from(InterviewQuestions)
        .columns('ID', 'session_ID', 'answeredAt')
        .where({ session_ID: { in: sessionIds } })
      : [];

    const jobIds = [...new Set(sessions.map((s) => s.jobPosting_ID).filter(Boolean))];
    const jobMap = new Map();
    if (jobIds.length) {
      const jobs = await SELECT.from(JobPostings).columns('ID', 'title', 'company').where({ ID: { in: jobIds } });
      for (const j of jobs) jobMap.set(j.ID, j);
    }

    const summaryItems = sessions.map((s) => {
      const qList = allQuestions.filter((q) => q.session_ID === s.ID);
      const answeredCount = qList.filter((q) => Boolean(q.answeredAt)).length;
      const job = s.jobPosting_ID ? jobMap.get(s.jobPosting_ID) : null;
      return {
        ID: s.ID,
        jobPosting_ID: s.jobPosting_ID || null,
        jobTitle: job ? job.title : null,
        jobCompany: job ? job.company : null,
        targetRole: s.targetRole,
        seniority: s.seniority || 'MID',
        interviewType: s.interviewType || 'MIXED',
        status: s.status || 'IN_PROGRESS',
        overallScore: s.overallScore !== null && s.overallScore !== undefined ? Number(s.overallScore) : null,
        aiMode: s.aiMode || 'RULES_LOCAL',
        answeredCount,
        totalQuestions: qList.length,
        createdAt: s.createdAt,
        modifiedAt: s.modifiedAt
      };
    });

    const preferredActive = sessions.find((s) => s.status === 'IN_PROGRESS') || sessions[0] || null;
    const activeSession = preferredActive ? await loadSessionPayload(preferredActive.ID) : null;

    return {
      sessions: summaryItems,
      activeSession,
      availableJobs,
      profileDefaults,
      llmProvider: getLlmConfig().provider,
      disclaimer: CAREER_SUPPORT_DISCLAIMER
    };
  });

  // ── Acción: Iniciar sesión de entrevista ───────────────

  srv.on('startInterviewSession', async (req) => {
    const ownerId = ownerOf(req);
    const {
      jobPostingId,
      targetRole,
      targetSector,
      seniority,
      interviewType,
      questionCount
    } = req.data || {};

    let jobPosting = null;
    if (jobPostingId) {
      jobPosting = await SELECT.one.from(JobPostings).where({ ID: jobPostingId });
      if (!jobPosting) return req.reject(404, 'Vacante no encontrada.');

      const watch = await SELECT.one.from(Watches)
        .columns('ID', 'createdBy')
        .where({ ID: jobPosting.watch_ID });
      if (!watch || watch.createdBy !== ownerId) {
        return req.reject(403, 'No tienes permisos para practicar entrevistas con esta vacante.');
      }
    }

    if (interviewType && !VALID_INTERVIEW_TYPES.includes(String(interviewType).toUpperCase())) {
      return req.reject(400, `Tipo de entrevista inválido. Permitidos: ${VALID_INTERVIEW_TYPES.join(', ')}`);
    }
    if (seniority && !VALID_SENIORITIES.includes(String(seniority).toUpperCase())) {
      return req.reject(400, `Nivel de seniority inválido. Permitidos: ${VALID_SENIORITIES.join(', ')}`);
    }

    const profile = await ensureOwnedProfile(ownerId);
    const profileSkills = await SELECT.from(ProfileSkills).where({ profile_ID: profile.ID });

    let latestResumeAnalysis = null;
    if (jobPosting) {
      const analyses = await SELECT.from(ResumeAnalyses)
        .where({ profile_ID: profile.ID, jobPosting_ID: jobPosting.ID })
        .orderBy('createdAt desc')
        .limit(1);
      latestResumeAnalysis = analyses[0] || null;
    }

    const resolvedRole = String(
      targetRole
      || (jobPosting && jobPosting.title)
      || (profile.targetRoles && String(profile.targetRoles).split(',')[0])
      || profile.headline
      || ''
    ).trim();

    if (resolvedRole.length < 2) {
      return req.reject(400, 'Indica un rol objetivo (o selecciona una vacante) para iniciar la entrevista.');
    }

    const generated = await generateSessionQuestions({
      jobPosting,
      latestResumeAnalysis,
      profile,
      profileSkills,
      targetRole: sanitizeSensitiveText(resolvedRole).text || resolvedRole,
      targetSector: targetSector || profile.targetSector,
      seniority: seniority || (jobPosting && jobPosting.seniority) || profile.seniority || 'MID',
      interviewType: interviewType || 'MIXED',
      questionCount: questionCount ?? 5
    });

    const sessionId = cds.utils.uuid();
    const now = new Date().toISOString();

    await INSERT.into(InterviewSessions).entries({
      ID: sessionId,
      profile_ID: profile.ID,
      jobPosting_ID: jobPosting ? jobPosting.ID : null,
      targetRole: generated.effectiveRole,
      seniority: generated.effectiveSeniority,
      interviewType: generated.effectiveType,
      status: 'IN_PROGRESS',
      overallScore: null,
      summaryFeedback: null,
      aiMode: generated.aiMode,
      sourceTrace: generated.sessionSourceTrace,
      createdAt: now,
      modifiedAt: now,
      createdBy: ownerId,
      modifiedBy: ownerId
    });

    const questionEntries = generated.questions.map((q) => ({
      ID: cds.utils.uuid(),
      session_ID: sessionId,
      orderIndex: q.orderIndex,
      competency: q.competency,
      questionText: q.questionText,
      expectedSignalsJson: q.expectedSignalsJson,
      userAnswer: null,
      answeredAt: null,
      rubricScoresJson: null,
      feedbackText: null,
      improvementTipsJson: null,
      sourceTrace: q.sourceTrace
    }));

    if (questionEntries.length) {
      await INSERT.into(InterviewQuestions).entries(questionEntries);
    }

    return loadSessionPayload(sessionId);
  });

  // ── Acción: Enviar y evaluar respuesta escrita ─────────

  srv.on('submitInterviewAnswer', async (req) => {
    const ownerId = ownerOf(req);
    const { questionId, userAnswer } = req.data || {};
    if (!questionId) return req.reject(400, 'El identificador de la pregunta (questionId) es obligatorio.');

    const question = await SELECT.one.from(InterviewQuestions).where({ ID: questionId });
    if (!question) return req.reject(404, 'Pregunta de entrevista no encontrada.');

    const owned = await assertOwnedSession(req, question.session_ID);
    if (!owned) return;
    const { session, profile } = owned;

    if (session.status === 'ARCHIVED') {
      return req.reject(400, 'No es posible responder preguntas de una sesión archivada.');
    }

    const rawText = String(userAnswer || '').trim();
    if (rawText.length < 3) {
      return req.reject(400, 'Ingresa una respuesta escrita más detallada antes de enviar a evaluación.');
    }

    const evaluation = await evaluateAnswer({
      question,
      userAnswer: rawText,
      interviewType: session.interviewType || 'MIXED',
      llmOptions: {
        useLlmIfConfigured: true,
        allowExternalLlm: Boolean(profile.privacyConsentAt),
        hasPrivacyConsent: Boolean(profile.privacyConsentAt)
      }
    });

    if (!evaluation.sanitizedAnswer || evaluation.sanitizedAnswer.length < 3) {
      return req.reject(400, 'Tu respuesta contiene únicamente datos sensibles omitidos por privacidad; redacta contenido profesional.');
    }

    const now = new Date().toISOString();
    await UPDATE(InterviewQuestions, question.ID).set({
      userAnswer: evaluation.sanitizedAnswer,
      answeredAt: now,
      rubricScoresJson: evaluation.rubricScoresJson,
      feedbackText: evaluation.feedbackText,
      improvementTipsJson: evaluation.improvementTipsJson
    });

    const updatedQuestions = await SELECT.from(InterviewQuestions)
      .where({ session_ID: session.ID })
      .orderBy('orderIndex asc');
    const summary = buildSessionSummary({ session, questions: updatedQuestions });

    const nextAiMode = evaluation.aiMode === 'LLM_ASSISTED'
      ? 'LLM_ASSISTED'
      : (evaluation.aiMode === 'HYBRID_EMBEDDINGS' || session.aiMode === 'HYBRID_EMBEDDINGS'
        ? 'HYBRID_EMBEDDINGS'
        : session.aiMode || 'RULES_LOCAL');

    const sessionUpdate = {
      overallScore: summary.overallScore,
      aiMode: nextAiMode,
      modifiedAt: now,
      modifiedBy: ownerId
    };
    if (summary.answeredCount === summary.totalQuestions && summary.totalQuestions > 0) {
      sessionUpdate.summaryFeedback = summary.summaryFeedback;
    }

    await UPDATE(InterviewSessions, session.ID).set(sessionUpdate);

    const refreshedQuestion = await SELECT.one.from(InterviewQuestions).where({ ID: question.ID });
    const sessionPayload = await loadSessionPayload(session.ID);

    return {
      question: formatQuestionItem(refreshedQuestion),
      session: sessionPayload,
      privacyWarnings: evaluation.privacyWarnings,
      disclaimer: CAREER_SUPPORT_DISCLAIMER
    };
  });

  // ── Acción: Finalizar / consolidar sesión ──────────────

  srv.on('completeInterviewSession', async (req) => {
    const ownerId = ownerOf(req);
    const { sessionId } = req.data || {};
    if (!sessionId) return req.reject(400, 'El identificador de la sesión (sessionId) es obligatorio.');

    const owned = await assertOwnedSession(req, sessionId);
    if (!owned) return;
    const { session } = owned;

    const questions = await SELECT.from(InterviewQuestions)
      .where({ session_ID: session.ID })
      .orderBy('orderIndex asc');
    const summary = buildSessionSummary({ session, questions });
    const now = new Date().toISOString();

    await UPDATE(InterviewSessions, session.ID).set({
      status: 'COMPLETED',
      overallScore: summary.overallScore,
      summaryFeedback: summary.summaryFeedback,
      modifiedAt: now,
      modifiedBy: ownerId
    });

    return loadSessionPayload(session.ID);
  });

  // ── Acción: Archivar sesión ────────────────────────────

  srv.on('archiveInterviewSession', async (req) => {
    const ownerId = ownerOf(req);
    const { sessionId } = req.data || {};
    if (!sessionId) return req.reject(400, 'El identificador de la sesión (sessionId) es obligatorio.');

    const owned = await assertOwnedSession(req, sessionId);
    if (!owned) return;

    const now = new Date().toISOString();
    await UPDATE(InterviewSessions, sessionId).set({
      status: 'ARCHIVED',
      modifiedAt: now,
      modifiedBy: ownerId
    });

    return loadSessionPayload(sessionId);
  });
}

module.exports = {
  registerInterviewHandlers
};
