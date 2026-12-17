/**
 * Dominio de Hoja de Vida y Análisis frente a Vacantes (Iteración 3.4).
 *
 * Expone sobre `/api`:
 *  - CRUD multiusuario de `Resumes` (versionado, `isPrimary` único, calidad, retención `expiresAt`).
 *  - `ResumeAnalyses` acotado al propietario (`profile.ownerId = $user`).
 *  - `myResumes()`, `generateResumeFromProfile(title)` y `analyzeResumeForJob(resumeId, jobPostingId)`.
 */
const path = require('path');
const cds = require('@sap/cds');
const {
  CAREER_SUPPORT_DISCLAIMER,
  findForbiddenSensitiveKeys,
  sanitizeSensitiveText
} = require('../ai/guardrails');
const { normalizeSkill, findCanonicalSkill } = require('../ai/skills-taxonomy');
const { normalize } = require('../monitoring/matching');
const {
  computeProfileCompleteness,
  VALID_SENIORITIES,
  VALID_WORK_MODES,
  VALID_SKILL_CATEGORIES,
  VALID_SKILL_LEVELS,
  VALID_JOB_SECTORS
} = require('../profile/profile-service');
const {
  evaluateResumeQuality,
  buildStructuredResumeText,
  analyzeResumeAgainstJob,
  generateGeneralResumeRecommendations
} = require('./resume-analyzer');
const {
  extractTextFromUpload,
  parseResumeToProfile
} = require('./resume-parser');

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

    const profLangs = parseJsonSafe(profile.languagesJson, []);
    const profCerts = parseJsonSafe(profile.certificationsJson, []);

    const resumes = resumeRows.map((r) => {
      const evalRes = evaluateResumeQuality(r.rawText || '');
      const recRes = generateGeneralResumeRecommendations({
        rawText: r.rawText || '',
        qualityReport: evalRes,
        parsedProfile: { profile, languages: profLangs, certifications: profCerts }
      });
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
        generalRecommendations: recRes.recommendations,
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

  // ── Extracción y autocompletado CV -> Perfil (3.4b) ──────

  srv.on('parseUploadedResume', async (req) => {
    const { fileName, mimeType, contentBase64, rawText } = req.data || {};
    let extracted;
    try {
      extracted = await extractTextFromUpload({ fileName, mimeType, contentBase64, rawText });
    } catch (err) {
      return req.reject(err.status || 400, err.message);
    }

    const parsed = parseResumeToProfile(extracted.rawText);
    const evalRes = evaluateResumeQuality(extracted.rawText);
    const recRes = generateGeneralResumeRecommendations({
      rawText: extracted.rawText,
      qualityReport: evalRes,
      parsedProfile: {
        ...parsed,
        languages: parsed.profile.languages,
        certifications: parsed.profile.certifications
      }
    });

    const baseFileTitle = extracted.fileName
      ? path.basename(extracted.fileName, path.extname(extracted.fileName)).trim()
      : '';
    const suggestedTitle = (baseFileTitle || parsed.profile.headline || 'Hoja de Vida Importada').slice(0, 200);

    return {
      suggestedTitle,
      sourceFormat: extracted.sourceFormat,
      rawText: extracted.rawText,
      qualityScore: evalRes.qualityScore,
      qualitySummary: {
        wordCount: evalRes.wordCount,
        sections: { score: evalRes.breakdown.sections.score, max: evalRes.breakdown.sections.max },
        actionVerbs: { score: evalRes.breakdown.actionVerbs.score, max: evalRes.breakdown.actionVerbs.max },
        quantifiableMetrics: { score: evalRes.breakdown.quantifiableMetrics.score, max: evalRes.breakdown.quantifiableMetrics.max },
        clarity: { score: evalRes.breakdown.clarity.score, max: evalRes.breakdown.clarity.max }
      },
      profile: parsed.profile,
      experiences: parsed.experiences,
      educations: parsed.educations,
      skills: parsed.skills,
      privacyWarnings: evalRes.privacyWarnings,
      recommendations: recRes.recommendations,
      disclaimer: CAREER_SUPPORT_DISCLAIMER
    };
  });

  srv.on('applyResumeToProfile', async (req) => {
    const ownerId = ownerOf(req);
    const payload = req.data || {};
    const mergeMode = String(payload.mergeMode || 'MERGE').trim().toUpperCase();
    if (!['MERGE', 'REPLACE'].includes(mergeMode)) {
      return req.reject(400, `Modo de aplicación inválido (${mergeMode}). Usa MERGE o REPLACE.`);
    }

    const rawText = String(payload.rawText || '').trim();
    if (rawText.length < 20) {
      return req.reject(400, 'El contenido de la hoja de vida debe tener al menos 20 caracteres.');
    }

    const sourceFormat = payload.sourceFormat || 'PLAIN_TEXT';
    if (!VALID_RESUME_FORMATS.includes(sourceFormat)) {
      return req.reject(400, `Formato inválido: ${sourceFormat}.`);
    }

    let reviewed = null;
    if (payload.parsedProfileJson) {
      try {
        reviewed = typeof payload.parsedProfileJson === 'string'
          ? JSON.parse(payload.parsedProfileJson)
          : payload.parsedProfileJson;
      } catch {
        return req.reject(400, 'El JSON de vista previa del perfil (parsedProfileJson) es inválido.');
      }
    }

    const fallbackParsed = parseResumeToProfile(rawText);
    const pSrc = (reviewed && reviewed.profile) || fallbackParsed.profile;
    if (rejectForbiddenFields(req, pSrc)) return null;

    const cleanStr = (v, max) => {
      if (v === null || v === undefined) return null;
      const s = sanitizeSensitiveText(String(v)).text.trim();
      return s ? s.slice(0, max) : null;
    };

    const incomingProfile = {
      headline: cleanStr(pSrc.headline, 255),
      summary: cleanStr(pSrc.summary, 2000),
      targetRoles: cleanStr(pSrc.targetRoles, 500),
      targetSector: VALID_JOB_SECTORS.includes(pSrc.targetSector) ? pSrc.targetSector : null,
      seniority: VALID_SENIORITIES.includes(pSrc.seniority) ? pSrc.seniority : null,
      preferredWorkMode: VALID_WORK_MODES.includes(pSrc.preferredWorkMode) ? pSrc.preferredWorkMode : 'ANY',
      preferredLocations: cleanStr(pSrc.preferredLocations, 500),
      languages: Array.isArray(pSrc.languages)
        ? pSrc.languages.map((s) => cleanStr(s, 100)).filter(Boolean)
        : parseJsonSafe(pSrc.languagesJson, []).map((s) => cleanStr(s, 100)).filter(Boolean),
      certifications: Array.isArray(pSrc.certifications)
        ? pSrc.certifications.map((s) => cleanStr(s, 180)).filter(Boolean)
        : parseJsonSafe(pSrc.certificationsJson, []).map((s) => cleanStr(s, 180)).filter(Boolean)
    };

    const rawExps = Array.isArray(reviewed && reviewed.experiences) ? reviewed.experiences : fallbackParsed.experiences;
    const rawEdus = Array.isArray(reviewed && reviewed.educations) ? reviewed.educations : fallbackParsed.educations;
    const rawSkills = Array.isArray(reviewed && reviewed.skills) ? reviewed.skills : fallbackParsed.skills;

    const profile = await ensureOwnedProfile(req, null);
    if (!profile) return null;
    const now = new Date().toISOString();

    // 1. Actualizar CandidateProfiles respetando MERGE o REPLACE y conservando consentimiento/retención
    const mergeArray = (existingJson, added) => {
      const base = parseJsonSafe(existingJson, []);
      const seen = new Set(base.map((x) => normalize(x).trim()));
      const out = [...base];
      for (const item of added) {
        const key = normalize(item).trim();
        if (key && !seen.has(key)) {
          seen.add(key);
          out.push(item);
        }
      }
      return out.length ? JSON.stringify(out) : null;
    };

    const nextProfileFields = mergeMode === 'REPLACE'
      ? {
        headline: incomingProfile.headline,
        summary: incomingProfile.summary,
        targetRoles: incomingProfile.targetRoles,
        targetSector: incomingProfile.targetSector,
        seniority: incomingProfile.seniority,
        preferredWorkMode: incomingProfile.preferredWorkMode || 'ANY',
        preferredLocations: incomingProfile.preferredLocations,
        languagesJson: incomingProfile.languages.length ? JSON.stringify(incomingProfile.languages) : null,
        certificationsJson: incomingProfile.certifications.length ? JSON.stringify(incomingProfile.certifications) : null,
        modifiedAt: now,
        modifiedBy: ownerId
      }
      : {
        headline: profile.headline || incomingProfile.headline,
        summary: profile.summary || incomingProfile.summary,
        targetRoles: profile.targetRoles || incomingProfile.targetRoles,
        targetSector: profile.targetSector || incomingProfile.targetSector,
        seniority: profile.seniority || incomingProfile.seniority,
        preferredWorkMode: (profile.preferredWorkMode && profile.preferredWorkMode !== 'ANY')
          ? profile.preferredWorkMode
          : (incomingProfile.preferredWorkMode || 'ANY'),
        preferredLocations: profile.preferredLocations || incomingProfile.preferredLocations,
        languagesJson: mergeArray(profile.languagesJson, incomingProfile.languages),
        certificationsJson: mergeArray(profile.certificationsJson, incomingProfile.certifications),
        modifiedAt: now,
        modifiedBy: ownerId
      };

    await UPDATE(CandidateProfiles, profile.ID).set(nextProfileFields);
    await UPDATE(Watches).set({ profile_ID: profile.ID }).where({ createdBy: ownerId, profile_ID: null });

    // 2. Sincronizar colecciones hijas
    if (mergeMode === 'REPLACE') {
      await Promise.all([
        DELETE.from(ProfileExperiences).where({ profile_ID: profile.ID }),
        DELETE.from(ProfileEducations).where({ profile_ID: profile.ID }),
        DELETE.from(ProfileSkills).where({ profile_ID: profile.ID })
      ]);
    }

    const [curExps, curEdus, curSkills] = mergeMode === 'REPLACE'
      ? [[], [], []]
      : await Promise.all([
        SELECT.from(ProfileExperiences).where({ profile_ID: profile.ID }),
        SELECT.from(ProfileEducations).where({ profile_ID: profile.ID }),
        SELECT.from(ProfileSkills).where({ profile_ID: profile.ID })
      ]);

    const seenExpKeys = new Set(curExps.map((e) => `${normalize(e.roleTitle)}|${normalize(e.organization)}|${e.startDate || ''}`));
    const expsToInsert = [];
    for (const exp of rawExps || []) {
      const roleTitle = cleanStr(exp && exp.roleTitle, 200);
      if (!roleTitle) continue;
      const organization = cleanStr(exp && exp.organization, 200);
      const isCurrent = Boolean(exp && exp.isCurrent);
      const startDate = exp && exp.startDate ? String(exp.startDate).slice(0, 10) : null;
      let endDate = !isCurrent && exp && exp.endDate ? String(exp.endDate).slice(0, 10) : null;
      if (startDate && endDate && endDate < startDate) endDate = startDate;
      const key = `${normalize(roleTitle)}|${normalize(organization)}|${startDate || ''}`;
      if (seenExpKeys.has(key)) continue;
      seenExpKeys.add(key);
      expsToInsert.push({
        ID: cds.utils.uuid(),
        profile_ID: profile.ID,
        roleTitle,
        organization,
        sector: cleanStr(exp && exp.sector, 120) || incomingProfile.targetSector,
        startDate,
        endDate,
        isCurrent,
        responsibilities: cleanStr(exp && exp.responsibilities, 2000),
        achievements: cleanStr(exp && exp.achievements, 2000)
      });
    }
    if (expsToInsert.length) await INSERT.into(ProfileExperiences).entries(expsToInsert);

    const seenEduKeys = new Set(curEdus.map((e) => `${normalize(e.institution)}|${normalize(e.degree)}`));
    const edusToInsert = [];
    for (const edu of rawEdus || []) {
      const institution = cleanStr(edu && edu.institution, 200);
      if (!institution) continue;
      const degree = cleanStr(edu && edu.degree, 200);
      const key = `${normalize(institution)}|${normalize(degree)}`;
      if (seenEduKeys.has(key)) continue;
      seenEduKeys.add(key);
      const startYear = edu && edu.startYear ? Number(edu.startYear) : null;
      let endYear = edu && edu.endYear ? Number(edu.endYear) : null;
      if (startYear && endYear && endYear < startYear) endYear = startYear;
      edusToInsert.push({
        ID: cds.utils.uuid(),
        profile_ID: profile.ID,
        institution,
        degree,
        fieldOfStudy: cleanStr(edu && edu.fieldOfStudy, 200),
        startYear,
        endYear
      });
    }
    if (edusToInsert.length) await INSERT.into(ProfileEducations).entries(edusToInsert);

    const seenSkillNorm = new Set(curSkills.map((s) => s.normalizedName || normalizeSkill(s.name)));
    const skillsToInsert = [];
    let skillsSkipped = 0;
    for (const sk of rawSkills || []) {
      const rawName = typeof sk === 'string' ? sk : (sk && sk.name);
      const name = cleanStr(rawName, 120);
      if (!name) continue;
      const canonical = findCanonicalSkill(name);
      const normalizedName = (canonical && canonical.normalizedName) || normalizeSkill(name);
      if (!normalizedName || seenSkillNorm.has(normalizedName)) {
        skillsSkipped++;
        continue;
      }
      seenSkillNorm.add(normalizedName);
      const cat = (sk && VALID_SKILL_CATEGORIES.includes(sk.category) ? sk.category : null)
        || (canonical && canonical.category)
        || 'TECHNICAL';
      const level = sk && VALID_SKILL_LEVELS.includes(sk.level) ? sk.level : 'INTERMEDIATE';
      const years = sk && sk.years !== null && sk.years !== undefined && Number(sk.years) >= 0
        ? Number(Number(sk.years).toFixed(1))
        : null;
      skillsToInsert.push({
        ID: cds.utils.uuid(),
        profile_ID: profile.ID,
        name: (canonical && canonical.name) || name,
        normalizedName,
        category: cat,
        level,
        years
      });
    }
    if (skillsToInsert.length) await INSERT.into(ProfileSkills).entries(skillsToInsert);

    // 3. Guardar nueva versión de CV en Resumes
    const siblings = await SELECT.from(Resumes).columns('ID', 'version').where({ profile_ID: profile.ID });
    const nextVersion = siblings.reduce((m, s) => Math.max(m, Number(s.version) || 0), 0) + 1;
    const makePrimary = payload.setAsPrimary !== false || siblings.length === 0;
    if (makePrimary && siblings.length > 0) {
      await UPDATE(Resumes).set({ isPrimary: false }).where({ profile_ID: profile.ID });
    }

    const evalRes = evaluateResumeQuality(rawText);
    const resumeTitle = (cleanStr(payload.title, 200) || incomingProfile.headline || `Hoja de Vida v${nextVersion}`).slice(0, 200);
    const expiresAt = computeExpiresAt(profile.retentionDays);
    const resumeId = cds.utils.uuid();

    await INSERT.into(Resumes).entries({
      ID: resumeId,
      profile_ID: profile.ID,
      title: resumeTitle,
      version: nextVersion,
      isPrimary: makePrimary,
      sourceFormat,
      rawText,
      extractedSkillsJson: evalRes.extractedSkillsJson,
      qualityScore: evalRes.qualityScore,
      expiresAt,
      createdAt: now,
      modifiedAt: now,
      createdBy: ownerId,
      modifiedBy: ownerId
    });

    // 4. Recalcular completitud y recomendaciones actualizadas
    const [updatedProfile, allExps, allEdus, allSkills, savedResume] = await Promise.all([
      SELECT.one.from(CandidateProfiles).where({ ID: profile.ID }),
      SELECT.from(ProfileExperiences).where({ profile_ID: profile.ID }),
      SELECT.from(ProfileEducations).where({ profile_ID: profile.ID }),
      SELECT.from(ProfileSkills).where({ profile_ID: profile.ID }),
      SELECT.one.from(Resumes).where({ ID: resumeId })
    ]);

    const completeness = computeProfileCompleteness(updatedProfile, {
      experiences: allExps,
      educations: allEdus,
      skills: allSkills
    });
    const recRes = generateGeneralResumeRecommendations({
      rawText,
      qualityReport: evalRes,
      parsedProfile: {
        profile: updatedProfile,
        experiences: allExps,
        educations: allEdus,
        languages: parseJsonSafe(updatedProfile.languagesJson, []),
        certifications: parseJsonSafe(updatedProfile.certificationsJson, [])
      }
    });

    return {
      profile: updatedProfile,
      resume: {
        ...savedResume,
        isPrimary: Boolean(savedResume.isPrimary),
        privacyWarnings: evalRes.privacyWarnings,
        generalRecommendations: recRes.recommendations
      },
      completeness,
      stats: {
        mergeMode,
        experiencesAdded: expsToInsert.length,
        educationsAdded: edusToInsert.length,
        skillsAdded: skillsToInsert.length,
        skillsSkipped
      },
      privacyWarnings: evalRes.privacyWarnings,
      recommendations: recRes.recommendations,
      disclaimer: CAREER_SUPPORT_DISCLAIMER
    };
  });
}

module.exports = {
  registerResumeHandlers,
  VALID_RESUME_FORMATS,
  computeExpiresAt
};
