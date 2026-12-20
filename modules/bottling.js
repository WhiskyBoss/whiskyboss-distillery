/*
 * WhiskyBoss Distillery + IB — Bottling Hall (IB Brand)
 * =====================================================
 * Turn an owned cask (or a vat of several) into a bottled release:
 * dilution mathematics for bringing cask strength down to bottling
 * strength, chill-filtration trade-offs against the flavour profile,
 * natural colour, bottle outturn, unit costs, a suggested shelf
 * price, and the release object pushed into ctx.state.releases.
 *
 * Pure logic lives in `api` (no DOM, testable in Node); the browser
 * UI is built only inside mount(el, ctx).
 *
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
 */
(function (global) {
  'use strict';

  var E = (typeof window !== 'undefined' && window.WB_ENGINE) ||
    (typeof require !== 'undefined' ? require('../js/engine.js') : null);

  /* ------------------------------------------------------------------ *
   * Helpers
   * ------------------------------------------------------------------ */

  function clamp(v, lo, hi) {
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
  }

  function round2(v) { return Math.round(v * 100) / 100; }
  function round3(v) { return Math.round(v * 1000) / 1000; }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Bottle sizes offered in the hall, millilitres.
  var BOTTLE_SIZES = [200, 350, 500, 700, 750, 1000, 1500];

  // Packaging tiers: glass, closure, label stock, carton. Costs are
  // per bottle in pounds, fictional but internally consistent.
  var PACKAGING = {
    standard: {
      label: 'Standard — clear glass, screw cap, paper label',
      glass: 1.9, closure: 0.45, labelStock: 0.35, carton: 0.0,
      presentation: 0.45
    },
    premium: {
      label: 'Premium — heavy glass, natural cork, textured label',
      glass: 3.8, closure: 1.25, labelStock: 0.85, carton: 1.6,
      presentation: 0.72
    },
    luxury: {
      label: 'Luxury — decanter glass, wax seal, rigid gift box',
      glass: 9.5, closure: 2.8, labelStock: 1.9, carton: 7.5,
      presentation: 0.92
    }
  };

  /* ------------------------------------------------------------------ *
   * Dilution mathematics.
   *
   * Pure alcohol is conserved: V1 * A1 = V2 * A2, so the final volume
   * at target strength is V2 = V1 * A1 / A2 and the water to add is
   * V2 - V1. (Real ethanol-water mixing contracts slightly; we report
   * the ideal figure and a contraction-adjusted estimate alongside,
   * but outturn uses the ideal, auditable number.)
   * You cannot dilute *up*: a target at or above cask strength needs
   * zero water and leaves the volume unchanged.
   * ------------------------------------------------------------------ */

  function dilutionMath(volumeL, fromAbv, toAbv) {
    if (volumeL && typeof volumeL === 'object') {
      toAbv = volumeL.toAbv != null ? volumeL.toAbv : volumeL.targetAbv;
      fromAbv = volumeL.fromAbv != null ? volumeL.fromAbv : volumeL.caskAbv;
      volumeL = volumeL.volumeL;
    }
    var v = Math.max(0, Number(volumeL) || 0);
    var from = clamp(Number(fromAbv) || 0, 0, 96);
    var to = clamp(Number(toAbv) || 0, 0, 96);
    var pureAlcoholL = v * from / 100;
    if (v <= 0 || from <= 0 || to <= 0 || to >= from) {
      return {
        volumeL: round3(v),
        fromAbv: round2(from),
        toAbv: round2(to >= from ? from : to),
        waterL: 0,
        finalVolumeL: round3(v),
        pureAlcoholL: round3(pureAlcoholL),
        diluted: false,
        contractionAdjustedWaterL: 0,
        note: to >= from && v > 0
          ? 'Target is at or above cask strength — bottle as-is, no water.'
          : 'Nothing to dilute.'
      };
    }
    var finalVolumeL = v * from / to;
    var waterL = finalVolumeL - v;
    // Ethanol-water contraction peaks near 40-50% ABV at roughly
    // 2-3% of mixed volume; a bottler adds a touch more water.
    var contraction = 0.025 * Math.exp(-Math.pow(to - 46, 2) / 450);
    return {
      volumeL: round3(v),
      fromAbv: round2(from),
      toAbv: round2(to),
      waterL: round3(waterL),
      finalVolumeL: round3(finalVolumeL),
      pureAlcoholL: round3(pureAlcoholL),
      diluted: true,
      contractionAdjustedWaterL: round3(waterL + finalVolumeL * contraction),
      note: 'Add ' + waterL.toFixed(1) + 'L of water, rest 2-4 weeks to marry.'
    };
  }

  // Inverse check: what ABV results from adding a given water volume?
  function abvAfterWater(volumeL, fromAbv, waterL) {
    var v = Math.max(0, Number(volumeL) || 0);
    var w = Math.max(0, Number(waterL) || 0);
    if (v + w <= 0) return 0;
    return round2(v * clamp(Number(fromAbv) || 0, 0, 96) / (v + w));
  }

  /* ------------------------------------------------------------------ *
   * Outturn: how many full bottles a cask yields at a strength,
   * after a bottling loss allowance (sampling, line losses, ullage).
   * ------------------------------------------------------------------ */

  function outturn(volumeL, fromAbv, targetAbv, bottleMl, lossPct) {
    if (volumeL && typeof volumeL === 'object') {
      var o = volumeL;
      lossPct = o.lossPct;
      bottleMl = o.bottleMl;
      targetAbv = o.targetAbv != null ? o.targetAbv : o.toAbv;
      fromAbv = o.fromAbv != null ? o.fromAbv : o.caskAbv;
      volumeL = o.volumeL;
    }
    var sizeMl = clamp(Number(bottleMl) || 700, 50, 5000);
    var loss = clamp(lossPct == null ? 0.012 : Number(lossPct) || 0, 0, 0.25);
    var dil = dilutionMath(volumeL, fromAbv, targetAbv);
    var usableL = dil.finalVolumeL * (1 - loss);
    var bottles = Math.floor(usableL * 1000 / sizeMl);
    var bottledL = bottles * sizeMl / 1000;
    return {
      bottles: bottles,
      bottleMl: sizeMl,
      finalVolumeL: dil.finalVolumeL,
      waterL: dil.waterL,
      usableL: round3(usableL),
      bottledL: round3(bottledL),
      leftoverL: round3(Math.max(0, usableL - bottledL)),
      lossL: round3(dil.finalVolumeL - usableL),
      lossPct: loss,
      abv: dil.toAbv,
      pureAlcoholL: dil.pureAlcoholL
    };
  }

  /* ------------------------------------------------------------------ *
   * Chill filtration. Cooling spirit and passing it through filters
   * strips fatty acids and esters that would otherwise haze in a cold
   * glass. Clarity rises; creamy lactones and fruity esters fall;
   * mouthfeel thins slightly. Non-chill-filtered keeps everything and
   * accepts a haze risk that grows with lactone load and low ABV.
   * ------------------------------------------------------------------ */

  function filtrationEffect(profile, chillFiltered, filterTempC) {
    var p = E.cloneProfile(profile || {});
    var temp = clamp(filterTempC == null ? 2 : Number(filterTempC), -6, 20);
    var before = E.cloneProfile(p);
    if (!chillFiltered) {
      var haze = clamp(
        (p.lactone * 0.45 + p.ester * 0.2) * 0.8, 0, 0.95);
      return {
        profile: p,
        chillFiltered: false,
        removed: zeroRemoved(),
        clarity: round2(clamp(1 - haze * 0.75, 0.1, 1)),
        hazeRisk: round2(haze),
        mouthfeelDelta: 0,
        qualityDelta: 0,
        note: 'Non-chill-filtered: full texture, may haze when cold or watered.'
      };
    }
    // Colder filtration strips more.
    var severity = clamp(1.15 - temp * 0.055, 0.45, 1.35);
    var strip = {
      lactone: 0.34 * severity,
      ester: 0.13 * severity,
      vanillin: 0.05 * severity,
      tannin: 0.07 * severity,
      sugarSweet: 0.04 * severity,
      phenol: 0.03 * severity,
      sulfur: 0.1 * severity,
      aldehyde: 0.06 * severity,
      acid: 0.02 * severity,
      alcoholHeat: 0
    };
    var removed = {};
    E.COMPOUNDS.forEach(function (c) {
      var frac = clamp(strip[c] || 0, 0, 0.8);
      removed[c] = round3(before[c] * frac);
      p[c] = round3(before[c] * (1 - frac));
    });
    var mouthfeelDelta = round2(-(removed.lactone * 0.5 + removed.ester * 0.2));
    // Filtering a faulty cask helps (sulfur down); filtering a great
    // fruity cask costs a little quality.
    var qualityDelta = round2(clamp(
      removed.sulfur * 4 - removed.ester * 1.6 - removed.lactone * 0.8,
      -3, 2));
    return {
      profile: p,
      chillFiltered: true,
      filterTempC: temp,
      removed: removed,
      clarity: round2(clamp(0.9 + severity * 0.07, 0, 0.99)),
      hazeRisk: round2(clamp(0.12 - severity * 0.07, 0.01, 0.3)),
      mouthfeelDelta: mouthfeelDelta,
      qualityDelta: qualityDelta,
      note: 'Chill-filtered at ' + temp + '°C: bright and clear, ' +
        'a little texture traded away.'
    };
  }

  function zeroRemoved() {
    var o = {};
    E.COMPOUNDS.forEach(function (c) { o[c] = 0; });
    return o;
  }

  // Natural colour vs caramel colouring: colouring deepens appearance
  // (presentation up a touch, purist reputation down a touch) without
  // touching flavour compounds in this model.
  function colourEffect(naturalColor, caskType) {
    var sherry = /sherry|port|wine/i.test(caskType || '');
    if (naturalColor) {
      return {
        naturalColor: true,
        colourDepth: sherry ? 0.85 : 0.5,
        presentationDelta: 0.03,
        reputationDelta: 0.15,
        labelClaim: 'Natural colour',
        note: 'Colour comes only from the cask — a claim collectors respect.'
      };
    }
    return {
      naturalColor: false,
      colourDepth: 0.9,
      presentationDelta: 0.05,
      reputationDelta: -0.1,
      labelClaim: 'Coloured',
      note: 'Caramel colouring evens the hue batch to batch.'
    };
  }

  /* ------------------------------------------------------------------ *
   * Costs. Duty is modelled as a per-litre-of-pure-alcohol charge
   * (fictional rate), so stronger and larger bottles cost more to
   * release. Fixed costs cover line setup, lab analysis, labels run.
   * ------------------------------------------------------------------ */

  var DUTY_PER_LITRE_ALCOHOL = 31.5;

  function bottlingCost(opts) {
    opts = opts || {};
    var bottles = Math.max(0, Math.floor(opts.bottles || 0));
    var bottleMl = clamp(Number(opts.bottleMl) || 700, 50, 5000);
    var abv = clamp(Number(opts.abv) || 46, 0, 96);
    var pack = PACKAGING[opts.packaging] || PACKAGING.premium;
    var duty = DUTY_PER_LITRE_ALCOHOL * (bottleMl / 1000) * abv / 100;
    var labour = clamp(opts.labourPerBottle == null ? 1.35 : opts.labourPerBottle, 0, 50);
    var breakdown = {
      glass: round2(pack.glass),
      closure: round2(pack.closure),
      labelStock: round2(pack.labelStock),
      carton: round2(pack.carton),
      duty: round2(duty),
      labour: round2(labour)
    };
    var unitCost = round2(
      breakdown.glass + breakdown.closure + breakdown.labelStock +
      breakdown.carton + breakdown.duty + breakdown.labour);
    var fixedCost = round2(clamp(
      opts.fixedCost == null ? 2400 : Number(opts.fixedCost) || 0, 0, 100000));
    return {
      bottles: bottles,
      bottleMl: bottleMl,
      abv: abv,
      packaging: opts.packaging || 'premium',
      breakdown: breakdown,
      unitCost: unitCost,
      fixedCost: fixedCost,
      totalCost: round2(unitCost * bottles + fixedCost),
      presentation: pack.presentation
    };
  }

  /* ------------------------------------------------------------------ *
   * Suggested shelf price. Anchored on recovering the cask's cost
   * basis per bottle with a margin, then adjusted for age, quality,
   * presentation and brand reputation. Rounded to a shelf-friendly
   * figure ending in 5 or 9.
   * ------------------------------------------------------------------ */

  function suggestPrice(opts) {
    opts = opts || {};
    var cask = opts.cask || opts;
    var bottles = Math.max(1, Math.floor(opts.bottles || 200));
    var unitCost = clamp(Number(opts.unitCost) || 16, 0, 500);
    var fixedCost = clamp(Number(opts.fixedCost) || 2400, 0, 100000);
    var costBasis = Math.max(0, Number(
      opts.costBasis != null ? opts.costBasis : cask.costBasis) || 0);
    var age = clamp(Number(opts.ageYears != null ? opts.ageYears : cask.ageYears) || 0, 0, 60);
    var quality = clamp(Number(opts.quality != null ? opts.quality : cask.quality) || 65, 1, 100);
    var presentation = clamp(
      opts.presentation == null ? 0.6 : Number(opts.presentation), 0, 1);
    var reputation = clamp(
      opts.reputation == null ? 50 : Number(opts.reputation), 0, 100);
    var margin = clamp(opts.margin == null ? 0.42 : Number(opts.margin), 0, 2.5);

    var breakEven = (costBasis + unitCost * bottles + fixedCost) / bottles;
    var prestige = 1 +
      Math.max(0, quality - 70) / 160 +
      Math.max(0, age - 15) / 220 +
      (presentation - 0.6) * 0.22 +
      (reputation - 50) / 420;
    var raw = breakEven * (1 + margin) * prestige;
    // Age/quality floor so a cheap young cask is not given away.
    var floor = 32 + age * 3.4 + Math.max(0, quality - 60) * 1.1;
    var price = Math.max(raw, floor);
    price = shelfRound(price);
    return {
      price: price,
      breakEvenPerBottle: round2(breakEven),
      prestigeFactor: round3(prestige),
      margin: margin,
      floorPrice: shelfRound(floor),
      rationale: 'Break-even £' + breakEven.toFixed(0) + '/bottle, +' +
        Math.round(margin * 100) + '% margin, prestige ×' +
        prestige.toFixed(2) + ' (age ' + age + 'y, quality ' + quality + ').'
    };
  }

  function shelfRound(v) {
    v = Math.max(5, v);
    if (v < 100) return Math.round(v / 5) * 5 - 0.05 > 0
      ? Math.max(5, Math.round(v / 5) * 5) : 5;
    if (v < 500) return Math.round(v / 10) * 10 - 1;
    return Math.round(v / 25) * 25 - 1;
  }

  /* ------------------------------------------------------------------ *
   * Vatting: combine several casks into one bottling parcel. The
   * legal age statement is the youngest component; profile and ABV
   * are volume-weighted; quality is volume-weighted with a small
   * harmony bonus when components are close in profile.
   * ------------------------------------------------------------------ */

  function vatCasks(casks, volumesL) {
    var items = (casks || []).map(function (c, i) {
      var v = volumesL && volumesL[i] != null
        ? clamp(Number(volumesL[i]) || 0, 0, c.volumeL || 0)
        : (c.volumeL || 0);
      return { cask: c, volumeL: v };
    }).filter(function (it) { return it.volumeL > 0; });
    if (!items.length) return null;
    var totalVolume = items.reduce(function (s, it) { return s + it.volumeL; }, 0);
    var profile = E.blendProfiles(items.map(function (it) {
      return { profile: it.cask.profile, weight: it.volumeL };
    }));
    var weightedAge = items.reduce(function (s, it) {
      return s + (it.cask.ageYears || 0) * it.volumeL;
    }, 0) / totalVolume;
    var minAge = Math.min.apply(null, items.map(function (it) {
      return it.cask.ageYears || 0;
    }));
    var abv = items.reduce(function (s, it) {
      return s + (it.cask.spiritAbv || 55) * it.volumeL;
    }, 0) / totalVolume;
    var quality = items.reduce(function (s, it) {
      return s + (it.cask.quality || 60) * it.volumeL;
    }, 0) / totalVolume;
    var spread = 0;
    items.forEach(function (it) {
      spread += E.profileDistance(it.cask.profile || {}, profile) *
        it.volumeL / totalVolume;
    });
    quality = clamp(quality + clamp(1.6 - spread * 1.8, -2.5, 1.6), 1, 100);
    var costBasis = items.reduce(function (s, it) {
      var frac = (it.cask.volumeL || 0) > 0 ? it.volumeL / it.cask.volumeL : 0;
      return s + (it.cask.costBasis || 0) * frac;
    }, 0);
    var sources = items.map(function (it) { return it.cask.source; });
    return {
      id: 'vat-' + E.hashString(sources.join('|') + totalVolume).toString(36),
      source: sources.length === 1 ? sources[0]
        : sources[0] + ' + ' + (sources.length - 1) + ' more',
      sources: sources,
      region: items[0].cask.region,
      caskType: items.length === 1 ? items[0].cask.caskType : 'Vatted casks',
      ageYears: Math.floor(minAge),
      weightedAgeYears: round2(weightedAge),
      volumeL: round2(totalVolume),
      quality: Math.round(quality),
      profile: profile,
      spiritAbv: round2(abv),
      costBasis: Math.round(costBasis),
      components: items.map(function (it) {
        return { caskId: it.cask.id, volumeL: round2(it.volumeL) };
      })
    };
  }

  function ageStatement(ageYears) {
    var age = Math.floor(Number(ageYears) || 0);
    if (age < 3) return 'No age statement (under 3 years — not yet whisky)';
    return age + ' Years Old';
  }

  /* ------------------------------------------------------------------ *
   * Bottle a release. Pure: takes a cask (or vat) plus choices and
   * returns {release, remainingCask, costs, outturn, ...}. The UI
   * applies cash/state changes; tests can assert on the maths.
   * ------------------------------------------------------------------ */

  function bottleRelease(cask, opts) {
    opts = opts || {};
    if (!cask) throw new Error('bottleRelease needs a cask');
    var useVolume = clamp(
      opts.volumeUsedL == null ? (cask.volumeL || 0) : Number(opts.volumeUsedL) || 0,
      0, cask.volumeL || 0);
    var targetAbv = clamp(
      opts.targetAbv == null ? 46 : Number(opts.targetAbv) || 46, 40, 75);
    var bottleMl = clamp(Number(opts.bottleMl) || 700, 50, 5000);
    var chillFiltered = !!opts.chillFiltered;
    var naturalColor = opts.naturalColor !== false;
    var year = Math.floor(opts.year || 2026);

    var turn = outturn(useVolume, cask.spiritAbv, targetAbv, bottleMl, opts.lossPct);
    var filt = filtrationEffect(cask.profile, chillFiltered, opts.filterTempC);
    var colour = colourEffect(naturalColor, cask.caskType);
    var costs = bottlingCost({
      bottles: turn.bottles,
      bottleMl: bottleMl,
      abv: turn.abv,
      packaging: opts.packaging,
      fixedCost: opts.fixedCost
    });

    var quality = clamp(Math.round((cask.quality || 60) + filt.qualityDelta), 1, 100);
    // Presentation blends packaging, label design (if supplied by
    // label-studio via opts.presentation) and colour claim.
    var labelPresentation = opts.presentation == null ? null
      : clamp(Number(opts.presentation), 0, 1);
    var presentation = clamp(
      (labelPresentation == null
        ? costs.presentation
        : labelPresentation * 0.65 + costs.presentation * 0.35) +
        colour.presentationDelta, 0.02, 0.99);

    var costBasisUsed = (cask.volumeL || 0) > 0
      ? (cask.costBasis || 0) * useVolume / cask.volumeL : 0;
    var suggestion = suggestPrice({
      cask: cask,
      bottles: Math.max(1, turn.bottles),
      unitCost: costs.unitCost,
      fixedCost: costs.fixedCost,
      costBasis: costBasisUsed,
      quality: quality,
      presentation: presentation,
      reputation: opts.reputation,
      margin: opts.margin
    });
    var bottlePrice = opts.bottlePrice == null
      ? suggestion.price
      : clamp(Number(opts.bottlePrice) || suggestion.price, 5, 50000);

    var name = opts.name ||
      ((opts.brandName || 'WhiskyBoss IB') + ' ' + cask.source + ' ' +
        Math.floor(cask.ageYears || 0) + ' Year Old');

    var release = {
      id: 'rel-' + E.hashString(name + '|' + year + '|' + turn.bottles).toString(36),
      name: name,
      caskId: cask.id,
      source: cask.source,
      region: cask.region,
      caskType: cask.caskType,
      ageYears: Math.floor(cask.ageYears || 0),
      abv: turn.abv,
      bottles: turn.bottles,
      bottleMl: bottleMl,
      bottlePrice: bottlePrice,
      profile: filt.profile,
      quality: quality,
      presentation: round3(presentation),
      year: year,
      chillFiltered: chillFiltered,
      naturalColor: naturalColor,
      labelClaim: colour.labelClaim,
      packaging: costs.packaging,
      unitCost: costs.unitCost,
      caskCost: Math.round(costBasisUsed),
      fixedCost: costs.fixedCost,
      status: 'bottled',
      sold: 0
    };

    var remainingVolume = round2((cask.volumeL || 0) - useVolume);
    var remainingCask = null;
    if (remainingVolume > 1) {
      remainingCask = {
        id: cask.id,
        source: cask.source,
        region: cask.region,
        caskType: cask.caskType,
        ageYears: cask.ageYears,
        volumeL: remainingVolume,
        quality: cask.quality,
        profile: E.cloneProfile(cask.profile || {}),
        spiritAbv: cask.spiritAbv,
        costBasis: Math.round((cask.costBasis || 0) - costBasisUsed)
      };
    }

    return {
      release: release,
      remainingCask: remainingCask,
      usedVolumeL: round2(useVolume),
      outturn: turn,
      filtration: filt,
      colour: colour,
      costs: costs,
      suggestion: suggestion,
      totalBottlingSpend: costs.totalCost
    };
  }

  var api = {
    dilutionMath: dilutionMath,
    outturn: outturn,
    filtrationEffect: filtrationEffect,
    bottlingCost: bottlingCost,
    suggestPrice: suggestPrice,
    bottleRelease: bottleRelease,
    abvAfterWater: abvAfterWater,
    colourEffect: colourEffect,
    vatCasks: vatCasks,
    ageStatement: ageStatement,
    shelfRound: shelfRound,
    BOTTLE_SIZES: BOTTLE_SIZES.slice(),
    PACKAGING: PACKAGING
  };

  /* ------------------------------------------------------------------ *
   * UI
   * ------------------------------------------------------------------ */

  function demoCask() {
    // A clearly-labelled sample so the maths can be explored before
    // the player owns a cask. It can never be bottled for real.
    var wash = E.ferment({ barley: 'Golden Promise-style', yeast: 'Fruity ester bomb', tempC: 26, days: 4, peatPpm: 4 });
    var spirit = E.distill(wash, { reflux: 0.55, cutStart: 0.18, cutEnd: 0.72 });
    var aged = E.ageCask(spirit, { cask: 'First-fill sherry butt', years: 14 });
    return {
      id: 'demo-cask', source: 'Achavann (sample)', region: 'Speyside-style',
      caskType: 'First-fill sherry butt', ageYears: 14,
      volumeL: Math.round(500 * aged.volumeFactor), quality: Math.round(aged.quality),
      profile: aged.profile, spiritAbv: round2(aged.finalAbv), costBasis: 42000,
      demo: true
    };
  }

  function mount(el, ctx) {
    var destroyed = false;
    var useVat = false;

    el.innerHTML =
      '<div data-role="picker"></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start;margin-top:10px">' +
        '<div style="min-width:280px;flex:1">' +
          '<label>Release name<br><input data-role="name" style="width:100%"></label><br>' +
          '<label>Bottling strength <span data-role="abvLabel"></span><br>' +
            '<input data-role="abv" type="range" min="40" max="65" step="0.1" value="46" style="width:100%"></label><br>' +
          '<label>Volume to bottle (L) <span data-role="volLabel"></span><br>' +
            '<input data-role="vol" type="range" min="10" max="500" step="1" value="200" style="width:100%"></label><br>' +
          '<label>Bottle size <select data-role="size">' +
            BOTTLE_SIZES.map(function (s) {
              return '<option' + (s === 700 ? ' selected' : '') + '>' + s + '</option>';
            }).join('') + '</select> ml</label> ' +
          '<label>Packaging <select data-role="pack">' +
            Object.keys(PACKAGING).map(function (k) {
              return '<option value="' + k + '"' +
                (k === 'premium' ? ' selected' : '') + '>' + k + '</option>';
            }).join('') + '</select></label><br>' +
          '<label><input data-role="chill" type="checkbox"> Chill-filtered</label> ' +
          '<label><input data-role="natural" type="checkbox" checked> Natural colour</label><br>' +
          '<label>Shelf price £<input data-role="price" type="number" min="5" step="1" style="width:110px"></label> ' +
          '<button data-act="suggest">Use suggested</button><br>' +
          '<button data-act="bottle" style="font-size:16px">🍾 Bottle this release</button>' +
          '<div data-role="msg" style="color:var(--mut);margin-top:6px"></div>' +
        '</div>' +
        '<div style="min-width:300px;flex:1">' +
          '<canvas data-role="chart" width="520" height="240" style="width:100%"></canvas>' +
          '<div data-role="summary"></div>' +
        '</div>' +
      '</div>';

    var q = function (sel) { return el.querySelector(sel); };
    var pickerEl = q('[data-role="picker"]');

    function ownedCasks() { return ctx.state.casks || []; }

    function currentParcel() {
      var casks = ownedCasks();
      if (!casks.length) return demoCask();
      if (useVat && casks.length > 1) return vatCasks(casks);
      var sel = q('[data-role="caskSel"]');
      var id = sel ? sel.value : casks[0].id;
      return casks.filter(function (c) { return c.id === id; })[0] || casks[0];
    }

    function renderPicker() {
      var casks = ownedCasks();
      if (!casks.length) {
        pickerEl.innerHTML = '<p style="color:var(--mut)">You own no casks yet — ' +
          'exploring with a <strong>sample cask</strong>. Hunt a real cask first, ' +
          'then come back to bottle it.</p>';
        return;
      }
      pickerEl.innerHTML =
        '<label>Cask <select data-role="caskSel">' +
        casks.map(function (c) {
          return '<option value="' + esc(c.id) + '">' + esc(c.source) + ' ' +
            Math.floor(c.ageYears) + 'y · ' + esc(c.caskType) + ' · ' +
            Math.round(c.volumeL) + 'L @ ' + Number(c.spiritAbv).toFixed(1) + '%</option>';
        }).join('') + '</select></label> ' +
        (casks.length > 1
          ? '<label><input data-role="vat" type="checkbox"' +
            (useVat ? ' checked' : '') + '> Vat all ' + casks.length + ' casks</label>'
          : '');
      var sel = q('[data-role="caskSel"]');
      if (sel) sel.addEventListener('change', syncFromParcel);
      var vatBox = q('[data-role="vat"]');
      if (vatBox) vatBox.addEventListener('change', function () {
        useVat = vatBox.checked;
        syncFromParcel();
      });
    }

    function readOpts(parcel) {
      return {
        name: q('[data-role="name"]').value || undefined,
        brandName: ctx.state.brand && ctx.state.brand.name,
        targetAbv: Number(q('[data-role="abv"]').value),
        volumeUsedL: Number(q('[data-role="vol"]').value),
        bottleMl: Number(q('[data-role="size"]').value),
        packaging: q('[data-role="pack"]').value,
        chillFiltered: q('[data-role="chill"]').checked,
        naturalColor: q('[data-role="natural"]').checked,
        bottlePrice: Number(q('[data-role="price"]').value) || undefined,
        presentation: ctx.state.brand && ctx.state.brand.presentation,
        reputation: ctx.state.reputation,
        year: ctx.state.year
      };
    }

    function preview() {
      var parcel = currentParcel();
      var opts = readOpts(parcel);
      var result = bottleRelease(parcel, opts);
      return { parcel: parcel, opts: opts, result: result };
    }

    function syncFromParcel() {
      var parcel = currentParcel();
      var vol = q('[data-role="vol"]');
      vol.max = Math.max(10, Math.floor(parcel.volumeL));
      vol.value = Math.floor(parcel.volumeL);
      var abv = q('[data-role="abv"]');
      abv.max = Math.min(75, Math.max(46, Math.floor(parcel.spiritAbv)));
      if (Number(abv.value) > Number(abv.max)) abv.value = abv.max;
      q('[data-role="name"]').value =
        ((ctx.state.brand && ctx.state.brand.name) || 'WhiskyBoss IB') + ' ' +
        parcel.source.replace(' (sample)', '') + ' ' +
        Math.floor(parcel.ageYears) + ' Year Old';
      var p = preview();
      q('[data-role="price"]').value = p.result.suggestion.price;
      render();
    }

    function drawChart(result) {
      var cv = q('[data-role="chart"]');
      var g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      g.fillStyle = '#f7ead2'; g.font = '13px Georgia';
      g.fillText('Flavour profile after filtration choices', 6, 16);
      var profile = result.release.profile;
      var maxV = 1.6;
      E.COMPOUNDS.forEach(function (c, i) {
        var y = 30 + i * 20;
        var v = profile[c] || 0;
        g.fillStyle = '#c9ab7c';
        g.fillText(c, 6, y + 11);
        g.strokeStyle = '#5a3d1e';
        g.strokeRect(110, y, cv.width - 170, 13);
        g.fillStyle = c === 'phenol' ? '#8fd0a8' : '#e8a33d';
        g.fillRect(111, y + 1, (cv.width - 172) * clamp(v / maxV, 0, 1), 11);
        g.fillStyle = '#f7ead2';
        g.fillText(v.toFixed(2), cv.width - 52, y + 11);
      });
    }

    function render() {
      var p = preview();
      var r = p.result;
      var rel = r.release;
      q('[data-role="abvLabel"]').textContent =
        Number(q('[data-role="abv"]').value).toFixed(1) + '% ABV (cask ' +
        Number(p.parcel.spiritAbv).toFixed(1) + '%)';
      q('[data-role="volLabel"]').textContent =
        q('[data-role="vol"]').value + 'L of ' + Math.round(p.parcel.volumeL) + 'L';
      q('[data-role="summary"]').innerHTML =
        '<table style="width:100%">' +
        row('Outturn', rel.bottles + ' × ' + rel.bottleMl + 'ml bottles') +
        row('Water to add', r.outturn.waterL.toFixed(1) + 'L → ' +
          r.outturn.finalVolumeL.toFixed(1) + 'L at ' + rel.abv.toFixed(1) + '%') +
        row('Filtration', esc(r.filtration.note) + ' Clarity ' +
          Math.round(r.filtration.clarity * 100) + '%, haze risk ' +
          Math.round(r.filtration.hazeRisk * 100) + '%') +
        row('Colour', esc(r.colour.labelClaim) + ' — ' + esc(r.colour.note)) +
        row('Unit cost', ctx.money(r.costs.unitCost) + ' (duty ' +
          ctx.money(r.costs.breakdown.duty) + ', glass ' +
          ctx.money(r.costs.breakdown.glass) + ', closure ' +
          ctx.money(r.costs.breakdown.closure) + ', label ' +
          ctx.money(r.costs.breakdown.labelStock) + ', carton ' +
          ctx.money(r.costs.breakdown.carton) + ', labour ' +
          ctx.money(r.costs.breakdown.labour) + ')') +
        row('Bottling spend', ctx.money(r.totalBottlingSpend) +
          ' incl. ' + ctx.money(r.costs.fixedCost) + ' fixed') +
        row('Suggested price', ctx.money(r.suggestion.price) + ' — ' +
          esc(r.suggestion.rationale)) +
        row('Presentation', Math.round(rel.presentation * 100) + ' / 100') +
        row('Age statement', esc(ageStatement(rel.ageYears))) +
        '</table>';
      q('[data-act="bottle"]').disabled = !!p.parcel.demo || rel.bottles < 1;
      q('[data-act="bottle"]').textContent = p.parcel.demo
        ? '🍾 Sample only — hunt a cask to bottle'
        : '🍾 Bottle ' + rel.bottles + ' bottles (' +
          ctx.money(r.totalBottlingSpend) + ')';
      drawChart(r);
    }

    function row(k, v) {
      return '<tr><td style="color:var(--mut)">' + esc(k) + '</td><td>' + v + '</td></tr>';
    }

    ['abv', 'vol', 'size', 'pack', 'chill', 'natural', 'price', 'name']
      .forEach(function (role) {
        var input = q('[data-role="' + role + '"]');
        input.addEventListener('input', render);
        input.addEventListener('change', render);
      });

    q('[data-act="suggest"]').addEventListener('click', function () {
      q('[data-role="price"]').value = preview().result.suggestion.price;
      render();
    });

    q('[data-act="bottle"]').addEventListener('click', function () {
      var p = preview();
      if (p.parcel.demo) return;
      var r = p.result;
      if (r.release.bottles < 1) {
        q('[data-role="msg"]').textContent = 'Not enough spirit for one bottle.';
        return;
      }
      if (!ctx.spend(r.totalBottlingSpend, 'Bottling: ' + r.release.name)) return;
      ctx.state.releases.push(r.release);
      if (useVat && p.parcel.components) {
        // Drain each component cask by the volume vatted.
        p.parcel.components.forEach(function (comp) {
          var idx = ctx.state.casks.findIndex(function (c) { return c.id === comp.caskId; });
          if (idx < 0) return;
          var cask = ctx.state.casks[idx];
          var fracUsed = cask.volumeL > 0
            ? (comp.volumeL * r.usedVolumeL / p.parcel.volumeL) / cask.volumeL : 1;
          cask.volumeL = round2(cask.volumeL * (1 - clamp(fracUsed, 0, 1)));
          cask.costBasis = Math.round(cask.costBasis * (1 - clamp(fracUsed, 0, 1)));
          if (cask.volumeL <= 1) ctx.state.casks.splice(idx, 1);
        });
      } else {
        var idx2 = ctx.state.casks.findIndex(function (c) { return c.id === p.parcel.id; });
        if (idx2 >= 0) {
          if (r.remainingCask) ctx.state.casks[idx2] = r.remainingCask;
          else ctx.state.casks.splice(idx2, 1);
        }
      }
      ctx.log('🍾 Bottled "' + r.release.name + '" — ' + r.release.bottles +
        ' bottles at ' + r.release.abv.toFixed(1) + '%, ' +
        ctx.money(r.release.bottlePrice) + ' each. Launch it in Releases & Auctions.');
      q('[data-role="msg"]').textContent =
        'Bottled. Head to Releases & Auctions to launch.';
      ctx.save();
      renderPicker();
      syncFromParcel();
    });

    renderPicker();
    syncFromParcel();

    return function cleanup() {
      if (destroyed) return;
      destroyed = true;
      el.innerHTML = '';
    };
  }

  var MOD = {
    id: 'bottling',
    title: 'Bottling Hall',
    icon: '🍾',
    group: 'IB Brand',
    desc: 'Dilution maths, chill filtration, natural colour, outturn and ' +
      'unit costs — turn an owned cask or vat into a bottled release.',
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
