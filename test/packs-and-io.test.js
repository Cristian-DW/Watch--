/**
 * Pruebas de integración para Starter Packs y Exportación/Importación de Watches.
 */
const cds = require('@sap/cds');
const path = require('path');

const PROJECT_ROOT = path.join(__dirname, '..');

describe('WatchService — Starter Packs & Export/Import', () => {

  const { GET, POST } = cds.test(PROJECT_ROOT);

  it('lista los Starter Packs curados con su conteo de watches', async () => {
    const { status, data } = await GET('/api/starterPacks()');
    expect(status).toBe(200);
    expect(data.value).toHaveLength(4);
    const sneakers = data.value.find((p) => p.id === 'pack-sneakers-cop');
    expect(sneakers).toBeDefined();
    expect(sneakers.kind).toBe('PRODUCT');
    expect(sneakers.watchCount).toBe(2);
  });

  it('instala un Starter Pack y evita duplicados en instalaciones repetidas', async () => {
    const { status: s1, data: first } = await POST('/api/installPack', { packId: 'pack-sneakers-cop' });
    expect(s1).toBe(200);
    expect(first).toMatchObject({ created: 2, skipped: 0, errors: [] });

    const { status: s2, data: second } = await POST('/api/installPack', { packId: 'pack-sneakers-cop' });
    expect(s2).toBe(200);
    expect(second).toMatchObject({ created: 0, skipped: 2, errors: [] });
  });

  it('devuelve 404 al intentar instalar un Starter Pack inexistente', async () => {
    await expect(POST('/api/installPack', { packId: 'pack-no-existe' }))
      .rejects.toMatchObject({ response: { status: 404 } });
  });

  it('exporta Watches en formato portable y los importa omitiendo duplicados y reportando errores', async () => {
    const { status: expStatus, data: expData } = await GET('/api/exportWatches()');
    expect(expStatus).toBe(200);
    const nb = expData.value.find((w) => w.name === 'Tenis New Balance 550');
    expect(nb).toBeDefined();
    expect(nb.type).toBe('PRODUCT');
    expect(nb.category).toBe('PROD_FOOTWEAR');
    expect(Number(nb.targetPrice)).toBe(450000);
    expect(nb.currency).toBe('COP');

    const { status: impStatus, data: imp } = await POST('/api/importWatches', {
      items: [
        { name: 'Tenis New Balance 550', type: 'PRODUCT', query: 'New Balance 550' }, // duplicado
        { name: 'SAP CPI Integration', type: 'JOB', location: 'Remote' },             // válido (infiere JOB_SAP_ERP)
        { name: '', type: 'PRODUCT' },                                                // inválido: sin nombre
        { name: 'URL Mala', type: 'PRICE', url: 'ftp://bad' }                         // inválido: URL mala
      ]
    });

    expect(impStatus).toBe(200);
    expect(imp.created).toBe(1);
    expect(imp.skipped).toBe(1);
    expect(imp.errors).toHaveLength(2);

    const { data: listData } = await GET('/api/Watches?$filter=name eq \'SAP CPI Integration\'');
    expect(listData.value).toHaveLength(1);
    expect(listData.value[0].category).toBe('JOB_SAP_ERP');
    expect(listData.value[0].query).toBe('SAP CPI Integration');
  });

});
