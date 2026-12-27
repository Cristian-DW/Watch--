/**
 * Bootstrap del servidor CAP (v2.0 cloud-agnostic).
 *
 * - Monta autenticación web estándar (`/auth/*`) basada en cookies HttpOnly firmadas.
 * - Sirve la nueva PWA Mobile-First (`app/web/dist`) en `/` con fallback SPA.
 * - Conserva la interfaz histórica SAP UI5 bajo `/legacy-ui5` (y rewrites `/api`).
 * - Arranca el scheduler de monitoreo al levantar servicios y lo detiene al cerrar.
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const cds = require('@sap/cds');
const scheduler = require('./monitoring/scheduler');
const { createAuthRouter } = require('./auth/auth-routes');

const WEB_DIST_DIR = path.join(__dirname, '..', 'app', 'web', 'dist');
const WEB_INDEX_FILE = path.join(WEB_DIST_DIR, 'index.html');
const LEGACY_UI5_DIR = path.join(__dirname, '..', 'app', 'watches', 'webapp');

const NON_SPA_PREFIXES = ['/api', '/auth', '/legacy-ui5', '/watches', '/$metadata'];

function isSpaCandidate(req) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const reqPath = req.path || '/';
  if (NON_SPA_PREFIXES.some((prefix) => reqPath === prefix || reqPath.startsWith(`${prefix}/`))) {
    return false;
  }
  // Evitar servir index.html para recursos estáticos faltantes (ej. .js, .css, .png)
  if (path.extname(reqPath) && reqPath !== '/') return false;
  const accept = String(req.headers.accept || '');
  return !accept || accept.includes('text/html') || accept.includes('*/*');
}

cds.on('bootstrap', (app) => {
  // Endpoints de autenticación web (antes del router CAP)
  app.use('/auth', express.json({ limit: '1mb' }), createAuthRouter());

  // Rewrites para compatibilidad con la interfaz histórica SAP UI5
  app.use((req, _res, next) => {
    const match = /^\/(?:watches\/webapp|legacy-ui5)(\/api(?:\/.*)?)$/.exec(req.url);
    if (match) req.url = match[1];
    next();
  });

  if (fs.existsSync(LEGACY_UI5_DIR)) {
    app.use('/legacy-ui5', express.static(LEGACY_UI5_DIR));
  }

  // Assets estáticos y entrada raíz de la nueva PWA (si ya fue compilada con `npm run build:web`)
  if (fs.existsSync(WEB_INDEX_FILE)) {
    app.use(express.static(WEB_DIST_DIR, { index: 'index.html' }));
    app.get('/', (_req, res) => res.sendFile(WEB_INDEX_FILE));
  }
});

cds.on('served', () => {
  // Fallback SPA registrado después de que CAP monta `/api`
  if (cds.app && fs.existsSync(WEB_INDEX_FILE)) {
    cds.app.use((req, res, next) => {
      if (isSpaCandidate(req)) {
        return res.sendFile(WEB_INDEX_FILE);
      }
      return next();
    });
  }
  scheduler.start();
});

cds.on('shutdown', () => scheduler.stop());

module.exports = cds.server;
