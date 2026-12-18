/**
 * Banco curado multisectorial de preguntas de entrevista escrita (Iteración 3.5).
 *
 * Cubre los 5 sectores piloto (`SOFTWARE_IT`, `BUSINESS_FINANCE`, `MARKETING_SALES`,
 * `OPERATIONS_LOGISTICS`, `EDUCATION_HEALTH`), los 4 tipos (`BEHAVIORAL`, `TECHNICAL`,
 * `ROLE_SPECIFIC`, `MIXED`) y bandas de seniority (`ENTRY`, `MID`, `SENIOR`).
 * No incluye evaluación biométrica, audio ni video.
 */
const { normalize } = require('../monitoring/matching');
const { normalizeSkill } = require('../ai/skills-taxonomy');

const PILOT_SECTORS = [
  'SOFTWARE_IT',
  'BUSINESS_FINANCE',
  'MARKETING_SALES',
  'OPERATIONS_LOGISTICS',
  'EDUCATION_HEALTH'
];

const VALID_INTERVIEW_TYPES = ['BEHAVIORAL', 'TECHNICAL', 'ROLE_SPECIFIC', 'MIXED'];
const VALID_SENIORITIES = ['INTERN', 'JUNIOR', 'MID', 'SENIOR', 'LEAD', 'EXECUTIVE'];

function mapToPilotSector(sectorOrCategory) {
  const code = String(sectorOrCategory || '').trim().toUpperCase();
  if (PILOT_SECTORS.includes(code)) return code;
  if (['JOB_SAP_ERP', 'JOB_SOFTWARE_DEV', 'JOB_CLOUD_DEVOPS', 'JOB_DATA_AI', 'JOB_CYBERSECURITY', 'JOB_PRODUCT_AGILE'].includes(code)) {
    return 'SOFTWARE_IT';
  }
  if (['JOB_BUSINESS_FINANCE', 'JOB_ADMIN_HR'].includes(code)) return 'BUSINESS_FINANCE';
  if (['JOB_MARKETING_SALES', 'JOB_DESIGN_CREATIVE'].includes(code)) return 'MARKETING_SALES';
  if (['JOB_OPERATIONS_LOGISTICS', 'JOB_ENGINEERING_INDUSTRIAL'].includes(code)) return 'OPERATIONS_LOGISTICS';
  if (['JOB_EDUCATION_LEGAL', 'JOB_HEALTH_SCIENCE'].includes(code)) return 'EDUCATION_HEALTH';

  const norm = normalize(code);
  if (/(finanz|contab|admin|recursos humanos|hr|audit|fp&a|fpa|banca)/.test(norm)) return 'BUSINESS_FINANCE';
  if (/(market|ventas|sales|comercial|seo|sem|crm|diseno|contenido)/.test(norm)) return 'MARKETING_SALES';
  if (/(operacion|logist|supply|bodega|inventar|manufactur|calidad|industria|compras)/.test(norm)) return 'OPERATIONS_LOGISTICS';
  if (/(educa|docen|salud|clinic|enferm|medic|pedagog|sst|seguridad y salud|legal)/.test(norm)) return 'EDUCATION_HEALTH';
  return 'SOFTWARE_IT';
}

function mapSeniorityBand(seniority) {
  const s = String(seniority || 'MID').trim().toUpperCase();
  if (s === 'INTERN' || s === 'JUNIOR') return 'ENTRY';
  if (s === 'SENIOR' || s === 'LEAD' || s === 'EXECUTIVE') return 'SENIOR';
  return 'MID';
}

const QUESTION_BANK = [
  // ── 1. SOFTWARE_IT ──────────────────────────────────────
  {
    id: 'SW_TECH_1',
    sector: 'SOFTWARE_IT',
    interviewType: 'TECHNICAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Arquitectura y Calidad de APIs',
    questionEs: 'Describe un incidente o cuello de botella técnico en una API o base de datos que hayas diagnosticado. ¿Qué herramientas usaste, qué cambios implementaste y cuál fue la mejora medible en latencia o estabilidad?',
    expectedSignals: ['diagnostico', 'api', 'base de datos', 'latencia', 'pruebas', 'monitoreo', 'resultado']
  },
  {
    id: 'SW_ROLE_1',
    sector: 'SOFTWARE_IT',
    interviewType: 'ROLE_SPECIFIC',
    seniorityBands: ['MID', 'SENIOR'],
    competency: 'Diseño Modular y Mantenibilidad',
    questionEs: 'Cuando heredas o evolucionas un módulo con deuda técnica sin tiempo para reescribirlo desde cero, ¿qué criterios aplicas para priorizar refactorizaciones, mantener compatibilidad y validar con pruebas automatizadas?',
    expectedSignals: ['deuda tecnica', 'refactorizacion', 'pruebas automatizadas', 'compatibilidad', 'riesgo', 'entrega']
  },
  {
    id: 'SW_BEH_1',
    sector: 'SOFTWARE_IT',
    interviewType: 'BEHAVIORAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Colaboración en Equipos Ágiles',
    questionEs: 'Cuéntame sobre un desacuerdo técnico con un par o líder sobre cómo implementar una solución. ¿Cuál era el contexto, qué evidencia presentaste, cómo llegaron a un acuerdo y qué resultó de esa decisión?',
    expectedSignals: ['contexto', 'evidencia', 'compromiso', 'decision', 'equipo', 'resultado']
  },
  {
    id: 'SW_TECH_2',
    sector: 'SOFTWARE_IT',
    interviewType: 'TECHNICAL',
    seniorityBands: ['ENTRY', 'MID'],
    competency: 'Seguridad y Control de Errores',
    questionEs: '¿Cómo proteges un servicio web frente a errores inesperados, entradas inválidas y accesos no autorizados entre usuarios? Explica un caso concreto donde aplicaste validaciones o aislamiento de datos.',
    expectedSignals: ['validacion', 'autenticacion', 'autorizacion', 'aislamiento', 'manejo de errores', 'seguridad']
  },
  {
    id: 'SW_ROLE_2',
    sector: 'SOFTWARE_IT',
    interviewType: 'ROLE_SPECIFIC',
    seniorityBands: ['SENIOR'],
    competency: 'Liderazgo Técnico y Trade-offs',
    questionEs: 'Relata una decisión arquitectónica de alto impacto en la que debiste equilibrar costo operativo, rendimiento y tiempo de salida a producción. ¿Qué alternativas evaluaste y qué impacto tuvo después de lanzar?',
    expectedSignals: ['trade-off', 'costo', 'rendimiento', 'alternativas', 'produccion', 'metricas']
  },

  // ── 2. BUSINESS_FINANCE ─────────────────────────────────
  {
    id: 'BF_TECH_1',
    sector: 'BUSINESS_FINANCE',
    interviewType: 'TECHNICAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Análisis Financiero y Presupuesto',
    questionEs: 'Describe un análisis de variaciones presupuestales o modelo financiero que hayas construido. ¿Qué fuentes de datos conciliaste, qué desviación crítica detectaste y qué acción recomendaste?',
    expectedSignals: ['presupuesto', 'variaciones', 'excel', 'conciliacion', 'kpi', 'recomendacion', 'ahorro']
  },
  {
    id: 'BF_ROLE_1',
    sector: 'BUSINESS_FINANCE',
    interviewType: 'ROLE_SPECIFIC',
    seniorityBands: ['MID', 'SENIOR'],
    competency: 'Control Interno y Cumplimiento (NIIF)',
    questionEs: 'Cuéntame sobre una auditoría, cierre contable o proceso de cumplimiento normativo con plazos estrictos. ¿Cómo organizaste la documentación, detectaste hallazgos y aseguraste cero reprocesos?',
    expectedSignals: ['cierre', 'cumplimiento', 'niif', 'auditoria', 'control', 'plazos', 'precision']
  },
  {
    id: 'BF_BEH_1',
    sector: 'BUSINESS_FINANCE',
    interviewType: 'BEHAVIORAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Comunicación Ejecutiva de Datos',
    questionEs: 'Relata una situación en la que tuviste que explicar cifras complejas o un recorte presupuestal a un área no financiera. ¿Cómo adaptaste el mensaje y qué decisión lograstes facilitar?',
    expectedSignals: ['stakeholders', 'claridad', 'indicadores', 'negociacion', 'decision', 'impacto']
  },
  {
    id: 'BF_ROLE_2',
    sector: 'BUSINESS_FINANCE',
    interviewType: 'ROLE_SPECIFIC',
    seniorityBands: ['ENTRY', 'MID'],
    competency: 'Automatización de Reportes Administrativos',
    questionEs: '¿Has optimizado alguna vez un reporte administrativo o financiero manual que consumía mucho tiempo operativo? Detalla qué proceso cambiaste y cuánto tiempo o error lograste reducir.',
    expectedSignals: ['automatizacion', 'reporte', 'proceso', 'horas', 'reduccion de errores', 'indicadores']
  },

  // ── 3. MARKETING_SALES ──────────────────────────────────
  {
    id: 'MS_TECH_1',
    sector: 'MARKETING_SALES',
    interviewType: 'TECHNICAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Embudo de Conversión y Analítica',
    questionEs: 'Describe una campaña digital o estrategia comercial en la que analizaste métricas de embudo (CAC, tasa de conversión o ROI). ¿Qué hipótesis probaste y qué resultado obtuviste?',
    expectedSignals: ['conversion', 'roi', 'cac', 'analitica', 'hipotesis', 'optimizacion', 'resultado']
  },
  {
    id: 'MS_ROLE_1',
    sector: 'MARKETING_SALES',
    interviewType: 'ROLE_SPECIFIC',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Gestión de Pipeline y Cierre Comercial',
    questionEs: 'Cuéntame cómo gestionas un pipeline comercial o una cuenta B2B difícil desde la prospección hasta el cierre usando CRM. Comparte un ejemplo real de objeción superada y cifra alcanzada.',
    expectedSignals: ['crm', 'pipeline', 'prospeccion', 'objeciones', 'cierre', 'cuota', 'clientes']
  },
  {
    id: 'MS_BEH_1',
    sector: 'MARKETING_SALES',
    interviewType: 'BEHAVIORAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Aprendizaje de Campañas Fallidas',
    questionEs: 'Relata una campaña o lanzamiento comercial que no alcanzó la meta esperada. ¿Cómo diagnosticaste las causas, qué ajustaste rápidamente y qué aprendizaje medible aplicaste después?',
    expectedSignals: ['diagnostico', 'ajuste', 'aprendizaje', 'metricas', 'equipo', 'mejora']
  },
  {
    id: 'MS_ROLE_2',
    sector: 'MARKETING_SALES',
    interviewType: 'ROLE_SPECIFIC',
    seniorityBands: ['MID', 'SENIOR'],
    competency: 'Posicionamiento y Demanda Orgánica/Paga',
    questionEs: 'Cuando cuentas con presupuesto limitado para captar leads calificados, ¿cómo priorizas entre canales SEO, SEM, contenido y alianzas? Ilustra con una experiencia previa y sus métricas.',
    expectedSignals: ['seo', 'sem', 'leads', 'presupuesto', 'priorizacion', 'cpl', 'impacto']
  },

  // ── 4. OPERATIONS_LOGISTICS ─────────────────────────────
  {
    id: 'OL_TECH_1',
    sector: 'OPERATIONS_LOGISTICS',
    interviewType: 'TECHNICAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Control de Inventarios y Abastecimiento',
    questionEs: 'Describe cómo abordaste un quiebre de stock, sobrestock o retraso crítico en la cadena de suministro. ¿Qué indicadores revisaste, cómo coordinaste proveedores y cuál fue el impacto en nivel de servicio?',
    expectedSignals: ['inventario', 'stock', 'proveedores', 'nivel de servicio', 'otif', 'lead time', 'solucion']
  },
  {
    id: 'OL_ROLE_1',
    sector: 'OPERATIONS_LOGISTICS',
    interviewType: 'ROLE_SPECIFIC',
    seniorityBands: ['MID', 'SENIOR'],
    competency: 'Mejora Continua y Eficiencia Operativa',
    questionEs: 'Cuéntame sobre un cuello de botella operativo en bodega, despacho o producción que hayas optimizado con metodologías Lean o rediseño de flujo. ¿Qué mediste antes y después del cambio?',
    expectedSignals: ['cuello de botella', 'lean', 'flujo', 'tiempos', 'costos', 'calidad', 'indicadores']
  },
  {
    id: 'OL_BEH_1',
    sector: 'OPERATIONS_LOGISTICS',
    interviewType: 'BEHAVIORAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Gestión Bajo Presión Operativa',
    questionEs: 'Relata una jornada con picos inesperados de demanda o fallas logísticas urgentes. ¿Cómo priorizaste recursos, comunicaste a clientes internos y garantizaste las entregas sin comprometer seguridad ni calidad?',
    expectedSignals: ['priorizacion', 'urgencia', 'coordinacion', 'seguridad', 'entregas', 'resultado']
  },
  {
    id: 'OL_ROLE_2',
    sector: 'OPERATIONS_LOGISTICS',
    interviewType: 'ROLE_SPECIFIC',
    seniorityBands: ['ENTRY', 'MID'],
    competency: 'Calidad y Trazabilidad de Órdenes',
    questionEs: '¿Qué controles consideras esenciales para garantizar exactitud de inventario y trazabilidad en despachos? Describe un caso donde redujiste devoluciones o errores de alistamiento.',
    expectedSignals: ['trazabilidad', 'exactitud', 'calidad', 'devoluciones', 'kpi', 'auditoria']
  },

  // ── 5. EDUCATION_HEALTH ─────────────────────────────────
  {
    id: 'EH_TECH_1',
    sector: 'EDUCATION_HEALTH',
    interviewType: 'TECHNICAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Diseño Pedagógico o Protocolo de Atención',
    questionEs: 'Describe un programa formativo, plan de clase o protocolo de atención/seguridad en salud que hayas diseñado o actualizado. ¿Cómo evaluaste su comprensión o adherencia y qué resultados obtuviste?',
    expectedSignals: ['protocolo', 'evaluacion', 'adherencia', 'participantes', 'aprendizaje', 'resultado']
  },
  {
    id: 'EH_ROLE_1',
    sector: 'EDUCATION_HEALTH',
    interviewType: 'ROLE_SPECIFIC',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Seguimiento Individualizado y Calidad Humana',
    questionEs: 'Cuéntame sobre una situación en la que adaptaste tu metodología o plan de acompañamiento para atender a un estudiante, paciente o trabajador con barreras particulares. ¿Qué ajuste hiciste y qué cambió?',
    expectedSignals: ['adaptacion', 'seguimiento', 'empatia', 'evidencia', 'etica', 'mejora']
  },
  {
    id: 'EH_BEH_1',
    sector: 'EDUCATION_HEALTH',
    interviewType: 'BEHAVIORAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Comunicación Asertiva y Trabajo Interdisciplinario',
    questionEs: 'Relata un caso en que debiste coordinar con profesionales de otras áreas o familias en un contexto sensible. ¿Cómo manejaste la comunicación clara, el respeto y la resolución oportuna?',
    expectedSignals: ['coordinacion', 'comunicacion', 'respeto', 'interdisciplinario', 'acuerdo', 'resultado']
  },
  {
    id: 'EH_ROLE_2',
    sector: 'EDUCATION_HEALTH',
    interviewType: 'ROLE_SPECIFIC',
    seniorityBands: ['MID', 'SENIOR'],
    competency: 'Cumplimiento Normativo y Seguridad',
    questionEs: '¿Cómo aseguras el cumplimiento de estándares de calidad, seguridad y confidencialidad (como historias, evaluaciones o normativas SST) en tu trabajo diario? Ilustra con un ejemplo concreto.',
    expectedSignals: ['confidencialidad', 'normativa', 'seguridad', 'registro', 'prevencion', 'indicador']
  },

  // ── TRANSVERSAL (CROSS_SECTOR) ──────────────────────────
  {
    id: 'CS_BEH_1',
    sector: 'CROSS_SECTOR',
    interviewType: 'BEHAVIORAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Resolución Autónoma de Problemas',
    questionEs: 'Describe un problema complejo o ambiguo que hayas resuelto con recursos limitados. ¿Cuál era la situación, qué tarea asumiste, qué pasos ejecutaste personalmente y qué impacto medible lograste?',
    expectedSignals: ['situacion', 'objetivo', 'accion', 'recursos', 'analisis', 'resultado']
  },
  {
    id: 'CS_BEH_2',
    sector: 'CROSS_SECTOR',
    interviewType: 'BEHAVIORAL',
    seniorityBands: ['ENTRY', 'MID', 'SENIOR'],
    competency: 'Aprendizaje Rápido y Adaptabilidad',
    questionEs: 'Cuéntame de una ocasión reciente en la que tuviste que dominar una herramienta, proceso o normativa nueva en poco tiempo para sacar adelante un entregable. ¿Cómo te organizaste y qué lograste?',
    expectedSignals: ['aprendizaje', 'plan', 'herramienta', 'entregable', 'plazo', 'resultado']
  },
  {
    id: 'CS_ROLE_1',
    sector: 'CROSS_SECTOR',
    interviewType: 'ROLE_SPECIFIC',
    seniorityBands: ['MID', 'SENIOR'],
    competency: 'Priorización de Múltiples Entregables',
    questionEs: 'Cuando tienes varios requerimientos urgentes compitiendo por tu tiempo en la misma semana, ¿qué criterio aplicas para priorizar, negociar plazos y mantener la calidad? Da un ejemplo real.',
    expectedSignals: ['priorizacion', 'impacto', 'plazos', 'comunicacion', 'calidad', 'cumplimiento']
  }
];

function sanitizeSignalsForColumn(signals) {
  const clean = [];
  const seen = new Set();
  for (const raw of signals || []) {
    const s = String(raw || '').trim();
    if (!s) continue;
    const key = normalize(s);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    clean.push(s.slice(0, 80));
    if (JSON.stringify(clean).length > 900) {
      clean.pop();
      break;
    }
  }
  return clean;
}

/**
 * Construye una pregunta contextualizada orientada a una competencia específica
 * (brecha detectada del análisis de CV, competencia clave de vacante o skill del perfil).
 */
function buildSkillTargetedQuestion({
  skillName,
  targetRole = 'el rol objetivo',
  seniority = 'MID',
  isGap = false,
  interviewType = 'MIXED',
  sourcePrefix = 'JOB_SKILL'
}) {
  const cleanSkill = String(skillName || '').trim() || 'competencia clave';
  const roleLabel = String(targetRole || 'este cargo').trim();
  const band = mapSeniorityBand(seniority);
  const trace = `${sourcePrefix}:${cleanSkill}`.slice(0, 255);

  let questionText;
  let expectedSignals;

  if (isGap) {
    questionText = `La vacante para ${roleLabel} prioriza "${cleanSkill}", que aún no aparece destacada en tu hoja de vida. `
      + `¿Qué experiencia transferible, proyecto práctico o plan concreto de dominio aplicarías para responder en los primeros 90 días usando ${cleanSkill}?`;
    expectedSignals = sanitizeSignalsForColumn([
      cleanSkill,
      'experiencia transferible',
      'plan',
      'practica',
      'entregable',
      'resultado'
    ]);
  } else if (interviewType === 'BEHAVIORAL') {
    questionText = `Cuéntame mediante un caso STAR real cómo aplicaste "${cleanSkill}" para resolver un reto importante como ${roleLabel}. `
      + 'Detalla el contexto, tu acción directa y el resultado medible obtenido.';
    expectedSignals = sanitizeSignalsForColumn([
      cleanSkill,
      'contexto',
      'accion',
      'decision',
      'metricas',
      'resultado'
    ]);
  } else {
    const depthCue = band === 'SENIOR'
      ? 'decisiones técnicas/estratégicas, riesgos mitigados y métricas de impacto'
      : 'pasos de implementación, validaciones realizadas y resultado alcanzado';
    questionText = `En el contexto del cargo ${roleLabel}, describe una experiencia práctica en la que hayas utilizado "${cleanSkill}". `
      + `Explica los ${depthCue}.`;
    expectedSignals = sanitizeSignalsForColumn([
      cleanSkill,
      'implementacion',
      'validacion',
      'riesgos',
      'metricas',
      'impacto'
    ]);
  }

  return {
    competency: cleanSkill.slice(0, 120),
    questionText: questionText.slice(0, 1000),
    expectedSignals,
    sourceTrace: trace
  };
}

function scoreBankCandidate(item, { sector, band, interviewType }) {
  let score = 0;
  if (item.sector === sector) score += 10;
  else if (item.sector === 'CROSS_SECTOR') score += 3;
  else return -1;

  if (item.seniorityBands.includes(band)) score += 4;
  if (interviewType === 'MIXED') {
    score += 3;
  } else if (item.interviewType === interviewType) {
    score += 6;
  } else if (item.interviewType === 'BEHAVIORAL' && interviewType === 'ROLE_SPECIFIC') {
    score += 1;
  }
  return score;
}

/**
 * Selecciona entre 3 y 6 preguntas trazables combinando:
 * 1) Brechas del análisis CV vs. vacante (`JOB_GAP:<skill>`)
 * 2) Competencias de la vacante (`JOB_SKILL:<skill>`) o del perfil (`PROFILE_SKILL:<skill>`)
 * 3) Banco curado multisectorial (`QUESTION_BANK:<sector>:<seniority>`)
 */
function selectQuestionsForSession({
  targetRole = 'Profesional',
  targetSector = 'SOFTWARE_IT',
  seniority = 'MID',
  interviewType = 'MIXED',
  questionCount = 5,
  gapSkills = [],
  jobSkills = [],
  profileSkills = []
} = {}) {
  const count = Math.max(3, Math.min(6, Number(questionCount) || 5));
  const pilotSector = mapToPilotSector(targetSector);
  const effSeniority = VALID_SENIORITIES.includes(String(seniority || '').toUpperCase())
    ? String(seniority).toUpperCase()
    : 'MID';
  const effType = VALID_INTERVIEW_TYPES.includes(String(interviewType || '').toUpperCase())
    ? String(interviewType).toUpperCase()
    : 'MIXED';
  const band = mapSeniorityBand(effSeniority);

  const selected = [];
  const usedCompetencies = new Set();

  const tryPushSkill = (skillName, isGap, sourcePrefix) => {
    if (selected.length >= count) return false;
    const raw = typeof skillName === 'string' ? skillName : (skillName && skillName.name);
    const clean = String(raw || '').trim();
    if (!clean) return false;
    const normKey = normalizeSkill(clean) || normalize(clean);
    if (!normKey || usedCompetencies.has(normKey)) return false;

    const q = buildSkillTargetedQuestion({
      skillName: clean,
      targetRole,
      seniority: effSeniority,
      isGap,
      interviewType: effType,
      sourcePrefix
    });
    usedCompetencies.add(normKey);
    selected.push({
      ...q,
      questionCategory: isGap ? 'TECHNICAL' : (effType === 'BEHAVIORAL' ? 'BEHAVIORAL' : 'TECHNICAL')
    });
    return true;
  };

  // 1. Brechas detectadas en CV vs. Vacante (máx 2, o 1 si solo 3 preguntas)
  const maxGaps = count <= 3 ? 1 : 2;
  let addedGaps = 0;
  for (const gap of gapSkills || []) {
    if (addedGaps >= maxGaps || selected.length >= count) break;
    if (tryPushSkill(gap, true, 'JOB_GAP')) addedGaps++;
  }

  // 2. Competencias clave de la vacante (o del perfil si es práctica libre)
  const maxSkillQuestions = count <= 3 ? 1 : 2;
  let addedSkills = 0;
  const skillPool = (jobSkills && jobSkills.length)
    ? jobSkills.map((s) => ({ skill: s, prefix: 'JOB_SKILL' }))
    : (profileSkills || []).map((s) => ({ skill: s, prefix: 'PROFILE_SKILL' }));

  for (const entry of skillPool) {
    if (addedSkills >= maxSkillQuestions || selected.length >= count) break;
    if (tryPushSkill(entry.skill, false, entry.prefix)) addedSkills++;
  }

  // 3. Banco multisectorial curado
  const rankedBank = QUESTION_BANK
    .map((item) => ({
      item,
      rankScore: scoreBankCandidate(item, { sector: pilotSector, band, interviewType: effType })
    }))
    .filter((entry) => entry.rankScore >= 0)
    .sort((a, b) => b.rankScore - a.rankScore);

  // En modo MIXED aseguramos al menos 1 pregunta BEHAVIORAL pura
  if (effType === 'MIXED' && !selected.some((q) => q.questionCategory === 'BEHAVIORAL') && selected.length < count) {
    const behavioralEntry = rankedBank.find((e) => e.item.interviewType === 'BEHAVIORAL'
      && !usedCompetencies.has(normalize(e.item.competency)));
    if (behavioralEntry) {
      const it = behavioralEntry.item;
      usedCompetencies.add(normalize(it.competency));
      selected.push({
        competency: it.competency.slice(0, 120),
        questionText: it.questionEs.slice(0, 1000),
        expectedSignals: sanitizeSignalsForColumn(it.expectedSignals),
        sourceTrace: `QUESTION_BANK:${pilotSector}:${effSeniority}`.slice(0, 255),
        questionCategory: it.interviewType
      });
    }
  }

  for (const { item } of rankedBank) {
    if (selected.length >= count) break;
    const compKey = normalize(item.competency);
    if (usedCompetencies.has(compKey)) continue;
    usedCompetencies.add(compKey);
    selected.push({
      competency: item.competency.slice(0, 120),
      questionText: item.questionEs.slice(0, 1000),
      expectedSignals: sanitizeSignalsForColumn(item.expectedSignals),
      sourceTrace: `QUESTION_BANK:${item.sector === 'CROSS_SECTOR' ? pilotSector : item.sector}:${effSeniority}`.slice(0, 255),
      questionCategory: item.interviewType
    });
  }

  return selected.slice(0, count).map((q, idx) => {
    const signals = sanitizeSignalsForColumn(q.expectedSignals);
    return {
      orderIndex: idx + 1,
      competency: q.competency,
      questionText: q.questionText,
      expectedSignals: signals,
      expectedSignalsJson: JSON.stringify(signals),
      sourceTrace: q.sourceTrace
    };
  });
}

module.exports = {
  PILOT_SECTORS,
  VALID_INTERVIEW_TYPES,
  VALID_SENIORITIES,
  QUESTION_BANK,
  mapToPilotSector,
  mapSeniorityBand,
  buildSkillTargetedQuestion,
  selectQuestionsForSession
};
