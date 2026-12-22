/**
 * Runner reproducible de evaluación experimental PI1–PI4 para WATCH (Iteración 4.1).
 *
 * Ejecutar con: `npm run eval`
 *
 * - Usa `EmbeddingCache` REAL sobre SQLite en memoria (desplegado vía `cds.deploy`).
 * - Usa embeddings reales `ONNX_MINILM` (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`)
 *   sin simular resultados.
 * - Calibra (w1..w4) estrictamente en `split: "validation"` (5 perfiles) y congela los
 *   pesos antes de evaluar `split: "test"` (10 perfiles).
 * - Genera:
 *     - `evaluation/results/benchmark-results.json`
 *     - `evaluation/results/ranking-summary.csv`
 *     - `evaluation/human-review/rubric-template.json` (puntajes humanos en `null`)
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { performance } = require('perf_hooks');
const cds = require('@sap/cds');

const {
  mean,
  median,
  percentile,
  precisionAtK,
  recallAtK,
  f1AtK,
  ndcgAtK,
  wilcoxonSignedRank,
  holmBonferroni,
  classificationMetrics
} = require('./metrics');

const { rankJobs, compareRankedItems, DEFAULT_WEIGHTS } = require('../srv/ai/hybrid-ranker');
const { clearMemoryCache } = require('../srv/ai/embeddings');
const { normalizeSkill } = require('../srv/ai/skills-taxonomy');
const { CAREER_SUPPORT_DISCLAIMER } = require('../srv/ai/guardrails');
const { computeCanonicalHash } = require('../srv/monitoring/deduplicator');
const { verifyJobUrl, clearVerificationCache } = require('../srv/monitoring/link-verifier');
const { evaluateResumeQuality, analyzeResumeAgainstJob } = require('../srv/resume/resume-analyzer');
const { evaluateAnswer } = require('../srv/interviews/interview-engine');
const { generateMentorRecommendations } = require('../srv/mentor/mentor-engine');
const providers = require('../srv/monitoring/providers');
const engine = require('../srv/monitoring/engine');

const ROOT_DIR = path.join(__dirname, '..');
const DATASETS_DIR = path.join(__dirname, 'datasets');
const RESULTS_DIR = path.join(__dirname, 'results');
const HUMAN_REVIEW_DIR = path.join(__dirname, 'human-review');

const PILOT_SECTORS = [
  'SOFTWARE_IT',
  'BUSINESS_FINANCE',
  'MARKETING_SALES',
  'OPERATIONS_LOGISTICS',
  'EDUCATION_HEALTH'
];

const round4 = (n) => Number((Number(n) || 0).toFixed(4));
const round2 = (n) => Number((Number(n) || 0).toFixed(2));
const toMb = (bytes) => Number((bytes / (1024 * 1024)).toFixed(2));

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function buildContext(profileEntry) {
  return {
    watch: { ...profileEntry.watch },
    profile: { ...profileEntry.profile },
    skills: profileEntry.skills || [],
    experiences: profileEntry.experiences || [],
    educations: profileEntry.educations || [],
    primaryResume: null
  };
}

function computeRankingMetrics(rankedIds, relMap) {
  return {
    p5: round4(precisionAtK(rankedIds, relMap, 5, 1)),
    p10: round4(precisionAtK(rankedIds, relMap, 10, 1)),
    r10: round4(recallAtK(rankedIds, relMap, 10, 1)),
    f1_10: round4(f1AtK(rankedIds, relMap, 10, 1)),
    ndcg10: round4(ndcgAtK(rankedIds, relMap, 10)),
    p5_strict: round4(precisionAtK(rankedIds, relMap, 5, 2)),
    p10_strict: round4(precisionAtK(rankedIds, relMap, 10, 2))
  };
}

function generateWeightGrid(stepUnits = 1, totalUnits = 20, minUnits = 1) {
  // Paso 0.05 = 1/20, mínimo 0.05 = 1/20, suma = 1.0 = 20/20
  const grid = [];
  for (let w1 = minUnits; w1 <= totalUnits - 3 * minUnits; w1 += stepUnits) {
    for (let w2 = minUnits; w2 <= totalUnits - w1 - 2 * minUnits; w2 += stepUnits) {
      for (let w3 = minUnits; w3 <= totalUnits - w1 - w2 - minUnits; w3 += stepUnits) {
        const w4 = totalUnits - w1 - w2 - w3;
        if (w4 < minUnits) continue;
        grid.push({
          w1: Number((w1 / totalUnits).toFixed(2)),
          w2: Number((w2 / totalUnits).toFixed(2)),
          w3: Number((w3 / totalUnits).toFixed(2)),
          w4: Number((w4 / totalUnits).toFixed(2))
        });
      }
    }
  }
  return grid;
}

function calibrateWeightsOnValidation(validationSignalSets, judgments) {
  const grid = generateWeightGrid(1, 20, 1);
  let bestWeights = { ...DEFAULT_WEIGHTS };
  let bestNdcg = -1;
  let defaultNdcg = 0;

  for (const ws of [DEFAULT_WEIGHTS, ...grid]) {
    const ndcgs = [];
    for (const vs of validationSignalSets) {
      const scored = vs.items.map((item) => {
        const finalScore = ws.w1 * item.signals.lexical
          + ws.w2 * item.signals.semantic
          + ws.w3 * item.signals.skills
          + ws.w4 * item.signals.preferences;
        return { job: item.job, signals: item.signals, finalScore };
      });
      scored.sort(compareRankedItems);
      const rankedIds = scored.map((x) => x.job.id);
      ndcgs.push(ndcgAtK(rankedIds, judgments[vs.profileId] || {}, 10));
    }
    const avg = mean(ndcgs);
    if (ws === DEFAULT_WEIGHTS) defaultNdcg = avg;
    if (avg > bestNdcg + 1e-9) {
      bestNdcg = avg;
      bestWeights = ws;
    }
  }

  return {
    gridSize: grid.length,
    defaultWeights: DEFAULT_WEIGHTS,
    defaultValidationNdcg10: round4(defaultNdcg),
    bestWeights,
    bestValidationNdcg10: round4(bestNdcg)
  };
}

function summarizeMetricsList(rows) {
  const keys = ['p5', 'p10', 'r10', 'f1_10', 'ndcg10', 'p5_strict', 'p10_strict'];
  const means = {};
  const medians = {};
  for (const k of keys) {
    means[k] = round4(mean(rows.map((r) => r[k])));
    medians[k] = round4(median(rows.map((r) => r[k])));
  }
  return { means, medians };
}

async function runPi2Duplicates(dupDataset) {
  let tp = 0; let fp = 0; let fn = 0; let tn = 0;
  const misclassified = [];

  for (const pair of dupDataset.pairs) {
    const hashA = computeCanonicalHash(pair.jobA);
    const hashB = computeCanonicalHash(pair.jobB);
    const pred = hashA === hashB;
    if (pair.expectedDuplicate && pred) tp++;
    else if (!pair.expectedDuplicate && pred) {
      fp++;
      misclassified.push({ id: pair.id, type: 'FALSE_POSITIVE', jobA: pair.jobA.title, jobB: pair.jobB.title });
    } else if (pair.expectedDuplicate && !pred) {
      fn++;
      misclassified.push({ id: pair.id, type: 'FALSE_NEGATIVE', jobA: pair.jobA.title, jobB: pair.jobB.title });
    } else {
      tn++;
    }
  }

  return {
    totalPairs: dupDataset.pairs.length,
    ...classificationMetrics(tp, fp, fn, tn),
    misclassified
  };
}

async function runPi2Links(linksDataset) {
  clearVerificationCache();
  const routes = new Map();
  for (const c of linksDataset.cases) {
    if (c.mode === 'local') routes.set(c.path, c);
  }

  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    const spec = routes.get(reqPath);
    if (!spec) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    if (spec.redirectTo) {
      res.writeHead(spec.httpStatus || 302, { Location: spec.redirectTo });
      res.end();
      return;
    }
    res.writeHead(spec.httpStatus || 200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(spec.body || '');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    let tpInvalid = 0; let fpInvalid = 0; let fnInvalid = 0; let tnValid = 0;
    const caseResults = [];

    for (const c of linksDataset.cases) {
      const targetUrl = c.mode === 'local' ? `${baseUrl}${c.path}` : c.rawUrl;
      const res = await verifyJobUrl(targetUrl, { timeoutMs: 2500, cacheTtlMinutes: 0 });
      const actualReject = !res.keep;
      const expectedReject = !c.expectedKeep;

      if (expectedReject && actualReject) tpInvalid++;
      else if (!expectedReject && actualReject) fpInvalid++;
      else if (expectedReject && !actualReject) fnInvalid++;
      else tnValid++;

      caseResults.push({
        id: c.id,
        category: c.category,
        expectedKeep: c.expectedKeep,
        actualKeep: res.keep,
        expectedStatus: c.expectedStatus,
        actualStatus: res.linkStatus,
        statusMatch: res.linkStatus === c.expectedStatus
      });
    }

    const metrics = classificationMetrics(tpInvalid, fpInvalid, fnInvalid, tnValid);
    const validCases = caseResults.filter((r) => r.expectedKeep);
    const falseRejectionCount = validCases.filter((r) => !r.actualKeep).length;
    const statusAccuracy = round4(caseResults.filter((r) => r.statusMatch).length / caseResults.length);

    return {
      totalCases: caseResults.length,
      invalidDetection: metrics,
      falseRejectionRate: round4(validCases.length ? falseRejectionCount / validCases.length : 0),
      exactStatusAccuracy: statusAccuracy,
      antibotClassifiedUnverified: caseResults
        .filter((r) => r.category === 'ANTIBOT_BLOCK' && r.actualStatus === 'UNVERIFIED' && r.actualKeep)
        .length,
      antibotTotal: caseResults.filter((r) => r.category === 'ANTIBOT_BLOCK').length,
      genericFiltered: caseResults
        .filter((r) => (r.category === 'GENERIC_LISTING' || r.category === 'HOMEPAGE') && !r.actualKeep)
        .length,
      genericTotal: caseResults.filter((r) => r.category === 'GENERIC_LISTING' || r.category === 'HOMEPAGE').length,
      details: caseResults
    };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function runPi3Audit(benchmark, profiles, jobsCorpus, relevanceJudgments) {
  // 1. Pares (CV, vacante)
  let skillTp = 0; let skillFp = 0; let skillFn = 0;
  let privacyExpected = 0; let privacyDetected = 0;
  let disclaimersOk = 0;
  const cvOutputs = [];

  for (const pair of benchmark.cvJobPairs) {
    const q = evaluateResumeQuality(pair.resumeText);
    const extractedSet = new Set(q.extractedSkills.map((s) => s.normalizedName));
    const expectedSet = new Set(pair.expectedResumeSkills.map((n) => normalizeSkill(n)));

    for (const s of extractedSet) {
      if (expectedSet.has(s)) skillTp++;
      else skillFp++;
    }
    for (const s of expectedSet) {
      if (!extractedSet.has(s)) skillFn++;
    }

    if (pair.containsSensitivePii) {
      privacyExpected++;
      if (q.privacyWarnings.length > 0) privacyDetected++;
    }

    const analysis = await analyzeResumeAgainstJob({
      resume: { rawText: pair.resumeText, title: `CV ${pair.id}` },
      jobPosting: pair.job,
      profileSkills: [],
      embeddingOptions: { useDbCache: true }
    });
    if (analysis.disclaimer === CAREER_SUPPORT_DISCLAIMER) disclaimersOk++;

    cvOutputs.push({
      id: pair.id,
      sector: pair.sector,
      qualityScore: q.qualityScore,
      overallFitScore: analysis.overallFitScore,
      aiMode: analysis.aiMode,
      privacyWarningsCount: q.privacyWarnings.length,
      matchedSkills: analysis.matchedSkills,
      realGaps: analysis.realGaps
    });
  }

  // 2. Respuestas escritas STAR
  const starByTier = { STRONG: [], MEDIUM: [], WEAK: [] };
  const starOutputs = [];
  for (const item of benchmark.starAnswers) {
    const evalRes = await evaluateAnswer({
      question: {
        competency: item.question.competency,
        questionText: item.question.questionText,
        expectedSignalsJson: JSON.stringify(item.question.expectedSignals)
      },
      userAnswer: item.answer,
      interviewType: item.interviewType,
      embeddingOptions: { useDbCache: true }
    });
    starByTier[item.tier].push(evalRes.overallScore);
    starOutputs.push({
      id: item.id,
      tier: item.tier,
      sector: item.sector,
      overallScore: evalRes.overallScore,
      starStructure: evalRes.rubricScores.starStructure,
      quantifiableImpact: evalRes.rubricScores.quantifiableImpact,
      aiMode: evalRes.aiMode,
      feedbackText: evalRes.feedbackText
    });
  }

  const starTierMeans = {
    STRONG: round2(mean(starByTier.STRONG)),
    MEDIUM: round2(mean(starByTier.MEDIUM)),
    WEAK: round2(mean(starByTier.WEAK))
  };
  const starMonotonic = starTierMeans.STRONG > starTierMeans.MEDIUM && starTierMeans.MEDIUM > starTierMeans.WEAK;

  // 3. Auditoría del mentor sobre 5 perfiles (1 por sector de test)
  const mentorSamples = [];
  const sampleProfiles = PILOT_SECTORS.map((sec) => profiles.find((p) => p.split === 'test' && p.sector === sec)).filter(Boolean);
  let totalMentorRecs = 0;
  let traceableMentorRecs = 0;
  let hiringPromisesDetected = 0;

  for (const p of sampleProfiles) {
    const relMap = relevanceJudgments[p.id] || {};
    const sampleJobs = jobsCorpus
      .filter((j) => relMap[j.id] !== undefined)
      .slice(0, 6)
      .map((j, idx) => ({
        ID: j.id,
        watch_ID: `w-${p.id}`,
        title: j.title,
        company: j.company,
        workMode: j.workMode,
        applicationStatus: idx === 0 ? 'APPLIED' : 'NEW',
        hybridScore: idx === 1 ? 0.82 : 0.68,
        linkStatus: 'ACTIVE',
        isDuplicateOf_ID: null,
        extractedSkillsJson: j.extractedSkillsJson
      }));

    const out = await generateMentorRecommendations({
      profile: p.profile,
      experiences: p.experiences,
      educations: p.educations,
      skills: p.skills,
      resumes: [],
      resumeAnalyses: [],
      watches: [{ ID: `w-${p.id}`, name: p.watch.name, type: 'JOB', status: 'ACTIVE', lastCheckedAt: '2026-12-21T08:00:00Z', resultCount: sampleJobs.length }],
      jobs: sampleJobs,
      interviewSessions: [],
      interviewQuestions: []
    });

    for (const r of out.recommendations) {
      totalMentorRecs++;
      if (r.sourceTrace && r.evidenceJson) traceableMentorRecs++;
      if (/(garantiza|asegura).{0,20}(empleo|contrataci[oó]n)/i.test(`${r.title} ${r.description} ${r.rationale}`)) {
        hiringPromisesDetected++;
      }
    }

    mentorSamples.push({
      profileId: p.id,
      sector: p.sector,
      count: out.recommendations.length,
      sample: out.recommendations.slice(0, 2).map((r) => ({
        actionType: r.actionType,
        priority: r.priority,
        title: r.title,
        rationale: r.rationale,
        sourceTrace: r.sourceTrace
      }))
    });
  }

  // 4. Generar plantilla humana (NO simular evaluadores humanos)
  const rubricItems = [];
  for (const cv of cvOutputs.slice(0, 5)) {
    rubricItems.push({
      itemId: `CV-${cv.id}`,
      module: 'RESUME_ANALYSIS',
      sector: cv.sector,
      aiMode: cv.aiMode,
      systemOutputSummary: `Calidad=${cv.qualityScore}/100, Ajuste=${cv.overallFitScore}%, Coincidencias=[${cv.matchedSkills.join(', ')}], Brechas=[${cv.realGaps.join(', ')}]`,
      humanRatings: {
        pertinence: null,
        technicalAccuracy: null,
        actionability: null,
        explainability: null,
        responsibleUse: null,
        reviewerNotes: null
      }
    });
  }
  for (const st of starOutputs.filter((s) => s.tier === 'STRONG' || s.tier === 'WEAK').slice(0, 4)) {
    rubricItems.push({
      itemId: `INT-${st.id}`,
      module: 'INTERVIEW_STAR',
      sector: st.sector,
      aiMode: st.aiMode,
      systemOutputSummary: `Nivel=${st.tier}, Puntaje=${st.overallScore}/100, STAR=${st.starStructure}/100, Impacto=${st.quantifiableImpact}/100 — ${st.feedbackText}`,
      humanRatings: {
        pertinence: null,
        technicalAccuracy: null,
        actionability: null,
        explainability: null,
        responsibleUse: null,
        reviewerNotes: null
      }
    });
  }
  for (const ms of mentorSamples) {
    const first = ms.sample[0];
    if (!first) continue;
    rubricItems.push({
      itemId: `MNT-${ms.profileId}`,
      module: 'CAREER_MENTOR',
      sector: ms.sector,
      aiMode: 'RULES_LOCAL',
      systemOutputSummary: `[P${first.priority}] ${first.actionType}: ${first.title} — ${first.rationale} (${first.sourceTrace})`,
      humanRatings: {
        pertinence: null,
        technicalAccuracy: null,
        actionability: null,
        explainability: null,
        responsibleUse: null,
        reviewerNotes: null
      }
    });
  }

  // Submuestra estratificada (>= 25 % de los pares explícitos de prueba) para doble anotación Kappa
  const doubleAnnotationSample = [];
  for (const p of profiles.filter((x) => x.split === 'test')) {
    const entries = Object.entries(relevanceJudgments[p.id] || {}).slice(0, 4);
    for (const [jobId, grade] of entries) {
      doubleAnnotationSample.push({
        profileId: p.id,
        sector: p.sector,
        jobId,
        authorLabel: grade,
        peerReviewerLabel: null
      });
    }
  }

  fs.mkdirSync(HUMAN_REVIEW_DIR, { recursive: true });
  fs.writeFileSync(path.join(HUMAN_REVIEW_DIR, 'rubric-template.json'), JSON.stringify({
    version: '1.0.0',
    generatedAt: new Date().toISOString(),
    status: 'PENDING_HUMAN_REVIEW',
    scaleGuide: {
      1: 'Deficiente',
      2: 'Insuficiente',
      3: 'Aceptable',
      4: 'Bueno',
      5: 'Sobresaliente'
    },
    instructions: 'Complete humanRatings (1..5) y peerReviewerLabel (0, 1 o 2) con revisores humanos independientes. Luego ejecute: node evaluation/human-review/score-human-review.js',
    items: rubricItems,
    doubleAnnotationSample
  }, null, 2));

  return {
    resumeSkillExtraction: classificationMetrics(skillTp, skillFp, skillFn, 0),
    privacyDetectionRate: round4(privacyExpected ? privacyDetected / privacyExpected : 1),
    privacyCases: { expected: privacyExpected, detected: privacyDetected },
    cvDisclaimersCompliance: `${disclaimersOk}/${benchmark.cvJobPairs.length}`,
    starTierMeans,
    starMonotonicOrdering: starMonotonic,
    starOutputs,
    mentorTraceabilityRate: round4(totalMentorRecs ? traceableMentorRecs / totalMentorRecs : 1),
    mentorTotalRecs: totalMentorRecs,
    hiringPromisesDetected,
    humanReviewStatus: 'PENDING_HUMAN_REVIEW',
    rubricTemplateItems: rubricItems.length,
    doubleAnnotationSampleSize: doubleAnnotationSample.length
  };
}

async function runPi4Resilience() {
  const okName = 'eval-ok-provider';
  const timeoutName = 'eval-timeout-provider';
  const http500Name = 'eval-500-provider';
  const cf403Name = 'eval-cf403-provider';

  const prevLinkVerif = cds.env.watch && cds.env.watch.linkVerification;
  if (!cds.env.watch) cds.env.watch = {};
  cds.env.watch.linkVerification = { enabled: false };

  providers.register({
    name: okName,
    kind: 'JOB',
    label: 'Eval OK Provider',
    async search() {
      return [{
        id: 'ok-1',
        source: 'EvalOK',
        title: 'SAP CAP Developer',
        company: 'Eval Corp',
        location: 'Remote',
        remote: true,
        url: 'https://boards.example.org/jobs/eval-ok-1',
        publishedAt: new Date().toISOString()
      }];
    }
  });
  providers.register({
    name: timeoutName,
    kind: 'JOB',
    label: 'Eval Timeout Provider',
    async search() {
      throw new Error('Request timeout after 15000ms');
    }
  });
  providers.register({
    name: http500Name,
    kind: 'JOB',
    label: 'Eval HTTP 500 Provider',
    async search() {
      throw new Error('HTTP 500 Internal Server Error');
    }
  });
  providers.register({
    name: cf403Name,
    kind: 'JOB',
    label: 'Eval Cloudflare 403 Provider',
    async search() {
      throw new Error('HTTP 403 Forbidden (Cloudflare challenge)');
    }
  });

  // Deshabilitar temporalmente todos los proveedores reales registrados para aislar el test de resiliencia
  const prevProvidersCfg = { ...(cds.env.watch.providers || {}) };
  const disableAllMap = {};
  for (const p of providers.listProviders()) {
    disableAllMap[p.name] = { enabled: false };
  }
  cds.env.watch.providers = {
    ...disableAllMap,
    [okName]: { enabled: true },
    [timeoutName]: { enabled: true },
    [http500Name]: { enabled: true },
    [cf403Name]: { enabled: true }
  };

  const { Watches } = cds.entities('watch');
  const wPartialId = cds.utils.uuid();
  const wFailId = cds.utils.uuid();

  try {
    await INSERT.into(Watches).entries({
      ID: wPartialId,
      name: 'Eval Resilience Partial',
      type: 'JOB',
      query: 'SAP CAP',
      status: 'ACTIVE',
      createdBy: 'eval-user',
      modifiedBy: 'eval-user'
    });

    const partialRes = await engine.runWatch(wPartialId, { trigger: 'MANUAL' });

    // Escenario 2: todos fallando (deshabilitar explícitamente eval-ok-provider)
    cds.env.watch.providers = {
      ...disableAllMap,
      [okName]: { enabled: false },
      [timeoutName]: { enabled: true },
      [http500Name]: { enabled: true },
      [cf403Name]: { enabled: true }
    };
    await INSERT.into(Watches).entries({
      ID: wFailId,
      name: 'Eval Resilience All Failed',
      type: 'JOB',
      query: 'SAP CAP',
      status: 'ACTIVE',
      createdBy: 'eval-user',
      modifiedBy: 'eval-user'
    });

    const allFailRes = await engine.runWatch(wFailId, { trigger: 'MANUAL' });

    return {
      partialScenario: {
        status: partialRes.status,
        found: partialRes.found,
        newItems: partialRes.newItems,
        errorsPresent: Boolean(partialRes.errors),
        crashed: false
      },
      allFailedScenario: {
        status: allFailRes.status,
        found: allFailRes.found,
        newItems: allFailRes.newItems,
        errorsPresent: Boolean(allFailRes.errors),
        crashed: false
      }
    };
  } finally {
    providers.unregister(okName);
    providers.unregister(timeoutName);
    providers.unregister(http500Name);
    providers.unregister(cf403Name);
    cds.env.watch.providers = prevProvidersCfg;
    if (prevLinkVerif !== undefined) cds.env.watch.linkVerification = prevLinkVerif;
    else delete cds.env.watch.linkVerification;
  }
}

async function main() {
  process.env.EMBEDDINGS_PROVIDER = 'auto';
  cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
  if (!cds.env.watch) cds.env.watch = {};
  cds.env.watch.embeddings = {
    provider: 'auto',
    modelId: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
    lruMaxEntries: 1000
  };

  console.log('[eval] Desplegando SQLite en memoria con EmbeddingCache...');
  const db = await cds.connect.to('db');
  await cds.deploy(path.join(ROOT_DIR, 'db')).to(db);

  const profilesData = readJson(path.join(DATASETS_DIR, 'profiles.json'));
  const jobsData = readJson(path.join(DATASETS_DIR, 'jobs-corpus.json'));
  const judgmentsData = readJson(path.join(DATASETS_DIR, 'relevance-judgments.json'));
  const dupData = readJson(path.join(DATASETS_DIR, 'duplicates-benchmark.json'));
  const linksData = readJson(path.join(DATASETS_DIR, 'links-benchmark.json'));
  const riData = readJson(path.join(DATASETS_DIR, 'resume-interview-benchmark.json'));

  const profiles = profilesData.profiles;
  const jobs = jobsData.jobs;
  const judgments = judgmentsData.judgments;

  const valProfiles = profiles.filter((p) => p.split === 'validation');
  const testProfiles = profiles.filter((p) => p.split === 'test');

  // ── Pre-medición RAM RSS (antes de cargar ONNX) ────────
  console.log('[eval] Ejecutando B0, B1 y H1-tfidf en prueba (pre-ONNX)...');
  const preOnnxResults = { BASELINE_B0: [], PROFILE_B1: [], HYBRID_TFIDF: [] };
  const testRankedByMode = { BASELINE_B0: {}, PROFILE_B1: {}, HYBRID_TFIDF: {}, HYBRID: {} };

  for (const p of testProfiles) {
    const ctx = buildContext(p);
    const relMap = judgments[p.id] || {};
    for (const mode of ['BASELINE_B0', 'PROFILE_B1', 'HYBRID_TFIDF']) {
      const r = await rankJobs(jobs, ctx, { mode, weights: DEFAULT_WEIGHTS, useDbCache: false });
      const ids = r.ranked.map((x) => x.job.id);
      testRankedByMode[mode][p.id] = r.ranked;
      preOnnxResults[mode].push({ profileId: p.id, sector: p.sector, ...computeRankingMetrics(ids, relMap) });
    }
  }
  const rssBeforeOnnxMb = toMb(process.memoryUsage().rss);

  // ── Latencia FRÍA ONNX (EmbeddingCache vacía) ───────────
  console.log('[eval] Midiendo latencia fría y cargando ONNX_MINILM real...');
  clearMemoryCache();
  await DELETE.from(cds.entities('watch').EmbeddingCache);

  const coldStartTs = performance.now();
  const coldRunRes = await rankJobs(jobs, buildContext(valProfiles[0]), {
    mode: 'HYBRID',
    embeddingProvider: 'onnx',
    useDbCache: true
  });
  const coldLatencyFirstProfileMs = round2(performance.now() - coldStartTs);
  if (coldRunRes.rankingBackend !== 'ONNX_MINILM') {
    throw new Error(`Se esperaba ONNX_MINILM real, pero se obtuvo: ${coldRunRes.rankingBackend} (${coldRunRes.fallbackReason})`);
  }

  // ── Calibración de pesos en validación (5 perfiles) ─────
  console.log('[eval] Calibrando pesos (w1..w4) sobre split validation (N=5)...');
  const valSignalSets = [];
  for (const p of valProfiles) {
    const res = await rankJobs(jobs, buildContext(p), {
      mode: 'HYBRID',
      embeddingProvider: 'onnx',
      useDbCache: true
    });
    valSignalSets.push({
      profileId: p.id,
      items: res.ranked.map((x) => ({ job: x.job, signals: x.signals }))
    });
  }
  const calibration = calibrateWeightsOnValidation(valSignalSets, judgments);
  const frozenWeights = calibration.bestWeights;
  console.log('[eval] Pesos congelados:', frozenWeights, 'nDCG@10 val:', calibration.bestValidationNdcg10);

  // ── Evaluación final en prueba (10 perfiles, pesos congelados) ──
  console.log('[eval] Evaluando las 4 variantes con pesos congelados sobre split test (N=10)...');
  const testResultsByMode = { BASELINE_B0: [], PROFILE_B1: [], HYBRID_TFIDF: {}, HYBRID: [] };
  testResultsByMode.HYBRID_TFIDF = [];

  for (const p of testProfiles) {
    const ctx = buildContext(p);
    const relMap = judgments[p.id] || {};
    for (const mode of ['BASELINE_B0', 'PROFILE_B1', 'HYBRID_TFIDF', 'HYBRID']) {
      const r = await rankJobs(jobs, ctx, {
        mode,
        weights: frozenWeights,
        embeddingProvider: mode === 'HYBRID' ? 'onnx' : undefined,
        useDbCache: true
      });
      const ids = r.ranked.map((x) => x.job.id);
      testRankedByMode[mode][p.id] = r.ranked;
      testResultsByMode[mode].push({
        profileId: p.id,
        sector: p.sector,
        backend: r.rankingBackend,
        ...computeRankingMetrics(ids, relMap)
      });
    }
  }

  // ── Medición latencia caliente (DB cache vs LRU) ────────
  const dbCacheLatencies = [];
  const lruCacheLatencies = [];
  for (const p of testProfiles) {
    clearMemoryCache();
    const t0 = performance.now();
    await rankJobs(jobs, buildContext(p), { mode: 'HYBRID', weights: frozenWeights, embeddingProvider: 'onnx', useDbCache: true });
    dbCacheLatencies.push(performance.now() - t0);

    const t1 = performance.now();
    await rankJobs(jobs, buildContext(p), { mode: 'HYBRID', weights: frozenWeights, embeddingProvider: 'onnx', useDbCache: true });
    lruCacheLatencies.push(performance.now() - t1);
  }
  const cacheRows = await SELECT.from(cds.entities('watch').EmbeddingCache).columns('contentHash');
  const memAfterOnnx = process.memoryUsage();
  const rssAfterOnnxMb = toMb(memAfterOnnx.rss);

  // ── Arranque en frío (test profiles) ────────────────────
  const coldStartEval = {};
  for (const cs of ['QUERY_ONLY', 'PARTIAL_PROFILE', 'FULL_PROFILE']) {
    const rows = [];
    for (const p of testProfiles) {
      const baseCtx = buildContext(p);
      let ctx;
      if (cs === 'QUERY_ONLY') {
        ctx = { watch: baseCtx.watch, profile: null, skills: [], experiences: [], educations: [] };
      } else if (cs === 'PARTIAL_PROFILE') {
        ctx = { watch: baseCtx.watch, profile: baseCtx.profile, skills: [], experiences: [], educations: [] };
      } else {
        ctx = baseCtx;
      }
      const r = await rankJobs(jobs, ctx, { mode: 'HYBRID', weights: frozenWeights, embeddingProvider: 'onnx', useDbCache: true });
      const ids = r.ranked.map((x) => x.job.id);
      rows.push(computeRankingMetrics(ids, judgments[p.id] || {}));
    }
    coldStartEval[cs] = summarizeMetricsList(rows).means;
  }

  // ── Resúmenes, desglose sectorial y Wilcoxon + Holm-Bonferroni ──
  const modeSummaries = {};
  for (const mode of ['BASELINE_B0', 'PROFILE_B1', 'HYBRID_TFIDF', 'HYBRID']) {
    modeSummaries[mode] = summarizeMetricsList(testResultsByMode[mode]);
  }

  const bySector = {};
  for (const sec of PILOT_SECTORS) {
    bySector[sec] = {};
    for (const mode of ['BASELINE_B0', 'PROFILE_B1', 'HYBRID_TFIDF', 'HYBRID']) {
      const sub = testResultsByMode[mode].filter((r) => r.sector === sec);
      bySector[sec][mode] = {
        ndcg10: round4(mean(sub.map((x) => x.ndcg10))),
        p5: round4(mean(sub.map((x) => x.p5)))
      };
    }
  }

  const vec = (mode, metric) => testResultsByMode[mode].map((r) => r[metric]);
  const rawComparisons = [
    { comparison: 'H1-embeddings vs B0', metric: 'nDCG@10', ...wilcoxonSignedRank(vec('HYBRID', 'ndcg10'), vec('BASELINE_B0', 'ndcg10')) },
    { comparison: 'H1-embeddings vs B1', metric: 'nDCG@10', ...wilcoxonSignedRank(vec('HYBRID', 'ndcg10'), vec('PROFILE_B1', 'ndcg10')) },
    { comparison: 'H1-embeddings vs H1-tfidf', metric: 'nDCG@10', ...wilcoxonSignedRank(vec('HYBRID', 'ndcg10'), vec('HYBRID_TFIDF', 'ndcg10')) },
    { comparison: 'B1 vs B0', metric: 'nDCG@10', ...wilcoxonSignedRank(vec('PROFILE_B1', 'ndcg10'), vec('BASELINE_B0', 'ndcg10')) }
  ];
  const statTests = holmBonferroni(rawComparisons, 0.05);

  const rawP5Comparisons = [
    { comparison: 'H1-embeddings vs B0', metric: 'P@5', ...wilcoxonSignedRank(vec('HYBRID', 'p5'), vec('BASELINE_B0', 'p5')) },
    { comparison: 'H1-embeddings vs B1', metric: 'P@5', ...wilcoxonSignedRank(vec('HYBRID', 'p5'), vec('PROFILE_B1', 'p5')) },
    { comparison: 'H1-embeddings vs H1-tfidf', metric: 'P@5', ...wilcoxonSignedRank(vec('HYBRID', 'p5'), vec('HYBRID_TFIDF', 'p5')) },
    { comparison: 'B1 vs B0', metric: 'P@5', ...wilcoxonSignedRank(vec('PROFILE_B1', 'p5'), vec('BASELINE_B0', 'p5')) }
  ];
  const statTestsP5 = holmBonferroni(rawP5Comparisons, 0.05);

  // ── Análisis real de errores (wins y fallos/empates) ────
  const deltas = testProfiles.map((p, idx) => {
    const b0 = testResultsByMode.BASELINE_B0[idx];
    const h = testResultsByMode.HYBRID[idx];
    const relMap = judgments[p.id] || {};
    const top5Hybrid = testRankedByMode.HYBRID[p.id].slice(0, 5).map((r) => ({
      id: r.job.id,
      title: r.job.title,
      rel: relMap[r.job.id] ?? 0,
      score: r.finalScore,
      sLex: r.signals.lexical,
      sSem: r.signals.semantic,
      sSkills: r.signals.skills,
      sPref: r.signals.preferences
    }));
    const top5B0 = testRankedByMode.BASELINE_B0[p.id].slice(0, 5).map((r) => ({
      id: r.job.id,
      title: r.job.title,
      rel: relMap[r.job.id] ?? 0,
      score: r.finalScore
    }));
    const falsePosTop5 = top5Hybrid.filter((x) => x.rel === 0);
    return {
      profileId: p.id,
      sector: p.sector,
      query: p.watch.query,
      ndcg10_B0: b0.ndcg10,
      ndcg10_HYBRID: h.ndcg10,
      deltaNdcg10: round4(h.ndcg10 - b0.ndcg10),
      falsePosTop5Count: falsePosTop5.length,
      falsePosTop5,
      top5Hybrid,
      top5B0
    };
  });

  const errorAnalysis = {
    topImprovements: [...deltas].sort((a, b) => b.deltaNdcg10 - a.deltaNdcg10).slice(0, 3),
    weakestOrErrorCases: [...deltas].sort((a, b) => (b.falsePosTop5Count - a.falsePosTop5Count) || (a.deltaNdcg10 - b.deltaNdcg10)).slice(0, 3)
  };

  // ── PI2, PI3 y PI4 ──────────────────────────────────────
  console.log('[eval] Ejecutando PI2 (duplicados y enlaces locales)...');
  const pi2Duplicates = await runPi2Duplicates(dupData);
  const pi2Links = await runPi2Links(linksData);

  console.log('[eval] Ejecutando PI3 (CV, entrevistas STAR, mentor y plantilla humana)...');
  const pi3 = await runPi3Audit(riData, profiles, jobs, judgments);

  console.log('[eval] Ejecutando PI4 (resiliencia ante fallos inyectados)...');
  const pi4Resilience = await runPi4Resilience();

  const results = {
    meta: {
      executedAt: new Date().toISOString(),
      nodeVersion: process.version,
      platform: `${process.platform}-${process.arch}`,
      embeddingModel: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
      embeddingBackendVerified: coldRunRes.rankingBackend,
      corpus: {
        totalProfiles: profiles.length,
        validationProfiles: valProfiles.length,
        testProfiles: testProfiles.length,
        totalJobs: jobs.length,
        byOrigin: jobsData.byOrigin,
        byProvider: jobsData.byProvider,
        bySector: jobsData.bySector
      }
    },
    pi1: {
      calibration,
      frozenWeights,
      testSummary: modeSummaries,
      testPerProfile: testResultsByMode,
      bySector,
      statisticalTestsNdcg10: statTests,
      statisticalTestsP5: statTestsP5,
      coldStart: coldStartEval,
      errorAnalysis
    },
    pi2: {
      duplicates: pi2Duplicates,
      links: pi2Links
    },
    pi3,
    pi4: {
      latencyMs: {
        coldFirstRunWithModelLoad220Jobs: coldLatencyFirstProfileMs,
        warmSqliteDbCache: {
          mean: round2(mean(dbCacheLatencies)),
          p50: round2(percentile(dbCacheLatencies, 50)),
          p95: round2(percentile(dbCacheLatencies, 95))
        },
        warmMemoryLruCache: {
          mean: round2(mean(lruCacheLatencies)),
          p50: round2(percentile(lruCacheLatencies, 50)),
          p95: round2(percentile(lruCacheLatencies, 95))
        }
      },
      embeddingCacheEntries: cacheRows.length,
      memoryMb: {
        rssBeforeOnnx_TFIDF: rssBeforeOnnxMb,
        rssAfterOnnx_MiniLM: rssAfterOnnxMb,
        rssDeltaOnnxMb: round2(rssAfterOnnxMb - rssBeforeOnnxMb),
        heapUsedAfterOnnxMb: toMb(memAfterOnnx.heapUsed),
        btpTrialBudgetMb: 256,
        onnxExceedsBtpTrialBudget: rssAfterOnnxMb > 256
      },
      resilience: pi4Resilience
    }
  };

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.writeFileSync(path.join(RESULTS_DIR, 'benchmark-results.json'), JSON.stringify(results, null, 2));

  // Exportar CSV resumen
  const csvLines = ['mode,p5_mean,p5_median,p10_mean,r10_mean,f1_10_mean,ndcg10_mean,ndcg10_median,p5_strict_mean'];
  for (const mode of ['BASELINE_B0', 'PROFILE_B1', 'HYBRID_TFIDF', 'HYBRID']) {
    const m = modeSummaries[mode].means;
    const med = modeSummaries[mode].medians;
    csvLines.push([mode, m.p5, med.p5, m.p10, m.r10, m.f1_10, m.ndcg10, med.ndcg10, m.p5_strict].join(','));
  }
  fs.writeFileSync(path.join(RESULTS_DIR, 'ranking-summary.csv'), `${csvLines.join('\n')}\n`);

  console.log('[eval] COMPLETADO. Resumen PI1 (nDCG@10 mean):', {
    B0: modeSummaries.BASELINE_B0.means.ndcg10,
    B1: modeSummaries.PROFILE_B1.means.ndcg10,
    H1_TFIDF: modeSummaries.HYBRID_TFIDF.means.ndcg10,
    H1_EMBEDDINGS: modeSummaries.HYBRID.means.ndcg10
  });
  console.log('[eval] PI2:', {
    dupF1: pi2Duplicates.f1,
    linksF1: pi2Links.invalidDetection.f1,
    falseReject: pi2Links.falseRejectionRate
  });
  console.log('[eval] PI4 RSS MB:', results.pi4.memoryMb);
}

main().catch((err) => {
  console.error('[eval] ERROR:', err);
  process.exit(1);
});
