/**
 * Dominio de Perfil Profesional, Preferencias y Privacidad (Iteración 3.1).
 *
 * Implementa sobre el servicio único `/api`:
 *  - CRUD multiusuario estricto (`ownerId = req.user.id` / `createdBy = $user`), 1 perfil por usuario.
 *  - Normalización y anti-duplicado de habilidades (`ProfileSkills.normalizedName`).
 *  - Resumen de completitud y estado de arranque en frío (`QUERY_ONLY | PARTIAL_PROFILE | FULL_PROFILE`).
 *  - Consentimiento informado (Ley 1581 de 2012), retención (30-365 días), exclusión de atributos
 *    sensibles (`guardrails.js`) y borrado integral bajo demanda desvinculando `Watches.profile_ID`.
 */
const cds = require('@sap/cds');
const catalog = require('../monitoring/catalog');
const {
  CAREER_SUPPORT_DISCLAIMER,
  findForbiddenSensitiveKeys,
  sanitizeSensitiveText
} = require('../ai/guardrails');

const VALID_SENIORITIES = ['INTERN', 'JUNIOR', 'MID', 'SENIOR', 'LEAD', 'EXECUTIVE'];
const VALID_WORK_MODES = ['ANY', 'REMOTE', 'HYBRID', 'ONSITE'];
const VALID_SKILL_CATEGORIES = ['TECHNICAL', 'DOMAIN', 'TOOL', 'SOFT', 'LANGUAGE'];
const VALID_SKILL_LEVELS = ['BASIC', 'INTERMEDIATE', 'ADVANCED', 'EXPERT'];
const VALID_JOB_SECTORS = catalog.CATEGORIES
  .filter((c) => c.kind === 'JOB' || c.kind === 'ALL')
  .map((c) => c.code);

const MIN_RETENTION_DAYS = 30;
const MAX_RETENTION_DAYS = 365;
const DEFAULT_RETENTION_DAYS = 180;

/**
 * Normaliza el nombre de una habilidad (minúsculas, sin tildes ni espacios extra).
 */
function normalizeSkillName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Calcula la completitud del perfil (0-100) y el modo de arranque en frío (ADR-004 Tabla 2).
 */
function computeProfileCompleteness(profile, { experiences = [], educations = [], skills = [] } = {}) {
  if (!profile) {
    return {
      completenessPct: 0,
      coldStartMode: 'QUERY_ONLY',
      missingSections: [
        'headline', 'summary', 'targetRoles', 'targetSector', 'seniority',
        'preferredLocations', 'skills', 'experiences', 'educations', 'privacyConsent'
      ],
      experienceCount: 0,
      educationCount: 0,
      skillCount: 0
    };
  }

  let score = 0;
  const missingSections = [];

  if (String(profile.headline || '').trim().length >= 5) score += 10;
  else missingSections.push('headline');

  if (String(profile.summary || '').trim().length >= 20) score += 10;
  else missingSections.push('summary');

  if (String(profile.targetRoles || '').trim().length >= 2) score += 5;
  else missingSections.push('targetRoles');

  if (profile.targetSector) score += 5;
  else missingSections.push('targetSector');

  if (profile.seniority) score += 5;
  else missingSections.push('seniority');

  if (String(profile.preferredLocations || '').trim().length >= 2 || profile.preferredWorkMode === 'REMOTE') {
    score += 5;
  } else {
    missingSections.push('preferredLocations');
  }

  if (skills.length >= 3) score += 25;
  else if (skills.length >= 1) score += 15;
  if (skills.length === 0) missingSections.push('skills');

  if (experiences.length >= 1) score += 15;
  else missingSections.push('experiences');

  if (educations.length >= 1) score += 10;
  else missingSections.push('educations');

  if (profile.privacyConsentAt) score += 10;
  else missingSections.push('privacyConsent');

  let coldStartMode = 'QUERY_ONLY';
  const hasPartialSignals = Boolean(
    String(profile.headline || '').trim()
    || String(profile.summary || '').trim()
    || String(profile.targetRoles || '').trim()
    || profile.targetSector
    || String(profile.preferredLocations || '').trim()
    || experiences.length > 0
    || educations.length > 0
  );

  if (skills.length > 0) {
    coldStartMode = 'FULL_PROFILE';
  } else if (hasPartialSignals) {
    coldStartMode = 'PARTIAL_PROFILE';
  }

  return {
    completenessPct: Math.min(100, Math.max(0, score)),
    coldStartMode,
    missingSections,
    experienceCount: experiences.length,
    educationCount: educations.length,
    skillCount: skills.length
  };
}

function validateRetentionDays(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < MIN_RETENTION_DAYS || n > MAX_RETENTION_DAYS) {
    return `Los días de retención deben ser un entero entre ${MIN_RETENTION_DAYS} y ${MAX_RETENTION_DAYS}.`;
  }
  return null;
}

function validateOptionalJsonArray(value, fieldName) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) {
      return `El campo '${fieldName}' debe contener un arreglo JSON válido.`;
    }
    return null;
  } catch {
    return `El campo '${fieldName}' no contiene JSON válido.`;
  }
}

function trimNullable(val) {
  if (val === undefined) return undefined;
  if (val === null) return null;
  const trimmed = String(val).trim();
  return trimmed.length ? trimmed : null;
}

function sanitizeTextFields(data, fields) {
  for (const field of fields) {
    if (typeof data[field] === 'string') {
      const cleaned = sanitizeSensitiveText(data[field]).text;
      data[field] = cleaned.length ? cleaned : null;
    }
  }
}

function assertNoSensitiveKeys(req, data) {
  const forbidden = findForbiddenSensitiveKeys(data);
  if (forbidden.length) {
    req.error(
      400,
      `Atributo(s) sensible(s) no permitido(s) según política de privacidad (ADR-005): ${forbidden.join(', ')}.`
    );
  }
}

function registerProfileHandlers(srv, { ownerOf }) {
  const {
    CandidateProfiles,
    ProfileExperiences,
    ProfileEducations,
    ProfileSkills,
    Watches
  } = cds.entities('watch');

  async function findOwnedProfile(ownerId) {
    return SELECT.one.from(CandidateProfiles)
      .where({ ownerId })
      .orderBy('createdAt asc');
  }

  async function buildProfilePayload(ownerId) {
    const profile = await findOwnedProfile(ownerId);
    if (!profile) {
      return {
        exists: false,
        profile: null,
        experiences: [],
        educations: [],
        skills: [],
        completeness: computeProfileCompleteness(null),
        disclaimer: CAREER_SUPPORT_DISCLAIMER
      };
    }

    const [experiences, educations, skills] = await Promise.all([
      SELECT.from(ProfileExperiences).where({ profile_ID: profile.ID }).orderBy('isCurrent desc', 'startDate desc'),
      SELECT.from(ProfileEducations).where({ profile_ID: profile.ID }).orderBy('endYear desc', 'startYear desc'),
      SELECT.from(ProfileSkills).where({ profile_ID: profile.ID }).orderBy('name asc')
    ]);

    return {
      exists: true,
      profile: {
        ID: profile.ID,
        ownerId: profile.ownerId,
        headline: profile.headline || null,
        summary: profile.summary || null,
        targetRoles: profile.targetRoles || null,
        targetSector: profile.targetSector || null,
        seniority: profile.seniority || null,
        preferredWorkMode: profile.preferredWorkMode || 'ANY',
        preferredLocations: profile.preferredLocations || null,
        languagesJson: profile.languagesJson || null,
        certificationsJson: profile.certificationsJson || null,
        privacyConsentAt: profile.privacyConsentAt || null,
        retentionDays: profile.retentionDays ?? DEFAULT_RETENTION_DAYS,
        createdAt: profile.createdAt || null,
        modifiedAt: profile.modifiedAt || null
      },
      experiences,
      educations,
      skills,
      completeness: computeProfileCompleteness(profile, { experiences, educations, skills }),
      disclaimer: CAREER_SUPPORT_DISCLAIMER
    };
  }

  function validateProfileData(req, data) {
    assertNoSensitiveKeys(req, data);

    for (const k of ['headline', 'summary', 'targetRoles', 'preferredLocations', 'languagesJson', 'certificationsJson']) {
      if (k in data) data[k] = trimNullable(data[k]);
    }
    sanitizeTextFields(data, ['headline', 'summary', 'targetRoles', 'preferredLocations']);

    if (data.targetSector && !VALID_JOB_SECTORS.includes(data.targetSector)) {
      req.error(400, `Sector objetivo inválido para empleabilidad: ${data.targetSector}.`, 'targetSector');
    }
    if (data.seniority && !VALID_SENIORITIES.includes(data.seniority)) {
      req.error(400, `Nivel de experiencia inválido: ${data.seniority}.`, 'seniority');
    }
    if (data.preferredWorkMode && !VALID_WORK_MODES.includes(data.preferredWorkMode)) {
      req.error(400, `Modalidad de trabajo inválida: ${data.preferredWorkMode}.`, 'preferredWorkMode');
    }

    const retErr = validateRetentionDays(data.retentionDays);
    if (retErr) req.error(400, retErr, 'retentionDays');

    const langErr = validateOptionalJsonArray(data.languagesJson, 'languagesJson');
    if (langErr) req.error(400, langErr, 'languagesJson');

    const certErr = validateOptionalJsonArray(data.certificationsJson, 'certificationsJson');
    if (certErr) req.error(400, certErr, 'certificationsJson');
  }

  async function resolveOwnedProfileForChild(req, explicitProfileId) {
    const ownerId = ownerOf(req);
    if (explicitProfileId) {
      const profile = await SELECT.one.from(CandidateProfiles)
        .columns('ID', 'ownerId')
        .where({ ID: explicitProfileId });
      if (!profile || profile.ownerId !== ownerId) {
        return req.reject(404, 'Perfil profesional no encontrado.');
      }
      return profile;
    }
    const owned = await findOwnedProfile(ownerId);
    if (!owned) {
      return req.reject(400, 'Debes crear primero tu perfil profesional antes de agregar registros.');
    }
    return owned;
  }

  async function unlinkWatchesForProfile(profileId, ownerId) {
    const linked = await SELECT.from(Watches)
      .columns('ID')
      .where({ profile_ID: profileId, createdBy: ownerId });
    if (!linked.length) return 0;
    await UPDATE(Watches)
      .set({ profile_ID: null })
      .where({ profile_ID: profileId, createdBy: ownerId });
    return linked.length;
  }

  // ── CandidateProfiles CRUD ─────────────────────────────

  srv.before('CREATE', 'CandidateProfiles', async (req) => {
    const ownerId = ownerOf(req);
    const existing = await findOwnedProfile(ownerId);
    if (existing) {
      return req.reject(409, 'Ya existe un perfil profesional para este usuario.');
    }

    req.data.ownerId = ownerId;
    if (req.data.retentionDays === undefined || req.data.retentionDays === null) {
      req.data.retentionDays = DEFAULT_RETENTION_DAYS;
    }
    if (!req.data.preferredWorkMode) {
      req.data.preferredWorkMode = 'ANY';
    }
    validateProfileData(req, req.data);
  });

  srv.after('CREATE', 'CandidateProfiles', async (data, req) => {
    if (!data || !data.ID) return;
    const ownerId = data.ownerId || ownerOf(req);
    await UPDATE(Watches)
      .set({ profile_ID: data.ID })
      .where({ createdBy: ownerId, profile_ID: null });
  });

  srv.before('UPDATE', 'CandidateProfiles', async (req) => {
    const ownerId = ownerOf(req);
    const id = req.data.ID || (req.params[0] && (req.params[0].ID || req.params[0]));
    const current = await SELECT.one.from(CandidateProfiles).where({ ID: id, ownerId });
    if (!current) return req.reject(404, 'Perfil profesional no encontrado.');

    if ('ownerId' in req.data && req.data.ownerId !== ownerId) {
      return req.error(403, 'No está permitido cambiar el propietario del perfil.');
    }
    validateProfileData(req, req.data);
  });

  srv.before('DELETE', 'CandidateProfiles', async (req) => {
    const ownerId = ownerOf(req);
    const key = req.params[0];
    const id = (typeof key === 'object' ? key.ID : key) || req.data.ID;
    const current = await SELECT.one.from(CandidateProfiles).columns('ID', 'ownerId').where({ ID: id, ownerId });
    if (!current) return req.reject(404, 'Perfil profesional no encontrado.');
    await unlinkWatchesForProfile(current.ID, ownerId);
  });

  // ── ProfileExperiences CRUD ────────────────────────────

  srv.before('CREATE', 'ProfileExperiences', async (req) => {
    assertNoSensitiveKeys(req, req.data);
    const profile = await resolveOwnedProfileForChild(req, req.data.profile_ID);
    if (!profile) return;
    req.data.profile_ID = profile.ID;

    for (const k of ['roleTitle', 'organization', 'sector', 'responsibilities', 'achievements']) {
      if (k in req.data) req.data[k] = trimNullable(req.data[k]);
    }
    sanitizeTextFields(req.data, ['roleTitle', 'responsibilities', 'achievements']);

    if (!req.data.roleTitle || req.data.roleTitle.length < 2) {
      req.error(400, 'El cargo o rol de la experiencia es obligatorio (mínimo 2 caracteres).', 'roleTitle');
    }
    if (req.data.isCurrent) req.data.endDate = null;
    if (req.data.startDate && req.data.endDate && String(req.data.endDate) < String(req.data.startDate)) {
      req.error(400, 'La fecha de finalización no puede ser anterior a la fecha de inicio.', 'endDate');
    }
  });

  srv.before('UPDATE', 'ProfileExperiences', async (req) => {
    assertNoSensitiveKeys(req, req.data);
    const id = req.data.ID || (req.params[0] && (req.params[0].ID || req.params[0]));
    const current = await SELECT.one.from(ProfileExperiences).where({ ID: id });
    if (!current) return req.reject(404, 'Experiencia no encontrada.');
    const owned = await SELECT.one.from(CandidateProfiles).columns('ID').where({ ID: current.profile_ID, ownerId: ownerOf(req) });
    if (!owned) return req.reject(404, 'Experiencia no encontrada.');
    if ('profile_ID' in req.data && req.data.profile_ID !== current.profile_ID) {
      return req.error(403, 'No está permitido reasignar la experiencia a otro perfil.');
    }

    for (const k of ['roleTitle', 'organization', 'sector', 'responsibilities', 'achievements']) {
      if (k in req.data) req.data[k] = trimNullable(req.data[k]);
    }
    sanitizeTextFields(req.data, ['roleTitle', 'responsibilities', 'achievements']);

    const merged = { ...current, ...req.data };
    if (req.data.roleTitle !== undefined && (!merged.roleTitle || merged.roleTitle.length < 2)) {
      req.error(400, 'El cargo o rol de la experiencia es obligatorio (mínimo 2 caracteres).', 'roleTitle');
    }
    if (merged.isCurrent) req.data.endDate = null;
    else if (merged.startDate && merged.endDate && String(merged.endDate) < String(merged.startDate)) {
      req.error(400, 'La fecha de finalización no puede ser anterior a la fecha de inicio.', 'endDate');
    }
  });

  // ── ProfileEducations CRUD ─────────────────────────────

  srv.before('CREATE', 'ProfileEducations', async (req) => {
    assertNoSensitiveKeys(req, req.data);
    const profile = await resolveOwnedProfileForChild(req, req.data.profile_ID);
    if (!profile) return;
    req.data.profile_ID = profile.ID;

    for (const k of ['institution', 'degree', 'fieldOfStudy']) {
      if (k in req.data) req.data[k] = trimNullable(req.data[k]);
    }
    sanitizeTextFields(req.data, ['institution', 'degree', 'fieldOfStudy']);

    if (!req.data.institution || req.data.institution.length < 2) {
      req.error(400, 'La institución educativa es obligatoria (mínimo 2 caracteres).', 'institution');
    }
    validateEducationYears(req, req.data.startYear, req.data.endYear);
  });

  srv.before('UPDATE', 'ProfileEducations', async (req) => {
    assertNoSensitiveKeys(req, req.data);
    const id = req.data.ID || (req.params[0] && (req.params[0].ID || req.params[0]));
    const current = await SELECT.one.from(ProfileEducations).where({ ID: id });
    if (!current) return req.reject(404, 'Registro educativo no encontrado.');
    const owned = await SELECT.one.from(CandidateProfiles).columns('ID').where({ ID: current.profile_ID, ownerId: ownerOf(req) });
    if (!owned) return req.reject(404, 'Registro educativo no encontrado.');
    if ('profile_ID' in req.data && req.data.profile_ID !== current.profile_ID) {
      return req.error(403, 'No está permitido reasignar el registro educativo a otro perfil.');
    }

    for (const k of ['institution', 'degree', 'fieldOfStudy']) {
      if (k in req.data) req.data[k] = trimNullable(req.data[k]);
    }
    sanitizeTextFields(req.data, ['institution', 'degree', 'fieldOfStudy']);

    const merged = { ...current, ...req.data };
    if (req.data.institution !== undefined && (!merged.institution || merged.institution.length < 2)) {
      req.error(400, 'La institución educativa es obligatoria (mínimo 2 caracteres).', 'institution');
    }
    validateEducationYears(req, merged.startYear, merged.endYear);
  });

  function validateEducationYears(req, startYear, endYear) {
    if (startYear !== undefined && startYear !== null && startYear !== '') {
      const sy = Number(startYear);
      if (!Number.isInteger(sy) || sy < 1950 || sy > 2100) {
        req.error(400, 'El año de inicio debe estar entre 1950 y 2100.', 'startYear');
      }
    }
    if (endYear !== undefined && endYear !== null && endYear !== '') {
      const ey = Number(endYear);
      if (!Number.isInteger(ey) || ey < 1950 || ey > 2100) {
        req.error(400, 'El año de finalización debe estar entre 1950 y 2100.', 'endYear');
      }
    }
    if (startYear && endYear && Number(endYear) < Number(startYear)) {
      req.error(400, 'El año de finalización no puede ser menor al año de inicio.', 'endYear');
    }
  }

  // ── ProfileSkills CRUD ─────────────────────────────────

  srv.before('CREATE', 'ProfileSkills', async (req) => {
    assertNoSensitiveKeys(req, req.data);
    const profile = await resolveOwnedProfileForChild(req, req.data.profile_ID);
    if (!profile) return;
    req.data.profile_ID = profile.ID;

    req.data.name = trimNullable(req.data.name);
    if (!req.data.name) {
      return req.error(400, 'El nombre de la habilidad es obligatorio.', 'name');
    }

    const normalizedName = normalizeSkillName(req.data.name);
    if (!normalizedName) {
      return req.error(400, 'El nombre de la habilidad no es válido.', 'name');
    }
    req.data.normalizedName = normalizedName;

    const dup = await SELECT.one.from(ProfileSkills)
      .columns('ID')
      .where({ profile_ID: profile.ID, normalizedName });
    if (dup) {
      return req.reject(409, `La habilidad '${req.data.name}' ya existe en tu perfil.`);
    }

    validateSkillFields(req, req.data);
  });

  srv.before('UPDATE', 'ProfileSkills', async (req) => {
    assertNoSensitiveKeys(req, req.data);
    const id = req.data.ID || (req.params[0] && (req.params[0].ID || req.params[0]));
    const current = await SELECT.one.from(ProfileSkills).where({ ID: id });
    if (!current) return req.reject(404, 'Habilidad no encontrada.');
    const owned = await SELECT.one.from(CandidateProfiles).columns('ID').where({ ID: current.profile_ID, ownerId: ownerOf(req) });
    if (!owned) return req.reject(404, 'Habilidad no encontrada.');
    if ('profile_ID' in req.data && req.data.profile_ID !== current.profile_ID) {
      return req.error(403, 'No está permitido reasignar la habilidad a otro perfil.');
    }

    if ('name' in req.data) {
      req.data.name = trimNullable(req.data.name);
      if (!req.data.name) return req.error(400, 'El nombre de la habilidad es obligatorio.', 'name');
      const normalizedName = normalizeSkillName(req.data.name);
      if (!normalizedName) return req.error(400, 'El nombre de la habilidad no es válido.', 'name');
      req.data.normalizedName = normalizedName;

      const dup = await SELECT.one.from(ProfileSkills)
        .columns('ID')
        .where({ profile_ID: current.profile_ID, normalizedName, ID: { '!=': current.ID } });
      if (dup) {
        return req.reject(409, `La habilidad '${req.data.name}' ya existe en tu perfil.`);
      }
    }

    validateSkillFields(req, req.data);
  });

  function validateSkillFields(req, data) {
    if (data.category && !VALID_SKILL_CATEGORIES.includes(data.category)) {
      req.error(400, `Categoría de habilidad inválida: ${data.category}.`, 'category');
    }
    if (data.level && !VALID_SKILL_LEVELS.includes(data.level)) {
      req.error(400, `Nivel de habilidad inválido: ${data.level}.`, 'level');
    }
    if (data.years !== undefined && data.years !== null && data.years !== '') {
      const y = Number(data.years);
      if (!Number.isFinite(y) || y < 0 || y > 60) {
        req.error(400, 'Los años de experiencia en la habilidad deben estar entre 0 y 60.', 'years');
      }
    }
  }

  // ── Funciones y Acciones del Perfil ────────────────────

  srv.on('myProfile', async (req) => buildProfilePayload(ownerOf(req)));

  srv.on('initMyProfile', async (req) => {
    const ownerId = ownerOf(req);
    const input = { ...(req.data || {}) };
    assertNoSensitiveKeys(req, input);
    if (req.errors) return;

    const existing = await findOwnedProfile(ownerId);
    if (existing) {
      const updates = {};
      for (const field of ['headline', 'summary', 'targetRoles', 'targetSector', 'seniority', 'preferredWorkMode', 'preferredLocations', 'retentionDays']) {
        if (input[field] !== undefined) updates[field] = input[field];
      }
      if (input.acceptPrivacyConsent === true && !existing.privacyConsentAt) {
        updates.privacyConsentAt = new Date().toISOString();
      }
      if (Object.keys(updates).length) {
        validateProfileData(req, updates);
        if (req.errors) return;
        await UPDATE(CandidateProfiles, existing.ID).set(updates);
      }
      await UPDATE(Watches).set({ profile_ID: existing.ID }).where({ createdBy: ownerId, profile_ID: null });
      return buildProfilePayload(ownerId);
    }

    const payload = {
      ID: cds.utils.uuid(),
      ownerId,
      headline: input.headline,
      summary: input.summary,
      targetRoles: input.targetRoles,
      targetSector: input.targetSector || null,
      seniority: input.seniority || null,
      preferredWorkMode: input.preferredWorkMode || 'ANY',
      preferredLocations: input.preferredLocations,
      privacyConsentAt: input.acceptPrivacyConsent === true ? new Date().toISOString() : null,
      retentionDays: input.retentionDays ?? DEFAULT_RETENTION_DAYS,
      createdBy: ownerId,
      modifiedBy: ownerId
    };

    validateProfileData(req, payload);
    if (req.errors) return;

    await INSERT.into(CandidateProfiles).entries(payload);
    await UPDATE(Watches).set({ profile_ID: payload.ID }).where({ createdBy: ownerId, profile_ID: null });

    return buildProfilePayload(ownerId);
  });

  srv.on('updatePrivacyConsent', async (req) => {
    const ownerId = ownerOf(req);
    const { accepted, retentionDays } = req.data || {};

    if (accepted === false) {
      return req.reject(400, 'Para revocar el consentimiento y suprimir tus datos personales, utiliza la acción deleteMyProfileData.');
    }

    const retErr = validateRetentionDays(retentionDays);
    if (retErr) return req.reject(400, retErr);

    const existing = await findOwnedProfile(ownerId);
    const nowIso = new Date().toISOString();

    if (!existing) {
      const createdId = cds.utils.uuid();
      const days = retentionDays ?? DEFAULT_RETENTION_DAYS;
      await INSERT.into(CandidateProfiles).entries({
        ID: createdId,
        ownerId,
        preferredWorkMode: 'ANY',
        privacyConsentAt: accepted ? nowIso : null,
        retentionDays: days,
        createdBy: ownerId,
        modifiedBy: ownerId
      });
      await UPDATE(Watches).set({ profile_ID: createdId }).where({ createdBy: ownerId, profile_ID: null });
      return { hasConsent: Boolean(accepted), privacyConsentAt: accepted ? nowIso : null, retentionDays: days };
    }

    const nextDays = retentionDays ?? existing.retentionDays ?? DEFAULT_RETENTION_DAYS;
    const nextConsentAt = accepted ? (existing.privacyConsentAt || nowIso) : existing.privacyConsentAt;

    await UPDATE(CandidateProfiles, existing.ID).set({
      retentionDays: nextDays,
      privacyConsentAt: nextConsentAt
    });

    return {
      hasConsent: Boolean(nextConsentAt),
      privacyConsentAt: nextConsentAt || null,
      retentionDays: nextDays
    };
  });

  srv.on('deleteMyProfileData', async (req) => {
    const ownerId = ownerOf(req);
    const existing = await findOwnedProfile(ownerId);
    if (!existing) {
      return { deleted: false, unlinkedWatches: 0 };
    }

    const unlinkedWatches = await unlinkWatchesForProfile(existing.ID, ownerId);
    await DELETE.from(CandidateProfiles).where({ ID: existing.ID });

    return { deleted: true, unlinkedWatches };
  });
}

module.exports = {
  normalizeSkillName,
  computeProfileCompleteness,
  validateRetentionDays,
  registerProfileHandlers,
  VALID_SENIORITIES,
  VALID_WORK_MODES,
  VALID_SKILL_CATEGORIES,
  VALID_SKILL_LEVELS,
  VALID_JOB_SECTORS
};
