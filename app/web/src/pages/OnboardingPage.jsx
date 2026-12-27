import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Compass,
  FileCheck2,
  GraduationCap,
  RefreshCw,
  TrendingUp
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { profileApi } from '../lib/api.js';
import { CAREER_STAGES, SECTOR_OPTIONS } from '../lib/labels.js';

const STAGE_ICONS = {
  FIRST_JOB: GraduationCap,
  GROW_CAREER: TrendingUp,
  CAREER_CHANGE: RefreshCw,
  IMPROVE_CV_INTERVIEW: FileCheck2
};

export default function OnboardingPage() {
  const { user, saveOnboarding } = useAuth();
  const navigate = useNavigate();

  const [selectedStage, setSelectedStage] = useState(user?.careerStage || 'FIRST_JOB');
  const [targetRole, setTargetRole] = useState('');
  const [targetSector, setTargetSector] = useState('JOB_SOFTWARE_DEV');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleFinish(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await saveOnboarding(selectedStage);
      // Inicializar preferencias básicas sin bloquear si ya existían
      try {
        await profileApi.init({
          targetRoles: targetRole.trim() || undefined,
          targetSector: targetSector || undefined,
          acceptPrivacyConsent: true,
          retentionDays: 180
        });
      } catch {
        // Si el perfil ya existía o falló el opcional, igual avanzamos al inicio
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message || 'No fue posible guardar tu elección.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/30 to-emerald-50/30 px-4 py-10 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      <div className="mx-auto max-w-2xl">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-emerald-500 text-white shadow-md">
            <Compass className="h-7 w-7" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-indigo-600 dark:text-indigo-400">
            Solo te tomará un minuto
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            Hola, {user?.fullName?.split(/\s+/)[0] || 'bienvenido'}
          </h1>
          <p className="mt-2 text-sm text-slate-600 sm:text-base dark:text-slate-300">
            Cuéntanos en qué momento profesional te encuentras para adaptar tus recomendaciones desde
            el primer día.
          </p>
        </div>

        <form onSubmit={handleFinish} className="space-y-6">
          <fieldset className="space-y-3">
            <legend className="sr-only">Elige tu momento profesional</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {CAREER_STAGES.map((stage) => {
                const Icon = STAGE_ICONS[stage.id] || Compass;
                const active = selectedStage === stage.id;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => setSelectedStage(stage.id)}
                    aria-pressed={active}
                    className={`flex flex-col items-start rounded-2xl border p-4 text-left transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-950/50'
                        : 'border-slate-200 bg-white hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                    }`}
                  >
                    <div
                      className={`mb-3 flex h-10 w-10 items-center justify-center rounded-xl ${
                        active
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      {stage.title}
                    </span>
                    <span className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {stage.subtitle}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Opcional: cuéntanos qué área te interesa
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="onb-sector"
                  className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Área principal
                </label>
                <select
                  id="onb-sector"
                  value={targetSector}
                  onChange={(e) => setTargetSector(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {SECTOR_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="onb-role"
                  className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Rol o meta que tienes en mente
                </label>
                <input
                  id="onb-role"
                  type="text"
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  placeholder="Ej. Analista de datos, Diseñadora UX..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
                />
              </div>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3.5 text-sm font-semibold text-white shadow-md transition hover:bg-indigo-700 disabled:opacity-60"
          >
            <span>{saving ? 'Guardando tu espacio...' : 'Comenzar mi recorrido'}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
