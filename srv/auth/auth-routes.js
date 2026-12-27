/**
 * Endpoints HTTP estándar de autenticación web (`/auth/*`).
 *
 * - GET   /auth/health       Estado del servidor (usado por Docker HEALTHCHECK).
 * - POST  /auth/register     Registro con correo, nombre y contraseña (hash scrypt).
 * - POST  /auth/login        Inicio de sesión con cookie HttpOnly + SameSite=Lax.
 * - POST  /auth/logout       Cierre de sesión (expira la cookie).
 * - GET   /auth/me           Estado actual de sesión y metadatos de acceso rápido.
 * - PATCH /auth/onboarding   Guarda el momento profesional elegido y marca onboarding.
 * - POST  /auth/quick-start  Entrada rápida local (solo en dev o ENABLE_QUICK_START=true).
 */
const express = require('express');
const cds = require('@sap/cds');
const { hashPassword, verifyPassword, validatePassword } = require('./password');
const {
  signToken,
  getSessionFromRequest,
  setSessionCookie,
  clearSessionCookie
} = require('./session');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_CAREER_STAGES = new Set([
  'FIRST_JOB',
  'GROW_CAREER',
  'CAREER_CHANGE',
  'IMPROVE_CV_INTERVIEW'
]);

const QUICK_START_EMAIL = 'demo@watch.local';
const QUICK_START_NAME = 'Invitado Local';

function isQuickStartEnabled() {
  if (process.env.ENABLE_QUICK_START === 'true') return true;
  if (process.env.ENABLE_QUICK_START === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.ID,
    email: row.email,
    fullName: row.fullName,
    careerStage: row.careerStage || null,
    onboardingCompleted: Boolean(row.onboardingCompleted)
  };
}

function getWebUsersEntity() {
  const entities = cds.entities('watch');
  if (!entities || !entities.WebUsers) {
    throw new Error('La entidad watch.WebUsers no está disponible en el modelo.');
  }
  return entities.WebUsers;
}

function createAuthRouter() {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      version: '2.0.0-alpha',
      embeddingsProvider: process.env.EMBEDDINGS_PROVIDER || 'auto',
      llmProvider: process.env.AI_LLM_PROVIDER || 'none'
    });
  });

  router.post('/register', async (req, res) => {
    try {
      const fullName = String(req.body?.fullName || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = req.body?.password;

      if (fullName.length < 2 || fullName.length > 120) {
        return res.status(400).json({
          error: 'Por favor ingresa tu nombre (entre 2 y 120 caracteres).'
        });
      }
      if (!EMAIL_REGEX.test(email)) {
        return res.status(400).json({
          error: 'Por favor ingresa un correo electrónico válido.'
        });
      }
      const pwdErr = validatePassword(password);
      if (pwdErr) {
        return res.status(400).json({ error: pwdErr });
      }

      const WebUsers = getWebUsersEntity();
      const existing = await SELECT.one.from(WebUsers).columns('ID').where({ email });
      if (existing) {
        return res.status(409).json({
          error: 'Ya existe una cuenta registrada con este correo electrónico.'
        });
      }

      const id = cds.utils.uuid();
      const passwordHash = await hashPassword(password);

      await INSERT.into(WebUsers).entries({
        ID: id,
        email,
        fullName,
        passwordHash,
        careerStage: null,
        onboardingCompleted: false
      });

      const created = {
        ID: id,
        email,
        fullName,
        careerStage: null,
        onboardingCompleted: false
      };
      const token = signToken({ sub: id, email, name: fullName });
      setSessionCookie(req, res, token);

      return res.status(201).json({ user: sanitizeUser(created) });
    } catch (err) {
      cds.log('auth').error('Error en /auth/register:', err);
      return res.status(500).json({ error: 'No fue posible crear tu cuenta en este momento.' });
    }
  });

  router.post('/login', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (!email || !password) {
        return res.status(400).json({
          error: 'Ingresa tu correo electrónico y contraseña.'
        });
      }

      const WebUsers = getWebUsersEntity();
      const user = await SELECT.one.from(WebUsers).where({ email });
      const valid = user ? await verifyPassword(password, user.passwordHash) : false;

      if (!user || !valid) {
        return res.status(401).json({
          error: 'Correo o contraseña incorrectos.'
        });
      }

      const token = signToken({ sub: user.ID, email: user.email, name: user.fullName });
      setSessionCookie(req, res, token);

      return res.status(200).json({ user: sanitizeUser(user) });
    } catch (err) {
      cds.log('auth').error('Error en /auth/login:', err);
      return res.status(500).json({ error: 'No fue posible iniciar sesión en este momento.' });
    }
  });

  router.post('/logout', (req, res) => {
    clearSessionCookie(req, res);
    return res.status(200).json({ ok: true });
  });

  router.get('/me', async (req, res) => {
    try {
      const quickStartEnabled = isQuickStartEnabled();
      const payload = getSessionFromRequest(req);
      if (!payload || !payload.sub) {
        return res.status(200).json({
          authenticated: false,
          user: null,
          quickStartEnabled
        });
      }

      const WebUsers = getWebUsersEntity();
      const user = await SELECT.one.from(WebUsers)
        .columns('ID', 'email', 'fullName', 'careerStage', 'onboardingCompleted')
        .where({ ID: payload.sub });

      if (!user) {
        clearSessionCookie(req, res);
        return res.status(200).json({
          authenticated: false,
          user: null,
          quickStartEnabled
        });
      }

      return res.status(200).json({
        authenticated: true,
        user: sanitizeUser(user),
        quickStartEnabled
      });
    } catch (err) {
      cds.log('auth').error('Error en /auth/me:', err);
      return res.status(500).json({ error: 'No fue posible verificar tu sesión.' });
    }
  });

  router.patch('/onboarding', async (req, res) => {
    try {
      const payload = getSessionFromRequest(req);
      if (!payload || !payload.sub) {
        return res.status(401).json({ error: 'Debes iniciar sesión para continuar.' });
      }

      const careerStage = String(req.body?.careerStage || '').trim();
      if (!VALID_CAREER_STAGES.has(careerStage)) {
        return res.status(400).json({
          error: 'Selecciona un momento profesional válido.'
        });
      }

      const WebUsers = getWebUsersEntity();
      const updated = await UPDATE(WebUsers)
        .set({ careerStage, onboardingCompleted: true })
        .where({ ID: payload.sub });

      if (!updated) {
        return res.status(404).json({ error: 'Cuenta no encontrada.' });
      }

      const user = await SELECT.one.from(WebUsers)
        .columns('ID', 'email', 'fullName', 'careerStage', 'onboardingCompleted')
        .where({ ID: payload.sub });

      return res.status(200).json({ user: sanitizeUser(user) });
    } catch (err) {
      cds.log('auth').error('Error en /auth/onboarding:', err);
      return res.status(500).json({ error: 'No fue posible guardar tu configuración inicial.' });
    }
  });

  router.post('/quick-start', async (req, res) => {
    if (!isQuickStartEnabled()) {
      return res.status(403).json({
        error: 'El acceso rápido local está deshabilitado en este entorno.'
      });
    }
    try {
      const WebUsers = getWebUsersEntity();
      let user = await SELECT.one.from(WebUsers)
        .columns('ID', 'email', 'fullName', 'careerStage', 'onboardingCompleted')
        .where({ email: QUICK_START_EMAIL });

      if (!user) {
        const id = cds.utils.uuid();
        const randomSecret = cds.utils.uuid() + cds.utils.uuid();
        const passwordHash = await hashPassword(randomSecret);
        await INSERT.into(WebUsers).entries({
          ID: id,
          email: QUICK_START_EMAIL,
          fullName: QUICK_START_NAME,
          passwordHash,
          careerStage: null,
          onboardingCompleted: false
        });
        user = {
          ID: id,
          email: QUICK_START_EMAIL,
          fullName: QUICK_START_NAME,
          careerStage: null,
          onboardingCompleted: false
        };
      }

      const token = signToken({ sub: user.ID, email: user.email, name: user.fullName });
      setSessionCookie(req, res, token);

      return res.status(200).json({ user: sanitizeUser(user) });
    } catch (err) {
      cds.log('auth').error('Error en /auth/quick-start:', err);
      return res.status(500).json({ error: 'No fue posible iniciar el acceso rápido local.' });
    }
  });

  return router;
}

module.exports = {
  createAuthRouter,
  VALID_CAREER_STAGES,
  isQuickStartEnabled
};
