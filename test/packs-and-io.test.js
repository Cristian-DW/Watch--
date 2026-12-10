/**
 * Pruebas de integración para Starter Packs de empleabilidad, catálogo multisectorial,
 * aislamiento legacy de productos y Exportación/Importación de alertas laborales.
 */
const cds = require('@sap/cds');
const path = require('path');

const PROJECT_ROOT = path.join(__dirname, '..');

describe('WatchService — Empleabilidad, Starter Packs & Export/Import', () => {

  const { GET, POST } = cds.test(PROJECT_ROOT);

  it('lista exclusivamente Starter Packs de empleabilidad cubriendo los 5 sectores piloto', async () => {
    const { status, data } = await GET('/api/starterPacks()');
    expect(status).toBe(200);
    expect(data.value.length).toBe(6);
    expect(data.value.every((p) => p.kind === 'JOB')).toBe(true);

    const ids = data.value.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([
      'pack-sap-btp',
      'pack-cloud-ai-jobs',
      'pack-business-finance',
      'pack-marketing-sales',
      'pack-operations-logistics',
      'pack-education-health'
    ]));
    expect(ids).not.toContain('pack-sneakers-cop');
    expect(ids).not.toContain('pack-tech-hunter');
  });

  it('expone categorías multisectoriales de empleabilidad y oculta categorías legacy por defecto', async () => {
    const { status, data } = await GET('/api/categories(type=\'\')');
    expect(status).toBe(200);
    const codes = data.value.map((c) => c.code);
    expect(codes).toEqual(expect.arrayContaining([
      'JOB_SOFTWARE_DEV',
      'JOB_SAP_ERP',
      'JOB_BUSINESS_FINANCE',
      'JOB_MARKETING_SALES',
      'JOB_OPERATIONS_LOGISTICS',
      'JOB_EDUCATION_LEGAL',
      'JOB_HEALTH_SCIENCE'
    ]));
    expect(codes.some((c) => c.startsWith('PROD_'))).toBe(false);
  });

  it('sugiere roles multisectoriales de empleabilidad por defecto sin mezclar productos', async () => {
    const { status, data } = await GET('/api/suggest(term=\'financiero\',type=\'\',category=\'\')');
    expect(status).toBe(200);
    expect(data.value.length).toBeGreaterThan(0);
    expect(data.value.every((s) => s.type === 'JOB')).toBe(true);
    expect(data.value[0].category).toBe('JOB_BUSINESS_FINANCE');
  });

  it('mantiene aislados y deshabilitados por defecto los proveedores legacy de productos', async () => {
    const { status, data } = await GET('/api/providers()');
    expect(status).toBe(200);
    const byName = Object.fromEntries(data.value.map((p) => [p.name, p]));
    for (const legacyName of ['mercadolibre', 'serpapi-google-shopping', 'mock-shop']) {
      expect(byName[legacyName]).toBeDefined();
      expect(byName[legacyName].enabled).toBe(false);
      expect(byName[legacyName].reason).toMatch(/legacy/i);
    }
  });

  it('instala un Starter Pack de empleabilidad y evita duplicados en instalaciones repetidas', async () => {
    const { status: s1, data: first } = await POST('/api/installPack', { packId: 'pack-business-finance' });
    expect(s1).toBe(200);
    expect(first).toMatchObject({ created: 2, skipped: 0, errors: [] });

    const { status: s2, data: second } = await POST('/api/installPack', { packId: 'pack-business-finance' });
    expect(s2).toBe(200);
    expect(second).toMatchObject({ created: 0, skipped: 2, errors: [] });
  });

  it('devuelve 404 al intentar instalar un Starter Pack inexistente o legacy aislado', async () => {
    await expect(POST('/api/installPack', { packId: 'pack-no-existe' }))
      .rejects.toMatchObject({ response: { status: 404 } });
    await expect(POST('/api/installPack', { packId: 'pack-sneakers-cop' }))
      .rejects.toMatchObject({ response: { status: 404 } });
  });

  it('exporta alertas laborales en formato portable y las importa omitiendo duplicados y reportando errores', async () => {
    const { status: expStatus, data: expData } = await GET('/api/exportWatches()');
    expect(expStatus).toBe(200);
    const fin = expData.value.find((w) => w.name === 'Analista Financiero Senior (FP&A / Power BI)');
    expect(fin).toBeDefined();
    expect(fin.type).toBe('JOB');
    expect(fin.category).toBe('JOB_BUSINESS_FINANCE');

    const { status: impStatus, data: imp } = await POST('/api/importWatches', {
      items: [
        { name: 'Analista Financiero Senior (FP&A / Power BI)', type: 'JOB', query: 'Analista Financiero' }, // duplicado
        { name: 'Coordinador Supply Chain', location: 'Remote' },                                             // válido (default JOB, infiere JOB_OPERATIONS_LOGISTICS)
        { name: '', type: 'JOB' },                                                                            // inválido: sin nombre
        { name: 'URL Mala', type: 'PRICE', url: 'ftp://bad' }                                                 // inválido: URL mala
      ]
    });

    expect(impStatus).toBe(200);
    expect(imp.created).toBe(1);
    expect(imp.skipped).toBe(1);
    expect(imp.errors).toHaveLength(2);

    const { data: listData } = await GET('/api/Watches?$filter=name eq \'Coordinador Supply Chain\'');
    expect(listData.value).toHaveLength(1);
    expect(listData.value[0].type).toBe('JOB');
    expect(listData.value[0].category).toBe('JOB_OPERATIONS_LOGISTICS');
    expect(listData.value[0].query).toBe('Coordinador Supply Chain');
  });

});
