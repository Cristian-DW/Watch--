/**
 * Mock Jobs — proveedor simulado multisectorial para desarrollo local y demos (sin red).
 *
 * Política de transparencia y calidad (ADR-003):
 * - Las vacantes simuladas NO enlazan a portales externos ni a listados genéricos
 *   de búsqueda (ej. elempleo, Computrabajo, LinkedIn search).
 * - Se marcan explícitamente con `isSimulated: true`, `linkStatus: 'SIMULATED'`
 *   y `url: null`, para consultarse en la vista de detalle interna de WATCH.
 * - Incluye empresas y descripciones realistas representativas de los 5 sectores piloto.
 */
const { rand, pick, titleCase } = require('./mock-utils');

const COMPANIES = [
  'Andina Tech Solutions (Demo)',
  'Grupo Financiero Pacífico (Demo)',
  'Norte Logística & Supply (Demo)',
  'Impulso Digital Latam (Demo)',
  'Red Académica & Salud Integral (Demo)',
  'Soluciones Empresariales BTP (Demo)',
  'Consultores Estratégicos Colombia (Demo)',
  'Innovación Operativa S.A.S. (Demo)'
];

const LOCATIONS = [
  'Bogotá, Colombia (Híbrido)',
  'Medellín, Colombia (Híbrido)',
  'Remoto · Colombia',
  'Remoto · LATAM',
  'Cali, Colombia (Presencial)',
  'Barranquilla, Colombia (Híbrido)'
];

const PREFIXES = ['Senior', 'Especialista', '', 'Coordinador', 'Analista', 'Líder'];
const SUFFIXES = ['', '(Remoto)', '- Modalidad Híbrida', '', '- Tiempo Completo'];
const SALARIES = [
  'COP 6.500.000 - 8.500.000 / mes (referencial)',
  'COP 9.000.000 - 12.000.000 / mes (referencial)',
  'COP 14.000.000 - 18.000.000 / mes (referencial)',
  'A convenir según experiencia'
];

function buildDescription(title, company, location, query) {
  return [
    `Vacante de demostración generada localmente para "${title}" en ${company}.`,
    `Ubicación / modalidad: ${location}.`,
    `Responsabilidades principales: ejecutar y liderar iniciativas asociadas a ${query}, colaborar con equipos multidisciplinarios, documentar entregables medibles y reportar avances por indicadores.`,
    'Requisitos sugeridos: experiencia demostrable en el rol, dominio de herramientas del área, comunicación clara y orientación a resultados cuantificables.',
    'Nota de transparencia: esta oferta es simulada (linkStatus = SIMULATED) y no corresponde a una vacante publicada externamente ni redirige a portales de terceros.'
  ].join('\n\n');
}

function posting(query, seed, publishedAt) {
  const location = pick(LOCATIONS, `${seed}|loc`);
  const company = pick(COMPANIES, `${seed}|co`);
  const title = [pick(PREFIXES, `${seed}|pre`), titleCase(query), pick(SUFFIXES, `${seed}|suf`)]
    .filter(Boolean).join(' ');

  return {
    id: `mock-${seed}`,
    source: 'WATCH Demo (simulada)',
    title,
    company,
    location,
    remote: /remoto|remote/i.test(location),
    salary: pick(SALARIES, `${seed}|sal`),
    description: buildDescription(title, company, location, query),
    url: null,
    isSimulated: true,
    linkStatus: 'SIMULATED',
    publishedAt,
    tags: []
  };
}

module.exports = {
  name: 'mock-jobs',
  kind: 'JOB',
  label: 'Vacantes simuladas (demo local)',
  defaultEnabled: false,

  async search({ query }, { config }) {
    const q = String(query).trim();
    const now = Date.now();
    const slotMs = (config.newEveryMinutes || 15) * 60000;
    const currentSlot = Math.floor(now / slotMs);
    const items = [];

    // Set base estable (3 vacantes simuladas de demostración)
    for (let i = 0; i < 3; i++) {
      items.push(posting(q, `${q}|base|${i}`, new Date(now - (i + 2) * 86400000).toISOString()));
    }

    // Vacantes simuladas que aparecen periódicamente (últimos 48 slots)
    for (let slot = currentSlot - 48; slot <= currentSlot; slot++) {
      if (rand(`${q}|slot|${slot}`) < (config.probability ?? 0.35)) {
        items.push(posting(q, `${q}|slot|${slot}`, new Date(slot * slotMs).toISOString()));
      }
    }
    return items;
  }
};
