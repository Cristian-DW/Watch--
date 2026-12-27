import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Compass, FileText, MessageSquare } from 'lucide-react';
import { useAuth } from './context/AuthContext.jsx';
import Layout from './components/Layout.jsx';
import AuthPage from './pages/AuthPage.jsx';
import OnboardingPage from './pages/OnboardingPage.jsx';
import HomePage from './pages/HomePage.jsx';
import JobsPage from './pages/JobsPage.jsx';
import ComingSoonPage from './pages/ComingSoonPage.jsx';

function FullPageLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
      <div className="flex flex-col items-center gap-3">
        <div className="h-10 w-10 animate-spin rounded-full border-3 border-indigo-200 border-t-indigo-600 dark:border-slate-800 dark:border-t-indigo-400" />
        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
          Preparando tu espacio...
        </p>
      </div>
    </div>
  );
}

function ProtectedRoute({ children, allowIncompleteOnboarding = false }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader />;
  if (!user) return <Navigate to="/acceso" state={{ from: location.pathname }} replace />;
  if (!allowIncompleteOnboarding && !user.onboardingCompleted) {
    return <Navigate to="/onboarding" replace />;
  }
  return children;
}

export default function App() {
  const { user, loading } = useAuth();

  if (loading) return <FullPageLoader />;

  return (
    <Routes>
      <Route
        path="/acceso"
        element={
          user
            ? <Navigate to={user.onboardingCompleted ? '/' : '/onboarding'} replace />
            : <AuthPage />
        }
      />
      <Route
        path="/onboarding"
        element={
          <ProtectedRoute allowIncompleteOnboarding>
            <OnboardingPage />
          </ProtectedRoute>
        }
      />
      <Route
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<HomePage />} />
        <Route path="/empleos" element={<JobsPage />} />
        <Route
          path="/perfil"
          element={
            <ComingSoonPage
              icon={FileText}
              title="Tu perfil y hoja de vida"
              badge="Próxima actualización"
              description="Muy pronto podrás cargar tu hoja de vida desde aquí, completar tu perfil automáticamente y compararlo frente a cada oportunidad que te interese."
              highlights={[
                'Carga rápida de CV en PDF, Word o texto plano',
                'Recomendaciones claras para destacar tus logros reales',
                'Control total de privacidad y eliminación de datos cuando quieras'
              ]}
            />
          }
        />
        <Route
          path="/entrevistas"
          element={
            <ComingSoonPage
              icon={MessageSquare}
              title="Entrenador de entrevistas"
              badge="Próxima actualización"
              description="Estamos preparando una experiencia móvil y amigable para practicar respuestas escritas adaptadas a cada vacante, con retroalimentación paso a paso."
              highlights={[
                'Preguntas ajustadas a tu nivel y al área que buscas',
                'Guía estructurada para contar tus logros con claridad',
                'Resumen de fortalezas y puntos por practicar antes de tu entrevista'
              ]}
            />
          }
        />
        <Route
          path="/explorar"
          element={
            <ComingSoonPage
              icon={Compass}
              title="Explorar y aprender"
              badge="En camino"
              description="Este espacio reunirá tu brújula de carrera, recursos de aprendizaje seleccionados y retos prácticos para fortalecer las habilidades que más piden las empresas."
              highlights={[
                'Rutas de crecimiento según tus intereses y experiencia',
                'Cápsulas prácticas alineadas a tus metas laborales',
                'Retos cortos con retroalimentación inmediata'
              ]}
            />
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
