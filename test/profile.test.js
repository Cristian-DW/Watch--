/**
 * Pruebas unitarias y de integración HTTP OData multiusuario para la Iteración 3.1:
 *  - Perfil profesional único por usuario, experiencias, educación y habilidades.
 *  - Normalización y anti-duplicado de habilidades.
 *  - Cálculo de completitud y estado de arranque en frío (QUERY_ONLY / PARTIAL_PROFILE / FULL_PROFILE).
 *  - Guardrails de privacidad (ADR-005 / Ley 1581): atributos sensibles, consentimiento y retención.
 *  - Aislamiento estricto entre usuarios (alice vs bob) y borrado integral en cascada
 *    conservando los Watches con profile_ID = null.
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
  normalizeSkillName,
  computeProfileCompleteness
} = require('../srv/profile/profile-service');
const {
  CAREER_SUPPORT_DISCLAIMER,
  findForbiddenSensitiveKeys,
  sanitizeSensitiveText
} = require('../srv/ai/guardrails');

const PROJECT_ROOT = path.join(__dirname, '..');
const AS_ALICE = { auth: { username: 'alice', password: 'secret' } };
const AS_BOB = { auth: { username: 'bob', password: 'secret' } };

describe('Guardrails y funciones puras de Perfil Profesional', () => {

  it('normaliza nombres de habilidades eliminando tildes, mayúsculas y espacios redundantes', () => {
    expect(normalizeSkillName('  Gestión   Financiera  NIIF ')).toBe('gestion financiera niif');
    expect(normalizeSkillName('Power   BI')).toBe('power bi');
    expect(normalizeSkillName('Análisis de Datos')).toBe('analisis de datos');
  });

  it('calcula completitud y estados QUERY_ONLY / PARTIAL_PROFILE / FULL_PROFILE', () => {
    const empty = computeProfileCompleteness(null);
    expect(empty.completenessPct).toBe(0);
    expect(empty.coldStartMode).toBe('QUERY_ONLY');
    expect(empty.missingSections.length).toBeGreaterThanOrEqual(8);

    const partial = computeProfileCompleteness({
      headline: 'Coordinador Logístico Senior',
      summary: 'Profesional en cadena de suministro y gestión de inventarios.',
      targetRoles: 'Coordinador Logística',
      targetSector: 'JOB_OPERATIONS_LOGISTICS',
      seniority: 'SENIOR',
      preferredLocations: 'Bogotá'
    }, { experiences: [{ roleTitle: 'Coordinador' }], educations: [], skills: [] });
    expect(partial.coldStartMode).toBe('PARTIAL_PROFILE');
    expect(partial.completenessPct).toBe(55);
    expect(partial.missingSections).toContain('skills');

    const full = computeProfileCompleteness({
      headline: 'Coordinador Logístico Senior',
      summary: 'Profesional en cadena de suministro, transporte y optimización de inventarios.',
      targetRoles: 'Coordinador Logística',
      targetSector: 'JOB_OPERATIONS_LOGISTICS',
      seniority: 'SENIOR',
      preferredLocations: 'Bogotá',
      privacyConsentAt: '2026-12-12T10:00:00Z'
    }, {
      experiences: [{ roleTitle: 'Coordinador' }],
      educations: [{ institution: 'Universidad del Valle' }],
      skills: [{ name: 'Supply Chain' }, { name: 'SAP MM' }, { name: 'Excel' }]
    });
    expect(full.coldStartMode).toBe('FULL_PROFILE');
    expect(full.completenessPct).toBe(100);
    expect(full.missingSections).toEqual([]);
  });

  it('detecta claves sensibles prohibidas y sanea texto libre sin romper términos laborales válidos', () => {
    expect(findForbiddenSensitiveKeys({ age: 30, headline: 'Dev' })).toEqual(['age']);
    expect(findForbiddenSensitiveKeys({ fecha_nacimiento: '1995-01-01', genero: 'M' })).toEqual(['fecha_nacimiento', 'genero']);
    expect(findForbiddenSensitiveKeys({ headline: 'Especialista SST', summary: 'Ingeniería' })).toEqual([]);

    const cleaned = sanitizeSensitiveText(
      'Especialista en Seguridad y Salud en el Trabajo y Educación virtual; edad: 29 años, estado civil: soltero, cédula: 1020304050.'
    );
    expect(cleaned.text).toContain('Seguridad y Salud en el Trabajo');
    expect(cleaned.text).toContain('Educación virtual');
    expect(cleaned.text).not.toContain('29');
    expect(cleaned.text).not.toContain('soltero');
    expect(cleaned.text).not.toContain('1020304050');
    expect(cleaned.stripped).toEqual(expect.arrayContaining(['edad', 'estado_civil', 'documento_identidad']));
  });

});

describe('WatchService — API OData de Perfil Profesional, Privacidad y Multiusuario', () => {

  const { GET, POST, PATCH, DELETE } = cds.test(PROJECT_ROOT);

  async function expectRejected(promise, allowedStatuses) {
    try {
      await promise;
      throw new Error(`Se esperaba rechazo HTTP (${allowedStatuses.join('/')})`);
    } catch (e) {
      expect(e.response).toBeDefined();
      expect(allowedStatuses).toContain(e.response.status);
    }
  }

  it('gestiona el ciclo de vida completo, aislamiento multiusuario y borrado en cascada seguro', async () => {
    // 1. Estado inicial QUERY_ONLY
    const { status: sInitGet, data: initProfile } = await GET('/api/myProfile()', AS_ALICE);
    expect(sInitGet).toBe(200);
    expect(initProfile.exists).toBe(false);
    expect(initProfile.completeness.coldStartMode).toBe('QUERY_ONLY');
    expect(initProfile.disclaimer).toBe(CAREER_SUPPORT_DISCLAIMER);

    // 2. Inicializar perfil único de Alice (saneando datos sensibles accidentales en summary)
    const { status: sInit, data: createdPayload } = await POST('/api/initMyProfile', {
      headline: 'Analista Financiera Senior · FP&A',
      summary: 'Experta en Seguridad y Salud Financiera, FP&A y Power BI; edad: 31 años, estado civil: soltera.',
      targetRoles: 'Analista Financiero Senior, Especialista FP&A',
      targetSector: 'JOB_BUSINESS_FINANCE',
      seniority: 'SENIOR',
      preferredWorkMode: 'HYBRID',
      preferredLocations: 'Bogotá, Colombia',
      acceptPrivacyConsent: true,
      retentionDays: 180
    }, AS_ALICE);

    expect(sInit).toBe(200);
    expect(createdPayload.exists).toBe(true);
    expect(createdPayload.profile.ownerId).toBe('alice');
    expect(createdPayload.profile.privacyConsentAt).toBeTruthy();
    expect(createdPayload.profile.summary).not.toContain('31');
    expect(createdPayload.profile.summary).not.toContain('soltera');
    expect(createdPayload.profile.summary).toContain('Seguridad y Salud Financiera');
    expect(createdPayload.completeness.coldStartMode).toBe('PARTIAL_PROFILE');

    const aliceProfileId = createdPayload.profile.ID;

    // 3. Garantizar 1 único perfil por usuario (segundo POST debe dar 409)
    await expectRejected(
      POST('/api/CandidateProfiles', { headline: 'Segundo perfil' }, AS_ALICE),
      [409]
    );

    // 4. Alerta creada por Alice se asocia automáticamente a su CandidateProfile
    const { status: sWatch, data: aliceWatch } = await POST('/api/Watches', {
      name: 'FP&A Bogotá',
      type: 'JOB',
      query: 'Analista Financiero FP&A',
      location: 'Bogotá'
    }, AS_ALICE);
    expect(sWatch).toBe(201);
    expect(aliceWatch.profile_ID).toBe(aliceProfileId);

    // 5. CRUD y validaciones de ProfileSkills (normalización, anti-duplicado, años >= 0)
    const { status: sSkill, data: skill1 } = await POST('/api/ProfileSkills', {
      profile_ID: aliceProfileId,
      name: '  Power   BI ',
      category: 'TOOL',
      level: 'ADVANCED',
      years: 4
    }, AS_ALICE);
    expect(sSkill).toBe(201);
    expect(skill1.normalizedName).toBe('power bi');

    // Duplicado normalizado rechazado con 409
    await expectRejected(
      POST('/api/ProfileSkills', { profile_ID: aliceProfileId, name: 'POWER bi' }, AS_ALICE),
      [409]
    );

    // Años negativos rechazados con 400
    await expectRejected(
      POST('/api/ProfileSkills', { profile_ID: aliceProfileId, name: 'SQL', years: -2 }, AS_ALICE),
      [400]
    );

    // 6. CRUD y validaciones de ProfileExperiences y ProfileEducations
    await expectRejected(
      POST('/api/ProfileExperiences', {
        profile_ID: aliceProfileId,
        roleTitle: 'Analista',
        startDate: '2024-05-01',
        endDate: '2023-01-01'
      }, AS_ALICE),
      [400]
    );

    const { data: exp1 } = await POST('/api/ProfileExperiences', {
      profile_ID: aliceProfileId,
      roleTitle: 'Analista FP&A Senior',
      organization: 'Grupo Andino',
      sector: 'Finanzas',
      startDate: '2022-02-01',
      isCurrent: true,
      achievements: 'Automatizó reportes reduciendo tiempos en 20%.'
    }, AS_ALICE);
    expect(exp1.ID).toBeTruthy();

    await expectRejected(
      POST('/api/ProfileEducations', {
        profile_ID: aliceProfileId,
        institution: 'Universidad Nacional',
        startYear: 2022,
        endYear: 2018
      }, AS_ALICE),
      [400]
    );

    const { data: edu1 } = await POST('/api/ProfileEducations', {
      profile_ID: aliceProfileId,
      institution: 'Universidad Nacional',
      degree: 'Contaduría Pública',
      fieldOfStudy: 'Finanzas',
      startYear: 2015,
      endYear: 2020
    }, AS_ALICE);
    expect(edu1.ID).toBeTruthy();

    // Rechazo de atributo sensible explícito
    await expectRejected(
      PATCH(`/api/CandidateProfiles(${aliceProfileId})`, { age: 29 }, AS_ALICE),
      [400]
    );

    // Verificación de estado FULL_PROFILE tras agregar skills, experiencia y educación
    const { data: fullAlice } = await GET('/api/myProfile()', AS_ALICE);
    expect(fullAlice.completeness.coldStartMode).toBe('FULL_PROFILE');
    expect(fullAlice.completeness.completenessPct).toBeGreaterThanOrEqual(80);
    expect(fullAlice.skills).toHaveLength(1);
    expect(fullAlice.experiences).toHaveLength(1);
    expect(fullAlice.educations).toHaveLength(1);

    // 7. Aislamiento estricto entre usuarios (Alice vs Bob)
    const { data: bobProfilePayload } = await POST('/api/initMyProfile', {
      headline: 'SAP BTP Solution Architect',
      targetRoles: 'SAP Architect BTP',
      targetSector: 'JOB_SAP_ERP',
      seniority: 'LEAD',
      preferredWorkMode: 'REMOTE',
      acceptPrivacyConsent: true
    }, AS_BOB);
    const bobProfileId = bobProfilePayload.profile.ID;

    await POST('/api/ProfileSkills', {
      profile_ID: bobProfileId,
      name: 'SAP BTP',
      category: 'TECHNICAL',
      level: 'EXPERT',
      years: 6
    }, AS_BOB);

    // Bob no puede leer, editar, borrar ni inyectar registros en el perfil de Alice
    await expectRejected(GET(`/api/CandidateProfiles(${aliceProfileId})`, AS_BOB), [403, 404]);
    await expectRejected(PATCH(`/api/CandidateProfiles(${aliceProfileId})`, { headline: 'Hack' }, AS_BOB), [403, 404]);
    await expectRejected(DELETE(`/api/CandidateProfiles(${aliceProfileId})`, AS_BOB), [403, 404]);
    await expectRejected(PATCH(`/api/ProfileSkills(${skill1.ID})`, { name: 'Excel' }, AS_BOB), [403, 404]);
    await expectRejected(DELETE(`/api/ProfileExperiences(${exp1.ID})`, AS_BOB), [403, 404]);
    await expectRejected(DELETE(`/api/ProfileEducations(${edu1.ID})`, AS_BOB), [403, 404]);
    await expectRejected(POST('/api/ProfileSkills', { profile_ID: aliceProfileId, name: 'Python' }, AS_BOB), [403, 404]);
    await expectRejected(POST('/api/Watches', { name: 'Intruso', type: 'JOB', query: 'SAP', profile_ID: aliceProfileId }, AS_BOB), [403, 404]);

    // 8. Consentimiento y retención acotada (30 a 365 días)
    await expectRejected(
      POST('/api/updatePrivacyConsent', { accepted: true, retentionDays: 15 }, AS_ALICE),
      [400]
    );
    await expectRejected(
      POST('/api/updatePrivacyConsent', { accepted: true, retentionDays: 500 }, AS_ALICE),
      [400]
    );
    await expectRejected(
      POST('/api/updatePrivacyConsent', { accepted: false, retentionDays: 90 }, AS_ALICE),
      [400]
    );

    const { status: sConsent, data: consentRes } = await POST('/api/updatePrivacyConsent', {
      accepted: true,
      retentionDays: 90
    }, AS_ALICE);
    expect(sConsent).toBe(200);
    expect(consentRes.hasConsent).toBe(true);
    expect(consentRes.retentionDays).toBe(90);

    // 9. Borrado integral bajo demanda: desvincula Watches de Alice sin borrarlos y protege a Bob
    const { status: sDel, data: delRes } = await POST('/api/deleteMyProfileData', {}, AS_ALICE);
    expect(sDel).toBe(200);
    expect(delRes.deleted).toBe(true);
    expect(delRes.unlinkedWatches).toBeGreaterThanOrEqual(1);

    const { data: afterDelAlice } = await GET('/api/myProfile()', AS_ALICE);
    expect(afterDelAlice.exists).toBe(false);
    expect(afterDelAlice.completeness.coldStartMode).toBe('QUERY_ONLY');
    expect(afterDelAlice.skills).toHaveLength(0);

    const { data: aliceWatchAfter } = await GET(`/api/Watches(${aliceWatch.ID})`, AS_ALICE);
    expect(aliceWatchAfter.ID).toBe(aliceWatch.ID);
    expect(aliceWatchAfter.profile_ID).toBeNull();

    // Datos de Bob intactos
    const { data: bobAfter } = await GET('/api/myProfile()', AS_BOB);
    expect(bobAfter.exists).toBe(true);
    expect(bobAfter.skills).toHaveLength(1);
    expect(bobAfter.skills[0].normalizedName).toBe('sap btp');
  });

});
