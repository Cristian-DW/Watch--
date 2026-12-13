/**
 * Taxonomía multisectorial de habilidades y competencias (Iteración 3.2).
 *
 * Cubre los 5 sectores piloto del proyecto de grado:
 *   1. SOFTWARE_IT           (Software, Cloud, Datos & SAP)
 *   2. BUSINESS_FINANCE      (Administración, Finanzas & Talento Humano)
 *   3. MARKETING_SALES       (Marketing Digital, Ventas & Customer Success)
 *   4. OPERATIONS_LOGISTICS  (Operaciones, Cadena de Suministro & Calidad)
 *   5. EDUCATION_HEALTH      (Educación, EdTech, Salud & SST)
 *   +  CROSS_SECTOR          (Competencias blandas e idiomas)
 *
 * Comparte `normalizeSkillName` con `profile-service.js` para asegurar coincidencia
 * determinista exacta entre ProfileSkills y competencias extraídas de vacantes/CV.
 */

const SKILL_CATEGORIES = ['TECHNICAL', 'DOMAIN', 'TOOL', 'SOFT', 'LANGUAGE'];

const TAXONOMY = [
  // ── 1. Software / TI ────────────────────────────────────────────────────────
  { canonical: 'SAP BTP', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['sap btp', 'business technology platform', 'sap cloud platform'] },
  { canonical: 'SAP CAP', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['sap cap', 'cloud application programming model', 'cds', '@sap/cds'] },
  { canonical: 'SAP UI5', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['sap ui5', 'sapui5', 'openui5', 'sap fiori', 'fiori elements'] },
  { canonical: 'SAP ABAP', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['sap abap', 'abap', 'abap cloud', 'rap'] },
  { canonical: 'SAP HANA', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['sap hana', 'hana cloud', 'sap hana cloud'] },
  { canonical: 'SAP S/4HANA', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['sap s/4hana', 's/4hana', 's4hana', 'sap s4 hana'] },
  { canonical: 'SAP Integration Suite', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['sap integration suite', 'sap cpi', 'cloud platform integration'] },
  { canonical: 'OData', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['odata', 'odata v4', 'odata v2'] },
  { canonical: 'Node.js', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['node.js', 'nodejs', 'node js', 'express.js', 'expressjs'] },
  { canonical: 'JavaScript', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['javascript', 'ecmascript', 'es6'] },
  { canonical: 'TypeScript', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['typescript'] },
  { canonical: 'Python', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['python', 'django', 'fastapi', 'flask'] },
  { canonical: 'Java', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['java', 'spring boot', 'springboot', 'jakarta ee'] },
  { canonical: 'C#', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['c#', '.net', 'dotnet', 'asp.net', 'c sharp'] },
  { canonical: 'C++', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['c++', 'cpp'] },
  { canonical: 'C', category: 'TECHNICAL', sector: 'SOFTWARE_IT', requireExplicitAlias: true, aliases: ['lenguaje c', 'c language', 'c programming', 'programacion en c'] },
  { canonical: 'Go', category: 'TECHNICAL', sector: 'SOFTWARE_IT', requireExplicitAlias: true, aliases: ['golang', 'go language', 'lenguaje go', 'go developer', 'desarrollador go'] },
  { canonical: 'R', category: 'TECHNICAL', sector: 'SOFTWARE_IT', requireExplicitAlias: true, aliases: ['lenguaje r', 'r language', 'r programming', 'rstudio', 'programacion en r'] },
  { canonical: 'SQL', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['sql', 't-sql', 'pl/sql', 'consultas sql'] },
  { canonical: 'NoSQL', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['nosql'] },
  { canonical: 'PostgreSQL', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['postgresql', 'postgres'] },
  { canonical: 'MySQL', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['mysql', 'mariadb'] },
  { canonical: 'MongoDB', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['mongodb', 'mongo db'] },
  { canonical: 'React', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['react', 'react.js', 'reactjs', 'next.js', 'nextjs'] },
  { canonical: 'Angular', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['angular', 'angularjs'] },
  { canonical: 'Vue.js', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['vue.js', 'vuejs'] },
  { canonical: 'HTML', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['html', 'html5'] },
  { canonical: 'CSS', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['css', 'css3', 'tailwind css', 'sass'] },
  { canonical: 'REST API', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['rest api', 'restful', 'apis rest', 'api rest'] },
  { canonical: 'GraphQL', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['graphql'] },
  { canonical: 'Docker', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['docker', 'contenedores', 'containers'] },
  { canonical: 'Kubernetes', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['kubernetes', 'k8s'] },
  { canonical: 'AWS', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['aws', 'amazon web services'] },
  { canonical: 'Azure', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['azure', 'microsoft azure'] },
  { canonical: 'Google Cloud', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['google cloud', 'gcp', 'google cloud platform'] },
  { canonical: 'Terraform', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['terraform', 'infrastructure as code', 'iac'] },
  { canonical: 'CI/CD', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['ci/cd', 'github actions', 'gitlab ci', 'jenkins'] },
  { canonical: 'Git', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['git', 'github', 'gitlab'] },
  { canonical: 'Linux', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['linux', 'ubuntu', 'bash'] },
  { canonical: 'Microservices', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['microservices', 'microservicios'] },
  { canonical: 'Machine Learning', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['machine learning', 'aprendizaje automatico', 'deep learning', 'nlp', 'scikit-learn', 'pytorch', 'tensorflow'] },
  { canonical: 'Artificial Intelligence', category: 'DOMAIN', sector: 'SOFTWARE_IT', aliases: ['artificial intelligence', 'inteligencia artificial', 'generative ai', 'ia generativa', 'llm', 'llms'] },
  { canonical: 'Data Analysis', category: 'DOMAIN', sector: 'SOFTWARE_IT', aliases: ['data analysis', 'analisis de datos', 'data analytics', 'analitica de datos', 'etl', 'data engineering'] },
  { canonical: 'Power BI', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['power bi', 'powerbi', 'dax'] },
  { canonical: 'Tableau', category: 'TOOL', sector: 'SOFTWARE_IT', aliases: ['tableau'] },
  { canonical: 'Cybersecurity', category: 'DOMAIN', sector: 'SOFTWARE_IT', aliases: ['cybersecurity', 'ciberseguridad', 'owasp', 'iso 27001', 'seguridad informatica', 'soc'] },
  { canonical: 'QA Testing', category: 'TECHNICAL', sector: 'SOFTWARE_IT', aliases: ['qa testing', 'aseguramiento de calidad', 'automated testing', 'pruebas automatizadas', 'jest', 'cypress', 'playwright', 'selenium'] },
  { canonical: 'Scrum', category: 'DOMAIN', sector: 'SOFTWARE_IT', aliases: ['scrum', 'agile', 'metodologias agiles', 'kanban'] },

  // ── 2. Administración / Finanzas ────────────────────────────────────────────
  { canonical: 'Financial Modeling', category: 'TECHNICAL', sector: 'BUSINESS_FINANCE', aliases: ['financial modeling', 'modelacion financiera', 'modelos financieros', 'modelamiento financiero'] },
  { canonical: 'FP&A', category: 'DOMAIN', sector: 'BUSINESS_FINANCE', aliases: ['fp&a', 'financial planning', 'planeacion financiera', 'presupuestos', 'budgeting', 'forecasting'] },
  { canonical: 'Accounting', category: 'DOMAIN', sector: 'BUSINESS_FINANCE', aliases: ['accounting', 'contabilidad', 'contabilidad general', 'estados financieros', 'financial statements'] },
  { canonical: 'NIIF / IFRS', category: 'DOMAIN', sector: 'BUSINESS_FINANCE', aliases: ['niif', 'ifrs', 'normas internacionales de informacion financiera'] },
  { canonical: 'Financial Audit', category: 'DOMAIN', sector: 'BUSINESS_FINANCE', aliases: ['financial audit', 'auditoria financiera', 'control interno', 'internal audit', 'auditoria interna', 'sox'] },
  { canonical: 'Treasury', category: 'DOMAIN', sector: 'BUSINESS_FINANCE', aliases: ['treasury', 'tesoreria', 'cash flow', 'flujo de caja'] },
  { canonical: 'Tax Compliance', category: 'DOMAIN', sector: 'BUSINESS_FINANCE', aliases: ['tax compliance', 'impuestos', 'tributaria', 'gestion tributaria'] },
  { canonical: 'Cost Accounting', category: 'DOMAIN', sector: 'BUSINESS_FINANCE', aliases: ['cost accounting', 'contabilidad de costos', 'analisis de costos', 'costos'] },
  { canonical: 'Risk Management', category: 'DOMAIN', sector: 'BUSINESS_FINANCE', aliases: ['risk management', 'gestion de riesgos', 'analisis de riesgo', 'riesgo financiero'] },
  { canonical: 'SAP FI/CO', category: 'TOOL', sector: 'BUSINESS_FINANCE', aliases: ['sap fi', 'sap co', 'sap fi/co', 'sap fico'] },
  { canonical: 'Microsoft Excel', category: 'TOOL', sector: 'BUSINESS_FINANCE', aliases: ['microsoft excel', 'excel avanzado', 'advanced excel', 'tablas dinamicas', 'macros vba', 'vba'] },
  { canonical: 'ERP', category: 'TOOL', sector: 'BUSINESS_FINANCE', aliases: ['erp', 'netsuite', 'odoo', 'siigo'] },
  { canonical: 'KPIs', category: 'DOMAIN', sector: 'BUSINESS_FINANCE', aliases: ['kpis', 'indicadores de gestion', 'indicadores financieros', 'cuadro de mando', 'balanced scorecard'] },
  { canonical: 'Project Management', category: 'DOMAIN', sector: 'BUSINESS_FINANCE', aliases: ['project management', 'gestion de proyectos', 'pmp', 'pmo'] },
  { canonical: 'Human Resources', category: 'DOMAIN', sector: 'BUSINESS_FINANCE', aliases: ['human resources', 'recursos humanos', 'talento humano', 'nomina', 'payroll', 'seleccion de personal'] },

  // ── 3. Marketing / Ventas ───────────────────────────────────────────────────
  { canonical: 'Digital Marketing', category: 'DOMAIN', sector: 'MARKETING_SALES', aliases: ['digital marketing', 'marketing digital', 'mercadeo digital'] },
  { canonical: 'SEO', category: 'TECHNICAL', sector: 'MARKETING_SALES', aliases: ['seo', 'search engine optimization', 'posicionamiento organico'] },
  { canonical: 'SEM', category: 'TECHNICAL', sector: 'MARKETING_SALES', aliases: ['sem', 'google ads', 'meta ads', 'facebook ads', 'paid media', 'pauta digital', 'ppc'] },
  { canonical: 'Google Analytics', category: 'TOOL', sector: 'MARKETING_SALES', aliases: ['google analytics', 'ga4', 'google tag manager'] },
  { canonical: 'Content Marketing', category: 'DOMAIN', sector: 'MARKETING_SALES', aliases: ['content marketing', 'marketing de contenidos', 'copywriting', 'redaccion publicitaria'] },
  { canonical: 'Social Media', category: 'DOMAIN', sector: 'MARKETING_SALES', aliases: ['social media', 'redes sociales', 'community management', 'community manager'] },
  { canonical: 'Email Marketing', category: 'DOMAIN', sector: 'MARKETING_SALES', aliases: ['email marketing', 'automatizacion de marketing', 'marketing automation', 'mailchimp'] },
  { canonical: 'CRM', category: 'TOOL', sector: 'MARKETING_SALES', aliases: ['crm', 'hubspot', 'salesforce', 'zoho crm'] },
  { canonical: 'Growth Marketing', category: 'DOMAIN', sector: 'MARKETING_SALES', aliases: ['growth marketing', 'growth hacking', 'cro', 'conversion rate optimization'] },
  { canonical: 'Branding', category: 'DOMAIN', sector: 'MARKETING_SALES', aliases: ['branding', 'gestion de marca', 'brand management'] },
  { canonical: 'Market Research', category: 'DOMAIN', sector: 'MARKETING_SALES', aliases: ['market research', 'investigacion de mercados', 'estudios de mercado'] },
  { canonical: 'B2B Sales', category: 'DOMAIN', sector: 'MARKETING_SALES', aliases: ['b2b sales', 'ventas b2b', 'business development', 'desarrollo de negocios', 'prospeccion'] },
  { canonical: 'Account Management', category: 'DOMAIN', sector: 'MARKETING_SALES', aliases: ['account management', 'customer success', 'key account manager', 'gestion de cuentas'] },
  { canonical: 'Negotiation', category: 'SOFT', sector: 'MARKETING_SALES', aliases: ['negotiation', 'negociacion', 'cierre de ventas'] },
  { canonical: 'E-commerce', category: 'DOMAIN', sector: 'MARKETING_SALES', aliases: ['e-commerce', 'ecommerce', 'comercio electronico', 'shopify', 'woocommerce'] },

  // ── 4. Operaciones / Logística ──────────────────────────────────────────────
  { canonical: 'Supply Chain', category: 'DOMAIN', sector: 'OPERATIONS_LOGISTICS', aliases: ['supply chain', 'cadena de suministro', 'abastecimiento estrategico', 'scm'] },
  { canonical: 'Inventory Management', category: 'DOMAIN', sector: 'OPERATIONS_LOGISTICS', aliases: ['inventory management', 'gestion de inventarios', 'control de inventarios', 'wms'] },
  { canonical: 'Procurement', category: 'DOMAIN', sector: 'OPERATIONS_LOGISTICS', aliases: ['procurement', 'compras y abastecimiento', 'gestion de compras', 'sourcing', 'negociacion con proveedores'] },
  { canonical: 'Logistics', category: 'DOMAIN', sector: 'OPERATIONS_LOGISTICS', aliases: ['logistics', 'logistica', 'transporte y distribucion', 'tms', 'ultima milla'] },
  { canonical: 'Foreign Trade', category: 'DOMAIN', sector: 'OPERATIONS_LOGISTICS', aliases: ['foreign trade', 'comercio exterior', 'aduanas', 'incoterms', 'importaciones y exportaciones'] },
  { canonical: 'Lean Manufacturing', category: 'DOMAIN', sector: 'OPERATIONS_LOGISTICS', aliases: ['lean manufacturing', 'lean six sigma', 'six sigma', 'kaizen', 'mejora continua'] },
  { canonical: 'Quality Management', category: 'DOMAIN', sector: 'OPERATIONS_LOGISTICS', aliases: ['quality management', 'gestion de calidad', 'iso 9001', 'control de calidad'] },
  { canonical: 'Production Planning', category: 'DOMAIN', sector: 'OPERATIONS_LOGISTICS', aliases: ['production planning', 'planeacion de produccion', 'mrp', 's&op', 'demand planning', 'planeacion de demanda'] },
  { canonical: 'SAP MM/SD', category: 'TOOL', sector: 'OPERATIONS_LOGISTICS', aliases: ['sap mm', 'sap sd', 'sap mm/sd', 'sap ewm'] },
  { canonical: 'Process Optimization', category: 'DOMAIN', sector: 'OPERATIONS_LOGISTICS', aliases: ['process optimization', 'optimizacion de procesos', 'bpmn', 'ingenieria de procesos'] },
  { canonical: 'Warehouse Operations', category: 'DOMAIN', sector: 'OPERATIONS_LOGISTICS', aliases: ['warehouse operations', 'operaciones de bodega', 'centro de distribucion', 'cedi', 'almacenamiento'] },

  // ── 5. Educación / Salud ────────────────────────────────────────────────────
  { canonical: 'Instructional Design', category: 'DOMAIN', sector: 'EDUCATION_HEALTH', aliases: ['instructional design', 'diseno instruccional', 'diseno curricular'] },
  { canonical: 'E-Learning', category: 'TOOL', sector: 'EDUCATION_HEALTH', aliases: ['e-learning', 'educacion virtual', 'lms', 'moodle', 'canvas lms', 'scorm'] },
  { canonical: 'Teaching & Pedagogy', category: 'DOMAIN', sector: 'EDUCATION_HEALTH', aliases: ['teaching', 'pedagogy', 'pedagogia', 'docencia', 'didactica', 'evaluacion educativa'] },
  { canonical: 'Academic Research', category: 'DOMAIN', sector: 'EDUCATION_HEALTH', aliases: ['academic research', 'investigacion academica', 'metodologia de la investigacion'] },
  { canonical: 'EdTech', category: 'DOMAIN', sector: 'EDUCATION_HEALTH', aliases: ['edtech', 'tecnologia educativa'] },
  { canonical: 'Occupational Health & Safety', category: 'DOMAIN', sector: 'EDUCATION_HEALTH', aliases: ['occupational health', 'seguridad y salud en el trabajo', 'sg-sst', 'sst', 'hseq', 'iso 45001', 'salud ocupacional'] },
  { canonical: 'Clinical Care', category: 'DOMAIN', sector: 'EDUCATION_HEALTH', aliases: ['clinical care', 'atencion clinica', 'enfermeria', 'nursing', 'salud publica', 'public health', 'epidemiologia'] },
  { canonical: 'Electronic Health Records', category: 'TOOL', sector: 'EDUCATION_HEALTH', aliases: ['electronic health records', 'historia clinica electronica', 'ehr', 'hl7', 'fhir'] },
  { canonical: 'Health Regulatory Compliance', category: 'DOMAIN', sector: 'EDUCATION_HEALTH', aliases: ['habilitacion en salud', 'invima', 'farmacovigilancia', 'buenas practicas clinicas', 'clinical trials'] },

  // ── Transversal (Competencias blandas e idiomas) ────────────────────────────
  { canonical: 'Communication', category: 'SOFT', sector: 'CROSS_SECTOR', aliases: ['communication', 'comunicacion asertiva', 'comunicacion efectiva'] },
  { canonical: 'Leadership', category: 'SOFT', sector: 'CROSS_SECTOR', aliases: ['leadership', 'liderazgo', 'gestion de equipos', 'team leadership'] },
  { canonical: 'Problem Solving', category: 'SOFT', sector: 'CROSS_SECTOR', aliases: ['problem solving', 'resolucion de problemas', 'pensamiento analitico', 'analytical thinking'] },
  { canonical: 'Teamwork', category: 'SOFT', sector: 'CROSS_SECTOR', aliases: ['teamwork', 'trabajo en equipo', 'colaboracion'] },
  { canonical: 'Stakeholder Management', category: 'SOFT', sector: 'CROSS_SECTOR', aliases: ['stakeholder management', 'gestion de stakeholders', 'relacionamiento con clientes'] },
  { canonical: 'Adaptability', category: 'SOFT', sector: 'CROSS_SECTOR', aliases: ['adaptability', 'adaptabilidad', 'orientacion al logro'] },
  { canonical: 'English', category: 'LANGUAGE', sector: 'CROSS_SECTOR', aliases: ['english', 'ingles', 'bilingual', 'bilingue'] },
  { canonical: 'Spanish', category: 'LANGUAGE', sector: 'CROSS_SECTOR', aliases: ['spanish', 'espanol'] },
  { canonical: 'Portuguese', category: 'LANGUAGE', sector: 'CROSS_SECTOR', aliases: ['portuguese', 'portugues'] },
  { canonical: 'French', category: 'LANGUAGE', sector: 'CROSS_SECTOR', aliases: ['french', 'frances'] }
];

/**
 * Normaliza el nombre de una habilidad para comparación determinista:
 * minúsculas, sin tildes/diacríticos ni espacios redundantes.
 */
function normalizeSkillName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeSearchableText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_+#.&/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isTokenChar(ch) {
  return Boolean(ch && /[a-z0-9_+#]/.test(ch));
}

// Índice rápido de alias -> definición canónica + lista ordenada de patrones largos primero
const ALIAS_INDEX = new Map();
const COMPILED_PATTERNS = [];

for (const entry of TAXONOMY) {
  const normalizedCanonical = normalizeSkillName(entry.canonical);
  const entryRecord = {
    name: entry.canonical,
    normalizedName: normalizedCanonical,
    category: entry.category,
    sector: entry.sector
  };

  const aliasCandidates = new Set(entry.aliases || []);
  if (!entry.requireExplicitAlias) {
    aliasCandidates.add(entry.canonical);
  }
  const indexCandidates = new Set([entry.canonical, ...(entry.aliases || [])]);
  for (const rawAlias of indexCandidates) {
    const normAlias = normalizeSkillName(rawAlias);
    if (normAlias && !ALIAS_INDEX.has(normAlias)) {
      ALIAS_INDEX.set(normAlias, entryRecord);
    }
  }
  for (const rawAlias of aliasCandidates) {
    const pattern = normalizeSearchableText(rawAlias);
    if (!pattern) continue;
    COMPILED_PATTERNS.push({
      pattern,
      entry: entryRecord
    });
  }
}

// Orden descendente por longitud para evitar colisiones por subcadena (JavaScript antes de Java, NoSQL antes de SQL)
COMPILED_PATTERNS.sort((a, b) => b.pattern.length - a.pattern.length);

/**
 * Busca si un texto libre de habilidad corresponde a una entrada canónica de la taxonomía.
 */
function findCanonicalSkill(rawName) {
  const norm = normalizeSkillName(rawName);
  if (!norm) return null;
  return ALIAS_INDEX.get(norm) || null;
}

/**
 * Extrae habilidades normalizadas desde texto libre y etiquetas, evitando falsos positivos
 * por subcadenas (p. ej. Java vs JavaScript, SQL vs NoSQL, C vs CSS/C++, Go/R comunes).
 *
 * @param {string} text
 * @param {{ tags?: string[], limit?: number }} [opts]
 * @returns {Array<{ name: string, normalizedName: string, category: string, sector: string }>}
 */
function extractSkillsFromText(text, { tags = [], limit = 25 } = {}) {
  const tagText = Array.isArray(tags) ? tags.filter(Boolean).join(' , ') : String(tags || '');
  const combined = [text, tagText].filter(Boolean).join(' ');
  const searchable = normalizeSearchableText(combined);
  if (!searchable) return [];

  const chars = searchable.split('');
  const foundByNorm = new Map();

  for (const { pattern, entry } of COMPILED_PATTERNS) {
    if (!pattern) continue;
    let searchFrom = 0;

    while (searchFrom <= chars.length - pattern.length) {
      const current = chars.join('');
      const idx = current.indexOf(pattern, searchFrom);
      if (idx === -1) break;

      const before = idx > 0 ? chars[idx - 1] : ' ';
      const after = idx + pattern.length < chars.length ? chars[idx + pattern.length] : ' ';

      if (!isTokenChar(before) && !isTokenChar(after)) {
        if (!foundByNorm.has(entry.normalizedName)) {
          foundByNorm.set(entry.normalizedName, entry);
        }
        // Enmascarar el fragmento consumido para bloquear coincidencias más cortas contenidas en él
        for (let k = idx; k < idx + pattern.length; k++) {
          chars[k] = ' ';
        }
        if (foundByNorm.size >= limit) {
          return [...foundByNorm.values()];
        }
      }
      searchFrom = idx + pattern.length;
    }
  }

  return [...foundByNorm.values()];
}

function extractSkillNames(text, opts = {}) {
  return extractSkillsFromText(text, opts).map((s) => s.name);
}

module.exports = {
  SKILL_CATEGORIES,
  TAXONOMY,
  normalizeSkill: normalizeSkillName,
  normalizeSkillName,
  findCanonicalSkill,
  extractSkillsFromText,
  extractSkillNames
};
