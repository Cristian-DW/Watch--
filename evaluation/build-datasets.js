/**
 * Generador reproducible de los 6 datasets experimentales en `evaluation/datasets/` (Iteración 4.1).
 *
 * Combina:
 *  - Instantánea pública real (`REAL_PUBLIC_SNAPSHOT`, capturada 2026-12-21 desde
 *    `jobicy`, `remotive` y `arbeitnow`).
 *  - Vacantes sintéticas documentadas ES/EN (`SYNTHETIC_DOCUMENTED`) para equilibrar
 *    los 5 sectores piloto, incluir escenarios bilingües y *hard negatives* realistas.
 *
 * Los juicios de relevancia graduada (0/1/2) se definen a priori según los criterios
 * operativos de la Tabla 2 de `docs/evaluation/protocol.md`, sin utilizar salidas del ranker.
 */
const fs = require('fs');
const path = require('path');
const { enrichJobPosting } = require('../srv/monitoring/job-enricher');
const { validateJobUrl } = require('../srv/monitoring/url-validator');
const { findForbiddenSensitiveKeys, sanitizeSensitiveText } = require('../srv/ai/guardrails');

const OUT_DIR = path.join(__dirname, 'datasets');
const RAW_SNAPSHOT_PATH = path.join(OUT_DIR, '_real-snapshot-raw.json');
const CAPTURED_AT = '2026-12-21';

// ── 1. 15 Perfiles sintéticos documentados (5 validation + 10 test) ──
const PROFILES = [
  // SECTOR 1: SOFTWARE_IT
  {
    id: 'p-sw-val-1',
    split: 'validation',
    sector: 'SOFTWARE_IT',
    watch: { name: 'Arquitecto SAP BTP', query: 'SAP BTP', location: 'Colombia', workMode: 'REMOTE', seniority: 'SENIOR', category: 'JOB_SAP_ERP' },
    profile: {
      headline: 'Arquitecto de Soluciones SAP BTP & CAP',
      summary: 'Especialista en desarrollo cloud sobre SAP Business Technology Platform, servicios OData v4 con Node.js, modelado CDS y despliegue en SAP HANA Cloud.',
      targetRoles: 'SAP BTP Architect, SAP CAP Developer',
      targetSector: 'JOB_SAP_ERP',
      seniority: 'SENIOR',
      preferredWorkMode: 'REMOTE',
      preferredLocations: 'Colombia, Remote'
    },
    skills: [
      { name: 'SAP BTP', normalizedName: 'sap btp', category: 'TECHNICAL', level: 'EXPERT', years: 4 },
      { name: 'SAP CAP', normalizedName: 'sap cap', category: 'TECHNICAL', level: 'EXPERT', years: 4 },
      { name: 'Node.js', normalizedName: 'node js', category: 'TECHNICAL', level: 'ADVANCED', years: 5 },
      { name: 'SAP HANA', normalizedName: 'sap hana', category: 'TECHNICAL', level: 'ADVANCED', years: 3 },
      { name: 'OData', normalizedName: 'odata', category: 'TECHNICAL', level: 'ADVANCED', years: 4 }
    ],
    experiences: [{ roleTitle: 'SAP BTP Lead Developer', organization: 'Andes Cloud', sector: 'SOFTWARE_IT', startDate: '2022-01-01', isCurrent: true }],
    educations: [{ institution: 'Universidad Nacional', degree: 'Pregrado', fieldOfStudy: 'Ingeniería de Sistemas', startYear: 2014, endYear: 2019 }]
  },
  {
    id: 'p-sw-test-1',
    split: 'test',
    sector: 'SOFTWARE_IT',
    watch: { name: 'Desarrollador Backend Node.js', query: 'desarrollador backend', location: 'Bogotá', workMode: 'REMOTE', seniority: 'MID', category: 'JOB_SOFTWARE_DEV' },
    profile: {
      headline: 'Ingeniero Backend TypeScript & Node.js',
      summary: 'Construcción de microservicios REST y APIs escalables con Node.js, TypeScript, PostgreSQL, Docker y pruebas automatizadas con Jest.',
      targetRoles: 'Backend Developer, Node.js Engineer',
      targetSector: 'JOB_SOFTWARE_DEV',
      seniority: 'MID',
      preferredWorkMode: 'REMOTE',
      preferredLocations: 'Bogotá, Colombia, Remote'
    },
    skills: [
      { name: 'Node.js', normalizedName: 'node js', category: 'TECHNICAL', level: 'ADVANCED', years: 3 },
      { name: 'TypeScript', normalizedName: 'typescript', category: 'TECHNICAL', level: 'ADVANCED', years: 3 },
      { name: 'SQL', normalizedName: 'sql', category: 'TECHNICAL', level: 'INTERMEDIATE', years: 3 },
      { name: 'REST API', normalizedName: 'rest api', category: 'TECHNICAL', level: 'ADVANCED', years: 3 },
      { name: 'Docker', normalizedName: 'docker', category: 'TOOL', level: 'INTERMEDIATE', years: 2 }
    ],
    experiences: [{ roleTitle: 'Backend Developer', organization: 'NovaSoft', sector: 'SOFTWARE_IT', startDate: '2023-01-01', isCurrent: true }],
    educations: [{ institution: 'Politécnico Grancolombiano', degree: 'Pregrado', fieldOfStudy: 'Ingeniería de Software', startYear: 2018, endYear: 2022 }]
  },
  {
    id: 'p-sw-test-2',
    split: 'test',
    sector: 'SOFTWARE_IT',
    watch: { name: 'Ingeniero de Datos y Analítica', query: 'ingeniero datos python', location: 'Medellín', workMode: 'HYBRID', seniority: 'SENIOR', category: 'JOB_DATA_AI' },
    profile: {
      headline: 'Senior Data Engineer & Analytics',
      summary: 'Diseño de pipelines ETL/ELT, modelado dimensional, Python, SQL, Power BI y automatización analítica en la nube.',
      targetRoles: 'Data Engineer, Analytics Engineer',
      targetSector: 'JOB_DATA_AI',
      seniority: 'SENIOR',
      preferredWorkMode: 'HYBRID',
      preferredLocations: 'Medellín, Colombia'
    },
    skills: [
      { name: 'Python', normalizedName: 'python', category: 'TECHNICAL', level: 'EXPERT', years: 5 },
      { name: 'SQL', normalizedName: 'sql', category: 'TECHNICAL', level: 'EXPERT', years: 6 },
      { name: 'Power BI', normalizedName: 'power bi', category: 'TOOL', level: 'ADVANCED', years: 4 },
      { name: 'Docker', normalizedName: 'docker', category: 'TOOL', level: 'INTERMEDIATE', years: 2 },
      { name: 'CI/CD', normalizedName: 'ci cd', category: 'TOOL', level: 'INTERMEDIATE', years: 2 }
    ],
    experiences: [{ roleTitle: 'Senior Data Engineer', organization: 'DataCol', sector: 'SOFTWARE_IT', startDate: '2021-03-01', isCurrent: true }],
    educations: [{ institution: 'Universidad de Antioquia', degree: 'Maestría', fieldOfStudy: 'Ciencia de Datos', startYear: 2020, endYear: 2022 }]
  },

  // SECTOR 2: BUSINESS_FINANCE
  {
    id: 'p-bf-val-1',
    split: 'validation',
    sector: 'BUSINESS_FINANCE',
    watch: { name: 'Analista Financiero FP&A', query: 'analista financiero presupuesto', location: 'Bogotá', workMode: 'HYBRID', seniority: 'MID', category: 'JOB_BUSINESS_FINANCE' },
    profile: {
      headline: 'Analista de Planeación Financiera (FP&A)',
      summary: 'Modelación financiera, control presupuestal, análisis de variaciones mensuales, reportes ejecutivos en Excel avanzado y Power BI bajo NIIF.',
      targetRoles: 'Financial Analyst, FP&A Analyst',
      targetSector: 'JOB_BUSINESS_FINANCE',
      seniority: 'MID',
      preferredWorkMode: 'HYBRID',
      preferredLocations: 'Bogotá, Colombia'
    },
    skills: [
      { name: 'FP&A', normalizedName: 'fp a', category: 'DOMAIN', level: 'ADVANCED', years: 3 },
      { name: 'Financial Modeling', normalizedName: 'financial modeling', category: 'DOMAIN', level: 'ADVANCED', years: 3 },
      { name: 'Microsoft Excel', normalizedName: 'microsoft excel', category: 'TOOL', level: 'EXPERT', years: 5 },
      { name: 'Power BI', normalizedName: 'power bi', category: 'TOOL', level: 'INTERMEDIATE', years: 2 },
      { name: 'KPIs', normalizedName: 'kpis', category: 'DOMAIN', level: 'ADVANCED', years: 3 }
    ],
    experiences: [{ roleTitle: 'Analista FP&A', organization: 'Grupo Financiero Capital', sector: 'BUSINESS_FINANCE', startDate: '2023-02-01', isCurrent: true }],
    educations: [{ institution: 'Universidad de los Andes', degree: 'Pregrado', fieldOfStudy: 'Finanzas', startYear: 2017, endYear: 2021 }]
  },
  {
    id: 'p-bf-test-1',
    split: 'test',
    sector: 'BUSINESS_FINANCE',
    watch: { name: 'Auditor Interno y Contabilidad', query: 'auditor contable niif', location: 'Bogotá', workMode: 'ONSITE', seniority: 'SENIOR', category: 'JOB_BUSINESS_FINANCE' },
    profile: {
      headline: 'Auditor Senior & Cumplimiento NIIF',
      summary: 'Liderazgo de auditoría financiera externa e interna, evaluación de control interno, conciliaciones y aplicación normativa NIIF / IFRS.',
      targetRoles: 'Senior Auditor, Accounting Manager',
      targetSector: 'JOB_BUSINESS_FINANCE',
      seniority: 'SENIOR',
      preferredWorkMode: 'ONSITE',
      preferredLocations: 'Bogotá, Colombia'
    },
    skills: [
      { name: 'Financial Audit', normalizedName: 'financial audit', category: 'DOMAIN', level: 'EXPERT', years: 6 },
      { name: 'NIIF / IFRS', normalizedName: 'niif ifrs', category: 'DOMAIN', level: 'EXPERT', years: 5 },
      { name: 'Microsoft Excel', normalizedName: 'microsoft excel', category: 'TOOL', level: 'ADVANCED', years: 6 },
      { name: 'SQL', normalizedName: 'sql', category: 'TECHNICAL', level: 'BASIC', years: 1 },
      { name: 'KPIs', normalizedName: 'kpis', category: 'DOMAIN', level: 'ADVANCED', years: 4 }
    ],
    experiences: [{ roleTitle: 'Auditor Senior', organization: 'Auditores Asociados', sector: 'BUSINESS_FINANCE', startDate: '2020-05-01', isCurrent: true }],
    educations: [{ institution: 'Universidad Javeriana', degree: 'Pregrado', fieldOfStudy: 'Contaduría Pública', startYear: 2014, endYear: 2019 }]
  },
  {
    id: 'p-bf-test-2',
    split: 'test',
    sector: 'BUSINESS_FINANCE',
    watch: { name: 'Asistente Administrativo y Tesorería', query: 'asistente administrativo tesoreria', location: 'Cali', workMode: 'HYBRID', seniority: 'JUNIOR', category: 'JOB_ADMIN_HR' },
    profile: {
      headline: 'Asistente Administrativo y Control de Tesorería',
      summary: 'Apoyo en facturación, flujo de caja, conciliación bancaria, organización documental e indicadores administrativos.',
      targetRoles: 'Administrative Assistant, Treasury Analyst',
      targetSector: 'JOB_ADMIN_HR',
      seniority: 'JUNIOR',
      preferredWorkMode: 'HYBRID',
      preferredLocations: 'Cali, Colombia'
    },
    skills: [
      { name: 'Microsoft Excel', normalizedName: 'microsoft excel', category: 'TOOL', level: 'INTERMEDIATE', years: 2 },
      { name: 'KPIs', normalizedName: 'kpis', category: 'DOMAIN', level: 'BASIC', years: 1 },
      { name: 'Communication', normalizedName: 'communication', category: 'SOFT', level: 'ADVANCED', years: 2 },
      { name: 'FP&A', normalizedName: 'fp a', category: 'DOMAIN', level: 'BASIC', years: 1 }
    ],
    experiences: [{ roleTitle: 'Auxiliar Administrativo', organization: 'Valle Servicios', sector: 'BUSINESS_FINANCE', startDate: '2024-01-15', isCurrent: true }],
    educations: [{ institution: 'Universidad del Valle', degree: 'Tecnología', fieldOfStudy: 'Administración de Empresas', startYear: 2021, endYear: 2023 }]
  },

  // SECTOR 3: MARKETING_SALES
  {
    id: 'p-ms-val-1',
    split: 'validation',
    sector: 'MARKETING_SALES',
    watch: { name: 'Especialista Marketing Digital SEO', query: 'marketing digital seo', location: 'Colombia', workMode: 'REMOTE', seniority: 'MID', category: 'JOB_MARKETING_SALES' },
    profile: {
      headline: 'Digital Marketing & Growth Specialist',
      summary: 'Gestión de campañas SEO, SEM, Google Analytics y contenidos orientados a adquisición orgánica y mejora de tasa de conversión.',
      targetRoles: 'Digital Marketing Specialist, SEO Manager',
      targetSector: 'JOB_MARKETING_SALES',
      seniority: 'MID',
      preferredWorkMode: 'REMOTE',
      preferredLocations: 'Colombia, Remote'
    },
    skills: [
      { name: 'Digital Marketing', normalizedName: 'digital marketing', category: 'DOMAIN', level: 'ADVANCED', years: 3 },
      { name: 'SEO', normalizedName: 'seo', category: 'DOMAIN', level: 'ADVANCED', years: 3 },
      { name: 'SEM', normalizedName: 'sem', category: 'DOMAIN', level: 'INTERMEDIATE', years: 2 },
      { name: 'Google Analytics', normalizedName: 'google analytics', category: 'TOOL', level: 'ADVANCED', years: 3 },
      { name: 'Content Marketing', normalizedName: 'content marketing', category: 'DOMAIN', level: 'ADVANCED', years: 3 }
    ],
    experiences: [{ roleTitle: 'Especialista SEO', organization: 'Impulso Digital', sector: 'MARKETING_SALES', startDate: '2023-01-01', isCurrent: true }],
    educations: [{ institution: 'Universidad Externado', degree: 'Pregrado', fieldOfStudy: 'Mercadeo', startYear: 2018, endYear: 2022 }]
  },
  {
    id: 'p-ms-test-1',
    split: 'test',
    sector: 'MARKETING_SALES',
    watch: { name: 'Ejecutivo Comercial B2B', query: 'ejecutivo ventas b2b crm', location: 'Bogotá', workMode: 'HYBRID', seniority: 'SENIOR', category: 'JOB_MARKETING_SALES' },
    profile: {
      headline: 'Senior B2B Account Executive',
      summary: 'Desarrollo de cuentas corporativas SaaS y servicios, prospección consultiva, gestión de pipeline en CRM y cierre comercial orientado a ROI.',
      targetRoles: 'Account Executive, B2B Sales Manager',
      targetSector: 'JOB_MARKETING_SALES',
      seniority: 'SENIOR',
      preferredWorkMode: 'HYBRID',
      preferredLocations: 'Bogotá, Colombia'
    },
    skills: [
      { name: 'B2B Sales', normalizedName: 'b2b sales', category: 'DOMAIN', level: 'EXPERT', years: 5 },
      { name: 'CRM', normalizedName: 'crm', category: 'TOOL', level: 'ADVANCED', years: 5 },
      { name: 'KPIs', normalizedName: 'kpis', category: 'DOMAIN', level: 'ADVANCED', years: 4 },
      { name: 'Communication', normalizedName: 'communication', category: 'SOFT', level: 'EXPERT', years: 5 }
    ],
    experiences: [{ roleTitle: 'Account Executive B2B', organization: 'Soluciones Latam', sector: 'MARKETING_SALES', startDate: '2021-01-01', isCurrent: true }],
    educations: [{ institution: 'CESA', degree: 'Pregrado', fieldOfStudy: 'Administración de Empresas', startYear: 2015, endYear: 2019 }]
  },
  {
    id: 'p-ms-test-2',
    split: 'test',
    sector: 'MARKETING_SALES',
    watch: { name: 'Analista de Contenidos y Growth', query: 'contenido redes analitica', location: 'Colombia', workMode: 'REMOTE', seniority: 'JUNIOR', category: 'JOB_MARKETING_SALES' },
    profile: {
      headline: 'Junior Content & Social Media Analyst',
      summary: 'Redacción estratégica de contenidos digitales, SEO editorial, medición de campañas en Google Analytics y apoyo en embudos digitales.',
      targetRoles: 'Content Specialist, Junior Marketing Analyst',
      targetSector: 'JOB_MARKETING_SALES',
      seniority: 'JUNIOR',
      preferredWorkMode: 'REMOTE',
      preferredLocations: 'Colombia, Remote'
    },
    skills: [
      { name: 'Content Marketing', normalizedName: 'content marketing', category: 'DOMAIN', level: 'INTERMEDIATE', years: 1.5 },
      { name: 'SEO', normalizedName: 'seo', category: 'DOMAIN', level: 'BASIC', years: 1 },
      { name: 'Google Analytics', normalizedName: 'google analytics', category: 'TOOL', level: 'INTERMEDIATE', years: 1 },
      { name: 'Digital Marketing', normalizedName: 'digital marketing', category: 'DOMAIN', level: 'INTERMEDIATE', years: 1.5 }
    ],
    experiences: [{ roleTitle: 'Practicante de Mercadeo Digital', organization: 'Agencia Creativa', sector: 'MARKETING_SALES', startDate: '2024-06-01', isCurrent: true }],
    educations: [{ institution: 'Universidad de La Sabana', degree: 'Pregrado', fieldOfStudy: 'Comunicación Social', startYear: 2020, endYear: 2024 }]
  },

  // SECTOR 4: OPERATIONS_LOGISTICS
  {
    id: 'p-ol-val-1',
    split: 'validation',
    sector: 'OPERATIONS_LOGISTICS',
    watch: { name: 'Coordinador Logística y Supply Chain', query: 'logistica inventarios abastecimiento', location: 'Bogotá', workMode: 'ONSITE', seniority: 'MID', category: 'JOB_OPERATIONS_LOGISTICS' },
    profile: {
      headline: 'Coordinador de Logística e Inventarios',
      summary: 'Gestión de abastecimiento, control de inventarios, coordinación de transporte, nivel de servicio OTIF y mejora continua con Excel y KPIs.',
      targetRoles: 'Logistics Coordinator, Supply Chain Analyst',
      targetSector: 'JOB_OPERATIONS_LOGISTICS',
      seniority: 'MID',
      preferredWorkMode: 'ONSITE',
      preferredLocations: 'Bogotá, Colombia'
    },
    skills: [
      { name: 'Supply Chain', normalizedName: 'supply chain', category: 'DOMAIN', level: 'ADVANCED', years: 3 },
      { name: 'Inventory Management', normalizedName: 'inventory management', category: 'DOMAIN', level: 'ADVANCED', years: 3 },
      { name: 'Logistics', normalizedName: 'logistics', category: 'DOMAIN', level: 'ADVANCED', years: 3 },
      { name: 'KPIs', normalizedName: 'kpis', category: 'DOMAIN', level: 'INTERMEDIATE', years: 2 },
      { name: 'Microsoft Excel', normalizedName: 'microsoft excel', category: 'TOOL', level: 'ADVANCED', years: 4 }
    ],
    experiences: [{ roleTitle: 'Analista de Logística', organization: 'Distribuidora Andina', sector: 'OPERATIONS_LOGISTICS', startDate: '2022-09-01', isCurrent: true }],
    educations: [{ institution: 'Escuela Colombiana de Ingeniería', degree: 'Pregrado', fieldOfStudy: 'Ingeniería Industrial', startYear: 2017, endYear: 2022 }]
  },
  {
    id: 'p-ol-test-1',
    split: 'test',
    sector: 'OPERATIONS_LOGISTICS',
    watch: { name: 'Ingeniero de Procesos Lean', query: 'mejora continua lean calidad', location: 'Medellín', workMode: 'ONSITE', seniority: 'SENIOR', category: 'JOB_ENGINEERING_INDUSTRIAL' },
    profile: {
      headline: 'Senior Lean Manufacturing & Quality Engineer',
      summary: 'Optimización de líneas productivas, reducción de desperdicios, sistemas de gestión de calidad y liderazgo de proyectos operativos.',
      targetRoles: 'Process Engineer, Continuous Improvement Lead',
      targetSector: 'JOB_ENGINEERING_INDUSTRIAL',
      seniority: 'SENIOR',
      preferredWorkMode: 'ONSITE',
      preferredLocations: 'Medellín, Colombia'
    },
    skills: [
      { name: 'Lean Manufacturing', normalizedName: 'lean manufacturing', category: 'DOMAIN', level: 'EXPERT', years: 5 },
      { name: 'Quality Management', normalizedName: 'quality management', category: 'DOMAIN', level: 'EXPERT', years: 5 },
      { name: 'Supply Chain', normalizedName: 'supply chain', category: 'DOMAIN', level: 'INTERMEDIATE', years: 2 },
      { name: 'KPIs', normalizedName: 'kpis', category: 'DOMAIN', level: 'ADVANCED', years: 5 }
    ],
    experiences: [{ roleTitle: 'Ingeniero Senior de Procesos', organization: 'Industrias del Norte', sector: 'OPERATIONS_LOGISTICS', startDate: '2020-01-01', isCurrent: true }],
    educations: [{ institution: 'Universidad EAFIT', degree: 'Pregrado', fieldOfStudy: 'Ingeniería de Producción', startYear: 2014, endYear: 2019 }]
  },
  {
    id: 'p-ol-test-2',
    split: 'test',
    sector: 'OPERATIONS_LOGISTICS',
    watch: { name: 'Analista de Compras y Proveedores', query: 'compras proveedores negociacion', location: 'Colombia', workMode: 'HYBRID', seniority: 'MID', category: 'JOB_OPERATIONS_LOGISTICS' },
    profile: {
      headline: 'Procurement & Vendor Analyst',
      summary: 'Negociación con proveedores nacionales e internacionales, control de órdenes de compra, evaluación de SLA y planeación de abastecimiento.',
      targetRoles: 'Procurement Specialist, Buyer',
      targetSector: 'JOB_OPERATIONS_LOGISTICS',
      seniority: 'MID',
      preferredWorkMode: 'HYBRID',
      preferredLocations: 'Bogotá, Medellín, Colombia'
    },
    skills: [
      { name: 'Procurement', normalizedName: 'procurement', category: 'DOMAIN', level: 'ADVANCED', years: 3 },
      { name: 'Supply Chain', normalizedName: 'supply chain', category: 'DOMAIN', level: 'INTERMEDIATE', years: 3 },
      { name: 'Microsoft Excel', normalizedName: 'microsoft excel', category: 'TOOL', level: 'ADVANCED', years: 3 },
      { name: 'Communication', normalizedName: 'communication', category: 'SOFT', level: 'ADVANCED', years: 3 }
    ],
    experiences: [{ roleTitle: 'Analista de Compras', organization: 'Red Logística Nacional', sector: 'OPERATIONS_LOGISTICS', startDate: '2023-04-01', isCurrent: true }],
    educations: [{ institution: 'Universidad Santo Tomás', degree: 'Pregrado', fieldOfStudy: 'Negocios Internacionales', startYear: 2018, endYear: 2022 }]
  },

  // SECTOR 5: EDUCATION_HEALTH
  {
    id: 'p-eh-val-1',
    split: 'validation',
    sector: 'EDUCATION_HEALTH',
    watch: { name: 'Diseñador Instruccional E-Learning', query: 'diseno instruccional educacion virtual', location: 'Colombia', workMode: 'REMOTE', seniority: 'MID', category: 'JOB_EDUCATION_LEGAL' },
    profile: {
      headline: 'Especialista en Diseño Instruccional y E-Learning',
      summary: 'Creación de cursos virtuales, rutas de aprendizaje LMS, evaluación pedagógica basada en competencias y formación docente.',
      targetRoles: 'Instructional Designer, E-Learning Specialist',
      targetSector: 'JOB_EDUCATION_LEGAL',
      seniority: 'MID',
      preferredWorkMode: 'REMOTE',
      preferredLocations: 'Colombia, Remote'
    },
    skills: [
      { name: 'Instructional Design', normalizedName: 'instructional design', category: 'DOMAIN', level: 'ADVANCED', years: 3 },
      { name: 'E-Learning', normalizedName: 'e learning', category: 'DOMAIN', level: 'ADVANCED', years: 3 },
      { name: 'Teaching & Pedagogy', normalizedName: 'teaching pedagogy', category: 'DOMAIN', level: 'ADVANCED', years: 4 },
      { name: 'Communication', normalizedName: 'communication', category: 'SOFT', level: 'ADVANCED', years: 4 }
    ],
    experiences: [{ roleTitle: 'Diseñador Instruccional', organization: 'EdTech Andina', sector: 'EDUCATION_HEALTH', startDate: '2022-07-01', isCurrent: true }],
    educations: [{ institution: 'Universidad Pedagógica Nacional', degree: 'Pregrado', fieldOfStudy: 'Pedagogía', startYear: 2016, endYear: 2020 }]
  },
  {
    id: 'p-eh-test-1',
    split: 'test',
    sector: 'EDUCATION_HEALTH',
    watch: { name: 'Coordinador Seguridad y Salud SST', query: 'seguridad y salud en el trabajo sst', location: 'Bogotá', workMode: 'ONSITE', seniority: 'SENIOR', category: 'JOB_HEALTH_SCIENCE' },
    profile: {
      headline: 'Coordinador de Seguridad y Salud en el Trabajo (SST)',
      summary: 'Implementación y auditoría SG-SST, prevención de riesgos laborales, planes de capacitación y cumplimiento normativo en salud ocupacional.',
      targetRoles: 'HSE Coordinator, Occupational Health Lead',
      targetSector: 'JOB_HEALTH_SCIENCE',
      seniority: 'SENIOR',
      preferredWorkMode: 'ONSITE',
      preferredLocations: 'Bogotá, Colombia'
    },
    skills: [
      { name: 'Occupational Health & Safety', normalizedName: 'occupational health safety', category: 'DOMAIN', level: 'EXPERT', years: 5 },
      { name: 'Quality Management', normalizedName: 'quality management', category: 'DOMAIN', level: 'ADVANCED', years: 4 },
      { name: 'Communication', normalizedName: 'communication', category: 'SOFT', level: 'ADVANCED', years: 5 },
      { name: 'KPIs', normalizedName: 'kpis', category: 'DOMAIN', level: 'INTERMEDIATE', years: 3 }
    ],
    experiences: [{ roleTitle: 'Líder SG-SST', organization: 'Grupo Industrial Sabana', sector: 'EDUCATION_HEALTH', startDate: '2021-01-01', isCurrent: true }],
    educations: [{ institution: 'Universidad El Bosque', degree: 'Especialización', fieldOfStudy: 'Salud Ocupacional', startYear: 2019, endYear: 2020 }]
  },
  {
    id: 'p-eh-test-2',
    split: 'test',
    sector: 'EDUCATION_HEALTH',
    watch: { name: 'Docente Universitario Virtual', query: 'docente tutor virtual', location: 'Colombia', workMode: 'REMOTE', seniority: 'MID', category: 'JOB_EDUCATION_LEGAL' },
    profile: {
      headline: 'Docente y Tutor de Educación Superior Virtual',
      summary: 'Acompañamiento pedagógico en entornos digitales, diseño de rúbricas de evaluación, tutorías sincrónicas y producción de recursos e-learning.',
      targetRoles: 'Virtual Professor, Academic Tutor',
      targetSector: 'JOB_EDUCATION_LEGAL',
      seniority: 'MID',
      preferredWorkMode: 'REMOTE',
      preferredLocations: 'Colombia, Remote'
    },
    skills: [
      { name: 'Teaching & Pedagogy', normalizedName: 'teaching pedagogy', category: 'DOMAIN', level: 'ADVANCED', years: 4 },
      { name: 'E-Learning', normalizedName: 'e learning', category: 'DOMAIN', level: 'INTERMEDIATE', years: 2 },
      { name: 'Instructional Design', normalizedName: 'instructional design', category: 'DOMAIN', level: 'INTERMEDIATE', years: 2 },
      { name: 'Communication', normalizedName: 'communication', category: 'SOFT', level: 'EXPERT', years: 4 }
    ],
    experiences: [{ roleTitle: 'Docente Virtual', organization: 'Instituto Superior Digital', sector: 'EDUCATION_HEALTH', startDate: '2022-02-01', isCurrent: true }],
    educations: [{ institution: 'Universidad de La Salle', degree: 'Maestría', fieldOfStudy: 'Educación', startYear: 2019, endYear: 2021 }]
  }
];

// ── 2. Generador de vacantes sintéticas documentadas (ES + EN + hard negatives) ──
function makeSynJob(id, sector, title, company, location, workMode, seniority, description, relSpec = {}) {
  const pubDay = 1 + (id.length * 7) % 19;
  const raw = {
    id,
    title,
    company,
    location,
    remote: workMode === 'REMOTE',
    workMode,
    seniority,
    url: `https://corpus.watch.local/jobs/${id}`,
    description,
    publishedAt: `2026-12-${String(pubDay).padStart(2, '0')}T10:00:00.000Z`,
    provider: 'synthetic-corpus',
    source: 'Synthetic Corpus (ES/EN)',
    origin: 'SYNTHETIC_DOCUMENTED',
    capturedAt: CAPTURED_AT,
    sector
  };
  return { raw, relSpec };
}

const SYNTHETIC_SPECS = [
  // ── SOFTWARE_IT (28 vacantes: SAP, Backend, Data + EN cross-lingual + hard negatives) ──
  makeSynJob('syn-sw-01', 'SOFTWARE_IT', 'SAP BTP Solutions Architect', 'Andina Cloud Tech', 'Colombia (Remoto)', 'REMOTE', 'SENIOR',
    'Lead architecture on SAP BTP, SAP CAP with Node.js, CDS modeling, OData v4 APIs and SAP HANA Cloud deployments.',
    { 'p-sw-val-1': 2, 'p-sw-test-1': 1 }),
  makeSynJob('syn-sw-02', 'SOFTWARE_IT', 'Senior SAP CAP & HANA Cloud Developer', 'Nube ERP SAS', 'Bogotá, Colombia (Remoto)', 'REMOTE', 'SENIOR',
    'Desarrollo de aplicaciones empresariales sobre SAP BTP, CAP Node.js, SAP HANA Cloud, OData v4 y UI5.',
    { 'p-sw-val-1': 2, 'p-sw-test-1': 1 }),
  makeSynJob('syn-sw-03', 'SOFTWARE_IT', 'Principal Cloud Architect — SAP Extension Suite', 'Global Systems Corp', 'Remote LATAM', 'REMOTE', 'SENIOR',
    'Design enterprise extensions with SAP BTP, Kyma, OData integrations, CAP microservices and SAP HANA persistence.',
    { 'p-sw-val-1': 2 }),
  makeSynJob('syn-sw-04', 'SOFTWARE_IT', 'Especialista Integración SAP BTP & CPI', 'Soluciones Empresariales', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Integraciones SAP BTP, Cloud Integration y servicios OData con soporte a flujos ERP y bases HANA.',
    { 'p-sw-val-1': 1 }),
  makeSynJob('syn-sw-05', 'SOFTWARE_IT', 'Junior SAP ABAP Support Trainee', 'Consultora Legacy', 'Bogotá (Presencial)', 'ONSITE', 'JUNIOR',
    'Soporte nivel 1 a reportes ABAP clásicos y mantenimiento de tablas ERP locales sin componentes cloud.',
    { 'p-sw-val-1': 0 }),
  makeSynJob('syn-sw-06', 'SOFTWARE_IT', 'Senior Server-Side Engineer (TypeScript & Node.js)', 'RemoteFin Systems', 'Remote Worldwide', 'REMOTE', 'MID',
    'Build scalable REST API microservices using Node.js, TypeScript, PostgreSQL SQL, Docker containers and automated Jest tests.',
    { 'p-sw-test-1': 2, 'p-sw-val-1': 1 }),
  makeSynJob('syn-sw-07', 'SOFTWARE_IT', 'Desarrollador Backend Node.js y Microservicios', 'Fintech Andes', 'Bogotá, Colombia (Remoto)', 'REMOTE', 'MID',
    'Construcción de APIs RESTful con Node.js, TypeScript, SQL, Docker y pruebas unitarias en equipos ágiles Scrum.',
    { 'p-sw-test-1': 2 }),
  makeSynJob('syn-sw-08', 'SOFTWARE_IT', 'API Platform Developer — Express & SQL', 'CloudCore LATAM', 'Remote Colombia', 'REMOTE', 'MID',
    'Design robust backend services, OAuth security, REST API endpoints, Docker CI/CD pipelines and relational SQL tuning.',
    { 'p-sw-test-1': 2 }),
  makeSynJob('syn-sw-09', 'SOFTWARE_IT', 'Platform API Engineer — Server Runtime', 'Skyline Software', 'Remote', 'REMOTE', 'MID',
    'Responsible for distributed HTTP APIs, asynchronous workers in TypeScript, SQL migrations and containerized deployments.',
    { 'p-sw-test-1': 2 }),
  makeSynJob('syn-sw-10', 'SOFTWARE_IT', 'Fullstack JavaScript Engineer (Node + React)', 'DigitalCo SAS', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Desarrollo web end-to-end con Node.js, TypeScript, REST API y componentes frontend modernos.',
    { 'p-sw-test-1': 1 }),
  makeSynJob('syn-sw-11', 'SOFTWARE_IT', 'Junior Backend Intern — Python & Node', 'Startup Lab', 'Cali (Presencial)', 'ONSITE', 'INTERN',
    'Práctica universitaria apoyando mantenimiento de endpoints básicos y documentación técnica.',
    { 'p-sw-test-1': 0 }),
  makeSynJob('syn-sw-12', 'SOFTWARE_IT', 'Staff Backend Architect (Distributed Systems)', 'MegaCloud Inc.', 'Bogotá (Presencial)', 'ONSITE', 'EXECUTIVE',
    'Executive architectural governance across 20 teams using Go, Rust, Kafka and multi-region Kubernetes.',
    { 'p-sw-test-1': 0, 'p-sw-val-1': 0 }),
  makeSynJob('syn-sw-13', 'SOFTWARE_IT', 'Senior Data Engineer (Python & SQL Pipelines)', 'Analítica del Norte', 'Medellín (Híbrido)', 'HYBRID', 'SENIOR',
    'Arquitectura de pipelines ETL en Python, SQL avanzado, Power BI, Docker y automatización CI/CD para datos corporativos.',
    { 'p-sw-test-2': 2 }),
  makeSynJob('syn-sw-14', 'SOFTWARE_IT', 'Analytics & Data Warehouse Lead', 'PaisaTech SAS', 'Medellín, Colombia (Híbrido)', 'HYBRID', 'SENIOR',
    'Build modern ELT pipelines, dimensional SQL warehouses, Python orchestration and executive Power BI semantic models.',
    { 'p-sw-test-2': 2 }),
  makeSynJob('syn-sw-15', 'SOFTWARE_IT', 'Lead Business Intelligence & Python Engineer', 'Grupo Antioquia', 'Medellín (Híbrido)', 'HYBRID', 'SENIOR',
    'Integración de datos con Python, optimización SQL, tableros Power BI y despliegue continuo CI/CD.',
    { 'p-sw-test-2': 2 }),
  makeSynJob('syn-sw-16', 'SOFTWARE_IT', 'Data Platform Specialist — Cloud ETL', 'InsightLabs', 'Remote Colombia', 'REMOTE', 'SENIOR',
    'Design scalable ingestion pipelines using Python, Docker, SQL analytics and automated data quality tests.',
    { 'p-sw-test-2': 2 }),
  makeSynJob('syn-sw-17', 'SOFTWARE_IT', 'BI Analyst (Power BI & SQL)', 'Comercial Sur', 'Medellín (Presencial)', 'ONSITE', 'MID',
    'Construcción de reportes Power BI, consultas SQL básicas y apoyo en dashboards mensuales de ventas.',
    { 'p-sw-test-2': 1 }),
  makeSynJob('syn-sw-18', 'SOFTWARE_IT', 'Especialista Frontend Angular & CSS', 'Pixel Studio', 'Bogotá (Remoto)', 'REMOTE', 'MID',
    'Maquetación avanzada de interfaces web, animaciones CSS, diseño responsivo y accesibilidad WCAG.',
    { 'p-sw-val-1': 0, 'p-sw-test-1': 0, 'p-sw-test-2': 0 }),
  makeSynJob('syn-sw-19', 'SOFTWARE_IT', 'Técnico de Soporte Mesa de Ayuda TI', 'HelpDesk Pro', 'Medellín (Presencial)', 'ONSITE', 'JUNIOR',
    'Soporte técnico presencial, instalación de impresoras, formateo de equipos Windows y cableado estructurado.',
    { 'p-sw-val-1': 0, 'p-sw-test-1': 0, 'p-sw-test-2': 0 }),
  makeSynJob('syn-sw-20', 'SOFTWARE_IT', 'QA Manual Tester (Mobile Apps)', 'AppCheck SAS', 'Bogotá (Híbrido)', 'HYBRID', 'JUNIOR',
    'Ejecución manual de casos de prueba en dispositivos Android e iOS y reporte de defectos en Jira.',
    { 'p-sw-test-1': 0, 'p-sw-test-2': 0 }),
  makeSynJob('syn-sw-21', 'SOFTWARE_IT', 'SAP FICO Functional Consultant', 'ERP Partners', 'Bogotá (Híbrido)', 'HYBRID', 'SENIOR',
    'Configuración funcional de módulos contables SAP FI y CO sin desarrollo CAP ni BTP.',
    { 'p-sw-val-1': 1, 'p-bf-test-1': 1 }),
  makeSynJob('syn-sw-22', 'SOFTWARE_IT', 'Backend Developer — Java Spring Boot', 'Banco Regional', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Desarrollo de microservicios bancarios con Java, Spring Boot, SQL Oracle y despliegue en OpenShift.',
    { 'p-sw-test-1': 1 }),
  makeSynJob('syn-sw-23', 'SOFTWARE_IT', 'Python Machine Learning Intern', 'AI Lab Colombia', 'Medellín (Remoto)', 'REMOTE', 'INTERN',
    'Apoyo en limpieza de datos y experimentos iniciales de clasificación con Python y pandas.',
    { 'p-sw-test-2': 1 }),
  makeSynJob('syn-sw-24', 'SOFTWARE_IT', 'Cybersecurity SOC Analyst L1', 'SecureNet', 'Bogotá (Presencial)', 'ONSITE', 'JUNIOR',
    'Monitoreo de alertas SIEM, triaje de incidentes de red y escalamiento en turnos rotativos.',
    { 'p-sw-val-1': 0, 'p-sw-test-1': 0, 'p-sw-test-2': 0 }),
  makeSynJob('syn-sw-25', 'SOFTWARE_IT', 'SAP BTP Extension Developer (CAP/UI5)', 'TechBridge GmbH', 'Remote', 'REMOTE', 'SENIOR',
    'Develop cloud extensions on SAP BTP using SAP CAP, Node.js, OData services and SAP HANA Cloud.',
    { 'p-sw-val-1': 2, 'p-sw-test-1': 1 }),
  makeSynJob('syn-sw-26', 'SOFTWARE_IT', 'Software Engineer — REST APIs & Docker', 'LatamDev Studio', 'Bogotá (Remoto)', 'REMOTE', 'MID',
    'Maintain backend REST API services, TypeScript modules, SQL schemas and Docker-based CI/CD.',
    { 'p-sw-test-1': 2 }),
  makeSynJob('syn-sw-27', 'SOFTWARE_IT', 'Data Analytics Specialist (Python/BI)', 'MetroData SAS', 'Medellín (Híbrido)', 'HYBRID', 'SENIOR',
    'Liderazgo de automatización analítica con Python, SQL, Power BI y monitoreo de KPIs de negocio.',
    { 'p-sw-test-2': 2 }),
  makeSynJob('syn-sw-28', 'SOFTWARE_IT', 'DevOps SRE Lead — Kubernetes & Terraform', 'CloudScale Ops', 'Remote', 'REMOTE', 'LEAD',
    'Infrastructure as code with Terraform, Kubernetes clusters, Prometheus observability and incident response.',
    { 'p-sw-test-1': 1, 'p-sw-test-2': 1 }),

  // ── BUSINESS_FINANCE (28 vacantes) ──────────────────────
  makeSynJob('syn-bf-01', 'BUSINESS_FINANCE', 'Analista de Planeación Financiera FP&A', 'Grupo Inversiones Bogotá', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Elaboración de presupuesto anual, modelación financiera, variaciones mensuales, Microsoft Excel avanzado, Power BI y KPIs ejecutivos.',
    { 'p-bf-val-1': 2 }),
  makeSynJob('syn-bf-02', 'BUSINESS_FINANCE', 'Financial Planning & Analysis (FP&A) Specialist', 'Andean Capital Corp', 'Bogotá, Colombia (Híbrido)', 'HYBRID', 'MID',
    'Build rolling forecasts, financial modeling templates, KPIs dashboards in Power BI and Microsoft Excel variance reports.',
    { 'p-bf-val-1': 2 }),
  makeSynJob('syn-bf-03', 'BUSINESS_FINANCE', 'Analista Senior de Presupuesto y Control', 'Corporación El Dorado', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Seguimiento de estados financieros, proyecciones de flujo de caja, FP&A, análisis financiero y comités directivos.',
    { 'p-bf-val-1': 2 }),
  makeSynJob('syn-bf-04', 'BUSINESS_FINANCE', 'Corporate Finance & Forecasting Analyst', 'Summit Holdings', 'Remote Colombia', 'REMOTE', 'MID',
    'Own quarterly budget cycles, financial modeling, Excel automation and executive KPIs reporting for Latin America.',
    { 'p-bf-val-1': 2 }),
  makeSynJob('syn-bf-05', 'BUSINESS_FINANCE', 'Analista Financiero Junior — Facturación', 'Servicios Metro', 'Bogotá (Presencial)', 'ONSITE', 'JUNIOR',
    'Registro de facturas, soporte a cuentas por cobrar y consolidación básica en hojas de cálculo Excel.',
    { 'p-bf-val-1': 1, 'p-bf-test-2': 1 }),
  makeSynJob('syn-bf-06', 'BUSINESS_FINANCE', 'Auditor Interno Senior — NIIF / IFRS', 'Firma Contable Central', 'Bogotá (Presencial)', 'ONSITE', 'SENIOR',
    'Ejecución de auditoría financiera, evaluación de riesgos, cumplimiento NIIF / IFRS, control interno y reportes a junta.',
    { 'p-bf-test-1': 2 }),
  makeSynJob('syn-bf-07', 'BUSINESS_FINANCE', 'Senior Financial Audit & IFRS Compliance Lead', 'Global Assurance SAS', 'Bogotá, Colombia (Presencial)', 'ONSITE', 'SENIOR',
    'Lead statutory financial audit engagements, IFRS reporting reviews, Excel reconciliations and internal control KPIs.',
    { 'p-bf-test-1': 2 }),
  makeSynJob('syn-bf-08', 'BUSINESS_FINANCE', 'Jefe de Auditoría y Control Financiero', 'Banco Andino', 'Bogotá (Presencial)', 'ONSITE', 'SENIOR',
    'Supervisión de auditorías contables bajo NIIF / IFRS, pruebas de controles y mitigación de hallazgos.',
    { 'p-bf-test-1': 2 }),
  makeSynJob('syn-bf-09', 'BUSINESS_FINANCE', 'Gerente de Contabilidad y Normas Internacionales', 'Industria Nacional', 'Bogotá (Presencial)', 'ONSITE', 'SENIOR',
    'Cierre contable consolidado, auditoría externa, NIIF / IFRS, SQL para extracción contable y análisis de variaciones.',
    { 'p-bf-test-1': 2, 'p-bf-val-1': 1 }),
  makeSynJob('syn-bf-10', 'BUSINESS_FINANCE', 'Contador Público Semi-Senior', 'Asesores Tributarios', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Declaraciones tributarias, conciliaciones bancarias y apoyo parcial en estados financieros bajo NIIF.',
    { 'p-bf-test-1': 1 }),
  makeSynJob('syn-bf-11', 'BUSINESS_FINANCE', 'Asistente Administrativo y Tesorería', 'Pacífico Empresarial', 'Cali (Híbrido)', 'HYBRID', 'JUNIOR',
    'Control de pagos, conciliaciones en Microsoft Excel, seguimiento de caja menor, comunicación con proveedores e indicadores.',
    { 'p-bf-test-2': 2 }),
  makeSynJob('syn-bf-12', 'BUSINESS_FINANCE', 'Junior Treasury & Admin Coordinator', 'Valle Group SAS', 'Cali, Colombia (Híbrido)', 'HYBRID', 'JUNIOR',
    'Support cash-flow tracking, bank reconciliations in Microsoft Excel, vendor communication and monthly admin KPIs.',
    { 'p-bf-test-2': 2 }),
  makeSynJob('syn-bf-13', 'BUSINESS_FINANCE', 'Auxiliar de Tesorería y Cartera', 'Comercial del Cauca', 'Cali (Híbrido)', 'HYBRID', 'JUNIOR',
    'Gestión de cartera, aplicación de pagos, conciliaciones bancarias y apoyo en presupuestos básicos FP&A.',
    { 'p-bf-test-2': 2 }),
  makeSynJob('syn-bf-14', 'BUSINESS_FINANCE', 'Asistente de Operaciones Administrativas', 'Servicios Cali Norte', 'Cali (Híbrido)', 'HYBRID', 'JUNIOR',
    'Organización documental, reportes semanales en Excel, comunicación interna y control de facturas.',
    { 'p-bf-test-2': 2 }),
  makeSynJob('syn-bf-15', 'BUSINESS_FINANCE', 'Analista de Costos y Presupuestos', 'Alimentos del Valle', 'Cali (Presencial)', 'ONSITE', 'MID',
    'Análisis de costos estándar, presupuestos de planta y reportes en Microsoft Excel y Power BI.',
    { 'p-bf-val-1': 1, 'p-bf-test-2': 1 }),
  makeSynJob('syn-bf-16', 'BUSINESS_FINANCE', 'CFO / Vicepresidente Financiero', 'Holding Multinacional', 'Bogotá (Presencial)', 'ONSITE', 'EXECUTIVE',
    'Dirección estratégica financiera de grupo regional, relación con inversionistas y fusiones y adquisiciones.',
    { 'p-bf-val-1': 0, 'p-bf-test-2': 0 }),
  makeSynJob('syn-bf-17', 'BUSINESS_FINANCE', 'Especialista en Selección y Reclutamiento TI', 'Talento Activo', 'Bogotá (Remoto)', 'REMOTE', 'MID',
    'Entrevistas por competencias, publicación de vacantes y seguimiento de candidatos en ATS.',
    { 'p-bf-val-1': 0, 'p-bf-test-1': 0, 'p-bf-test-2': 0 }),
  makeSynJob('syn-bf-18', 'BUSINESS_FINANCE', 'Analista de Nómina y Bienestar', 'Gente & Cultura', 'Medellín (Híbrido)', 'HYBRID', 'MID',
    'Liquidación de nómina mensual, afiliaciones a seguridad social y atención a colaboradores.',
    { 'p-bf-test-1': 0, 'p-bf-test-2': 0 }),
  makeSynJob('syn-bf-19', 'BUSINESS_FINANCE', 'Asesor Comercial de Seguros Personales', 'Seguros Unidos', 'Cali (Presencial)', 'ONSITE', 'JUNIOR',
    'Venta puerta a puerta de pólizas de vida y autos con esquema de comisión variable.',
    { 'p-bf-val-1': 0, 'p-bf-test-1': 0, 'p-bf-test-2': 0 }),
  makeSynJob('syn-bf-20', 'BUSINESS_FINANCE', 'Practicante Contable — Archivo', 'Contadores Express', 'Bogotá (Presencial)', 'ONSITE', 'INTERN',
    'Digitalización de comprobantes físicos y organización de carpetas tributarias.',
    { 'p-bf-test-1': 0 }),
  makeSynJob('syn-bf-21', 'BUSINESS_FINANCE', 'FP&A Business Partner — SaaS LATAM', 'NubeFin Tech', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Financial modeling, budget variance analysis, Power BI dashboards, Excel macros and KPIs tracking.',
    { 'p-bf-val-1': 2 }),
  makeSynJob('syn-bf-22', 'BUSINESS_FINANCE', 'Auditor Financiero Senior (Big Four)', 'K&M Auditores', 'Bogotá (Presencial)', 'ONSITE', 'SENIOR',
    'Revisión de estados financieros consolidados, NIIF / IFRS, SOX controls y liderazgo de equipos de campo.',
    { 'p-bf-test-1': 2 }),
  makeSynJob('syn-bf-23', 'BUSINESS_FINANCE', 'Asistente Administrativo Bilingüe', 'Global Support Cali', 'Cali (Híbrido)', 'HYBRID', 'JUNIOR',
    'Soporte ejecutivo, gestión de caja, informes en Microsoft Excel y comunicación con clientes externos.',
    { 'p-bf-test-2': 2 }),
  makeSynJob('syn-bf-24', 'BUSINESS_FINANCE', 'Abogado Laboral Corporativo', 'Jurídica Integral', 'Bogotá (Híbrido)', 'HYBRID', 'SENIOR',
    'Litigios laborales, contratos de trabajo y asesoría disciplinaria empresarial.',
    { 'p-bf-val-1': 0, 'p-bf-test-1': 0 }),
  makeSynJob('syn-bf-25', 'BUSINESS_FINANCE', 'Analista de Crédito Bancario', 'Crédito Seguro', 'Medellín (Presencial)', 'ONSITE', 'MID',
    'Evaluación de capacidad de endeudamiento de pymes y análisis de riesgo crediticio.',
    { 'p-bf-val-1': 1 }),
  makeSynJob('syn-bf-26', 'BUSINESS_FINANCE', 'Financial Controller — Regional Operations', 'Alianza Andina', 'Bogotá (Híbrido)', 'HYBRID', 'SENIOR',
    'Supervisión de cierre contable, reportes NIIF / IFRS, control presupuestal FP&A y auditorías.',
    { 'p-bf-test-1': 1, 'p-bf-val-1': 1 }),
  makeSynJob('syn-bf-27', 'BUSINESS_FINANCE', 'Cajero Principal Sucursal Bancaria', 'Banco Popular Local', 'Cali (Presencial)', 'ONSITE', 'JUNIOR',
    'Atención en ventanilla, arqueo de efectivo y cuadre diario de caja física.',
    { 'p-bf-test-2': 0 }),
  makeSynJob('syn-bf-28', 'BUSINESS_FINANCE', 'Especialista de Compensación y Beneficios', 'HR Strategy SAS', 'Bogotá (Híbrido)', 'HYBRID', 'SENIOR',
    'Diseño de bandas salariales, encuestas de mercado y políticas de incentivos.',
    { 'p-bf-val-1': 0, 'p-bf-test-1': 0 }),

  // ── MARKETING_SALES (28 vacantes) ───────────────────────
  makeSynJob('syn-ms-01', 'MARKETING_SALES', 'Especialista de Marketing Digital y SEO', 'EcomGrowth SAS', 'Colombia (Remoto)', 'REMOTE', 'MID',
    'Estrategia SEO técnico y de contenido, pauta SEM, analítica en Google Analytics y optimización de embudos digitales.',
    { 'p-ms-val-1': 2, 'p-ms-test-2': 1 }),
  makeSynJob('syn-ms-02', 'MARKETING_SALES', 'Organic Growth & Search Optimization Specialist', 'BrightDigital Global', 'Remote LATAM', 'REMOTE', 'MID',
    'Lead technical SEO, SEM paid search experiments, Google Analytics attribution and content marketing funnels.',
    { 'p-ms-val-1': 2, 'p-ms-test-2': 1 }),
  makeSynJob('syn-ms-03', 'MARKETING_SALES', 'SEO & Performance Marketing Manager', 'EscalaWeb', 'Remote Colombia', 'REMOTE', 'MID',
    'Digital marketing campaigns across SEO, SEM, Google Analytics conversion tracking and content marketing strategy.',
    { 'p-ms-val-1': 2 }),
  makeSynJob('syn-ms-04', 'MARKETING_SALES', 'Coordinador Digital — SEO y Analítica Web', 'TiendaNova', 'Colombia (Remoto)', 'REMOTE', 'MID',
    'Optimización de tráfico orgánico, Google Analytics, campañas SEM y reportes de conversión mensual.',
    { 'p-ms-val-1': 2 }),
  makeSynJob('syn-ms-05', 'MARKETING_SALES', 'Ejecutivo Comercial B2B Senior', 'CloudSales LATAM', 'Bogotá (Híbrido)', 'HYBRID', 'SENIOR',
    'Prospección y cierre de cuentas corporativas B2B sales, gestión rigurosa de pipeline en CRM, comunicación ejecutiva y KPIs.',
    { 'p-ms-test-1': 2 }),
  makeSynJob('syn-ms-06', 'MARKETING_SALES', 'Senior B2B Enterprise Account Executive', 'SaaSBridge Corp', 'Bogotá, Colombia (Híbrido)', 'HYBRID', 'SENIOR',
    'Drive enterprise B2B sales revenue, manage CRM pipeline forecasting, executive negotiation and quota KPIs.',
    { 'p-ms-test-1': 2 }),
  makeSynJob('syn-ms-07', 'MARKETING_SALES', 'Gerente de Cuentas Corporativas — CRM & Pipeline', 'Soluciones Tech B2B', 'Bogotá (Híbrido)', 'HYBRID', 'SENIOR',
    'Desarrollo de negocio B2B sales, liderazgo de licitaciones, administración de CRM y comunicación con directores.',
    { 'p-ms-test-1': 2 }),
  makeSynJob('syn-ms-08', 'MARKETING_SALES', 'Business Development Executive (Corporate Clients)', 'Nexus Software', 'Bogotá (Híbrido)', 'HYBRID', 'SENIOR',
    'Full-cycle B2B sales prospecting, Salesforce CRM tracking, ROI business cases and strong communication skills.',
    { 'p-ms-test-1': 2 }),
  makeSynJob('syn-ms-09', 'MARKETING_SALES', 'Analista Junior de Contenidos Digitales', 'MediaLab SAS', 'Colombia (Remoto)', 'REMOTE', 'JUNIOR',
    'Redacción para blogs y redes, buenas prácticas SEO, seguimiento en Google Analytics y apoyo en content marketing.',
    { 'p-ms-test-2': 2, 'p-ms-val-1': 1 }),
  makeSynJob('syn-ms-10', 'MARKETING_SALES', 'Junior Content Marketing & Social Analyst', 'WaveCreative', 'Remote Colombia', 'REMOTE', 'JUNIOR',
    'Create digital marketing posts, editorial SEO articles and measure engagement with Google Analytics.',
    { 'p-ms-test-2': 2, 'p-ms-val-1': 1 }),
  makeSynJob('syn-ms-11', 'MARKETING_SALES', 'Creador de Contenidos y Analítica Orgánica', 'Cultura Digital', 'Remote', 'REMOTE', 'JUNIOR',
    'Producción de content marketing, calendarios editoriales, SEO básico y tableros semanales en Google Analytics.',
    { 'p-ms-test-2': 2 }),
  makeSynJob('syn-ms-12', 'MARKETING_SALES', 'Social Media & Digital Content Coordinator', 'Nativa Studio', 'Colombia (Remoto)', 'REMOTE', 'JUNIOR',
    'Manage community channels, digital marketing assets, SEO copywriting and content performance tracking.',
    { 'p-ms-test-2': 2 }),
  makeSynJob('syn-ms-13', 'MARKETING_SALES', 'Asesor de Ventas Retail en Tienda', 'Moda Urbana', 'Bogotá (Presencial)', 'ONSITE', 'JUNIOR',
    'Atención presencial al público, organización de vitrinas y caja registradora en centro comercial.',
    { 'p-ms-test-1': 0, 'p-ms-val-1': 0 }),
  makeSynJob('syn-ms-14', 'MARKETING_SALES', 'Diseñador Gráfico Editorial Impreso', 'Litografía Central', 'Medellín (Presencial)', 'ONSITE', 'MID',
    'Diagramación de catálogos físicos, preprensa CMYK y empaques en Illustrator e InDesign.',
    { 'p-ms-val-1': 0, 'p-ms-test-2': 0 }),
  makeSynJob('syn-ms-15', 'MARKETING_SALES', 'Promotor de Eventos BTL y Activaciones', 'Activa Marketing', 'Cali (Presencial)', 'ONSITE', 'JUNIOR',
    'Montaje de stands en ferias comerciales, logística de material POP y entrega de volantes.',
    { 'p-ms-val-1': 0, 'p-ms-test-1': 0, 'p-ms-test-2': 0 }),
  makeSynJob('syn-ms-16', 'MARKETING_SALES', 'VP of Global Sales & Brand Strategy', 'Enterprise Retail', 'Bogotá (Presencial)', 'ONSITE', 'EXECUTIVE',
    'Dirección ejecutiva de marca global, alianzas internacionales y presupuesto multimillonario de televisión.',
    { 'p-ms-test-2': 0 }),
  makeSynJob('syn-ms-17', 'MARKETING_SALES', 'Digital Campaign & Paid Media Specialist', 'AdPulse SAS', 'Remote Colombia', 'REMOTE', 'MID',
    'Ejecución de campañas SEM en Google Ads, analítica en Google Analytics, SEO complementario y CRO.',
    { 'p-ms-val-1': 2 }),
  makeSynJob('syn-ms-18', 'MARKETING_SALES', 'Senior Corporate Account Manager — SaaS', 'DataCloud B2B', 'Bogotá (Híbrido)', 'HYBRID', 'SENIOR',
    'Gestión de cartera B2B sales, renovación anual, expansión en CRM y reportes de KPIs comerciales.',
    { 'p-ms-test-1': 2 }),
  makeSynJob('syn-ms-19', 'MARKETING_SALES', 'Asistente de Marketing de Contenidos', 'StartGrow', 'Remote Colombia', 'REMOTE', 'JUNIOR',
    'Apoyo en blogs, SEO editorial, piezas para newsletter y monitoreo básico en Google Analytics.',
    { 'p-ms-test-2': 2 }),
  makeSynJob('syn-ms-20', 'MARKETING_SALES', 'Email Marketing & Lifecycle Specialist', 'CRM Labs', 'Remote', 'REMOTE', 'MID',
    'Automatización de secuencias de correo, segmentación en CRM y pruebas A/B de retención.',
    { 'p-ms-val-1': 1, 'p-ms-test-2': 1 }),
  makeSynJob('syn-ms-21', 'MARKETING_SALES', 'Inside Sales Representative (SDR)', 'TechPipe SAS', 'Bogotá (Híbrido)', 'HYBRID', 'JUNIOR',
    'Llamadas en frío para calificar leads iniciales y agendar reuniones al equipo comercial.',
    { 'p-ms-test-1': 1 }),
  makeSynJob('syn-ms-22', 'MARKETING_SALES', 'Product Marketing Manager', 'Fintech Nova', 'Bogotá (Híbrido)', 'HYBRID', 'SENIOR',
    'Posicionamiento de producto, mensajes de valor, lanzamiento B2B y coordinación con ventas.',
    { 'p-ms-val-1': 1, 'p-ms-test-1': 1 }),
  makeSynJob('syn-ms-23', 'MARKETING_SALES', 'Fotógrafo Comercial de Producto', 'Studio Visual', 'Bogotá (Presencial)', 'ONSITE', 'MID',
    'Iluminación en estudio, retoque de fotografía de producto y manejo de cámaras DSLR.',
    { 'p-ms-val-1': 0, 'p-ms-test-1': 0, 'p-ms-test-2': 0 }),
  makeSynJob('syn-ms-24', 'MARKETING_SALES', 'Ejecutivo Comercial Externo (Telecom)', 'Conectados SA', 'Barranquilla (Presencial)', 'ONSITE', 'MID',
    'Venta residencial en terreno de planes de fibra óptica con cumplimiento diario de visitas.',
    { 'p-ms-test-1': 0 }),
  makeSynJob('syn-ms-25', 'MARKETING_SALES', 'Content Strategist & SEO Analyst', 'RankUp Agency', 'Remote', 'REMOTE', 'MID',
    'Planificación de contenidos orientados a búsqueda, Google Analytics, SEO técnico y digital marketing.',
    { 'p-ms-val-1': 2, 'p-ms-test-2': 1 }),
  makeSynJob('syn-ms-26', 'MARKETING_SALES', 'Key Account Executive — Tech Solutions', 'Alianza Digital', 'Bogotá (Híbrido)', 'HYBRID', 'SENIOR',
    'Cierre de negocios consultivos B2B sales, manejo de CRM, KPIs de conversión y negociación.',
    { 'p-ms-test-1': 2 }),
  makeSynJob('syn-ms-27', 'MARKETING_SALES', 'Junior Copywriter & Social Metrics', 'MarcaViva', 'Remote Colombia', 'REMOTE', 'JUNIOR',
    'Redacción creativa digital, content marketing, SEO básico y lectura de Google Analytics.',
    { 'p-ms-test-2': 2 }),
  makeSynJob('syn-ms-28', 'MARKETING_SALES', 'Coordinador de Trade Marketing', 'Consumo Masivo Co', 'Bogotá (Presencial)', 'ONSITE', 'MID',
    'Visibilidad de marca en supermercados, planogramas y coordinación con impulsadoras.',
    { 'p-ms-val-1': 0, 'p-ms-test-2': 0 }),

  // ── OPERATIONS_LOGISTICS (28 vacantes) ──────────────────
  makeSynJob('syn-ol-01', 'OPERATIONS_LOGISTICS', 'Coordinador de Logística e Inventarios', 'CargaAndes SAS', 'Bogotá (Presencial)', 'ONSITE', 'MID',
    'Control de inventarios, gestión de supply chain, planeación de despachos logistics, Microsoft Excel y cumplimiento de KPIs OTIF.',
    { 'p-ol-val-1': 2 }),
  makeSynJob('syn-ol-02', 'OPERATIONS_LOGISTICS', 'Supply Chain & Inventory Coordinator', 'Andes Distribution', 'Bogotá, Colombia (Presencial)', 'ONSITE', 'MID',
    'Oversee warehouse logistics, inventory management accuracy, supplier coordination, Microsoft Excel tracking and service KPIs.',
    { 'p-ol-val-1': 2 }),
  makeSynJob('syn-ol-03', 'OPERATIONS_LOGISTICS', 'Analista de Abastecimiento y Operaciones Logísticas', 'Grupo Comercial Sur', 'Bogotá (Presencial)', 'ONSITE', 'MID',
    'Seguimiento a supply chain, inventory management, rotación de bodega, logística de distribución y reportes KPIs.',
    { 'p-ol-val-1': 2 }),
  makeSynJob('syn-ol-04', 'OPERATIONS_LOGISTICS', 'Jefe de Planeación de Bodega y Transporte', 'LogiExpress', 'Bogotá (Presencial)', 'ONSITE', 'MID',
    'Coordinación de operaciones logistics, control exacto de inventarios, programación de rutas y tableros Microsoft Excel.',
    { 'p-ol-val-1': 2 }),
  makeSynJob('syn-ol-05', 'OPERATIONS_LOGISTICS', 'Ingeniero Senior de Procesos Lean Manufacturing', 'Manufacturas Antioquia', 'Medellín (Presencial)', 'ONSITE', 'SENIOR',
    'Implementación de Lean Manufacturing, sistemas de quality management, reducción de desperdicios, KPIs operativos y supply chain.',
    { 'p-ol-test-1': 2 }),
  makeSynJob('syn-ol-06', 'OPERATIONS_LOGISTICS', 'Senior Continuous Improvement & Quality Lead', 'Apex Industrial SAS', 'Medellín, Colombia (Presencial)', 'ONSITE', 'SENIOR',
    'Drive lean manufacturing kaizen events, ISO quality management audits, plant productivity KPIs and supply chain reliability.',
    { 'p-ol-test-1': 2 }),
  makeSynJob('syn-ol-07', 'OPERATIONS_LOGISTICS', 'Líder de Calidad y Excelencia Operativa', 'Planta Industrial Valle', 'Medellín (Presencial)', 'ONSITE', 'SENIOR',
    'Dirección de programas lean manufacturing, auditorías de quality management y tableros de eficiencia de planta.',
    { 'p-ol-test-1': 2 }),
  makeSynJob('syn-ol-08', 'OPERATIONS_LOGISTICS', 'Process Optimization Engineer — Manufacturing', 'InnovaPlast', 'Medellín (Presencial)', 'ONSITE', 'SENIOR',
    'Lead cycle-time reduction using lean manufacturing, root-cause quality management and operational KPIs.',
    { 'p-ol-test-1': 2 }),
  makeSynJob('syn-ol-09', 'OPERATIONS_LOGISTICS', 'Analista de Compras y Proveedores', 'RedCompras Colombia', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Gestión de procurement, negociación de tarifas, órdenes de compra, supply chain, Microsoft Excel y comunicación efectiva.',
    { 'p-ol-test-2': 2 }),
  makeSynJob('syn-ol-10', 'OPERATIONS_LOGISTICS', 'Procurement & Strategic Sourcing Analyst', 'Global Supply Co', 'Bogotá, Colombia (Híbrido)', 'HYBRID', 'MID',
    'Execute procurement tenders, evaluate supply chain vendors, track savings in Microsoft Excel and lead stakeholder communication.',
    { 'p-ol-test-2': 2 }),
  makeSynJob('syn-ol-11', 'OPERATIONS_LOGISTICS', 'Especialista de Abastecimiento y Negociación', 'Alianza Industrial', 'Medellín (Híbrido)', 'HYBRID', 'MID',
    'Compras estratégicas procurement, administración de contratos, relación con proveedores y soporte a supply chain.',
    { 'p-ol-test-2': 2 }),
  makeSynJob('syn-ol-12', 'OPERATIONS_LOGISTICS', 'Comprador Corporativo — Cadena de Suministro', 'MetroRetail', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Control de acuerdos de suministro procurement, seguimiento de SLA, análisis en Excel y comunicación interna.',
    { 'p-ol-test-2': 2 }),
  makeSynJob('syn-ol-13', 'OPERATIONS_LOGISTICS', 'Auxiliar de Bodega y Alistamiento', 'Bodegas Rápidas', 'Bogotá (Presencial)', 'ONSITE', 'JUNIOR',
    'Picking, packing manual, cargue y descargue de mercancía en turnos nocturnos.',
    { 'p-ol-val-1': 0, 'p-ol-test-1': 0, 'p-ol-test-2': 0 }),
  makeSynJob('syn-ol-14', 'OPERATIONS_LOGISTICS', 'Conductor de Camión de Reparto', 'TransNorte', 'Medellín (Presencial)', 'ONSITE', 'JUNIOR',
    'Transporte urbano con licencia C2 vigente y entrega física de pedidos tienda a tienda.',
    { 'p-ol-val-1': 0, 'p-ol-test-1': 0 }),
  makeSynJob('syn-ol-15', 'OPERATIONS_LOGISTICS', 'Operario de Mantenimiento Eléctrico', 'ElectroPlanta', 'Medellín (Presencial)', 'ONSITE', 'MID',
    'Reparación de tableros eléctricos trifásicos, motores industriales y cableado en planta.',
    { 'p-ol-test-1': 0, 'p-ol-test-2': 0 }),
  makeSynJob('syn-ol-16', 'OPERATIONS_LOGISTICS', 'Analista Junior de Despachos', 'Envíos Exprés', 'Bogotá (Presencial)', 'ONSITE', 'JUNIOR',
    'Emisión de guías de despacho, seguimiento de mensajeros y archivo de remisiones.',
    { 'p-ol-val-1': 1, 'p-ol-test-2': 0 }),
  makeSynJob('syn-ol-17', 'OPERATIONS_LOGISTICS', 'Supervisor de Calidad de Alimentos', 'AgroFresh', 'Medellín (Híbrido)', 'HYBRID', 'MID',
    'Inspección de inocuidad alimentaria, registros BPM y apoyo a indicadores de calidad.',
    { 'p-ol-test-1': 1 }),
  makeSynJob('syn-ol-18', 'OPERATIONS_LOGISTICS', 'Director de Operaciones Logísticas Nacionales', 'MegaLog', 'Bogotá (Presencial)', 'ONSITE', 'EXECUTIVE',
    'Dirección ejecutiva de centros de distribución en todo el país y estrategia de flota propia.',
    { 'p-ol-val-1': 1, 'p-ol-test-2': 0 }),
  makeSynJob('syn-ol-19', 'OPERATIONS_LOGISTICS', 'Analista de Inventarios y Exactitud Cíclica', 'RetailPlus', 'Bogotá (Presencial)', 'ONSITE', 'MID',
    'Conteos cíclicos, inventory management, logística inversa, conciliaciones en Microsoft Excel y KPIs.',
    { 'p-ol-val-1': 2 }),
  makeSynJob('syn-ol-20', 'OPERATIONS_LOGISTICS', 'Ingeniero de Excelencia Operacional (Lean)', 'MetalMecánica Sur', 'Medellín (Presencial)', 'ONSITE', 'SENIOR',
    'Proyectos lean manufacturing, control estadístico de procesos, quality management y reducción de mermas.',
    { 'p-ol-test-1': 2 }),
  makeSynJob('syn-ol-21', 'OPERATIONS_LOGISTICS', 'Sourcing Buyer — Supply Chain', 'Andes Corp', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Negociación de procurement, homologación de proveedores, Excel y comunicación con áreas usuarias.',
    { 'p-ol-test-2': 2 }),
  makeSynJob('syn-ol-22', 'OPERATIONS_LOGISTICS', 'Ingeniero de Comercio Exterior', 'Aduanas Global', 'Cartagena (Presencial)', 'ONSITE', 'MID',
    'Trámites aduaneros, declaración de importación, aranceles y manejo portuario.',
    { 'p-ol-val-1': 1, 'p-ol-test-2': 1 }),
  makeSynJob('syn-ol-23', 'OPERATIONS_LOGISTICS', 'Asistente de Recepción y Mensajería', 'Oficinas Centrales', 'Bogotá (Presencial)', 'ONSITE', 'JUNIOR',
    'Atención de conmutador telefónico, registro de visitantes y recepción de correspondencia física.',
    { 'p-ol-val-1': 0, 'p-ol-test-2': 0 }),
  makeSynJob('syn-ol-24', 'OPERATIONS_LOGISTICS', 'Coordinador de Flota y GPS', 'Ruta Segura', 'Cali (Presencial)', 'ONSITE', 'MID',
    'Seguimiento satelital de vehículos, control de combustible y programación de talleres.',
    { 'p-ol-val-1': 1 }),
  makeSynJob('syn-ol-25', 'OPERATIONS_LOGISTICS', 'Logistics & Warehouse Planning Analyst', 'OmniCargo', 'Bogotá (Presencial)', 'ONSITE', 'MID',
    'Supply chain coordination, inventory management, logistics KPIs and Microsoft Excel optimization.',
    { 'p-ol-val-1': 2 }),
  makeSynJob('syn-ol-26', 'OPERATIONS_LOGISTICS', 'Quality Assurance & Lean Lead', 'Precisión Industrial', 'Medellín (Presencial)', 'ONSITE', 'SENIOR',
    'Estandarización de procesos con lean manufacturing, gestión de no conformidades y quality management.',
    { 'p-ol-test-1': 2 }),
  makeSynJob('syn-ol-27', 'OPERATIONS_LOGISTICS', 'Analista Sr. de Compras Técnicas', 'Energía Andina', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Licitaciones de procurement, evaluación financiera de proveedores, Excel y supply chain.',
    { 'p-ol-test-2': 2 }),
  makeSynJob('syn-ol-28', 'OPERATIONS_LOGISTICS', 'Supervisor de Turno Producción Nocturna', 'Empaques del Llano', 'Villavicencio (Presencial)', 'ONSITE', 'MID',
    'Supervisión de 25 operarios de empaque en línea continua y entrega de turno.',
    { 'p-ol-test-1': 1 }),

  // ── EDUCATION_HEALTH (29 vacantes) ──────────────────────
  makeSynJob('syn-eh-01', 'EDUCATION_HEALTH', 'Diseñador Instruccional E-Learning', 'EduVirtual LATAM', 'Colombia (Remoto)', 'REMOTE', 'MID',
    'Diseño de cursos virtuales con instructional design, gestión de contenidos e-learning, teaching & pedagogy y comunicación clara.',
    { 'p-eh-val-1': 2, 'p-eh-test-2': 1 }),
  makeSynJob('syn-eh-02', 'EDUCATION_HEALTH', 'Instructional Design & LMS Specialist', 'LearnSphere Global', 'Remote LATAM', 'REMOTE', 'MID',
    'Develop interactive e-learning modules, apply instructional design frameworks, support teaching & pedagogy and stakeholder communication.',
    { 'p-eh-val-1': 2, 'p-eh-test-2': 1 }),
  makeSynJob('syn-eh-03', 'EDUCATION_HEALTH', 'Especialista en Virtualización de Cursos', 'Universidad Abierta', 'Colombia (Remoto)', 'REMOTE', 'MID',
    'Construcción de rutas formativas e-learning, instructional design, guiones didácticos y acompañamiento docente.',
    { 'p-eh-val-1': 2 }),
  makeSynJob('syn-eh-04', 'EDUCATION_HEALTH', 'Learning Experience Designer (EdTech)', 'Campus Digital', 'Remote Colombia', 'REMOTE', 'MID',
    'Create competency-based assessments, instructional design blueprints, e-learning media and clear communication.',
    { 'p-eh-val-1': 2, 'p-eh-test-2': 1 }),
  makeSynJob('syn-eh-05', 'EDUCATION_HEALTH', 'Coordinador de Seguridad y Salud en el Trabajo (SST)', 'Constructora Sabana', 'Bogotá (Presencial)', 'ONSITE', 'SENIOR',
    'Administración integral del SG-SST, occupational health & safety, auditorías de quality management, KPIs de accidentalidad y comunicación.',
    { 'p-eh-test-1': 2 }),
  makeSynJob('syn-eh-06', 'EDUCATION_HEALTH', 'Senior HSE & Occupational Health Coordinator', 'Andean Manufacturing', 'Bogotá, Colombia (Presencial)', 'ONSITE', 'SENIOR',
    'Lead occupational health & safety compliance, ISO quality management systems, safety KPIs and workforce communication.',
    { 'p-eh-test-1': 2 }),
  makeSynJob('syn-eh-07', 'EDUCATION_HEALTH', 'Líder SG-SST y Prevención de Riesgos', 'Industrias Centrales', 'Bogotá (Presencial)', 'ONSITE', 'SENIOR',
    'Estrategias de occupational health & safety, inspecciones de campo, capacitaciones, quality management e indicadores.',
    { 'p-eh-test-1': 2 }),
  makeSynJob('syn-eh-08', 'EDUCATION_HEALTH', 'Especialista Senior en Salud Ocupacional', 'Red Clínica Nacional', 'Bogotá (Presencial)', 'ONSITE', 'SENIOR',
    'Vigilancia epidemiológica, cumplimiento legal SST, occupational health & safety, KPIs y comités COPASST.',
    { 'p-eh-test-1': 2 }),
  makeSynJob('syn-eh-09', 'EDUCATION_HEALTH', 'Docente y Tutor Universitario Virtual', 'Politécnico Digital', 'Colombia (Remoto)', 'REMOTE', 'MID',
    'Facilitación de clases en línea, teaching & pedagogy, recursos e-learning, instructional design y comunicación asertiva.',
    { 'p-eh-test-2': 2, 'p-eh-val-1': 1 }),
  makeSynJob('syn-eh-10', 'EDUCATION_HEALTH', 'Online Faculty Tutor & Curriculum Mentor', 'Academia Global', 'Remote LATAM', 'REMOTE', 'MID',
    'Deliver live virtual seminars, apply teaching & pedagogy best practices, evaluate e-learning assignments and clear communication.',
    { 'p-eh-test-2': 2, 'p-eh-val-1': 1 }),
  makeSynJob('syn-eh-11', 'EDUCATION_HEALTH', 'Profesor Virtual de Pregrado (Competencias)', 'U. Innovación', 'Colombia (Remoto)', 'REMOTE', 'MID',
    'Tutoría sincrónica, retroalimentación de rúbricas, teaching & pedagogy, entornos e-learning y acompañamiento estudiantil.',
    { 'p-eh-test-2': 2 }),
  makeSynJob('syn-eh-12', 'EDUCATION_HEALTH', 'Academic Tutor — Distance Education', 'VirtualEd Corp', 'Remote Colombia', 'REMOTE', 'MID',
    'Support online learners, adapt teaching & pedagogy materials, moderate e-learning forums and strengthen communication.',
    { 'p-eh-test-2': 2 }),
  makeSynJob('syn-eh-13', 'EDUCATION_HEALTH', 'Médico General Consulta Externa', 'Clínica del Sur', 'Bogotá (Presencial)', 'ONSITE', 'MID',
    'Atención clínica directa a pacientes ambulatorios, diagnóstico médico y prescripción farmacológica.',
    { 'p-eh-test-1': 0, 'p-eh-val-1': 0, 'p-eh-test-2': 0 }),
  makeSynJob('syn-eh-14', 'EDUCATION_HEALTH', 'Enfermero Jefe Unidad Cuidados Intensivos', 'Hospital Central', 'Medellín (Presencial)', 'ONSITE', 'SENIOR',
    'Manejo clínico de pacientes críticos, administración de medicamentos intravenosos y turnos rotativos hospitalarios.',
    { 'p-eh-test-1': 0, 'p-eh-test-2': 0 }),
  makeSynJob('syn-eh-15', 'EDUCATION_HEALTH', 'Auxiliar de Odontología', 'Sonrisa Vital', 'Cali (Presencial)', 'ONSITE', 'JUNIOR',
    'Esterilización de instrumental dental, asistencia en sillón odontológico y agendamiento de citas.',
    { 'p-eh-test-1': 0, 'p-eh-val-1': 0 }),
  makeSynJob('syn-eh-16', 'EDUCATION_HEALTH', 'Docente de Preescolar Bilingüe', 'Colegio Campestre', 'Bogotá (Presencial)', 'ONSITE', 'JUNIOR',
    'Cuidado y enseñanza presencial a niños de 3 a 5 años en aula física con actividades lúdicas.',
    { 'p-eh-test-2': 1, 'p-eh-val-1': 0 }),
  makeSynJob('syn-eh-17', 'EDUCATION_HEALTH', 'Fisioterapeuta Deportivo', 'Centro Rehab', 'Bogotá (Presencial)', 'ONSITE', 'MID',
    'Terapia física presencial de lesiones musculares y rehabilitación posquirúrgica.',
    { 'p-eh-test-1': 0, 'p-eh-test-2': 0 }),
  makeSynJob('syn-eh-18', 'EDUCATION_HEALTH', 'Analista SST Junior — Registros', 'Obra Civil Express', 'Bogotá (Presencial)', 'ONSITE', 'JUNIOR',
    'Entrega de elementos de protección personal y diligenciamiento de formatos de inducción en obra.',
    { 'p-eh-test-1': 1 }),
  makeSynJob('syn-eh-19', 'EDUCATION_HEALTH', 'Coordinador Académico Virtual', 'Instituto Saber', 'Colombia (Remoto)', 'REMOTE', 'MID',
    'Seguimiento a tutores en línea, calidad e-learning, teaching & pedagogy y mejora de cursos.',
    { 'p-eh-val-1': 1, 'p-eh-test-2': 2 }),
  makeSynJob('syn-eh-20', 'EDUCATION_HEALTH', 'Especialista en Capacitación Corporativa', 'Talento & Cultura', 'Bogotá (Híbrido)', 'HYBRID', 'MID',
    'Diseño de talleres internos, instructional design, evaluación de aprendizaje y comunicación.',
    { 'p-eh-val-1': 1, 'p-eh-test-2': 1 }),
  makeSynJob('syn-eh-21', 'EDUCATION_HEALTH', 'Químico Farmacéutico Regente', 'Droguería Salud', 'Bogotá (Presencial)', 'ONSITE', 'MID',
    'Control de inventario de medicamentos, farmacovigilancia y dispensación en punto físico.',
    { 'p-eh-test-1': 0 }),
  makeSynJob('syn-eh-22', 'EDUCATION_HEALTH', 'Psicólogo Clínico Infantil', 'Centro Bienestar', 'Medellín (Presencial)', 'ONSITE', 'MID',
    'Terapia psicológica presencial, aplicación de pruebas psicométricas y orientación familiar.',
    { 'p-eh-val-1': 0, 'p-eh-test-1': 0, 'p-eh-test-2': 0 }),
  makeSynJob('syn-eh-23', 'EDUCATION_HEALTH', 'Arquitecto de Contenidos E-Learning', 'EduCloud SAS', 'Remote Colombia', 'REMOTE', 'MID',
    'Experiencias formativas digitales con instructional design, e-learning, teaching & pedagogy y comunicación.',
    { 'p-eh-val-1': 2, 'p-eh-test-2': 1 }),
  makeSynJob('syn-eh-24', 'EDUCATION_HEALTH', 'Gerente Nacional HSE / SST', 'Energía Global', 'Bogotá (Presencial)', 'ONSITE', 'SENIOR',
    'Estrategia corporativa de occupational health & safety, auditorías de quality management y KPIs.',
    { 'p-eh-test-1': 2 }),
  makeSynJob('syn-eh-25', 'EDUCATION_HEALTH', 'Tutor de Posgrado en Educación Virtual', 'Red Universitaria', 'Remote Colombia', 'REMOTE', 'MID',
    'Acompañamiento de tesis en modalidad virtual, teaching & pedagogy, e-learning y comunicación.',
    { 'p-eh-test-2': 2 }),
  makeSynJob('syn-eh-26', 'EDUCATION_HEALTH', 'Bibliotecólogo Archivo Histórico', 'Fundación Cultural', 'Bogotá (Presencial)', 'ONSITE', 'MID',
    'Catalogación de libros físicos, restauración documental y atención en sala de lectura.',
    { 'p-eh-val-1': 0, 'p-eh-test-2': 0 }),
  makeSynJob('syn-eh-27', 'EDUCATION_HEALTH', 'Bacteriólogo Laboratorio Clínico', 'BioLab SAS', 'Cali (Presencial)', 'ONSITE', 'MID',
    'Procesamiento de muestras biológicas, control de equipos hematológicos y reporte de análisis.',
    { 'p-eh-test-1': 0 }),
  makeSynJob('syn-eh-28', 'EDUCATION_HEALTH', 'Productor Multimedia Educativo', 'EdTech Studio', 'Remote Colombia', 'REMOTE', 'MID',
    'Edición de cápsulas de video y recursos interactivos SCORM para plataformas e-learning.',
    { 'p-eh-val-1': 1, 'p-eh-test-2': 1 }),
  makeSynJob('syn-eh-29', 'EDUCATION_HEALTH', 'Inspector de Higiene Industrial', 'Prevención Total', 'Bogotá (Presencial)', 'ONSITE', 'SENIOR',
    'Mediciones ambientales, gestión de riesgo químico, occupational health & safety y normas SST.',
    { 'p-eh-test-1': 2 })
];

// ── 3. Benchmark PI2: Duplicados cross-fuente (28 pares: 14 positivos + 14 negativos) ──
const DUPLICATES_BENCHMARK = [
  // 14 POSITIVOS (misma vacante con ruido de título, sufijos legales y distinta plataforma)
  { id: 'dup-pos-01', expectedDuplicate: true, jobA: { title: 'SAP BTP Solutions Architect (Remoto)', company: 'Andes Cloud S.A.S.', location: 'Remote', remote: true }, jobB: { title: '[Urgente] SAP BTP Solutions Architect (All genders)', company: 'Andes Cloud SAS', location: 'Remoto · Colombia', remote: true } },
  { id: 'dup-pos-02', expectedDuplicate: true, jobA: { title: 'Senior Backend Developer (m/f/d)', company: 'TechBridge GmbH', location: 'Remote', remote: true }, jobB: { title: 'Senior Backend Developer', company: 'TechBridge', location: 'Anywhere (Remote)', remote: true } },
  { id: 'dup-pos-03', expectedDuplicate: true, jobA: { title: 'Financial Analyst FP&A - Full-Time', company: 'Capital Group Inc.', location: 'Bogotá, Colombia', remote: false }, jobB: { title: 'Financial Analyst FP&A', company: 'Capital Group Inc', location: 'Bogotá', remote: false } },
  { id: 'dup-pos-04', expectedDuplicate: true, jobA: { title: 'Especialista SEO y Analítica (100% remoto)', company: 'Impulso Digital Ltda.', location: 'Remoto', remote: true }, jobB: { title: 'Especialista SEO y Analítica', company: 'Impulso Digital', location: 'Remote', remote: true } },
  { id: 'dup-pos-05', expectedDuplicate: true, jobA: { title: 'Coordinador de Logística e Inventarios [Remoto]', company: 'CargaAndes S.A.', location: 'Remote', remote: true }, jobB: { title: 'Coordinador de Logística e Inventarios', company: 'CargaAndes SA', location: 'Colombia (Remoto)', remote: true } },
  { id: 'dup-pos-06', expectedDuplicate: true, jobA: { title: 'Diseñador Instruccional E-Learning (Tiempo completo)', company: 'EduVirtual Corp.', location: 'Remoto', remote: true }, jobB: { title: 'Diseñador Instruccional E-Learning', company: 'EduVirtual', location: 'Remote Worldwide', remote: true } },
  { id: 'dup-pos-07', expectedDuplicate: true, jobA: { title: 'Data Engineer - Python & SQL', company: 'DataCol LLC', location: 'Medellín, Antioquia', remote: false }, jobB: { title: 'Data Engineer — Python & SQL (Urgente)', company: 'DataCol L.L.C.', location: 'Medellín', remote: false } },
  { id: 'dup-pos-08', expectedDuplicate: true, jobA: { title: 'Account Executive B2B (Hybrid)', company: 'SaaSBridge Ltd.', location: 'Bogotá', workMode: 'HYBRID' }, jobB: { title: 'Account Executive B2B [Híbrido]', company: 'SaaSBridge Limited', location: 'Bogotá, Colombia', workMode: 'HYBRID' } },
  { id: 'dup-pos-09', expectedDuplicate: true, jobA: { title: 'Auditor Interno Senior NIIF (Presencial)', company: 'Global Assurance S.A.S.', location: 'Bogotá, DC', remote: false }, jobB: { title: 'Auditor Interno Senior NIIF', company: 'Global Assurance', location: 'Bogotá', remote: false } },
  { id: 'dup-pos-10', expectedDuplicate: true, jobA: { title: 'Lean Manufacturing Lead (f/m/d)', company: 'Apex Industrial AG', location: 'Medellín', remote: false }, jobB: { title: 'Lean Manufacturing Lead', company: 'Apex Industrial', location: 'Medellín, Colombia', remote: false } },
  { id: 'dup-pos-11', expectedDuplicate: true, jobA: { title: 'Occupational Health & Safety Coordinator', company: 'Sabana Group S.A. de C.V.', location: 'Bogotá', remote: false }, jobB: { title: 'Occupational Health & Safety Coordinator — Full Time', company: 'Sabana Group', location: 'Bogotá · Colombia', remote: false } },
  { id: 'dup-pos-12', expectedDuplicate: true, jobA: { title: 'TypeScript API Engineer (Remote)', company: 'CloudCore S.L.', location: 'Remote', remote: true }, jobB: { title: 'TypeScript API Engineer', company: 'CloudCore SL', location: 'Worldwide', remote: true } },
  { id: 'dup-pos-13', expectedDuplicate: true, jobA: { title: 'Procurement Analyst (h/m)', company: 'RedCompras S.R.L.', location: 'Cali, Colombia', remote: false }, jobB: { title: 'Procurement Analyst', company: 'RedCompras', location: 'Cali', remote: false } },
  { id: 'dup-pos-14', expectedDuplicate: true, jobA: { title: 'Docente Virtual de Educación Superior', company: 'Campus Digital B.V.', location: 'Remoto', remote: true }, jobB: { title: 'Docente Virtual de Educación Superior (Remoto)', company: 'Campus Digital BV', location: 'Remote', remote: true } },

  // 14 NEGATIVOS (pares similares pero vacantes distintas: distinto rol, seniority o ciudad)
  { id: 'dup-neg-01', expectedDuplicate: false, jobA: { title: 'SAP BTP Solutions Architect', company: 'Andes Cloud S.A.S.', location: 'Remote', remote: true }, jobB: { title: 'SAP FICO Functional Consultant', company: 'Andes Cloud S.A.S.', location: 'Remote', remote: true } },
  { id: 'dup-neg-02', expectedDuplicate: false, jobA: { title: 'Senior Backend Developer', company: 'TechBridge GmbH', location: 'Remote', remote: true }, jobB: { title: 'Junior Backend Developer', company: 'TechBridge GmbH', location: 'Remote', remote: true } },
  { id: 'dup-neg-03', expectedDuplicate: false, jobA: { title: 'Financial Analyst FP&A', company: 'Capital Group Inc.', location: 'Bogotá', remote: false }, jobB: { title: 'Financial Analyst FP&A', company: 'Capital Group Inc.', location: 'Medellín', remote: false } },
  { id: 'dup-neg-04', expectedDuplicate: false, jobA: { title: 'Especialista SEO', company: 'Impulso Digital', location: 'Remote', remote: true }, jobB: { title: 'Especialista SEM', company: 'Impulso Digital', location: 'Remote', remote: true } },
  { id: 'dup-neg-05', expectedDuplicate: false, jobA: { title: 'Coordinador de Logística', company: 'CargaAndes S.A.', location: 'Bogotá', remote: false }, jobB: { title: 'Coordinador de Logística', company: 'LogiExpress S.A.', location: 'Bogotá', remote: false } },
  { id: 'dup-neg-06', expectedDuplicate: false, jobA: { title: 'Diseñador Instruccional', company: 'EduVirtual', location: 'Remote', remote: true }, jobB: { title: 'Tutor Académico Virtual', company: 'EduVirtual', location: 'Remote', remote: true } },
  { id: 'dup-neg-07', expectedDuplicate: false, jobA: { title: 'Data Engineer', company: 'DataCol', location: 'Medellín', remote: false }, jobB: { title: 'Data Analyst', company: 'DataCol', location: 'Medellín', remote: false } },
  { id: 'dup-neg-08', expectedDuplicate: false, jobA: { title: 'Account Executive B2B', company: 'SaaSBridge', location: 'Bogotá', remote: false }, jobB: { title: 'Account Executive B2B', company: 'SaaSBridge', location: 'Remote', remote: true } },
  { id: 'dup-neg-09', expectedDuplicate: false, jobA: { title: 'Auditor Interno Senior', company: 'Global Assurance', location: 'Bogotá', remote: false }, jobB: { title: 'Auditor Externo Junior', company: 'Global Assurance', location: 'Bogotá', remote: false } },
  { id: 'dup-neg-10', expectedDuplicate: false, jobA: { title: 'Lean Manufacturing Lead', company: 'Apex Industrial', location: 'Medellín', remote: false }, jobB: { title: 'Quality Assurance Manager', company: 'Apex Industrial', location: 'Medellín', remote: false } },
  { id: 'dup-neg-11', expectedDuplicate: false, jobA: { title: 'Coordinador SST', company: 'Sabana Group', location: 'Bogotá', remote: false }, jobB: { title: 'Coordinador SST', company: 'Sabana Group', location: 'Cali', remote: false } },
  { id: 'dup-neg-12', expectedDuplicate: false, jobA: { title: 'Node.js Developer', company: 'CloudCore', location: 'Remote', remote: true }, jobB: { title: 'Python Developer', company: 'CloudCore', location: 'Remote', remote: true } },
  { id: 'dup-neg-13', expectedDuplicate: false, jobA: { title: 'Analista de Compras', company: 'RedCompras', location: 'Cali', remote: false }, jobB: { title: 'Gerente de Compras', company: 'RedCompras', location: 'Cali', remote: false } },
  { id: 'dup-neg-14', expectedDuplicate: false, jobA: { title: 'Frontend Engineer', company: 'Pixel Studio', location: 'Remote', remote: true }, jobB: { title: 'Backend Engineer', company: 'Pixel Studio', location: 'Remote', remote: true } }
];

// ── 4. Benchmark PI2: Calidad y vigencia de enlaces (26 casos controlados) ──
const LINKS_BENCHMARK = [
  // Permalinks directos activos (8 -> expectedKeep: true, expectedStatus: 'ACTIVE')
  { id: 'lnk-ok-1', mode: 'local', path: '/jobs/sap-btp-architect-1001', httpStatus: 200, body: '<html><body><h1>SAP BTP Architect</h1><p>Apply now for this role.</p></body></html>', expectedKeep: true, expectedStatus: 'ACTIVE', category: 'DIRECT_ACTIVE' },
  { id: 'lnk-ok-2', mode: 'local', path: '/vacante/desarrollador-backend-2002', httpStatus: 200, body: '<html><body><h1>Desarrollador Backend</h1><p>Postúlate hoy mismo.</p></body></html>', expectedKeep: true, expectedStatus: 'ACTIVE', category: 'DIRECT_ACTIVE' },
  { id: 'lnk-ok-3', mode: 'local', path: '/oferta/analista-financiero-3003', httpStatus: 200, body: '<html><body><h1>Analista Financiero</h1><p>Excelente oportunidad laboral.</p></body></html>', expectedKeep: true, expectedStatus: 'ACTIVE', category: 'DIRECT_ACTIVE' },
  { id: 'lnk-ok-4', mode: 'local', path: '/careers/positions/data-engineer-4004', httpStatus: 200, body: '<html><body><h1>Data Engineer</h1><p>Join our analytics team.</p></body></html>', expectedKeep: true, expectedStatus: 'ACTIVE', category: 'DIRECT_ACTIVE' },
  { id: 'lnk-ok-5', mode: 'local', path: '/jobs/marketing-seo-5005', httpStatus: 200, body: '<html><body><h1>SEO Specialist</h1><p>Remote LATAM position.</p></body></html>', expectedKeep: true, expectedStatus: 'ACTIVE', category: 'DIRECT_ACTIVE' },
  { id: 'lnk-ok-6', mode: 'local', path: '/jobs/supply-chain-lead-6006', httpStatus: 200, body: '<html><body><h1>Supply Chain Lead</h1><p>Bogotá onsite opportunity.</p></body></html>', expectedKeep: true, expectedStatus: 'ACTIVE', category: 'DIRECT_ACTIVE' },
  { id: 'lnk-ok-7', mode: 'local', path: '/jobs/instructional-designer-7007', httpStatus: 200, body: '<html><body><h1>Instructional Designer</h1><p>E-Learning remote role.</p></body></html>', expectedKeep: true, expectedStatus: 'ACTIVE', category: 'DIRECT_ACTIVE' },
  { id: 'lnk-ok-8', mode: 'local', path: '/jobs/sst-coordinator-8008', httpStatus: 200, body: '<html><body><h1>Coordinador SST</h1><p>Convocatoria abierta.</p></body></html>', expectedKeep: true, expectedStatus: 'ACTIVE', category: 'DIRECT_ACTIVE' },

  // Bloqueos anti-bot honestos (3 -> expectedKeep: true, expectedStatus: 'UNVERIFIED')
  { id: 'lnk-bot-1', mode: 'local', path: '/jobs/protected-cf-9001', httpStatus: 403, body: '<html>Cloudflare Access Denied</html>', expectedKeep: true, expectedStatus: 'UNVERIFIED', category: 'ANTIBOT_BLOCK' },
  { id: 'lnk-bot-2', mode: 'local', path: '/jobs/rate-limited-9002', httpStatus: 429, body: 'Too Many Requests', expectedKeep: true, expectedStatus: 'UNVERIFIED', category: 'ANTIBOT_BLOCK' },
  { id: 'lnk-bot-3', mode: 'local', path: '/jobs/auth-gate-9003', httpStatus: 401, body: 'Unauthorized', expectedKeep: true, expectedStatus: 'UNVERIFIED', category: 'ANTIBOT_BLOCK' },

  // Listados genéricos y homepages (6 -> expectedKeep: false, expectedStatus: 'INVALID_LINK')
  { id: 'lnk-gen-1', mode: 'raw', rawUrl: 'https://www.elempleo.com/co/ofertas-empleo/?trabajo=SAP+BTP', expectedKeep: false, expectedStatus: 'INVALID_LINK', category: 'GENERIC_LISTING' },
  { id: 'lnk-gen-2', mode: 'raw', rawUrl: 'https://www.portal.example.org/jobs?q=developer', expectedKeep: false, expectedStatus: 'INVALID_LINK', category: 'GENERIC_LISTING' },
  { id: 'lnk-gen-3', mode: 'raw', rawUrl: 'https://www.portal.example.org/search', expectedKeep: false, expectedStatus: 'INVALID_LINK', category: 'GENERIC_LISTING' },
  { id: 'lnk-gen-4', mode: 'raw', rawUrl: 'https://www.portal.example.org/', expectedKeep: false, expectedStatus: 'INVALID_LINK', category: 'HOMEPAGE' },
  { id: 'lnk-gen-5', mode: 'raw', rawUrl: 'https://www.portal.example.org/trabajo-de-analista-financiero/', expectedKeep: false, expectedStatus: 'INVALID_LINK', category: 'GENERIC_LISTING' },
  { id: 'lnk-gen-6', mode: 'raw', rawUrl: 'https://www.portal.example.org/careers/', expectedKeep: false, expectedStatus: 'INVALID_LINK', category: 'GENERIC_LISTING' },

  // Redirecciones a home o listado genérico (2 -> expectedKeep: false, expectedStatus: 'INVALID_LINK')
  { id: 'lnk-red-1', mode: 'local', path: '/jobs/redirect-home-9101', httpStatus: 302, redirectTo: '/', expectedKeep: false, expectedStatus: 'INVALID_LINK', category: 'REDIRECT_GENERIC' },
  { id: 'lnk-red-2', mode: 'local', path: '/jobs/redirect-search-9102', httpStatus: 302, redirectTo: '/jobs/search', expectedKeep: false, expectedStatus: 'INVALID_LINK', category: 'REDIRECT_GENERIC' },

  // HTTP 404 / 410 / 500 (3 -> expectedKeep: false)
  { id: 'lnk-exp-1', mode: 'local', path: '/jobs/not-found-9201', httpStatus: 404, body: 'Not Found', expectedKeep: false, expectedStatus: 'EXPIRED', category: 'HTTP_404' },
  { id: 'lnk-exp-2', mode: 'local', path: '/jobs/gone-9202', httpStatus: 410, body: 'Gone', expectedKeep: false, expectedStatus: 'EXPIRED', category: 'HTTP_410' },
  { id: 'lnk-err-1', mode: 'local', path: '/jobs/server-error-9203', httpStatus: 500, body: 'Internal Error', expectedKeep: false, expectedStatus: 'INVALID_LINK', category: 'HTTP_500' },

  // HTML con texto explícito de vacante cerrada ES/EN (4 -> expectedKeep: false, expectedStatus: 'EXPIRED')
  { id: 'lnk-cls-1', mode: 'local', path: '/jobs/closed-es-9301', httpStatus: 200, body: '<html><body><p>Lo sentimos, esta vacante cerrada ya no recibe hojas de vida.</p></body></html>', expectedKeep: false, expectedStatus: 'EXPIRED', category: 'CLOSED_HTML_ES' },
  { id: 'lnk-cls-2', mode: 'local', path: '/jobs/closed-es-9302', httpStatus: 200, body: '<html><body><p>El proceso de selección cerrado el día viernes.</p></body></html>', expectedKeep: false, expectedStatus: 'EXPIRED', category: 'CLOSED_HTML_ES' },
  { id: 'lnk-cls-3', mode: 'local', path: '/jobs/closed-en-9303', httpStatus: 200, body: '<html><body><p>This job is no longer accepting applications.</p></body></html>', expectedKeep: false, expectedStatus: 'EXPIRED', category: 'CLOSED_HTML_EN' },
  { id: 'lnk-cls-4', mode: 'local', path: '/jobs/closed-en-9304', httpStatus: 200, body: '<html><body><p>Sorry, this position has been filled.</p></body></html>', expectedKeep: false, expectedStatus: 'EXPIRED', category: 'CLOSED_HTML_EN' }
];

// ── 5. Benchmark PI3: 10 pares (CV, vacante) + 9 respuestas STAR ──
const RESUME_INTERVIEW_BENCHMARK = {
  cvJobPairs: [
    {
      id: 'cv-sw-1',
      sector: 'SOFTWARE_IT',
      containsSensitivePii: true,
      resumeText: 'RESUMEN\nCédula: 1020304050. Edad: 29 años. Arquitecto de software SAP con foco en servicios en la nube.\nEXPERIENCIA\nLideré la migración de 12 APIs en SAP BTP usando SAP CAP, Node.js y SAP HANA, reduciendo latencia en 40 %.\nEDUCACIÓN\nIngeniería de Software, 2020.\nHABILIDADES\nSAP BTP, SAP CAP, Node.js, SAP HANA, OData, Git',
      job: { title: 'SAP BTP Senior Developer', description: 'Require SAP BTP, SAP CAP, Node.js, Docker, CI/CD, SAP HANA.' },
      expectedResumeSkills: ['SAP BTP', 'SAP CAP', 'Node.js', 'SAP HANA', 'OData', 'Git'],
      expectedMissingSkills: ['Docker', 'CI/CD']
    },
    {
      id: 'cv-sw-2',
      sector: 'SOFTWARE_IT',
      containsSensitivePii: false,
      resumeText: 'RESUMEN\nIngeniero backend con 4 años construyendo APIs REST escalables.\nEXPERIENCIA\nImplementé microservicios con TypeScript, Node.js, SQL y pruebas automatizadas logrando 99.9 % de disponibilidad.\nEDUCACIÓN\nIngeniería de Sistemas.\nHABILIDADES\nTypeScript, Node.js, SQL, REST API, Docker',
      job: { title: 'Backend Engineer', description: 'Stack: TypeScript, Node.js, SQL, REST API, Docker, Kubernetes.' },
      expectedResumeSkills: ['TypeScript', 'Node.js', 'SQL', 'REST API', 'Docker'],
      expectedMissingSkills: ['Kubernetes']
    },
    {
      id: 'cv-bf-1',
      sector: 'BUSINESS_FINANCE',
      containsSensitivePii: true,
      resumeText: 'RESUMEN\nEstado civil: soltero. Dirección: Calle 45 # 12-30. Analista financiero con 4 años en presupuesto y control.\nEXPERIENCIA\nOptimicé modelos de FP&A y variaciones en Microsoft Excel reduciendo el cierre en 30 %.\nEDUCACIÓN\nFinanzas y Relaciones Internacionales.\nHABILIDADES\nFP&A, Financial Modeling, Microsoft Excel, KPIs',
      job: { title: 'Senior Financial Analyst', description: 'Require FP&A, Financial Modeling, Microsoft Excel, Power BI, SQL.' },
      expectedResumeSkills: ['FP&A', 'Financial Modeling', 'Microsoft Excel', 'KPIs'],
      expectedMissingSkills: ['Power BI', 'SQL']
    },
    {
      id: 'cv-bf-2',
      sector: 'BUSINESS_FINANCE',
      containsSensitivePii: false,
      resumeText: 'RESUMEN\nAuditor contable senior con dominio normativo internacional.\nEXPERIENCIA\nDirigí 15 auditorías financieras bajo NIIF / IFRS mejorando exactitud de cierres en 25 %.\nEDUCACIÓN\nContaduría Pública.\nHABILIDADES\nFinancial Audit, NIIF / IFRS, Microsoft Excel, KPIs',
      job: { title: 'Audit Lead', description: 'Require Financial Audit, NIIF / IFRS, Microsoft Excel, Power BI.' },
      expectedResumeSkills: ['Financial Audit', 'NIIF / IFRS', 'Microsoft Excel', 'KPIs'],
      expectedMissingSkills: ['Power BI']
    },
    {
      id: 'cv-ms-1',
      sector: 'MARKETING_SALES',
      containsSensitivePii: false,
      resumeText: 'RESUMEN\nEspecialista en crecimiento orgánico y analítica digital.\nEXPERIENCIA\nIncrementé tráfico orgánico 65 % ejecutando estrategias de SEO, SEM, content marketing y Google Analytics.\nEDUCACIÓN\nMercadeo.\nHABILIDADES\nDigital Marketing, SEO, SEM, Google Analytics, Content Marketing',
      job: { title: 'Digital Growth Lead', description: 'Require Digital Marketing, SEO, SEM, Google Analytics, CRM.' },
      expectedResumeSkills: ['Digital Marketing', 'SEO', 'SEM', 'Google Analytics', 'Content Marketing'],
      expectedMissingSkills: ['CRM']
    },
    {
      id: 'cv-ms-2',
      sector: 'MARKETING_SALES',
      containsSensitivePii: false,
      resumeText: 'RESUMEN\nEjecutivo comercial B2B orientado a metas de crecimiento SaaS.\nEXPERIENCIA\nSuperé la cuota anual en 120 % gestionando cuentas clave en CRM y KPIs de conversión.\nEDUCACIÓN\nAdministración de Empresas.\nHABILIDADES\nB2B Sales, CRM, KPIs, Communication',
      job: { title: 'Enterprise Account Executive', description: 'Require B2B Sales, CRM, KPIs, Communication, Digital Marketing.' },
      expectedResumeSkills: ['B2B Sales', 'CRM', 'KPIs', 'Communication'],
      expectedMissingSkills: ['Digital Marketing']
    },
    {
      id: 'cv-ol-1',
      sector: 'OPERATIONS_LOGISTICS',
      containsSensitivePii: false,
      resumeText: 'RESUMEN\nCoordinador logístico enfocado en nivel de servicio y costos.\nEXPERIENCIA\nReduje quiebres de stock en 22 % aplicando inventory management, supply chain, logística y Microsoft Excel.\nEDUCACIÓN\nIngeniería Industrial.\nHABILIDADES\nSupply Chain, Inventory Management, Logistics, Microsoft Excel, KPIs',
      job: { title: 'Supply Chain Coordinator', description: 'Require Supply Chain, Inventory Management, Logistics, Lean Manufacturing.' },
      expectedResumeSkills: ['Supply Chain', 'Inventory Management', 'Logistics', 'Microsoft Excel', 'KPIs'],
      expectedMissingSkills: ['Lean Manufacturing']
    },
    {
      id: 'cv-ol-2',
      sector: 'OPERATIONS_LOGISTICS',
      containsSensitivePii: false,
      resumeText: 'RESUMEN\nIngeniero industrial especialista en mejora continua.\nEXPERIENCIA\nLideré proyectos de Lean Manufacturing y Quality Management reduciendo mermas en 18 %.\nEDUCACIÓN\nIngeniería de Producción.\nHABILIDADES\nLean Manufacturing, Quality Management, KPIs',
      job: { title: 'Operations Excellence Lead', description: 'Require Lean Manufacturing, Quality Management, KPIs, Procurement.' },
      expectedResumeSkills: ['Lean Manufacturing', 'Quality Management', 'KPIs'],
      expectedMissingSkills: ['Procurement']
    },
    {
      id: 'cv-eh-1',
      sector: 'EDUCATION_HEALTH',
      containsSensitivePii: false,
      resumeText: 'RESUMEN\nDiseñadora instruccional de programas virtuales de educación superior.\nEXPERIENCIA\nDiseñé 18 cursos e-learning aplicando instructional design y teaching & pedagogy logrando 92 % de aprobación.\nEDUCACIÓN\nPedagogía.\nHABILIDADES\nInstructional Design, E-Learning, Teaching & Pedagogy, Communication',
      job: { title: 'E-Learning Specialist', description: 'Require Instructional Design, E-Learning, Teaching & Pedagogy, Communication.' },
      expectedResumeSkills: ['Instructional Design', 'E-Learning', 'Teaching & Pedagogy', 'Communication'],
      expectedMissingSkills: []
    },
    {
      id: 'cv-eh-2',
      sector: 'EDUCATION_HEALTH',
      containsSensitivePii: false,
      resumeText: 'RESUMEN\nCoordinador de Seguridad y Salud en el Trabajo.\nEXPERIENCIA\nImplementé SG-SST bajo Occupational Health & Safety y Quality Management reduciendo incidentes 35 %.\nEDUCACIÓN\nEspecialización Salud Ocupacional.\nHABILIDADES\nOccupational Health & Safety, Quality Management, KPIs, Communication',
      job: { title: 'HSE Manager', description: 'Require Occupational Health & Safety, Quality Management, KPIs, Communication.' },
      expectedResumeSkills: ['Occupational Health & Safety', 'Quality Management', 'KPIs', 'Communication'],
      expectedMissingSkills: []
    }
  ],
  starAnswers: [
    // 3 FUERTES
    {
      id: 'star-strong-1', tier: 'STRONG', sector: 'SOFTWARE_IT', interviewType: 'BEHAVIORAL',
      question: { competency: 'Optimización de APIs', questionText: 'Describe un cuello de botella técnico resuelto.', expectedSignals: ['diagnostico', 'api', 'base de datos', 'latencia', 'pruebas', 'resultado'] },
      answer: 'Cuando trabajaba en el proyecto de facturación electrónica enfrentábamos demoras severas en la API OData. Mi objetivo era estabilizar las consultas en base de datos antes del cierre mensual. Primero realicé un diagnóstico de índices y refactoricé las proyecciones CDS; además implementé caché y pruebas automatizadas. Como resultado reduje la latencia en 48 % para 15000 usuarios y ahorramos 12 horas semanales de soporte.'
    },
    {
      id: 'star-strong-2', tier: 'STRONG', sector: 'BUSINESS_FINANCE', interviewType: 'MIXED',
      question: { competency: 'Análisis Presupuestal', questionText: 'Describe un análisis de variaciones presupuestales.', expectedSignals: ['presupuesto', 'variaciones', 'excel', 'kpi', 'recomendacion', 'ahorro'] },
      answer: 'En el proyecto de cierre trimestral enfrentábamos una desviación inesperada en gastos operativos. Mi responsabilidad era conciliar el presupuesto y presentar una recomendación ejecutable. Analicé las variaciones en Excel y Power BI revisando 8 centros de costo y propuse renegociar contratos duplicados. Como resultado logramos un ahorro del 14 % equivalente a $45000000 COP y mejoramos la precisión del KPI de pronóstico.'
    },
    {
      id: 'star-strong-3', tier: 'STRONG', sector: 'OPERATIONS_LOGISTICS', interviewType: 'BEHAVIORAL',
      question: { competency: 'Control de Inventarios', questionText: 'Cómo abordaste un quiebre de stock.', expectedSignals: ['inventario', 'stock', 'proveedores', 'otif', 'solucion', 'resultado'] },
      answer: 'Cuando trabajaba en el centro de distribución surgió un quiebre de stock crítico por retraso de importación. Mi meta era sostener el nivel de servicio sin detener despachos. Coordiné proveedores alternativos, redistribuí inventario entre 3 bodegas y automatizé alertas semanales en un dashboard. Finalmente logramos un indicador OTIF del 96 % y redujimos entregas pendientes en 38 % en 2 semanas.'
    },
    // 3 INTERMEDIAS
    {
      id: 'star-mid-1', tier: 'MEDIUM', sector: 'SOFTWARE_IT', interviewType: 'TECHNICAL',
      question: { competency: 'Seguridad API', questionText: 'Cómo proteges un servicio web.', expectedSignals: ['validacion', 'autenticacion', 'autorizacion', 'aislamiento', 'seguridad'] },
      answer: 'En un servicio web aplico validación de datos de entrada y autenticación mediante tokens antes de consultar registros. También reviso los errores más comunes para evitar fugas de información entre usuarios y hago algunas pruebas básicas antes de subir a producción.'
    },
    {
      id: 'star-mid-2', tier: 'MEDIUM', sector: 'MARKETING_SALES', interviewType: 'MIXED',
      question: { competency: 'Optimización de Embudo', questionText: 'Describe una campaña digital optimizada.', expectedSignals: ['conversion', 'roi', 'analitica', 'optimizacion', 'resultado'] },
      answer: 'Cuando apoyé una campaña de marketing digital revisé la analítica semanal y detecté que las páginas de destino tenían poca conversión. Cambié los llamados a la acción y ajusté las palabras clave con mi equipo. Después de eso la campaña funcionó mejor y recibimos más leads calificados.'
    },
    {
      id: 'star-mid-3', tier: 'MEDIUM', sector: 'EDUCATION_HEALTH', interviewType: 'BEHAVIORAL',
      question: { competency: 'Acompañamiento', questionText: 'Relata una adaptación pedagógica o de atención.', expectedSignals: ['adaptacion', 'seguimiento', 'empatia', 'evaluacion', 'mejora'] },
      answer: 'En un curso virtual varios estudiantes tenían dificultades con el ritmo de entrega. Mi objetivo fue ayudarlos reorganizando las guías de lectura y ofreciendo sesiones cortas de seguimiento. Los participantes valoraron la empatía y la claridad de las actividades propuestas.'
    },
    // 3 DÉBILES
    {
      id: 'star-weak-1', tier: 'WEAK', sector: 'SOFTWARE_IT', interviewType: 'BEHAVIORAL',
      question: { competency: 'Colaboración', questionText: 'Cuéntame de un desacuerdo técnico.', expectedSignals: ['contexto', 'evidencia', 'decision', 'equipo', 'resultado'] },
      answer: 'Pues hablamos un rato y al final hicimos lo que dijo el jefe y funcionó.'
    },
    {
      id: 'star-weak-2', tier: 'WEAK', sector: 'BUSINESS_FINANCE', interviewType: 'MIXED',
      question: { competency: 'Control Interno', questionText: 'Cómo organizaste una auditoría.', expectedSignals: ['cierre', 'cumplimiento', 'auditoria', 'control', 'plazos'] },
      answer: 'Revisamos los archivos rápido y entregamos el documento a tiempo.'
    },
    {
      id: 'star-weak-3', tier: 'WEAK', sector: 'OPERATIONS_LOGISTICS', interviewType: 'BEHAVIORAL',
      question: { competency: 'Gestión bajo presión', questionText: 'Relata una jornada de alta demanda.', expectedSignals: ['priorizacion', 'coordinacion', 'entregas', 'calidad', 'resultado'] },
      answer: 'Trabajamos bastante duro ese día hasta terminar todo.'
    }
  ]
};

function main() {
  if (!fs.existsSync(RAW_SNAPSHOT_PATH)) {
    throw new Error(`Falta instantánea real en ${RAW_SNAPSHOT_PATH}`);
  }
  const rawSnap = JSON.parse(fs.readFileSync(RAW_SNAPSHOT_PATH, 'utf8'));

  // Validar cero atributos sensibles en perfiles
  for (const p of PROFILES) {
    const forbidden = findForbiddenSensitiveKeys(p.profile);
    if (forbidden.length) throw new Error(`Perfil ${p.id} contiene claves sensibles: ${forbidden.join(', ')}`);
    const sanitized = sanitizeSensitiveText(p.profile.summary);
    if (sanitized.stripped.length) throw new Error(`Perfil ${p.id} contiene texto sensible: ${sanitized.stripped.join(', ')}`);
  }

  // Enriquecer vacantes reales
  const realJobs = (rawSnap.jobs || []).map((j) => {
    const enriched = enrichJobPosting(j);
    const urlCheck = validateJobUrl(j.url);
    return {
      id: j.id,
      title: enriched.title,
      company: enriched.company,
      location: enriched.location,
      remote: Boolean(enriched.remote),
      workMode: enriched.workMode || (enriched.remote ? 'REMOTE' : 'ANY'),
      seniority: enriched.seniority || 'MID',
      url: urlCheck.url || j.url,
      description: enriched.description || '',
      publishedAt: enriched.publishedAt || `${CAPTURED_AT}T00:00:00.000Z`,
      provider: j.provider,
      source: j.source,
      origin: 'REAL_PUBLIC_SNAPSHOT',
      capturedAt: rawSnap.capturedAt || CAPTURED_AT,
      sector: inferRealJobSector(j),
      extractedSkillsJson: enriched.extractedSkillsJson || '[]'
    };
  });

  // Enriquecer vacantes sintéticas documentadas y construir relevance-judgments
  const syntheticJobs = [];
  const judgmentsByProfile = {};
  for (const p of PROFILES) {
    judgmentsByProfile[p.id] = {};
  }

  for (const { raw, relSpec } of SYNTHETIC_SPECS) {
    const enriched = enrichJobPosting(raw);
    syntheticJobs.push({
      id: raw.id,
      title: enriched.title,
      company: enriched.company,
      location: enriched.location,
      remote: Boolean(enriched.remote),
      workMode: raw.workMode,
      seniority: raw.seniority,
      url: raw.url,
      description: enriched.description,
      publishedAt: raw.publishedAt,
      provider: raw.provider,
      source: raw.source,
      origin: 'SYNTHETIC_DOCUMENTED',
      capturedAt: raw.capturedAt,
      sector: raw.sector,
      extractedSkillsJson: enriched.extractedSkillsJson || '[]'
    });
    for (const [profileId, grade] of Object.entries(relSpec)) {
      if (judgmentsByProfile[profileId]) {
        judgmentsByProfile[profileId][raw.id] = grade;
      }
    }
  }

  // Juicios conservadores sobre vacantes reales públicas (solo cuando hay afinidad verificable por título/habilidades)
  for (const rj of realJobs) {
    const txt = `${rj.title} ${rj.description}`.toLowerCase();
    for (const p of PROFILES) {
      if (p.sector === 'SOFTWARE_IT') {
        if (p.id === 'p-sw-test-1' && /\b(node\.?js|typescript|backend|api engineer|full.?stack)\b/.test(txt)) {
          judgmentsByProfile[p.id][rj.id] = /\b(node\.?js|typescript)\b/.test(txt) && rj.remote ? 2 : 1;
        } else if (p.id === 'p-sw-test-2' && /\b(data engineer|analytics engineer|python|etl|power bi)\b/.test(txt) && /\b(data|python|analytics|bi)\b/.test(rj.title.toLowerCase())) {
          judgmentsByProfile[p.id][rj.id] = 1;
        } else if (p.id === 'p-sw-val-1' && /\bsap\b/.test(txt)) {
          judgmentsByProfile[p.id][rj.id] = /\b(btp|cap|hana)\b/.test(txt) ? 2 : 1;
        }
      } else if (p.sector === 'BUSINESS_FINANCE') {
        if (p.id === 'p-bf-val-1' && /\b(fp&a|financial analyst|financial planning|finance manager)\b/.test(rj.title.toLowerCase())) {
          judgmentsByProfile[p.id][rj.id] = 1;
        } else if (p.id === 'p-bf-test-1' && /\b(audit|accountant|accounting|ifrs|controller)\b/.test(rj.title.toLowerCase())) {
          judgmentsByProfile[p.id][rj.id] = 1;
        }
      } else if (p.sector === 'MARKETING_SALES') {
        if (p.id === 'p-ms-val-1' && /\b(seo|sem|digital marketing|growth marketing|performance marketing)\b/.test(rj.title.toLowerCase())) {
          judgmentsByProfile[p.id][rj.id] = 2;
        } else if (p.id === 'p-ms-test-1' && /\b(account executive|b2b|sales manager|sales executive)\b/.test(rj.title.toLowerCase())) {
          judgmentsByProfile[p.id][rj.id] = 1;
        } else if (p.id === 'p-ms-test-2' && /\b(content|social media|copywriter)\b/.test(rj.title.toLowerCase())) {
          judgmentsByProfile[p.id][rj.id] = 2;
        }
      } else if (p.sector === 'OPERATIONS_LOGISTICS') {
        if (/\b(supply chain|logistics|operations|inventory|procurement)\b/.test(rj.title.toLowerCase())) {
          if (p.id === 'p-ol-val-1' && /\b(logistics|inventory|supply chain|operations)\b/.test(rj.title.toLowerCase())) {
            judgmentsByProfile[p.id][rj.id] = 1;
          } else if (p.id === 'p-ol-test-2' && /\b(procurement|buyer|sourcing|vendor)\b/.test(rj.title.toLowerCase())) {
            judgmentsByProfile[p.id][rj.id] = 1;
          }
        }
      } else if (p.sector === 'EDUCATION_HEALTH') {
        if (p.id === 'p-eh-val-1' && /\b(instructional|e-?learning|curriculum|learning)\b/.test(rj.title.toLowerCase())) {
          judgmentsByProfile[p.id][rj.id] = 1;
        } else if (p.id === 'p-eh-test-2' && /\b(teacher|tutor|instructor|educator|professor)\b/.test(rj.title.toLowerCase())) {
          judgmentsByProfile[p.id][rj.id] = 1;
        }
      }
    }
  }

  const jobsCorpus = [...realJobs, ...syntheticJobs];

  // Resumen de composición
  const byOrigin = { REAL_PUBLIC_SNAPSHOT: realJobs.length, SYNTHETIC_DOCUMENTED: syntheticJobs.length };
  const byProvider = {};
  const bySector = {};
  for (const j of jobsCorpus) {
    byProvider[j.provider] = (byProvider[j.provider] || 0) + 1;
    bySector[j.sector] = (bySector[j.sector] || 0) + 1;
  }

  fs.writeFileSync(path.join(OUT_DIR, 'profiles.json'), JSON.stringify({
    version: '1.0.0',
    generatedAt: CAPTURED_AT,
    note: '15 perfiles sintéticos documentados (5 validation + 10 test), sin datos personales ni atributos sensibles (ADR-005).',
    profiles: PROFILES
  }, null, 2));

  fs.writeFileSync(path.join(OUT_DIR, 'jobs-corpus.json'), JSON.stringify({
    version: '1.0.0',
    capturedAt: CAPTURED_AT,
    total: jobsCorpus.length,
    byOrigin,
    byProvider,
    bySector,
    jobs: jobsCorpus
  }, null, 2));

  fs.writeFileSync(path.join(OUT_DIR, 'relevance-judgments.json'), JSON.stringify({
    version: '1.0.0',
    createdAt: CAPTURED_AT,
    scale: { '0': 'Irrelevante', '1': 'Parcialmente relevante', '2': 'Altamente relevante' },
    annotationStatus: 'AUTHOR_GOLD_STANDARD_INITIAL',
    doubleAnnotationPending: true,
    note: 'Anotación inicial de referencia del autor basada en la Tabla 2 de docs/evaluation/protocol.md. Todo par (perfil, vacante) omitido equivale a relevancia 0. Incluye espacio para secondAnnotatorJudgments (Kappa de Cohen).',
    judgments: judgmentsByProfile,
    secondAnnotatorJudgments: {}
  }, null, 2));

  fs.writeFileSync(path.join(OUT_DIR, 'duplicates-benchmark.json'), JSON.stringify({
    version: '1.0.0',
    createdAt: CAPTURED_AT,
    totalPairs: DUPLICATES_BENCHMARK.length,
    positivePairs: DUPLICATES_BENCHMARK.filter((p) => p.expectedDuplicate).length,
    negativePairs: DUPLICATES_BENCHMARK.filter((p) => !p.expectedDuplicate).length,
    pairs: DUPLICATES_BENCHMARK
  }, null, 2));

  fs.writeFileSync(path.join(OUT_DIR, 'links-benchmark.json'), JSON.stringify({
    version: '1.0.0',
    createdAt: CAPTURED_AT,
    totalCases: LINKS_BENCHMARK.length,
    cases: LINKS_BENCHMARK
  }, null, 2));

  fs.writeFileSync(path.join(OUT_DIR, 'resume-interview-benchmark.json'), JSON.stringify({
    version: '1.0.0',
    createdAt: CAPTURED_AT,
    ...RESUME_INTERVIEW_BENCHMARK
  }, null, 2));

  // Limpiar archivo temporal raw tras consolidar
  fs.unlinkSync(RAW_SNAPSHOT_PATH);

  console.log(JSON.stringify({
    profiles: PROFILES.length,
    jobsTotal: jobsCorpus.length,
    byOrigin,
    byProvider,
    bySector,
    duplicatesPairs: DUPLICATES_BENCHMARK.length,
    linkCases: LINKS_BENCHMARK.length
  }, null, 2));
}

function inferRealJobSector(j) {
  const txt = `${j.title || ''} ${j.hintTag || ''}`.toLowerCase();
  if (/(financ|account|audit|tax|billing|payroll|controller|fp&a|treasury)/.test(txt)) return 'BUSINESS_FINANCE';
  if (/(market|seo|sem|sales|growth|content|brand|account executive|social media|copywriter)/.test(txt)) return 'MARKETING_SALES';
  if (/(supply|logist|operations|warehouse|procurement|inventory|buyer|fulfillment)/.test(txt)) return 'OPERATIONS_LOGISTICS';
  if (/(educat|teacher|tutor|instructor|health|clinic|nurse|safety|learning|curriculum)/.test(txt)) return 'EDUCATION_HEALTH';
  return 'SOFTWARE_IT';
}

main();
