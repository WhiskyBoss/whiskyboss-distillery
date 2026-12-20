/*
 * WhiskyBoss Distillery + IB — Still House (site #1007)
 * =====================================================
 * Copper pot stills: shape-driven reflux, the spirit-run curve (ABV and
 * congener concentrations against the fraction collected), and the
 * stillman's cut points. Heads carry aldehydes and sulfur, hearts are
 * the prize, tails bring phenols and heavy oils. A finished run turns
 * ctx.state.wash into ctx.state.newMake for the cask warehouse.
 *
 * Pure logic lives in `api` (no DOM, testable in Node); the browser UI
 * is built only inside mount(). Distillation chemistry comes from the
 * shared engine (window.WB_ENGINE / ../js/engine.js).
 *
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
 */
(function (global) {
  'use strict';

  var E = (typeof window !== 'undefined' && window.WB_ENGINE) ||
    (typeof require !== 'undefined' ? require('../js/engine.js') : null);

  function clamp(v, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) v = lo;
    return v < lo ? lo : (v > hi ? hi : v);
  }
  function round(v, dp) {
    var f = Math.pow(10, dp == null ? 2 : dp);
    return Math.round(v * f) / f;
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ------------------------------------------------------------------ *
   * The stills. Reflux is the fraction of vapour that condenses on the
   * neck and runs back into the pot: tall necks and boil balls raise
   * it (lighter, cleaner spirit), short squat stills lower it (heavy,
   * oily, characterful spirit). Copper contact scrubs sulfur.
   * ------------------------------------------------------------------ */

  var STILLS = {
    'Tall lantern neck': {
      reflux: 0.82, copperContact: 0.9, chargeLiters: 12000,
      neckHeightM: 4.6, runHours: 7.5, energyPerRun: 640,
      character: 'Light, floral, elegant — the Speyside-style silhouette.',
      bestFor: 'Fruity unpeated wash'
    },
    'Onion shape': {
      reflux: 0.58, copperContact: 0.75, chargeLiters: 15000,
      neckHeightM: 3.1, runHours: 6.5, energyPerRun: 580,
      character: 'Balanced and rounded, a gentle reflux with real body.',
      bestFor: 'House-style all-rounder'
    },
    'Boil-ball still': {
      reflux: 0.7, copperContact: 0.85, chargeLiters: 10000,
      neckHeightM: 3.8, runHours: 7, energyPerRun: 610,
      character: 'The sphere knocks back heavy oils; clean but not thin.',
      bestFor: 'Ester-rich ferments'
    },
    'Short squat pot': {
      reflux: 0.28, copperContact: 0.5, chargeLiters: 9000,
      neckHeightM: 1.9, runHours: 5.5, energyPerRun: 520,
      character: 'Heavy, oily, meaty spirit that needs long cask years.',
      bestFor: 'Peated wash, old-age releases'
    },
    'Straight-neck workhorse': {
      reflux: 0.45, copperContact: 0.62, chargeLiters: 20000,
      neckHeightM: 2.6, runHours: 8, energyPerRun: 700,
      character: 'Big charges, honest spirit, no frills.',
      bestFor: 'Volume production'
    },
    'Worm-tub veteran': {
      reflux: 0.35, copperContact: 0.95, chargeLiters: 8000,
      neckHeightM: 2.2, runHours: 6, energyPerRun: 560,
      character: 'Worm condenser keeps weight and wax; copper scrubs sulfur hard.',
      bestFor: 'Waxy, old-fashioned spirit'
    }
  };

  var DEFAULTS = {
    still: 'Onion shape', cutStart: 0.18, cutEnd: 0.72,
    runSpeed: 0.5, chargeLiters: 10000
  };

  function stillShapes() {
    return Object.keys(STILLS).map(function (name) {
      var s = STILLS[name];
      return {
        name: name, reflux: s.reflux, copperContact: s.copperContact,
        chargeLiters: s.chargeLiters, neckHeightM: s.neckHeightM,
        runHours: s.runHours, energyPerRun: s.energyPerRun,
        character: s.character, bestFor: s.bestFor,
        lightness: round(s.reflux * 0.7 + s.copperContact * 0.3, 3)
      };
    }).sort(function (a, b) { return b.lightness - a.lightness; });
  }

  /* Effective reflux for a run: still geometry, how hard the stillman
   * drives the boil (fast runs entrain heavy congeners and defeat
   * reflux), and charge strength (stronger low wines reflux less). */
  function refluxModel(stillName, runSpeed, chargeAbv) {
    var still = STILLS[stillName] || STILLS[DEFAULTS.still];
    var speed = clamp(runSpeed == null ? 0.5 : runSpeed, 0, 1);
    var abv = clamp(chargeAbv == null ? 8 : chargeAbv, 2, 30);
    var speedPenalty = speed * speed * 0.34;
    var strengthPenalty = clamp((abv - 8) * 0.008, -0.04, 0.16);
    var effective = clamp(still.reflux - speedPenalty - strengthPenalty + 0.08, 0.02, 0.97);
    return {
      still: stillName in STILLS ? stillName : DEFAULTS.still,
      geometricReflux: still.reflux,
      runSpeed: speed,
      chargeAbv: abv,
      speedPenalty: round(speedPenalty, 3),
      strengthPenalty: round(strengthPenalty, 3),
      effectiveReflux: round(effective, 3),
      copperContact: still.copperContact,
      sulfurScrubbing: round(clamp(still.copperContact * (1 - speed * 0.45), 0, 1), 3),
      predictedSpiritAbv: round(clamp(56 + effective * 16, 50, 80), 1),
      style: effective > 0.68 ? 'light & floral'
        : effective > 0.48 ? 'balanced'
        : effective > 0.3 ? 'full-bodied' : 'heavy & oily'
    };
  }

  /* ------------------------------------------------------------------ *
   * Wash handling. The still-house charges ctx.state.wash when the
   * fermentation hall has brewed one; otherwise it falls back to a
   * house-standard wash so the module always works standalone.
   * ------------------------------------------------------------------ */

  function defaultWash() {
    var r = E.ferment({ barley: 'Concerto-style', yeast: 'Distillers M-style', tempC: 28, days: 3, peatPpm: 0 });
    return {
      profile: r.profile, washAbv: round(r.washAbv, 2),
      barley: 'Concerto-style', yeast: 'Distillers M-style', peatPpm: 0,
      liters: 26000, yieldLitersPerTonne: round(r.yieldLitersPerTonne, 1),
      tonnes: 5, costBasis: 0, isDefault: true
    };
  }

  function chargeFromState(state) {
    if (state && state.wash && state.wash.profile) {
      var w = state.wash;
      return {
        profile: E.cloneProfile(w.profile),
        washAbv: clamp(w.washAbv == null ? 8 : w.washAbv, 2, 12),
        barley: w.barley || 'Concerto-style',
        yeast: w.yeast || 'Distillers M-style',
        peatPpm: clamp(w.peatPpm || 0, 0, 80),
        liters: Math.max(0, w.liters || 0),
        yieldLitersPerTonne: w.yieldLitersPerTonne || 350,
        tonnes: w.tonnes || 5,
        costBasis: w.costBasis || 0,
        isDefault: false
      };
    }
    return defaultWash();
  }

  function normalizeOpts(rawOpts, wash) {
    rawOpts = rawOpts || {};
    var still = STILLS[rawOpts.still] ? rawOpts.still : DEFAULTS.still;
    var cutStart = clamp(rawOpts.cutStart == null ? DEFAULTS.cutStart : rawOpts.cutStart, 0.02, 0.6);
    var cutEnd = clamp(rawOpts.cutEnd == null ? DEFAULTS.cutEnd : rawOpts.cutEnd, 0.3, 0.98);
    if (cutEnd <= cutStart + 0.05) cutEnd = clamp(cutStart + 0.05, 0.3, 0.98);
    var maxCharge = wash && wash.liters > 0 ? wash.liters : 40000;
    return {
      still: still,
      cutStart: cutStart,
      cutEnd: cutEnd,
      runSpeed: clamp(rawOpts.runSpeed == null ? DEFAULTS.runSpeed : rawOpts.runSpeed, 0, 1),
      chargeLiters: clamp(rawOpts.chargeLiters == null ? DEFAULTS.chargeLiters : rawOpts.chargeLiters, 500, Math.max(500, maxCharge))
    };
  }

  /* ------------------------------------------------------------------ *
   * The spirit-run curve. As the run progresses the pot depletes: ABV
   * in the spirit safe falls along a smooth decay, volatile aldehydes
   * and sulfur front-load into the heads, esters peak early in the
   * hearts, and phenols / heavy oils climb into the tails. Fraction 0
   * is the first drop off the condenser; fraction 1 is feints.
   * ------------------------------------------------------------------ */

  function spiritRunCurve(wash, rawOpts) {
    wash = wash && wash.profile ? wash : defaultWash();
    var o = normalizeOpts(rawOpts, wash);
    var rm = refluxModel(o.still, o.runSpeed, wash.washAbv);
    var p = wash.profile;
    var points = [];
    var N = 60;
    var startAbv = clamp(64 + rm.effectiveReflux * 14 + wash.washAbv * 0.5, 60, 86);
    var endAbv = clamp(18 + rm.effectiveReflux * 8, 12, 34);
    var runMinutes = (STILLS[o.still].runHours * 60) * (1.25 - o.runSpeed * 0.5);

    for (var i = 0; i <= N; i++) {
      var f = i / N;
      // ABV decay: gentle through the hearts, collapsing in the tails.
      var abv = endAbv + (startAbv - endAbv) * Math.exp(-2.35 * Math.pow(f, 1.35));
      // Congener shapes across the run (relative concentration).
      var aldehyde = (p.aldehyde || 0) * 2.6 * Math.exp(-5.2 * f) + 0.02;
      var sulfur = (p.sulfur || 0) * 2.2 * Math.exp(-4.1 * f) *
        (1 - rm.sulfurScrubbing * 0.55) + 0.01;
      var ester = (p.ester || 0) * (0.55 + 1.15 * Math.exp(-Math.pow(f - 0.3, 2) / 0.09)) *
        (1 - rm.effectiveReflux * 0.18);
      var phenol = (p.phenol || 0) * (0.35 + 1.5 * Math.pow(f, 2.2));
      var acid = (p.acid || 0) * (0.7 + 0.9 * Math.pow(f, 2));
      var zone = f < o.cutStart ? 'heads' : (f <= o.cutEnd ? 'hearts' : 'tails');
      points.push({
        fraction: round(f, 3),
        tMinutes: round(f * runMinutes, 0),
        abv: round(abv, 1),
        vapourTempC: round(clamp(92 - abv * 0.22, 76, 99), 1),
        aldehyde: round(aldehyde, 3),
        sulfur: round(sulfur, 3),
        ester: round(ester, 3),
        phenol: round(phenol, 3),
        acid: round(acid, 3),
        flowLitersPerHour: round(clamp(420 * (1 - f * 0.55) * (0.6 + o.runSpeed), 40, 900), 0),
        zone: zone
      });
    }
    return {
      opts: o, points: points, reflux: rm,
      startAbv: round(startAbv, 1), endAbv: round(endAbv, 1),
      runMinutes: round(runMinutes, 0)
    };
  }

  /* Average a curve quantity over a fraction window. */
  function windowAverage(points, key, from, to) {
    var sum = 0, n = 0;
    points.forEach(function (pt) {
      if (pt.fraction >= from && pt.fraction <= to) { sum += pt[key]; n++; }
    });
    return n ? sum / n : 0;
  }

  /* ------------------------------------------------------------------ *
   * Cut analysis: what the chosen cut points actually collect, using
   * the engine's distill() for the authoritative new-make profile.
   * ------------------------------------------------------------------ */

  function cutAnalysis(wash, rawOpts) {
    wash = wash && wash.profile ? wash : defaultWash();
    var o = normalizeOpts(rawOpts, wash);
    var rm = refluxModel(o.still, o.runSpeed, wash.washAbv);
    var curve = spiritRunCurve(wash, o);
    var result = E.distill(
      { profile: wash.profile, yieldLitersPerTonne: wash.yieldLitersPerTonne || 350 },
      { reflux: rm.effectiveReflux, cutStart: o.cutStart, cutEnd: o.cutEnd });

    var hearts = o.cutEnd - o.cutStart;
    var heads = o.cutStart;
    var tails = 1 - o.cutEnd;
    var heartsAbv = windowAverage(curve.points, 'abv', o.cutStart, o.cutEnd);
    var headsAldehyde = windowAverage(curve.points, 'aldehyde', 0, o.cutStart);
    var heartsAldehyde = windowAverage(curve.points, 'aldehyde', o.cutStart, o.cutEnd);
    var tailsPhenol = windowAverage(curve.points, 'phenol', o.cutEnd, 1);
    var heartsPhenol = windowAverage(curve.points, 'phenol', o.cutStart, o.cutEnd);

    // Quality judgement: clean hearts, retained fruit, sane strength.
    var prof = result.profile;
    var quality = clamp(
      58 + prof.ester * 16 + hearts * 12
      - prof.aldehyde * 34 - prof.sulfur * 30
      - Math.max(0, prof.phenol - 1.1) * 12
      - Math.max(0, 0.3 - hearts) * 55
      - Math.max(0, hearts - 0.72) * 26, 5, 99);

    var verdicts = [];
    if (o.cutStart < 0.08) verdicts.push('Greedy heads cut — aldehydes and solvent notes will haunt the new-make.');
    if (o.cutStart > 0.35) verdicts.push('Very cautious heads cut: clean spirit, but you are throwing fruit into the feints tank.');
    if (o.cutEnd > 0.88) verdicts.push('Deep tails cut — heavy oils and feinty funk ride into the hearts.');
    if (o.cutEnd < 0.5) verdicts.push('Early tails cut: light spirit, poor yield, feints tank overflowing.');
    if (!verdicts.length) verdicts.push('A stillman\'s cut: clean hearts with character intact.');

    return {
      opts: o,
      reflux: rm,
      profile: result.profile,
      spiritAbv: round(result.spiritAbv, 1),
      heartsFraction: round(hearts, 3),
      headsFraction: round(heads, 3),
      tailsFraction: round(tails, 3),
      heartsAbvOnCurve: round(heartsAbv, 1),
      headsAldehyde: round(headsAldehyde, 3),
      heartsAldehyde: round(heartsAldehyde, 3),
      heartsPhenol: round(heartsPhenol, 3),
      tailsPhenol: round(tailsPhenol, 3),
      newMakeLitersPerTonne: round(result.newMakeLitersPerTonne, 0),
      quality: round(quality, 1),
      verdicts: verdicts
    };
  }

  /* Yield and losses for a concrete charge volume. Alcohol is tracked
   * in litres of pure alcohol (LPA) so heads/tails losses are honest. */
  function spiritYield(wash, rawOpts) {
    wash = wash && wash.profile ? wash : defaultWash();
    var o = normalizeOpts(rawOpts, wash);
    var analysis = cutAnalysis(wash, o);
    var chargeLpa = o.chargeLiters * wash.washAbv / 100;
    // Recovery: a pot still never gets every drop of alcohol over.
    var recovery = clamp(0.86 + analysis.reflux.effectiveReflux * 0.08 - o.runSpeed * 0.04, 0.7, 0.97);
    var recoveredLpa = chargeLpa * recovery;
    var heartsLpa = recoveredLpa * analysis.heartsFraction /
      Math.max(0.2, analysis.heartsFraction + analysis.headsFraction * 1.35 + analysis.tailsFraction * 0.55);
    var newMakeLiters = heartsLpa / (analysis.spiritAbv / 100);
    var feintsLiters = Math.max(0, (recoveredLpa - heartsLpa) / 0.32);
    return {
      chargeLiters: o.chargeLiters,
      chargeAbv: wash.washAbv,
      chargeLpa: round(chargeLpa, 0),
      recoveryPct: round(recovery * 100, 1),
      heartsLpa: round(heartsLpa, 0),
      newMakeLiters: round(newMakeLiters, 0),
      spiritAbv: analysis.spiritAbv,
      feintsLiters: round(feintsLiters, 0),
      spentLeesLiters: round(o.chargeLiters * 0.9, 0),
      litersPerTonne: wash.tonnes ? round(newMakeLiters / wash.tonnes * (wash.liters / Math.max(1, o.chargeLiters)), 0) : null,
      bourbonBarrels: round(newMakeLiters / 200, 2)
    };
  }

  function headsTailsLoss(wash, rawOpts) {
    wash = wash && wash.profile ? wash : defaultWash();
    var o = normalizeOpts(rawOpts, wash);
    var y = spiritYield(wash, o);
    var analysis = cutAnalysis(wash, o);
    // Heads are alcohol-rich, tails alcohol-poor; weight accordingly.
    var headsShare = analysis.headsFraction * 1.35;
    var tailsShare = analysis.tailsFraction * 0.55;
    var denom = Math.max(0.01, headsShare + tailsShare);
    var feintsLpa = Math.max(0, y.chargeLpa * (y.recoveryPct / 100) - y.heartsLpa);
    var headsLpa = feintsLpa * headsShare / denom;
    var tailsLpa = feintsLpa * tailsShare / denom;
    var unrecoveredLpa = Math.max(0, y.chargeLpa - y.heartsLpa - feintsLpa);
    return {
      headsLpa: round(headsLpa, 0),
      tailsLpa: round(tailsLpa, 0),
      feintsLpa: round(feintsLpa, 0),
      unrecoveredLpa: round(unrecoveredLpa, 0),
      heartsLpa: y.heartsLpa,
      lossPctOfCharge: round(clamp((feintsLpa + unrecoveredLpa) / Math.max(1, y.chargeLpa) * 100, 0, 100), 1),
      feintsRecycledNote: 'Heads and tails return to the feints tank and are ' +
        'redistilled with the next charge — only the unrecovered fraction is truly lost.'
    };
  }

  /* Operating cost of one run: energy, cooling water, labour, copper
   * wear. Wash cost itself was paid in the fermentation hall. */
  function runCost(wash, rawOpts) {
    wash = wash && wash.profile ? wash : defaultWash();
    var o = normalizeOpts(rawOpts, wash);
    var still = STILLS[o.still];
    var scale = o.chargeLiters / still.chargeLiters;
    var energy = still.energyPerRun * scale * (0.8 + o.runSpeed * 0.5);
    var cooling = 120 * scale * (1.2 - o.runSpeed * 0.4);
    var labour = 340 * (still.runHours / 7) * (1.15 - o.runSpeed * 0.3);
    var copperWear = 85 * scale * still.copperContact;
    var total = energy + cooling + labour + copperWear;
    var y = spiritYield(wash, o);
    return {
      breakdown: {
        energy: round(energy, 0), coolingWater: round(cooling, 0),
        labour: round(labour, 0), copperWear: round(copperWear, 0)
      },
      total: round(total, 0),
      costPerLiterNewMake: round(total / Math.max(1, y.newMakeLiters), 2),
      runHours: round(still.runHours * (1.25 - o.runSpeed * 0.5), 1)
    };
  }

  /* Compare every still on the same wash and cuts. */
  function stillComparison(wash, rawOpts) {
    wash = wash && wash.profile ? wash : defaultWash();
    return Object.keys(STILLS).map(function (name) {
      var trial = Object.assign({}, rawOpts || {}, { still: name });
      var a = cutAnalysis(wash, trial);
      var y = spiritYield(wash, trial);
      var c = runCost(wash, trial);
      return {
        still: name,
        effectiveReflux: a.reflux.effectiveReflux,
        style: a.reflux.style,
        spiritAbv: a.spiritAbv,
        ester: round(a.profile.ester, 3),
        sulfur: round(a.profile.sulfur, 3),
        phenol: round(a.profile.phenol, 3),
        newMakeLiters: y.newMakeLiters,
        runCost: c.total,
        quality: a.quality
      };
    }).sort(function (x, y2) { return y2.quality - x.quality; });
  }

  /* Search cut points for the best quality/yield compromise. */
  function optimalCuts(wash, rawOpts) {
    wash = wash && wash.profile ? wash : defaultWash();
    var best = null;
    for (var s = 0.04; s <= 0.42; s += 0.02) {
      for (var e = 0.45; e <= 0.95; e += 0.025) {
        if (e <= s + 0.15) continue;
        var trial = Object.assign({}, rawOpts || {}, { cutStart: s, cutEnd: e });
        var a = cutAnalysis(wash, trial);
        // Quality counts double; yield keeps the accountants calm.
        var score = a.quality * 1.6 + a.heartsFraction * 34;
        if (!best || score > best.score) {
          best = {
            cutStart: round(s, 3), cutEnd: round(e, 3),
            quality: a.quality, heartsFraction: a.heartsFraction,
            spiritAbv: a.spiritAbv, score: round(score, 1)
          };
        }
      }
    }
    return best;
  }

  /* Build the new-make record stored in ctx.state.newMake. Pure. */
  function makeNewMake(wash, rawOpts, year) {
    wash = wash && wash.profile ? wash : defaultWash();
    var o = normalizeOpts(rawOpts, wash);
    var a = cutAnalysis(wash, o);
    var y = spiritYield(wash, o);
    var c = runCost(wash, o);
    return {
      profile: a.profile,
      spiritAbv: a.spiritAbv,
      liters: y.newMakeLiters,
      still: o.still,
      cutStart: o.cutStart,
      cutEnd: o.cutEnd,
      heartsFraction: a.heartsFraction,
      quality: a.quality,
      barley: wash.barley,
      yeast: wash.yeast,
      peatPpm: wash.peatPpm,
      chargeLiters: o.chargeLiters,
      costBasis: c.total,
      distilledYear: year == null ? null : year
    };
  }

  var api = {
    spiritRunCurve: spiritRunCurve,
    cutAnalysis: cutAnalysis,
    refluxModel: refluxModel,
    stillShapes: stillShapes,
    spiritYield: spiritYield,
    headsTailsLoss: headsTailsLoss,
    runCost: runCost,
    stillComparison: stillComparison,
    optimalCuts: optimalCuts,
    makeNewMake: makeNewMake,
    defaultWash: defaultWash,
    chargeFromState: chargeFromState,
    normalizeOpts: normalizeOpts,
    STILLS: STILLS,
    DEFAULTS: DEFAULTS
  };

  /* ------------------------------------------------------------------ *
   * Browser UI
   * ------------------------------------------------------------------ */

  function profileBars(profile) {
    return E.COMPOUNDS.map(function (c) {
      var v = clamp(profile[c] || 0, 0, 2);
      var pct = Math.round(v / 2 * 100);
      return '<div style="display:flex;align-items:center;gap:8px;font-size:12px">' +
        '<span style="width:92px;text-align:right;color:var(--mut)">' + c + '</span>' +
        '<span style="flex:1;background:#120b05;border:1px solid var(--line);border-radius:6px;height:10px;overflow:hidden">' +
        '<span style="display:block;height:100%;width:' + pct + '%;background:var(--acc)"></span></span>' +
        '<span style="width:38px">' + v.toFixed(2) + '</span></div>';
    }).join('');
  }

  function drawRun(canvas, curve, o) {
    var g = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height;
    g.clearRect(0, 0, W, H);
    var padL = 46, padR = 16, padT = 22, padB = 30;
    var iw = W - padL - padR, ih = H - padT - padB;
    function X(f) { return padL + iw * f; }
    function Y(abv) { return padT + ih * (1 - abv / 90); }

    // Zone bands: heads / hearts / tails.
    var bands = [
      [0, o.cutStart, 'rgba(255,138,122,0.16)', 'HEADS'],
      [o.cutStart, o.cutEnd, 'rgba(87,230,163,0.13)', 'HEARTS'],
      [o.cutEnd, 1, 'rgba(201,171,124,0.16)', 'TAILS']
    ];
    g.font = '11px Georgia,serif';
    bands.forEach(function (b) {
      g.fillStyle = b[2];
      g.fillRect(X(b[0]), padT, X(b[1]) - X(b[0]), ih);
      g.fillStyle = '#f7ead2';
      if (X(b[1]) - X(b[0]) > 52) g.fillText(b[3], X(b[0]) + 6, padT + 14);
    });

    g.strokeStyle = '#5a3d1e'; g.fillStyle = '#c9ab7c'; g.lineWidth = 1;
    [0, 20, 40, 60, 80].forEach(function (abv) {
      g.beginPath(); g.moveTo(padL, Y(abv)); g.lineTo(padL + iw, Y(abv)); g.stroke();
      g.fillText(abv + '%', 10, Y(abv) + 4);
    });
    [0, 0.25, 0.5, 0.75, 1].forEach(function (f) {
      g.fillText(Math.round(f * 100) + '% of run', X(f) - 24, H - 10);
    });

    function line(key, scale, color, width) {
      g.strokeStyle = color; g.lineWidth = width; g.beginPath();
      curve.points.forEach(function (p, i) {
        var x = X(p.fraction), y = Y(clamp(p[key] * scale, 0, 90));
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.stroke();
    }
    line('abv', 1, '#e8a33d', 2.5);
    line('aldehyde', 38, '#ff8a7a', 2);
    line('ester', 34, '#8fd0a8', 2);
    line('phenol', 34, '#c9ab7c', 2);

    g.fillStyle = '#e8a33d'; g.fillText('— ABV', padL + 6, 14);
    g.fillStyle = '#ff8a7a'; g.fillText('— aldehyde ×38', padL + 64, 14);
    g.fillStyle = '#8fd0a8'; g.fillText('— ester ×34', padL + 180, 14);
    g.fillStyle = '#c9ab7c'; g.fillText('— phenol ×34', padL + 282, 14);

    // Cut markers.
    g.strokeStyle = '#f7ead2'; g.lineWidth = 1.5;
    [o.cutStart, o.cutEnd].forEach(function (f) {
      g.beginPath(); g.moveTo(X(f), padT); g.lineTo(X(f), padT + ih); g.stroke();
    });
  }

  function mount(el, ctx) {
    var state = ctx.state;
    var wash = chargeFromState(state);
    var maxCharge = Math.max(2000, Math.min(40000, wash.liters || 26000));

    el.innerHTML =
      '<p style="color:var(--mut)">Charge the wash, pick a copper silhouette, and make the cuts. ' +
      'Heads carry green aldehydes, tails carry peat and heavy oils — the hearts in between ' +
      'become new-make spirit for the warehouse.</p>' +
      '<div id="sWashInfo" style="margin-bottom:8px"></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:end">' +
      '<label>Still<br><select id="sStill">' +
      Object.keys(STILLS).map(function (n) {
        return '<option' + (n === DEFAULTS.still ? ' selected' : '') + '>' + esc(n) + '</option>';
      }).join('') + '</select></label>' +
      '<label>Heads cut <span id="sCutStartV"></span><br><input id="sCutStart" type="range" min="0.02" max="0.55" step="0.01"></label>' +
      '<label>Tails cut <span id="sCutEndV"></span><br><input id="sCutEnd" type="range" min="0.35" max="0.97" step="0.01"></label>' +
      '<label>Run speed <span id="sSpeedV"></span><br><input id="sSpeed" type="range" min="0" max="1" step="0.05"></label>' +
      '<label>Charge <span id="sChargeV"></span><br><input id="sCharge" type="range" min="1000" max="' + maxCharge + '" step="500"></label>' +
      '</div>' +
      '<div style="margin:8px 0">' +
      '<button id="sRun">🔥 Run the still</button>' +
      '<button id="sOpt">✂️ Stillman\'s optimal cuts</button>' +
      '<button id="sReload">↻ Reload wash from state</button>' +
      '<span id="sMsg" style="color:var(--acc2);margin-left:8px"></span></div>' +
      '<canvas id="sCanvas" width="860" height="320"></canvas>' +
      '<div id="sSummary" style="margin:10px 0"></div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px">' +
      '<div><h3>New-make profile</h3><div id="sProfile"></div><div id="sNotes" style="color:var(--mut);font-size:13px;margin-top:6px"></div></div>' +
      '<div><h3>Yield &amp; losses</h3><div id="sYield"></div></div>' +
      '</div>' +
      '<h3>Every still on this wash</h3><div id="sTable"></div>' +
      '<div id="sStored" style="margin-top:10px;color:var(--mut)"></div>';

    function $(id) { return el.querySelector('#' + id); }
    var inputs = {
      still: $('sStill'), cutStart: $('sCutStart'), cutEnd: $('sCutEnd'),
      speed: $('sSpeed'), charge: $('sCharge')
    };
    inputs.cutStart.value = DEFAULTS.cutStart;
    inputs.cutEnd.value = DEFAULTS.cutEnd;
    inputs.speed.value = DEFAULTS.runSpeed;
    inputs.charge.value = Math.min(DEFAULTS.chargeLiters, maxCharge);

    function readOpts() {
      return normalizeOpts({
        still: inputs.still.value,
        cutStart: parseFloat(inputs.cutStart.value),
        cutEnd: parseFloat(inputs.cutEnd.value),
        runSpeed: parseFloat(inputs.speed.value),
        chargeLiters: parseFloat(inputs.charge.value)
      }, wash);
    }

    function table(headers, rows) {
      return '<table><tr>' + headers.map(function (h) {
        return '<th>' + esc(h) + '</th>';
      }).join('') + '</tr>' + rows.map(function (r) {
        return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
      }).join('') + '</table>';
    }

    function render() {
      var o = readOpts();
      $('sCutStartV').textContent = Math.round(o.cutStart * 100) + '%';
      $('sCutEndV').textContent = Math.round(o.cutEnd * 100) + '%';
      $('sSpeedV').textContent = o.runSpeed < 0.33 ? 'gentle' : (o.runSpeed < 0.7 ? 'steady' : 'hard & fast');
      $('sChargeV').textContent = o.chargeLiters.toLocaleString() + ' L';

      $('sWashInfo').innerHTML = wash.isDefault
        ? '⚠️ No brewed wash in state — running the <strong>house-standard wash</strong> (' +
          esc(wash.barley) + ' × ' + esc(wash.yeast) + ', ' + wash.washAbv + '% ABV). ' +
          'Brew a batch in the fermentation hall for your own recipe.'
        : '🛢 Charging your wash: <strong>' + esc(wash.barley) + ' × ' + esc(wash.yeast) +
          '</strong>, ' + wash.washAbv + '% ABV, peat ' + wash.peatPpm + ' ppm, ' +
          Math.round(wash.liters).toLocaleString() + ' L available.';

      var curve = spiritRunCurve(wash, o);
      var a = cutAnalysis(wash, o);
      var y = spiritYield(wash, o);
      var loss = headsTailsLoss(wash, o);
      var cost = runCost(wash, o);
      drawRun($('sCanvas'), curve, o);

      $('sSummary').innerHTML =
        '<strong>' + esc(o.still) + '</strong> (' + esc(STILLS[o.still].character) + ') — ' +
        'effective reflux <strong>' + a.reflux.effectiveReflux.toFixed(2) + '</strong> (' +
        a.reflux.style + '), hearts <strong>' + Math.round(a.heartsFraction * 100) +
        '%</strong> of the run at <strong>' + a.spiritAbv.toFixed(1) + '% ABV</strong>, ' +
        'quality <strong>' + a.quality.toFixed(0) + '/100</strong>, run time ~' +
        cost.runHours + ' h, operating cost ' + ctx.money(cost.total) + '.' +
        '<div style="color:var(--mut)">' + a.verdicts.map(esc).join(' ') + '</div>';

      $('sProfile').innerHTML = profileBars(a.profile);
      var notes = E.tastingNotes(a.profile).slice(0, 5);
      $('sNotes').textContent = notes.length
        ? 'New-make nose: ' + notes.map(function (n) { return n.note; }).join(', ') + '.'
        : 'New-make nose: clean and quiet.';

      $('sYield').innerHTML = table(['Measure', 'Value'], [
        ['Charge', y.chargeLiters.toLocaleString() + ' L at ' + y.chargeAbv + '% ABV'],
        ['Alcohol in charge', y.chargeLpa.toLocaleString() + ' LPA'],
        ['Recovery', y.recoveryPct + '%'],
        ['<strong>New-make collected</strong>', '<strong>' + y.newMakeLiters.toLocaleString() +
          ' L at ' + y.spiritAbv + '% ABV</strong>'],
        ['Bourbon barrels filled', y.bourbonBarrels],
        ['Heads to feints', loss.headsLpa + ' LPA'],
        ['Tails to feints', loss.tailsLpa + ' LPA'],
        ['Truly unrecovered', loss.unrecoveredLpa + ' LPA (' + loss.lossPctOfCharge + '% of charge)'],
        ['Run cost per litre', '£' + cost.costPerLiterNewMake.toFixed(2)]
      ]) + '<p style="color:var(--mut);font-size:12px">' + esc(loss.feintsRecycledNote) + '</p>';

      $('sTable').innerHTML = table(
        ['Still', 'Reflux', 'Style', 'ABV', 'Ester', 'Sulfur', 'New-make L', 'Quality'],
        stillComparison(wash, o).map(function (r) {
          return [esc(r.still), r.effectiveReflux, esc(r.style), r.spiritAbv,
            r.ester, r.sulfur, r.newMakeLiters.toLocaleString(),
            '<strong>' + r.quality + '</strong>'];
        }));

      $('sStored').innerHTML = state.newMake
        ? '🥃 Stored new-make: ' + Math.round(state.newMake.liters).toLocaleString() +
          ' L at ' + Number(state.newMake.spiritAbv).toFixed(1) + '% ABV from the ' +
          esc(state.newMake.still || 'still') + ' (distilled ' +
          (state.newMake.distilledYear || '—') + '). Fill casks in the warehouse.'
        : '🥃 No new-make stored yet — run the still to make spirit.';
      return { analysis: a, yield: y, cost: cost, opts: o };
    }

    render();
    ['still', 'cutStart', 'cutEnd', 'speed', 'charge'].forEach(function (k) {
      inputs[k].addEventListener('input', render);
      inputs[k].addEventListener('change', render);
    });

    $('sRun').addEventListener('click', function () {
      var o = readOpts();
      var nm = makeNewMake(wash, o, state.year);
      if (!ctx.spend(nm.costBasis, 'Spirit run: ' + o.still)) {
        $('sMsg').textContent = 'Not enough cash for the run (' + ctx.money(nm.costBasis) + ').';
        return;
      }
      // Merge with any spirit already waiting, volume-weighted.
      if (state.newMake && state.newMake.liters > 0) {
        var old = state.newMake;
        var totalL = old.liters + nm.liters;
        nm.profile = E.blendProfiles([
          { profile: old.profile, weight: old.liters },
          { profile: nm.profile, weight: nm.liters }
        ]);
        nm.spiritAbv = round((old.spiritAbv * old.liters + nm.spiritAbv * nm.liters) / totalL, 1);
        nm.liters = totalL;
        nm.costBasis = (old.costBasis || 0) + nm.costBasis;
      }
      state.newMake = nm;
      if (state.wash && !wash.isDefault) {
        state.wash.liters = Math.max(0, (state.wash.liters || 0) - o.chargeLiters);
        if (state.wash.liters < 500) delete state.wash;
      }
      ctx.save();
      ctx.log('🔥 Spirit run on the ' + o.still + ': ' + nm.liters.toLocaleString() +
        ' L new-make at ' + nm.spiritAbv.toFixed(1) + '% ABV now waiting for casks.');
      if (nm.quality >= 82) ctx.addReputation(0.5, 'a stillman\'s cut worth talking about');
      $('sMsg').textContent = 'Run complete — new-make stored for the warehouse.';
      wash = chargeFromState(state);
      render();
    });

    $('sOpt').addEventListener('click', function () {
      var best = optimalCuts(wash, readOpts());
      inputs.cutStart.value = best.cutStart;
      inputs.cutEnd.value = best.cutEnd;
      $('sMsg').textContent = 'Optimal cuts: heads to ' + Math.round(best.cutStart * 100) +
        '%, tails from ' + Math.round(best.cutEnd * 100) + '% (quality ' + best.quality + ').';
      render();
    });
    $('sReload').addEventListener('click', function () {
      wash = chargeFromState(state);
      $('sMsg').textContent = wash.isDefault ? 'Still no brewed wash — house standard loaded.'
        : 'Your brewed wash is charged and ready.';
      render();
    });

    return function cleanup() { el.innerHTML = ''; };
  }

  var MOD = {
    id: 'still-house',
    title: 'Still House',
    icon: '🔥',
    group: 'Distillery',
    desc: 'Copper pot stills, reflux and cut points: run the spirit curve, dodge the aldehydes, and collect new-make for the warehouse.',
    mount: mount,
    api: api
  };

  if (typeof window !== 'undefined') {
    (window.DISTILLERY_MODULES = window.DISTILLERY_MODULES || []).push(MOD);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MOD;
  }
})(typeof window !== 'undefined' ? window : globalThis);
