/*
 * WhiskyBoss Distillery + IB — Cask Warehouse (site #1007)
 * ========================================================
 * Fill casks with new-make spirit, choose wood, char and warehouse
 * climate, then let the years do their work: extraction kinetics,
 * oxidation, the angel's share, ABV drift, and quality that rises,
 * peaks, and eventually slides into over-oaked decline. Casks live in
 * ctx.state.casks; time passes through ctx.advanceYears.
 *
 * Each cask remembers its baseProfile (the spirit as filled) and its
 * initialVolumeL, so its current profile and volume can always be
 * recomputed from first principles at its current age — no drift, no
 * double-counted extraction when years advance in several steps.
 *
 * Pure logic lives in `api` (no DOM, testable in Node); the browser UI
 * is built only inside mount(). Aging chemistry comes from the shared
 * engine (window.WB_ENGINE / ../js/engine.js).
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
   * Cooperage and climate catalogues (fictional house data). Cask
   * prices reflect the modern scramble for sherry wood; warehouse rent
   * is per cask per year.
   * ------------------------------------------------------------------ */

  var CASK_INFO = {
    'First-fill bourbon barrel': { price: 420, note: 'Vanilla, coconut, honey — the backbone of Scotch-style maturation.' },
    'Refill bourbon barrel': { price: 210, note: 'Gentle wood; lets spirit character lead over decades.' },
    'First-fill sherry butt': { price: 1850, note: 'Dark fruit, walnut, chocolate. Expensive, scarce, glorious.' },
    'Refill sherry butt': { price: 820, note: 'Dried fruit and spice at a slower, safer pace.' },
    'Port pipe': { price: 1240, note: 'Red berries and jammy sweetness in a huge, slow cask.' },
    'Virgin oak cask': { price: 680, note: 'Maximum extraction: vanilla blast, tannin risk, fast colour.' },
    'Wine barrique': { price: 760, note: 'Small cask, big surface area — fruit and oak in a hurry.' },
    'Mizunara-style oak': { price: 2400, note: 'Incense, sandalwood, coconut. Leaky, rare, revered.' }
  };

  var CLIMATES = {
    'Dunnage warehouse (cool, humid)': {
      tempC: 10, humidity: 0.85, rentPerCaskYear: 42,
      note: 'Earthen floor, thick stone walls. Slow, even maturation; ABV drifts down.'
    },
    'Racked warehouse (temperate)': {
      tempC: 13, humidity: 0.72, rentPerCaskYear: 34,
      note: 'Steel racks, twelve casks high. The modern standard.'
    },
    'Top-floor racked (warm)': {
      tempC: 18, humidity: 0.62, rentPerCaskYear: 38,
      note: 'Heat rises: faster extraction, thirstier angels, ABV holds up.'
    },
    'Tropical warehouse': {
      tempC: 27, humidity: 0.8, rentPerCaskYear: 55,
      note: 'Taiwan-style heat. Three years here can taste like ten — and the angels take 6% a year.'
    },
    'Dry continental store': {
      tempC: 16, humidity: 0.45, rentPerCaskYear: 36,
      note: 'Water evaporates faster than alcohol: strength climbs as volume falls.'
    },
    'Seaside warehouse': {
      tempC: 11, humidity: 0.9, rentPerCaskYear: 48,
      note: 'Salt air and damp stone; slow loss, maritime edge.'
    }
  };

  var CHAR_LEVELS = [
    { level: 0, name: 'Toasted only', note: 'No char layer; raw wood sugars and tannin.' },
    { level: 1, name: 'Light char', note: 'A whisper of carbon filtering.' },
    { level: 2, name: 'Medium char', note: 'Balanced filtration and vanilla.' },
    { level: 3, name: 'Heavy char', note: 'The bourbon standard; deep caramelised layer.' },
    { level: 4, name: 'Alligator char', note: 'Cracked, blackened staves; maximum filtration.' }
  ];

  var DEFAULT_CLIMATE = 'Dunnage warehouse (cool, humid)';
  var caskCounter = 0;

  function climateOf(name) {
    return CLIMATES[name] || CLIMATES[DEFAULT_CLIMATE];
  }
  function caskCatalog() {
    return Object.keys(E.CASKS).map(function (name) {
      var c = E.CASKS[name];
      return {
        caskType: name, sizeL: c.sizeL, rate: c.rate,
        vanillin: c.vanillin, lactone: c.lactone, tannin: c.tannin, sweet: c.sweet,
        price: CASK_INFO[name] ? CASK_INFO[name].price : 500,
        note: CASK_INFO[name] ? CASK_INFO[name].note : ''
      };
    });
  }
  function climateCatalog() {
    return Object.keys(CLIMATES).map(function (name) {
      var c = CLIMATES[name];
      return {
        name: name, tempC: c.tempC, humidity: c.humidity,
        rentPerCaskYear: c.rentPerCaskYear, note: c.note
      };
    });
  }

  /* ------------------------------------------------------------------ *
   * Climate physics, exposed for the UI and tests: how fast wood
   * extraction runs, how thirsty the angels are, and which way the
   * strength drifts in a given warehouse.
   * ------------------------------------------------------------------ */

  function climateEffect(climateName, years, caskType) {
    var climate = climateOf(climateName);
    var yrs = clamp(years == null ? 12 : years, 0, 60);
    var probe = E.ageCask(
      { profile: E.zeroProfile(), spiritAbv: 63.5 },
      { cask: caskType || 'First-fill bourbon barrel', years: yrs,
        warehouseTempC: climate.tempC, humidity: climate.humidity, charLevel: 3 });
    var baseline = E.ageCask(
      { profile: E.zeroProfile(), spiritAbv: 63.5 },
      { cask: caskType || 'First-fill bourbon barrel', years: yrs,
        warehouseTempC: 11, humidity: 0.75, charLevel: 3 });
    return {
      climate: CLIMATES[climateName] ? climateName : DEFAULT_CLIMATE,
      tempC: climate.tempC,
      humidity: climate.humidity,
      years: yrs,
      extraction: round(probe.extraction, 3),
      extractionVsBaseline: round(probe.extraction / Math.max(0.001, baseline.extraction), 2),
      lossRatePerYear: round(probe.lossRatePerYear, 4),
      volumeFactor: round(probe.volumeFactor, 3),
      angelsSharePct: round((1 - probe.volumeFactor) * 100, 1),
      abvDrift: round(63.5 - probe.finalAbv, 1),
      rentPerCaskYear: climate.rentPerCaskYear,
      rentTotal: round(climate.rentPerCaskYear * yrs, 0),
      character: climate.tempC >= 22 ? 'fast & intense'
        : climate.tempC >= 15 ? 'brisk'
        : climate.humidity >= 0.85 ? 'slow & damp' : 'slow & even'
    };
  }

  /* ------------------------------------------------------------------ *
   * Filling casks. Pure: returns the cask record plus its cost; the
   * caller pays (ctx.spend), deducts spirit, and pushes to state.
   * ------------------------------------------------------------------ */

  function fillCost(caskType, count, market) {
    var info = CASK_INFO[caskType] || { price: 500 };
    var n = Math.max(1, Math.floor(count || 1));
    var shortage = clamp(market && market.sherryShortage || 0, 0, 1);
    var sherryBoost = /sherry/i.test(caskType) ? 1 + shortage * 0.85 : 1;
    var perCask = Math.round(info.price * sherryBoost);
    return {
      perCask: perCask,
      count: n,
      casksTotal: perCask * n,
      fillingLabour: 45 * n,
      total: perCask * n + 45 * n,
      sherryShortageBoost: round(sherryBoost, 2)
    };
  }

  function fillCask(newMake, rawOpts) {
    rawOpts = rawOpts || {};
    var spirit = newMake && newMake.profile ? newMake : {
      profile: E.ferment({}).profile, spiritAbv: 63.5, liters: 0
    };
    var caskType = E.CASKS[rawOpts.caskType] ? rawOpts.caskType : 'First-fill bourbon barrel';
    var climateName = CLIMATES[rawOpts.climate] ? rawOpts.climate : DEFAULT_CLIMATE;
    var charLevel = clamp(rawOpts.charLevel == null ? 3 : rawOpts.charLevel, 0, 4);
    var sizeL = E.CASKS[caskType].sizeL;
    var fillLiters = clamp(rawOpts.fillLiters == null ? sizeL : rawOpts.fillLiters, 20, sizeL);
    var region = rawOpts.region || 'Highland-style';
    caskCounter += 1;
    var id = rawOpts.id || ('WB-' + (rawOpts.year || 2026) + '-' +
      String(caskCounter).padStart(4, '0'));
    var cost = fillCost(caskType, 1, rawOpts.market);
    // Spirit cost basis allocated by volume, when known.
    var spiritShare = spirit.liters > 0 && spirit.costBasis
      ? spirit.costBasis * fillLiters / spirit.liters : 0;

    var cask = {
      id: id,
      source: 'house',
      region: region,
      caskType: caskType,
      ageYears: 0,
      volumeL: fillLiters,
      initialVolumeL: fillLiters,
      quality: round(clamp(spirit.quality == null ? 62 : spirit.quality, 5, 99), 0),
      profile: E.cloneProfile(spirit.profile),
      baseProfile: E.cloneProfile(spirit.profile),
      spiritAbv: clamp(spirit.spiritAbv == null ? 63.5 : spirit.spiritAbv, 40, 80),
      fillAbv: clamp(spirit.spiritAbv == null ? 63.5 : spirit.spiritAbv, 40, 80),
      charLevel: charLevel,
      climate: climateName,
      filledYear: rawOpts.year == null ? null : rawOpts.year,
      barley: spirit.barley || null,
      peatPpm: spirit.peatPpm || 0,
      costBasis: round(cost.total + spiritShare, 0)
    };
    return { cask: cask, cost: cost.total, fillLiters: fillLiters };
  }

  /* ------------------------------------------------------------------ *
   * Aging. refreshCask recomputes a cask's present state from its
   * base profile at its current age; ageAllCasks advances a list by n
   * years and returns fresh records (inputs are not mutated).
   * ------------------------------------------------------------------ */

  function refreshCask(cask, climateName) {
    var climate = climateOf(climateName || cask.climate);
    var age = clamp(cask.ageYears || 0, 0, 60);
    var base = cask.baseProfile || cask.profile || E.zeroProfile();
    var aged = E.ageCask(
      { profile: base, spiritAbv: cask.fillAbv || cask.spiritAbv || 63.5 },
      { cask: cask.caskType, years: age, warehouseTempC: climate.tempC,
        humidity: climate.humidity, charLevel: cask.charLevel == null ? 3 : cask.charLevel });
    // Estimate the original fill for casks that arrived without one
    // (e.g. bought on the IB market): unwind the angel's share so far.
    var initial = cask.initialVolumeL;
    if (!initial) {
      var atAge = E.ageCask(
        { profile: base, spiritAbv: 63.5 },
        { cask: cask.caskType, years: age, warehouseTempC: climate.tempC,
          humidity: climate.humidity, charLevel: 3 });
      initial = (cask.volumeL || 200) / Math.max(0.05, atAge.volumeFactor);
    }
    var out = Object.assign({}, cask);
    out.profile = aged.profile;
    out.baseProfile = E.cloneProfile(base);
    out.initialVolumeL = round(initial, 1);
    out.volumeL = round(initial * aged.volumeFactor, 1);
    out.spiritAbv = round(aged.finalAbv, 1);
    out.quality = round(aged.quality, 0);
    out.extraction = round(aged.extraction, 3);
    out.angelsSharePct = round((1 - aged.volumeFactor) * 100, 1);
    out.climate = CLIMATES[climateName || cask.climate] ? (climateName || cask.climate) : DEFAULT_CLIMATE;
    return out;
  }

  function ageAllCasks(casks, years, climateName) {
    var n = clamp(years == null ? 1 : years, 0, 40);
    return (casks || []).map(function (cask) {
      var aged = Object.assign({}, cask, { ageYears: clamp((cask.ageYears || 0) + n, 0, 60) });
      return refreshCask(aged, climateName || cask.climate);
    });
  }

  /* What the angels take from a whole warehouse over a period, plus
   * the rent bill for keeping it there. */
  function warehouseLoss(casks, years, climateName) {
    var list = casks || [];
    var n = clamp(years == null ? 1 : years, 0, 40);
    var before = list.reduce(function (s, c) { return s + (c.volumeL || 0); }, 0);
    var after = ageAllCasks(list, n, climateName)
      .reduce(function (s, c) { return s + (c.volumeL || 0); }, 0);
    var rent = list.reduce(function (s, c) {
      return s + climateOf(climateName || c.climate).rentPerCaskYear * n;
    }, 0);
    var lost = Math.max(0, before - after);
    return {
      caskCount: list.length,
      years: n,
      volumeBeforeL: round(before, 0),
      volumeAfterL: round(after, 0),
      lostLiters: round(lost, 0),
      lostPct: round(before > 0 ? lost / before * 100 : 0, 1),
      bottlesLostEquivalent: round(lost / 0.7, 0),
      rentTotal: round(rent, 0),
      rentPerCaskYearAvg: list.length ? round(rent / list.length / Math.max(1, n), 0) : 0
    };
  }

  /* ------------------------------------------------------------------ *
   * Valuation and sampling
   * ------------------------------------------------------------------ */

  function caskValue(cask, market) {
    var refreshed = refreshCask(cask);
    var marketPrice = E.caskPrice(refreshed, market || {});
    var bottles = Math.floor(refreshed.volumeL / 0.7);
    var costBasis = refreshed.costBasis || 0;
    return {
      id: refreshed.id,
      marketValue: marketPrice,
      costBasis: costBasis,
      unrealisedGain: marketPrice - costBasis,
      bottlesAtCaskStrength: bottles,
      valuePerBottle: bottles ? round(marketPrice / bottles, 0) : 0,
      valuePerLiter: refreshed.volumeL ? round(marketPrice / refreshed.volumeL, 0) : 0,
      ageYears: refreshed.ageYears,
      quality: refreshed.quality
    };
  }

  function readiness(cask) {
    var r = refreshCask(cask);
    var age = r.ageYears || 0;
    var tannin = r.profile.tannin || 0;
    var score = E.scoreProfile(r.profile, r.quality);
    var stage, advice;
    if (age < 3) {
      stage = 'new-make in wood';
      advice = 'Legally spirit, not yet whisky in spirit. Leave it alone.';
    } else if (age < 8) {
      stage = 'young & lively';
      advice = 'Bottlable for a vibrant young release, but patience is paying compound interest.';
    } else if (tannin > 1.15) {
      stage = 'over-oaked risk';
      advice = 'Tannin is taking over — bottle soon or blend it away.';
    } else if (age <= 25) {
      stage = 'prime window';
      advice = 'Wood and spirit in balance. This is what the warehouse is for.';
    } else if (age <= 40) {
      stage = 'old & distinguished';
      advice = 'Rare air: fruit fades, oak and wax deepen. Watch the volume.';
    } else {
      stage = 'ancient survivor';
      advice = 'Every extra year is a gamble against evaporation and oak.';
    }
    return {
      stage: stage, advice: advice, score: score,
      ageYears: age, quality: r.quality,
      extraction: r.extraction, angelsSharePct: r.angelsSharePct
    };
  }

  function sampleCask(cask) {
    var r = refreshCask(cask);
    var notes = E.tastingNotes(r.profile);
    var ready = readiness(r);
    var colour = clamp(r.extraction * 1.15 +
      (/sherry|port/i.test(r.caskType) ? 0.35 : 0), 0, 1.6);
    var colourName = colour < 0.2 ? 'pale straw'
      : colour < 0.5 ? 'gold'
      : colour < 0.85 ? 'deep amber'
      : colour < 1.2 ? 'mahogany' : 'dark treacle';
    return {
      id: r.id,
      ageYears: r.ageYears,
      volumeL: r.volumeL,
      spiritAbv: r.spiritAbv,
      quality: r.quality,
      score: ready.score,
      stage: ready.stage,
      advice: ready.advice,
      colour: colourName,
      notes: notes.slice(0, 6),
      nose: notes.slice(0, 3).map(function (n) { return n.note; }).join(', ') || 'quiet spirit',
      palate: notes.slice(3, 6).map(function (n) { return n.note; }).join(', ') || 'still developing',
      profile: r.profile
    };
  }

  function inventorySummary(casks, market) {
    var list = (casks || []).map(function (c) { return refreshCask(c); });
    var totalVolume = list.reduce(function (s, c) { return s + c.volumeL; }, 0);
    var totalValue = list.reduce(function (s, c) { return s + E.caskPrice(c, market || {}); }, 0);
    var totalCost = list.reduce(function (s, c) { return s + (c.costBasis || 0); }, 0);
    var weightedAge = totalVolume > 0
      ? list.reduce(function (s, c) { return s + c.ageYears * c.volumeL; }, 0) / totalVolume : 0;
    var byType = {};
    list.forEach(function (c) { byType[c.caskType] = (byType[c.caskType] || 0) + 1; });
    return {
      caskCount: list.length,
      totalVolumeL: round(totalVolume, 0),
      totalBottles: Math.floor(totalVolume / 0.7),
      totalMarketValue: totalValue,
      totalCostBasis: totalCost,
      unrealisedGain: totalValue - totalCost,
      weightedAgeYears: round(weightedAge, 1),
      oldestYears: list.length ? Math.max.apply(null, list.map(function (c) { return c.ageYears; })) : 0,
      byType: byType
    };
  }

  /* Project one cask forward year by year (for charts / decisions). */
  function agingTrajectory(cask, maxYears) {
    var cap = clamp(maxYears == null ? 40 : maxYears, 1, 60);
    var rows = [];
    for (var y = 0; y <= cap; y += (cap > 20 ? 2 : 1)) {
      var probe = refreshCask(Object.assign({}, cask, { ageYears: y }));
      rows.push({
        years: y,
        volumeL: probe.volumeL,
        spiritAbv: probe.spiritAbv,
        quality: probe.quality,
        extraction: probe.extraction,
        score: E.scoreProfile(probe.profile, probe.quality),
        marketValue: E.caskPrice(probe, {})
      });
    }
    var peak = rows.reduce(function (a, b) { return b.score > a.score ? b : a; }, rows[0]);
    return { rows: rows, peakScoreYear: peak.years, peakScore: peak.score };
  }

  var api = {
    fillCask: fillCask,
    fillCost: fillCost,
    ageAllCasks: ageAllCasks,
    refreshCask: refreshCask,
    warehouseLoss: warehouseLoss,
    caskValue: caskValue,
    sampleCask: sampleCask,
    climateEffect: climateEffect,
    readiness: readiness,
    inventorySummary: inventorySummary,
    agingTrajectory: agingTrajectory,
    caskCatalog: caskCatalog,
    climateCatalog: climateCatalog,
    CASK_INFO: CASK_INFO,
    CLIMATES: CLIMATES,
    CHAR_LEVELS: CHAR_LEVELS,
    DEFAULT_CLIMATE: DEFAULT_CLIMATE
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

  function ageColor(age, quality) {
    // Young casks pale, old casks deep amber; quality adds saturation.
    var t = clamp(age / 30, 0, 1);
    var r = Math.round(120 + t * 110);
    var g = Math.round(85 + t * 45 - (100 - quality) * 0.25);
    var b = Math.round(45 - t * 25);
    return 'rgb(' + r + ',' + Math.max(30, g) + ',' + Math.max(12, b) + ')';
  }

  function drawWarehouse(canvas, casks) {
    var g = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#120b05'; g.fillRect(0, 0, W, H);
    g.font = '11px Georgia,serif';
    if (!casks.length) {
      g.fillStyle = '#c9ab7c';
      g.fillText('The warehouse echoes. Fill a cask to hear it thump.', 18, 30);
      return;
    }
    var cols = Math.max(4, Math.ceil(Math.sqrt(casks.length * W / H)));
    var rows = Math.ceil(casks.length / cols);
    var cw = (W - 24) / cols, ch = (H - 44) / Math.max(1, rows);
    casks.slice(0, cols * rows).forEach(function (cask, i) {
      var x = 12 + (i % cols) * cw;
      var y = 12 + Math.floor(i / cols) * ch;
      var r = refreshCask(cask);
      var fillFrac = clamp(r.volumeL / Math.max(1, r.initialVolumeL), 0.05, 1);
      // Cask body.
      g.fillStyle = ageColor(r.ageYears, r.quality);
      g.strokeStyle = '#3a2612'; g.lineWidth = 2;
      var bx = x + 4, by = y + 4, bw = cw - 8, bh = ch - 22;
      g.beginPath();
      g.ellipse(bx + bw / 2, by + bh / 2, bw / 2, bh / 2, 0, 0, Math.PI * 2);
      g.fill(); g.stroke();
      // Hoops.
      g.strokeStyle = 'rgba(20,12,5,0.65)'; g.lineWidth = 2;
      [-0.28, 0, 0.28].forEach(function (off) {
        g.beginPath();
        g.ellipse(bx + bw / 2, by + bh / 2 + off * bh, bw / 2 * 0.97, bh * 0.16, 0, 0, Math.PI * 2);
        g.stroke();
      });
      // Remaining volume gauge.
      g.fillStyle = 'rgba(18,11,5,0.8)';
      g.fillRect(bx, by + bh + 3, bw, 5);
      g.fillStyle = '#e8a33d';
      g.fillRect(bx, by + bh + 3, bw * fillFrac, 5);
      g.fillStyle = '#f7ead2';
      g.fillText(r.ageYears + 'y', bx + bw / 2 - 10, by + bh / 2 + 4);
    });
    g.fillStyle = '#c9ab7c';
    g.fillText(casks.length + ' casks · colour deepens with age · gold bar = spirit remaining after the angel\'s share', 12, H - 8);
  }

  function mount(el, ctx) {
    var state = ctx.state;
    if (!Array.isArray(state.casks)) state.casks = [];
    var selectedId = null;

    el.innerHTML =
      '<p style="color:var(--mut)">Fill casks from your new-make, choose wood and warehouse, ' +
      'then advance the years. Extraction, oxidation and the angel\'s share do the rest — ' +
      'sample a cask any time to nose where it is heading.</p>' +
      '<div id="wSpirit" style="margin-bottom:8px"></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:end">' +
      '<label>Cask type<br><select id="wCaskType">' +
      caskCatalog().map(function (c) {
        return '<option value="' + esc(c.caskType) + '">' + esc(c.caskType) +
          ' (' + c.sizeL + ' L, ' + ctx.money(c.price) + ')</option>';
      }).join('') + '</select></label>' +
      '<label>Warehouse<br><select id="wClimate">' +
      climateCatalog().map(function (c) {
        return '<option value="' + esc(c.name) + '">' + esc(c.name) + '</option>';
      }).join('') + '</select></label>' +
      '<label>Char<br><select id="wChar">' +
      CHAR_LEVELS.map(function (c) {
        return '<option value="' + c.level + '"' + (c.level === 3 ? ' selected' : '') +
          '>' + c.level + ' — ' + esc(c.name) + '</option>';
      }).join('') + '</select></label>' +
      '<label>Region style<br><select id="wRegion">' +
      Object.keys(E.REGIONS).map(function (r) {
        return '<option' + (r === 'Highland-style' ? ' selected' : '') + '>' + esc(r) + '</option>';
      }).join('') + '</select></label>' +
      '<label>Count <span id="wCountV"></span><br><input id="wCount" type="range" min="1" max="12" step="1" value="2"></label>' +
      '</div>' +
      '<div style="margin:8px 0">' +
      '<button id="wFill">🛢 Fill casks</button>' +
      '<button data-years="1">📅 Advance 1 year</button>' +
      '<button data-years="5">📅 Advance 5 years</button>' +
      '<button data-years="10">📅 Advance 10 years</button>' +
      '<span id="wMsg" style="color:var(--acc2);margin-left:8px"></span></div>' +
      '<canvas id="wCanvas" width="860" height="300"></canvas>' +
      '<div id="wSummary" style="margin:10px 0"></div>' +
      '<div id="wClimateInfo" style="color:var(--mut);font-size:13px"></div>' +
      '<h3>Your casks</h3><div id="wTable"></div>' +
      '<div id="wSample" style="margin-top:12px"></div>';

    function $(id) { return el.querySelector('#' + id); }
    var inputs = {
      caskType: $('wCaskType'), climate: $('wClimate'), char: $('wChar'),
      region: $('wRegion'), count: $('wCount')
    };

    function table(headers, rows) {
      return '<table><tr>' + headers.map(function (h) {
        return '<th>' + esc(h) + '</th>';
      }).join('') + '</tr>' + rows.map(function (r) {
        return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
      }).join('') + '</table>';
    }

    function selCaskType() {
      return E.CASKS[inputs.caskType.value] ? inputs.caskType.value : 'First-fill bourbon barrel';
    }
    function selClimate() {
      return CLIMATES[inputs.climate.value] ? inputs.climate.value : DEFAULT_CLIMATE;
    }

    function render() {
      var count = parseInt(inputs.count.value, 10) || 1;
      $('wCountV').textContent = count;
      var nm = state.newMake;
      var cost = fillCost(selCaskType(), count, state.market);
      var sizeL = E.CASKS[selCaskType()].sizeL;

      $('wSpirit').innerHTML = nm && nm.liters > 0
        ? '🥃 New-make waiting: <strong>' + Math.round(nm.liters).toLocaleString() +
          ' L at ' + Number(nm.spiritAbv).toFixed(1) + '% ABV</strong>' +
          (nm.still ? ' from the ' + esc(nm.still) : '') +
          '. Filling ' + count + ' × ' + sizeL + ' L casks needs ' +
          (count * sizeL).toLocaleString() + ' L and costs ' + ctx.money(cost.total) +
          ' (wood + filling labour).'
        : '⚠️ No new-make waiting. Brew wash in the fermentation hall and run the stills first — ' +
          'or buy mature casks in cask-hunting for the IB side.';

      var refreshed = state.casks.map(function (c) { return refreshCask(c); });
      drawWarehouse($('wCanvas'), refreshed);
      var inv = inventorySummary(state.casks, state.market);
      var loss10 = warehouseLoss(state.casks, 10, selClimate());
      $('wSummary').innerHTML = refreshed.length
        ? '<strong>' + inv.caskCount + ' casks</strong>, ' + inv.totalVolumeL.toLocaleString() +
          ' L (' + inv.totalBottles.toLocaleString() + ' bottles), weighted age ' +
          inv.weightedAgeYears + ' years, market value <strong>' +
          ctx.money(inv.totalMarketValue) + '</strong> vs cost basis ' +
          ctx.money(inv.totalCostBasis) + ' (unrealised ' +
          (inv.unrealisedGain >= 0 ? '+' : '') + ctx.money(inv.unrealisedGain) + '). ' +
          'Next 10 years here: angels take ~' + loss10.lostLiters.toLocaleString() +
          ' L (' + loss10.lostPct + '%), rent ' + ctx.money(loss10.rentTotal) + '.'
        : 'No casks yet. Your first fill is the start of the empire.';

      var ce = climateEffect(selClimate(), 12, selCaskType());
      $('wClimateInfo').textContent = '🏚 ' + selClimate() + ': ' +
        climateOf(selClimate()).note + ' Over 12 years extraction reaches ' +
        Math.round(ce.extraction * 100) + '% (' + ce.extractionVsBaseline +
        '× baseline), angel\'s share ' + ce.angelsSharePct + '%, ABV drift ' +
        (ce.abvDrift >= 0 ? '−' : '+') + Math.abs(ce.abvDrift) + ' points.';

      $('wTable').innerHTML = refreshed.length ? table(
        ['Cask', 'Type', 'Age', 'Volume', 'ABV', 'Quality', 'Stage', 'Value', ''],
        refreshed.map(function (c) {
          var v = caskValue(c, state.market);
          var r = readiness(c);
          return [esc(c.id), esc(c.caskType), c.ageYears + ' y',
            Math.round(c.volumeL) + ' L', c.spiritAbv + '%', c.quality,
            esc(r.stage), ctx.money(v.marketValue),
            '<button data-sample="' + esc(c.id) + '">👃 Sample</button>'];
        })) : '<p style="color:var(--mut)">Empty racks, for now.</p>';

      el.querySelectorAll('[data-sample]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          selectedId = btn.getAttribute('data-sample');
          renderSample();
        });
      });
      renderSample();
    }

    function renderSample() {
      var box = $('wSample');
      var cask = state.casks.filter(function (c) { return c.id === selectedId; })[0];
      if (!cask) { box.innerHTML = ''; return; }
      var s = sampleCask(cask);
      var traj = agingTrajectory(cask, 40);
      box.innerHTML =
        '<h3>👃 Sample: ' + esc(s.id) + ' — ' + s.ageYears + ' years, ' +
        Math.round(s.volumeL) + ' L at ' + s.spiritAbv + '% ABV</h3>' +
        '<p>Colour: <strong>' + esc(s.colour) + '</strong> · Score <strong>' + s.score +
        '/100</strong> · ' + esc(s.stage) + '.<br>' +
        'Nose: ' + esc(s.nose) + '. Palate: ' + esc(s.palate) + '.<br>' +
        '<span style="color:var(--mut)">' + esc(s.advice) +
        ' Projected peak score around year ' + traj.peakScoreYear +
        ' (' + traj.peakScore + '/100).</span></p>' +
        profileBars(s.profile);
    }

    render();
    ['caskType', 'climate', 'char', 'region', 'count'].forEach(function (k) {
      inputs[k].addEventListener('input', render);
      inputs[k].addEventListener('change', render);
    });

    $('wFill').addEventListener('click', function () {
      var nm = state.newMake;
      var count = parseInt(inputs.count.value, 10) || 1;
      var sizeL = E.CASKS[selCaskType()].sizeL;
      if (!nm || !(nm.liters >= sizeL)) {
        $('wMsg').textContent = 'Not enough new-make for even one ' + sizeL + ' L cask.';
        return;
      }
      var affordable = Math.min(count, Math.floor(nm.liters / sizeL));
      var cost = fillCost(selCaskType(), affordable, state.market);
      if (!ctx.spend(cost.total, 'Fill ' + affordable + ' × ' + selCaskType())) {
        $('wMsg').textContent = 'Not enough cash for the wood (' + ctx.money(cost.total) + ').';
        return;
      }
      var filled = [];
      for (var i = 0; i < affordable; i++) {
        var res = fillCask(nm, {
          caskType: selCaskType(), climate: selClimate(),
          charLevel: parseInt(inputs.char.value, 10), region: inputs.region.value,
          year: state.year, market: state.market
        });
        state.casks.push(res.cask);
        filled.push(res.cask.id);
      }
      nm.liters = Math.max(0, nm.liters - affordable * sizeL);
      if (nm.liters < 20) delete state.newMake;
      selectedId = filled[filled.length - 1];
      ctx.save();
      ctx.log('🛢 Filled ' + affordable + ' × ' + selCaskType() + ' (' +
        filled.join(', ') + ') in the ' + selClimate() + ' for ' +
        ctx.money(cost.total) + '. See you in a decade.');
      $('wMsg').textContent = 'Filled ' + affordable + ' cask(s). The angels have been notified.';
      render();
    });

    el.querySelectorAll('[data-years]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var n = parseInt(btn.getAttribute('data-years'), 10) || 1;
        if (!state.casks.length) {
          $('wMsg').textContent = 'No casks to age — time still passes, sadly.';
        }
        var rent = warehouseLoss(state.casks, n).rentTotal;
        if (rent > 0 && !ctx.spend(rent, 'Warehouse rent, ' + n + ' year(s)')) {
          $('wMsg').textContent = 'Cannot cover warehouse rent (' + ctx.money(rent) + ').';
          return;
        }
        ctx.advanceYears(n);   // hub increments cask ages + moves the market
        state.casks = state.casks.map(function (c) { return refreshCask(c); });
        ctx.save();
        var inv = inventorySummary(state.casks, state.market);
        ctx.log('📅 ' + n + ' year(s) in the warehouse: ' + inv.caskCount +
          ' casks now worth ' + ctx.money(inv.totalMarketValue) +
          ' (weighted age ' + inv.weightedAgeYears + ' y).');
        $('wMsg').textContent = 'Year ' + state.year + '. The warehouse smells wonderful.';
        render();
      });
    });

    return function cleanup() { el.innerHTML = ''; };
  }

  var MOD = {
    id: 'cask-warehouse',
    title: 'Cask Warehouse',
    icon: '🛢',
    group: 'Distillery',
    desc: 'Fill casks, pick wood, char and climate, then advance the years through extraction, oxidation and the angel\'s share.',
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
