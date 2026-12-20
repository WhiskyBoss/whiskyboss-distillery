/*
 * WhiskyBoss Distillery + IB — Regions & Water (World)
 * ====================================================
 * Regional style character models, water-source chemistry, warehouse
 * climate geography and terroir synthesis on top of the shared engine.
 * Pure logic lives in `api`; DOM only inside mount(). All place and
 * source names are fictional "-style" archetypes.
 *
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
 */
(function () {
  'use strict';

  var E = (typeof window !== 'undefined' && window.WB_ENGINE) ||
    (typeof require !== 'undefined' ? require('../js/engine.js') : null);

  function clamp(v, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) v = lo;
    return v < lo ? lo : (v > hi ? hi : v);
  }
  function round(v, places) {
    var f = Math.pow(10, places == null ? 3 : places);
    return Math.round(v * f) / f;
  }

  /* ------------------------------------------------------------------ *
   * Regional archetypes. fruit/peat/hype come from the engine; the
   * rest (climate, water, warehouse, map position) is this module's
   * character model. Coordinates are abstract map space (0..1), not
   * real geography.
   * ------------------------------------------------------------------ */

  var REGION_DATA = {
    'Speyside-style': {
      color: '#e8a33d', x: 0.62, y: 0.24, tempC: 9.5, humidity: 0.78,
      rainfallMm: 850, altitudeM: 220, coastal: 0.25, warehouse: 'dunnage',
      idealHardness: 60, idealPeatWater: 0.1, barley: 'Golden Promise-style',
      yeast: 'Fruity ester bomb', reflux: 0.68, peatPpm: 2, cask: 'First-fill sherry butt',
      character: 'Orchard fruit, honey and polished oak; the fruit basket of the whisky world.',
      signature: ['pear drops', 'honey', 'vanilla custard']
    },
    'Islay-style': {
      color: '#6d7c8c', x: 0.18, y: 0.52, tempC: 10.5, humidity: 0.86,
      rainfallMm: 1400, altitudeM: 40, coastal: 1, warehouse: 'seaside dunnage',
      idealHardness: 45, idealPeatWater: 0.9, barley: 'Peated malt',
      yeast: 'Distillers M-style', reflux: 0.32, peatPpm: 42, cask: 'Refill bourbon barrel',
      character: 'Peat reek, sea spray and medicinal smoke over a sweet malt core.',
      signature: ['peat reek', 'bonfire smoke', 'citrus zest']
    },
    'Highland-style': {
      color: '#7fb069', x: 0.48, y: 0.16, tempC: 8.5, humidity: 0.8,
      rainfallMm: 1100, altitudeM: 380, coastal: 0.45, warehouse: 'dunnage',
      idealHardness: 35, idealPeatWater: 0.35, barley: 'Concerto-style',
      yeast: 'Brewers ale', reflux: 0.5, peatPpm: 10, cask: 'First-fill bourbon barrel',
      character: 'Heather honey, malt biscuit and a gentle smoke thread; broad-shouldered.',
      signature: ['malt biscuit', 'gentle smoke', 'polished oak']
    },
    'Lowland-style': {
      color: '#a8c686', x: 0.52, y: 0.72, tempC: 10, humidity: 0.74,
      rainfallMm: 750, altitudeM: 90, coastal: 0.3, warehouse: 'racked',
      idealHardness: 90, idealPeatWater: 0.02, barley: 'Concerto-style',
      yeast: 'Clean neutral', reflux: 0.82, peatPpm: 0, cask: 'Refill bourbon barrel',
      character: 'Light, grassy and delicate — triple-distilled elegance, aperitif whisky.',
      signature: ['cut grass', 'green apple', 'honey']
    },
    'Campbeltown-style': {
      color: '#b08968', x: 0.3, y: 0.68, tempC: 10.2, humidity: 0.84,
      rainfallMm: 1250, altitudeM: 60, coastal: 0.9, warehouse: 'seaside dunnage',
      idealHardness: 70, idealPeatWater: 0.55, barley: 'Bere heritage',
      yeast: 'Wild ambient', reflux: 0.38, peatPpm: 18, cask: 'Refill sherry butt',
      character: 'Oily, briny and funky — wet wool, engine oil and dried fruit in one glass.',
      signature: ['struck match', 'bonfire smoke', 'demerara sugar']
    },
    'Island-style': {
      color: '#5b8dd9', x: 0.24, y: 0.3, tempC: 9.8, humidity: 0.85,
      rainfallMm: 1350, altitudeM: 120, coastal: 0.95, warehouse: 'seaside dunnage',
      idealHardness: 40, idealPeatWater: 0.6, barley: 'Peated malt',
      yeast: 'Distillers M-style', reflux: 0.45, peatPpm: 24, cask: 'First-fill bourbon barrel',
      character: 'Maritime smoke and black pepper over orchard fruit; weather in a glass.',
      signature: ['bonfire smoke', 'pear drops', 'dry oak spice']
    },
    'Taiwan-style': {
      color: '#e07a5f', x: 0.84, y: 0.78, tempC: 23, humidity: 0.8,
      rainfallMm: 2100, altitudeM: 180, coastal: 0.55, warehouse: 'racked (hot)',
      idealHardness: 110, idealPeatWater: 0.05, barley: 'Concerto-style',
      yeast: 'Fruity ester bomb', reflux: 0.6, peatPpm: 3, cask: 'Port pipe',
      character: 'Tropical fruit at double speed — hot warehouses compress decades into years.',
      signature: ['tropical fruit', 'demerara sugar', 'vanilla custard']
    },
    'Japanese-style': {
      color: '#c97b84', x: 0.88, y: 0.38, tempC: 13, humidity: 0.72,
      rainfallMm: 1600, altitudeM: 300, coastal: 0.4, warehouse: 'dunnage',
      idealHardness: 25, idealPeatWater: 0.2, barley: 'Golden Promise-style',
      yeast: 'Brewers ale', reflux: 0.72, peatPpm: 8, cask: 'Mizunara-style oak',
      character: 'Precision and restraint — incense oak, white fruit, immaculate balance.',
      signature: ['green apple', 'coconut', 'polished oak']
    }
  };

  /* Fictional water sources with chemistry. hardness = mg/L as CaCO3,
   * peat = 0..1 peaty character, mineral = 0..1 dissolved mineral load,
   * ph typical range for process water. */
  var WATER_SOURCES = [
    { name: 'Granite Spring', hardness: 18, peat: 0.05, mineral: 0.12, ph: 6.4,
      desc: 'Very soft, slightly acidic spring off granite; lets esters sing.' },
    { name: 'Peat Moor Burn', hardness: 30, peat: 0.92, mineral: 0.2, ph: 5.6,
      desc: 'Tea-brown moorland stream; phenolic, soft, unmistakably peaty.' },
    { name: 'Limestone Aquifer', hardness: 240, peat: 0.02, mineral: 0.85, ph: 7.6,
      desc: 'Hard, alkaline well water; firm mouthfeel, muted fruit.' },
    { name: 'Highland Loch', hardness: 42, peat: 0.38, mineral: 0.25, ph: 6.2,
      desc: 'Soft loch water with a peat stain; the classic all-rounder.' },
    { name: 'Coastal Borehole', hardness: 130, peat: 0.15, mineral: 0.62, ph: 7.2,
      desc: 'Brackish edge and mineral grip; maritime character.' },
    { name: 'Mountain Snowmelt', hardness: 12, peat: 0.0, mineral: 0.06, ph: 6.8,
      desc: 'Near-distilled purity; delicate spirits keep every detail.' },
    { name: 'Volcanic Mineral Well', hardness: 175, peat: 0.08, mineral: 0.95, ph: 7.9,
      desc: 'Hot-climate mineral water; weighty, almost salty palate.' },
    { name: 'Forest Spring', hardness: 65, peat: 0.28, mineral: 0.35, ph: 6.6,
      desc: 'Balanced woodland spring; gentle peat, moderate hardness.' }
  ];

  function regionNames() { return Object.keys(REGION_DATA); }

  function waterSources(name) {
    if (name == null) {
      return WATER_SOURCES.map(function (w) {
        return { name: w.name, hardness: w.hardness, peat: w.peat,
          mineral: w.mineral, ph: w.ph, desc: w.desc };
      });
    }
    for (var i = 0; i < WATER_SOURCES.length; i++) {
      if (WATER_SOURCES[i].name === name) return waterSources()[i];
    }
    return null;
  }

  function resolveWater(water) {
    if (typeof water === 'string') return waterSources(water) || WATER_SOURCES[3];
    water = water || {};
    return {
      name: water.name || 'Custom source',
      hardness: clamp(water.hardness == null ? 60 : water.hardness, 0, 400),
      peat: clamp(water.peat == null ? 0.2 : water.peat, 0, 1),
      mineral: clamp(water.mineral == null ? 0.3 : water.mineral, 0, 1),
      ph: clamp(water.ph == null ? 6.8 : water.ph, 4.5, 9)
    };
  }

  /* ------------------------------------------------------------------ *
   * api: waterEffect
   *
   * Direction of travel (the testable contract):
   *  - peatier water  -> more phenol in the spirit
   *  - softer water   -> more ester expression (fruit lifts)
   *  - harder / more mineral water -> more acid/mineral grip and
   *    mouthfeel, slightly muted ester
   *  - acidic water   -> brighter acid note, cleaner sulfur
   * ------------------------------------------------------------------ */

  function waterEffect(water, profile) {
    var w = resolveWater(water);
    var softness = clamp(1 - w.hardness / 300, 0, 1);
    var modifiers = {
      ester: round(0.82 + softness * 0.38, 3),
      phenolAdd: round(w.peat * 0.34, 3),
      acid: round(0.9 + w.mineral * 0.28 + Math.max(0, 6.8 - w.ph) * 0.08, 3),
      sulfur: round(clamp(1.12 - Math.max(0, 7 - w.ph) * 0.12 - softness * 0.08, 0.6, 1.2), 3),
      tannin: round(0.94 + w.mineral * 0.14, 3),
      sugarSweet: round(0.95 + softness * 0.12, 3),
      mouthfeel: round(clamp(0.35 + w.mineral * 0.45 + w.hardness / 400 * 0.3, 0, 1.2), 3)
    };
    var adjusted = null;
    if (profile && typeof profile === 'object') {
      adjusted = E.cloneProfile(profile);
      adjusted.ester = clamp(adjusted.ester * modifiers.ester, 0, 3);
      adjusted.phenol = clamp(adjusted.phenol + modifiers.phenolAdd, 0, 3);
      adjusted.acid = clamp(adjusted.acid * modifiers.acid, 0, 3);
      adjusted.sulfur = clamp(adjusted.sulfur * modifiers.sulfur, 0, 3);
      adjusted.tannin = clamp(adjusted.tannin * modifiers.tannin, 0, 3);
      adjusted.sugarSweet = clamp(adjusted.sugarSweet * modifiers.sugarSweet, 0, 3);
      E.COMPOUNDS.forEach(function (c) { adjusted[c] = round(adjusted[c], 4); });
    }
    var classification = w.hardness < 40 ? 'soft' : w.hardness < 120 ? 'moderate'
      : w.hardness < 220 ? 'hard' : 'very hard';
    return {
      water: w, classification: classification, softness: round(softness, 3),
      modifiers: modifiers, profile: adjusted,
      summary: classification + ' water (hardness ' + w.hardness + ' mg/L, peat ' +
        w.peat.toFixed(2) + '): ester ×' + modifiers.ester + ', phenol +' +
        modifiers.phenolAdd + ', mouthfeel ' + modifiers.mouthfeel + '.'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: climateModel
   *
   * Warehouse geography: warmth accelerates extraction and the angel's
   * share; humidity decides whether ABV drifts down (humid, alcohol
   * escapes) or up (dry, water escapes). Mirrors engine.ageCask maths
   * so module predictions agree with cask outcomes.
   * ------------------------------------------------------------------ */

  function climateModel(input) {
    var tempC, humidity, coastal = 0.4, label = 'Custom warehouse';
    if (typeof input === 'string') {
      var d = REGION_DATA[input];
      if (!d) return null;
      tempC = d.tempC; humidity = d.humidity; coastal = d.coastal;
      label = input + ' (' + d.warehouse + ')';
    } else {
      input = input || {};
      tempC = clamp(input.tempC == null ? 11 : input.tempC, 0, 35);
      humidity = clamp(input.humidity == null ? 0.75 : input.humidity, 0.25, 0.98);
      coastal = clamp(input.coastal == null ? 0.4 : input.coastal, 0, 1);
      if (input.label) label = input.label;
    }
    var rate = Math.exp((tempC - 11) / 14);
    var lossRate = clamp(0.02 * rate * (1.25 - humidity * 0.5), 0.004, 0.09);
    var abvDriftPerYear = (humidity - 0.72) * 0.55;
    /* Years to reach ~80% of extraction asymptote in a bourbon barrel. */
    var yearsToPeak = clamp(10.5 / rate, 2.5, 40);
    return {
      label: label, tempC: tempC, humidity: humidity, coastal: coastal,
      maturationRate: round(rate, 3),
      angelsSharePerYear: round(lossRate, 4),
      volumeAfter12Years: round(Math.pow(1 - lossRate, 12), 3),
      abvDriftPerYear: round(abvDriftPerYear, 3),
      abvAfter12Years: round(clamp(63.5 - abvDriftPerYear * 12, 38, 72), 1),
      yearsToPeak: round(yearsToPeak, 1),
      maritimeInfluence: round(coastal * humidity, 3),
      verdict: tempC >= 20 ? 'Tropical warehouse — spirit matures at double speed, ' +
          'but the angels take a heavy cut. Bottle younger.'
        : tempC >= 14 ? 'Warm warehouse — brisk extraction, watch over-oaking.'
        : tempC >= 9 ? 'Classic temperate maturation — patience is rewarded.'
        : 'Cold warehouse — slow, gentle, decades-long maturation.'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: regionalCharacter + regionProfile (synthesis through engine)
   * ------------------------------------------------------------------ */

  function regionalCharacter(name) {
    var d = REGION_DATA[name], eng = E.REGIONS[name];
    if (!d || !eng) return null;
    var profile = regionProfile(name).profile;
    function score(v, scale) { return Math.round(clamp(v / scale * 100, 0, 100)); }
    return {
      name: name, character: d.character, signature: d.signature.slice(),
      color: d.color, hype: eng.hype,
      style: {
        fruit: score(profile.ester, 1.25),
        peat: score(profile.phenol, 1.35),
        oak: score(profile.tannin + profile.vanillin * 0.6, 1.6),
        sweet: score(profile.sugarSweet, 1.15),
        body: score(profile.lactone + profile.tannin * 0.5, 1.2),
        funk: score(profile.sulfur, 0.45)
      },
      process: { barley: d.barley, yeast: d.yeast, reflux: d.reflux,
        peatPpm: d.peatPpm, cask: d.cask, warehouse: d.warehouse }
    };
  }

  function regionProfile(name, opts) {
    opts = opts || {};
    var d = REGION_DATA[name], eng = E.REGIONS[name];
    if (!d || !eng) return null;
    var years = clamp(opts.years == null ? 12 : opts.years, 0, 50);
    var wash = E.ferment({ barley: d.barley, yeast: d.yeast,
      peatPpm: d.peatPpm, tempC: 27, days: 3.5 });
    var spirit = E.distill(wash, { reflux: d.reflux, cutStart: 0.18, cutEnd: 0.74 });
    var aged = E.ageCask(spirit, { cask: opts.cask || d.cask, years: years,
      warehouseTempC: d.tempC, humidity: d.humidity, charLevel: 3 });
    var p = aged.profile;
    /* Regional multipliers from the engine shape the final accent. */
    p.ester = clamp(p.ester * (0.75 + eng.fruit * 0.3), 0, 3);
    p.phenol = clamp(p.phenol * (0.55 + eng.peat * 0.45), 0, 3);
    var water = waterEffect(opts.water || {
      hardness: d.idealHardness, peat: d.idealPeatWater,
      mineral: 0.3, ph: 6.6
    }, p);
    p = water.profile;
    E.COMPOUNDS.forEach(function (c) { p[c] = round(p[c], 4); });
    return {
      name: name, years: years, profile: p,
      quality: round(aged.quality, 1), finalAbv: round(aged.finalAbv, 1),
      volumeFactor: round(aged.volumeFactor, 3),
      notes: E.tastingNotes(p),
      score: E.scoreProfile(p, aged.quality),
      climate: climateModel(name), water: water,
      character: d.character, hype: eng.hype
    };
  }

  /* ------------------------------------------------------------------ *
   * api: terroirScore
   *
   * How well a chosen water + warehouse fit a region's ideal. Matching
   * the region's ideal hardness/peat and climate scores highest;
   * deliberate contrast is allowed but scores lower on "authenticity".
   * ------------------------------------------------------------------ */

  function terroirScore(region, water, warehouse) {
    var d = REGION_DATA[region];
    if (!d) return null;
    var w = resolveWater(water || { hardness: d.idealHardness, peat: d.idealPeatWater });
    warehouse = warehouse || {};
    var tempC = clamp(warehouse.tempC == null ? d.tempC : warehouse.tempC, 0, 35);
    var humidity = clamp(warehouse.humidity == null ? d.humidity : warehouse.humidity, 0.25, 0.98);
    var hardnessFit = clamp(100 - Math.abs(w.hardness - d.idealHardness) * 0.55, 0, 100);
    var peatFit = clamp(100 - Math.abs(w.peat - d.idealPeatWater) * 130, 0, 100);
    var climateFit = clamp(100 - Math.abs(tempC - d.tempC) * 6 -
      Math.abs(humidity - d.humidity) * 90, 0, 100);
    var total = hardnessFit * 0.35 + peatFit * 0.35 + climateFit * 0.3;
    return {
      region: region, score: round(clamp(total, 0, 100), 1),
      breakdown: {
        hardnessFit: round(hardnessFit, 1), peatFit: round(peatFit, 1),
        climateFit: round(climateFit, 1)
      },
      verdict: total >= 85 ? 'Textbook terroir — water, peat and climate sing in key.'
        : total >= 65 ? 'Convincing regional accent with a house twist.'
        : total >= 45 ? 'Fusion style — interesting, but purists will argue.'
        : 'Deliberate contrast — market it as experimental, not regional.'
    };
  }


  /* ------------------------------------------------------------------ *
   * api: seasonalClimate, regionBlend, waterTreatment
   * ------------------------------------------------------------------ */

  function seasonalClimate(name) {
    var d = REGION_DATA[name];
    if (!d) return null;
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul',
      'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var amplitude = clamp(9 - Math.abs(d.tempC - 10) * 0.22, 2.5, 9);
    var rows = months.map(function (m, i) {
      var wave = Math.sin((i - 3.4) / 12 * Math.PI * 2);
      var tempC = d.tempC + wave * amplitude;
      var humidity = clamp(d.humidity - wave * 0.05 +
        (d.coastal - 0.5) * 0.03, 0.3, 0.97);
      var clim = climateModel({ tempC: tempC, humidity: humidity,
        coastal: d.coastal });
      return { month: m, tempC: round(tempC, 1),
        humidity: round(humidity, 3),
        maturationRate: clim.maturationRate,
        angelsSharePerYear: clim.angelsSharePerYear };
    });
    var avgRate = rows.reduce(function (s, r) {
      return s + r.maturationRate;
    }, 0) / rows.length;
    return { region: name, months: rows,
      averageMaturationRate: round(avgRate, 3),
      warmest: rows.reduce(function (a, b) {
        return b.tempC > a.tempC ? b : a;
      }),
      coldest: rows.reduce(function (a, b) {
        return b.tempC < a.tempC ? b : a;
      }) };
  }

  function regionBlend(nameA, nameB, weightA, opts) {
    var a = regionProfile(nameA, opts), b = regionProfile(nameB, opts);
    if (!a || !b) return null;
    var w = clamp(weightA == null ? 0.5 : weightA, 0, 1);
    var profile = E.blendProfiles([
      { profile: a.profile, weight: w },
      { profile: b.profile, weight: 1 - w }
    ]);
    E.COMPOUNDS.forEach(function (c) { profile[c] = round(profile[c], 4); });
    return {
      name: Math.round(w * 100) + '% ' + nameA + ' + ' +
        Math.round((1 - w) * 100) + '% ' + nameB,
      profile: profile,
      notes: E.tastingNotes(profile),
      score: E.scoreProfile(profile, a.quality * w + b.quality * (1 - w)),
      distanceToA: round(E.profileDistance(profile, a.profile), 3),
      distanceToB: round(E.profileDistance(profile, b.profile), 3),
      hype: round(a.hype * w + b.hype * (1 - w), 3)
    };
  }

  /* Treating process water: softening, peat filtration and mineral
   * dosing each move chemistry toward a target at a running cost.
   * Returns the treated water plus what it costs per year at a
   * notional distillery scale, so "just fix the water" has a price. */
  function waterTreatment(water, treatment) {
    var w = resolveWater(water);
    treatment = treatment || {};
    var soften = clamp(treatment.soften == null ? 0 : treatment.soften, 0, 1);
    var depeat = clamp(treatment.depeat == null ? 0 : treatment.depeat, 0, 1);
    var mineralDose = clamp(treatment.mineralDose == null ? 0
      : treatment.mineralDose, 0, 1);
    var phAdjust = clamp(treatment.phAdjust == null ? 0
      : treatment.phAdjust, -1.5, 1.5);
    var treated = {
      name: w.name + ' (treated)',
      hardness: round(w.hardness * (1 - soften * 0.82), 1),
      peat: round(w.peat * (1 - depeat * 0.9), 3),
      mineral: round(clamp(w.mineral * (1 - soften * 0.55) +
        mineralDose * 0.45, 0, 1), 3),
      ph: round(clamp(w.ph + phAdjust, 4.5, 9), 2)
    };
    var annualCost = Math.round(soften * 14000 + depeat * 9500 +
      mineralDose * 6200 + Math.abs(phAdjust) * 3800);
    var before = waterEffect(w), after = waterEffect(treated);
    return {
      before: w, after: treated, annualCost: annualCost,
      esterChange: round(after.modifiers.ester - before.modifiers.ester, 3),
      phenolChange: round(after.modifiers.phenolAdd -
        before.modifiers.phenolAdd, 3),
      summary: 'Treatment costs about £' + annualCost.toLocaleString('en-GB') +
        '/yr; ester modifier ' + before.modifiers.ester + ' → ' +
        after.modifiers.ester + ', peat phenol +' +
        before.modifiers.phenolAdd + ' → +' + after.modifiers.phenolAdd + '.'
    };
  }

  function warehouseTypes() {
    return [
      { type: 'dunnage', tempSwing: 0.55, humidity: 0.82, costPerCaskYear: 68,
        desc: 'Earth floor, thick stone walls; slow, even, romantic.' },
      { type: 'racked', tempSwing: 0.85, humidity: 0.7, costPerCaskYear: 44,
        desc: 'Steel racking, forklift access; efficient, warmer at the top.' },
      { type: 'seaside dunnage', tempSwing: 0.5, humidity: 0.87,
        costPerCaskYear: 76,
        desc: 'Salt air through the vents; maritime accent, faster angel share.' },
      { type: 'racked (hot)', tempSwing: 1.0, humidity: 0.78,
        costPerCaskYear: 52,
        desc: 'Tropical racked warehouse; double-speed maturation, heavy losses.' }
    ];
  }

  /* ------------------------------------------------------------------ *
   * UI: abstract map canvas, region cards, water lab, climate panel
   * ------------------------------------------------------------------ */

  function mount(el, ctx) {
    var state = { region: 'Islay-style', waterName: 'Peat Moor Burn',
      hardness: 30, peat: 0.92, mineral: 0.2, ph: 5.6, years: 12 };
    el.innerHTML =
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:14px">' +
      '<section><h3>Abstract whisky map</h3>' +
      '<canvas id="rwMap" width="360" height="300" style="width:100%;max-width:380px"></canvas>' +
      '<div id="rwRegions"></div><div id="rwCharacter"></div></section>' +
      '<section><h3>Water lab</h3>' +
      '<label>Source <select id="rwWater">' + WATER_SOURCES.map(function (w) {
        return '<option' + (w.name === state.waterName ? ' selected' : '') + '>' + w.name + '</option>';
      }).join('') + '</select></label><div id="rwWaterDesc"></div>' +
      '<label>Hardness <span id="rwHardV"></span> mg/L<br>' +
      '<input id="rwHard" type="range" min="0" max="320" step="2" style="width:100%"></label>' +
      '<label>Peat character <span id="rwPeatV"></span><br>' +
      '<input id="rwPeat" type="range" min="0" max="100" step="1" style="width:100%"></label>' +
      '<label>Mineral load <span id="rwMinV"></span><br>' +
      '<input id="rwMin" type="range" min="0" max="100" step="1" style="width:100%"></label>' +
      '<label>pH <span id="rwPhV"></span><br>' +
      '<input id="rwPh" type="range" min="50" max="85" step="1" style="width:100%"></label>' +
      '<div id="rwWaterOut"></div></section>' +
      '<section><h3>Regional synthesis</h3>' +
      '<label>Maturation <span id="rwYearsV"></span> years<br>' +
      '<input id="rwYears" type="range" min="3" max="30" step="1" value="12" style="width:100%"></label>' +
      '<canvas id="rwBars" width="340" height="240" style="width:100%;max-width:360px"></canvas>' +
      '<div id="rwSynth"></div><div id="rwClimate"></div></section></div>';

    function $(id) { return el.querySelector('#' + id); }

    function drawMap() {
      var cv = $('rwMap'), g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      /* Stylised landmass blobs — deliberately fictional geography. */
      g.fillStyle = 'rgba(127,176,105,.28)';
      [[150, 90, 105, 70], [105, 185, 80, 75], [285, 130, 62, 95], [300, 245, 55, 45]]
        .forEach(function (b) {
          g.beginPath(); g.ellipse(b[0], b[1], b[2], b[3], 0.4, 0, Math.PI * 2); g.fill();
        });
      g.fillStyle = 'rgba(91,141,217,.20)';
      g.fillRect(0, 0, cv.width, 26); g.fillRect(0, 274, cv.width, 26);
      g.font = '10px sans-serif'; g.textAlign = 'center';
      regionNames().forEach(function (name) {
        var d = REGION_DATA[name];
        var x = d.x * cv.width, y = d.y * cv.height;
        var active = name === state.region;
        g.beginPath(); g.arc(x, y, active ? 13 : 9, 0, Math.PI * 2);
        g.fillStyle = d.color; g.fill();
        g.strokeStyle = active ? '#fff' : 'rgba(0,0,0,.35)';
        g.lineWidth = active ? 3 : 1; g.stroke();
        g.fillStyle = 'rgba(60,60,60,.95)';
        g.fillText(name.replace('-style', ''), x, y - 16);
      });
    }

    function drawBars(profile) {
      var cv = $('rwBars'), g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      g.font = '10px sans-serif';
      E.COMPOUNDS.forEach(function (c, i) {
        var y = 8 + i * 23;
        g.fillStyle = 'rgba(128,128,128,.95)'; g.fillText(c, 2, y + 10);
        g.fillStyle = REGION_DATA[state.region].color;
        g.fillRect(78, y, clamp(profile[c] / 1.8, 0, 1) * 205, 13);
        g.fillStyle = 'rgba(128,128,128,.95)';
        g.fillText(profile[c].toFixed(2), 290, y + 10);
      });
    }

    function render() {
      drawMap();
      $('rwRegions').innerHTML = regionNames().map(function (name) {
        return '<button data-region="' + name + '" style="margin:2px;' +
          (name === state.region ? 'font-weight:bold;' : '') +
          'border-left:6px solid ' + REGION_DATA[name].color + '">' + name + '</button>';
      }).join('');
      el.querySelectorAll('[data-region]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.region = btn.getAttribute('data-region'); render();
        });
      });
      var ch = regionalCharacter(state.region);
      $('rwCharacter').innerHTML =
        '<p><strong>' + ch.name + '</strong> — ' + ch.character +
        '<br>Fruit ' + ch.style.fruit + ' · Peat ' + ch.style.peat +
        ' · Oak ' + ch.style.oak + ' · Sweet ' + ch.style.sweet +
        ' · Body ' + ch.style.body + ' · Funk ' + ch.style.funk +
        '<br>Signature: ' + ch.signature.join(', ') +
        '<br>Process: ' + ch.process.barley + ', ' + ch.process.yeast +
        ', reflux ' + ch.process.reflux + ', malt ' + ch.process.peatPpm +
        ' ppm, ' + ch.process.cask + '.</p>';

      var src = waterSources(state.waterName);
      $('rwWaterDesc').innerHTML = '<p>' + src.desc + '</p>';
      $('rwHard').value = state.hardness; $('rwHardV').textContent = state.hardness;
      $('rwPeat').value = Math.round(state.peat * 100);
      $('rwPeatV').textContent = state.peat.toFixed(2);
      $('rwMin').value = Math.round(state.mineral * 100);
      $('rwMinV').textContent = state.mineral.toFixed(2);
      $('rwPh').value = Math.round(state.ph * 10); $('rwPhV').textContent = state.ph.toFixed(1);
      var water = { name: state.waterName, hardness: state.hardness,
        peat: state.peat, mineral: state.mineral, ph: state.ph };
      var eff = waterEffect(water);
      var terroir = terroirScore(state.region, water);
      $('rwWaterOut').innerHTML =
        '<p>' + eff.summary + '<br>Terroir fit for ' + state.region +
        ': <strong>' + terroir.score + '/100</strong> — ' + terroir.verdict + '</p>';

      $('rwYearsV').textContent = state.years;
      var synth = regionProfile(state.region, { years: state.years, water: water });
      drawBars(synth.profile);
      $('rwSynth').innerHTML =
        '<p>' + state.years + '-year synthesis: quality ' + synth.quality +
        ', score ' + synth.score + '/100, final ABV ' + synth.finalAbv +
        '%, volume retained ' + Math.round(synth.volumeFactor * 100) + '%' +
        '<br>Notes: ' + synth.notes.map(function (n) { return n.note; }).join(', ') + '</p>';
      var clim = synth.climate;
      var seasonal = seasonalClimate(state.region);
      var blendPartner = state.region === 'Speyside-style'
        ? 'Islay-style' : 'Speyside-style';
      var blend = regionBlend(state.region, blendPartner, 0.7,
        { years: state.years });
      var treatment = waterTreatment(water, { soften: 0.6, depeat: 0.5 });
      var warehouses = warehouseTypes();
      $('rwClimate').innerHTML =
        '<p><strong>Warehouse climate</strong> — ' + clim.label + ': ' + clim.tempC +
        '°C, humidity ' + Math.round(clim.humidity * 100) + '%, maturation ×' +
        clim.maturationRate + ', angel’s share ' +
        (clim.angelsSharePerYear * 100).toFixed(2) + '%/yr, peak ≈ ' +
        clim.yearsToPeak + ' years.<br>' + clim.verdict + '</p>' +
        '<p>Seasons: warmest ' + seasonal.warmest.month + ' (' +
        seasonal.warmest.tempC + '°C), coldest ' + seasonal.coldest.month +
        ' (' + seasonal.coldest.tempC + '°C), average maturation ×' +
        seasonal.averageMaturationRate + '.</p>' +
        '<p>House blend idea — ' + blend.name + ': score ' + blend.score +
        '/100, notes ' + blend.notes.map(function (n) {
          return n.note;
        }).join(', ') + '.</p>' +
        '<p>Water treatment option: ' + treatment.summary + '</p>' +
        '<p>Warehouse types: ' + warehouses.map(function (w) {
          return w.type + ' (£' + w.costPerCaskYear + '/cask/yr)';
        }).join(' · ') + '</p>';
    }

    $('rwWater').addEventListener('change', function (e) {
      var src = waterSources(e.target.value);
      state.waterName = src.name; state.hardness = src.hardness;
      state.peat = src.peat; state.mineral = src.mineral; state.ph = src.ph;
      render();
    });
    $('rwHard').addEventListener('input', function (e) { state.hardness = +e.target.value; render(); });
    $('rwPeat').addEventListener('input', function (e) { state.peat = +e.target.value / 100; render(); });
    $('rwMin').addEventListener('input', function (e) { state.mineral = +e.target.value / 100; render(); });
    $('rwPh').addEventListener('input', function (e) { state.ph = +e.target.value / 10; render(); });
    $('rwYears').addEventListener('input', function (e) { state.years = +e.target.value; render(); });
    $('rwMap').addEventListener('click', function (e) {
      var rect = e.target.getBoundingClientRect();
      var mx = (e.clientX - rect.left) / rect.width;
      var my = (e.clientY - rect.top) / rect.height;
      var best = null, bestD = 1e9;
      regionNames().forEach(function (name) {
        var d = REGION_DATA[name];
        var dist = Math.pow(d.x - mx, 2) + Math.pow(d.y - my, 2);
        if (dist < bestD) { bestD = dist; best = name; }
      });
      if (best) {
        state.region = best; render();
        if (ctx && ctx.log) ctx.log('Region selected: ' + best);
      }
    });

    render();
    return function cleanup() { el.innerHTML = ''; };
  }

  var api = {
    regionProfile: regionProfile,
    waterEffect: waterEffect,
    climateModel: climateModel,
    regionalCharacter: regionalCharacter,
    waterSources: waterSources,
    terroirScore: terroirScore,
    regionNames: regionNames,
    seasonalClimate: seasonalClimate,
    regionBlend: regionBlend,
    waterTreatment: waterTreatment,
    warehouseTypes: warehouseTypes
  };

  var MOD = {
    id: 'regions-water',
    title: 'Regions & Water',
    icon: '🗺️',
    group: 'World',
    desc: 'Regional style character, water-source chemistry, warehouse ' +
      'climate geography and terroir scoring for your spirit.',
    mount: mount,
    api: api
  };

  if (typeof window !== 'undefined') {
    (window.DISTILLERY_MODULES = window.DISTILLERY_MODULES || []).push(MOD);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MOD;
  }
})();
