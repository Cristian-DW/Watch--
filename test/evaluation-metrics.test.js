/**
 * Pruebas unitarias de métricas estadísticas, integridad ética/estructural del corpus
 * experimental y evaluador de revisión humana (Iteración 4.1).
 */
const fs = require('fs');
const path = require('path');
const {
  precisionAtK,
  recallAtK,
  f1AtK,
  ndcgAtK,
  wilcoxonSignedRank,
  holmBonferroni,
  cohensKappa,
  classificationMetrics
} = require('../evaluation/metrics');
const { scoreHumanReview } = require('../evaluation/human-review/score-human-review');
const { findForbiddenSensitiveKeys, sanitizeSensitiveText } = require('../srv/ai/guardrails');

const DATASETS_DIR = path.join(__dirname, '..', 'evaluation', 'datasets');
const HUMAN_TEMPLATE_PATH = path.join(__dirname, '..', 'evaluation', 'human-review', 'rubric-template.json');

describe('Suite de evaluación experimental y métricas PI1–PI4 (4.1)', () => {

  test('calcula Precision@K, Recall@K, F1@K y nDCG@K frente a valores verificados manualmente', () => {
    const rel = { a: 2, b: 0, c: 1, d: 2, e: 0 };
    const ranked = ['a', 'b', 'c', 'd', 'e'];

    expect(precisionAtK(ranked, rel, 5, 1)).toBeCloseTo(0.6, 5);
    expect(precisionAtK(ranked, rel, 5, 2)).toBeCloseTo(0.4, 5);
    expect(recallAtK(ranked, rel, 3, 1)).toBeCloseTo(2 / 3, 5);
    expect(f1AtK(ranked, rel, 3, 1)).toBeCloseTo((2 * (2 / 3) * (2 / 3)) / (4 / 3), 5);

    // DCG@3 = (2^2-1)/log2(2) + 0 + (2^1-1)/log2(4) = 3 + 0.5 = 3.5
    // IDCG@3 = 3/log2(2) + 3/log2(3) + 1/log2(4) = 3 + 1.892789 + 0.5 = 5.392789
    const expectedNdcg3 = 3.5 / (3 + 3 / Math.log2(3) + 0.5);
    expect(ndcgAtK(ranked, rel, 3)).toBeCloseTo(expectedNdcg3, 5);
    expect(ndcgAtK(['a', 'd', 'c'], rel, 3)).toBeCloseTo(1, 5);
  });

  test('calcula Wilcoxon pareado exacto, Holm-Bonferroni, Kappa de Cohen y métricas de clasificación', () => {
    const same = wilcoxonSignedRank([0.8, 0.7, 0.9], [0.8, 0.7, 0.9]);
    expect(same.pValue).toBe(1);
    expect(same.W).toBe(0);

    // 10 diferencias positivas estrictas -> W = 0, p exacto = 2 / 2^10 = 0.001953
    const a = [0.9, 0.91, 0.85, 0.88, 0.92, 0.87, 0.95, 0.89, 0.93, 0.94];
    const b = [0.8, 0.82, 0.79, 0.81, 0.85, 0.8, 0.88, 0.82, 0.86, 0.89];
    const wx = wilcoxonSignedRank(a, b);
    expect(wx.method).toBe('EXACT');
    expect(wx.W).toBe(0);
    expect(wx.pValue).toBeCloseTo(2 / 1024, 5);

    const adjusted = holmBonferroni([
      { id: 'c1', pValue: 0.002 },
      { id: 'c2', pValue: 0.03 },
      { id: 'c3', pValue: 0.25 }
    ], 0.05);
    expect(adjusted[0].pAdjusted).toBeCloseTo(0.006, 5);
    expect(adjusted[0].significant).toBe(true);
    expect(adjusted[1].pAdjusted).toBeCloseTo(0.06, 5);
    expect(adjusted[1].significant).toBe(false);
    expect(adjusted[2].significant).toBe(false);

    expect(cohensKappa([0, 1, 2, 1, 0], [0, 1, 2, 1, 0]).kappa).toBe(1);
    expect(cohensKappa([0, 0, 1, 1], [0, 1, 0, 1]).kappa).toBe(0);

    const cm = classificationMetrics(8, 2, 2, 8);
    expect(cm.precision).toBe(0.8);
    expect(cm.recall).toBe(0.8);
    expect(cm.f1).toBe(0.8);
    expect(cm.accuracy).toBe(0.8);
  });

  test('valida integridad estructural, partición validation/test y cero datos sensibles en el corpus', () => {
    const profilesDoc = JSON.parse(fs.readFileSync(path.join(DATASETS_DIR, 'profiles.json'), 'utf8'));
    const jobsDoc = JSON.parse(fs.readFileSync(path.join(DATASETS_DIR, 'jobs-corpus.json'), 'utf8'));
    const judgmentsDoc = JSON.parse(fs.readFileSync(path.join(DATASETS_DIR, 'relevance-judgments.json'), 'utf8'));
    const dupDoc = JSON.parse(fs.readFileSync(path.join(DATASETS_DIR, 'duplicates-benchmark.json'), 'utf8'));
    const linksDoc = JSON.parse(fs.readFileSync(path.join(DATASETS_DIR, 'links-benchmark.json'), 'utf8'));
    const riDoc = JSON.parse(fs.readFileSync(path.join(DATASETS_DIR, 'resume-interview-benchmark.json'), 'utf8'));

    expect(profilesDoc.profiles).toHaveLength(15);
    expect(profilesDoc.profiles.filter((p) => p.split === 'validation')).toHaveLength(5);
    expect(profilesDoc.profiles.filter((p) => p.split === 'test')).toHaveLength(10);

    for (const p of profilesDoc.profiles) {
      expect(findForbiddenSensitiveKeys(p.profile)).toHaveLength(0);
      expect(sanitizeSensitiveText(p.profile.summary).stripped).toHaveLength(0);
    }

    expect(jobsDoc.jobs.length).toBeGreaterThanOrEqual(200);
    expect(jobsDoc.jobs.length).toBeLessThanOrEqual(250);
    const jobIds = new Set(jobsDoc.jobs.map((j) => j.id));
    for (const j of jobsDoc.jobs) {
      expect(['REAL_PUBLIC_SNAPSHOT', 'SYNTHETIC_DOCUMENTED']).toContain(j.origin);
      expect(j.title).toBeTruthy();
      expect(j.company).toBeTruthy();
      expect(j.url).toMatch(/^https?:\/\//);
    }

    expect(judgmentsDoc.doubleAnnotationPending).toBe(true);
    for (const p of profilesDoc.profiles) {
      const map = judgmentsDoc.judgments[p.id];
      expect(map).toBeDefined();
      for (const [jid, grade] of Object.entries(map)) {
        expect(jobIds.has(jid)).toBe(true);
        expect([0, 1, 2]).toContain(grade);
      }
    }

    expect(dupDoc.pairs.length).toBeGreaterThanOrEqual(25);
    expect(linksDoc.cases.length).toBeGreaterThanOrEqual(20);
    expect(riDoc.cvJobPairs.length).toBeGreaterThanOrEqual(10);
    expect(riDoc.starAnswers.length).toBeGreaterThanOrEqual(9);
  });

  test('score-human-review reporta PENDING_HUMAN_REVIEW sobre la plantilla real y calcula puntajes cuando se diligencia', () => {
    const template = JSON.parse(fs.readFileSync(HUMAN_TEMPLATE_PATH, 'utf8'));
    const pendingRes = scoreHumanReview(template);
    expect(pendingRes.status).toBe('PENDING_HUMAN_REVIEW');
    expect(pendingRes.dimensions).toBeNull();
    expect(pendingRes.interRater.kappa).toBeNull();

    const sampleFilled = {
      items: [
        { humanRatings: { pertinence: 5, technicalAccuracy: 4, actionability: 5, explainability: 5, responsibleUse: 5 } },
        { humanRatings: { pertinence: 4, technicalAccuracy: 4, actionability: 4, explainability: 5, responsibleUse: 5 } }
      ],
      doubleAnnotationSample: [
        { authorLabel: 2, peerReviewerLabel: 2 },
        { authorLabel: 1, peerReviewerLabel: 1 },
        { authorLabel: 0, peerReviewerLabel: 0 }
      ]
    };
    const doneRes = scoreHumanReview(sampleFilled);
    expect(doneRes.status).toBe('COMPLETED');
    expect(doneRes.dimensions.pertinence.mean).toBe(4.5);
    expect(doneRes.interRater.kappa).toBe(1);
  });
});
