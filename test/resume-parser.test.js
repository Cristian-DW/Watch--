/**
 * Pruebas unitarias y de integración HTTP OData (Iteración 3.4b):
 *  1. Extracción en memoria desde .txt, .md, .pdf real y .docx real (<= 3 MB),
 *     y rechazo de extensiones no permitidas, archivos vacíos y archivos > 3 MB.
 *  2. Parsing estructurado ES/EN completo (CandidateProfiles, ProfileExperiences,
 *     ProfileEducations, ProfileSkills, idiomas y certificaciones).
 *  3. Barrera de privacidad (`guardrails.js`): exclusión de datos sensibles y advertencias.
 *  4. Recomendaciones inmediatas (`generateGeneralResumeRecommendations`) diferenciando CV débil vs. fuerte.
 *  5. Integración `/api` multiusuario (`alice` vs. `bob`): `parseUploadedResume` y
 *     `applyResumeToProfile` en modos `MERGE` (sin duplicar) y `REPLACE`.
 */
const cds = require('@sap/cds');
const path = require('path');
const JSZip = require('jszip');

cds.env.requires.auth = {
  kind: 'mocked',
  users: {
    alice: { password: 'secret', roles: ['WatchUser'] },
    bob: { password: 'secret', roles: ['WatchUser'] }
  }
};

const {
  extractTextFromUpload,
  parseResumeToProfile,
  MAX_FILE_BYTES
} = require('../srv/resume/resume-parser');
const {
  evaluateResumeQuality,
  generateGeneralResumeRecommendations
} = require('../srv/resume/resume-analyzer');
const { CAREER_SUPPORT_DISCLAIMER } = require('../srv/ai/guardrails');

const PROJECT_ROOT = path.join(__dirname, '..');
const AS_ALICE = { auth: { username: 'alice', password: 'secret' } };
const AS_BOB = { auth: { username: 'bob', password: 'secret' } };

/** Construye un archivo PDF 1.4 mínimo y válido en memoria con texto seleccionable. */
function buildMinimalPdfBuffer(textLine) {
  const safe = String(textLine || '').replace(/[()\\]/g, '');
  const stream = `BT\n/F1 12 Tf\n72 720 Td\n(${safe}) Tj\nET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}

/** Construye un archivo DOCX mínimo válido en memoria usando JSZip. */
async function buildMinimalDocxBuffer(paragraphs = []) {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/contenttypes">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    + '</Types>'
  );
  zip.folder('_rels').file(
    '.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
    + '</Relationships>'
  );
  const bodyXml = paragraphs
    .map((p) => `<w:p><w:r><w:t>${String(p).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</w:t></w:r></w:p>`)
    .join('');
  zip.folder('word').file(
    'document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + `<w:body>${bodyXml}</w:body></w:document>`
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

const SAMPLE_CV_ES = [
  'Laura Martínez',
  'Arquitecta SAP BTP & Cloud Backend Senior',
  'Ubicación: Bogotá, Colombia · Remoto',
  'Edad: 32 años · Cédula: 1018456789 · Estado civil: Casada · Dirección: Calle 72 # 10-25',
  '',
  '## Resumen Profesional',
  'Arquitecta de software con 6 años diseñando aplicaciones empresariales en SAP BTP, SAP CAP y Node.js en modalidad remota.',
  '',
  '## Experiencia Laboral',
  '### Tech Lead SAP BTP | Cloud Andes S.A.S. (2022-03 - Actualidad)',
  '- Lideré la migración hacia SAP CAP y Node.js atendiendo 15000 usuarios activos.',
  '- Optimicé consultas en SAP HANA reduciendo en 40% los tiempos de respuesta.',
  '### Desarrolladora Backend | Innova Tech (2019-01 - 2022-02)',
  '- Implementé APIs REST con TypeScript, Docker y PostgreSQL.',
  '',
  '## Educación',
  '- Ingeniería de Software — Universidad Nacional de Colombia (2014 - 2018)',
  '',
  '## Habilidades',
  '- SAP BTP (4 años), SAP CAP, Node.js (5 años), TypeScript, SAP HANA, PostgreSQL, Docker, Scrum',
  '',
  '## Idiomas',
  '- Español (Nativo), Inglés (C1)',
  '',
  '## Certificaciones',
  '- SAP Certified Application Developer - SAP BTP | AWS Solutions Architect'
].join('\n');

const SAMPLE_CV_EN = [
  'Senior FP&A Financial Analyst',
  'Location: Remote · Colombia',
  '',
  'SUMMARY',
  'Financial analyst specialized in FP&A, financial modeling, NIIF/IFRS and budgeting.',
  '',
  'WORK EXPERIENCE',
  'Senior Financial Analyst - Global Finance Corp (2021-01 - Present)',
  '- Built dynamic forecasting models in Microsoft Excel and Power BI cutting budget variance by 18%.',
  '- Managed treasury cash flow projections of USD 5M.',
  '',
  'EDUCATION',
  '- Bachelor in Finance — Universidad de los Andes (2015 - 2019)',
  '',
  'SKILLS',
  '- FP&A, Financial Modeling, Microsoft Excel (5 years), NIIF / IFRS, Power BI, Treasury',
  '',
  'LANGUAGES',
  '- Spanish (Native), English (B2)'
].join('\n');

describe('Parser estructurado de CV y autocompletado del perfil (3.4b)', () => {

  const { GET, POST } = cds.test(PROJECT_ROOT);

  async function expectStatus(promise, allowed) {
    try {
      await promise;
      throw new Error(`Se esperaba status ${allowed.join('/')}`);
    } catch (e) {
      expect(e.response).toBeDefined();
      expect(allowed).toContain(e.response.status);
    }
  }

  // ── 1. Lectura en memoria de .txt, .md, .pdf y .docx ────

  it('extrae texto desde buffers .txt, .md, .pdf y .docx y rechaza formatos inválidos o archivos > 3 MB', async () => {
    const txtRes = await extractTextFromUpload({
      fileName: 'cv.txt',
      mimeType: 'text/plain',
      contentBase64: Buffer.from(SAMPLE_CV_ES, 'utf8').toString('base64')
    });
    expect(txtRes.sourceFormat).toBe('PLAIN_TEXT');
    expect(txtRes.rawText).toContain('Arquitecta SAP BTP');

    const mdRes = await extractTextFromUpload({
      fileName: 'cv.md',
      mimeType: 'text/markdown',
      contentBase64: Buffer.from(SAMPLE_CV_ES, 'utf8').toString('base64')
    });
    expect(mdRes.sourceFormat).toBe('MARKDOWN');

    const pdfBuf = buildMinimalPdfBuffer('Senior SAP BTP Architect with Node.js SQL and Docker experience 2021-2025');
    const pdfRes = await extractTextFromUpload({
      fileName: 'laura-cv.pdf',
      mimeType: 'application/pdf',
      contentBase64: pdfBuf.toString('base64')
    });
    expect(pdfRes.sourceFormat).toBe('PLAIN_TEXT');
    expect(pdfRes.rawText).toContain('Senior SAP BTP Architect');

    const docxBuf = await buildMinimalDocxBuffer([
      'Senior Supply Chain Coordinator',
      'Summary: Experienced in Supply Chain, Logistics, Inventory Management and SAP MM/SD.',
      'Experience: Led 20% warehouse cost reduction across 4 centers.'
    ]);
    const docxRes = await extractTextFromUpload({
      fileName: 'supply-chain.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      contentBase64: docxBuf.toString('base64')
    });
    expect(docxRes.sourceFormat).toBe('PLAIN_TEXT');
    expect(docxRes.rawText).toContain('Supply Chain Coordinator');

    // Rechazos controlados (400)
    await expect(extractTextFromUpload({
      fileName: 'virus.exe',
      mimeType: 'application/octet-stream',
      contentBase64: Buffer.from('MZ9000').toString('base64')
    })).rejects.toMatchObject({ status: 400 });

    await expect(extractTextFromUpload({
      fileName: 'empty.txt',
      contentBase64: ''
    })).rejects.toMatchObject({ status: 400 });

    const oversizedBase64 = Buffer.alloc(MAX_FILE_BYTES + 128, 65).toString('base64');
    await expect(extractTextFromUpload({
      fileName: 'huge.txt',
      contentBase64: oversizedBase64
    })).rejects.toMatchObject({ status: 400 });
  });

  // ── 2. Parsing ES/EN completo y barrera de privacidad ───

  it('extrae todos los campos del perfil ES/EN excluyendo datos sensibles y emitiendo advertencias', () => {
    const parsedEs = parseResumeToProfile(SAMPLE_CV_ES);

    expect(parsedEs.profile.headline).toContain('Arquitecta SAP BTP');
    expect(parsedEs.profile.targetSector).toBe('JOB_SAP_ERP');
    expect(parsedEs.profile.seniority).toBe('LEAD');
    expect(parsedEs.profile.preferredWorkMode).toBe('REMOTE');
    expect(parsedEs.profile.preferredLocations).toContain('Bogotá');
    expect(parsedEs.profile.languages).toEqual(expect.arrayContaining(['Español (NATIVO)', 'Inglés (C1)']));
    expect(parsedEs.profile.certifications).toEqual(
      expect.arrayContaining(['SAP Certified Application Developer - SAP BTP', 'AWS Solutions Architect'])
    );

    expect(parsedEs.experiences).toHaveLength(2);
    expect(parsedEs.experiences[0].roleTitle).toContain('Tech Lead SAP BTP');
    expect(parsedEs.experiences[0].organization).toContain('Cloud Andes');
    expect(parsedEs.experiences[0].isCurrent).toBe(true);
    expect(parsedEs.experiences[0].startDate).toBe('2022-03-01');
    expect(parsedEs.experiences[0].achievements).toContain('40%');

    expect(parsedEs.educations).toHaveLength(1);
    expect(parsedEs.educations[0].institution).toContain('Universidad Nacional');
    expect(parsedEs.educations[0].startYear).toBe(2014);
    expect(parsedEs.educations[0].endYear).toBe(2018);

    const skillMap = new Map(parsedEs.skills.map((s) => [s.normalizedName, s]));
    expect(skillMap.has('sap btp')).toBe(true);
    expect(skillMap.get('sap btp').years).toBe(4);
    expect(skillMap.get('sap btp').level).toBe('ADVANCED');
    expect(skillMap.get('node.js').years).toBe(5);
    expect(skillMap.get('node.js').level).toBe('EXPERT');

    // Privacidad: nunca extraer ni filtrar cédula, edad, estado civil ni dirección exacta
    expect(parsedEs.privacyWarnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(['EDAD', 'DOCUMENTO_IDENTIDAD', 'ESTADO_CIVIL', 'DIRECCION_EXACTA'])
    );
    const serialized = JSON.stringify(parsedEs.profile) + JSON.stringify(parsedEs.experiences);
    expect(serialized).not.toMatch(/1018456789|Calle 72|32 años|Casada/i);

    // CV en inglés de otro sector (Finanzas)
    const parsedEn = parseResumeToProfile(SAMPLE_CV_EN);
    expect(parsedEn.profile.targetSector).toBe('JOB_BUSINESS_FINANCE');
    expect(parsedEn.profile.seniority).toBe('SENIOR');
    expect(parsedEn.experiences).toHaveLength(1);
    expect(parsedEn.educations[0].institution).toContain('Universidad de los Andes');
    expect(parsedEn.skills.map((s) => s.name)).toEqual(expect.arrayContaining(['FP&A', 'Microsoft Excel', 'Power BI']));
  });

  // ── 3. Recomendaciones inmediatas diferenciando CV débil vs. fuerte ─

  it('genera recomendaciones inmediatas priorizadas diferenciando un CV débil de uno sólido', () => {
    const weakText = 'Edad: 24 años. Soy desarrollador buscando trabajo en tecnología. Trabajé en una empresa haciendo tareas de soporte.';
    const weakParsed = parseResumeToProfile(weakText);
    const weakEval = evaluateResumeQuality(weakText);
    const weakRec = generateGeneralResumeRecommendations({
      rawText: weakText,
      qualityReport: weakEval,
      parsedProfile: { ...weakParsed, languages: [], certifications: [] }
    });

    expect(weakRec.qualityScore).toBeLessThan(45);
    expect(weakRec.recommendations.map((r) => r.category)).toEqual(
      expect.arrayContaining(['PRIVACY', 'STRUCTURE', 'ACHIEVEMENTS', 'CLARITY'])
    );
    expect(weakRec.disclaimer).toBe(CAREER_SUPPORT_DISCLAIMER);

    const strongParsed = parseResumeToProfile(SAMPLE_CV_EN);
    const strongEval = evaluateResumeQuality(SAMPLE_CV_EN);
    const strongRec = generateGeneralResumeRecommendations({
      rawText: SAMPLE_CV_EN,
      qualityReport: strongEval,
      parsedProfile: {
        ...strongParsed,
        languages: strongParsed.profile.languages,
        certifications: ['CFA Level I']
      }
    });
    expect(strongRec.qualityScore).toBeGreaterThan(weakRec.qualityScore);
    expect(strongRec.recommendations.some((r) => r.category === 'PRIVACY')).toBe(false);
  });

  // ── 4. Integración HTTP OData: parseUploadedResume + applyResumeToProfile (MERGE & REPLACE) + aislamiento ─

  it('ejecuta flujo parseUploadedResume -> applyResumeToProfile en modos MERGE/REPLACE con aislamiento alice vs bob', async () => {
    const docxBuf = await buildMinimalDocxBuffer(SAMPLE_CV_ES.split('\n'));

    // 1. Vista previa sin mutar BD
    const { status: parseStatus, data: preview } = await POST('/api/parseUploadedResume', {
      fileName: 'laura-sap-btp.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      contentBase64: docxBuf.toString('base64')
    }, AS_ALICE);

    expect(parseStatus).toBe(200);
    expect(preview.suggestedTitle).toBe('laura-sap-btp');
    expect(preview.profile.targetSector).toBe('JOB_SAP_ERP');
    expect(preview.experiences.length).toBeGreaterThanOrEqual(2);
    expect(preview.skills.length).toBeGreaterThanOrEqual(6);
    expect(preview.privacyWarnings.length).toBeGreaterThan(0);
    expect(preview.recommendations.length).toBeGreaterThan(0);
    expect(preview.disclaimer).toBe(CAREER_SUPPORT_DISCLAIMER);

    const { data: beforeApply } = await GET('/api/myProfile()', AS_ALICE);
    expect(beforeApply.exists).toBe(false);

    // 2. Aplicar en modo MERGE diligenciando perfil + experiencias + educación + skills + guardando CV
    const parsedJson = JSON.stringify({
      profile: preview.profile,
      experiences: preview.experiences,
      educations: preview.educations,
      skills: preview.skills
    });

    const { status: apply1Status, data: apply1 } = await POST('/api/applyResumeToProfile', {
      title: 'CV Principal DOCX',
      rawText: preview.rawText,
      sourceFormat: preview.sourceFormat,
      parsedProfileJson: parsedJson,
      mergeMode: 'MERGE',
      setAsPrimary: true
    }, AS_ALICE);

    expect(apply1Status).toBe(200);
    expect(apply1.stats.mergeMode).toBe('MERGE');
    expect(apply1.stats.experiencesAdded).toBeGreaterThanOrEqual(2);
    expect(apply1.stats.educationsAdded).toBeGreaterThanOrEqual(1);
    expect(apply1.stats.skillsAdded).toBeGreaterThanOrEqual(6);
    expect(apply1.resume.isPrimary).toBe(true);
    expect(apply1.completeness.completenessPct).toBeGreaterThanOrEqual(80);
    expect(apply1.completeness.coldStartMode).toBe('FULL_PROFILE');

    // Registrar consentimiento de privacidad y verificar que MERGE no duplica ni borra consentimiento
    await POST('/api/updatePrivacyConsent', { accepted: true, retentionDays: 120 }, AS_ALICE);

    const { data: applyMergeAgain } = await POST('/api/applyResumeToProfile', {
      title: 'CV MERGE Repetido',
      rawText: preview.rawText,
      sourceFormat: 'PLAIN_TEXT',
      parsedProfileJson: parsedJson,
      mergeMode: 'MERGE',
      setAsPrimary: false
    }, AS_ALICE);
    expect(applyMergeAgain.stats.experiencesAdded).toBe(0);
    expect(applyMergeAgain.stats.educationsAdded).toBe(0);
    expect(applyMergeAgain.stats.skillsAdded).toBe(0);
    expect(applyMergeAgain.stats.skillsSkipped).toBeGreaterThanOrEqual(6);
    expect(applyMergeAgain.profile.privacyConsentAt).toBeTruthy();
    expect(applyMergeAgain.profile.retentionDays).toBe(120);

    // 3. Aplicar otro perfil en modo REPLACE -> reemplaza colecciones conservando privacidad
    const parsedFin = parseResumeToProfile(SAMPLE_CV_EN);
    const { data: applyReplace } = await POST('/api/applyResumeToProfile', {
      title: 'CV Finanzas REPLACE',
      rawText: SAMPLE_CV_EN,
      sourceFormat: 'PLAIN_TEXT',
      parsedProfileJson: JSON.stringify(parsedFin),
      mergeMode: 'REPLACE',
      setAsPrimary: true
    }, AS_ALICE);

    expect(applyReplace.profile.targetSector).toBe('JOB_BUSINESS_FINANCE');
    expect(applyReplace.profile.privacyConsentAt).toBeTruthy();
    expect(applyReplace.profile.retentionDays).toBe(120);

    const { data: aliceAfterReplace } = await GET('/api/myProfile()', AS_ALICE);
    expect(aliceAfterReplace.experiences).toHaveLength(1);
    expect(aliceAfterReplace.experiences[0].roleTitle).toContain('Financial Analyst');

    // 4. Aislamiento estricto: Bob tiene su propio perfil vacío independientemente de Alice
    const { data: bobProfile } = await GET('/api/myProfile()', AS_BOB);
    expect(bobProfile.exists).toBe(false);

    // Rechazar formato inválido vía HTTP
    await expectStatus(
      POST('/api/parseUploadedResume', {
        fileName: 'malo.jpg',
        contentBase64: Buffer.from('not-an-image').toString('base64')
      }, AS_BOB),
      [400]
    );
  });

});
