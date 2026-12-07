/**
 * Pruebas unitarias y de integración para el módulo de notificaciones por email.
 */
const cds = require('@sap/cds');
const path = require('path');
const notifier = require('../srv/monitoring/notifier');

const PROJECT_ROOT = path.join(__dirname, '..');

describe('Notifier — renderizado HTML y envío SMTP', () => {

  const { POST } = cds.test(PROJECT_ROOT);

  afterEach(() => {
    notifier._setTransporter(undefined);
  });

  it('escapa HTML malicioso en renderEmail y renderiza enlaces de ofertas', () => {
    const html = notifier.renderEmail(
      { name: '<script>alert(1)</script>' },
      [{
        title: 'Super & Descuento',
        message: 'Precio "bajo" <hoy>',
        url: 'https://shop.example.com/item'
      }]
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Super &amp; Descuento');
    expect(html).toContain('https://shop.example.com/item');
  });

  it('omite el envío cuando no hay notifyEmail o no hay transporter configurado', async () => {
    notifier._setTransporter(null);
    const resNoEmail = await notifier.deliver({ ID: 'w1', name: 'Test' }, [{ ID: 'n1', title: 'T', message: 'M' }]);
    expect(resNoEmail).toBe('SKIPPED');

    const resNoTx = await notifier.deliver(
      { ID: 'w1', name: 'Test', notifyEmail: 'user@example.com' },
      [{ ID: 'n1', title: 'T', message: 'M' }]
    );
    expect(resNoTx).toBe('SKIPPED');
  });

  it('envía correo y actualiza emailStatus a SENT cuando el transporter responde OK', async () => {
    const { data: watch } = await POST('/api/Watches', {
      name: 'Email OK Watch',
      type: 'JOB',
      query: 'SAP Architect BTP',
      notifyEmail: 'alerta@example.com'
    });

    const { Notifications } = cds.entities('watch');
    const notifId = cds.utils.uuid();
    await cds.tx(() => INSERT.into(Notifications).entries({
      ID: notifId,
      watch_ID: watch.ID,
      kind: 'NEW_JOB',
      title: 'Nueva oferta SAP BTP',
      message: 'ACME · Remote',
      url: 'https://jobs.example.com/1',
      isRead: false,
      emailStatus: 'SKIPPED'
    }));

    const sendMail = jest.fn().mockResolvedValue({ messageId: 'msg-1' });
    notifier._setTransporter({ sendMail });

    const status = await notifier.deliver(watch, [{
      ID: notifId,
      title: 'Nueva oferta SAP BTP',
      message: 'ACME · Remote',
      url: 'https://jobs.example.com/1'
    }]);

    expect(status).toBe('SENT');
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].to).toBe('alerta@example.com');

    const updated = await cds.tx(() => SELECT.one.from(Notifications).where({ ID: notifId }));
    expect(updated.emailStatus).toBe('SENT');
  });

  it('marca emailStatus como FAILED sin lanzar excepción si SMTP falla', async () => {
    const { data: watch } = await POST('/api/Watches', {
      name: 'Email Fail Watch',
      type: 'JOB',
      query: 'SAP Architect BTP',
      notifyEmail: 'fail@example.com'
    });

    const { Notifications } = cds.entities('watch');
    const notifId = cds.utils.uuid();
    await cds.tx(() => INSERT.into(Notifications).entries({
      ID: notifId,
      watch_ID: watch.ID,
      kind: 'NEW_JOB',
      title: 'Alerta fallida',
      message: 'Detalle',
      isRead: false,
      emailStatus: 'SKIPPED'
    }));

    const sendMail = jest.fn().mockRejectedValue(new Error('SMTP unreachable'));
    notifier._setTransporter({ sendMail });

    const status = await notifier.deliver(watch, [{
      ID: notifId,
      title: 'Alerta fallida',
      message: 'Detalle'
    }]);

    expect(status).toBe('FAILED');
    const updated = await cds.tx(() => SELECT.one.from(Notifications).where({ ID: notifId }));
    expect(updated.emailStatus).toBe('FAILED');
  });

});
