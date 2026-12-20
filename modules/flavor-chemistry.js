/*
 * WhiskyBoss Distillery + IB — Flavor Chemistry (World)
 * =====================================================
 * A compound explorer built on the shared engine's ten flavor families.
 * Pure logic lives in `api` (testable in Node, no DOM); the browser UI
 * is built only inside mount().
 *
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
 */
(function () {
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
  function round(v, places) {
    var f = Math.pow(10, places == null ? 3 : places);
    return Math.round(v * f) / f;
  }
  function isProfile(p) { return !!p && typeof p === 'object'; }
  function cleanProfile(p) {
    var out = {};
    E.COMPOUNDS.forEach(function (c) { out[c] = clamp(isProfile(p) ? p[c] || 0 : 0, 0, 3); });
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Compound reference data
   *
   * `threshold` is expressed in the engine's relative concentration
   * units: roughly the level at which a typical taster starts to name
   * the family. `volatility` (0..1) drives how strongly serving
   * temperature lifts the compound into the nose; `waterAffinity`
   * (0..1) drives how dilution releases or suppresses it. Formulae are
   * for a representative exemplar molecule of each family.
   * ------------------------------------------------------------------ */

  var COMPOUND_INFO = {
    ester: {
      family: 'Esters', exemplar: 'ethyl hexanoate', formula: 'C8H16O2',
      threshold: 0.22, volatility: 0.85, waterAffinity: 0.8,
      source: 'Yeast metabolism during fermentation; long, cool ferments make more.',
      descriptor: 'Fruity — apple, pear drops, tropical fruit, banana foam.',
      control: 'Yeast strain, ferment temperature and length, cut points.'
    },
    aldehyde: {
      family: 'Aldehydes', exemplar: 'hexanal', formula: 'C6H12O',
      threshold: 0.16, volatility: 0.95, waterAffinity: 0.35,
      source: 'Early fermentation and the heads fraction of the spirit run.',
      descriptor: 'Green — cut grass, green leaves, raw spirit when excessive.',
      control: 'Longer fermentation, generous heads cut, copper contact.'
    },
    lactone: {
      family: 'Oak lactones', exemplar: 'whisky lactone', formula: 'C9H16O2',
      threshold: 0.2, volatility: 0.4, waterAffinity: 0.55,
      source: 'American and European oak staves during cask maturation.',
      descriptor: 'Creamy — coconut, fudge, buttered popcorn, sandalwood.',
      control: 'Cask origin, toast/char level, first-fill versus refill wood.'
    },
    phenol: {
      family: 'Phenols', exemplar: 'guaiacol', formula: 'C7H8O2',
      threshold: 0.1, volatility: 0.6, waterAffinity: 0.65,
      source: 'Peat smoke absorbed by malt in the kiln; measured as ppm in malt.',
      descriptor: 'Smoky — gentle smoke, bonfire, peat reek, medicinal iodine.',
      control: 'Peat level in malt (ppm), tails cut, years of mellowing in cask.'
    },
    vanillin: {
      family: 'Vanillin', exemplar: 'vanillin', formula: 'C8H8O3',
      threshold: 0.2, volatility: 0.3, waterAffinity: 0.5,
      source: 'Lignin breakdown in toasted/charred oak during maturation.',
      descriptor: 'Sweet spice — vanilla pod, custard, bourbon-barrel warmth.',
      control: 'Char level, first-fill bourbon wood, warm warehouse extraction.'
    },
    tannin: {
      family: 'Tannins', exemplar: 'ellagitannin fragments', formula: 'C14H6O8 (core)',
      threshold: 0.25, volatility: 0.08, waterAffinity: 0.3,
      source: 'Oak wood extraction, strongest in virgin and sherry-seasoned casks.',
      descriptor: 'Dry structure — polished oak, dry spice, bitterness when overdone.',
      control: 'Cask size, refill count, age, warehouse temperature.'
    },
    sulfur: {
      family: 'Sulfur compounds', exemplar: 'dimethyl sulfide', formula: 'C2H6S',
      threshold: 0.12, volatility: 0.9, waterAffinity: 0.25,
      source: 'Fermentation stress and insufficient copper contact in the still.',
      descriptor: 'Funky — struck match, rubber, meaty depth in small doses.',
      control: 'Copper surface area, reflux, heads cut, long maturation.'
    },
    acid: {
      family: 'Organic acids', exemplar: 'acetic / lactic acid', formula: 'C2H4O2 / C3H6O3',
      threshold: 0.18, volatility: 0.55, waterAffinity: 0.7,
      source: 'Bacterial activity late in fermentation; oxidation in cask.',
      descriptor: 'Bright — citrus zest, sour apple, vinegary edge when excessive.',
      control: 'Ferment length and hygiene, cask breathing over years.'
    },
    alcoholHeat: {
      family: 'Ethanol heat', exemplar: 'ethanol', formula: 'C2H6O',
      threshold: 0.35, volatility: 0.8, waterAffinity: 0.15,
      source: 'The spirit itself; strength at bottling sets the baseline.',
      descriptor: 'Warming to fiery; carries aroma but can mask delicate notes.',
      control: 'Bottling strength, dilution in the glass, maturation mellowing.'
    },
    sugarSweet: {
      family: 'Sweetness', exemplar: 'malt sugars + wood sugars', formula: 'C6H12O6 (glucose)',
      threshold: 0.28, volatility: 0.12, waterAffinity: 0.6,
      source: 'Residual malt character plus hemicellulose sugars from oak.',
      descriptor: 'Honey, malt biscuit, demerara sugar; balances smoke and oak.',
      control: 'Barley variety, attenuation, sweet cask types (port, sherry).'
    }
  };

  var LABELS = {
    ester: 'Ester (fruit)', aldehyde: 'Aldehyde (green)', lactone: 'Lactone (cream)',
    phenol: 'Phenol (smoke)', vanillin: 'Vanillin', tannin: 'Tannin (oak)',
    sulfur: 'Sulfur (funk)', acid: 'Acid (bright)', alcoholHeat: 'Alcohol heat',
    sugarSweet: 'Sweetness'
  };
  var COLORS = {
    ester: '#e8a33d', aldehyde: '#7fb069', lactone: '#e6d3a3', phenol: '#8d6e63',
    vanillin: '#d9b26a', tannin: '#a05c2c', sulfur: '#9e9d24', acid: '#f2c94c',
    alcoholHeat: '#c0392b', sugarSweet: '#e67e22'
  };

  /* Preset profiles used by the explorer and the note demo. All names
   * are fictional house styles, not real products. */
  var PRESETS = {
    'Orchard New Make': { ester: 1.15, aldehyde: 0.42, lactone: 0.06, phenol: 0.02,
      vanillin: 0.03, tannin: 0.02, sulfur: 0.14, acid: 0.2, alcoholHeat: 0.85, sugarSweet: 0.55 },
    'Boss Bourbon Cask 12': { ester: 0.82, aldehyde: 0.1, lactone: 0.72, phenol: 0.05,
      vanillin: 0.85, tannin: 0.42, sulfur: 0.04, acid: 0.22, alcoholHeat: 0.42, sugarSweet: 0.78 },
    'Peat Reek Reserve': { ester: 0.45, aldehyde: 0.12, lactone: 0.3, phenol: 1.35,
      vanillin: 0.35, tannin: 0.5, sulfur: 0.22, acid: 0.3, alcoholHeat: 0.55, sugarSweet: 0.4 },
    'Sherry Butt Grandeur': { ester: 0.7, aldehyde: 0.06, lactone: 0.35, phenol: 0.12,
      vanillin: 0.55, tannin: 0.9, sulfur: 0.1, acid: 0.35, alcoholHeat: 0.38, sugarSweet: 1.05 },
    'Delicate Lowland-style': { ester: 0.65, aldehyde: 0.28, lactone: 0.25, phenol: 0.01,
      vanillin: 0.3, tannin: 0.2, sulfur: 0.03, acid: 0.18, alcoholHeat: 0.3, sugarSweet: 0.5 },
    'Over-Oaked Cautionary Tale': { ester: 0.35, aldehyde: 0.04, lactone: 0.9, phenol: 0.08,
      vanillin: 1.2, tannin: 1.45, sulfur: 0.02, acid: 0.4, alcoholHeat: 0.35, sugarSweet: 0.6 }
  };

  /* ------------------------------------------------------------------ *
   * api: compoundInfo
   * ------------------------------------------------------------------ */

  function compoundInfo(name) {
    if (name == null) {
      return E.COMPOUNDS.map(function (c) { return compoundInfo(c); });
    }
    var info = COMPOUND_INFO[name];
    if (!info) return null;
    return {
      id: name, label: LABELS[name], family: info.family, exemplar: info.exemplar,
      formula: info.formula, threshold: info.threshold, volatility: info.volatility,
      waterAffinity: info.waterAffinity, source: info.source,
      descriptor: info.descriptor, control: info.control,
      noteBands: (E.NOTE_BANDS[name] || []).map(function (b) {
        return { atLeast: b[0], note: b[1] };
      })
    };
  }

  /* ------------------------------------------------------------------ *
   * api: perceptionModel
   *
   * Turns concentrations into perceived intensities. Perception is a
   * saturating (Stevens-like) function of concentration relative to
   * threshold, lifted by serving temperature for volatile families and
   * reshaped by dilution: water suppresses ethanol heat strongly while
   * releasing hydrophobic aroma families (esters, phenols) up to a
   * point, after which everything simply gets weaker.
   * ------------------------------------------------------------------ */

  function perceptionModel(profile, opts) {
    opts = opts || {};
    var p = cleanProfile(profile);
    var abv = clamp(opts.abv == null ? 46 : opts.abv, 20, 70);
    var tempC = clamp(opts.tempC == null ? 20 : opts.tempC, 4, 40);
    var dilution = clamp(opts.dilution == null ? 0 : opts.dilution, 0, 0.8);
    /* Effective strength in the glass after adding water. */
    var glassAbv = abv * (1 - dilution);
    var perceived = {}, total = 0, dominant = null, dominantVal = -1;
    E.COMPOUNDS.forEach(function (c) {
      var info = COMPOUND_INFO[c];
      var conc = p[c] * (1 - dilution * 0.55);
      /* Saturating response: doubling concentration never doubles the
       * sensation; output stays in [0, ~2.2]. */
      var base = 2.2 * (1 - Math.exp(-conc / (info.threshold * 2.4)));
      var tempLift = 1 + (tempC - 20) * 0.012 * info.volatility;
      var waterLift = 1 + dilution * info.waterAffinity * 0.9 -
        Math.max(0, dilution - 0.45) * 1.1;
      var heatMask = 1;
      if (c !== 'alcoholHeat') {
        /* High strength numbs delicate families; moderate dilution
         * unmasks them. */
        heatMask = clamp(1.18 - Math.max(0, glassAbv - 46) * 0.012, 0.62, 1.18);
      }
      var v = clamp(base * tempLift * waterLift * heatMask, 0, 2.6);
      if (c === 'alcoholHeat') {
        v = clamp(v * clamp(glassAbv / 46, 0.35, 1.6), 0, 2.6);
      }
      perceived[c] = round(v, 4);
      total += v;
      if (v > dominantVal) { dominantVal = v; dominant = c; }
    });
    var intensity = clamp(total / E.COMPOUNDS.length / 1.15 * 100, 0, 100);
    /* Balance: penalise any single family hogging the glass and any
     * classic fault family (sulfur, aldehyde, tannin) running hot. */
    var mean = total / E.COMPOUNDS.length;
    var spread = 0;
    E.COMPOUNDS.forEach(function (c) { spread += Math.abs(perceived[c] - mean); });
    spread /= E.COMPOUNDS.length;
    var faults = Math.max(0, perceived.sulfur - 0.55) * 26 +
      Math.max(0, perceived.aldehyde - 0.6) * 18 +
      Math.max(0, perceived.tannin - 1.05) * 16 +
      Math.max(0, perceived.alcoholHeat - 1.35) * 14;
    var balance = clamp(100 - spread * 34 - faults, 0, 100);
    return {
      perceived: perceived, glassAbv: round(glassAbv, 1), tempC: tempC,
      dilution: dilution, intensity: round(intensity, 1),
      balance: round(balance, 1), dominant: dominant,
      dominantLabel: LABELS[dominant],
      aromaRelease: round(clamp(
        (perceived.ester + perceived.phenol + perceived.vanillin) / 3 / 1.4 * 100, 0, 100), 1),
      heat: round(perceived.alcoholHeat, 3),
      verdict: balance >= 75 ? 'Harmonious — no family shouts over the others.'
        : balance >= 55 ? 'Characterful — one or two families lead the conversation.'
        : balance >= 35 ? 'Lopsided — a fault or excess family dominates.'
        : 'Out of balance — dilute, rest, or blend before bottling.'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: compareProfiles
   * ------------------------------------------------------------------ */

  function compareProfiles(a, b) {
    var pa = cleanProfile(a), pb = cleanProfile(b);
    var distance = E.profileDistance(pa, pb);
    var similarity = clamp(100 - distance * 42, 0, 100);
    var diffs = E.COMPOUNDS.map(function (c) {
      return { compound: c, label: LABELS[c], a: round(pa[c], 3), b: round(pb[c], 3),
        delta: round(pb[c] - pa[c], 3), absDelta: round(Math.abs(pb[c] - pa[c]), 3) };
    }).sort(function (x, y) { return y.absDelta - x.absDelta; });
    var notesA = E.tastingNotes(pa).map(function (n) { return n.note; });
    var notesB = E.tastingNotes(pb).map(function (n) { return n.note; });
    var shared = notesA.filter(function (n) { return notesB.indexOf(n) >= 0; });
    var onlyA = notesA.filter(function (n) { return notesB.indexOf(n) < 0; });
    var onlyB = notesB.filter(function (n) { return notesA.indexOf(n) < 0; });
    var biggest = diffs[0];
    return {
      distance: round(distance, 4), similarity: round(similarity, 1),
      diffs: diffs, sharedNotes: shared, onlyA: onlyA, onlyB: onlyB,
      biggestDifference: biggest,
      verdict: similarity >= 88 ? 'Near twins — same house style, different cask.'
        : similarity >= 70 ? 'Close cousins — recognisably related spirits.'
        : similarity >= 45 ? 'Distinct styles with some shared DNA.'
        : 'Opposite ends of the flavour map.',
      summary: 'Largest gap: ' + biggest.label + ' (' + biggest.a + ' vs ' + biggest.b + ').'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: dilutionEffect
   *
   * Adding water from `fromAbv` down to `toAbv`. Concentrations scale
   * with the volume change, ethanol heat falls faster than linearly,
   * and hydrophobic aroma families are released (micelle breakup) so
   * their perceived level can rise even as concentration falls.
   * ------------------------------------------------------------------ */

  function dilutionEffect(profile, fromAbv, toAbv) {
    var p = cleanProfile(profile);
    var from = clamp(fromAbv == null ? 46 : fromAbv, 20, 70);
    var to = clamp(toAbv == null ? from : toAbv, 15, 70);
    if (to > from) to = from; /* you cannot un-dilute in the glass */
    var factor = to / from;             /* spirit fraction remaining */
    var waterAdded = factor > 0 ? (1 / factor - 1) : 0; /* per unit spirit */
    var diluted = {}, perceivedDelta = {};
    var before = perceptionModel(p, { abv: from });
    E.COMPOUNDS.forEach(function (c) {
      diluted[c] = round(p[c] * factor, 4);
    });
    var after = perceptionModel(diluted, { abv: to });
    E.COMPOUNDS.forEach(function (c) {
      perceivedDelta[c] = round(after.perceived[c] - before.perceived[c], 4);
    });
    var sweetSpot = to >= 38 && to <= 46;
    return {
      fromAbv: from, toAbv: to, factor: round(factor, 4),
      waterAddedPer100ml: round(waterAdded * 100, 1),
      profile: diluted, perceivedBefore: before.perceived,
      perceivedAfter: after.perceived, perceivedDelta: perceivedDelta,
      heatChange: round(after.heat - before.heat, 4),
      aromaChange: round(after.aromaRelease - before.aromaRelease, 1),
      balanceBefore: before.balance, balanceAfter: after.balance,
      advice: to === from ? 'Neat. Add a few drops of water and watch the esters open.'
        : sweetSpot ? 'Classic tasting strength — aroma released, heat tamed.'
        : to < 30 ? 'Very dilute — delicate families are washing out.'
        : to < 38 ? 'Gentle strength — good for fragile, old spirits.'
        : 'Still punchy — heat may mask the quieter compounds.'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: peatScale
   *
   * Phenol ppm measured in the malt (not the finished spirit). The
   * engine maps ppm to a phenol concentration of roughly ppm/45.
   * ------------------------------------------------------------------ */

  var PEAT_BANDS = [
    { maxPpm: 0.5, label: 'Unpeated', desc: 'No peat smoke in the kiln; fruit and oak speak first.' },
    { maxPpm: 5, label: 'Whisper of smoke', desc: 'A background wisp — many “lightly peated” house styles live here.' },
    { maxPpm: 15, label: 'Gently peated', desc: 'Clear smoke thread woven through malt sweetness.' },
    { maxPpm: 30, label: 'Medium peated', desc: 'Bonfire character; smoke shares the stage with fruit.' },
    { maxPpm: 50, label: 'Heavily peated', desc: 'Peat reek territory — medicinal, tarry, unmistakable.' },
    { maxPpm: 80, label: 'Extreme peat', desc: 'Octomore-style stunt levels; phenols dominate everything.' },
    { maxPpm: Infinity, label: 'Beyond the scale', desc: 'More smoke than spirit. Handle with tongs.' }
  ];

  function peatScale(ppm) {
    if (ppm == null) {
      return PEAT_BANDS.map(function (b) {
        return { maxPpm: b.maxPpm === Infinity ? null : b.maxPpm, label: b.label, desc: b.desc };
      });
    }
    var p = clamp(ppm, 0, 200);
    var band = PEAT_BANDS[PEAT_BANDS.length - 1];
    for (var i = 0; i < PEAT_BANDS.length; i++) {
      if (p <= PEAT_BANDS[i].maxPpm) { band = PEAT_BANDS[i]; break; }
    }
    return {
      ppm: p, label: band.label, desc: band.desc,
      phenolConcentration: round(clamp(p / 45, 0, 1.8), 3),
      intensity: round(clamp(Math.log(1 + p) / Math.log(81) * 10, 0, 10), 2),
      spiritPpmEstimate: round(p * 0.32, 1),
      note: p < 0.5 ? null : E.tastingNotes({ phenol: clamp(p / 45, 0, 1.8) })
        .filter(function (n) { return n.compound === 'phenol'; })
        .map(function (n) { return n.note; })[0] || 'gentle smoke'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: noteGenerator
   *
   * Builds nose / palate / finish from the engine's note bands, then
   * dresses them with deterministic connective phrases chosen by a
   * hash of the profile so the same spirit always reads the same.
   * ------------------------------------------------------------------ */

  var OPENERS = ['Opens with', 'The nose leads with', 'First impressions of',
    'Aromas of', 'It greets you with'];
  var MIDDLES = ['giving way to', 'layered over', 'woven through',
    'backed by', 'with a thread of'];
  var FINISHES = ['The finish lingers on', 'It closes with', 'A long tail of',
    'The aftertaste returns to'];

  function pick(list, seed, salt) {
    return list[Math.abs(seed + salt * 7) % list.length];
  }

  function noteGenerator(profile, opts) {
    opts = opts || {};
    var p = cleanProfile(profile);
    var perc = perceptionModel(p, opts);
    var notes = E.tastingNotes(perc.perceived);
    var seed = E.hashString(E.COMPOUNDS.map(function (c) {
      return p[c].toFixed(2);
    }).join('|') + (opts.name || ''));
    var volatileNotes = notes.filter(function (n) {
      return COMPOUND_INFO[n.compound].volatility >= 0.5;
    });
    var palateNotes = notes.filter(function (n) {
      return COMPOUND_INFO[n.compound].volatility < 0.5 || n.compound === 'ester';
    });
    var finishNotes = notes.filter(function (n) {
      return ['phenol', 'tannin', 'vanillin', 'sugarSweet', 'lactone'].indexOf(n.compound) >= 0;
    });
    function names(list, max) {
      return list.slice(0, max).map(function (n) { return n.note; });
    }
    var nose = names(volatileNotes.length ? volatileNotes : notes, 4);
    var palate = names(palateNotes.length ? palateNotes : notes, 4);
    var finish = names(finishNotes.length ? finishNotes : notes.slice().reverse(), 3);
    if (!nose.length) nose = ['clean spirit', 'faint malt'];
    if (!palate.length) palate = ['soft malt sweetness'];
    if (!finish.length) finish = ['a short, clean fade'];
    var summary = pick(OPENERS, seed, 1) + ' ' + nose.join(', ') + ', ' +
      pick(MIDDLES, seed, 2) + ' ' + palate.join(', ') + '. ' +
      pick(FINISHES, seed, 3) + ' ' + finish.join(' and ') + '.';
    return {
      name: opts.name || 'Unnamed cask sample',
      nose: nose, palate: palate, finish: finish, summary: summary,
      score: E.scoreProfile(p, opts.quality),
      intensity: perc.intensity, balance: perc.balance,
      dominant: perc.dominantLabel, notes: notes
    };
  }


  /* ------------------------------------------------------------------ *
   * api: interactionModel + servingAdvice
   *
   * Compounds do not act alone: sweetness suppresses perceived smoke
   * and bitterness, acid brightens fruit, sulfur amplifies peat funk,
   * and ethanol heat flattens delicate aldehydes. This pairwise model
   * reports the strongest interactions in a profile and derives a
   * serving recommendation (strength, temperature, rest time).
   * ------------------------------------------------------------------ */

  var INTERACTIONS = [
    { a: 'sugarSweet', b: 'phenol', kind: 'suppress', strength: 0.32,
      text: 'Sweetness softens the peat edge' },
    { a: 'sugarSweet', b: 'tannin', kind: 'suppress', strength: 0.28,
      text: 'Sweetness rounds oak bitterness' },
    { a: 'acid', b: 'ester', kind: 'amplify', strength: 0.3,
      text: 'Acidity lifts fruit brightness' },
    { a: 'sulfur', b: 'phenol', kind: 'amplify', strength: 0.36,
      text: 'Sulfur deepens peat funk' },
    { a: 'alcoholHeat', b: 'aldehyde', kind: 'suppress', strength: 0.3,
      text: 'Heat flattens green delicacy' },
    { a: 'vanillin', b: 'lactone', kind: 'amplify', strength: 0.26,
      text: 'Vanilla and lactone build custard cream' },
    { a: 'tannin', b: 'ester', kind: 'suppress', strength: 0.22,
      text: 'Heavy oak mutes orchard fruit' },
    { a: 'phenol', b: 'ester', kind: 'suppress', strength: 0.2,
      text: 'Smoke shadows the fruit' }
  ];

  function interactionModel(profile) {
    var p = cleanProfile(profile);
    var effects = INTERACTIONS.map(function (ix) {
      var magnitude = ix.strength * Math.min(p[ix.a], 1.4) *
        clamp(p[ix.b], 0, 1.4);
      return { a: ix.a, b: ix.b, kind: ix.kind, text: ix.text,
        magnitude: round(magnitude, 3),
        adjustedB: round(clamp(p[ix.b] * (1 + (ix.kind === 'amplify'
          ? magnitude : -magnitude) * 0.55), 0, 3), 3) };
    }).sort(function (x, y) { return y.magnitude - x.magnitude; });
    var net = effects.reduce(function (s, e) {
      return s + (e.kind === 'amplify' ? e.magnitude : -e.magnitude);
    }, 0);
    return {
      effects: effects,
      strongest: effects[0] || null,
      netInteraction: round(net, 3),
      harmony: round(clamp(72 + net * 26 -
        Math.max(0, p.sulfur - 0.4) * 30, 0, 100), 1),
      summary: effects[0] && effects[0].magnitude > 0.05
        ? 'Dominant interaction: ' + effects[0].text.toLowerCase() + '.'
        : 'No strong compound interactions — a straightforward profile.'
    };
  }

  function thresholdMultiples(profile) {
    var p = cleanProfile(profile);
    return E.COMPOUNDS.map(function (c) {
      var multiple = p[c] / COMPOUND_INFO[c].threshold;
      return { compound: c, label: LABELS[c], concentration: round(p[c], 3),
        threshold: COMPOUND_INFO[c].threshold,
        multiple: round(multiple, 2),
        audible: multiple >= 1,
        band: multiple < 0.7 ? 'below threshold'
          : multiple < 1.6 ? 'just audible'
          : multiple < 3.2 ? 'clearly present' : 'dominant' };
    }).sort(function (a, b) { return b.multiple - a.multiple; });
  }

  function servingAdvice(profile, opts) {
    opts = opts || {};
    var p = cleanProfile(profile);
    var abv = clamp(opts.abv == null ? 46 : opts.abv, 40, 65);
    var best = null;
    for (var dilution = 0; dilution <= 0.55; dilution += 0.05) {
      [16, 19, 22, 25].forEach(function (tempC) {
        var perc = perceptionModel(p, { abv: abv, tempC: tempC,
          dilution: dilution });
        var score = perc.balance * 0.62 + perc.intensity * 0.24 +
          perc.aromaRelease * 0.14;
        if (!best || score > best.score) {
          best = { dilution: round(dilution, 2), tempC: tempC,
            glassAbv: perc.glassAbv, balance: perc.balance,
            intensity: perc.intensity, score: round(score, 1) };
        }
      });
    }
    var restMinutes = Math.round(clamp(4 + p.phenol * 9 + p.sulfur * 14 +
      Math.max(0, abv - 50) * 0.7, 4, 40));
    return {
      recommended: best,
      restMinutes: restMinutes,
      glassware: p.phenol > 0.9 ? 'Wide tumbler — let the smoke breathe'
        : p.ester > 0.85 ? 'Tulip nosing glass — concentrate the fruit'
        : 'Classic copita',
      advice: 'Serve at about ' + best.glassAbv + '% (' +
        Math.round(best.dilution * 100) + '% water), ' + best.tempC +
        '°C, rested ' + restMinutes + ' minutes.'
    };
  }

  function presetProfiles() {
    return Object.keys(PRESETS).map(function (name) {
      return { name: name, profile: cleanProfile(PRESETS[name]) };
    });
  }

  /* ------------------------------------------------------------------ *
   * UI
   * ------------------------------------------------------------------ */

  function mount(el, ctx) {
    var presetNames = Object.keys(PRESETS);
    var state = {
      a: presetNames[1], b: presetNames[2], compound: 'ester',
      abv: 46, tempC: 20, dilution: 0.12, ppm: 35
    };
    el.innerHTML =
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px">' +
      '<section><h3>Profile explorer</h3>' +
      '<label>Spirit A <select id="fcA">' + presetNames.map(function (n) {
        return '<option' + (n === state.a ? ' selected' : '') + '>' + n + '</option>';
      }).join('') + '</select></label> ' +
      '<label>Spirit B <select id="fcB">' + presetNames.map(function (n) {
        return '<option' + (n === state.b ? ' selected' : '') + '>' + n + '</option>';
      }).join('') + '</select></label>' +
      '<canvas id="fcRadar" width="340" height="300" style="width:100%;max-width:360px"></canvas>' +
      '<div id="fcCompare"></div></section>' +
      '<section><h3>Compound library</h3><div id="fcCompounds"></div>' +
      '<div id="fcInfo" style="margin-top:8px"></div></section>' +
      '<section><h3>Serving physics</h3>' +
      '<label>Bottling strength <span id="fcAbvV"></span>%<br>' +
      '<input id="fcAbv" type="range" min="40" max="63" step="0.5" value="46" style="width:100%"></label>' +
      '<label>Serving temperature <span id="fcTempV"></span>°C<br>' +
      '<input id="fcTemp" type="range" min="6" max="34" step="1" value="20" style="width:100%"></label>' +
      '<label>Water added <span id="fcDilV"></span>%<br>' +
      '<input id="fcDil" type="range" min="0" max="60" step="1" value="12" style="width:100%"></label>' +
      '<canvas id="fcBars" width="340" height="240" style="width:100%;max-width:360px"></canvas>' +
      '<div id="fcServe"></div></section>' +
      '<section><h3>Peat scale &amp; tasting notes</h3>' +
      '<label>Malt phenols <span id="fcPpmV"></span> ppm<br>' +
      '<input id="fcPpm" type="range" min="0" max="90" step="1" value="35" style="width:100%"></label>' +
      '<div id="fcPeat"></div>' +
      '<p><button id="fcNotes">Generate tasting note for Spirit A</button></p>' +
      '<div id="fcNoteOut"></div></section></div>';

    function $(id) { return el.querySelector('#' + id); }
    function profileA() { return cleanProfile(PRESETS[state.a]); }
    function profileB() { return cleanProfile(PRESETS[state.b]); }

    function drawRadar() {
      var cv = $('fcRadar'), g = cv.getContext('2d');
      var cx = 170, cy = 150, R = 112, n = E.COMPOUNDS.length;
      g.clearRect(0, 0, cv.width, cv.height);
      g.strokeStyle = 'rgba(128,128,128,.45)'; g.fillStyle = 'rgba(128,128,128,.9)';
      g.font = '10px sans-serif'; g.textAlign = 'center';
      [0.33, 0.66, 1].forEach(function (f) {
        g.beginPath();
        for (var i = 0; i <= n; i++) {
          var a = -Math.PI / 2 + (i % n) / n * Math.PI * 2;
          var x = cx + Math.cos(a) * R * f, y = cy + Math.sin(a) * R * f;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
      });
      E.COMPOUNDS.forEach(function (c, i) {
        var a = -Math.PI / 2 + i / n * Math.PI * 2;
        g.fillText(c, cx + Math.cos(a) * (R + 20), cy + Math.sin(a) * (R + 14) + 3);
      });
      function poly(p, stroke, fill) {
        g.beginPath();
        E.COMPOUNDS.forEach(function (c, i) {
          var a = -Math.PI / 2 + i / n * Math.PI * 2;
          var r = clamp(p[c] / 1.6, 0, 1) * R;
          var x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        });
        g.closePath(); g.strokeStyle = stroke; g.fillStyle = fill;
        g.fill(); g.stroke();
      }
      poly(profileB(), '#5b8dd9', 'rgba(91,141,217,.25)');
      poly(profileA(), '#e8a33d', 'rgba(232,163,61,.30)');
      g.fillStyle = '#e8a33d'; g.fillText('■ A: ' + state.a, cx, 14);
      g.fillStyle = '#5b8dd9'; g.fillText('■ B: ' + state.b, cx, 28);
    }

    function drawBars(perc) {
      var cv = $('fcBars'), g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      g.font = '10px sans-serif';
      E.COMPOUNDS.forEach(function (c, i) {
        var y = 8 + i * 23;
        g.fillStyle = 'rgba(128,128,128,.95)';
        g.fillText(c, 2, y + 10);
        g.fillStyle = COLORS[c];
        g.fillRect(78, y, clamp(perc.perceived[c] / 2.2, 0, 1) * 210, 13);
        g.fillStyle = 'rgba(128,128,128,.95)';
        g.fillText(perc.perceived[c].toFixed(2), 294, y + 10);
      });
    }

    function renderCompounds() {
      $('fcCompounds').innerHTML = E.COMPOUNDS.map(function (c) {
        return '<button data-compound="' + c + '" style="margin:2px;' +
          (c === state.compound ? 'font-weight:bold;' : '') +
          'border-left:6px solid ' + COLORS[c] + '">' + LABELS[c] + '</button>';
      }).join('');
      el.querySelectorAll('[data-compound]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.compound = btn.getAttribute('data-compound'); render();
        });
      });
      var info = compoundInfo(state.compound);
      $('fcInfo').innerHTML =
        '<strong>' + info.family + '</strong> — exemplar ' + info.exemplar +
        ' (' + info.formula + ')<br>' + info.descriptor +
        '<br><em>Source:</em> ' + info.source +
        '<br><em>Control:</em> ' + info.control +
        '<br>Perception threshold ≈ ' + info.threshold +
        ' units · volatility ' + info.volatility +
        ' · water affinity ' + info.waterAffinity +
        '<br>Note bands: ' + info.noteBands.map(function (b) {
          return '≥' + b.atLeast + ' “' + b.note + '”';
        }).join(' · ');
    }

    function render() {
      var cmp = compareProfiles(profileA(), profileB());
      $('fcCompare').innerHTML =
        '<p>Similarity <strong>' + cmp.similarity + '%</strong> · distance ' +
        cmp.distance + '<br>' + cmp.verdict + '<br>' + cmp.summary +
        '<br>Shared notes: ' + (cmp.sharedNotes.join(', ') || 'none') + '</p>';
      renderCompounds();
      $('fcAbvV').textContent = state.abv;
      $('fcTempV').textContent = state.tempC;
      $('fcDilV').textContent = Math.round(state.dilution * 100);
      var perc = perceptionModel(profileA(), {
        abv: state.abv, tempC: state.tempC, dilution: state.dilution
      });
      drawRadar(); drawBars(perc);
      var dil = dilutionEffect(profileA(), state.abv,
        Math.max(20, state.abv * (1 - state.dilution)));
      $('fcServe').innerHTML =
        '<p>Glass strength <strong>' + perc.glassAbv + '%</strong> · intensity ' +
        perc.intensity + ' · balance ' + perc.balance + ' · dominant ' +
        perc.dominantLabel + '<br>' + perc.verdict + '<br>' + dil.advice + '</p>';
      $('fcPpmV').textContent = state.ppm;
      var peat = peatScale(state.ppm);
      $('fcPeat').innerHTML =
        '<p><strong>' + peat.label + '</strong> (' + peat.ppm + ' ppm malt, ≈' +
        peat.spiritPpmEstimate + ' ppm in spirit) — intensity ' + peat.intensity +
        '/10, phenol concentration ' + peat.phenolConcentration +
        (peat.note ? ', reads as “' + peat.note + '”' : '') +
        '<br>' + peat.desc + '</p>';
    }

    $('fcA').addEventListener('change', function (e) { state.a = e.target.value; render(); });
    $('fcB').addEventListener('change', function (e) { state.b = e.target.value; render(); });
    $('fcAbv').addEventListener('input', function (e) { state.abv = +e.target.value; render(); });
    $('fcTemp').addEventListener('input', function (e) { state.tempC = +e.target.value; render(); });
    $('fcDil').addEventListener('input', function (e) { state.dilution = +e.target.value / 100; render(); });
    $('fcPpm').addEventListener('input', function (e) { state.ppm = +e.target.value; render(); });
    $('fcNotes').addEventListener('click', function () {
      var note = noteGenerator(profileA(), {
        name: state.a, abv: state.abv, tempC: state.tempC, dilution: state.dilution
      });
      $('fcNoteOut').innerHTML =
        '<p><strong>' + note.name + '</strong> — score ' + note.score + '/100<br>' +
        '<em>Nose:</em> ' + note.nose.join(', ') + '<br>' +
        '<em>Palate:</em> ' + note.palate.join(', ') + '<br>' +
        '<em>Finish:</em> ' + note.finish.join(', ') + '<br>' + note.summary + '</p>';
      if (ctx && ctx.log) ctx.log('Tasting note generated for ' + state.a + ' (' + note.score + '/100)');
    });

    render();
    return function cleanup() { el.innerHTML = ''; };
  }

  /* ------------------------------------------------------------------ *
   * Registration
   * ------------------------------------------------------------------ */

  var api = {
    compoundInfo: compoundInfo,
    perceptionModel: perceptionModel,
    compareProfiles: compareProfiles,
    dilutionEffect: dilutionEffect,
    peatScale: peatScale,
    noteGenerator: noteGenerator,
    presetProfiles: presetProfiles,
    interactionModel: interactionModel,
    thresholdMultiples: thresholdMultiples,
    servingAdvice: servingAdvice,
    LABELS: LABELS
  };

  var MOD = {
    id: 'flavor-chemistry',
    title: 'Flavor Chemistry',
    icon: '🧪',
    group: 'World',
    desc: 'Explore the ten compound families behind every dram: thresholds, ' +
      'perception physics, dilution, peat ppm and generated tasting notes.',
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
