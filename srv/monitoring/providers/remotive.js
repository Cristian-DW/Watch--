/**
 * Remotive — empleos remotos (API pública y gratuita).
 * https://remotive.com/api/remote-jobs
 *
 * Remotive pide no consultar la API más de unas pocas veces al día,
 * por eso el resultado se cachea 6 h por defecto.
 */
const { getJson, qs } = require('../http');
const { toEnglishSearchQuery } = require('../matching');
const { enrichJobPosting } = require('../job-enricher');

module.exports = {
  name: 'remotive',
  kind: 'JOB',
  label: 'Remotive (remoto)',
  defaultCacheMinutes: 360,

  async search({ query, limit = 50 }, { timeoutMs }) {
    const searchQuery = toEnglishSearchQuery(query) || query;
    const data = await getJson(
      `https://remotive.com/api/remote-jobs?${qs({ search: searchQuery, limit })}`,
      { timeoutMs }
    );
    return (data.jobs || []).map((j) => {
      const publishedAt = j.publication_date ? new Date(j.publication_date).toISOString() : null;
      return enrichJobPosting({
        id: String(j.id),
        source: 'Remotive',
        title: j.title,
        company: j.company_name,
        location: j.candidate_required_location || 'Remote',
        remote: true,
        workMode: 'REMOTE',
        salary: j.salary || null,
        description: j.description ? String(j.description).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : null,
        url: j.url,
        publishedAt,
        postedAt: publishedAt,
        tags: [...(j.tags || []), j.job_type, j.category].filter(Boolean)
      });
    });
  }
};

