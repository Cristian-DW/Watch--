/**
 * Servicio OData del Mentor Inteligente de Carrera y Panel de Progreso (Iteración 3.6).
 *
 * Expone sobre `/api`:
 *  - CRUD multiusuario acotado sobre `CareerRecommendations` (`profile.ownerId = $user`).
 *  - `myMentorDashboard()`, `refreshMentorPlan()` (reconciliación segura por `sourceTrace`)
 *    y `updateRecommendation(recommendationId, status, userNote)`.
 *  - Notificaciones in-app deduplicadas (`MENTOR_ACTION` / `PROFILE_GAP`) únicamente
 *    para recomendaciones nuevas de `priority = 1`.
 */
const cds = require('@sap/cds');
const { CAREER_SUPPORT_DISCLAIMER, sanitizeSensitiveText } = require('../ai/guardrails');
const { getLlmConfig } = require('../ai/llm-adapter');
const { parseJsonObjectSafe } = require('../interviews/interview-engine');
const {
  ACTION_ORDER,
  computeCareerProgress,
  formatEvidenceHighlights,
  buildNavigationTarget,
  generateMentorRecommendations
} = require('./mentor-engine');

const VALID_REC_TYPES = [
  'UPDATE_RESUME',
  'LEARN_SKILL',
  'APPLY_JOB',
  'PRACTICE_INTERVIEW',
  'ADJUST_PREFERENCES',
  'COMPLETE_PROFILE'
];
const VALID_REC_STATUSES = ['PENDING', 'ACCEPTED', 'COMPLETED', 'DISMISSED'];

function registerMentorHandlers(srv, { ownerOf }) {
  const {
    CandidateProfiles,
    ProfileExperiences,
    ProfileEducations,
    ProfileSkills,
    Resumes,
    ResumeAnalyses,
    Watches,
    JobPostings,
    InterviewSessions,
    InterviewQuestions,
    CareerRecommendations,
    Notifications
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

  async function loadUserEmployabilityContext(ownerId) {
    const profile = await SELECT.one.from(CandidateProfiles).where({ ownerId });
    const watches = await SELECT.from(Watches)
      .where({ createdBy: ownerId });
    const jobWatches = watches.filter((w) => w.type === 'JOB');
    const jobWatchIds = jobWatches.map((w) => w.ID);

    const jobs = jobWatchIds.length
      ? await SELECT.from(JobPostings).where({ watch_ID: { in: jobWatchIds } })
      : [];

    if (!profile) {
      return {
        profile: null,
        experiences: [],
        educations: [],
        skills: [],
        resumes: [],
        resumeAnalyses: [],
        watches: jobWatches,
        jobs,
        interviewSessions: [],
        interviewQuestions: [],
        recommendations: []
      };
    }

    const [
      experiences,
      educations,
      skills,
      resumes,
      resumeAnalyses,
      interviewSessions,
      recommendations
    ] = await Promise.all([
      SELECT.from(ProfileExperiences).where({ profile_ID: profile.ID }),
      SELECT.from(ProfileEducations).where({ profile_ID: profile.ID }),
      SELECT.from(ProfileSkills).where({ profile_ID: profile.ID }),
      SELECT.from(Resumes).where({ profile_ID: profile.ID }).orderBy('version desc'),
      SELECT.from(ResumeAnalyses).where({ profile_ID: profile.ID }).orderBy('createdAt desc'),
      SELECT.from(InterviewSessions).where({ profile_ID: profile.ID }).orderBy('createdAt desc'),
      SELECT.from(CareerRecommendations).where({ profile_ID: profile.ID }).orderBy('priority asc', 'createdAt desc')
    ]);

    const sessionIds = interviewSessions.map((s) => s.ID);
    const interviewQuestions = sessionIds.length
      ? await SELECT.from(InterviewQuestions).where({ session_ID: { in: sessionIds } })
      : [];

    return {
      profile,
      experiences,
      educations,
      skills,
      resumes,
      resumeAnalyses,
      watches: jobWatches,
      jobs,
      interviewSessions,
      interviewQuestions,
      recommendations
    };
  }

  function hydrateRecommendation(row) {
    const evidenceObj = parseJsonObjectSafe(row.evidenceJson) || {};
    return {
      ID: row.ID,
      profile_ID: row.profile_ID,
      jobPosting_ID: row.jobPosting_ID || null,
      actionType: row.actionType || 'COMPLETE_PROFILE',
      priority: Number(row.priority || 2),
      title: row.title,
      description: row.description || '',
      rationale: row.rationale || '',
      evidenceHighlights: formatEvidenceHighlights(row.actionType, evidenceObj),
      navigationTarget: buildNavigationTarget(row.actionType, evidenceObj, row.jobPosting_ID || null),
      sourceTrace: row.sourceTrace || '',
      aiMode: row.aiMode || 'RULES_LOCAL',
      status: row.status || 'PENDING',
      userNote: row.userNote || null,
      createdAt: row.createdAt,
      modifiedAt: row.modifiedAt
    };
  }

  function sortRecommendations(items) {
    return [...(items || [])].sort((a, b) => (Number(a.priority || 2) - Number(b.priority || 2))
      || ((ACTION_ORDER[a.actionType] || 9) - (ACTION_ORDER[b.actionType] || 9)));
  }

  async function assertOwnedRecommendation(req, recommendationId) {
    const ownerId = ownerOf(req);
    const rec = await SELECT.one.from(CareerRecommendations).where({ ID: recommendationId });
    if (!rec) {
      req.reject(404, 'Recomendación no encontrada.');
      return null;
    }
    const profile = await SELECT.one.from(CandidateProfiles)
      .columns('ID', 'ownerId', 'createdBy')
      .where({ ID: rec.profile_ID });
    if (!profile || (profile.ownerId !== ownerId && profile.createdBy !== ownerId)) {
      req.reject(403, 'No tienes permisos para acceder a esta recomendación.');
      return null;
    }
    return { rec, profile };
  }

  /**
   * Reconcilia recomendaciones por `sourceTrace` preservando agencia humana (`ADR-005`):
   * - Nunca revive ni modifica registros en `COMPLETED` o `DISMISSED`.
   * - Actualiza contenido/evidencia en `PENDING`/`ACCEPTED` preservando `status` y `userNote`.
   * - Elimina `PENDING` obsoletos cuya brecha ya se resolvió.
   * - Crea notificaciones in-app deduplicadas solo para nuevas acciones `priority === 1`.
   */
  async function reconcileRecommendations(ownerId, profile, candidates, existingRows) {
    const now = new Date().toISOString();
    const existingByTrace = new Map();
    for (const row of existingRows || []) {
      if (row.sourceTrace && !existingByTrace.has(row.sourceTrace)) {
        existingByTrace.set(row.sourceTrace, row);
      }
    }

    const activeTraces = new Set();
    const newlyCreated = [];
    let createdCount = 0;
    let updatedCount = 0;
    let resolvedCount = 0;

    for (const cand of candidates || []) {
      if (!cand.sourceTrace) continue;
      activeTraces.add(cand.sourceTrace);

      const existing = existingByTrace.get(cand.sourceTrace);
      if (!existing) {
        const entry = {
          ID: cds.utils.uuid(),
          profile_ID: profile.ID,
          jobPosting_ID: cand.jobPosting_ID || null,
          actionType: cand.actionType,
          priority: cand.priority,
          title: cand.title,
          description: cand.description,
          rationale: cand.rationale,
          evidenceJson: cand.evidenceJson,
          sourceTrace: cand.sourceTrace,
          aiMode: cand.aiMode || 'RULES_LOCAL',
          status: 'PENDING',
          userNote: null,
          createdAt: now,
          modifiedAt: now,
          createdBy: ownerId,
          modifiedBy: ownerId
        };
        await INSERT.into(CareerRecommendations).entries(entry);
        newlyCreated.push(entry);
        createdCount += 1;
        continue;
      }

      // Nunca sobrescribir ni revivir decisiones finales del usuario
      if (existing.status === 'COMPLETED' || existing.status === 'DISMISSED') {
        continue;
      }

      await UPDATE(CareerRecommendations, existing.ID).set({
        jobPosting_ID: cand.jobPosting_ID || null,
        priority: cand.priority,
        title: cand.title,
        description: cand.description,
        rationale: cand.rationale,
        evidenceJson: cand.evidenceJson,
        aiMode: cand.aiMode || 'RULES_LOCAL',
        modifiedAt: now,
        modifiedBy: ownerId
      });
      updatedCount += 1;
    }

    // Limpiar recomendaciones PENDING cuya brecha ya fue resuelta
    for (const row of existingRows || []) {
      if (row.status === 'PENDING' && row.sourceTrace && !activeTraces.has(row.sourceTrace)) {
        await DELETE.from(CareerRecommendations).where({ ID: row.ID });
        resolvedCount += 1;
      }
    }

    // Emitir notificaciones in-app solo para recomendaciones NUEVAS de prioridad 1 (sin duplicar)
    const highPriorityNew = newlyCreated.filter((r) => Number(r.priority) === 1);
    let notificationsCreated = 0;
    if (highPriorityNew.length > 0) {
      const existingNotifs = await SELECT.from(Notifications)
        .columns('kind', 'title')
        .where({ createdBy: ownerId, kind: { in: ['MENTOR_ACTION', 'PROFILE_GAP'] } });
      const seenKeys = new Set(existingNotifs.map((n) => `${n.kind}|${n.title}`));

      const toInsert = [];
      for (const rec of highPriorityNew) {
        const kind = rec.actionType === 'COMPLETE_PROFILE' ? 'PROFILE_GAP' : 'MENTOR_ACTION';
        const title = String(rec.title || '').slice(0, 255);
        const dedupKey = `${kind}|${title}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);
        toInsert.push({
          ID: cds.utils.uuid(),
          watch_ID: null,
          kind,
          title,
          message: String(rec.rationale || rec.description || '').slice(0, 2048),
          url: null,
          isRead: false,
          emailStatus: 'SKIPPED',
          createdAt: now,
          modifiedAt: now,
          createdBy: ownerId,
          modifiedBy: ownerId
        });
      }

      if (toInsert.length > 0) {
        await INSERT.into(Notifications).entries(toInsert);
        notificationsCreated = toInsert.length;
      }
    }

    return { createdCount, updatedCount, resolvedCount, notificationsCreated };
  }

  // ── Guards CRUD sobre CareerRecommendations ────────────

  srv.before('CREATE', 'CareerRecommendations', async (req) => {
    const ownerId = ownerOf(req);
    const profile = await ensureOwnedProfile(ownerId);
    req.data.profile_ID = profile.ID;

    if (!req.data.title || !String(req.data.title).trim()) {
      req.error(400, 'El título de la recomendación es obligatorio.', 'title');
      return;
    }
    if (req.data.actionType && !VALID_REC_TYPES.includes(req.data.actionType)) {
      req.error(400, 'Tipo de recomendación inválido.', 'actionType');
    }
    if (req.data.status && !VALID_REC_STATUSES.includes(req.data.status)) {
      req.error(400, 'Estado de recomendación inválido.', 'status');
    }
    if ('userNote' in req.data && req.data.userNote !== null && req.data.userNote !== undefined) {
      req.data.userNote = sanitizeSensitiveText(String(req.data.userNote)).text.slice(0, 1000) || null;
    }
    if (req.data.jobPosting_ID) {
      const job = await SELECT.one.from(JobPostings).columns('ID', 'watch_ID').where({ ID: req.data.jobPosting_ID });
      const watch = job ? await SELECT.one.from(Watches).columns('ID', 'createdBy').where({ ID: job.watch_ID }) : null;
      if (!job || !watch || watch.createdBy !== ownerId) {
        req.error(403, 'La vacante referenciada no pertenece al usuario autenticado.', 'jobPosting_ID');
      }
    }
  });

  srv.before('UPDATE', 'CareerRecommendations', async (req) => {
    const id = req.data && req.data.ID;
    if (!id) return;
    const owned = await assertOwnedRecommendation(req, id);
    if (!owned) return;

    const allowed = ['ID', 'status', 'userNote'];
    const invalid = Object.keys(req.data).filter((k) => !allowed.includes(k));
    if (invalid.length) {
      req.error(400, `Solo se puede modificar 'status' o 'userNote' en una recomendación (recibido: ${invalid.join(', ')}).`);
      return;
    }
    if (req.data.status && !VALID_REC_STATUSES.includes(req.data.status)) {
      req.error(400, 'Estado de recomendación inválido.', 'status');
    }
    if ('userNote' in req.data) {
      req.data.userNote = req.data.userNote === null || req.data.userNote === undefined
        ? null
        : (sanitizeSensitiveText(String(req.data.userNote)).text.slice(0, 1000) || null);
    }
  });

  srv.before('DELETE', 'CareerRecommendations', async (req) => {
    const key = req.params && req.params[0];
    const id = (typeof key === 'object' ? key.ID : key) || (req.data && req.data.ID);
    if (!id) return;
    await assertOwnedRecommendation(req, id);
  });

  // ── Función: Panel consolidado del Mentor ──────────────

  srv.on('myMentorDashboard', async (req) => {
    const ownerId = ownerOf(req);
    let context = await loadUserEmployabilityContext(ownerId);

    // Generar plan inicial automáticamente si aún no existe ninguna recomendación
    if (context.recommendations.length === 0) {
      const profile = context.profile || await ensureOwnedProfile(ownerId);
      context = { ...context, profile };
      const generated = await generateMentorRecommendations(context);
      if (generated.recommendations.length > 0) {
        await reconcileRecommendations(ownerId, profile, generated.recommendations, []);
        context = await loadUserEmployabilityContext(ownerId);
      }
    }

    const progress = computeCareerProgress(context);
    const recommendations = sortRecommendations(context.recommendations).map(hydrateRecommendation);

    return {
      progress,
      recommendations,
      llmProvider: getLlmConfig().provider,
      disclaimer: CAREER_SUPPORT_DISCLAIMER
    };
  });

  // ── Acción: Recalcular plan del Mentor con reconciliación ─

  srv.on('refreshMentorPlan', async (req) => {
    const ownerId = ownerOf(req);
    const profile = await ensureOwnedProfile(ownerId);
    const context = await loadUserEmployabilityContext(ownerId);
    context.profile = context.profile || profile;

    const generated = await generateMentorRecommendations(context, {
      llmOptions: {
        useLlmIfConfigured: true,
        allowExternalLlm: Boolean(profile.privacyConsentAt),
        hasPrivacyConsent: Boolean(profile.privacyConsentAt)
      }
    });

    const stats = await reconcileRecommendations(
      ownerId,
      profile,
      generated.recommendations,
      context.recommendations
    );

    const refreshedContext = await loadUserEmployabilityContext(ownerId);
    const progress = computeCareerProgress(refreshedContext);
    const recommendations = sortRecommendations(refreshedContext.recommendations).map(hydrateRecommendation);

    return {
      ...stats,
      progress,
      recommendations,
      disclaimer: CAREER_SUPPORT_DISCLAIMER
    };
  });

  // ── Acción: Actualizar estado y nota de una recomendación ─

  srv.on('updateRecommendation', async (req) => {
    const ownerId = ownerOf(req);
    const { recommendationId, status, userNote } = req.data || {};
    if (!recommendationId) {
      return req.reject(400, 'El identificador recommendationId es obligatorio.');
    }

    const owned = await assertOwnedRecommendation(req, recommendationId);
    if (!owned) return;

    const patch = {
      modifiedAt: new Date().toISOString(),
      modifiedBy: ownerId
    };

    if (status !== undefined && status !== null && String(status).trim() !== '') {
      const cleanStatus = String(status).trim().toUpperCase();
      if (!VALID_REC_STATUSES.includes(cleanStatus)) {
        return req.reject(400, `Estado inválido. Permitidos: ${VALID_REC_STATUSES.join(', ')}`);
      }
      patch.status = cleanStatus;
    }

    if (userNote !== undefined) {
      patch.userNote = userNote === null
        ? null
        : (sanitizeSensitiveText(String(userNote)).text.slice(0, 1000) || null);
    }

    await UPDATE(CareerRecommendations, recommendationId).set(patch);
    const updated = await SELECT.one.from(CareerRecommendations).where({ ID: recommendationId });
    return hydrateRecommendation(updated);
  });
}

module.exports = {
  registerMentorHandlers
};
