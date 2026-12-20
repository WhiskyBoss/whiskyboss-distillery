/*
 * WhiskyBoss Distillery + IB — Fermentation Hall (site #1007)
 * ===========================================================
 * Barley and yeast selection, mashing, and a time-resolved fermentation
 * simulation: the washback temperature curve (exothermic yeast activity
 * fighting the cooling jackets), sugar consumption, alcohol production,
 * ester-formation kinetics, acid drift and pH fall. A finished batch is
 * paid for through ctx.spend and stored as ctx.state.wash for the
 * still-house to charge.
 *
 * Pure logic lives in `api` (no DOM, testable in Node); the browser UI
 * is built only inside mount(). Flavor chemistry comes from the shared
 * engine (window.WB_ENGINE / ../js/engine.js).
 *
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
 */
(function (global) {
  'use strict';

  var E = (typeof window !== 'undefined' && window.WB_ENGINE) ||
    (typeof require !== 'undefined' ? require('../js/engine.js') : null);

  /* ------------------------------------------------------------------ *
   * Small helpers
   * ------------------------------------------------------------------ */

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
  function keysOf(obj) { return Object.keys(obj || {}); }

  /* ------------------------------------------------------------------ *
   * Ingredient catalogue (fictional house data layered over the engine's
   * barley / yeast chemistry tables). Prices are per tonne of malt and
   * per kilogram of dried yeast, in pounds.
   * ------------------------------------------------------------------ */

  var BARLEY_INFO = {
    'Concerto-style': {
      pricePerTonne: 420, nitrogenPct: 1.52, moisturePct: 4.4,
      origin: 'House-contract lowland fields',
      note: 'Reliable modern variety: high extract, clean spirit, the workhorse of the mash tun.'
    },
    'Golden Promise-style': {
      pricePerTonne: 560, nitrogenPct: 1.68, moisturePct: 4.6,
      origin: 'Heritage coastal farms',
      note: 'Old-fashioned variety prized for oily, biscuity spirit despite a lower extract.'
    },
    'Bere heritage': {
      pricePerTonne: 780, nitrogenPct: 1.92, moisturePct: 4.9,
      origin: 'Northern island crofts',
      note: 'Ancient six-row barley. Poor yield, glorious flavour, a nightmare in the lauter tun.'
    },
    'Rye-malted blend': {
      pricePerTonne: 640, nitrogenPct: 1.76, moisturePct: 4.7,
      origin: 'Continental rye belt (fictional)',
      note: 'Malted rye in the grist brings spice, pepper and a leaner, drier wash.'
    },
    'Peated malt': {
      pricePerTonne: 590, nitrogenPct: 1.57, moisturePct: 4.5,
      origin: 'House kiln, peat-fired',
      note: 'Malt dried over a peat fire; phenols carry through fermentation into the wash.'
    },
    'Chocolate malt': {
      pricePerTonne: 610, nitrogenPct: 1.84, moisturePct: 4.2,
      origin: 'House roastery',
      note: 'Roasted dark for cocoa, coffee and toasted-nut depth at the cost of fermentables.'
    }
  };

  var YEAST_INFO = {
    'Distillers M-style': {
      pricePerKg: 38, pitchGramsPerTonne: 420, flocculation: 0.55,
      note: 'The industry standard: fast, forgiving, moderately fruity at warm pitches.'
    },
    'Fruity ester bomb': {
      pricePerKg: 64, pitchGramsPerTonne: 380, flocculation: 0.4,
      note: 'Selected for isoamyl acetate production — banana, pear drops, tropical lift.'
    },
    'Brewers ale': {
      pricePerKg: 45, pitchGramsPerTonne: 500, flocculation: 0.8,
      note: 'An ale strain run cool and slow; bready, rounded, very clean finish.'
    },
    'Wild ambient': {
      pricePerKg: 12, pitchGramsPerTonne: 150, flocculation: 0.25,
      note: 'House-captured mixed culture. Funky acids, unpredictable attenuation, cheap.'
    },
    'Clean neutral': {
      pricePerKg: 52, pitchGramsPerTonne: 350, flocculation: 0.65,
      note: 'Bred for yield and neutrality; lets barley and cask do all the talking.'
    }
  };

  var DEFAULTS = {
    barley: 'Concerto-style', yeast: 'Distillers M-style',
    tempC: 28, days: 3, peatPpm: 0, tonnes: 5, cooling: 0.6
  };

  function normalizeOpts(opts) {
    opts = opts || {};
    var barley = BARLEY_INFO[opts.barley] ? opts.barley : DEFAULTS.barley;
    var yeast = YEAST_INFO[opts.yeast] ? opts.yeast : DEFAULTS.yeast;
    return {
      barley: barley,
      yeast: yeast,
      tempC: clamp(opts.tempC == null ? DEFAULTS.tempC : opts.tempC, 14, 40),
      days: clamp(opts.days == null ? DEFAULTS.days : opts.days, 1, 7),
      peatPpm: clamp(opts.peatPpm || 0, 0, 80),
      tonnes: clamp(opts.tonnes == null ? DEFAULTS.tonnes : opts.tonnes, 0.5, 40),
      cooling: clamp(opts.cooling == null ? DEFAULTS.cooling : opts.cooling, 0, 1)
    };
  }

  /* ------------------------------------------------------------------ *
   * Core kinetics
   *
   * Fermentation is modelled as a logistic consumption of fermentable
   * sugar. Yeast activity follows a Gaussian around the strain's optimum
   * temperature (the same shape the engine uses), scaled by how much
   * sugar remains and how much alcohol has already accumulated (ethanol
   * inhibition). Metabolic heat pushes the washback temperature up;
   * cooling jackets pull it back toward the set point. Esters form as a
   * by-product whose rate peaks slightly above the growth optimum.
   * ------------------------------------------------------------------ */

  function activityAt(tempC, yeastName) {
    var y = E.YEAST[yeastName] || E.YEAST[DEFAULTS.yeast];
    return Math.exp(-Math.pow(tempC - y.tempOpt, 2) / 90);
  }

  // Arrhenius-flavoured ester rate constant (per day), normalised so a
  // typical warm ferment lands near the engine's final ester level.
  function esterRateConstant(tempC, yeastName) {
    var y = E.YEAST[yeastName] || E.YEAST[DEFAULTS.yeast];
    var thermal = Math.exp(-Math.pow(tempC - (y.tempOpt + 2), 2) / 140);
    return 0.9 * y.ester * thermal;
  }

  function simulateFermentation(rawOpts) {
    var o = normalizeOpts(rawOpts);
    var barley = E.BARLEY[o.barley];
    var yeast = E.YEAST[o.yeast];
    var final = E.ferment(o);

    // Original gravity proxy: fermentable sugar available per litre.
    var sugar0 = 118 * barley.extract;            // g/L fermentables
    var stepsPerDay = 8;
    var totalSteps = Math.max(8, Math.round(o.days * stepsPerDay));
    var dt = o.days / totalSteps;                 // days per step

    var sugar = sugar0;
    var abv = 0;
    var ester = 0;
    var acid = 0.05;
    var temp = o.tempC;
    var peakTemp = temp;
    var peakActivity = 0;
    var points = [];

    for (var i = 0; i <= totalSteps; i++) {
      var t = i * dt;
      var activity = activityAt(temp, o.yeast) *
        clamp(sugar / sugar0, 0, 1) *
        clamp(1 - abv / 15, 0.05, 1);
      if (activity > peakActivity) peakActivity = activity;

      points.push({
        tDays: round(t, 3),
        tempC: round(temp, 2),
        sugarGL: round(sugar, 1),
        abv: round(abv, 2),
        ester: round(ester, 3),
        acid: round(acid, 3),
        ph: round(clamp(5.4 - acid * 1.15 - abv * 0.045, 3.6, 5.6), 2),
        co2Rate: round(activity * 42, 1),         // litres CO2 / hour / tonne
        yeastHealth: round(clamp(1 - Math.max(0, temp - 34) * 0.09 -
          Math.max(0, abv - 9) * 0.06, 0.1, 1), 3)
      });
      if (i === totalSteps) break;

      // Sugar -> ethanol + CO2. The rate is tuned so the integrated ABV
      // converges on the engine's closed-form wash strength.
      var consume = sugar * (1 - Math.exp(-2.6 * activity * dt));
      sugar -= consume;
      abv += consume * 0.064 * yeast.attenuation / Math.max(0.4, barley.extract);
      abv = clamp(abv, 0, 13);

      // Ester formation tracks activity but keeps creeping during the
      // quiet tail of a long ferment (secondary metabolism).
      var kE = esterRateConstant(temp, o.yeast);
      ester += kE * (0.25 + activity) * dt * (1 - ester / 2.2);
      ester = clamp(ester, 0, 2.2);

      // Lactic bacteria wake up late, especially in warm, long ferments.
      if (t > 2) acid += 0.028 * dt * (1 + Math.max(0, temp - 26) / 12);
      acid = clamp(acid, 0, 1);

      // Thermal balance: metabolic heat vs cooling jackets + ambient loss.
      var heatIn = activity * 7.5;                       // degC per day
      var coolingOut = (temp - o.tempC) * (0.4 + o.cooling * 2.2);
      temp += (heatIn - coolingOut) * dt;
      temp = clamp(temp, 10, 44);
      if (temp > peakTemp) peakTemp = temp;
    }

    // Rescale the integrated curve so its endpoint matches the engine's
    // authoritative wash ABV / ester exactly (shape from kinetics,
    // magnitude from the shared chemistry model).
    var abvScale = abv > 0.01 ? final.washAbv / abv : 1;
    var esterScale = ester > 0.01 ? final.profile.ester / ester : 1;
    points.forEach(function (p) {
      p.abv = round(clamp(p.abv * abvScale, 0, 13), 2);
      p.ester = round(clamp(p.ester * esterScale, 0, 2.2), 3);
    });

    var warnings = [];
    if (peakTemp > 36) warnings.push('Washback peaked at ' + round(peakTemp, 1) +
      '°C — yeast stress will raise sulfur and fusel oils.');
    if (o.days < 2) warnings.push('Short ferment: green aldehydes will survive into the wash.');
    if (o.days > 5) warnings.push('Long ferment: lactic acidity climbs; watch for sour wash.');
    if (o.peatPpm > 50) warnings.push('Heavily peated malt — phenols may mask ester fruit.');
    if (final.washAbv < 5) warnings.push('Weak wash: distillation energy per litre of spirit will be poor.');

    return {
      opts: o,
      points: points,
      washAbv: final.washAbv,
      profile: final.profile,
      yieldLitersPerTonne: final.yieldLitersPerTonne,
      peakTempC: round(peakTemp, 2),
      peakActivity: round(peakActivity, 3),
      finalPh: points[points.length - 1].ph,
      residualSugarGL: points[points.length - 1].sugarGL,
      warnings: warnings
    };
  }

  /* Ester kinetics in isolation: how fast fruit character builds, and
   * where the sweet spot sits for a given strain. */
  function esterKinetics(rawOpts) {
    var o = normalizeOpts(rawOpts);
    var sim = simulateFermentation(o);
    var k = esterRateConstant(o.tempC, o.yeast);
    var series = sim.points.map(function (p) {
      return { tDays: p.tDays, ester: p.ester, tempC: p.tempC };
    });
    var finalEster = sim.profile.ester;
    var halfTime = null;
    for (var i = 0; i < series.length; i++) {
      if (series[i].ester >= finalEster / 2) { halfTime = series[i].tDays; break; }
    }
    // Temperature sweep at fixed recipe: ester vs temperature.
    var sweep = [];
    for (var t = 16; t <= 38; t += 2) {
      var r = E.ferment({ barley: o.barley, yeast: o.yeast, tempC: t, days: o.days, peatPpm: o.peatPpm });
      sweep.push({ tempC: t, ester: round(r.profile.ester, 3), washAbv: round(r.washAbv, 2) });
    }
    var best = sweep.reduce(function (a, b) { return b.ester > a.ester ? b : a; }, sweep[0]);
    return {
      series: series,
      rateConstantPerDay: round(k, 4),
      halfTimeDays: halfTime,
      finalEster: round(finalEster, 3),
      sweep: sweep,
      esterPeakTempC: best.tempC,
      yeastEsterPotential: E.YEAST[o.yeast].ester
    };
  }

  /* ------------------------------------------------------------------ *
   * Economics
   * ------------------------------------------------------------------ */

  function washCost(rawOpts) {
    var o = normalizeOpts(rawOpts);
    var sim = simulateFermentation(o);
    var barleyInfo = BARLEY_INFO[o.barley];
    var yeastInfo = YEAST_INFO[o.yeast];

    var barleyCost = barleyInfo.pricePerTonne * o.tonnes;
    var yeastKg = yeastInfo.pitchGramsPerTonne * o.tonnes / 1000;
    var yeastCost = yeastKg * yeastInfo.pricePerKg;
    // Peat is bought and burned in the kiln; cost scales with ppm target.
    var peatCost = o.peatPpm * 4.2 * o.tonnes;
    // Mashing + cooling energy, water, effluent, labour per batch.
    var energyCost = (95 + Math.max(0, o.tempC - 24) * 6 + o.cooling * 70) * o.tonnes;
    var waterCost = 34 * o.tonnes;
    var labourCost = 260 + 55 * o.days + 18 * o.tonnes;
    var overhead = 180;

    var total = barleyCost + yeastCost + peatCost + energyCost +
      waterCost + labourCost + overhead;
    var washLiters = o.tonnes * 5200;              // ~5.2 L wash per kg grist
    var alcoholLiters = washLiters * sim.washAbv / 100;
    var spiritLiters = sim.yieldLitersPerTonne * o.tonnes;

    return {
      opts: o,
      breakdown: {
        barley: round(barleyCost, 0),
        yeast: round(yeastCost, 0),
        peat: round(peatCost, 0),
        energy: round(energyCost, 0),
        waterAndEffluent: round(waterCost, 0),
        labour: round(labourCost, 0),
        overhead: overhead
      },
      total: round(total, 0),
      washLiters: round(washLiters, 0),
      alcoholLiters: round(alcoholLiters, 0),
      predictedSpiritLiters: round(spiritLiters, 0),
      costPerLiterWash: round(total / washLiters, 3),
      costPerLiterAlcohol: round(total / Math.max(1, alcoholLiters), 2),
      costPerLiterSpirit: round(total / Math.max(1, spiritLiters), 2)
    };
  }

  function batchYield(rawOpts) {
    var o = normalizeOpts(rawOpts);
    var sim = simulateFermentation(o);
    var cost = washCost(o);
    var washLiters = cost.washLiters;
    // A spirit run keeps roughly the hearts fraction of the alcohol.
    var heartsLiters = sim.yieldLitersPerTonne * o.tonnes;
    var casksFilled = heartsLiters / 200;
    return {
      tonnes: o.tonnes,
      washLiters: washLiters,
      washAbv: round(sim.washAbv, 2),
      alcoholLiters: cost.alcoholLiters,
      yieldLitersPerTonne: round(sim.yieldLitersPerTonne, 1),
      predictedNewMakeLiters: round(heartsLiters, 0),
      bourbonBarrelsFilled: round(casksFilled, 2),
      draffTonnes: round(o.tonnes * 0.32, 2),       // spent grains to farms
      potAleLiters: round(washLiters * 0.82, 0),
      efficiencyPct: round(clamp(sim.yieldLitersPerTonne / 460 * 100, 0, 100), 1)
    };
  }

  /* ------------------------------------------------------------------ *
   * Comparisons and optimisation
   * ------------------------------------------------------------------ */

  function scoreWash(result) {
    // House preference: strong wash, lively esters, low sulfur/aldehyde.
    var p = result.profile;
    return clamp(
      result.washAbv * 6 + p.ester * 22 + p.sugarSweet * 6 -
      p.sulfur * 26 - p.aldehyde * 14 - p.acid * 8, 0, 120);
  }

  function yeastComparison(rawOpts) {
    var o = normalizeOpts(rawOpts);
    var rows = keysOf(YEAST_INFO).map(function (name) {
      var trial = { barley: o.barley, yeast: name, tempC: o.tempC, days: o.days, peatPpm: o.peatPpm, tonnes: o.tonnes, cooling: o.cooling };
      var r = E.ferment(trial);
      var c = washCost(trial);
      return {
        yeast: name,
        tempOpt: E.YEAST[name].tempOpt,
        attenuation: E.YEAST[name].attenuation,
        washAbv: round(r.washAbv, 2),
        ester: round(r.profile.ester, 3),
        sulfur: round(r.profile.sulfur, 3),
        aldehyde: round(r.profile.aldehyde, 3),
        yieldLitersPerTonne: round(r.yieldLitersPerTonne, 0),
        batchCost: c.total,
        score: round(scoreWash(r), 1),
        note: YEAST_INFO[name].note
      };
    });
    rows.sort(function (a, b) { return b.score - a.score; });
    return rows;
  }

  function barleyComparison(rawOpts) {
    var o = normalizeOpts(rawOpts);
    var rows = keysOf(BARLEY_INFO).map(function (name) {
      var trial = { barley: name, yeast: o.yeast, tempC: o.tempC, days: o.days, peatPpm: o.peatPpm, tonnes: o.tonnes, cooling: o.cooling };
      var r = E.ferment(trial);
      var c = washCost(trial);
      return {
        barley: name,
        extract: E.BARLEY[name].extract,
        flavor: E.BARLEY[name].flavor,
        pricePerTonne: BARLEY_INFO[name].pricePerTonne,
        washAbv: round(r.washAbv, 2),
        sugarSweet: round(r.profile.sugarSweet, 3),
        yieldLitersPerTonne: round(r.yieldLitersPerTonne, 0),
        batchCost: c.total,
        costPerLiterSpirit: c.costPerLiterSpirit,
        score: round(scoreWash(r) + E.BARLEY[name].flavor * 8, 1),
        note: BARLEY_INFO[name].note
      };
    });
    rows.sort(function (a, b) { return b.score - a.score; });
    return rows;
  }

  /* Scan temperature (and optionally duration) for the best wash score.
   * Returns the winner plus the full landscape so the UI can explain it. */
  function optimalTemp(rawOpts) {
    var o = normalizeOpts(rawOpts);
    var landscape = [];
    var best = null;
    for (var t = 16; t <= 38.01; t += 0.5) {
      var r = E.ferment({ barley: o.barley, yeast: o.yeast, tempC: t, days: o.days, peatPpm: o.peatPpm });
      var s = scoreWash(r);
      var row = {
        tempC: round(t, 1), score: round(s, 1),
        washAbv: round(r.washAbv, 2), ester: round(r.profile.ester, 3),
        sulfur: round(r.profile.sulfur, 3)
      };
      landscape.push(row);
      if (!best || s > best.score) best = row;
    }
    var strainOpt = E.YEAST[o.yeast].tempOpt;
    return {
      bestTempC: best.tempC,
      bestScore: best.score,
      strainOptimumC: strainOpt,
      washAbvAtBest: best.washAbv,
      esterAtBest: best.ester,
      landscape: landscape,
      advice: Math.abs(best.tempC - strainOpt) <= 1
        ? 'Pitch at the strain optimum — flavour and yield peak together here.'
        : 'The house score favours ' + best.tempC + '°C over the strain optimum of ' +
          strainOpt + '°C once ester lift and sulfur penalties are weighed.'
    };
  }

  function optimalDuration(rawOpts) {
    var o = normalizeOpts(rawOpts);
    var rows = [];
    var best = null;
    for (var d = 1; d <= 7.01; d += 0.5) {
      var r = E.ferment({ barley: o.barley, yeast: o.yeast, tempC: o.tempC, days: d, peatPpm: o.peatPpm });
      // Tank time has an opportunity cost: each extra day must earn it.
      var s = scoreWash(r) - Math.max(0, d - 3) * 2.4;
      var row = {
        days: round(d, 1), score: round(s, 1), washAbv: round(r.washAbv, 2),
        ester: round(r.profile.ester, 3), acid: round(r.profile.acid, 3),
        aldehyde: round(r.profile.aldehyde, 3)
      };
      rows.push(row);
      if (!best || s > best.score) best = row;
    }
    return { bestDays: best.days, bestScore: best.score, landscape: rows };
  }

  /* Build the wash record stored in ctx.state.wash. Pure: the caller
   * pays (ctx.spend) and assigns. */
  function makeWash(rawOpts, year) {
    var o = normalizeOpts(rawOpts);
    var sim = simulateFermentation(o);
    var cost = washCost(o);
    return {
      profile: sim.profile,
      washAbv: round(sim.washAbv, 2),
      barley: o.barley,
      yeast: o.yeast,
      peatPpm: o.peatPpm,
      tempC: o.tempC,
      days: o.days,
      tonnes: o.tonnes,
      liters: cost.washLiters,
      yieldLitersPerTonne: round(sim.yieldLitersPerTonne, 1),
      costBasis: cost.total,
      score: round(scoreWash({ profile: sim.profile, washAbv: sim.washAbv }), 1),
      brewedYear: year == null ? null : year
    };
  }

  var api = {
    simulateFermentation: simulateFermentation,
    esterKinetics: esterKinetics,
    washCost: washCost,
    yeastComparison: yeastComparison,
    barleyComparison: barleyComparison,
    optimalTemp: optimalTemp,
    optimalDuration: optimalDuration,
    batchYield: batchYield,
    makeWash: makeWash,
    scoreWash: scoreWash,
    activityAt: activityAt,
    esterRateConstant: esterRateConstant,
    normalizeOpts: normalizeOpts,
    BARLEY_INFO: BARLEY_INFO,
    YEAST_INFO: YEAST_INFO,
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

  function drawCurve(canvas, sim) {
    var ctx2 = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height;
    ctx2.clearRect(0, 0, W, H);
    var padL = 44, padR = 44, padT = 16, padB = 30;
    var iw = W - padL - padR, ih = H - padT - padB;
    var maxT = Math.max.apply(null, sim.points.map(function (p) { return p.tempC; }).concat([34]));
    var minT = Math.min.apply(null, sim.points.map(function (p) { return p.tempC; }).concat([16]));
    var maxAbv = Math.max(10, sim.washAbv * 1.15);
    var days = sim.opts.days;
    function X(t) { return padL + iw * t / days; }
    function Ytemp(v) { return padT + ih * (1 - (v - minT) / (maxT - minT)); }
    function Yabv(v) { return padT + ih * (1 - v / maxAbv); }

    ctx2.strokeStyle = '#5a3d1e'; ctx2.fillStyle = '#c9ab7c';
    ctx2.font = '11px Georgia,serif'; ctx2.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var y = padT + ih * g / 4;
      ctx2.beginPath(); ctx2.moveTo(padL, y); ctx2.lineTo(padL + iw, y); ctx2.stroke();
      ctx2.fillText((maxT - (maxT - minT) * g / 4).toFixed(0) + '°C', 6, y + 4);
      ctx2.fillText((maxAbv * (1 - g / 4)).toFixed(0) + '%', padL + iw + 8, y + 4);
    }
    for (var d = 0; d <= days; d++) {
      ctx2.fillText('day ' + d, X(d) - 14, H - 10);
    }
    function line(getY, color, width) {
      ctx2.strokeStyle = color; ctx2.lineWidth = width; ctx2.beginPath();
      sim.points.forEach(function (p, i) {
        var x = X(p.tDays), y = getY(p);
        if (i === 0) ctx2.moveTo(x, y); else ctx2.lineTo(x, y);
      });
      ctx2.stroke();
    }
    line(function (p) { return Ytemp(p.tempC); }, '#ff8a7a', 2.5);
    line(function (p) { return Yabv(p.abv); }, '#e8a33d', 2.5);
    line(function (p) { return Yabv(p.ester * 5); }, '#8fd0a8', 2);
    ctx2.fillStyle = '#ff8a7a'; ctx2.fillText('— washback temp', padL + 6, padT + 12);
    ctx2.fillStyle = '#e8a33d'; ctx2.fillText('— wash ABV %', padL + 130, padT + 12);
    ctx2.fillStyle = '#8fd0a8'; ctx2.fillText('— ester ×5', padL + 240, padT + 12);
  }

  function mount(el, ctx) {
    var state = ctx.state;
    var current = normalizeOpts(state.wash ? {
      barley: state.wash.barley, yeast: state.wash.yeast,
      tempC: state.wash.tempC, days: state.wash.days,
      peatPpm: state.wash.peatPpm, tonnes: state.wash.tonnes
    } : DEFAULTS);
    var timers = [];

    el.innerHTML =
      '<p style="color:var(--mut)">Choose the grist and the yeast, set the pitch temperature, ' +
      'and watch the washback curve. A finished batch is stored as your wash and charged ' +
      'in the still-house next door.</p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:end">' +
      '<label>Barley<br><select id="fBarley">' +
      keysOf(BARLEY_INFO).map(function (n) {
        return '<option' + (n === current.barley ? ' selected' : '') + '>' + esc(n) + '</option>';
      }).join('') + '</select></label>' +
      '<label>Yeast<br><select id="fYeast">' +
      keysOf(YEAST_INFO).map(function (n) {
        return '<option' + (n === current.yeast ? ' selected' : '') + '>' + esc(n) + '</option>';
      }).join('') + '</select></label>' +
      '<label>Pitch temp <span id="fTempV"></span><br><input id="fTemp" type="range" min="16" max="38" step="0.5"></label>' +
      '<label>Ferment <span id="fDaysV"></span><br><input id="fDays" type="range" min="1" max="7" step="0.5"></label>' +
      '<label>Peat <span id="fPeatV"></span><br><input id="fPeat" type="range" min="0" max="80" step="1"></label>' +
      '<label>Grist <span id="fTonV"></span><br><input id="fTon" type="range" min="1" max="20" step="0.5"></label>' +
      '<label>Cooling <span id="fCoolV"></span><br><input id="fCool" type="range" min="0" max="1" step="0.05"></label>' +
      '</div>' +
      '<div style="margin:8px 0">' +
      '<button id="fBrew">🍺 Brew this batch</button>' +
      '<button id="fOpt">🌡 Optimise temperature</button>' +
      '<button id="fOptDays">🗓 Optimise duration</button>' +
      '<button id="fRandom">🎲 Surprise recipe</button>' +
      '<span id="fMsg" style="color:var(--acc2);margin-left:8px"></span></div>' +
      '<canvas id="fCanvas" width="860" height="300"></canvas>' +
      '<div id="fSummary" style="margin:10px 0"></div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px">' +
      '<div><h3>Wash flavour profile</h3><div id="fProfile"></div><div id="fNotes" style="color:var(--mut);font-size:13px;margin-top:6px"></div></div>' +
      '<div><h3>Batch economics</h3><div id="fCost"></div></div>' +
      '</div>' +
      '<h3>Yeast shoot-out (same recipe)</h3><div id="fYeastTable"></div>' +
      '<h3>Barley shoot-out (same recipe)</h3><div id="fBarleyTable"></div>' +
      '<div id="fStored" style="margin-top:10px;color:var(--mut)"></div>';

    function $(id) { return el.querySelector('#' + id); }
    var inputs = {
      barley: $('fBarley'), yeast: $('fYeast'), temp: $('fTemp'),
      days: $('fDays'), peat: $('fPeat'), ton: $('fTon'), cool: $('fCool')
    };
    inputs.temp.value = current.tempC;
    inputs.days.value = current.days;
    inputs.peat.value = current.peatPpm;
    inputs.ton.value = current.tonnes;
    inputs.cool.value = current.cooling;

    function readOpts() {
      return normalizeOpts({
        barley: inputs.barley.value, yeast: inputs.yeast.value,
        tempC: parseFloat(inputs.temp.value), days: parseFloat(inputs.days.value),
        peatPpm: parseFloat(inputs.peat.value), tonnes: parseFloat(inputs.ton.value),
        cooling: parseFloat(inputs.cool.value)
      });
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
      $('fTempV').textContent = o.tempC.toFixed(1) + '°C';
      $('fDaysV').textContent = o.days.toFixed(1) + ' days';
      $('fPeatV').textContent = o.peatPpm.toFixed(0) + ' ppm';
      $('fTonV').textContent = o.tonnes.toFixed(1) + ' t';
      $('fCoolV').textContent = Math.round(o.cooling * 100) + '%';

      var sim = simulateFermentation(o);
      var cost = washCost(o);
      var yld = batchYield(o);
      drawCurve($('fCanvas'), sim);

      $('fSummary').innerHTML =
        '<strong>' + esc(o.barley) + '</strong> × <strong>' + esc(o.yeast) + '</strong> — ' +
        'wash <strong>' + sim.washAbv.toFixed(2) + '% ABV</strong>, peak washback ' +
        sim.peakTempC.toFixed(1) + '°C, final pH ' + sim.finalPh.toFixed(2) +
        ', residual sugar ' + sim.residualSugarGL.toFixed(0) + ' g/L, predicted new-make ' +
        yld.predictedNewMakeLiters.toLocaleString() + ' L (' +
        yld.bourbonBarrelsFilled + ' bourbon barrels).' +
        (sim.warnings.length
          ? '<div style="color:var(--bad)">' + sim.warnings.map(esc).join('<br>') + '</div>'
          : '<div style="color:var(--ok)">Clean ferment — no warnings from the mash house.</div>') +
        '<div style="color:var(--mut);font-size:13px">' + esc(BARLEY_INFO[o.barley].note) +
        ' ' + esc(YEAST_INFO[o.yeast].note) + '</div>';

      $('fProfile').innerHTML = profileBars(sim.profile);
      var notes = E.tastingNotes(sim.profile).slice(0, 5);
      $('fNotes').textContent = notes.length
        ? 'Wash nose: ' + notes.map(function (n) { return n.note; }).join(', ') + '.'
        : 'Wash nose: neutral, awaiting the still.';

      var b = cost.breakdown;
      $('fCost').innerHTML = table(['Item', 'Cost'], [
        ['Barley (' + o.tonnes + ' t)', ctx.money(b.barley)],
        ['Yeast', ctx.money(b.yeast)],
        ['Peat for kilning', ctx.money(b.peat)],
        ['Energy (mash + cooling)', ctx.money(b.energy)],
        ['Water & effluent', ctx.money(b.waterAndEffluent)],
        ['Labour', ctx.money(b.labour)],
        ['Overhead', ctx.money(b.overhead)],
        ['<strong>Total batch</strong>', '<strong>' + ctx.money(cost.total) + '</strong>'],
        ['Per litre of wash', '£' + cost.costPerLiterWash.toFixed(3)],
        ['Per litre of spirit (predicted)', '£' + cost.costPerLiterSpirit.toFixed(2)]
      ]);

      $('fYeastTable').innerHTML = table(
        ['Yeast', 'Opt °C', 'ABV', 'Ester', 'Sulfur', 'Yield L/t', 'Score'],
        yeastComparison(o).map(function (r) {
          return [esc(r.yeast), r.tempOpt, r.washAbv, r.ester, r.sulfur,
            r.yieldLitersPerTonne, '<strong>' + r.score + '</strong>'];
        }));
      $('fBarleyTable').innerHTML = table(
        ['Barley', '£/t', 'ABV', 'Sweet', 'Yield L/t', '£/L spirit', 'Score'],
        barleyComparison(o).map(function (r) {
          return [esc(r.barley), r.pricePerTonne, r.washAbv, r.sugarSweet,
            r.yieldLitersPerTonne, r.costPerLiterSpirit, '<strong>' + r.score + '</strong>'];
        }));

      $('fStored').innerHTML = state.wash
        ? '🛢 Stored wash: ' + esc(state.wash.barley) + ' × ' + esc(state.wash.yeast) +
          ', ' + Number(state.wash.washAbv).toFixed(2) + '% ABV, ' +
          Math.round(state.wash.liters || 0).toLocaleString() + ' L, peat ' +
          state.wash.peatPpm + ' ppm (brewed ' + (state.wash.brewedYear || '—') + '). ' +
          'Head to the still-house to run it.'
        : '🛢 No wash stored yet — brew a batch to charge the stills.';
      return { sim: sim, cost: cost, opts: o };
    }

    var last = render();
    ['barley', 'yeast', 'temp', 'days', 'peat', 'ton', 'cool'].forEach(function (k) {
      inputs[k].addEventListener('input', function () { last = render(); });
      inputs[k].addEventListener('change', function () { last = render(); });
    });

    $('fBrew').addEventListener('click', function () {
      var o = readOpts();
      var wash = makeWash(o, state.year);
      if (!ctx.spend(wash.costBasis, 'Fermentation batch: ' + o.barley + ' × ' + o.yeast)) {
        $('fMsg').textContent = 'Not enough cash for this batch (' + ctx.money(wash.costBasis) + ').';
        return;
      }
      state.wash = wash;
      ctx.save();
      ctx.log('🍺 Brewed ' + wash.liters.toLocaleString() + ' L wash at ' +
        wash.washAbv.toFixed(2) + '% ABV (' + o.barley + ' × ' + o.yeast +
        ', peat ' + o.peatPpm + ' ppm) for ' + ctx.money(wash.costBasis) + '.');
      if (wash.score >= 85) ctx.addReputation(0.4, 'exceptional wash in the fermenters');
      $('fMsg').textContent = 'Batch brewed and stored. The still-house is waiting.';
      last = render();
    });

    $('fOpt').addEventListener('click', function () {
      var opt = optimalTemp(readOpts());
      inputs.temp.value = opt.bestTempC;
      $('fMsg').textContent = 'Optimum ' + opt.bestTempC + '°C (score ' + opt.bestScore +
        '). ' + opt.advice;
      last = render();
    });
    $('fOptDays').addEventListener('click', function () {
      var opt = optimalDuration(readOpts());
      inputs.days.value = opt.bestDays;
      $('fMsg').textContent = 'Best ferment length ' + opt.bestDays +
        ' days once tank time is priced in.';
      last = render();
    });
    $('fRandom').addEventListener('click', function () {
      var barleys = keysOf(BARLEY_INFO), yeasts = keysOf(YEAST_INFO);
      inputs.barley.value = barleys[Math.floor(ctx.rng() * barleys.length)];
      inputs.yeast.value = yeasts[Math.floor(ctx.rng() * yeasts.length)];
      inputs.temp.value = 18 + ctx.rng() * 18;
      inputs.days.value = 1.5 + ctx.rng() * 5;
      inputs.peat.value = Math.floor(ctx.rng() * 65);
      $('fMsg').textContent = 'The mashman shrugs and writes it in the logbook.';
      last = render();
    });

    return function cleanup() {
      timers.forEach(function (t) { clearInterval(t); });
      el.innerHTML = '';
    };
  }

  var MOD = {
    id: 'fermentation',
    title: 'Fermentation Hall',
    icon: '🍺',
    group: 'Distillery',
    desc: 'Barley, yeast, peat and temperature: simulate the washback curve, ester kinetics and batch cost, then brew wash for the stills.',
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
