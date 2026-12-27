import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Briefcase,
  Building2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flag,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import { jobsApi } from '../lib/api.js';
import {
  APPLICATION_STATUSES,
  RANKING_MODES,
  SENIORITY_LABELS,
  WORK_MODE_LABELS,
  formatScorePct,
  safeParseJson,
  sanitizeCategoryLabel
} from '../lib/labels.js';

function SignalBar({ label, value, weight }) {
  const pct = formatScorePct(value);
  const weightPct = weight !== undefined ? Math.round(Number(weight) * 100) : null;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-700 dark:text-slate-300">
          {label}
          {weightPct !== null && (
            <span className="ml-1 font-normal text-slate-400">({weightPct}% peso)</span>
          )}
        </span>
        <span className="font-semibold text-slate-900 dark:text-white">{pct}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
        <div
          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function CreateSearchModal({ open, onClose, categories, onCreated }) {
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState('');
  const [workMode, setWorkMode] = useState('ANY');
  const [seniority, setSeniority] = useState('');
  const [category, setCategory] = useState('JOB_SOFTWARE_DEV');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  if (!open) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setErr('');
    if (!query.trim()) {
      setErr('Cuéntanos qué puesto o palabras clave quieres buscar.');
      return;
    }
    setSaving(true);
    try {
      const created = await jobsApi.createSearch({
        name: name.trim() || query.trim(),
        query: query.trim(),
        location: location.trim() || undefined,
        workMode,
        seniority: seniority || undefined,
        category
      });
      setName('');
      setQuery('');
      setLocation('');
      onCreated(created);
      onClose();
    } catch (e2) {
      setErr(e2.message || 'No pudimos crear esta búsqueda.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-search-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="w-full max-w-lg rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2 id="create-search-title" className="text-lg font-bold text-slate-900 dark:text-white">
            Nueva búsqueda laboral
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label htmlFor="ns-query" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              ¿Qué rol buscas?
            </label>
            <input
              id="ns-query"
              type="text"
              required
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ej. Analista financiero, Desarrollador Frontend..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ns-name" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Nombre para recordarla (opcional)
              </label>
              <input
                id="ns-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Remotos de datos"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="ns-location" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Ubicación (opcional)
              </label>
              <input
                id="ns-location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ej. Colombia, Remote..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="ns-cat" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Área
              </label>
              <select
                id="ns-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {categories.map((c) => (
                  <option key={c.code} value={c.code}>
                    {sanitizeCategoryLabel(c.label)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ns-mode" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Modalidad
              </label>
              <select
                id="ns-mode"
                value={workMode}
                onChange={(e) => setWorkMode(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {Object.entries(WORK_MODE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ns-sen" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Nivel
              </label>
              <select
                id="ns-sen"
                value={seniority}
                onChange={(e) => setSeniority(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="">Cualquiera</option>
                {Object.entries(SENIORITY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
          </div>

          {err && (
            <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {err}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving ? 'Creando...' : 'Crear búsqueda'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function StarterPacksModal({ open, onClose, packs, onInstall, installingId }) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="packs-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div>
            <h2 id="packs-title" className="text-lg font-bold text-slate-900 dark:text-white">
              Packs iniciales por área
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Activa varias búsquedas curadas en un solo toque.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {packs.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No hay packs disponibles en este momento.
            </p>
          ) : (
            packs.map((pack) => (
              <div
                key={pack.id}
                className="flex flex-col gap-3 rounded-2xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800"
              >
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {sanitizeCategoryLabel(pack.title)}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {sanitizeCategoryLabel(pack.description)}
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                    {pack.watchCount} búsquedas incluidas
                  </p>
                </div>
                <button
                  type="button"
                  disabled={installingId === pack.id}
                  onClick={() => onInstall(pack.id)}
                  className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  {installingId === pack.id ? 'Agregando...' : 'Agregar pack'}
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function JobCard({ job, rankingMode, onStatusChange, onReportClosed }) {
  const [expanded, setExpanded] = useState(false);
  const [confirmReport, setConfirmReport] = useState(false);
  const [reporting, setReporting] = useState(false);

  const explanation = useMemo(
    () => safeParseJson(job.scoreExplanationJson, null),
    [job.scoreExplanationJson]
  );
  const skills = useMemo(() => {
    const parsed = safeParseJson(job.extractedSkillsJson, []);
    return Array.isArray(parsed) ? parsed : [];
  }, [job.extractedSkillsJson]);

  const rawScore =
    rankingMode === 'BASELINE_B0'
      ? job.baselineScore
      : job.hybridScore ?? job.profileFitScore ?? job.baselineScore;
  const scorePct = formatScorePct(rawScore);

  const isExpired = job.linkStatus === 'EXPIRED' || job.linkStatus === 'INVALID_LINK';
  const isDuplicate = Boolean(job.isDuplicateOf_ID);

  async function confirmClosed() {
    setReporting(true);
    try {
      await onReportClosed(job.ID);
      setConfirmReport(false);
    } finally {
      setReporting(false);
    }
  }

  return (
    <article
      className={`rounded-2xl border bg-white p-5 shadow-sm transition dark:bg-slate-900 ${
        isExpired || isDuplicate
          ? 'border-slate-200 opacity-70 dark:border-slate-800'
          : 'border-slate-200 hover:border-indigo-200 dark:border-slate-800 dark:hover:border-slate-700'
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {job.title}
            </h3>
            {isExpired && (
              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                Reportada cerrada
              </span>
            )}
            {isDuplicate && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                Repetida
              </span>
            )}
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
            {job.company && (
              <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                {job.company}
              </span>
            )}
            {job.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {job.location}
              </span>
            )}
            {job.workMode && WORK_MODE_LABELS[job.workMode] && (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium dark:bg-slate-800">
                {WORK_MODE_LABELS[job.workMode]}
              </span>
            )}
            {job.seniority && SENIORITY_LABELS[job.seniority] && (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium dark:bg-slate-800">
                {SENIORITY_LABELS[job.seniority]}
              </span>
            )}
            {job.linkStatus === 'ACTIVE' && (
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                Enlace activo
              </span>
            )}
            {job.linkStatus === 'UNVERIFIED' && (
              <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                Sin verificación automática
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
          <div className="flex h-12 min-w-12 items-center justify-center rounded-2xl bg-indigo-50 px-3 text-base font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
            {scorePct}%
          </div>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Afinidad
          </span>
        </div>
      </div>

      {skills.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {skills.slice(0, 6).map((s, idx) => {
            const label = typeof s === 'string' ? s : s?.name;
            if (!label) return null;
            return (
              <span
                key={`${label}-${idx}`}
                className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {label}
              </span>
            );
          })}
        </div>
      )}

      {/* Acciones principales en 1 toque */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {job.url && (
          <a
            href={job.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
          >
            <span>Ir a la vacante</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}

        <label className="sr-only" htmlFor={`status-${job.ID}`}>
          Estado de postulación para {job.title}
        </label>
        <select
          id={`status-${job.ID}`}
          value={job.applicationStatus || 'NEW'}
          onChange={(e) => onStatusChange(job.ID, e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          {APPLICATION_STATUSES.map((st) => (
            <option key={st.value} value={st.value}>{st.label}</option>
          ))}
        </select>

        {explanation && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
            <span>¿Por qué te la recomendamos?</span>
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        )}

        {!isExpired && (
          <button
            type="button"
            onClick={() => setConfirmReport((v) => !v)}
            className="ml-auto inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
          >
            <Flag className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reportar cerrada</span>
          </button>
        )}
      </div>

      {confirmReport && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            ¿Esta vacante ya cerró o el enlace no funciona? La ocultaremos de tu lista.
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={reporting}
              onClick={confirmClosed}
              className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {reporting ? 'Reportando...' : 'Sí, reportar'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmReport(false)}
              className="rounded-lg bg-white px-3 py-1 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Panel desplegable de las 4 señales explicables */}
      {expanded && explanation && (
        <div className="mt-4 space-y-4 rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/70">
          <div className="grid gap-3 sm:grid-cols-2">
            <SignalBar
              label="Coincidencia con tu búsqueda"
              value={explanation.signals?.lexical}
              weight={explanation.weights?.w1}
            />
            <SignalBar
              label="Afinidad del rol"
              value={explanation.signals?.semantic}
              weight={explanation.weights?.w2}
            />
            <SignalBar
              label="Habilidades de tu perfil"
              value={explanation.signals?.skills}
              weight={explanation.weights?.w3}
            />
            <SignalBar
              label="Modalidad y nivel"
              value={explanation.signals?.preferences}
              weight={explanation.weights?.w4}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {Array.isArray(explanation.matchedSkills) && explanation.matchedSkills.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                  Habilidades que ya tienes
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {explanation.matchedSkills.map((sk) => (
                    <span
                      key={sk}
                      className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                    >
                      {sk}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {Array.isArray(explanation.missingSkills) && explanation.missingSkills.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                  Por fortalecer o destacar
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {explanation.missingSkills.slice(0, 6).map((sk) => (
                    <span
                      key={sk}
                      className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                    >
                      {sk}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            {explanation.disclaimer ||
              'Este puntaje es orientativo y no garantiza la selección en el proceso.'}
          </p>
        </div>
      )}
    </article>
  );
}

export default function JobsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searches, setSearches] = useState([]);
  const [activeId, setActiveId] = useState(searchParams.get('busqueda') || '');
  const [jobs, setJobs] = useState([]);
  const [categories, setCategories] = useState([]);
  const [packs, setPacks] = useState([]);

  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [reranking, setReranking] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [packsOpen, setPacksOpen] = useState(false);
  const [installingId, setInstallingId] = useState('');

  const loadSearches = useCallback(async (preferId) => {
    setError('');
    try {
      const [sRes, cRes, pRes] = await Promise.all([
        jobsApi.listSearches(),
        jobsApi.categories().catch(() => ({ value: [] })),
        jobsApi.starterPacks().catch(() => ({ value: [] }))
      ]);
      const list = sRes?.value || [];
      setSearches(list);
      setCategories(cRes?.value || []);
      setPacks((pRes?.value || []).filter((p) => p.kind === 'JOB'));

      const chosen =
        list.find((s) => s.ID === (preferId || activeId))?.ID ||
        list[0]?.ID ||
        '';
      setActiveId(chosen);
      if (chosen) {
        setSearchParams({ busqueda: chosen }, { replace: true });
      }
    } catch (err) {
      setError(err.message || 'No pudimos cargar tus búsquedas.');
    } finally {
      setLoading(false);
    }
  }, [activeId, setSearchParams]);

  const loadJobs = useCallback(async (id) => {
    if (!id) {
      setJobs([]);
      return;
    }
    try {
      const res = await jobsApi.listJobs(id);
      setJobs(res?.value || []);
    } catch (err) {
      setError(err.message || 'No pudimos cargar las vacantes.');
    }
  }, []);

  useEffect(() => {
    loadSearches(searchParams.get('busqueda') || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeId) loadJobs(activeId);
  }, [activeId, loadJobs]);

  const activeSearch = useMemo(
    () => searches.find((s) => s.ID === activeId) || null,
    [searches, activeId]
  );

  const visibleStats = useMemo(() => {
    const hidden = jobs.filter(
      (j) => j.linkStatus === 'EXPIRED' || j.linkStatus === 'INVALID_LINK' || Boolean(j.isDuplicateOf_ID)
    );
    const active = jobs.filter(
      (j) => j.linkStatus !== 'EXPIRED' && j.linkStatus !== 'INVALID_LINK' && !j.isDuplicateOf_ID
    );
    return { active, hiddenCount: hidden.length };
  }, [jobs]);

  const displayedJobs = showHidden ? jobs : visibleStats.active;

  async function handleCheckNow() {
    if (!activeId) return;
    setChecking(true);
    setNotice('');
    setError('');
    try {
      const res = await jobsApi.checkNow(activeId);
      await loadJobs(activeId);
      if (res?.found > 0) {
        setNotice(
          `Encontramos ${res.found} ${res.found === 1 ? 'vacante real' : 'vacantes reales'} (${res.newItems || 0} nuevas).`
        );
      } else {
        setNotice('No encontramos nuevas vacantes activas en este momento para esta búsqueda.');
      }
    } catch (err) {
      setError(err.message || 'No pudimos consultar nuevas vacantes.');
    } finally {
      setChecking(false);
    }
  }

  async function handleRankingChange(newMode) {
    if (!activeId) return;
    setReranking(true);
    setError('');
    try {
      await jobsApi.rerank(activeId, newMode);
      setSearches((prev) =>
        prev.map((s) => (s.ID === activeId ? { ...s, rankingMode: newMode } : s))
      );
      await loadJobs(activeId);
    } catch (err) {
      setError(err.message || 'No pudimos recalcular el orden de las vacantes.');
    } finally {
      setReranking(false);
    }
  }

  async function handleStatusChange(jobId, newStatus) {
    setError('');
    try {
      await jobsApi.updateJobStatus(jobId, newStatus);
      setJobs((prev) =>
        prev.map((j) =>
          j.ID === jobId ? { ...j, applicationStatus: newStatus, isSaved: newStatus === 'SAVED' } : j
        )
      );
    } catch (err) {
      setError(err.message || 'No pudimos actualizar el estado.');
    }
  }

  async function handleReportClosed(jobId) {
    setError('');
    try {
      await jobsApi.reportClosed(jobId, 'Reportada como cerrada desde la app');
      setJobs((prev) =>
        prev.map((j) => (j.ID === jobId ? { ...j, linkStatus: 'EXPIRED' } : j))
      );
      setNotice('Gracias por avisar. Ocultamos esta vacante de tu lista activa.');
    } catch (err) {
      setError(err.message || 'No pudimos reportar la vacante.');
    }
  }

  async function handleInstallPack(packId) {
    setInstallingId(packId);
    setError('');
    try {
      const res = await jobsApi.installPack(packId);
      setPacksOpen(false);
      await loadSearches();
      setNotice(`Se agregaron ${res?.created || 0} búsquedas iniciales.`);
    } catch (err) {
      setError(err.message || 'No pudimos agregar este pack.');
    } finally {
      setInstallingId('');
    }
  }

  async function handleDeleteSearch() {
    if (!activeId || !activeSearch) return;
    if (!window.confirm(`¿Eliminar la búsqueda "${activeSearch.name}"?`)) return;
    setError('');
    try {
      await jobsApi.deleteSearch(activeId);
      setActiveId('');
      setJobs([]);
      await loadSearches('');
    } catch (err) {
      setError(err.message || 'No pudimos eliminar esta búsqueda.');
    }
  }

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Radar de empleos
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Vacantes reales verificadas, ordenadas según lo que mejor se ajusta a ti.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPacksOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Layers className="h-4 w-4 text-indigo-500" aria-hidden="true" />
            <span>Packs iniciales</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Nueva búsqueda</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="h-48 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      ) : searches.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
            <Search className="h-7 w-7" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
            Crea tu primera búsqueda laboral
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600 dark:text-slate-400">
            Dinos qué rol te interesa o activa un pack inicial para empezar a recibir vacantes reales
            y explicadas.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              <span>Crear búsqueda</span>
            </button>
            <button
              type="button"
              onClick={() => setPacksOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Layers className="h-4 w-4" />
              <span>Ver packs iniciales</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Chips de búsquedas del usuario */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {searches.map((s) => {
              const active = s.ID === activeId;
              return (
                <button
                  key={s.ID}
                  type="button"
                  onClick={() => {
                    setActiveId(s.ID);
                    setSearchParams({ busqueda: s.ID }, { replace: true });
                    setNotice('');
                  }}
                  className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {s.name}
                </button>
              );
            })}
          </div>

          {/* Barra de control de la búsqueda activa */}
          {activeSearch && (
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  {activeSearch.query || activeSearch.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeSearch.location || 'Ubicación flexible'} ·{' '}
                  {WORK_MODE_LABELS[activeSearch.workMode] || 'Cualquier modalidad'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor="ranking-mode-select">
                  Modo de ordenamiento
                </label>
                <select
                  id="ranking-mode-select"
                  value={activeSearch.rankingMode || 'HYBRID'}
                  disabled={reranking}
                  onChange={(e) => handleRankingChange(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {RANKING_MODES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={checking}
                  onClick={handleCheckNow}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{checking ? 'Buscando...' : 'Buscar vacantes ahora'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDeleteSearch}
                  aria-label="Eliminar búsqueda"
                  title="Eliminar búsqueda"
                  className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Lista de vacantes */}
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>
              Mostrando <strong className="text-slate-800 dark:text-slate-200">{displayedJobs.length}</strong>{' '}
              {displayedJobs.length === 1 ? 'vacante' : 'vacantes'}
            </span>
            {visibleStats.hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setShowHidden((v) => !v)}
                className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {showHidden
                  ? 'Ocultar repetidas y cerradas'
                  : `Ver ${visibleStats.hiddenCount} ocultas (repetidas o cerradas)`}
              </button>
            )}
          </div>

          {displayedJobs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
              <Briefcase className="mx-auto h-9 w-9 text-slate-400" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                Todavía no hay vacantes cargadas para esta búsqueda
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Pulsa “Buscar vacantes ahora” para consultar ofertas reales activas.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {displayedJobs.map((job) => (
                <JobCard
                  key={job.ID}
                  job={job}
                  rankingMode={activeSearch?.rankingMode || 'HYBRID'}
                  onStatusChange={handleStatusChange}
                  onReportClosed={handleReportClosed}
                />
              ))}
            </div>
          )}
        </>
      )}

      <CreateSearchModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        categories={categories}
        onCreated={async (created) => {
          setNotice('Búsqueda creada. Ya puedes consultar vacantes reales.');
          await loadSearches(created?.ID);
        }}
      />

      <StarterPacksModal
        open={packsOpen}
        onClose={() => setPacksOpen(false)}
        packs={packs}
        onInstall={handleInstallPack}
        installingId={installingId}
      />
    </div>
  );
}
