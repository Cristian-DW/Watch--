/**
 * Módulo de métricas puras de evaluación experimental para WATCH (Iteración 4.1).
 *
 * Implementa las métricas especificadas en `docs/evaluation/protocol.md`:
 *  - Recuperación de información: Precision@K, Recall@K, F1@K, DCG@K, nDCG@K
 *    (Järvelin & Kekäläinen, 2002; Manning et al., 2008).
 *  - Pruebas estadísticas no paramétricas: Wilcoxon pareado bilateral (exacto para
 *    n <= 20 enumerando 2^n asignaciones de signo) + ajuste Holm-Bonferroni
 *    (Wilcoxon, 1945; Holm, 1979).
 *  - Acuerdo inter-evaluador: Kappa de Cohen con interpretación de Landis y Koch (1977)
 *    (Cohen, 1960).
 *  - Clasificación binaria (PI2): Precision, Recall, F1, Accuracy y FPR.
 */

function mean(values = []) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!nums.length) return 0;
  return nums.reduce((acc, v) => acc + v, 0) / nums.length;
}

function median(values = []) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return 0;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 0 ? (nums[mid - 1] + nums[mid]) / 2 : nums[mid];
}

function percentile(values = [], p = 50) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return 0;
  const pct = Math.max(0, Math.min(100, Number(p) || 0)) / 100;
  const idx = (nums.length - 1) * pct;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return nums[lo];
  return nums[lo] + (nums[hi] - nums[lo]) * (idx - lo);
}

function getRel(relevanceMap, id) {
  if (!relevanceMap) return 0;
  if (relevanceMap instanceof Map) return Number(relevanceMap.get(id) ?? 0);
  return Number(relevanceMap[id] ?? 0);
}

function getAllRelevantCount(relevanceMap, minRel = 1) {
  if (!relevanceMap) return 0;
  const entries = relevanceMap instanceof Map
    ? [...relevanceMap.values()]
    : Object.values(relevanceMap);
  return entries.filter((v) => Number(v) >= minRel).length;
}

function precisionAtK(rankedIds = [], relevanceMap = {}, k = 10, minRel = 1) {
  const cutoff = Math.max(1, Number(k) || 10);
  const top = rankedIds.slice(0, cutoff);
  if (!top.length) return 0;
  const hits = top.filter((id) => getRel(relevanceMap, id) >= minRel).length;
  return hits / cutoff;
}

function recallAtK(rankedIds = [], relevanceMap = {}, k = 10, minRel = 1) {
  const totalRelevant = getAllRelevantCount(relevanceMap, minRel);
  if (totalRelevant === 0) return 0;
  const cutoff = Math.max(1, Number(k) || 10);
  const hits = rankedIds.slice(0, cutoff).filter((id) => getRel(relevanceMap, id) >= minRel).length;
  return hits / totalRelevant;
}

function f1AtK(rankedIds = [], relevanceMap = {}, k = 10, minRel = 1) {
  const p = precisionAtK(rankedIds, relevanceMap, k, minRel);
  const r = recallAtK(rankedIds, relevanceMap, k, minRel);
  if (p + r === 0) return 0;
  return (2 * p * r) / (p + r);
}

function dcgAtK(rankedIds = [], relevanceMap = {}, k = 10) {
  const cutoff = Math.max(1, Number(k) || 10);
  const top = rankedIds.slice(0, cutoff);
  let sum = 0;
  for (let i = 0; i < top.length; i++) {
    const rel = Math.max(0, getRel(relevanceMap, top[i]));
    sum += (Math.pow(2, rel) - 1) / Math.log2(i + 2);
  }
  return sum;
}

function ndcgAtK(rankedIds = [], relevanceMap = {}, k = 10) {
  const cutoff = Math.max(1, Number(k) || 10);
  const idealRels = (relevanceMap instanceof Map
    ? [...relevanceMap.values()]
    : Object.values(relevanceMap || {}))
    .map((v) => Math.max(0, Number(v) || 0))
    .filter((v) => v > 0)
    .sort((a, b) => b - a)
    .slice(0, cutoff);

  let idcg = 0;
  for (let i = 0; i < idealRels.length; i++) {
    idcg += (Math.pow(2, idealRels[i]) - 1) / Math.log2(i + 2);
  }
  if (idcg === 0) return 0;
  return dcgAtK(rankedIds, relevanceMap, cutoff) / idcg;
}

/**
 * Función de distribución acumulada normal estándar (aproximación de Abramowitz & Stegun).
 */
function normalCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp(-0.5 * z * z);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

/**
 * Prueba de rangos con signo de Wilcoxon pareada a dos colas (Wilcoxon, 1945).
 * Usa distribución exacta enumerando 2^n asignaciones de signo cuando n <= 20
 * (maneja empates con exactitud) y aproximación normal para n > 20.
 */
function wilcoxonSignedRank(sampleA = [], sampleB = []) {
  if (sampleA.length !== sampleB.length) {
    throw new Error('Las muestras pareadas deben tener la misma longitud.');
  }

  const allDiffs = sampleA.map((a, i) => Number(a) - Number(sampleB[i]));
  const nonZero = allDiffs
    .filter((d) => Math.abs(d) > 1e-12)
    .map((d) => ({ d, abs: Math.abs(d), rank: 0 }));

  const n = nonZero.length;
  const meanDiff = mean(allDiffs);
  const medianDiff = median(allDiffs);

  if (n === 0) {
    return {
      n: 0,
      wPlus: 0,
      wMinus: 0,
      W: 0,
      z: 0,
      effectSizeR: 0,
      pValue: 1,
      method: 'EXACT_ALL_ZERO',
      meanDiff,
      medianDiff
    };
  }

  nonZero.sort((a, b) => a.abs - b.abs);

  const tieGroups = [];
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && Math.abs(nonZero[j + 1].abs - nonZero[i].abs) <= 1e-12) {
      j++;
    }
    const avgRank = (i + 1 + j + 1) / 2;
    for (let k = i; k <= j; k++) {
      nonZero[k].rank = avgRank;
    }
    const groupSize = j - i + 1;
    if (groupSize > 1) tieGroups.push(groupSize);
    i = j + 1;
  }

  let wPlus = 0;
  let wMinus = 0;
  for (const item of nonZero) {
    if (item.d > 0) wPlus += item.rank;
    else wMinus += item.rank;
  }
  const W = Math.min(wPlus, wMinus);

  const totalRankSum = (n * (n + 1)) / 2;
  const expectedW = totalRankSum / 2;
  const tieCorr = tieGroups.reduce((acc, t) => acc + (t * t * t - t), 0);
  const variance = (n * (n + 1) * (2 * n + 1) - tieCorr / 2) / 24;
  const sd = Math.sqrt(Math.max(variance, 1e-12));
  const rawZ = Math.abs(wPlus - expectedW) / sd;
  const zSigned = (wPlus - expectedW) / sd;
  const effectSizeR = rawZ / Math.sqrt(n);

  let pValue = 1;
  let method = 'NORMAL_APPROX';

  if (n <= 20) {
    method = 'EXACT';
    const ranks = nonZero.map((x) => x.rank);
    const totalPerms = 1 << n;
    let extreme = 0;
    const obsDist = Math.abs(wPlus - expectedW);

    for (let mask = 0; mask < totalPerms; mask++) {
      let sPlus = 0;
      for (let b = 0; b < n; b++) {
        if ((mask & (1 << b)) !== 0) sPlus += ranks[b];
      }
      if (Math.abs(sPlus - expectedW) >= obsDist - 1e-9) {
        extreme++;
      }
    }
    pValue = Math.min(1, extreme / totalPerms);
  } else {
    const absCont = Math.max(0, Math.abs(wPlus - expectedW) - 0.5) / sd;
    pValue = Math.min(1, 2 * (1 - normalCdf(absCont)));
  }

  return {
    n,
    wPlus: Number(wPlus.toFixed(4)),
    wMinus: Number(wMinus.toFixed(4)),
    W: Number(W.toFixed(4)),
    z: Number(zSigned.toFixed(4)),
    effectSizeR: Number(effectSizeR.toFixed(4)),
    pValue: Number(pValue.toFixed(6)),
    method,
    meanDiff: Number(meanDiff.toFixed(6)),
    medianDiff: Number(medianDiff.toFixed(6))
  };
}

/**
 * Ajuste paso a paso descendente de Holm-Bonferroni para comparaciones múltiples (Holm, 1979).
 */
function holmBonferroni(comparisons = [], alpha = 0.05) {
  const m = comparisons.length;
  if (m === 0) return [];

  const indexed = comparisons.map((c, idx) => ({
    ...c,
    _idx: idx,
    pValue: Math.max(0, Math.min(1, Number(c.pValue ?? 1)))
  }));
  indexed.sort((a, b) => a.pValue - b.pValue);

  let runningMax = 0;
  for (let i = 0; i < m; i++) {
    const adjusted = Math.min(1, (m - i) * indexed[i].pValue);
    runningMax = Math.max(runningMax, adjusted);
    indexed[i].pAdjusted = Number(runningMax.toFixed(6));
    indexed[i].significant = indexed[i].pAdjusted < alpha;
    indexed[i].alpha = alpha;
  }

  indexed.sort((a, b) => a._idx - b._idx);
  return indexed.map(({ _idx, ...rest }) => rest);
}

function interpretKappa(kappa) {
  if (kappa < 0) return 'Pobre (< 0.00)';
  if (kappa <= 0.20) return 'Leve (0.00–0.20)';
  if (kappa <= 0.40) return 'Aceptable (0.21–0.40)';
  if (kappa <= 0.60) return 'Moderado (0.41–0.60)';
  if (kappa <= 0.80) return 'Sustancial (0.61–0.80)';
  return 'Casi perfecto (0.81–1.00)';
}

/**
 * Coeficiente Kappa de Cohen para acuerdo inter-evaluador (Cohen, 1960; Landis & Koch, 1977).
 */
function cohensKappa(ratingsA = [], ratingsB = []) {
  if (ratingsA.length !== ratingsB.length) {
    throw new Error('Los arreglos de anotaciones deben tener la misma longitud.');
  }
  const n = ratingsA.length;
  if (n === 0) {
    return { n: 0, observedAgreement: 0, expectedAgreement: 0, kappa: 0, interpretation: 'Sin datos' };
  }

  const countA = new Map();
  const countB = new Map();
  const categories = new Set();
  let agree = 0;

  for (let i = 0; i < n; i++) {
    const a = String(ratingsA[i]);
    const b = String(ratingsB[i]);
    categories.add(a);
    categories.add(b);
    countA.set(a, (countA.get(a) || 0) + 1);
    countB.set(b, (countB.get(b) || 0) + 1);
    if (a === b) agree++;
  }

  const po = agree / n;
  let pe = 0;
  for (const cat of categories) {
    pe += ((countA.get(cat) || 0) / n) * ((countB.get(cat) || 0) / n);
  }

  const kappa = Math.abs(1 - pe) < 1e-12 ? (po === 1 ? 1 : 0) : (po - pe) / (1 - pe);
  return {
    n,
    observedAgreement: Number(po.toFixed(4)),
    expectedAgreement: Number(pe.toFixed(4)),
    kappa: Number(kappa.toFixed(4)),
    interpretation: interpretKappa(kappa)
  };
}

/**
 * Métricas estándar de clasificación binaria para consolidación PI2.
 */
function classificationMetrics(tp = 0, fp = 0, fn = 0, tn = 0) {
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const total = tp + fp + fn + tn;
  const accuracy = total > 0 ? (tp + tn) / total : 0;
  const falsePositiveRate = fp + tn > 0 ? fp / (fp + tn) : 0;

  return {
    tp,
    fp,
    fn,
    tn,
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1: Number(f1.toFixed(4)),
    accuracy: Number(accuracy.toFixed(4)),
    falsePositiveRate: Number(falsePositiveRate.toFixed(4))
  };
}

module.exports = {
  mean,
  median,
  percentile,
  precisionAtK,
  recallAtK,
  f1AtK,
  dcgAtK,
  ndcgAtK,
  wilcoxonSignedRank,
  holmBonferroni,
  cohensKappa,
  interpretKappa,
  classificationMetrics
};
