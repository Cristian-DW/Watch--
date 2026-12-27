/**
 * Cliente HTTP unificado para la PWA de WATCH.
 * Usa cookies HttpOnly (`credentials: 'include'`) y traduce errores a lenguaje claro.
 */
async function request(url, { method = 'GET', body, headers = {} } = {}) {
  const opts = {
    method,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...headers
    }
  };

  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new Error('No pudimos conectar con el servidor. Verifica tu conexión e inténtalo de nuevo.');
  }

  if (res.status === 204) return null;

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const rawMsg =
      data?.error?.message ||
      (typeof data?.error === 'string' ? data.error : null) ||
      data?.message ||
      '';
    const err = new Error(humanizeError(res.status, rawMsg));
    err.status = res.status;
    throw err;
  }

  return data;
}

function humanizeError(status, message) {
  if (message && !/odata|cap|cds|sql|xsuaa|watchservice/i.test(message)) {
    return message;
  }
  if (status === 401) return 'Tu sesión expiró. Vuelve a iniciar sesión para continuar.';
  if (status === 403) return 'No tienes permiso para realizar esta acción.';
  if (status === 404) return 'No encontramos el elemento solicitado.';
  if (status === 409) return 'Este registro ya existe.';
  if (status >= 500) return 'Ocurrió un inconveniente temporal. Inténtalo de nuevo en un momento.';
  return 'No pudimos completar la solicitud. Revisa los datos e inténtalo de nuevo.';
}

export const authApi = {
  me: () => request('/auth/me'),
  register: (payload) => request('/auth/register', { method: 'POST', body: payload }),
  login: (payload) => request('/auth/login', { method: 'POST', body: payload }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  quickStart: () => request('/auth/quick-start', { method: 'POST' }),
  saveOnboarding: (careerStage) =>
    request('/auth/onboarding', { method: 'PATCH', body: { careerStage } })
};

export const profileApi = {
  init: (payload) => request('/api/initMyProfile', { method: 'POST', body: payload })
};

export const mentorApi = {
  getDashboard: () => request('/api/myMentorDashboard()'),
  refreshPlan: () => request('/api/refreshMentorPlan', { method: 'POST', body: {} }),
  updateRecommendation: (recommendationId, status, userNote) =>
    request('/api/updateRecommendation', {
      method: 'POST',
      body: { recommendationId, status, userNote }
    })
};

export const jobsApi = {
  listSearches: () =>
    request("/api/Watches?$filter=type%20eq%20'JOB'&$orderby=modifiedAt%20desc"),
  createSearch: (payload) =>
    request('/api/Watches', {
      method: 'POST',
      body: {
        type: 'JOB',
        frequency: 'DAILY',
        rankingMode: 'HYBRID',
        ...payload
      }
    }),
  deleteSearch: (id) =>
    request(`/api/Watches(${encodeURIComponent(id)})`, { method: 'DELETE' }),
  checkNow: (id) =>
    request(`/api/Watches(${encodeURIComponent(id)})/WatchService.checkNow`, {
      method: 'POST',
      body: {}
    }),
  rerank: (id, rankingMode) =>
    request(`/api/Watches(${encodeURIComponent(id)})/WatchService.rerank`, {
      method: 'POST',
      body: { rankingMode }
    }),
  listJobs: (watchId) =>
    request(
      `/api/Watches(${encodeURIComponent(watchId)})/jobs?$orderby=hybridScore%20desc,firstSeenAt%20desc`
    ),
  updateJobStatus: (jobId, applicationStatus) =>
    request(`/api/JobPostings(${encodeURIComponent(jobId)})`, {
      method: 'PATCH',
      body: { applicationStatus, isSaved: applicationStatus === 'SAVED' }
    }),
  reportClosed: (jobId, reason) =>
    request(`/api/JobPostings(${encodeURIComponent(jobId)})/WatchService.reportClosed`, {
      method: 'POST',
      body: { reason: reason || 'Vacante cerrada o enlace no disponible' }
    }),
  starterPacks: () => request('/api/starterPacks()'),
  installPack: (packId) =>
    request('/api/installPack', { method: 'POST', body: { packId } }),
  categories: () => request("/api/categories(type='JOB')")
};
