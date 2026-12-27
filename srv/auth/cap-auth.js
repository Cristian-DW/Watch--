/**
 * Estrategia de autenticación personalizada para SAP CAP v9.
 *
 * Lee la cookie firmada HttpOnly `watch_session` y construye un `cds.User`
 * con rol `WatchUser` e id = userId para mantener intacto todo el aislamiento
 * multiusuario (`createdBy` / `ownerId`) en /api.
 */
const cds = require('@sap/cds');
const { getSessionFromRequest } = require('./session');

module.exports = function web_cookie_auth() {
  return function web_cookie_auth_middleware(req, _res, next) {
    const payload = getSessionFromRequest(req);
    if (payload && payload.sub) {
      const user = new cds.User({
        id: payload.sub,
        roles: ['WatchUser'],
        attr: {
          email: payload.email || '',
          name: payload.name || ''
        }
      });
      req.user = user;
      if (cds.context) cds.context.user = user;
      return next();
    }

    if (process.env.ALLOW_DEV_ANONYMOUS === 'true' && process.env.NODE_ENV !== 'production') {
      const privileged = cds.User.privileged;
      req.user = privileged;
      if (cds.context) cds.context.user = privileged;
      return next();
    }

    // Sin cookie válida: CAP responderá HTTP 401 JSON limpio en endpoints @(requires: 'WatchUser')
    req.user = cds.User.anonymous;
    if (cds.context) cds.context.user = cds.User.anonymous;
    return next();
  };
};
