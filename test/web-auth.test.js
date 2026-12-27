/**
 * Pruebas unitarias y de integración para autenticación web estándar (Iteración 5.1):
 *  - Hash y verificación `crypto.scrypt` con sales aleatorias.
 *  - Firma, verificación y expiración de tokens HS256 + parsing de cookies.
 *  - Endpoints `/auth/health`, `/auth/register`, `/auth/login`, `/auth/me`,
 *    `/auth/onboarding`, `/auth/logout` y cookie `HttpOnly` + `SameSite=Lax`.
 *  - Aislamiento estricto multiusuario sobre `/api` (`Watches`, `myProfile`,
 *    `myMentorDashboard`) usando `srv/auth/cap-auth.js`.
 */
const cds = require('@sap/cds');
const path = require('path');

const { hashPassword, verifyPassword, validatePassword } = require('../srv/auth/password');
const { signToken, verifyToken, parseCookies, COOKIE_NAME } = require('../srv/auth/session');

// Activar nuestra estrategia real de autenticación web por cookie antes de iniciar CAP
cds.env.requires.auth = {
  kind: 'custom',
  impl: path.join(__dirname, '../srv/auth/cap-auth.js')
};

const PROJECT_ROOT = path.join(__dirname, '..');

function extractSessionCookie(headers) {
  const raw = headers && (headers['set-cookie'] || headers['Set-Cookie']);
  if (!raw) return '';
  const list = Array.isArray(raw) ? raw : [raw];
  const found = list.find((item) => item.startsWith(`${COOKIE_NAME}=`));
  return found || '';
}

function cookiePair(setCookieStr) {
  return setCookieStr.split(';')[0];
}

describe('Autenticación web estándar (scrypt + JWT HttpOnly + CAP bridge)', () => {
  const { GET, POST, PATCH } = cds.test(PROJECT_ROOT);

  // ── 1. Pruebas unitarias ─────────────────────────────────────────────

  it('hashPassword y verifyPassword usan scrypt con salt única por ejecución', async () => {
    const h1 = await hashPassword('ClaveSegura2027!');
    const h2 = await hashPassword('ClaveSegura2027!');

    expect(h1).toMatch(/^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(h1).not.toBe(h2);
    expect(await verifyPassword('ClaveSegura2027!', h1)).toBe(true);
    expect(await verifyPassword('ClaveIncorrecta!', h1)).toBe(false);
    expect(await verifyPassword('ClaveSegura2027!', 'formato-invalido')).toBe(false);
    expect(validatePassword('1234')).toMatch(/8 caracteres/);
  });

  it('signToken y verifyToken validan firma HS256, expiración y cookies', () => {
    const secret = 'test-secret-key-for-unit-tests-only';
    const token = signToken(
      { sub: 'user-123', email: 'ana@example.com', name: 'Ana' },
      { ttlSeconds: 60, secret }
    );

    const payload = verifyToken(token, { secret });
    expect(payload).toBeTruthy();
    expect(payload.sub).toBe('user-123');
    expect(payload.email).toBe('ana@example.com');

    // Token manipulado o con secreto distinto -> null
    expect(verifyToken(`${token}x`, { secret })).toBeNull();
    expect(verifyToken(token, { secret: 'otro-secreto' })).toBeNull();

    // Token expirado -> null
    const expired = signToken(
      { sub: 'user-123', email: 'ana@example.com', name: 'Ana' },
      { ttlSeconds: -5, secret }
    );
    expect(verifyToken(expired, { secret })).toBeNull();

    const parsed = parseCookies(`foo=bar; ${COOKIE_NAME}=${encodeURIComponent(token)}`);
    expect(parsed.foo).toBe('bar');
    expect(parsed[COOKIE_NAME]).toBe(token);
  });

  // ── 2. Integración HTTP + aislamiento multiusuario real ──────────────

  it('protege /api sin sesión y ejecuta registro, login, onboarding, aislamiento y logout', async () => {
    // Health público
    const health = await GET('/auth/health');
    expect(health.status).toBe(200);
    expect(health.data.status).toBe('ok');

    // Sin cookie -> /api/Watches debe responder 401
    try {
      await GET('/api/Watches');
      throw new Error('Se esperaba 401 sin cookie');
    } catch (e) {
      expect(e.response.status).toBe(401);
    }

    // Validación de contraseña corta
    try {
      await POST('/auth/register', {
        fullName: 'Ana Pérez',
        email: 'ana@example.com',
        password: '123'
      });
      throw new Error('Se esperaba 400');
    } catch (e) {
      expect(e.response.status).toBe(400);
    }

    // Registro válido de Ana
    const regAna = await POST('/auth/register', {
      fullName: 'Ana Pérez',
      email: 'ANA@example.com',
      password: 'PasswordAna2027!'
    });
    expect(regAna.status).toBe(201);
    expect(regAna.data.user.email).toBe('ana@example.com');
    expect(regAna.data.user.onboardingCompleted).toBe(false);
    expect(regAna.data.user).not.toHaveProperty('passwordHash');

    const anaSetCookie = extractSessionCookie(regAna.headers);
    expect(anaSetCookie).toMatch(/HttpOnly/i);
    expect(anaSetCookie).toMatch(/SameSite=Lax/i);
    const anaHeaders = { headers: { Cookie: cookiePair(anaSetCookie) } };

    // Correo duplicado -> 409
    try {
      await POST('/auth/register', {
        fullName: 'Otra Ana',
        email: 'ana@example.com',
        password: 'PasswordAna2027!'
      });
      throw new Error('Se esperaba 409');
    } catch (e) {
      expect(e.response.status).toBe(409);
    }

    // Login con clave incorrecta -> 401
    try {
      await POST('/auth/login', {
        email: 'ana@example.com',
        password: 'WrongPassword!'
      });
      throw new Error('Se esperaba 401');
    } catch (e) {
      expect(e.response.status).toBe(401);
    }

    // Login válido
    const loginAna = await POST('/auth/login', {
      email: 'ana@example.com',
      password: 'PasswordAna2027!'
    });
    expect(loginAna.status).toBe(200);
    expect(loginAna.data.user.id).toBe(regAna.data.user.id);

    // /auth/me y /auth/onboarding
    const meBefore = await GET('/auth/me', anaHeaders);
    expect(meBefore.data.authenticated).toBe(true);
    expect(meBefore.data.user.onboardingCompleted).toBe(false);

    const onb = await PATCH('/auth/onboarding', { careerStage: 'FIRST_JOB' }, anaHeaders);
    expect(onb.status).toBe(200);
    expect(onb.data.user.careerStage).toBe('FIRST_JOB');
    expect(onb.data.user.onboardingCompleted).toBe(true);

    // Registro independiente de Carlos
    const regCarlos = await POST('/auth/register', {
      fullName: 'Carlos Ruiz',
      email: 'carlos@example.com',
      password: 'PasswordCarlos2027!'
    });
    expect(regCarlos.status).toBe(201);
    const carlosHeaders = { headers: { Cookie: cookiePair(extractSessionCookie(regCarlos.headers)) } };

    // Ana crea una búsqueda laboral y consulta su perfil y mentor
    const watchAna = await POST(
      '/api/Watches',
      {
        name: 'Búsqueda privada Ana',
        type: 'JOB',
        query: 'Analista de Datos',
        category: 'JOB_DATA_AI',
        frequency: 'DAILY'
      },
      anaHeaders
    );
    expect(watchAna.status).toBe(201);
    const anaWatchId = watchAna.data.ID;

    const anaProfile = await POST(
      '/api/initMyProfile',
      {
        headline: 'Perfil de Ana',
        targetSector: 'JOB_SOFTWARE_DEV',
        acceptPrivacyConsent: true
      },
      anaHeaders
    );
    expect(anaProfile.status).toBe(200);
    expect(anaProfile.data.profile.headline).toBe('Perfil de Ana');

    const anaDashboard = await GET('/api/myMentorDashboard()', anaHeaders);
    expect(anaDashboard.status).toBe(200);
    expect(anaDashboard.data.progress.activeWatchCount).toBe(1);

    // Carlos NO ve la búsqueda de Ana ni su perfil ni sus datos de mentor
    const carlosList = await GET('/api/Watches', carlosHeaders);
    expect(carlosList.status).toBe(200);
    expect(carlosList.data.value).toHaveLength(0);

    try {
      await GET(`/api/Watches(${anaWatchId})`, carlosHeaders);
      throw new Error('Carlos no debería acceder al Watch de Ana');
    } catch (e) {
      expect([403, 404]).toContain(e.response.status);
    }

    const carlosProfile = await GET('/api/myProfile()', carlosHeaders);
    expect(carlosProfile.status).toBe(200);
    expect(carlosProfile.data.exists).toBe(false);

    const carlosDashboard = await GET('/api/myMentorDashboard()', carlosHeaders);
    expect(carlosDashboard.status).toBe(200);
    expect(carlosDashboard.data.progress.activeWatchCount).toBe(0);

    // Logout de Ana -> /auth/me devuelve authenticated=false
    const logoutAna = await POST('/auth/logout', {}, anaHeaders);
    expect(logoutAna.status).toBe(200);
    const expiredCookie = extractSessionCookie(logoutAna.headers);
    expect(expiredCookie).toMatch(/Max-Age=0/i);

    const afterLogoutMe = await GET('/auth/me', { headers: { Cookie: cookiePair(expiredCookie) } });
    expect(afterLogoutMe.data.authenticated).toBe(false);

    try {
      await GET('/api/Watches', { headers: { Cookie: cookiePair(expiredCookie) } });
      throw new Error('Se esperaba 401 tras logout');
    } catch (e) {
      expect(e.response.status).toBe(401);
    }
  });
});
