/**
 * Bootstrap del servidor CAP.
 *
 * - Reescribe rutas relativas `<app>/api/...` en desarrollo local (`cds watch`)
 *   para que el mismo `uri: "api/"` funcione tanto en SAP BTP AppRouter como en local.
 * - Arranca el scheduler de monitoreo una vez que los servicios están servidos
 *   y lo detiene al apagar el servidor.
 */
const cds = require('@sap/cds');
const scheduler = require('./monitoring/scheduler');

cds.on('bootstrap', (app) => {
  app.use((req, _res, next) => {
    const match = /^\/watches\/webapp(\/api(?:\/.*)?)$/.exec(req.url);
    if (match) req.url = match[1];
    next();
  });
});

cds.on('served', () => scheduler.start());
cds.on('shutdown', () => scheduler.stop());

module.exports = cds.server;
