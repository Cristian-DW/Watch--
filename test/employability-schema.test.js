/**
 * Pruebas de integración del modelo de datos de empleabilidad (db/employability.cds y db/schema.cds)
 * sobre SQLite en memoria:
 *  - Existencia de todas las entidades nuevas en cds.entities('watch').
 *  - Persistencia y lectura de CandidateProfiles y sus composiciones, Watches y JobPostings extendidos.
 *  - Almacenamiento, lectura, actualización y unicidad de clave compuesta en EmbeddingCache.
 *  - Borrado en cascada completo de CandidateProfiles (derecho de supresión / Ley 1581 / ADR-005).
 */
const cds = require('@sap/cds');
const path = require('path');

const PROJECT_ROOT = path.join(__dirname, '..');

describe('Modelo de datos CDS — Empleabilidad, EmbeddingCache y borrado en cascada', () => {

  cds.test(PROJECT_ROOT);

  it('expone todas las entidades nuevas de empleabilidad en el namespace watch', () => {
    const entities = cds.entities('watch');
    for (const name of [
      'CandidateProfiles',
      'ProfileExperiences',
      'ProfileEducations',
      'ProfileSkills',
      'Resumes',
      'ResumeAnalyses',
      'InterviewSessions',
      'InterviewQuestions',
      'CareerRecommendations',
      'EmbeddingCache'
    ]) {
      expect(entities[name]).toBeDefined();
    }
  });

  it('persiste CandidateProfiles con composiciones, Watches extendidos y JobPostings enriquecidos', async () => {
    const db = await cds.connect.to('db');
    const {
      CandidateProfiles,
      ProfileExperiences,
      ProfileEducations,
      ProfileSkills,
      Resumes,
      ResumeAnalyses,
      InterviewSessions,
      InterviewQuestions,
      CareerRecommendations,
      Watches,
      JobPostings
    } = cds.entities('watch');

    const profileId = cds.utils.uuid();
    const resumeId = cds.utils.uuid();
    const watchId = cds.utils.uuid();
    const jobPrimaryId = cds.utils.uuid();
    const jobDupId = cds.utils.uuid();
    const sessionId = cds.utils.uuid();
    const now = new Date().toISOString();

    await db.run(INSERT.into(CandidateProfiles).entries({
      ID: profileId,
      ownerId: 'alice',
      headline: 'Analista Financiera Senior · FP&A y BI',
      summary: 'Profesional en finanzas corporativas con 5 años de experiencia en modelamiento y Power BI.',
      targetRoles: 'Analista Financiero Senior, Especialista FP&A',
      targetSector: 'JOB_BUSINESS_FINANCE',
      seniority: 'SENIOR',
      preferredWorkMode: 'HYBRID',
      preferredLocations: 'Bogotá, Colombia; Remoto',
      languagesJson: JSON.stringify([{ language: 'Español', level: 'C2' }, { language: 'Inglés', level: 'B2' }]),
      certificationsJson: JSON.stringify(['CFA Level I']),
      privacyConsentAt: now,
      retentionDays: 180,
      experiences: [{
        ID: cds.utils.uuid(),
        roleTitle: 'Analista Financiera',
        organization: 'Grupo Andino',
        sector: 'Finanzas',
        startDate: '2022-01-15',
        isCurrent: true,
        responsibilities: 'Presupuesto anual y proyecciones de flujo de caja.',
        achievements: 'Redujo en 18% el tiempo de cierre mensual mediante tableros automatizados.'
      }],
      educations: [{
        ID: cds.utils.uuid(),
        institution: 'Universidad Nacional de Colombia',
        degree: 'Pregrado en Contaduría Pública',
        fieldOfStudy: 'Finanzas Corporativas',
        startYear: 2015,
        endYear: 2020
      }],
      skills: [{
        ID: cds.utils.uuid(),
        name: 'Power BI',
        normalizedName: 'power bi',
        category: 'TOOL',
        level: 'ADVANCED',
        years: 4.0
      }]
    }));

    await db.run(INSERT.into(Resumes).entries({
      ID: resumeId,
      profile_ID: profileId,
      title: 'CV Principal FP&A 2026',
      version: 1,
      isPrimary: true,
      sourceFormat: 'PLAIN_TEXT',
      rawText: 'Analista Financiera con dominio de Excel avanzado, Power BI, SQL y NIIF.',
      extractedSkillsJson: JSON.stringify(['power bi', 'excel', 'sql', 'niif']),
      qualityScore: 84,
      expiresAt: '2027-06-08T00:00:00Z'
    }));

    await db.run(INSERT.into(Watches).entries({
      ID: watchId,
      name: 'FP&A Senior Colombia',
      type: 'JOB',
      category: 'JOB_BUSINESS_FINANCE',
      query: 'Analista Financiero FP&A',
      location: 'Bogotá, Colombia',
      workMode: 'HYBRID',
      seniority: 'SENIOR',
      rankingMode: 'HYBRID',
      profile_ID: profileId
    }));

    await db.run(INSERT.into(JobPostings).entries([
      {
        ID: jobPrimaryId,
        watch_ID: watchId,
        externalId: 'jobicy:9001',
        provider: 'jobicy',
        source: 'Jobicy',
        title: 'Senior FP&A Analyst',
        company: 'FinTech Latam',
        location: 'Bogotá, Colombia',
        remote: false,
        workMode: 'HYBRID',
        seniority: 'SENIOR',
        url: 'https://jobicy.com/jobs/9001-senior-fpa-analyst',
        linkStatus: 'ACTIVE',
        canonicalHash: 'sha256-fpa-fintech-bogota',
        extractedSkillsJson: JSON.stringify(['power bi', 'sql', 'fpa']),
        baselineScore: 0.7500,
        semanticScore: 0.8800,
        profileFitScore: 0.9100,
        hybridScore: 0.8550,
        scoreExplanationJson: JSON.stringify({ rankingMode: 'HYBRID', matchedSkills: ['power bi', 'sql'] }),
        postedAt: now,
        publishedAt: now,
        verifiedAt: now,
        firstSeenAt: now,
        applicationStatus: 'APPLIED',
        appliedAt: now,
        userNotes: 'Postulada con CV versión 1'
      },
      {
        ID: jobDupId,
        watch_ID: watchId,
        externalId: 'remotive:9001',
        provider: 'remotive',
        source: 'Remotive',
        title: 'Senior FP&A Analyst',
        company: 'FinTech Latam',
        location: 'Bogotá, Colombia',
        url: 'https://remotive.com/remote-jobs/finance/9001-senior-fpa',
        canonicalHash: 'sha256-fpa-fintech-bogota',
        isDuplicateOf_ID: jobPrimaryId,
        firstSeenAt: now
      }
    ]));

    await db.run(INSERT.into(ResumeAnalyses).entries({
      ID: cds.utils.uuid(),
      profile_ID: profileId,
      resume_ID: resumeId,
      jobPosting_ID: jobPrimaryId,
      overallFitScore: 86,
      skillCoveragePct: 75.0,
      matchedSkillsJson: JSON.stringify(['power bi', 'sql']),
      missingSkillsJson: JSON.stringify(['sap analytics cloud']),
      keywordGapsJson: JSON.stringify(['presupuesto base cero']),
      suggestionsJson: JSON.stringify(['Incluir métricas cuantificadas de impacto en forecast.']),
      explanation: 'Coincidencia alta en herramientas BI y análisis financiero.',
      aiMode: 'HYBRID_EMBEDDINGS',
      sourceTrace: 'resume-analyzer:v1',
      disclaimer: 'Orientación informativa; no constituye decisión automatizada de selección.'
    }));

    await db.run(INSERT.into(InterviewSessions).entries({
      ID: sessionId,
      profile_ID: profileId,
      jobPosting_ID: jobPrimaryId,
      targetRole: 'Senior FP&A Analyst',
      seniority: 'SENIOR',
      interviewType: 'MIXED',
      status: 'COMPLETED',
      overallScore: 4.25,
      summaryFeedback: 'Respuestas claras con método STAR; reforzar métricas de ahorro.',
      aiMode: 'RULES_LOCAL',
      sourceTrace: 'interview-engine:v1',
      questions: [{
        ID: cds.utils.uuid(),
        orderIndex: 1,
        competency: 'Planeación financiera',
        questionText: 'Describe cómo optimizaste un proceso de cierre financiero.',
        expectedSignalsJson: JSON.stringify(['situacion', 'accion', 'impacto_cuantificado']),
        userAnswer: 'Automaticé la conciliación en Power BI reduciendo el cierre en un 18%.',
        answeredAt: now,
        rubricScoresJson: JSON.stringify({ clarity: 4, competencyCoverage: 5, starStructure: 4, quantifiableImpact: 4 }),
        feedbackText: 'Buen uso de evidencia cuantificable.',
        improvementTipsJson: JSON.stringify(['Detallar el tamaño del equipo involucrado.']),
        sourceTrace: 'question-bank:finance:v1'
      }]
    }));

    await db.run(INSERT.into(CareerRecommendations).entries({
      ID: cds.utils.uuid(),
      profile_ID: profileId,
      jobPosting_ID: jobPrimaryId,
      actionType: 'UPDATE_RESUME',
      priority: 1,
      title: 'Destacar presupuesto base cero en CV',
      description: 'Agrega experiencia en presupuesto base cero en el resumen profesional.',
      rationale: 'Presente en 3 vacantes prioritarias del sector Administración y Finanzas.',
      evidenceJson: JSON.stringify({ missingKeyword: 'presupuesto base cero' }),
      sourceTrace: 'mentor-engine:v1',
      aiMode: 'RULES_LOCAL',
      status: 'ACCEPTED',
      userNote: 'Actualizar antes del viernes'
    }));

    const storedProfile = await db.run(SELECT.one.from(CandidateProfiles).where({ ID: profileId }));
    const storedWatch = await db.run(SELECT.one.from(Watches).where({ ID: watchId }));
    const storedJob = await db.run(SELECT.one.from(JobPostings).where({ ID: jobPrimaryId }));
    const storedDup = await db.run(SELECT.one.from(JobPostings).where({ ID: jobDupId }));

    expect(storedProfile.headline).toBe('Analista Financiera Senior · FP&A y BI');
    expect(storedWatch.rankingMode).toBe('HYBRID');
    expect(storedWatch.profile_ID).toBe(profileId);
    expect(Number(storedJob.hybridScore)).toBeCloseTo(0.855, 3);
    expect(storedJob.userNotes).toBe('Postulada con CV versión 1');
    expect(storedDup.isDuplicateOf_ID).toBe(jobPrimaryId);

    expect(await db.run(SELECT.from(ProfileExperiences).where({ profile_ID: profileId }))).toHaveLength(1);
    expect(await db.run(SELECT.from(ProfileEducations).where({ profile_ID: profileId }))).toHaveLength(1);
    expect(await db.run(SELECT.from(ProfileSkills).where({ profile_ID: profileId }))).toHaveLength(1);
    expect(await db.run(SELECT.from(InterviewQuestions).where({ session_ID: sessionId }))).toHaveLength(1);
  });

  it('almacena, consulta, actualiza y respeta la clave compuesta en EmbeddingCache', async () => {
    const db = await cds.connect.to('db');
    const { EmbeddingCache } = cds.entities('watch');
    const hash = 'a'.repeat(64);
    const modelId = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

    await db.run(INSERT.into(EmbeddingCache).entries({
      contentHash: hash,
      modelId,
      dimensions: 3,
      vectorJson: JSON.stringify([0.11, -0.22, 0.33]),
      updatedAt: '2026-12-10T10:00:00Z'
    }));

    const cached = await db.run(SELECT.one.from(EmbeddingCache).where({ contentHash: hash, modelId }));
    expect(cached).toBeDefined();
    expect(cached.dimensions).toBe(3);
    expect(JSON.parse(cached.vectorJson)).toEqual([0.11, -0.22, 0.33]);

    // Misma contentHash con distinto modelId debe coexistir sin conflicto
    await db.run(INSERT.into(EmbeddingCache).entries({
      contentHash: hash,
      modelId: 'tfidf-local-v1',
      dimensions: 2,
      vectorJson: JSON.stringify([0.5, 0.5]),
      updatedAt: '2026-12-10T10:05:00Z'
    }));

    // Duplicado exacto de (contentHash, modelId) debe fallar por clave primaria compuesta
    let dupError = null;
    try {
      await db.run(INSERT.into(EmbeddingCache).entries({
        contentHash: hash,
        modelId,
        dimensions: 3,
        vectorJson: JSON.stringify([0.9, 0.9, 0.9]),
        updatedAt: '2026-12-10T10:06:00Z'
      }));
    } catch (err) {
      dupError = err;
    }
    expect(dupError).toBeTruthy();

    await db.run(UPDATE(EmbeddingCache).set({
      vectorJson: JSON.stringify([0.15, -0.20, 0.35]),
      updatedAt: '2026-12-10T10:10:00Z'
    }).where({ contentHash: hash, modelId }));

    const updated = await db.run(SELECT.one.from(EmbeddingCache).where({ contentHash: hash, modelId }));
    expect(JSON.parse(updated.vectorJson)).toEqual([0.15, -0.20, 0.35]);
  });

  it('ejecuta borrado en cascada de un CandidateProfile preservando otros perfiles', async () => {
    const db = await cds.connect.to('db');
    const {
      CandidateProfiles,
      ProfileExperiences,
      ProfileEducations,
      ProfileSkills,
      Resumes,
      ResumeAnalyses,
      InterviewSessions,
      InterviewQuestions,
      CareerRecommendations
    } = cds.entities('watch');

    const targetId = cds.utils.uuid();
    const otherId = cds.utils.uuid();
    const targetSessionId = cds.utils.uuid();
    const otherSessionId = cds.utils.uuid();
    const targetResumeId = cds.utils.uuid();

    await db.run(INSERT.into(CandidateProfiles).entries({
      ID: targetId,
      ownerId: 'user-delete',
      headline: 'Perfil a eliminar',
      experiences: [{ ID: cds.utils.uuid(), roleTitle: 'Coordinador Logístico' }],
      educations: [{ ID: cds.utils.uuid(), institution: 'SENA' }],
      skills: [{ ID: cds.utils.uuid(), name: 'Supply Chain' }],
      resumes: [{ ID: targetResumeId, title: 'CV Logística' }],
      resumeAnalyses: [{
        ID: cds.utils.uuid(),
        resume_ID: targetResumeId,
        overallFitScore: 70,
        explanation: 'Análisis temporal'
      }],
      interviewSessions: [{
        ID: targetSessionId,
        targetRole: 'Coordinador Logístico',
        questions: [{ ID: cds.utils.uuid(), questionText: '¿Cómo gestionas inventarios ABC?' }]
      }],
      recommendations: [{
        ID: cds.utils.uuid(),
        actionType: 'COMPLETE_PROFILE',
        title: 'Agregar certificaciones'
      }]
    }));

    await db.run(INSERT.into(CandidateProfiles).entries({
      ID: otherId,
      ownerId: 'user-keep',
      headline: 'Perfil protegido',
      skills: [{ ID: cds.utils.uuid(), name: 'SAP BTP' }],
      interviewSessions: [{
        ID: otherSessionId,
        targetRole: 'SAP Architect',
        questions: [{ ID: cds.utils.uuid(), questionText: '¿Cómo diseñas eventos en CAP?' }]
      }]
    }));

    // Borrado en cascada por composición CDS (derecho de supresión)
    await db.run(DELETE.from(CandidateProfiles).where({ ID: targetId }));

    expect(await db.run(SELECT.one.from(CandidateProfiles).where({ ID: targetId }))).toBeUndefined();
    expect(await db.run(SELECT.from(ProfileExperiences).where({ profile_ID: targetId }))).toHaveLength(0);
    expect(await db.run(SELECT.from(ProfileEducations).where({ profile_ID: targetId }))).toHaveLength(0);
    expect(await db.run(SELECT.from(ProfileSkills).where({ profile_ID: targetId }))).toHaveLength(0);
    expect(await db.run(SELECT.from(Resumes).where({ profile_ID: targetId }))).toHaveLength(0);
    expect(await db.run(SELECT.from(ResumeAnalyses).where({ profile_ID: targetId }))).toHaveLength(0);
    expect(await db.run(SELECT.from(InterviewSessions).where({ profile_ID: targetId }))).toHaveLength(0);
    expect(await db.run(SELECT.from(InterviewQuestions).where({ session_ID: targetSessionId }))).toHaveLength(0);
    expect(await db.run(SELECT.from(CareerRecommendations).where({ profile_ID: targetId }))).toHaveLength(0);

    // El segundo perfil y sus hijos deben permanecer intactos
    expect(await db.run(SELECT.one.from(CandidateProfiles).where({ ID: otherId }))).toBeDefined();
    expect(await db.run(SELECT.from(ProfileSkills).where({ profile_ID: otherId }))).toHaveLength(1);
    expect(await db.run(SELECT.from(InterviewQuestions).where({ session_ID: otherSessionId }))).toHaveLength(1);
  });

});
