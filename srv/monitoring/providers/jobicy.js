/**
 * Jobicy — API pública de vacantes remotas recientes sin API key obligatoria.
 * https://jobicy.com/api/v2/remote-jobs
 *
 * Combina consulta por tag en inglés (cuando aplica) con el feed general de 50
 * vacantes recientes cacheado 60 min para cubrir los 5 sectores piloto.
 */
const { getJson, qs } = require('../http');
const { toEnglishSearchQuery } = require('../matching');
const { enrichJobPosting } = require('../job-enricher');

let feedCache = { at: 0, jobs: [] };

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeJobicyItem(j) {
  const hasSalary = j.annualSalaryMin && j.annualSalaryMax;
  const salary = hasSalary
    ? `${j.annualSalaryMin} - ${j.annualSalaryMax} ${j.salaryCurrency || 'USD'}/año`
    : null;
  const publishedAt = j.pubDate ? new Date(j.pubDate).toISOString() : null;
  return enrichJobPosting({
    id: String(j.id),
    source: 'Jobicy',
    title: j.jobTitle,
    company: j.companyName,
    location: j.jobGeo || 'Remote',
    remote: true,
    workMode: 'REMOTE',
    salary,
    description: stripHtml(j.jobDescription || j.jobExcerpt) || null,
    url: j.url,
    publishedAt,
    postedAt: publishedAt,
    expiresAt: j.expiryDate ? new Date(j.expiryDate).toISOString() : null,
    jobLevel: j.jobLevel || null,
    tags: [...(j.jobIndustry || []), ...(j.jobType || []), j.jobLevel].filter(Boolean)
  });
}

module.exports = {
  name: 'jobicy',
  kind: 'JOB',
  label: 'Jobicy (remoto reciente)',
  defaultCacheMinutes: 60,

  async search({ query, limit = 50 }, { timeoutMs, config = {} }) {
    const cacheMs = (config.cacheMinutes ?? 60) * 60000;
    const englishTokens = toEnglishSearchQuery(query)
      .split(/\s+/)
      .filter((t) => /^[a-z0-9]{3,}$/i.test(t));
    const tag = englishTokens[0] || '';

    const jobsById = new Map();

    if (tag) {
      try {
        const tagData = await getJson(
          `https://jobicy.com/api/v2/remote-jobs?${qs({ count: Math.min(50, limit), tag })}`,
          { timeoutMs }
        );
        for (const j of tagData.jobs || []) {
          jobsById.set(String(j.id), normalizeJobicyItem(j));
        }
      } catch {
        // Fallback silencioso al listado general cacheado
      }
    }

    if (!feedCache.jobs.length || Date.now() - feedCache.at >= cacheMs) {
      const generalData = await getJson(
        `https://jobicy.com/api/v2/remote-jobs?${qs({ count: 50 })}`,
        { timeoutMs }
      );
      feedCache = {
        at: Date.now(),
        jobs: (generalData.jobs || []).map(normalizeJobicyItem)
      };
    }

    for (const item of feedCache.jobs) {
      if (!jobsById.has(item.id)) {
        jobsById.set(item.id, item);
      }
    }

    return [...jobsById.values()];
  },

  _clearFeedCache() {
    feedCache = { at: 0, jobs: [] };
  }
};
