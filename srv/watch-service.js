const cds = require('@sap/cds');
const engine = require('./monitoring/engine');
const providers = require('./monitoring/providers');
const catalog = require('./monitoring/catalog');
const { normalize } = require('./monitoring/matching');
const { getConfig } = require('./monitoring/config');
const { sanitizeSensitiveText } = require('./ai/guardrails');
const { rankJobs, loadRankingContextForWatch, RANKING_MODES } = require('./ai/hybrid-ranker');
const { registerProfileHandlers, computeProfileCompleteness } = require('./profile/profile-service');
const { registerResumeHandlers } = require('./resume/resume-service');
const { registerInterviewHandlers } = require('./interviews/interview-service');
const { registerMentorHandlers } = require('./mentor/mentor-service');

const LOG = cds.log('watch-service');

module.exports = function WatchService() {

  const URL_TYPES = ['PRICE', 'STOCK', 'CONTENT', 'CUSTOM'];
  const SEARCH_TYPES = ['JOB', 'PRODUCT'];
  const VALID_TYPES = [...URL_TYPES, ...SEARCH_TYPES];
  const VALID_CATEGORIES = catalog.VALID_CATEGORIES;
  const VALID_FREQUENCIES = ['HOURLY', 'DAILY', 'WEEKLY'];
  const VALID_STATUSES = ['ACTIVE', 'PAUSED', 'TRIGGERED', 'ARCHIVED'];
  const VALID_APP_STATUSES = ['NEW', 'SAVED', 'APPLIED', 'INTERVIEWING', 'OFFER', 'DISCARDED'];
  const URL_REGEX = /^https?:\/\/.+/i;
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const CURRENCY_REGEX = /^[A-Z]{3}$/;

  // Entidades de persistencia (las escrituras técnicas no pasan por las restricciones del servicio)
  const {
    Watches,
    Notifications,
    Offers,
    JobPostings,
    CandidateProfiles,
    ProfileExperiences,
    ProfileEducations,
    ProfileSkills,
    Resumes,
    InterviewSessions,
    CareerRecommendations
  } = cds.entities('watch');

  // ── Helpers ────────────────────────────────────────────

  function ownerOf(req) {
    return (req && req.user && req.user.id) || 'anonymous';
  }

  async function resolveWatchProfileId(req, explicitProfileId, ownerId) {
    if (explicitProfileId) {
      const owned = await SELECT.one.from(CandidateProfiles)
        .columns('ID')
        .where({ ID: explicitProfileId, ownerId });
      if (!owned) {
        req.error(403, 'El perfil profesional indicado no pertenece al usuario autenticado.', 'profile_ID');
        return null;
      }
      return owned.ID;
    }
    const existing = await SELECT.one.from(CandidateProfiles)
      .columns('ID')
      .where({ ownerId });
    return existing ? existing.ID : null;
  }

  async function ownedWatchIds(ownerId) {
    const rows = await SELECT.from(Watches).columns('ID').where({ createdBy: ownerId });
    return rows.map((r) => r.ID);
  }

  function validateUrl(url) {
    if (!url || url.trim().length === 0) {
      return 'La URL del Watch es obligatoria.';
    }
    if (!URL_REGEX.test(url.trim())) {
      return 'La URL debe comenzar con http:// o https://';
    }
    return null;
  }

  function validateName(name) {
    if (!name || name.trim().length === 0) {
      return 'El nombre del Watch es obligatorio.';
    }
    return null;
  }

  function validateEnum(value, allowed, fieldName) {
    if (value && !allowed.includes(value)) {
      return `Valor inválido para ${fieldName}: ${value}. Valores permitidos: ${allowed.join(', ')}`;
    }
    return null;
  }

  /**
   * Valida los campos dependientes del tipo sobre el estado resultante
   * (datos actuales + cambios), para que CREATE y UPDATE compartan reglas.
   */
  function validateByType(req, w) {
    const type = w.type || 'PRICE';

    if (w.category) {
      const catErr = validateEnum(w.category, VALID_CATEGORIES, 'category');
      if (catErr) req.error(400, catErr, 'category');
    }

    if (SEARCH_TYPES.includes(type)) {
      if (!w.query && w.name) {
        w.query = w.name;
      }
      if (!w.query || w.query.trim().length < 2) {
        req.error(400, type === 'JOB'
          ? 'Indica el rol o palabras clave del empleo a buscar (ej. SAP Architect BTP).'
          : 'Indica el producto a buscar (ej. New Balance 550).', 'query');
      }
      if (w.url && !URL_REGEX.test(w.url.trim())) {
        req.error(400, 'La URL debe comenzar con http:// o https://', 'url');
      }
    } else {
      // Si el usuario no ingresó URL pero sí nombre/query, convertir o validar
      const urlErr = validateUrl(w.url);
      if (urlErr) req.error(400, urlErr, 'url');
    }

    if (w.targetPrice !== undefined && w.targetPrice !== null && w.targetPrice !== '') {
      if (type !== 'PRODUCT' && type !== 'PRICE') {
        req.error(400, 'El precio objetivo solo aplica a Watches de producto o precio.', 'targetPrice');
      } else if (!(Number(w.targetPrice) > 0)) {
        req.error(400, 'El precio objetivo debe ser un número mayor que 0.', 'targetPrice');
      }
    }
    if (w.currency && !CURRENCY_REGEX.test(w.currency)) {
      req.error(400, 'La moneda debe ser un código ISO de 3 letras (ej. COP).', 'currency');
    }
    if (w.notifyEmail && !EMAIL_REGEX.test(w.notifyEmail.trim())) {
      req.error(400, 'El email de notificación no es válido.', 'notifyEmail');
    }
  }

  function normalizeStrings(data) {
    for (const key of ['url', 'name', 'query', 'location', 'notifyEmail', 'category', 'subcategory']) {
      if (typeof data[key] === 'string') data[key] = data[key].trim() || null;
    }
    if (typeof data.currency === 'string') data.currency = data.currency.trim().toUpperCase();
    if (data.targetPrice === '') data.targetPrice = null;
  }

  function scheduleFirstCheck(id) {
    if (!getConfig().checkOnCreate) return;
    cds.spawn({ after: 50 }, () => engine.runWatch(id, { trigger: 'CREATE' })
      .catch((e) => LOG.error(`Primer chequeo del Watch ${id} falló:`, e.message)));
  }

  // ── Before CREATE ──────────────────────────────────────

  this.before('CREATE', 'Watches', async (req) => {
    const { name, type, frequency, status } = req.data;

    const nameErr = validateName(name);
    if (nameErr) req.error(400, nameErr);

    const typeErr = validateEnum(type, VALID_TYPES, 'type');
    if (typeErr) req.error(400, typeErr);

    const freqErr = validateEnum(frequency, VALID_FREQUENCIES, 'frequency');
    if (freqErr) req.error(400, freqErr);

    const statusErr = validateEnum(status, VALID_STATUSES, 'status');
    if (statusErr) req.error(400, statusErr);

    const rankModeErr = validateEnum(req.data.rankingMode, RANKING_MODES, 'rankingMode');
    if (rankModeErr) req.error(400, rankModeErr);

    // Normalizar strings (URL, nombre, query...)
    normalizeStrings(req.data);
    if (!typeErr) {
      validateByType(req, req.data);
      if (!req.data.category) {
        req.data.category = catalog.inferCategory(req.data);
      }
    }
    if (!req.errors) {
      const resolvedProfileId = await resolveWatchProfileId(req, req.data.profile_ID, ownerOf(req));
      if (resolvedProfileId) req.data.profile_ID = resolvedProfileId;
    }
  });

  this.after('CREATE', 'Watches', (data) => {
    if (data && SEARCH_TYPES.includes(data.type) && data.status !== 'PAUSED') {
      scheduleFirstCheck(data.ID);
    }
  });

  // ── Before UPDATE ──────────────────────────────────────

  this.before('UPDATE', 'Watches', async (req) => {
    const { name, type, frequency, status } = req.data;

    if (name !== undefined && (name === null || name.trim().length === 0)) {
      req.error(400, 'El nombre del Watch no puede estar vacío.');
    }

    if (type !== undefined) {
      const typeErr = validateEnum(type, VALID_TYPES, 'type');
      if (typeErr) req.error(400, typeErr);
    }

    if (frequency !== undefined) {
      const freqErr = validateEnum(frequency, VALID_FREQUENCIES, 'frequency');
      if (freqErr) req.error(400, freqErr);
    }

    if (status !== undefined) {
      const statusErr = validateEnum(status, VALID_STATUSES, 'status');
      if (statusErr) req.error(400, statusErr);
    }

    if (req.data.rankingMode !== undefined) {
      const rankModeErr = validateEnum(req.data.rankingMode, RANKING_MODES, 'rankingMode');
      if (rankModeErr) req.error(400, rankModeErr);
    }

    normalizeStrings(req.data);
    if (req.errors) return;

    const ownerId = ownerOf(req);
    const current = await SELECT.one.from(Watches).where({ ID: req.data.ID, createdBy: ownerId });
    if (!current) return; // CAP responde 404 por @restrict o inexistencia
    validateByType(req, { ...current, ...req.data });

    if ('profile_ID' in req.data && req.data.profile_ID !== null) {
      await resolveWatchProfileId(req, req.data.profile_ID, ownerId);
    } else if (!current.profile_ID && !('profile_ID' in req.data)) {
      const autoId = await resolveWatchProfileId(req, null, ownerId);
      if (autoId) req.data.profile_ID = autoId;
    }

    // Guardar qué cambió para el after-handler
    req._watchChanges = {
      searchChanged: ['query', 'location', 'type'].some((k) => k in req.data && req.data[k] !== current[k]),
      targetChanged: 'targetPrice' in req.data
        && Number(req.data.targetPrice ?? NaN) !== Number(current.targetPrice ?? NaN)
    };
  });

  this.after('UPDATE', 'Watches', async (data, req) => {
    const changes = req._watchChanges;
    if (!changes || !data) return;

    if (changes.searchChanged) {
      // Nueva búsqueda → resultados anteriores ya no aplican
      await engine.resetResults(data.ID);
      await UPDATE(Watches, data.ID).set({
        resultCount: 0, bestPrice: null, bestPriceSource: null, bestPriceUrl: null, lastCheckedAt: null
      });
    } else if (changes.targetChanged) {
      // Nuevo objetivo → volver a evaluar las ofertas actuales
      await UPDATE(Offers).set({ notifiedPrice: null }).where({ watch_ID: data.ID });
    }

    const w = await SELECT.one.from(Watches).columns('type', 'status').where({ ID: data.ID });
    if ((changes.searchChanged || changes.targetChanged) && w && SEARCH_TYPES.includes(w.type)
      && w.status !== 'PAUSED' && w.status !== 'ARCHIVED') {
      req.on('succeeded', () => scheduleFirstCheck(data.ID));
    }
  });

  // ── Acciones ───────────────────────────────────────────

  this.on('checkNow', 'Watches', async (req) => {
    const key = req.params[0];
    const id = typeof key === 'object' ? key.ID : key;
    const exists = await SELECT.one.from(Watches).columns('ID', 'type').where({ ID: id, createdBy: ownerOf(req) });
    if (!exists) return req.reject(404, 'Watch no encontrado.');
    if (!SEARCH_TYPES.includes(exists.type)) {
      return req.reject(400, 'Solo los Watches de empleo (JOB) o producto (PRODUCT) admiten búsqueda inmediata por ahora.');
    }
    return engine.runWatch(id, { trigger: 'MANUAL', useCurrentTx: true });
  });

  this.on('duplicate', 'Watches', async (req) => {
    const key = req.params[0];
    const id = typeof key === 'object' ? key.ID : key;
    const ownerId = ownerOf(req);
    const src = await SELECT.one.from(Watches).where({ ID: id, createdBy: ownerId });
    if (!src) return req.reject(404, 'Watch no encontrado.');

    const copyId = cds.utils.uuid();
    const profileId = src.profile_ID || await resolveWatchProfileId(req, null, ownerId);
    await INSERT.into(Watches).entries({
      ID: copyId,
      name: `${src.name} (copia)`.slice(0, 255),
      url: src.url || null,
      type: src.type,
      category: src.category || null,
      subcategory: src.subcategory || null,
      query: src.query || null,
      location: src.location || null,
      workMode: src.workMode || null,
      seniority: src.seniority || null,
      rankingMode: src.rankingMode || 'HYBRID',
      profile_ID: profileId,
      targetPrice: src.targetPrice ?? null,
      currency: src.currency || 'COP',
      notifyEmail: src.notifyEmail || null,
      condition: src.condition || null,
      frequency: src.frequency || 'DAILY',
      status: 'ACTIVE',
      resultCount: 0,
      createdBy: ownerId,
      modifiedBy: ownerId
    });
    return SELECT.one.from(Watches).where({ ID: copyId, createdBy: ownerId });
  });

  this.on('rerank', 'Watches', async (req) => {
    const key = req.params[0];
    const id = typeof key === 'object' ? key.ID : key;
    const ownerId = ownerOf(req);
    const watch = await SELECT.one.from(Watches).where({ ID: id, createdBy: ownerId });
    if (!watch) return req.reject(404, 'Watch no encontrado.');
    if (watch.type !== 'JOB') {
      return req.reject(400, 'El re-ranking híbrido solo aplica a alertas de empleo (JOB).');
    }

    const requestedMode = req.data && req.data.rankingMode ? String(req.data.rankingMode).trim() : null;
    if (requestedMode) {
      const modeErr = validateEnum(requestedMode, RANKING_MODES, 'rankingMode');
      if (modeErr) return req.reject(400, modeErr);
    }

    const mode = requestedMode || watch.rankingMode || 'HYBRID';
    if (requestedMode && requestedMode !== watch.rankingMode) {
      await UPDATE(Watches, id).set({ rankingMode: mode });
    }

    const allPostings = await SELECT.from(JobPostings).where({ watch_ID: id });
    const postings = allPostings.filter((p) => p.linkStatus !== 'EXPIRED' && p.linkStatus !== 'INVALID_LINK');

    const effectiveWatch = { ...watch, rankingMode: mode };
    const rankingContext = await loadRankingContextForWatch(effectiveWatch);
    const rankRes = await rankJobs(postings, rankingContext, { mode });

    for (const item of rankRes.ranked) {
      await UPDATE(JobPostings, item.job.ID).set({
        baselineScore: item.baselineScore,
        semanticScore: item.semanticScore,
        profileFitScore: item.profileFitScore,
        hybridScore: item.hybridScore,
        scoreExplanationJson: item.scoreExplanationJson
      });
    }

    const primaryScores = rankRes.ranked
      .filter((r) => !r.job.isDuplicateOf_ID)
      .map((r) => Number(r.hybridScore || 0));
    const avgScore = primaryScores.length
      ? Number((primaryScores.reduce((acc, v) => acc + v, 0) / primaryScores.length).toFixed(4))
      : 0;

    return {
      watchId: id,
      rankingMode: mode,
      rankingBackend: rankRes.rankingBackend,
      coldStartMode: rankRes.coldStartMode,
      rerankedCount: rankRes.ranked.length,
      avgScore
    };
  });

  this.on('checkAllNow', async (req) => {
    const rows = await SELECT.from(Watches)
      .columns('ID')
      .where({
        createdBy: ownerOf(req),
        status: { in: ['ACTIVE', 'TRIGGERED'] },
        type: { in: engine.SEARCH_TYPES }
      });

    let succeeded = 0;
    let failed = 0;
    let notified = 0;

    for (const w of rows) {
      try {
        const res = await engine.runWatch(w.ID, { trigger: 'MANUAL', useCurrentTx: true });
        if (res.status === 'FAILED') failed++;
        else if (res.status !== 'SKIPPED') succeeded++;
        notified += res.notified || 0;
      } catch (e) {
        LOG.error(`Error en checkAllNow para Watch ${w.ID}:`, e.message);
        failed++;
      }
    }

    return { checked: rows.length, succeeded, failed, notified };
  });

  this.on('markAllNotificationsRead', async (req) => {
    const ownerId = ownerOf(req);
    const { watchId } = req.data || {};
    let count = 0;

    if (watchId) {
      const owned = await SELECT.one.from(Watches).columns('ID').where({ ID: watchId, createdBy: ownerId });
      if (!owned) return 0;
      count = await UPDATE(Notifications)
        .set({ isRead: true })
        .where({ isRead: false, watch_ID: watchId });
      await resetTriggered(watchId, ownerId);
      return count;
    }

    const targetIds = await ownedWatchIds(ownerId);
    if (targetIds.length) {
      count += await UPDATE(Notifications)
        .set({ isRead: true })
        .where({ isRead: false, watch_ID: { in: targetIds } });
    }
    count += await UPDATE(Notifications)
      .set({ isRead: true })
      .where({ isRead: false, watch_ID: null, createdBy: ownerId });

    await resetTriggered(null, ownerId);
    return count;
  });

  this.on('providers', () => providers.listProviders());

  this.on('suggest', (req) => {
    const { term, type, category } = req.data || {};
    return catalog.suggestWatches({ term, type, category });
  });

  this.on('categories', (req) => {
    const { type } = req.data || {};
    return catalog.listCategories(type);
  });

  this.on('starterPacks', () => catalog.listPacks());

  this.on('installPack', async (req) => {
    const pack = catalog.getPack(req.data && req.data.packId);
    if (!pack) return req.reject(404, 'Starter Pack no encontrado.');
    return importBatch(pack.watches, ownerOf(req));
  });

  this.on('exportWatches', async (req) => {
    const rows = await SELECT.from(Watches)
      .where({ createdBy: ownerOf(req), status: { '!=': 'ARCHIVED' } })
      .orderBy('createdAt desc');
    return rows.map((w) => ({
      name: w.name,
      type: w.type,
      category: w.category || null,
      subcategory: w.subcategory || null,
      query: w.query || null,
      location: w.location || null,
      targetPrice: w.targetPrice ?? null,
      currency: w.currency || 'COP',
      url: w.url || null,
      condition: w.condition || null,
      frequency: w.frequency || 'DAILY',
      notifyEmail: w.notifyEmail || null
    }));
  });

  this.on('importWatches', async (req) => importBatch((req.data && req.data.items) || [], ownerOf(req)));

  async function importBatch(rawItems, ownerId) {
    const existing = await SELECT.from(Watches).columns('name', 'type').where({ createdBy: ownerId });
    const ownerProfile = await SELECT.one.from(CandidateProfiles).columns('ID').where({ ownerId });
    const ownerProfileId = ownerProfile ? ownerProfile.ID : null;
    const seenKeys = new Set(existing.map((w) => `${normalize(w.name).trim()}|${w.type}`));
    let created = 0;
    let skipped = 0;
    const errors = [];

    for (let i = 0; i < rawItems.length; i++) {
      const item = { ...(rawItems[i] || {}) };
      normalizeStrings(item);

      const itemErrs = [];
      if (!item.name) itemErrs.push('El nombre del Watch es obligatorio.');

      const type = item.type || 'JOB';
      if (!VALID_TYPES.includes(type)) itemErrs.push(`Tipo inválido: ${type}.`);

      const frequency = item.frequency || 'DAILY';
      if (!VALID_FREQUENCIES.includes(frequency)) itemErrs.push(`Frecuencia inválida: ${frequency}.`);

      let query = item.query;
      if (SEARCH_TYPES.includes(type)) {
        if (!query && item.name) query = item.name;
        if (!query || query.trim().length < 2) itemErrs.push('La consulta de búsqueda debe tener al menos 2 caracteres.');
        if (item.url && !URL_REGEX.test(item.url)) itemErrs.push('La URL debe comenzar con http:// o https://');
      } else {
        const urlErr = validateUrl(item.url);
        if (urlErr) itemErrs.push(urlErr);
      }

      if (item.targetPrice !== undefined && item.targetPrice !== null && item.targetPrice !== '') {
        if (type !== 'PRODUCT' && type !== 'PRICE') {
          itemErrs.push('El precio objetivo solo aplica a Watches de producto o precio.');
        } else if (!(Number(item.targetPrice) > 0)) {
          itemErrs.push('El precio objetivo debe ser mayor que 0.');
        }
      }

      const currency = item.currency || 'COP';
      if (!CURRENCY_REGEX.test(currency)) itemErrs.push('La moneda debe ser un código ISO de 3 letras.');
      if (item.notifyEmail && !EMAIL_REGEX.test(item.notifyEmail)) itemErrs.push('Email de notificación inválido.');
      if (item.category && !VALID_CATEGORIES.includes(item.category)) itemErrs.push(`Categoría inválida: ${item.category}.`);

      if (itemErrs.length) {
        errors.push(`${item.name || `Item #${i + 1}`}: ${itemErrs.join(' ')}`);
        continue;
      }

      const key = `${normalize(item.name).trim()}|${type}`;
      if (seenKeys.has(key)) {
        skipped++;
        continue;
      }

      const id = cds.utils.uuid();
      const category = item.category || catalog.inferCategory({ ...item, type, query });
      await INSERT.into(Watches).entries({
        ID: id,
        name: item.name,
        url: item.url || null,
        type,
        category,
        subcategory: item.subcategory || null,
        query: SEARCH_TYPES.includes(type) ? query : null,
        location: type === 'JOB' ? (item.location || null) : null,
        profile_ID: ownerProfileId,
        targetPrice: (type === 'PRODUCT' || type === 'PRICE') && item.targetPrice ? Number(item.targetPrice) : null,
        currency,
        notifyEmail: item.notifyEmail || null,
        condition: item.condition || null,
        frequency,
        status: 'ACTIVE',
        resultCount: 0,
        createdBy: ownerId,
        modifiedBy: ownerId
      });

      seenKeys.add(key);
      created++;
      if (SEARCH_TYPES.includes(type)) scheduleFirstCheck(id);
    }

    return { created, skipped, errors };
  }

  this.on('insights', async (req) => {
    const ownerId = ownerOf(req);
    const watchIds = await ownedWatchIds(ownerId);

    const watchUnread = watchIds.length
      ? await SELECT.from(Notifications).columns('ID')
        .where({ isRead: false, watch_ID: { in: watchIds } })
      : [];
    const mentorUnread = await SELECT.from(Notifications).columns('ID')
      .where({ isRead: false, watch_ID: null, createdBy: ownerId });
    const unreadNotifications = watchUnread.length + mentorUnread.length;

    const offers = watchIds.length
      ? await SELECT.from(Offers)
        .columns('price', 'originalPrice', 'recommendation', 'outlier')
        .where({ available: true, watch_ID: { in: watchIds } })
      : [];
    const jobs = watchIds.length
      ? await SELECT.from(JobPostings)
        .columns('applicationStatus', 'isSaved', 'linkStatus', 'isDuplicateOf_ID')
        .where({ watch_ID: { in: watchIds } })
      : [];
    const activeUniqueJobs = jobs.filter((j) => !j.isDuplicateOf_ID
      && j.linkStatus !== 'EXPIRED'
      && j.linkStatus !== 'INVALID_LINK');

    let totalSavingsCop = 0;
    let buyNowDeals = 0;
    for (const o of offers) {
      if (o.outlier) continue;
      if (o.recommendation === 'BUY_NOW') buyNowDeals++;
      const p = Number(o.price || 0);
      const orig = Number(o.originalPrice || 0);
      if (orig > p && p > 0) totalSavingsCop += (orig - p);
    }

    const profile = await SELECT.one.from(CandidateProfiles).where({ ownerId });
    let profileCompletenessPct = 0;
    let resumeCount = 0;
    let interviewSessionsCount = 0;
    let pendingRecommendations = 0;
    let completedRecommendations = 0;

    if (profile) {
      const [experiences, educations, skills, resumes, sessions, recs] = await Promise.all([
        SELECT.from(ProfileExperiences).columns('ID').where({ profile_ID: profile.ID }),
        SELECT.from(ProfileEducations).columns('ID').where({ profile_ID: profile.ID }),
        SELECT.from(ProfileSkills).columns('ID').where({ profile_ID: profile.ID }),
        SELECT.from(Resumes).columns('ID').where({ profile_ID: profile.ID }),
        SELECT.from(InterviewSessions).columns('ID').where({ profile_ID: profile.ID }),
        SELECT.from(CareerRecommendations).columns('ID', 'status').where({ profile_ID: profile.ID })
      ]);
      profileCompletenessPct = computeProfileCompleteness(profile, { experiences, educations, skills }).completenessPct;
      resumeCount = resumes.length;
      interviewSessionsCount = sessions.length;
      pendingRecommendations = recs.filter((r) => r.status === 'PENDING' || r.status === 'ACCEPTED').length;
      completedRecommendations = recs.filter((r) => r.status === 'COMPLETED').length;
    }

    return {
      unreadNotifications,
      totalSavingsCop,
      buyNowDeals,
      totalJobMatches: activeUniqueJobs.length,
      appliedJobs: jobs.filter((j) => ['APPLIED', 'INTERVIEWING', 'OFFER'].includes(j.applicationStatus)).length,
      savedJobs: jobs.filter((j) => j.isSaved || j.applicationStatus === 'SAVED').length,
      profileCompletenessPct,
      resumeCount,
      interviewSessionsCount,
      pendingRecommendations,
      completedRecommendations
    };
  });

  // ── Job Application Tracker & Reporte de Vigencia ──────

  this.before('UPDATE', 'JobPostings', async (req) => {
    const allowed = ['ID', 'applicationStatus', 'isSaved', 'userNotes'];
    const invalid = Object.keys(req.data).filter((k) => !allowed.includes(k));
    if (invalid.length) {
      req.error(400, `Solo se puede modificar 'applicationStatus', 'isSaved' o 'userNotes' de una vacante (recibido: ${invalid.join(', ')}).`);
      return;
    }
    if (req.data.applicationStatus) {
      const appErr = validateEnum(req.data.applicationStatus, VALID_APP_STATUSES, 'applicationStatus');
      if (appErr) req.error(400, appErr);
    }
    if ('userNotes' in req.data) {
      if (req.data.userNotes === null || req.data.userNotes === undefined) {
        req.data.userNotes = null;
      } else {
        const cleanNotes = sanitizeSensitiveText(String(req.data.userNotes)).text;
        req.data.userNotes = cleanNotes ? cleanNotes.slice(0, 1000) : null;
      }
    }
    if (req.data.applicationStatus === 'APPLIED' && req.data.ID) {
      const current = await SELECT.one.from(JobPostings).columns('appliedAt').where({ ID: req.data.ID });
      if (current && !current.appliedAt) {
        req.data.appliedAt = new Date().toISOString();
      }
    }
  });

  this.on('reportClosed', 'JobPostings', async (req) => {
    const key = req.params[0];
    const jobId = typeof key === 'object' ? key.ID : key;
    const ownerId = ownerOf(req);
    const job = await SELECT.one.from(JobPostings).where({ ID: jobId });
    if (!job) return req.reject(404, 'Vacante no encontrada.');

    const watch = await SELECT.one.from(Watches).columns('ID', 'createdBy').where({ ID: job.watch_ID });
    if (!watch || watch.createdBy !== ownerId) {
      return req.reject(403, 'No tienes permisos para reportar esta vacante.');
    }

    const rawReason = req.data && typeof req.data.reason === 'string' ? req.data.reason.trim() : '';
    const sanitizedReason = rawReason ? sanitizeSensitiveText(rawReason).text : '';
    const noteText = sanitizedReason || job.userNotes || 'Reportada manualmente como cerrada o enlace roto.';
    const finalNotes = String(noteText).slice(0, 1000);
    const now = new Date().toISOString();

    await UPDATE(JobPostings, jobId).set({
      linkStatus: 'EXPIRED',
      verifiedAt: now,
      userNotes: finalNotes
    });

    const siblings = await SELECT.from(JobPostings)
      .columns('ID', 'linkStatus', 'isDuplicateOf_ID')
      .where({ watch_ID: job.watch_ID });
    const activeCount = siblings.filter((s) => !s.isDuplicateOf_ID
      && s.linkStatus !== 'EXPIRED'
      && s.linkStatus !== 'INVALID_LINK').length;
    await UPDATE(Watches, job.watch_ID).set({ resultCount: activeCount });

    return SELECT.one.from(JobPostings).where({ ID: jobId });
  });

  // ── Notificaciones ─────────────────────────────────────

  this.before('UPDATE', 'Notifications', (req) => {
    const allowed = ['ID', 'isRead'];
    const invalid = Object.keys(req.data).filter((k) => !allowed.includes(k));
    if (invalid.length) req.error(400, `Solo se puede modificar 'isRead' de una notificación (recibido: ${invalid.join(', ')}).`);
  });

  this.after('UPDATE', 'Notifications', async (data, req) => {
    if (data && data.isRead) {
      const n = await SELECT.one.from(Notifications).columns('watch_ID').where({ ID: data.ID });
      if (n) await resetTriggered(n.watch_ID, ownerOf(req));
    }
  });

  /**
   * Un Watch TRIGGERED vuelve a ACTIVE cuando no le quedan notificaciones sin leer.
   */
  async function resetTriggered(watchId, ownerId) {
    const where = watchId
      ? { ID: watchId, status: 'TRIGGERED', ...(ownerId ? { createdBy: ownerId } : {}) }
      : { status: 'TRIGGERED', ...(ownerId ? { createdBy: ownerId } : {}) };
    const triggered = await SELECT.from(Watches).columns('ID').where(where);
    for (const w of triggered) {
      const unread = await SELECT.one.from(Notifications).columns('ID')
        .where({ watch_ID: w.ID, isRead: false });
      if (!unread) await UPDATE(Watches, w.ID).set({ status: 'ACTIVE' });
    }
  }

  // ── Perfil profesional, preferencias y privacidad ──────
  registerProfileHandlers(this, { ownerOf });

  // ── Hojas de vida y análisis comparativo frente a vacantes ─
  registerResumeHandlers(this, { ownerOf });

  // ── Simulador de entrevistas escritas ────────────────────
  registerInterviewHandlers(this, { ownerOf });

  // ── Mentor inteligente de carrera y panel de progreso ────
  registerMentorHandlers(this, { ownerOf });

};
