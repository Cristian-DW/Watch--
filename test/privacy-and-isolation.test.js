/**
 * Pruebas de integración para:
 *  1. Aislamiento estricto multiusuario (createdBy = req.user.id) en /api.
 *  2. Compatibilidad con scheduler.js preservando el propietario original y
 *     deduplicación segura dentro del ámbito de cada usuario.
 *  3. Filtrado de URLs genéricas de búsqueda e ingesta transparente de vacantes simuladas.
 */
const cds = require('@sap/cds');
const path = require('path');

// Habilitar autenticación mocked con dos usuarios independientes antes de iniciar CAP
cds.env.requires.auth = {
  kind: 'mocked',
  users: {
    alice: { password: 'secret', roles: ['WatchUser'] },
    bob: { password: 'secret', roles: ['WatchUser'] }
  }
};

const providers = require('../srv/monitoring/providers');
const scheduler = require('../srv/monitoring/scheduler');

const PROJECT_ROOT = path.join(__dirname, '..');

const mockFeed = { items: [] };
providers.register({
  name: 'isolation-jobs',
  kind: 'JOB',
  label: 'Isolation Test Jobs',
  async search() {
    return mockFeed.items;
  }
});

const AS_ALICE = { auth: { username: 'alice', password: 'secret' } };
const AS_BOB = { auth: { username: 'bob', password: 'secret' } };

describe('Privacidad multiusuario, scheduler y calidad de enlaces laborales', () => {

  const { GET, POST, PATCH, DELETE } = cds.test(PROJECT_ROOT);

  beforeEach(() => {
    mockFeed.items = [];
  });

  async function expectDenied(promise) {
    try {
      await promise;
      throw new Error('Se esperaba rechazo de acceso (403 o 404)');
    } catch (e) {
      expect(e.response).toBeDefined();
      expect([403, 404]).toContain(e.response.status);
    }
  }

  it('aísla alertas, vacantes, notificaciones, insights y exportación entre alice y bob', async () => {
    // Alice crea su alerta
    const { status: sA, data: watchAlice } = await POST('/api/Watches', {
      name: 'Analista Financiero FP&A',
      type: 'JOB',
      query: 'Analista Financiero',
      location: 'Colombia'
    }, AS_ALICE);
    expect(sA).toBe(201);
    expect(watchAlice.createdBy).toBe('alice');

    // Bob crea su propia alerta con la misma búsqueda
    const { status: sB, data: watchBob } = await POST('/api/Watches', {
      name: 'Analista Financiero Senior',
      type: 'JOB',
      query: 'Analista Financiero',
      location: 'Colombia'
    }, AS_BOB);
    expect(sB).toBe(201);
    expect(watchBob.createdBy).toBe('bob');

    // Bob no puede ver, leer por ID, actualizar, duplicar, ejecutar ni eliminar la alerta de Alice
    const { data: bobList } = await GET('/api/Watches', AS_BOB);
    expect(bobList.value.map((w) => w.ID)).toContain(watchBob.ID);
    expect(bobList.value.map((w) => w.ID)).not.toContain(watchAlice.ID);

    await expectDenied(GET(`/api/Watches(${watchAlice.ID})`, AS_BOB));
    await expectDenied(PATCH(`/api/Watches(${watchAlice.ID})`, { name: 'Hack' }, AS_BOB));
    await expectDenied(POST(`/api/Watches(${watchAlice.ID})/WatchService.checkNow`, {}, AS_BOB));
    await expectDenied(POST(`/api/Watches(${watchAlice.ID})/WatchService.duplicate`, {}, AS_BOB));
    await expectDenied(DELETE(`/api/Watches(${watchAlice.ID})`, AS_BOB));

    // El scheduler en segundo plano ejecuta ambos Watches preservando propietario y sin cruzar deduplicación
    mockFeed.items = [
      {
        id: 'direct-101',
        source: 'Remotive',
        title: 'Analista Financiero Senior FP&A',
        company: 'Grupo Andino',
        location: 'Bogotá, Colombia',
        remote: false,
        url: 'https://remotive.com/remote-jobs/finance/analista-financiero-101',
        publishedAt: new Date().toISOString()
      },
      {
        id: 'direct-202',
        source: 'Arbeitnow',
        title: 'Analista Financiero Senior — Costos y Presupuesto',
        company: 'Corporación Financiera Sur',
        location: 'Remoto · Colombia',
        remote: true,
        description: 'Vacante real con enlace directo para pruebas de aislamiento.',
        url: 'https://www.arbeitnow.com/jobs/companies/corporacion-sur/analista-financiero-202',
        publishedAt: new Date().toISOString()
      },
      {
        id: 'blocked-sim-303',
        source: 'Mock Forbidden',
        title: 'Analista Financiero Simulada',
        company: 'Demo Corp',
        location: 'Remoto · Colombia',
        remote: true,
        isSimulated: true,
        url: 'https://www.arbeitnow.com/jobs/companies/demo/analista-financiero-303',
        publishedAt: new Date().toISOString()
      },
      // Enlaces que DEBEN descartarse (búsqueda genérica en elempleo, homepage y sin empresa)
      {
        id: 'bad-elempleo',
        source: 'elempleo',
        title: 'Analista Financiero',
        company: 'Empresa X',
        location: 'Bogotá, Colombia',
        remote: false,
        url: 'https://www.elempleo.com/co/ofertas-empleo/?trabajo=Analista+Financiero'
      },
      {
        id: 'bad-home',
        source: 'Portal',
        title: 'Analista Financiero',
        company: 'Empresa Y',
        location: 'Bogotá, Colombia',
        remote: false,
        url: 'https://www.portalempleo.com/'
      },
      {
        id: 'bad-empty-company',
        source: 'Portal',
        title: 'Analista Financiero',
        company: '',
        location: 'Bogotá, Colombia',
        remote: false,
        url: 'https://www.portalempleo.com/vacante/99999'
      }
    ];

    const processed = await scheduler.tick();
    expect(processed).toBeGreaterThanOrEqual(2);

    // Verificar propietario preservado en alertas y notificaciones, y deduplicación aislada por usuario
    const { data: aliceDetail } = await GET(`/api/Watches(${watchAlice.ID})?$expand=jobs,notifications`, AS_ALICE);
    expect(aliceDetail.createdBy).toBe('alice');
    expect(aliceDetail.jobs).toHaveLength(2);
    expect(aliceDetail.notifications).toHaveLength(1);
    expect(aliceDetail.notifications[0].createdBy).toBe('alice');

    expect(aliceDetail.jobs.every((j) => j.url && j.isSimulated === false)).toBe(true);
    expect(aliceDetail.jobs.every((j) => j.linkStatus === 'UNVERIFIED')).toBe(true);

    const { data: bobDetail } = await GET(`/api/Watches(${watchBob.ID})?$expand=jobs,notifications`, AS_BOB);
    expect(bobDetail.createdBy).toBe('bob');
    expect(bobDetail.jobs).toHaveLength(2); // Bob también recibe sus propias vacantes (sin fuga de deduplicación)
    expect(bobDetail.notifications).toHaveLength(1);
    expect(bobDetail.notifications[0].createdBy).toBe('bob');

    // Bob no puede leer ni modificar vacantes o notificaciones de Alice
    const aliceJobId = aliceDetail.jobs[0].ID;
    const aliceNotifId = aliceDetail.notifications[0].ID;

    await expectDenied(PATCH(`/api/JobPostings(${aliceJobId})`, { applicationStatus: 'APPLIED' }, AS_BOB));
    await expectDenied(PATCH(`/api/Notifications(${aliceNotifId})`, { isRead: true }, AS_BOB));

    // markAllNotificationsRead de Bob no afecta las notificaciones sin leer de Alice
    const { data: bobReadCount } = await POST('/api/markAllNotificationsRead', {}, AS_BOB);
    expect(bobReadCount.value).toBe(1);

    const { data: aliceInsights } = await GET('/api/insights()', AS_ALICE);
    const { data: bobInsights } = await GET('/api/insights()', AS_BOB);
    expect(aliceInsights.unreadNotifications).toBe(1);
    expect(bobInsights.unreadNotifications).toBe(0);

    // exportWatches solo devuelve las alertas del propio usuario
    const { data: aliceExport } = await GET('/api/exportWatches()', AS_ALICE);
    const { data: bobExport } = await GET('/api/exportWatches()', AS_BOB);
    expect(aliceExport.value.map((w) => w.name)).toContain('Analista Financiero FP&A');
    expect(aliceExport.value.map((w) => w.name)).not.toContain('Analista Financiero Senior');
    expect(bobExport.value.map((w) => w.name)).toContain('Analista Financiero Senior');
    expect(bobExport.value.map((w) => w.name)).not.toContain('Analista Financiero FP&A');
  });

});
