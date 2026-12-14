/**
 * Capa de embeddings semánticos con respaldo TF-IDF y caché de dos niveles (Iteración 3.3).
 *
 * Implementa ADR-004 §2.1 y §4:
 *  - Proveedor ONNX local (`@huggingface/transformers` + `Xenova/paraphrase-multilingual-MiniLM-L12-v2`,
 *    cuantizado y con carga diferida lazy singleton vía `import()` dinámico).
 *  - Respaldo determinista `TFIDF_FALLBACK` (unigramas + bigramas ES/EN, TF sublinear, coseno L2)
 *    cuando `EMBEDDINGS_PROVIDER=tfidf`, en perfil `[test]`, o ante fallo/límite RSS en SAP BTP Trial.
 *  - Caché de dos niveles: LRU acotada en memoria (máx. 500 vectores) + persistencia en `EmbeddingCache`
 *    (SQLite en desarrollo / SAP HANA Cloud en producción).
 */
const crypto = require('crypto');
const cds = require('@sap/cds');
const { getConfig } = require('../monitoring/config');

const LOG = cds.log('watch-embeddings');

const DEFAULT_ONNX_MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const DEFAULT_TFIDF_MODEL_ID = 'tfidf-sublinear-bigram';
const DEFAULT_LRU_MAX = 500;
const MAX_INPUT_CHARS = 2000;

const memoryCache = new Map();
const pipelinePromises = new Map();

const BILINGUAL_STOPWORDS = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'en', 'y', 'o', 'para', 'por', 'con', 'un', 'una', 'unos', 'unas',
  'al', 'se', 'su', 'sus', 'es', 'son', 'como', 'mas', 'pero', 'que', 'sin', 'sobre', 'entre', 'hacia',
  'the', 'of', 'and', 'or', 'for', 'in', 'a', 'an', 'with', 'to', 'on', 'at', 'by', 'from', 'is', 'are',
  'as', 'be', 'this', 'that', 'these', 'those', 'will', 'you', 'we', 'our', 'your', 'their'
]);

function getEmbeddingConfig() {
  const cfg = (getConfig && getConfig().embeddings) || {};
  const rawProvider = String(process.env.EMBEDDINGS_PROVIDER || cfg.provider || 'auto').trim().toLowerCase();
  const provider = ['auto', 'onnx', 'tfidf'].includes(rawProvider) ? rawProvider : 'auto';
  const modelId = cfg.modelId || DEFAULT_ONNX_MODEL;
  const lruMaxEntries = Number(cfg.lruMaxEntries) > 0 ? Number(cfg.lruMaxEntries) : DEFAULT_LRU_MAX;
  const maxRssMb = Number(process.env.EMBEDDINGS_MAX_RSS_MB)
    || Number(cfg.maxRssMb)
    || (process.env.VCAP_APPLICATION ? 220 : 2048);

  return { provider, modelId, lruMaxEntries, maxRssMb };
}

function normalizeTextForEmbedding(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_INPUT_CHARS);
}

function computeContentHash(text) {
  const norm = normalizeTextForEmbedding(text);
  return crypto.createHash('sha256').update(norm).digest('hex');
}

// ── Caché Nivel 1 (LRU en memoria) ────────────────────────

function lruKey(contentHash, modelId) {
  return `${modelId}::${contentHash}`;
}

function getFromMemoryCache(contentHash, modelId) {
  const k = lruKey(contentHash, modelId);
  if (!memoryCache.has(k)) return null;
  const entry = memoryCache.get(k);
  memoryCache.delete(k);
  memoryCache.set(k, entry);
  return entry;
}

function setInMemoryCache(contentHash, modelId, vector, maxEntries = DEFAULT_LRU_MAX) {
  const k = lruKey(contentHash, modelId);
  if (memoryCache.has(k)) memoryCache.delete(k);
  while (memoryCache.size >= maxEntries) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryCache.delete(oldestKey);
  }
  memoryCache.set(k, {
    vector,
    dimensions: vector.length,
    updatedAt: new Date().toISOString()
  });
}

function clearMemoryCache() {
  memoryCache.clear();
}

function getCacheStats() {
  return { memoryEntries: memoryCache.size };
}

// ── Caché Nivel 2 (`EmbeddingCache` en SQLite/HANA) ───────

function getEmbeddingCacheEntity() {
  try {
    const entities = cds.entities && cds.entities('watch');
    if (entities && entities.EmbeddingCache && cds.db) {
      return entities.EmbeddingCache;
    }
  } catch {
    return null;
  }
  return null;
}

async function readDbCache(contentHash, modelId) {
  const EmbeddingCache = getEmbeddingCacheEntity();
  if (!EmbeddingCache) return null;
  try {
    const row = await SELECT.one.from(EmbeddingCache)
      .columns('dimensions', 'vectorJson', 'updatedAt')
      .where({ contentHash, modelId });
    if (!row || !row.vectorJson) return null;
    const vector = JSON.parse(row.vectorJson);
    if (!Array.isArray(vector) || !vector.length) return null;
    return { vector, dimensions: row.dimensions || vector.length };
  } catch (err) {
    LOG.debug('No fue posible leer EmbeddingCache:', err.message);
    return null;
  }
}

async function writeDbCache(contentHash, modelId, vector) {
  const EmbeddingCache = getEmbeddingCacheEntity();
  if (!EmbeddingCache || !Array.isArray(vector) || !vector.length) return;
  const entry = {
    contentHash,
    modelId: String(modelId).slice(0, 120),
    dimensions: vector.length,
    vectorJson: JSON.stringify(vector),
    updatedAt: new Date().toISOString()
  };
  try {
    if (typeof UPSERT !== 'undefined') {
      await UPSERT.into(EmbeddingCache).entries(entry);
    } else {
      const updated = await UPDATE(EmbeddingCache).set({
        dimensions: entry.dimensions,
        vectorJson: entry.vectorJson,
        updatedAt: entry.updatedAt
      }).where({ contentHash, modelId: entry.modelId });
      if (!updated) await INSERT.into(EmbeddingCache).entries(entry);
    }
  } catch (err) {
    LOG.debug('No fue posible persistir en EmbeddingCache:', err.message);
  }
}

// ── Proveedor ONNX local (Transformers.js lazy singleton) ─

async function loadOnnxPipeline(modelId, maxRssMb) {
  const rssMb = process.memoryUsage().rss / (1024 * 1024);
  if (maxRssMb && rssMb > maxRssMb) {
    throw new Error(`Memoria RSS (${Math.round(rssMb)} MB) supera el límite configurado (${maxRssMb} MB) para ONNX.`);
  }

  if (!pipelinePromises.has(modelId)) {
    const promise = (async () => {
      const { pipeline } = await import('@huggingface/transformers');
      try {
        return await pipeline('feature-extraction', modelId, { dtype: 'q8' });
      } catch {
        return await pipeline('feature-extraction', modelId, { quantized: true });
      }
    })();
    pipelinePromises.set(modelId, promise);
  }

  try {
    return await pipelinePromises.get(modelId);
  } catch (err) {
    pipelinePromises.delete(modelId);
    throw err;
  }
}

async function computeOnnxVector(normalizedText, modelId, maxRssMb) {
  const extractor = await loadOnnxPipeline(modelId, maxRssMb);
  const output = await extractor(normalizedText, { pooling: 'mean', normalize: true });
  return Array.from(output.data, (v) => Number(Number(v).toFixed(6)));
}

// ── Vectorizador determinista TF-IDF ES/EN ────────────────

function tokenizeTfIdf(text) {
  const cleanTokens = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9+#]+/)
    .filter((t) => t && t.length >= 2 && !BILINGUAL_STOPWORDS.has(t));

  const features = [...cleanTokens];
  for (let i = 0; i < cleanTokens.length - 1; i++) {
    features.push(`${cleanTokens[i]}_${cleanTokens[i + 1]}`);
  }
  return features;
}

function buildTermFreqMap(tokens) {
  const counts = new Map();
  for (const tok of tokens) {
    counts.set(tok, (counts.get(tok) || 0) + 1);
  }
  return counts;
}

function computeTfIdfSimilarities(queryText, docTexts = []) {
  const queryNorm = normalizeTextForEmbedding(queryText);
  if (!queryNorm || !docTexts.length) {
    return docTexts.map(() => 0);
  }

  const allDocsTokens = [tokenizeTfIdf(queryNorm), ...docTexts.map((d) => tokenizeTfIdf(normalizeTextForEmbedding(d)))];
  const queryTerms = allDocsTokens[0];
  if (!queryTerms.length) {
    return docTexts.map(() => 0);
  }

  const totalDocs = allDocsTokens.length;
  const df = new Map();
  const tfMaps = allDocsTokens.map((tokens) => {
    const tfMap = buildTermFreqMap(tokens);
    for (const term of tfMap.keys()) {
      df.set(term, (df.get(term) || 0) + 1);
    }
    return tfMap;
  });

  const toVector = (tfMap) => {
    const vec = new Map();
    let normSq = 0;
    for (const [term, count] of tfMap.entries()) {
      const idf = Math.log((totalDocs + 1) / ((df.get(term) || 0) + 1)) + 1;
      const weight = (1 + Math.log(count)) * idf;
      vec.set(term, weight);
      normSq += weight * weight;
    }
    return { vec, norm: Math.sqrt(normSq) };
  };

  const qVec = toVector(tfMaps[0]);
  if (qVec.norm === 0) return docTexts.map(() => 0);

  return tfMaps.slice(1).map((docMap) => {
    const dVec = toVector(docMap);
    if (dVec.norm === 0) return 0;
    let dot = 0;
    for (const [term, qw] of qVec.vec.entries()) {
      const dw = dVec.vec.get(term);
      if (dw) dot += qw * dw;
    }
    const sim = dot / (qVec.norm * dVec.norm);
    return Math.max(0, Math.min(1, Number(sim.toFixed(6))));
  });
}

// ── Similitud coseno & API pública ────────────────────────

function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || !vecA.length || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (normA === 0 || normB === 0) return 0;
  const sim = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.max(0, Math.min(1, Number(sim.toFixed(6))));
}

/**
 * Obtiene o calcula el embedding denso de un texto usando caché de 2 niveles
 * (LRU memoria + `EmbeddingCache` DB). Si ONNX no está disponible y `strict !== true`,
 * lanza error controlado o devuelve respaldo TF-IDF en `computeSemanticSimilarities`.
 */
async function embedText(text, options = {}) {
  const cfg = getEmbeddingConfig();
  const customEmbedder = options.customEmbedder || null;
  const modelId = options.modelId || (customEmbedder && customEmbedder.modelId) || cfg.modelId;
  const useDbCache = options.useDbCache !== false;
  const provider = (options.provider || cfg.provider || 'auto').toLowerCase();
  const normalized = normalizeTextForEmbedding(text);

  if (!normalized) {
    return {
      vector: null,
      dimensions: 0,
      providerUsed: 'NONE',
      modelId,
      cacheHit: 'EMPTY',
      fallbackReason: null
    };
  }

  if (provider === 'tfidf' && !customEmbedder) {
    return {
      vector: null,
      dimensions: 0,
      providerUsed: 'TFIDF_FALLBACK',
      modelId: DEFAULT_TFIDF_MODEL_ID,
      cacheHit: 'SKIPPED',
      fallbackReason: 'EMBEDDINGS_PROVIDER=tfidf configurado.'
    };
  }

  const contentHash = computeContentHash(normalized);

  // Nivel 1: LRU en memoria
  const memHit = getFromMemoryCache(contentHash, modelId);
  if (memHit) {
    return {
      vector: memHit.vector,
      dimensions: memHit.dimensions,
      providerUsed: 'ONNX_MINILM',
      modelId,
      cacheHit: 'MEMORY',
      fallbackReason: null
    };
  }

  // Nivel 2: EmbeddingCache en SQLite/HANA
  if (useDbCache) {
    const dbHit = await readDbCache(contentHash, modelId);
    if (dbHit) {
      setInMemoryCache(contentHash, modelId, dbHit.vector, cfg.lruMaxEntries);
      return {
        vector: dbHit.vector,
        dimensions: dbHit.dimensions,
        providerUsed: 'ONNX_MINILM',
        modelId,
        cacheHit: 'DB',
        fallbackReason: null
      };
    }
  }

  // Cómputo vectorial (customEmbedder o ONNX local)
  try {
    const vector = customEmbedder
      ? Array.from(await customEmbedder(normalized, { modelId }))
      : await computeOnnxVector(normalized, modelId, cfg.maxRssMb);

    setInMemoryCache(contentHash, modelId, vector, cfg.lruMaxEntries);
    if (useDbCache) {
      await writeDbCache(contentHash, modelId, vector);
    }

    return {
      vector,
      dimensions: vector.length,
      providerUsed: 'ONNX_MINILM',
      modelId,
      cacheHit: 'MISS',
      fallbackReason: null
    };
  } catch (err) {
    if (options.strict) throw err;
    LOG.warn('Fallback a TF-IDF por indisponibilidad de embeddings ONNX:', err.message);
    return {
      vector: null,
      dimensions: 0,
      providerUsed: 'TFIDF_FALLBACK',
      modelId: DEFAULT_TFIDF_MODEL_ID,
      cacheHit: 'FALLBACK',
      fallbackReason: err.message
    };
  }
}

/**
 * Calcula similitudes coseno normalizadas en [0, 1] entre `queryText` y `docTexts`.
 * Soporta `mode = 'HYBRID_TFIDF'` (TF-IDF explícito) y `mode = 'HYBRID'` (ONNX con
 * fallback automático transparente a `TFIDF_FALLBACK`).
 */
async function computeSemanticSimilarities(queryText, docTexts = [], options = {}) {
  if (!Array.isArray(docTexts) || !docTexts.length) {
    return {
      scores: [],
      backend: options.mode === 'HYBRID_TFIDF' ? 'TFIDF' : 'ONNX_MINILM',
      modelId: options.mode === 'HYBRID_TFIDF' ? DEFAULT_TFIDF_MODEL_ID : (options.modelId || DEFAULT_ONNX_MODEL),
      cacheHits: { memory: 0, db: 0, miss: 0 },
      fallbackReason: null
    };
  }

  const mode = options.mode || 'HYBRID';
  const cfg = getEmbeddingConfig();
  const effectiveProvider = (options.provider || cfg.provider || 'auto').toLowerCase();

  if (mode === 'HYBRID_TFIDF') {
    return {
      scores: computeTfIdfSimilarities(queryText, docTexts),
      backend: 'TFIDF',
      modelId: DEFAULT_TFIDF_MODEL_ID,
      cacheHits: { memory: 0, db: 0, miss: 0 },
      fallbackReason: null
    };
  }

  if (effectiveProvider === 'tfidf' && !options.customEmbedder) {
    return {
      scores: computeTfIdfSimilarities(queryText, docTexts),
      backend: 'TFIDF_FALLBACK',
      modelId: DEFAULT_TFIDF_MODEL_ID,
      cacheHits: { memory: 0, db: 0, miss: 0 },
      fallbackReason: 'EMBEDDINGS_PROVIDER=tfidf activo (respaldo determinista).'
    };
  }

  const cacheHits = { memory: 0, db: 0, miss: 0 };
  const recordHit = (cacheHit) => {
    if (cacheHit === 'MEMORY') cacheHits.memory++;
    else if (cacheHit === 'DB') cacheHits.db++;
    else if (cacheHit === 'MISS') cacheHits.miss++;
  };

  const qRes = await embedText(queryText, {
    ...options,
    provider: effectiveProvider
  });
  recordHit(qRes.cacheHit);

  if (!qRes.vector) {
    return {
      scores: computeTfIdfSimilarities(queryText, docTexts),
      backend: 'TFIDF_FALLBACK',
      modelId: DEFAULT_TFIDF_MODEL_ID,
      cacheHits,
      fallbackReason: qRes.fallbackReason || 'Texto de consulta vacío o ONNX no disponible.'
    };
  }

  const scores = [];
  for (const doc of docTexts) {
    const dRes = await embedText(doc, {
      ...options,
      provider: effectiveProvider
    });
    recordHit(dRes.cacheHit);
    if (!dRes.vector) {
      return {
        scores: computeTfIdfSimilarities(queryText, docTexts),
        backend: 'TFIDF_FALLBACK',
        modelId: DEFAULT_TFIDF_MODEL_ID,
        cacheHits,
        fallbackReason: dRes.fallbackReason || 'Fallo al vectorizar documento con ONNX.'
      };
    }
    scores.push(cosineSimilarity(qRes.vector, dRes.vector));
  }

  return {
    scores,
    backend: 'ONNX_MINILM',
    modelId: qRes.modelId,
    cacheHits,
    fallbackReason: null
  };
}

module.exports = {
  DEFAULT_ONNX_MODEL,
  DEFAULT_TFIDF_MODEL_ID,
  DEFAULT_LRU_MAX,
  getEmbeddingConfig,
  normalizeTextForEmbedding,
  computeContentHash,
  cosineSimilarity,
  computeTfIdfSimilarities,
  embedText,
  computeSemanticSimilarities,
  clearMemoryCache,
  getCacheStats
};
