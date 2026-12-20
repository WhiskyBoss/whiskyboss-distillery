'use strict';
/*
 * WhiskyBoss Distillery + IB — Quality Lab (Empire)
 * =================================================
 * The QC bench: compound assays with realistic measurement noise,
 * fault detection (sulfur, over-oak, soapy, raw, vinegary, fiery),
 * consistency scoring against the house style, and blending
 * correction plans that predict the fixed profile before a single
 * cask is touched.
 *
 * Pure logic lives in `api` (no DOM, Node-testable). mount() renders
 * the bench and its canvas charts. Samples and casks are fictional.
 *
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
 */
(function () {
  var E = (typeof window !== 'undefined' && window.WB_ENGINE) ||
    (typeof require !== 'undefined' ? require('../js/engine.js') : null);

  var COMPOUNDS = (E && E.COMPOUNDS) || ['ester', 'aldehyde', 'lactone',
    'phenol', 'vanillin', 'tannin', 'sulfur', 'acid', 'alcoholHeat', 'sugarSweet'];

  var COMPOUND_LABELS = {
    ester: 'Esters (fruity)', aldehyde: 'Aldehydes (green)',
    lactone: 'Lactones (coconut/creamy)', phenol: 'Phenols (smoke/peat)',
    vanillin: 'Vanillin (vanilla)', tannin: 'Tannins (oak/dry)',
    sulfur: 'Sulfur compounds', acid: 'Acids (sour/citrus)',
    alcoholHeat: 'Alcohol heat', sugarSweet: 'Malt sweetness'
  };

  /* Relative standard deviation of the bench assay per compound.
     Sulfur is trace-level and noisy; vanillin reads cleanly. */
  var ASSAY_CV = {
    ester: 0.06, aldehyde: 0.09, lactone: 0.07, phenol: 0.05,
    vanillin: 0.04, tannin: 0.05, sulfur: 0.14, acid: 0.08,
    alcoholHeat: 0.03, sugarSweet: 0.05
  };
  var ASSAY_FLOOR = 0.008; /* absolute detection floor, concentration units */

  /* ---------------------------------------------------------------- *
   * Helpers
   * ---------------------------------------------------------------- */

  function clamp(v, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) v = lo;
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : (fallback || 0);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function rngFrom(opts) {
    opts = opts || {};
    if (typeof opts.rng === 'function') return opts.rng;
    if (E && E.mulberry32) return E.mulberry32(opts.seed == null ? 1007 : opts.seed);
    var a = (opts.seed >>> 0) || 1;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function gauss(rng) {
    var u = Math.max(1e-12, rng());
    var v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function zeroProfile() {
    var p = {};
    COMPOUNDS.forEach(function (c) { p[c] = 0; });
    return p;
  }

  function cloneProfile(profile) {
    var p = zeroProfile();
    if (profile) COMPOUNDS.forEach(function (c) { p[c] = Math.max(0, num(profile[c])); });
    return p;
  }

  function profileDistance(a, b) {
    if (E && E.profileDistance) return E.profileDistance(a, b);
    var s = 0;
    COMPOUNDS.forEach(function (c) {
      var d = (a[c] || 0) - (b[c] || 0);
      s += d * d;
    });
    return Math.sqrt(s);
  }

  function blendProfiles(items) {
    if (E && E.blendProfiles) return E.blendProfiles(items);
    var tot = 0, out = zeroProfile();
    items.forEach(function (it) { tot += Math.max(0, it.weight); });
    if (tot <= 0) return out;
    items.forEach(function (it) {
      var w = Math.max(0, it.weight) / tot;
      COMPOUNDS.forEach(function (c) { out[c] += (it.profile[c] || 0) * w; });
    });
    return out;
  }

  /* ---------------------------------------------------------------- *
   * House style -> target compound profile
   * houseStyle is {fruit, peat, oak, sweet} in 0..1 (hub state), but
   * a full compound profile is also accepted and used as-is.
   * ---------------------------------------------------------------- */

  function targetProfileFromStyle(houseStyle) {
    if (houseStyle && typeof houseStyle.ester === 'number') {
      return cloneProfile(houseStyle);
    }
    var s = houseStyle || {};
    var fruit = clamp(s.fruit == null ? 0.6 : s.fruit, 0, 1);
    var peat = clamp(s.peat == null ? 0.2 : s.peat, 0, 1);
    var oak = clamp(s.oak == null ? 0.5 : s.oak, 0, 1);
    var sweet = clamp(s.sweet == null ? 0.6 : s.sweet, 0, 1);
    return {
      ester: 0.25 + fruit * 0.95,
      aldehyde: 0.16 - fruit * 0.07,
      lactone: 0.25 + oak * 0.45 + sweet * 0.15,
      phenol: peat * 1.35,
      vanillin: 0.2 + oak * 0.7,
      tannin: 0.12 + oak * 0.65,
      sulfur: 0.05,
      acid: 0.18 + fruit * 0.22,
      alcoholHeat: 0.42,
      sugarSweet: 0.3 + sweet * 0.75
    };
  }

  function styleAxesFromProfile(profile) {
    var p = cloneProfile(profile);
    return {
      fruit: clamp((p.ester * 0.8 + p.acid * 0.35) / 1.15, 0, 1),
      peat: clamp(p.phenol / 1.5, 0, 1),
      oak: clamp((p.tannin * 0.75 + p.vanillin * 0.45) / 1.3, 0, 1),
      sweet: clamp((p.sugarSweet * 0.8 + p.lactone * 0.4) / 1.25, 0, 1)
    };
  }

  /* ---------------------------------------------------------------- *
   * measurementNoise(value, rng, opts)
   * One noisy reading of a true concentration. Multiplicative noise
   * with a per-compound CV plus an absolute floor, hard-clamped so a
   * reading can never go negative or absurd (0.55x..1.6x of truth,
   * plus the floor). Deterministic when rng is seeded.
   * ---------------------------------------------------------------- */

  function measurementNoise(value, rng, opts) {
    opts = opts || {};
    var truth = Math.max(0, num(value));
    var r = typeof rng === 'function' ? rng : rngFrom(opts);
    var cv = clamp(opts.cv == null
      ? (ASSAY_CV[opts.compound] == null ? 0.06 : ASSAY_CV[opts.compound])
      : opts.cv, 0, 0.6);
    var floor = clamp(opts.floor == null ? ASSAY_FLOOR : opts.floor, 0, 0.1);
    var sigma = truth * cv + floor;
    var reading = truth + gauss(r) * sigma;
    var lo = Math.max(0, truth * 0.55 - floor);
    var hi = truth * 1.6 + floor * 3;
    return clamp(reading, lo, hi);
  }

  function noiseSigma(compound, value) {
    var cv = ASSAY_CV[compound] == null ? 0.06 : ASSAY_CV[compound];
    return Math.max(0, num(value)) * cv + ASSAY_FLOOR;
  }

  /* ---------------------------------------------------------------- *
   * assaySample(profile, opts)
   * Replicate assays of a sample: measured profile (replicate mean),
   * per-compound mean / sd / cv, precision grade, tasting notes and
   * an estimated quality score from the measured profile.
   * ---------------------------------------------------------------- */

  function assaySample(profile, opts) {
    opts = opts || {};
    var truth = cloneProfile(profile);
    var replicates = Math.max(1, Math.min(24, Math.floor(opts.replicates || 5)));
    var rng = rngFrom(opts);

    var runs = [];
    for (var i = 0; i < replicates; i++) {
      var run = zeroProfile();
      COMPOUNDS.forEach(function (c) {
        run[c] = measurementNoise(truth[c], rng, { compound: c, cv: opts.cv });
      });
      runs.push(run);
    }

    var measured = zeroProfile(), stats = {};
    COMPOUNDS.forEach(function (c) {
      var values = runs.map(function (r) { return r[c]; });
      var m = values.reduce(function (s, v) { return s + v; }, 0) / values.length;
      var variance = values.length > 1
        ? values.reduce(function (s, v) { return s + (v - m) * (v - m); }, 0) /
          (values.length - 1)
        : 0;
      var sd = Math.sqrt(variance);
      measured[c] = m;
      stats[c] = {
        trueValue: truth[c], mean: m, sd: sd,
        cv: m > 0.001 ? sd / m : 0,
        min: Math.min.apply(null, values),
        max: Math.max.apply(null, values),
        bias: m - truth[c]
      };
    });

    var meanCv = COMPOUNDS.reduce(function (s, c) { return s + stats[c].cv; }, 0) /
      COMPOUNDS.length;
    var precision = clamp(1 - meanCv * 2.2, 0, 1);
    var notes = E && E.tastingNotes ? E.tastingNotes(measured) : [];
    var estimatedScore = E && E.scoreProfile
      ? E.scoreProfile(measured, opts.quality)
      : Math.round(clamp(100 - profileDistance(measured,
          targetProfileFromStyle(null)) * 26, 1, 100));

    return {
      measured: measured,
      profile: measured,
      trueProfile: truth,
      replicates: runs,
      replicateCount: replicates,
      stats: stats,
      meanCv: meanCv,
      precision: precision,
      precisionGrade: precision >= 0.9 ? 'Research grade' :
        precision >= 0.8 ? 'Bench grade' : precision >= 0.65 ? 'Field grade' : 'Rough',
      notes: notes,
      estimatedScore: estimatedScore,
      distanceFromTruth: profileDistance(measured, truth)
    };
  }

  /* ---------------------------------------------------------------- *
   * Fault detection
   * Thresholds follow the engine's tasting-note bands: sulfur turns
   * rubbery near 0.45, tannin reads over-oaked past ~1.1. "Soapy" is
   * a ratio fault — high lactones with too little acid to cut them.
   * ---------------------------------------------------------------- */

  function soapyIndex(profile) {
    var p = cloneProfile(profile);
    return clamp((p.lactone - 0.55) * 1.4 + Math.max(0, 0.22 - p.acid) * 1.8, 0, 2);
  }

  var FAULT_RULES = [
    { id: 'sulfur', label: 'Sulfur fault (rubbery / meaty)', compound: 'sulfur',
      threshold: 0.35, severeAt: 0.8,
      value: function (p) { return p.sulfur; },
      advice: 'Rest in copper-contact vessels, aerate, and blend down with clean ' +
        'refill-bourbon spirit; check cut points and yeast stress upstream.' },
    { id: 'over-oak', label: 'Over-oaked (bitter tannin)', compound: 'tannin',
      threshold: 1.0, severeAt: 1.45,
      value: function (p) { return p.tannin; },
      advice: 'Blend with younger refill-cask spirit; shorten future virgin-oak ' +
        'finishes and re-rack remaining stock into tired wood.' },
    { id: 'soapy', label: 'Soapy / waxy lactone excess', compound: 'lactone',
      threshold: 0.45, severeAt: 0.95,
      value: function (p) { return soapyIndex(p); },
      advice: 'Cut with brighter, higher-acid spirit; reduce virgin-oak share ' +
        'and consider a short wine-cask finish for lift.' },
    { id: 'raw-spirit', label: 'Raw / green aldehyde edge', compound: 'aldehyde',
      threshold: 0.55, severeAt: 0.95,
      value: function (p) { return p.aldehyde; },
      advice: 'More time in cask, or blend with older stock; review heads cut ' +
        'and fermentation length on the next run.' },
    { id: 'vinegary', label: 'Vinegary acid excess', compound: 'acid',
      threshold: 0.8, severeAt: 1.15,
      value: function (p) { return p.acid; },
      advice: 'Blend down with sweet, low-acid spirit and audit cask hygiene ' +
        'and warehouse temperature swings.' },
    { id: 'fiery', label: 'Fiery alcohol heat', compound: 'alcoholHeat',
      threshold: 0.85, severeAt: 1.15,
      value: function (p) { return p.alcoholHeat; },
      advice: 'Rest after reduction, marry longer before bottling, or bottle ' +
        'a touch lower in strength.' },
    { id: 'peat-overload', label: 'Peat overload (medicinal)', compound: 'phenol',
      threshold: 1.35, severeAt: 1.8,
      value: function (p) { return p.phenol; },
      advice: 'Blend with unpeated spirit in small steps; phenols dominate ' +
        'faster than dilution maths suggests.' },
    { id: 'flat', label: 'Flat / low fruit', compound: 'ester',
      threshold: 0.45, severeAt: 0.9,
      value: function (p) { return Math.max(0, 0.55 - p.ester); },
      advice: 'Add fruity young spirit or a wine-cask component; check yeast ' +
        'choice and fermentation temperature next season.' }
  ];

  function detectFaults(profile, opts) {
    opts = opts || {};
    var p = cloneProfile(profile);
    var faults = [];
    FAULT_RULES.forEach(function (rule) {
      var value = rule.value(p);
      if (value <= rule.threshold) return;
      var severity = clamp((value - rule.threshold) /
        Math.max(0.01, rule.severeAt - rule.threshold), 0.05, 1);
      faults.push({
        id: rule.id,
        label: rule.label,
        compound: rule.compound,
        value: value,
        threshold: rule.threshold,
        severity: severity,
        level: severity >= 0.75 ? 'severe' : severity >= 0.4 ? 'moderate' : 'mild',
        advice: rule.advice
      });
    });
    faults.sort(function (a, b) { return b.severity - a.severity; });
    return faults;
  }

  /* ---------------------------------------------------------------- *
   * consistencyScore(profile, houseStyle)
   * Distance to the house target, expressed as 0..100, with per-axis
   * and per-compound deviations so the blender sees what is off.
   * ---------------------------------------------------------------- */

  function consistencyScore(profile, houseStyle) {
    var p = cloneProfile(profile);
    var target = targetProfileFromStyle(houseStyle);
    var distance = profileDistance(p, target);
    var score = Math.round(clamp(100 - distance * 34, 0, 100));

    var deviations = COMPOUNDS.map(function (c) {
      return {
        compound: c, label: COMPOUND_LABELS[c],
        value: p[c], target: target[c], delta: p[c] - target[c],
        absDelta: Math.abs(p[c] - target[c])
      };
    }).sort(function (a, b) { return b.absDelta - a.absDelta; });

    var axes = styleAxesFromProfile(p);
    var targetAxes = styleAxesFromProfile(target);
    var axisDeviations = {};
    Object.keys(axes).forEach(function (a) {
      axisDeviations[a] = {
        value: axes[a], target: targetAxes[a], delta: axes[a] - targetAxes[a]
      };
    });

    return {
      score: score,
      distance: distance,
      target: target,
      deviations: deviations,
      worst: deviations[0] || null,
      axes: axes,
      targetAxes: targetAxes,
      axisDeviations: axisDeviations,
      verdict: score >= 88 ? 'On house style' : score >= 74 ? 'Close to house style' :
        score >= 58 ? 'Noticeably off style' : score >= 40 ? 'Off style' : 'Not the house at all'
    };
  }

  /* ---------------------------------------------------------------- *
   * Corrective blending components (fictional bench stocks)
   * ---------------------------------------------------------------- */

  var CORRECTIVES = [
    { id: 'clean-refill', label: 'Clean refill-bourbon spirit (12y)',
      profile: { ester: 0.62, aldehyde: 0.08, lactone: 0.42, phenol: 0.12,
        vanillin: 0.45, tannin: 0.34, sulfur: 0.02, acid: 0.24,
        alcoholHeat: 0.38, sugarSweet: 0.62 } },
    { id: 'fruity-young', label: 'Fruity young spirit (6y, wine cask)',
      profile: { ester: 1.25, aldehyde: 0.14, lactone: 0.35, phenol: 0.05,
        vanillin: 0.4, tannin: 0.4, sulfur: 0.03, acid: 0.48,
        alcoholHeat: 0.46, sugarSweet: 0.58 } },
    { id: 'sweet-sherry', label: 'Sweet sherry-butt spirit (15y)',
      profile: { ester: 0.7, aldehyde: 0.05, lactone: 0.38, phenol: 0.1,
        vanillin: 0.55, tannin: 0.72, sulfur: 0.04, acid: 0.3,
        alcoholHeat: 0.34, sugarSweet: 1.15 } },
    { id: 'peated', label: 'Peated spirit (10y)',
      profile: { ester: 0.45, aldehyde: 0.1, lactone: 0.3, phenol: 1.5,
        vanillin: 0.35, tannin: 0.4, sulfur: 0.08, acid: 0.22,
        alcoholHeat: 0.44, sugarSweet: 0.5 } },
    { id: 'old-soft', label: 'Old soft spirit (28y, refill)',
      profile: { ester: 0.55, aldehyde: 0.02, lactone: 0.5, phenol: 0.18,
        vanillin: 0.6, tannin: 0.55, sulfur: 0.01, acid: 0.34,
        alcoholHeat: 0.26, sugarSweet: 0.78 } },
    { id: 'bright-acid', label: 'Bright high-acid spirit (8y)',
      profile: { ester: 0.95, aldehyde: 0.12, lactone: 0.25, phenol: 0.04,
        vanillin: 0.3, tannin: 0.3, sulfur: 0.02, acid: 0.72,
        alcoholHeat: 0.42, sugarSweet: 0.45 } }
  ];

  /* ---------------------------------------------------------------- *
   * correctionPlan(profile, houseStyle, opts)
   * Grid-searches corrective additions (keeping at least minBase of
   * the original spirit) to minimise distance to the house target,
   * then explains the plan as bench actions. Fault-specific process
   * actions (copper rest, aeration…) are added when faults demand.
   * ---------------------------------------------------------------- */

  function correctionPlan(profile, houseStyle, opts) {
    opts = opts || {};
    var base = cloneProfile(profile);
    var target = targetProfileFromStyle(houseStyle);
    var minBase = clamp(opts.minBase == null ? 0.55 : opts.minBase, 0.1, 0.95);
    var current = consistencyScore(base, houseStyle);
    var faults = detectFaults(base);

    /* Greedy coordinate search over corrective fractions. */
    var fractions = CORRECTIVES.map(function () { return 0; });
    function predictedWith(fr) {
      var correctiveTotal = fr.reduce(function (s, v) { return s + v; }, 0);
      var items = [{ profile: base, weight: Math.max(minBase, 1 - correctiveTotal) }];
      CORRECTIVES.forEach(function (c, i) {
        if (fr[i] > 0) items.push({ profile: c.profile, weight: fr[i] });
      });
      return blendProfiles(items);
    }
    var bestDistance = profileDistance(base, target);
    var step = 0.16;
    for (var iter = 0; iter < 220 && step > 0.004; iter++) {
      var improved = false;
      for (var i = 0; i < CORRECTIVES.length; i++) {
        var total = fractions.reduce(function (s, v) { return s + v; }, 0);
        if (total + step > 1 - minBase + 1e-9) continue;
        var trial = fractions.slice();
        trial[i] += step;
        var d = profileDistance(predictedWith(trial), target);
        if (d < bestDistance - 1e-6) {
          fractions = trial; bestDistance = d; improved = true;
        }
      }
      if (!improved) step *= 0.55;
    }

    var predicted = predictedWith(fractions);
    var correctiveTotal = fractions.reduce(function (s, v) { return s + v; }, 0);
    var baseShare = 1 - correctiveTotal;
    var predictedConsistency = consistencyScore(predicted, houseStyle);
    var predictedFaults = detectFaults(predicted);

    var actions = [];
    CORRECTIVES.forEach(function (c, i) {
      if (fractions[i] < 0.01) return;
      actions.push({
        kind: 'blend',
        action: 'Blend in ' + Math.round(fractions[i] * 100) + '% ' + c.label,
        component: c.id, fraction: fractions[i],
        rationale: 'Moves the profile toward the house target without ' +
          'replacing the original spirit (kept at ' + Math.round(baseShare * 100) + '%).'
      });
    });
    faults.forEach(function (f) {
      if (f.id === 'sulfur') {
        actions.push({ kind: 'process', component: 'sulfur', fraction: 0,
          action: 'Copper-contact rest and gentle aeration before blending',
          rationale: 'Sulfur compounds bind to copper; blending alone dilutes slowly.' });
      }
      if (f.id === 'over-oak') {
        actions.push({ kind: 'process', component: 'tannin', fraction: 0,
          action: 'Re-rack remaining stock into refill wood today',
          rationale: 'Stops tannin extraction while the correction blend marries.' });
      }
      if (f.id === 'fiery') {
        actions.push({ kind: 'process', component: 'alcoholHeat', fraction: 0,
          action: 'Marry the corrected blend for at least 8 weeks before bottling',
          rationale: 'Heat integrates with time; bottling early locks it in.' });
      }
    });
    if (!actions.length) {
      actions.push({ kind: 'none', component: null, fraction: 0,
        action: 'No correction needed — release as house style',
        rationale: 'Profile already sits within tolerance of the target.' });
    }

    return {
      actions: actions,
      fractions: fractions.map(function (f, i) {
        return { component: CORRECTIVES[i].id, label: CORRECTIVES[i].label, fraction: f };
      }).filter(function (f) { return f.fraction >= 0.01; }),
      baseShare: baseShare,
      currentScore: current.score,
      predictedScore: predictedConsistency.score,
      improvement: predictedConsistency.score - current.score,
      currentDistance: current.distance,
      predictedDistance: bestDistance,
      predictedProfile: predicted,
      target: target,
      faultsBefore: faults,
      faultsAfter: predictedFaults,
      summary: predictedConsistency.score >= 85
        ? 'Correction brings the sample back on house style.'
        : predictedConsistency.score > current.score
          ? 'Correction helps materially; a second bench trial is advised.'
          : 'Blending alone cannot fix this sample — consider re-racking or downgrading.'
    };
  }

  /* ---------------------------------------------------------------- *
   * qcReport(profile, houseStyle, opts)
   * The full bench verdict: assay + faults + consistency + plan.
   * ---------------------------------------------------------------- */

  function qcReport(profile, houseStyle, opts) {
    opts = opts || {};
    var assay = assaySample(profile, opts);
    var faults = detectFaults(assay.measured);
    var consistency = consistencyScore(assay.measured, houseStyle);
    var plan = correctionPlan(assay.measured, houseStyle, opts);
    var worstSeverity = faults.length ? faults[0].severity : 0;

    var grade, verdict;
    if (!faults.length && consistency.score >= 85) {
      grade = 'A'; verdict = 'Pass — bottle as house style.';
    } else if (worstSeverity < 0.45 && consistency.score >= 68) {
      grade = 'B'; verdict = 'Conditional pass — minor correction, then bottle.';
    } else if (worstSeverity < 0.8 && plan.predictedScore >= 70) {
      grade = 'C'; verdict = 'Hold — apply the correction plan and re-assay.';
    } else {
      grade = 'D'; verdict = 'Fail — do not bottle under the house label.';
    }

    return {
      grade: grade,
      verdict: verdict,
      pass: grade === 'A' || grade === 'B',
      assay: assay,
      faults: faults,
      faultCount: faults.length,
      worstSeverity: worstSeverity,
      consistency: consistency,
      correction: plan,
      notes: assay.notes,
      estimatedScore: assay.estimatedScore,
      summary: 'Grade ' + grade + ' · consistency ' + consistency.score +
        '/100 (' + consistency.verdict + ') · ' + faults.length + ' fault(s)' +
        (faults.length ? ' led by ' + faults[0].label : '') + '. ' + verdict
    };
  }

  /* Fictional bench samples for the UI and for curious blenders. */
  var DEMO_SAMPLES = [
    { id: 'house-standard', label: 'House standard (on style)',
      profile: null /* filled from house style at mount time */ },
    { id: 'sulfur-cask', label: 'Cask F-114 — suspected sulfur',
      profile: { ester: 0.55, aldehyde: 0.18, lactone: 0.4, phenol: 0.25,
        vanillin: 0.5, tannin: 0.45, sulfur: 0.92, acid: 0.26,
        alcoholHeat: 0.48, sugarSweet: 0.6 } },
    { id: 'over-oaked', label: 'Virgin-oak finish — over-oaked?',
      profile: { ester: 0.5, aldehyde: 0.06, lactone: 0.95, phenol: 0.15,
        vanillin: 1.25, tannin: 1.5, sulfur: 0.05, acid: 0.2,
        alcoholHeat: 0.5, sugarSweet: 0.85 } },
    { id: 'soapy', label: 'Refill butt — soapy note reported',
      profile: { ester: 0.48, aldehyde: 0.1, lactone: 1.25, phenol: 0.08,
        vanillin: 0.55, tannin: 0.4, sulfur: 0.04, acid: 0.09,
        alcoholHeat: 0.4, sugarSweet: 0.7 } },
    { id: 'young-raw', label: 'Young spirit — raw edge',
      profile: { ester: 0.7, aldehyde: 0.85, lactone: 0.2, phenol: 0.3,
        vanillin: 0.18, tannin: 0.15, sulfur: 0.3, acid: 0.3,
        alcoholHeat: 0.92, sugarSweet: 0.45 } }
  ];

  /* ---------------------------------------------------------------- *
   * Browser UI
   * ---------------------------------------------------------------- */

  function mount(el, ctx) {
    ctx = ctx || {};
    var state = ctx.state || {};
    var houseStyle = state.houseStyle || { fruit: 0.6, peat: 0.2, oak: 0.5, sweet: 0.6 };
    var casks = Array.isArray(state.casks) ? state.casks.filter(function (c) {
      return c && c.profile;
    }) : [];

    var sampleButtons = DEMO_SAMPLES.map(function (s) {
      return '<button data-sample="' + esc(s.id) + '">' + esc(s.label) + '</button>';
    }).join('');
    var caskButtons = casks.slice(0, 8).map(function (c, i) {
      return '<button data-cask="' + i + '">Assay cask ' + esc(c.id) + '</button>';
    }).join('');

    el.innerHTML =
      '<div style="font-family:system-ui,sans-serif">' +
      '<p style="opacity:.85">The QC bench. Assay a sample (five replicates, real ' +
      'measurement noise), hunt faults, score it against the house style, and get a ' +
      'blending correction plan with a predicted profile.</p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0">' +
      sampleButtons + caskButtons + '</div>' +
      '<canvas width="880" height="320" style="width:100%;max-width:880px;' +
      'background:rgba(127,127,127,.08);border-radius:12px;display:block"></canvas>' +
      '<div data-role="report" style="font-size:13px;line-height:1.65;margin:10px 0"></div>' +
      '</div>';

    var reportEl = el.querySelector('[data-role="report"]');
    var canvas = el.querySelector('canvas');

    function drawChart(measured, target, predicted) {
      var g = canvas.getContext('2d');
      var W = canvas.width, H = canvas.height;
      g.clearRect(0, 0, W, H);
      var maxV = 1.6;
      var groupW = (W - 70) / COMPOUNDS.length;
      var baseY = H - 52, topY = 34;
      function Y(v) { return baseY - (baseY - topY) * clamp(v, 0, maxV) / maxV; }
      g.strokeStyle = 'rgba(127,127,127,.4)';
      g.beginPath(); g.moveTo(46, baseY); g.lineTo(W - 16, baseY); g.stroke();
      COMPOUNDS.forEach(function (c, i) {
        var x = 52 + i * groupW;
        var barW = Math.min(16, groupW / 4);
        g.fillStyle = '#b3541e';
        g.fillRect(x, Y(measured[c]), barW, baseY - Y(measured[c]));
        g.fillStyle = 'rgba(46,125,50,.8)';
        g.fillRect(x + barW + 2, Y(predicted[c]), barW, baseY - Y(predicted[c]));
        g.strokeStyle = '#333';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x - 2, Y(target[c]));
        g.lineTo(x + barW * 2 + 4, Y(target[c]));
        g.stroke();
        g.lineWidth = 1;
        g.fillStyle = '#888';
        g.font = '10px system-ui,sans-serif';
        g.save();
        g.translate(x + barW, baseY + 8);
        g.rotate(0.5);
        g.fillText(c, 0, 8);
        g.restore();
      });
      g.fillStyle = '#888';
      g.font = '12px system-ui,sans-serif';
      g.fillText('Measured (orange) · after correction (green) · house target (tick)', 52, 20);
    }

    function runReport(label, profile) {
      var report = qcReport(profile, houseStyle, {
        seed: Math.floor((ctx.rng ? ctx.rng() : Math.random()) * 1e9),
        replicates: 5
      });
      drawChart(report.assay.measured, report.consistency.target,
        report.correction.predictedProfile);

      var html = '<h3>' + esc(label) + ' — Grade ' + report.grade + '</h3>' +
        '<p>' + esc(report.summary) + '<br>Assay precision ' +
        Math.round(report.assay.precision * 100) + '% (' +
        esc(report.assay.precisionGrade) + ', mean CV ' +
        (report.assay.meanCv * 100).toFixed(1) + '%) · estimated score ' +
        report.estimatedScore + '/100 · notes: ' +
        esc(report.notes.slice(0, 5).map(function (n) { return n.note; }).join(', ') ||
          'none above threshold') + '</p>';

      if (report.faults.length) {
        html += '<b>Faults</b>' + report.faults.map(function (f) {
          return '<div>⚠️ <b>' + esc(f.label) + '</b> — ' + esc(f.level) +
            ' (severity ' + Math.round(f.severity * 100) + '%, value ' +
            f.value.toFixed(2) + ' vs threshold ' + f.threshold.toFixed(2) +
            ')<br><span style="opacity:.8">' + esc(f.advice) + '</span></div>';
        }).join('');
      } else {
        html += '<p>✅ No faults above threshold.</p>';
      }

      html += '<b>Biggest deviations from house style:</b> ' +
        report.consistency.deviations.slice(0, 3).map(function (d) {
          return esc(d.compound) + ' ' + (d.delta >= 0 ? '+' : '') + d.delta.toFixed(2);
        }).join(' · ');

      html += '<h3>Correction plan</h3><p>Consistency ' +
        report.correction.currentScore + ' → ' + report.correction.predictedScore +
        '/100. ' + esc(report.correction.summary) + '</p><ul>' +
        report.correction.actions.map(function (a) {
          return '<li>' + esc(a.action) + '<br><span style="opacity:.8">' +
            esc(a.rationale) + '</span></li>';
        }).join('') + '</ul>';

      reportEl.innerHTML = html;
      if (ctx.log) ctx.log('🔬 QC ' + label + ': grade ' + report.grade +
        ', consistency ' + report.consistency.score + '/100, ' +
        report.faultCount + ' fault(s).');
      return report;
    }

    function onClick(ev) {
      var sampleId = ev.target && ev.target.getAttribute &&
        ev.target.getAttribute('data-sample');
      var caskIdx = ev.target && ev.target.getAttribute &&
        ev.target.getAttribute('data-cask');
      if (sampleId) {
        var sample = DEMO_SAMPLES.filter(function (s) { return s.id === sampleId; })[0];
        if (sample) {
          runReport(sample.label,
            sample.profile || targetProfileFromStyle(houseStyle));
        }
      } else if (caskIdx != null && casks[Number(caskIdx)]) {
        var cask = casks[Number(caskIdx)];
        runReport('Cask ' + cask.id + ' (' + (cask.source || 'fictional') + ')',
          cask.profile);
      }
    }

    el.addEventListener('click', onClick);
    runReport('House standard (on style)', targetProfileFromStyle(houseStyle));

    return function cleanup() {
      el.removeEventListener('click', onClick);
      el.innerHTML = '';
    };
  }

  /* ---------------------------------------------------------------- *
   * Registration
   * ---------------------------------------------------------------- */

  var api = {
    assaySample: assaySample,
    detectFaults: detectFaults,
    consistencyScore: consistencyScore,
    correctionPlan: correctionPlan,
    measurementNoise: measurementNoise,
    qcReport: qcReport,
    targetProfileFromStyle: targetProfileFromStyle,
    styleAxesFromProfile: styleAxesFromProfile,
    soapyIndex: soapyIndex,
    noiseSigma: noiseSigma,
    COMPOUNDS: COMPOUNDS,
    COMPOUND_LABELS: COMPOUND_LABELS,
    ASSAY_CV: ASSAY_CV,
    CORRECTIVES: CORRECTIVES,
    DEMO_SAMPLES: DEMO_SAMPLES
  };

  var MOD = {
    id: 'quality-lab',
    title: 'Quality Lab',
    icon: '🔬',
    group: 'Empire',
    desc: 'QC bench: noisy compound assays, sulfur / over-oak / soapy fault ' +
      'detection, house-style consistency and blending correction plans.',
    mount: mount,
    api: api
  };

  if (typeof window !== 'undefined') {
    (window.DISTILLERY_MODULES = window.DISTILLERY_MODULES || []).push(MOD);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})();
