/**
 * The Muse — API pública multisectorial de empleos (con API key opcional
 * vía `THEMUSE_API_KEY` para elevar límites de tasa).
 * https://www.themuse.com/api/public/jobs
 */
const { getJson, qs } = require('../http');
const { toEnglishSearchQuery } = require('../matching');
const { enrichJobPosting } = require('../job-enricher');

const CATEGORY_MAP = [
  { keywords: ['software', 'developer', 'engineer', 'sap', 'abap', 'cloud', 'devops'], category: 'Software Engineering' },
  { keywords: ['data', 'analytics', 'ai', 'machine'], category: 'Data and Analytics' },
  { keywords: ['finance', 'financial', 'accounting', 'audit'], category: 'Accounting and Finance' },
  { keywords: ['marketing', 'seo', 'brand'], category: 'Marketing' },
  { keywords: ['sales', 'account'], category: 'Sales' },
  { keywords: ['product', 'project', 'scrum', 'agile'], category: 'Project Management' },
  { keywords: ['logistics', 'operations', 'supply', 'hr'], category: 'Business Operations' },
  { keywords: ['education', 'teacher', 'instructional', 'training'], category: 'Education' },
  { keywords: ['health', 'healthcare', 'clinical', 'nurse'], category: 'Healthcare' }
];

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferMuseCategory(query) {
  const en = toEnglishSearchQuery(query).toLowerCase();
  const match = CATEGORY_MAP.find((entry) => entry.keywords.some((k) => en.includes(k)));
  return match ? match.category : undefined;
}

module.exports = {
  name: 'themuse',
  kind: 'JOB',
  label: 'The Muse (multisectorial)',
  defaultEnabled: false,
  disabledReason: 'Deshabilitado por defecto debido a bloqueo anti-bot Cloudflare observado en 1.2b (ver ADR-003 y pruebas de resiliencia PI4).',
  defaultCacheMinutes: 60,

  async search({ query }, { apiKey, timeoutMs, config = {} }) {
    const key = apiKey || config.apiKey || process.env.THEMUSE_API_KEY || undefined;
    const category = inferMuseCategory(query);
    const data = await getJson(
      `https://www.themuse.com/api/public/jobs?${qs({
        page: 1,
        category,
        api_key: key
      })}`,
      { timeoutMs }
    );

    return (data.results || []).map((j) => {
      const locationText = (j.locations || []).map((l) => l.name).filter(Boolean).join(', ') || 'Flexible / Remote';
      const publishedAt = j.publication_date ? new Date(j.publication_date).toISOString() : null;
      return enrichJobPosting({
        id: String(j.id),
        source: 'The Muse',
        title: j.name,
        company: (j.company && j.company.name) || '',
        location: locationText,
        remote: /flexible|remote/i.test(locationText),
        salary: null,
        description: stripHtml(j.contents) || null,
        url: j.refs && j.refs.landing_page,
        publishedAt,
        postedAt: publishedAt,
        jobLevel: (j.levels || []).map((l) => l.name).filter(Boolean).join(' '),
        tags: [
          ...(j.categories || []).map((c) => c.name),
          ...(j.levels || []).map((l) => l.name)
        ].filter(Boolean)
      });
    });
  }
};
