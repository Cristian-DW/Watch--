/**
 * Evaluador de revisión por pares humanos (PI3 y acuerdo inter-evaluador Kappa de Cohen).
 *
 * Lee una plantilla `rubric-template.json` diligenciada por revisores humanos reales.
 * NUNCA simula calificaciones humanas: si los campos `score` / `reviewerLabel` son `null`,
 * reporta honestamente `PENDING_HUMAN_REVIEW`.
 */
const fs = require('fs');
const path = require('path');
const { mean, median, cohensKappa } = require('../metrics');

const RUBRIC_DIMENSIONS = [
  'pertinence',
  'technicalAccuracy',
  'actionability',
  'explainability',
  'responsibleUse'
];

function scoreHumanReview(template) {
  if (!template || typeof template !== 'object') {
    throw new Error('Plantilla de revisión humana inválida.');
  }

  const items = Array.isArray(template.items) ? template.items : [];
  const scoredByDimension = {};
  for (const dim of RUBRIC_DIMENSIONS) {
    scoredByDimension[dim] = [];
  }

  let completedItems = 0;
  for (const item of items) {
    const r = item && item.humanRatings;
    if (!r || typeof r !== 'object') continue;
    let hasAny = false;
    for (const dim of RUBRIC_DIMENSIONS) {
      const val = r[dim];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 1 && val <= 5) {
        scoredByDimension[dim].push(val);
        hasAny = true;
      }
    }
    if (hasAny) completedItems++;
  }

  // Acuerdo inter-evaluador para submuestra de doble anotación de relevancia (0/1/2)
  const doublePairs = Array.isArray(template.doubleAnnotationSample) ? template.doubleAnnotationSample : [];
  const ratedA = [];
  const ratedB = [];
  for (const pair of doublePairs) {
    if (pair && pair.authorLabel !== null && pair.authorLabel !== undefined
      && pair.peerReviewerLabel !== null && pair.peerReviewerLabel !== undefined) {
      ratedA.push(Number(pair.authorLabel));
      ratedB.push(Number(pair.peerReviewerLabel));
    }
  }

  const interRater = ratedA.length > 0
    ? cohensKappa(ratedA, ratedB)
    : { status: 'PENDING_HUMAN_REVIEW', n: 0, totalSampleSize: doublePairs.length, kappa: null, interpretation: 'Pendiente de segundo evaluador humano' };

  if (completedItems === 0 && ratedA.length === 0) {
    return {
      status: 'PENDING_HUMAN_REVIEW',
      totalRubricItems: items.length,
      completedRubricItems: 0,
      dimensions: null,
      interRater
    };
  }

  const dimensions = {};
  for (const dim of RUBRIC_DIMENSIONS) {
    const vals = scoredByDimension[dim];
    dimensions[dim] = vals.length > 0
      ? { n: vals.length, mean: Number(mean(vals).toFixed(2)), median: Number(median(vals).toFixed(2)) }
      : { n: 0, mean: null, median: null };
  }

  return {
    status: completedItems === items.length && ratedA.length === doublePairs.length
      ? 'COMPLETED'
      : 'PARTIAL_HUMAN_REVIEW',
    totalRubricItems: items.length,
    completedRubricItems: completedItems,
    dimensions,
    interRater
  };
}

function main() {
  const filePath = process.argv[2] || path.join(__dirname, 'rubric-template.json');
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const result = scoreHumanReview(raw);
  console.log(JSON.stringify(result, null, 2));
}

if (require.main === module) {
  main();
}

module.exports = { RUBRIC_DIMENSIONS, scoreHumanReview };
