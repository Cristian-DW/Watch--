import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  EyeOff,
  Info,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Sparkles,
  Target,
  TrendingUp,
  Trophy
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { mentorApi } from '../lib/api.js';
import {
  ACTION_TYPE_LABELS,
  PRIORITY_META,
  cleanUserFacingText,
  getCareerStage,
  mapRouteFromTarget
} from '../lib/labels.js';

function ProgressRing({ value = 0 }) {
  const safeVal = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (safeVal / 100) * circumference;

  return (
    <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
      <svg className="h-28 w-28 -rotate-90" viewBox="0 0 112 112" aria-hidden="true">
        <circle
          cx="56"
          cy="56"
          r={radius}
          fill="none"
          strokeWidth="10"
          className="stroke-slate-200 dark:stroke-slate-800"
        />
        <circle
          cx="56"
          cy="56"
          r={radius}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="stroke-indigo-600 transition-all duration-700 dark:stroke-indigo-400"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold text-slate-900 dark:text-white">{safeVal}%</span>
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Listo</span>
      </div>
    </div>
  );
}

export default function HomePage() {
  const { user } = useAuth();
  const stage = getCareerStage(user?.careerStage);

  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('pending');
  const [editingNoteId, setEditingNoteId] = useState(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [busyId, setBusyId] = useState(null);

  const loadDashboard = useCallback(async () => {
    setError('');
    try {
      const data = await mentorApi.getDashboard();
      setDashboard(data);
    } catch (err) {
      setError(err.message || 'No pudimos cargar tu resumen.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function handleRefresh() {
    setRefreshing(true);
    setError('');
    try {
      const data = await mentorApi.refreshPlan();
      setDashboard((prev) => ({
        ...prev,
        progress: data.progress,
        recommendations: data.recommendations,
        disclaimer: data.disclaimer
      }));
    } catch (err) {
      setError(err.message || 'No pudimos actualizar tu plan en este momento.');
    } finally {
      setRefreshing(false);
    }
  }

  async function handleUpdate(rec, status, userNote) {
    setBusyId(rec.ID);
    setError('');
    try {
      const updated = await mentorApi.updateRecommendation(
        rec.ID,
        status,
        userNote !== undefined ? userNote : rec.userNote || ''
      );
      setDashboard((prev) => {
        if (!prev) return prev;
        const recommendations = (prev.recommendations || []).map((item) =>
          item.ID === rec.ID ? { ...item, ...updated } : item
        );
        return { ...prev, recommendations };
      });
      if (editingNoteId === rec.ID) {
        setEditingNoteId(null);
        setNoteDraft('');
      }
    } catch (err) {
      setError(err.message || 'No pudimos guardar el cambio.');
    } finally {
      setBusyId(null);
    }
  }

  const recommendations = useMemo(
    () => dashboard?.recommendations || [],
    [dashboard]
  );

  const filteredRecommendations = useMemo(() => {
    if (filter === 'pending') {
      return recommendations.filter((r) => r.status === 'PENDING' || r.status === 'ACCEPTED');
    }
    if (filter === 'completed') {
      return recommendations.filter((r) => r.status === 'COMPLETED');
    }
    return recommendations;
  }, [recommendations, filter]);

  const progress = dashboard?.progress || {};
  const funnel = progress.funnel || {};
  const topMissingSkills = progress.topMissingSkills || [];
  const firstName = user?.fullName?.split(/\s+/)[0] || '';

  return (
    <div className="space-y-6">
      {/* Saludo principal adaptado al momento profesional */}
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-600 to-emerald-600 p-6 text-white shadow-lg shadow-indigo-500/15 sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{stage.title}</span>
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
              {firstName ? `Hola, ${firstName}` : 'Hola'}. {stage.greeting}.
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-indigo-100">
              {stage.subtitle}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link
              to={stage.firstStepRoute}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-indigo-700 shadow-sm transition hover:bg-indigo-50"
            >
              <span>{stage.firstStepLabel}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing || loading}
              className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{refreshing ? 'Actualizando...' : 'Actualizar plan'}</span>
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
        >
          {error}
        </div>
      )}

      {/* Resumen de preparación + Embudo de postulaciones */}
      <section className="grid gap-4 lg:grid-cols-3">
        <div className="flex items-center gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <ProgressRing value={progress.profileCompletenessPct || 0} />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Tu preparación profesional
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {(progress.profileCompletenessPct || 0) >= 80
                ? 'Tu perfil tiene una base sólida para destacar frente a nuevas vacantes.'
                : 'Completa tus habilidades y experiencia para recibir recomendaciones más precisas.'}
            </p>
            <p className="mt-2 text-xs font-medium text-indigo-600 dark:text-indigo-400">
              {progress.activeWatchCount || 0}{' '}
              {progress.activeWatchCount === 1 ? 'búsqueda activa' : 'búsquedas activas'}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Seguimiento de tus oportunidades
            </h2>
            <Link
              to="/empleos"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
            >
              Ir a empleos
            </Link>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <Bookmark className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                <span>Guardadas</span>
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">
                {funnel.saved || 0}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <Send className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
                <span>Postuladas</span>
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">
                {funnel.applied || 0}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <TrendingUp className="h-3.5 w-3.5 text-sky-500" aria-hidden="true" />
                <span>Entrevistas</span>
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">
                {funnel.interview || 0}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                <Trophy className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                <span>Ofertas</span>
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">
                {funnel.offer || 0}
              </p>
            </div>
          </div>

          {topMissingSkills.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <span className="flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                <Target className="h-3.5 w-3.5" aria-hidden="true" />
                Habilidades clave por reforzar:
              </span>
              {topMissingSkills.slice(0, 5).map((s) => (
                <span
                  key={s.normalizedName || s.name}
                  className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                >
                  {s.name}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Próximos pasos priorizados */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Tus próximos pasos sugeridos
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Elige qué acciones aceptar, completar o descartar. Tú siempre tienes el control.
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-slate-200/70 p-1 text-xs font-semibold dark:bg-slate-800">
            {[
              { id: 'pending', label: 'Pendientes' },
              { id: 'completed', label: 'Completadas' },
              { id: 'all', label: 'Todas' }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-lg px-3 py-1.5 transition ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              />
            ))}
          </div>
        ) : filteredRecommendations.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" aria-hidden="true" />
            <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
              {filter === 'pending'
                ? '¡Vas al día con tu plan!'
                : 'Aún no hay elementos en esta vista'}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-600 dark:text-slate-400">
              Crea una búsqueda laboral o actualiza tu plan para recibir nuevas sugerencias basadas
              en tus metas.
            </p>
            <Link
              to="/empleos"
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
            >
              <span>Buscar empleos</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filteredRecommendations.map((rec) => {
              const pMeta = PRIORITY_META[rec.priority] || PRIORITY_META[2];
              const isDone = rec.status === 'COMPLETED';
              const isDismissed = rec.status === 'DISMISSED';
              const isAccepted = rec.status === 'ACCEPTED';
              const targetRoute = mapRouteFromTarget(rec.navigationTarget);
              const busy = busyId === rec.ID;

              return (
                <article
                  key={rec.ID}
                  className={`flex flex-col rounded-2xl border bg-white p-5 shadow-sm transition dark:bg-slate-900 ${
                    isDone
                      ? 'border-emerald-200 dark:border-emerald-900/50'
                      : isDismissed
                        ? 'border-slate-200 opacity-70 dark:border-slate-800'
                        : 'border-slate-200 hover:border-indigo-200 dark:border-slate-800 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${pMeta.badgeClass}`}>
                      {pMeta.label}
                    </span>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {ACTION_TYPE_LABELS[rec.actionType] || 'Acción recomendada'}
                    </span>
                  </div>

                  <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
                    {cleanUserFacingText(rec.title)}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {cleanUserFacingText(rec.description)}
                  </p>

                  {rec.rationale && (
                    <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                      <strong className="font-semibold text-slate-800 dark:text-slate-100">
                        Por qué te lo sugerimos:{' '}
                      </strong>
                      {cleanUserFacingText(rec.rationale)}
                    </p>
                  )}

                  {rec.userNote && editingNoteId !== rec.ID && (
                    <p className="mt-2 text-xs italic text-slate-500 dark:text-slate-400">
                      Tu nota: “{rec.userNote}”
                    </p>
                  )}

                  {editingNoteId === rec.ID && (
                    <div className="mt-3 space-y-2">
                      <textarea
                        rows={2}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Escribe una nota personal..."
                        aria-label="Nota personal para esta recomendación"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleUpdate(rec, rec.status, noteDraft)}
                          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                        >
                          Guardar nota
                        </button>
                        <button
                          type="button"
                          onClick={() => { setEditingNoteId(null); setNoteDraft(''); }}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                    <Link
                      to={targetRoute}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-950"
                    >
                      <span>Ir</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>

                    {!isDone && !isDismissed && (
                      <>
                        {!isAccepted && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleUpdate(rec, 'ACCEPTED')}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Aceptar</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleUpdate(rec, 'COMPLETED')}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50 dark:bg-emerald-950/50 dark:text-emerald-300"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Completar</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleUpdate(rec, 'DISMISSED')}
                          className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800"
                        >
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Ignorar</span>
                        </button>
                      </>
                    )}

                    {(isDone || isDismissed) && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-semibold ${
                          isDone
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {isDone ? 'Completada' : 'Ignorada'}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(rec.ID);
                        setNoteDraft(rec.userNote || '');
                      }}
                      aria-label="Agregar o editar nota"
                      className="ml-auto inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">Nota</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Banner de transparencia */}
      <aside className="flex items-start gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4 text-xs leading-relaxed text-slate-700 dark:border-indigo-900/50 dark:bg-indigo-950/30 dark:text-slate-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
        <p>
          <strong>Transparencia: </strong>
          {dashboard?.disclaimer ||
            'Estas recomendaciones son orientativas y están diseñadas para apoyarte en tu búsqueda de empleo. Nunca garantizan resultados ni toman decisiones de contratación.'}
        </p>
      </aside>
    </div>
  );
}
