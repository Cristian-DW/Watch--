/**
 * Dominio de Hoja de Vida y Análisis frente a Vacantes (Iteración 3.4).
 *
 * Expone sobre `/api`:
 *  - CRUD multiusuario de `Resumes` (versionado, `isPrimary` único, calidad, retención `expiresAt`).
 *  - `ResumeAnalyses` acotado al propietario (`profile.ownerId = $user`).
 *  - `myResumes()`, `generateResumeFromProfile(title)` y `analyzeResumeForJob(resumeId, jobPostingId)`.
 */
const cds = require('@sap/cds');
const { findForbiddenSensitiveKeys } = require('../ai/guardrails');
const {
  evaluateResumeQuality,
  buildStructuredResumeText,
  analyzeResumeAgainstJob
} = require('./resume-analyzer');

const VALID_RESUME_FORMATS = ['STRUCTURED', 'PLAIN_TEXT', 'MARKDOWN'];

function parseJsonSafe(raw, fallback = []) {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function computeExpiresAt(retentionDays) {
  const days = Math.max(30, Math.min(365, Number(retentionDays) || 180));
  return new Date(Date.now() + days * 86400000).toISOString();
}

function registerResumeHandlers(srv, { ownerOf }) {
  const {
    CandidateProfiles,
    ProfileExperiences,
    ProfileEducations,
    ProfileSkills,
    Resumes,
    ResumeAnalyses,
    JobPostings,
    Watches
  } = cds.entities('watch');

  async function findOwnedProfile(ownerId) {
    return SELECT.one.from(CandidateProfiles).where({ ownerId });
  }

  async function ensureOwnedProfile(req, explicitProfileId) {
    const ownerId = ownerOf(req);
    if (explicitProfileId) {
      const target = await SELECT.one.from(CandidateProfiles).where({ ID: explicitProfileId });
      if (!target) {
        req.reject(404, 'Perfil profesional no encontrado.');
        return null;
      }
      if (target.ownerId !== ownerId && target.createdBy !== ownerId) {
        req.reject(403, 'El perfil profesional indicado no pertenece al usuario autenticado.');
        return null;
      }
      return target;
    }

    const existing = await findOwnedProfile(ownerId);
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

  async function assertOwnedResume(req, resumeId) {
    const ownerId = ownerOf(req);
    const resume = await SELECT.one.from(Resumes).where({ ID: resumeId });
    if (!resume) {
      req.reject(404, 'Hoja de vida no encontrada.');
      return null;
    }
    const profile = await SELECT.one.from(CandidateProfiles).where({ ID: resume.profile_ID });
    if (!profile || (profile.ownerId !== ownerId && profile.createdBy !== ownerId)) {
      req.reject(403, 'No tienes permisos para acceder o modificar esta hoja de vida.');
      return null;
    }
    return { resume, profile };
  }

  function rejectForbiddenFields(req, payload) {
    const forbidden = findForbiddenSensitiveKeys(payload);
    if (forbidden.length) {
      req.reject(400, `Campos sensibles no permitidos por privacidad (ADR-005): ${forbidden.join(', ')}`);
      return true;
    }
    return false;
  }

  // ── CRUD de Resumes ─────────────────────────────────────

  srv.before('CREATE', 'Resumes', async (req) => {
    if (rejectForbiddenFields(req, req.data)) return;

    const ownerId = ownerOf(req);
    const profile = await ensureOwnedProfile(req, req.data.profile_ID);
    if (!profile) return;

    const title = String(req.data.title || '').trim();
    if (!title) {
      return req.error(400, 'El título de la hoja de vida es obligatorio.', 'title');
    }

    const rawText = String(req.data.rawText || '').trim();
    if (rawText.length < 20) {
      return req.error(400, 'El contenido de la hoja de vida debe tener al menos 20 caracteres.', 'rawText');
    }

    const sourceFormat = req.data.sourceFormat || 'PLAIN_TEXT';
    if (!VALID_RESUME_FORMATS.includes(sourceFormat)) {
      return req.error(400, `Formato inválido: ${sourceFormat}. Valores permitidos: ${VALID_RESUME_FORMATS.join(', ')}`, 'sourceFormat');
    }

    const siblings = await SELECT.from(Resumes)
      .columns('ID', 'version', 'isPrimary')
      .where({ profile_ID: profile.ID });
    const maxVersion = siblings.reduce((m, s) => Math.max(m, Number(s.version) || 0), 0);
    const wantPrimary = siblings.length === 0 || Boolean(req.data.isPrimary);

    if (wantPrimary && siblings.length > 0) {
      await UPDATE(Resumes).set({ isPrimary: false }).where({ profile_ID: profile.ID });
    }

    const evalRes = evaluateResumeQuality(rawText);

    req.data.profile_ID = profile.ID;
    req.data.title = title.slice(0, 200);
    req.data.sourceFormat = sourceFormat;
    req.data.rawText = rawText;
    req.data.version = maxVersion + 1;
    req.data.isPrimary = wantPrimary;
    req.data.qualityScore = evalRes.qualityScore;
    req.data.extractedSkillsJson = evalRes.extractedSkillsJson;
    req.data.expiresAt = computeExpiresAt(profile.retentionDays);
    req.data.createdBy = ownerId;
    req.data.modifiedBy = ownerId;
  });

  srv.before('UPDATE', 'Resumes', async (req) => {
    if (rejectForbiddenFields(req, req.data)) return;

    const owned = await assertOwnedResume(req, req.data.ID);
    if (!owned) return;
    const { resume, profile } = owned;

    if ('profile_ID' in req.data && req.data.profile_ID !== resume.profile_ID) {
      return req.error(400, 'No se puede reasignar una hoja de vida a otro perfil.');
    }
    if ('version' in req.data && Number(req.data.version) !== Number(resume.version)) {
      return req.error(400, 'El número de versión de una hoja de vida no puede modificarse.');
    }

    if ('title' in req.data) {
      const title = String(req.data.title || '').trim();
      if (!title) return req.error(400, 'El título de la hoja de vida es obligatorio.', 'title');
      req.data.title = title.slice(0, 200);
    }

    if ('sourceFormat' in req.data && req.data.sourceFormat && !VALID_RESUME_FORMATS.includes(req.data.sourceFormat)) {
      return req.error(400, `Formato inválido: ${req.data.sourceFormat}.`, 'sourceFormat');
    }

    if ('rawText' in req.data) {
      const rawText = String(req.data.rawText || '').trim();
      if (rawText.length < 20) {
        return req.error(400, 'El contenido de la hoja de vida debe tener al menos 20 caracteres.', 'rawText');
      }
      const evalRes = evaluateResumeQuality(rawText);
      req.data.rawText = rawText;
      req.data.qualityScore = evalRes.qualityScore;
      req.data.extractedSkillsJson = evalRes.extractedSkillsJson;
      req.data.expiresAt = computeExpiresAt(profile.retentionDays);
    }

    if (req.data.isPrimary === true) {
      await UPDATE(Resumes).set({ isPrimary: false }).where({ profile_ID: profile.ID, ID: { '!=': resume.ID } });
    }
  });

  srv.before('DELETE', 'Resumes', async (req) => {
    const owned = await assertOwnedResume(req, req.data.ID);
    if (!owned) return;
    req._deletedResumeMeta = {
      id: owned.resume.ID,
      profileId: owned.resume.profile_ID,
      wasPrimary: Boolean(owned.resume.isPrimary)
    };
    await DELETE.from(ResumeAnalyses).where({ resume_ID: owned.resume.ID });
  });

  srv.after('DELETE', 'Resumes', async (_, req) => {
    const meta = req._deletedResumeMeta;
    if (!meta || !meta.wasPrimary) return;
    const remaining = await SELECT.from(Resumes)
      .columns('ID')
      .where({ profile_ID: meta.profileId })
      .orderBy('version desc')
      .limit(1);
    if (remaining && remaining[0]) {
      await UPDATE(Resumes, remaining[0].ID).set({ isPrimary: true });
    }
  });

  srv.on('setAsPrimary', 'Resumes', async (req) => {
    const key = req.params[0];
    const id = typeof key === 'object' ? key.ID : key;
    const owned = await assertOwnedResume(req, id);
    if (!owned) return null;

    await UPDATE(Resumes).set({ isPrimary: false }).where({ profile_ID: owned.profile.ID });
    await UPDATE(Resumes, id).set({ isPrimary: true, modifiedBy: ownerOf(req) });
    return SELECT.one.from(Resumes).where({ ID: id });
  });

  srv.before('DELETE', 'ResumeAnalyses', async (req) => {
    const ownerId = ownerOf(req);
    const analysis = await SELECT.one.from(ResumeAnalyses).where({ ID: req.data.ID });
    if (!analysis) return req.reject(404, 'Análisis no encontrado.');
    const profile = await SELECT.one.from(CandidateProfiles).where({ ID: analysis.profile_ID });
    if (!profile || (profile.ownerId !== ownerId && profile.createdBy !== ownerId)) {
      return req.reject(403, 'No tienes permisos para eliminar este análisis.');
    }
  });

  // ── Acciones y funciones de dominio CV ──────────────────

  srv.on('myResumes', async (req) => {
    const ownerId = ownerOf(req);
    const profile = await findOwnedProfile(ownerId);
    const { CAREER_SUPPORT_DISCLAIMER } = require('../ai/guardrails');

    if (!profile) {
      return {
        hasProfile: false,
        hasPrivacyConsent: false,
        retentionDays: 180,
        resumes: [],
        recentAnalyses: [],
        disclaimer: CAREER_SUPPORT_DISCLAIMER
      };
    }

    const [resumeRows, analysisRows] = await Promise.all([
      SELECT.from(Resumes).where({ profile_ID: profile.ID }).orderBy('isPrimary desc', 'version desc'),
      SELECT.from(ResumeAnalyses).where({ profile_ID: profile.ID }).orderBy('createdAt desc').limit(15)
    ]);

    const resumeById = new Map(resumeRows.map((r) => [r.ID, r]));
    const jobIds = [...new Set(analysisRows.map((a) => a.jobPosting_ID).filter(Boolean))];
    const jobs = jobIds.length
      ? await SELECT.from(JobPostings).columns('ID', 'title', 'company').where({ ID: { in: jobIds } })
      : [];
    const jobById = new Map(jobs.map((j) => [j.ID, j]));

    const resumes = resumeRows.map((r) => {
      const evalRes = evaluateResumeQuality(r.rawText || '');
      return {
        ID: r.ID,
        profile_ID: r.profile_ID,
        title: r.title,
        version: r.version,
        isPrimary: Boolean(r.isPrimary),
        sourceFormat: r.sourceFormat,
        rawText: r.rawText,
        qualityScore: r.qualityScore ?? evalRes.qualityScore,
        extractedSkillsJson: r.extractedSkillsJson || evalRes.extractedSkillsJson,
        privacyWarnings: evalRes.privacyWarnings,
        expiresAt: r.expiresAt,
        createdAt: r.createdAt,
        modifiedAt: r.modifiedAt
      };
    });

    const recentAnalyses = analysisRows.map((a) => {
      const job = jobById.get(a.jobPosting_ID) || {};
      const res = resumeById.get(a.resume_ID) || {};
      return {
        ID: a.ID,
        resume_ID: a.resume_ID,
        resumeTitle: res.title || 'CV eliminado',
        jobPosting_ID: a.jobPosting_ID,
        jobTitle: job.title || 'Vacante',
        jobCompany: job.company || '',
        overallFitScore: a.overallFitScore,
        skillCoveragePct: a.skillCoveragePct,
        matchedSkills: parseJsonSafe(a.matchedSkillsJson, []),
        missingSkills: parseJsonSafe(a.missingSkillsJson, []),
        keywordGaps: parseJsonSafe(a.keywordGapsJson, []),
        suggestions: parseJsonSafe(a.suggestionsJson, []),
        explanation: a.explanation,
        aiMode: a.aiMode,
        sourceTrace: a.sourceTrace,
        disclaimer: a.disclaimer || CAREER_SUPPORT_DISCLAIMER,
        createdAt: a.createdAt
      };
    });

    return {
      hasProfile: true,
      hasPrivacyConsent: Boolean(profile.privacyConsentAt),
      retentionDays: profile.retentionDays || 180,
      resumes,
      recentAnalyses,
      disclaimer: CAREER_SUPPORT_DISCLAIMER
    };
  });

  srv.on('generateResumeFromProfile', async (req) => {
    const ownerId = ownerOf(req);
    const profile = await findOwnedProfile(ownerId);
    if (!profile) {
      return req.reject(400, 'Primero guarda información básica en Mi Perfil para poder generar tu hoja de vida.');
    }

    const [skills, experiences, educations, siblings] = await Promise.all([
      SELECT.from(ProfileSkills).where({ profile_ID: profile.ID }),
      SELECT.from(ProfileExperiences).where({ profile_ID: profile.ID }).orderBy('isCurrent desc', 'startDate desc'),
      SELECT.from(ProfileEducations).where({ profile_ID: profile.ID }).orderBy('endYear desc'),
      SELECT.from(Resumes).columns('ID', 'version').where({ profile_ID: profile.ID })
    ]);

    const hasUsableContent = Boolean(
      String(profile.headline || '').trim()
      || String(profile.summary || '').trim()
      || skills.length
      || experiences.length
      || educations.length
    );
    if (!hasUsableContent) {
      return req.reject(400, 'Agrega titular, resumen, habilidades o experiencia en tu perfil antes de generar el CV.');
    }

    const nextVersion = siblings.reduce((m, s) => Math.max(m, Number(s.version) || 0), 0) + 1;
    const rawTitle = req.data && req.data.title ? String(req.data.title).trim() : '';
    const title = (rawTitle || `Hoja de Vida desde Perfil v${nextVersion}`).slice(0, 200);
    const rawText = buildStructuredResumeText({ profile, experiences, educations, skills });
    const evalRes = evaluateResumeQuality(rawText);
    const now = new Date().toISOString();
    const expiresAt = computeExpiresAt(profile.retentionDays);

    if (siblings.length > 0) {
      await UPDATE(Resumes).set({ isPrimary: false }).where({ profile_ID: profile.ID });
    }

    const newId = cds.utils.uuid();
    await INSERT.into(Resumes).entries({
      ID: newId,
      profile_ID: profile.ID,
      title,
      version: nextVersion,
      isPrimary: true,
      sourceFormat: 'STRUCTURED',
      rawText,
      extractedSkillsJson: evalRes.extractedSkillsJson,
      qualityScore: evalRes.qualityScore,
      expiresAt,
      createdAt: now,
      modifiedAt: now,
      createdBy: ownerId,
      modifiedBy: ownerId
    });

    const created = await SELECT.one.from(Resumes).where({ ID: newId });
    return {
      resume: {
        ...created,
        isPrimary: Boolean(created.isPrimary),
        privacyWarnings: evalRes.privacyWarnings
      },
      qualityScore: evalRes.qualityScore,
      privacyWarnings: evalRes.privacyWarnings
    };
  });

  srv.on('analyzeResumeForJob', async (req) => {
    const ownerId = ownerOf(req);
    const { resumeId, jobPostingId } = req.data || {};
    if (!jobPostingId) {
      return req.reject(400, 'El identificador de la vacante (jobPostingId) es obligatorio.');
    }

    const jobPosting = await SELECT.one.from(JobPostings).where({ ID: jobPostingId });
    if (!jobPosting) {
      return req.reject(404, 'Vacante no encontrada.');
    }
    const watch = await SELECT.one.from(Watches).columns('ID', 'createdBy').where({ ID: jobPosting.watch_ID });
    if (!watch || watch.createdBy !== ownerId) {
      return req.reject(403, 'No tienes permisos para analizar vacantes de otro usuario.');
    }

    let resume = null;
    let profile = null;

    if (resumeId) {
      const owned = await assertOwnedResume(req, resumeId);
      if (!owned) return null;
      resume = owned.resume;
      profile = owned.profile;
    } else {
      profile = await findOwnedProfile(ownerId);
      if (profile) {
        const candidates = await SELECT.from(Resumes)
          .where({ profile_ID: profile.ID })
          .orderBy('isPrimary desc', 'version desc')
          .limit(1);
        resume = candidates && candidates[0];
      }
      if (!resume) {
        return req.reject(400, 'Aún no tienes una hoja de vida registrada. Crea o genera una desde Mi Perfil.');
      }
    }

    const profileSkills = profile
      ? await SELECT.from(ProfileSkills).where({ profile_ID: profile.ID })
      : [];

    const analysis = await analyzeResumeAgainstJob({
      resume,
      jobPosting,
      profile,
      profileSkills
    });

    const analysisId = cds.utils.uuid();
    const now = new Date().toISOString();

    await INSERT.into(ResumeAnalyses).entries({
      ID: analysisId,
      profile_ID: profile.ID,
      resume_ID: resume.ID,
      jobPosting_ID: jobPosting.ID,
      overallFitScore: analysis.overallFitScore,
      skillCoveragePct: analysis.skillCoveragePct,
      matchedSkillsJson: JSON.stringify(analysis.matchedSkills),
      missingSkillsJson: JSON.stringify(analysis.missingSkills),
      keywordGapsJson: JSON.stringify(analysis.keywordGaps),
      suggestionsJson: JSON.stringify(analysis.suggestions),
      explanation: analysis.explanation,
      aiMode: analysis.aiMode,
      sourceTrace: analysis.sourceTrace,
      disclaimer: analysis.disclaimer,
      createdAt: now,
      modifiedAt: now,
      createdBy: ownerId,
      modifiedBy: ownerId
    });

    return {
      analysisId,
      resumeId: resume.ID,
      resumeTitle: resume.title,
      jobPostingId: jobPosting.ID,
      jobTitle: jobPosting.title,
      jobCompany: jobPosting.company || '',
      overallFitScore: analysis.overallFitScore,
      skillCoveragePct: analysis.skillCoveragePct,
      qualityScore: analysis.qualityScore,
      semanticSimilarity: analysis.semanticSimilarity,
      semanticBackend: analysis.semanticBackend,
      matchedSkills: analysis.matchedSkills,
      missingInProfile: analysis.missingInProfile,
      realGaps: analysis.realGaps,
      missingSkillsDetailed: analysis.missingSkillsDetailed,
      keywordGaps: analysis.keywordGaps,
      suggestions: analysis.suggestions,
      privacyWarnings: analysis.privacyWarnings,
      explanation: analysis.explanation,
      aiMode: analysis.aiMode,
      sourceTrace: analysis.sourceTrace,
      disclaimer: analysis.disclaimer
    };
  });
}

module.exports = {
  registerResumeHandlers,
  VALID_RESUME_FORMATS,
  computeExpiresAt
};
