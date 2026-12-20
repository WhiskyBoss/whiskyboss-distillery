/*
 * WhiskyBoss Distillery + IB — Blending Lab (site #1007)
 * ======================================================
 * The master blender's bench. Pick casks from the warehouse, choose a
 * target profile (the house style or a named preset), and let the
 * engine's coordinate-descent optimizer find the weights that land
 * closest — then compare against a naive equal-weight vatting, inspect
 * the radar, price the vat, and marry it into ctx.state.vat, ready
 * for the bottling hall.
 *
 * Pure logic lives in `api` (no DOM, testable in Node); the browser UI
 * is built only inside mount(). Blending chemistry comes from the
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
   * Target presets. A target is a point in the engine's 10-compound
   * flavour space; the optimizer minimises Euclidean distance to it.
   * The house-style target is derived from ctx.state.houseStyle
   * (fruit / peat / oak / sweet dials) so the blender can chase the
   * brand's own signature.
   * ------------------------------------------------------------------ */

  function houseTarget(houseStyle) {
    var hs = houseStyle || {};
    var fruit = clamp(hs.fruit == null ? 0.6 : hs.fruit, 0, 1);
    var peat = clamp(hs.peat == null ? 0.2 : hs.peat, 0, 1);
    var oak = clamp(hs.oak == null ? 0.5 : hs.oak, 0, 1);
    var sweet = clamp(hs.sweet == null ? 0.6 : hs.sweet, 0, 1);
    return {
      ester: round(0.35 + fruit * 0.85, 3),
      aldehyde: 0.1,
      lactone: round(0.25 + oak * 0.5 + sweet * 0.2, 3),
      phenol: round(peat * 1.25, 3),
      vanillin: round(0.25 + oak * 0.7, 3),
      tannin: round(0.2 + oak * 0.55, 3),
      sulfur: 0.04,
      acid: round(0.18 + fruit * 0.15, 3),
      alcoholHeat: 0.38,
      sugarSweet: round(0.35 + sweet * 0.7, 3)
    };
  }

  var PRESETS = {
    'Balanced classic': {
      desc: 'The critic-pleaser: fruit, vanilla and gentle oak in equal measure.',
      profile: { ester: 0.8, aldehyde: 0.12, lactone: 0.55, phenol: 0.35, vanillin: 0.6, tannin: 0.45, sulfur: 0.05, acid: 0.25, alcoholHeat: 0.4, sugarSweet: 0.7 }
    },
    'Fruity Speyside-style': {
      desc: 'Pear drops, green apple and honey over soft bourbon oak.',
      profile: { ester: 1.15, aldehyde: 0.15, lactone: 0.45, phenol: 0.05, vanillin: 0.55, tannin: 0.3, sulfur: 0.03, acid: 0.3, alcoholHeat: 0.35, sugarSweet: 0.75 }
    },
    'Peat bomb': {
      desc: 'Bonfire, iodine and tar, barely civilised by sweet oak.',
      profile: { ester: 0.45, aldehyde: 0.18, lactone: 0.3, phenol: 1.45, vanillin: 0.4, tannin: 0.5, sulfur: 0.18, acid: 0.2, alcoholHeat: 0.5, sugarSweet: 0.45 }
    },
    'Sherry monster': {
      desc: 'Raisins, walnut, dark chocolate and polished old oak.',
      profile: { ester: 0.65, aldehyde: 0.08, lactone: 0.35, phenol: 0.2, vanillin: 0.55, tannin: 0.85, sulfur: 0.06, acid: 0.3, alcoholHeat: 0.38, sugarSweet: 1.0 }
    },
    'Tropical fruit basket': {
      desc: 'Mango, banana foam and coconut cream — warm-warehouse exuberance.',
      profile: { ester: 1.35, aldehyde: 0.12, lactone: 0.8, phenol: 0.08, vanillin: 0.65, tannin: 0.3, sulfur: 0.02, acid: 0.35, alcoholHeat: 0.32, sugarSweet: 0.9 }
    },
    'Old & oaky': {
      desc: 'Leather, tobacco, beeswax and dry spice from long years in wood.',
      profile: { ester: 0.55, aldehyde: 0.05, lactone: 0.6, phenol: 0.4, vanillin: 0.8, tannin: 0.95, sulfur: 0.05, acid: 0.35, alcoholHeat: 0.3, sugarSweet: 0.6 }
    },
    'Light & grassy': {
      desc: 'Cut grass, citrus zest and a whisper of smoke. Aperitif whisky.',
      profile: { ester: 0.6, aldehyde: 0.45, lactone: 0.25, phenol: 0.12, vanillin: 0.3, tannin: 0.25, sulfur: 0.04, acid: 0.45, alcoholHeat: 0.42, sugarSweet: 0.45 }
    },
    'Dessert dram': {
      desc: 'Vanilla custard, demerara sugar and buttered popcorn.',
      profile: { ester: 0.7, aldehyde: 0.06, lactone: 0.95, phenol: 0.05, vanillin: 1.05, tannin: 0.35, sulfur: 0.02, acid: 0.15, alcoholHeat: 0.3, sugarSweet: 1.15 }
    }
  };

  function targetPresets(houseStyle) {
    var list = [{
      name: 'House style',
      desc: 'Your brand signature, from the fruit / peat / oak / sweet dials.',
      profile: houseTarget(houseStyle)
    }];
    Object.keys(PRESETS).forEach(function (name) {
      list.push({ name: name, desc: PRESETS[name].desc, profile: E.cloneProfile(PRESETS[name].profile) });
    });
    return list;
  }

  function resolveTarget(target, houseStyle) {
    if (target && typeof target === 'object' && target.profile) return E.cloneProfile(target.profile);
    if (target && typeof target === 'object' && target.ester != null) return E.cloneProfile(target);
    if (typeof target === 'string') {
      if (target === 'House style') return houseTarget(houseStyle);
      if (PRESETS[target]) return E.cloneProfile(PRESETS[target].profile);
    }
    return houseTarget(houseStyle);
  }

  /* ------------------------------------------------------------------ *
   * Candidates: owned casks annotated for the bench — how much spirit
   * is available, what it is worth, and how it leans in flavour space.
   * ------------------------------------------------------------------ */

  function dominantNote(profile) {
    var notes = E.tastingNotes(profile || {});
    return notes.length ? notes[0].note : 'quiet';
  }

  function blendCandidates(casks, rawOpts) {
    rawOpts = rawOpts || {};
    var minAge = clamp(rawOpts.minAgeYears || 0, 0, 60);
    var minVolume = clamp(rawOpts.minVolumeL == null ? 20 : rawOpts.minVolumeL, 0, 1000);
    var target = rawOpts.target ? resolveTarget(rawOpts.target, rawOpts.houseStyle) : null;
    var rows = (casks || [])
      .filter(function (c) {
        return c && c.profile && (c.ageYears || 0) >= minAge && (c.volumeL || 0) >= minVolume;
      })
      .map(function (c) {
        return {
          id: c.id,
          caskType: c.caskType,
          region: c.region || 'Highland-style',
          source: c.source || 'house',
          ageYears: c.ageYears || 0,
          volumeL: round(c.volumeL || 0, 1),
          quality: clamp(c.quality == null ? 60 : c.quality, 1, 100),
          spiritAbv: clamp(c.spiritAbv == null ? 55 : c.spiritAbv, 35, 80),
          profile: E.cloneProfile(c.profile),
          costBasis: c.costBasis || 0,
          dominantNote: dominantNote(c.profile),
          distanceToTarget: target ? round(E.profileDistance(c.profile, target), 3) : null,
          cask: c
        };
      });
    if (target) rows.sort(function (a, b) { return a.distanceToTarget - b.distanceToTarget; });
    else rows.sort(function (a, b) { return b.quality - a.quality; });
    return rows;
  }

  /* Fictional trial casks so the bench can be explored before the
   * warehouse has anything mature. Clearly labelled, never stored. */
  function demoCandidates() {
    var recipes = [
      { id: 'DEMO-01', caskType: 'First-fill bourbon barrel', region: 'Speyside-style', age: 12, barley: 'Golden Promise-style', yeast: 'Fruity ester bomb', peat: 0, temp: 24 },
      { id: 'DEMO-02', caskType: 'First-fill sherry butt', region: 'Highland-style', age: 18, barley: 'Concerto-style', yeast: 'Distillers M-style', peat: 5, temp: 28 },
      { id: 'DEMO-03', caskType: 'Refill bourbon barrel', region: 'Islay-style', age: 10, barley: 'Peated malt', yeast: 'Distillers M-style', peat: 55, temp: 30 },
      { id: 'DEMO-04', caskType: 'Virgin oak cask', region: 'Taiwan-style', age: 6, barley: 'Bere heritage', yeast: 'Brewers ale', peat: 0, temp: 22 },
      { id: 'DEMO-05', caskType: 'Port pipe', region: 'Island-style', age: 15, barley: 'Chocolate malt', yeast: 'Wild ambient', peat: 12, temp: 20 },
      { id: 'DEMO-06', caskType: 'Mizunara-style oak', region: 'Japanese-style', age: 21, barley: 'Concerto-style', yeast: 'Clean neutral', peat: 0, temp: 32 }
    ];
    return recipes.map(function (r) {
      var wash = E.ferment({ barley: r.barley, yeast: r.yeast, tempC: r.temp, days: 3.5, peatPpm: r.peat });
      var spirit = E.distill(wash, { reflux: 0.55, cutStart: 0.18, cutEnd: 0.72 });
      var aged = E.ageCask(spirit, { cask: r.caskType, years: r.age, warehouseTempC: 12, humidity: 0.78, charLevel: 3 });
      var sizeL = E.CASKS[r.caskType].sizeL;
      return {
        id: r.id, source: 'demo', region: r.region, caskType: r.caskType,
        ageYears: r.age, volumeL: round(sizeL * aged.volumeFactor, 1),
        quality: round(aged.quality, 0), spiritAbv: round(aged.finalAbv, 1),
        profile: aged.profile, costBasis: 0, demo: true
      };
    });
  }

  /* ------------------------------------------------------------------ *
   * Optimisation and comparison
   * ------------------------------------------------------------------ */

  function equalWeightBlend(candidates, target, houseStyle) {
    var list = candidates || [];
    if (!list.length) return { weights: [], profile: E.zeroProfile(), distance: Infinity };
    var t = resolveTarget(target, houseStyle);
    var w = list.map(function () { return 1 / list.length; });
    var profile = E.blendProfiles(list.map(function (c, i) {
      return { profile: c.profile, weight: w[i] };
    }));
    return { weights: w, profile: profile, distance: E.profileDistance(profile, t) };
  }

  function optimizeForTarget(candidates, target, houseStyle) {
    var list = candidates || [];
    var t = resolveTarget(target, houseStyle);
    var equal = equalWeightBlend(list, t);
    var opt = E.optimizeBlend(list, t, 500);
    var improvement = isFinite(equal.distance) && equal.distance > 0
      ? clamp((equal.distance - opt.distance) / equal.distance * 100, 0, 100) : 0;
    return {
      target: t,
      weights: opt.weights,
      profile: opt.profile,
      distance: opt.distance,
      equalWeights: equal.weights,
      equalProfile: equal.profile,
      equalDistance: equal.distance,
      improvementPct: round(improvement, 1),
      componentsUsed: opt.weights.filter(function (w) { return w > 0.005; }).length
    };
  }

  /* Largest vat the chosen weights can actually draw: every component
   * draw (weight × vat) must fit inside that cask's remaining volume. */
  function maxVatLiters(candidates, weights) {
    var max = Infinity;
    (candidates || []).forEach(function (c, i) {
      var w = weights && weights[i] || 0;
      if (w > 0.001) max = Math.min(max, (c.volumeL || 0) / w);
    });
    return isFinite(max) ? round(max, 0) : 0;
  }

  /* ------------------------------------------------------------------ *
   * Costing and marrying. Marrying is the resting period where the
   * vatted casks integrate; the model gives a small mellowing bonus
   * and charges tank time, labour and analysis.
   * ------------------------------------------------------------------ */

  function blendCost(candidates, weights, vatLiters, market) {
    var list = candidates || [];
    var vat = clamp(vatLiters == null ? 1000 : vatLiters, 1, 200000);
    var spiritValue = 0, costBasisShare = 0;
    list.forEach(function (c, i) {
      var draw = (weights && weights[i] || 0) * vat;
      if (draw <= 0) return;
      var frac = clamp(draw / Math.max(1, c.volumeL || 1), 0, 1);
      spiritValue += E.caskPrice(c.cask || c, market || {}) * frac;
      costBasisShare += (c.costBasis || 0) * frac;
    });
    var marrying = 420 + vat * 0.55;          // tank time + labour
    var analysis = 180;                        // lab + tasting panel
    var losses = vat * 0.004 * 18;             // transfer losses, valued
    var operating = marrying + analysis + losses;
    return {
      vatLiters: round(vat, 0),
      spiritMarketValue: round(spiritValue, 0),
      spiritCostBasis: round(costBasisShare, 0),
      marryingCost: round(marrying, 0),
      analysisCost: analysis,
      transferLossCost: round(losses, 0),
      operatingCost: round(operating, 0),
      totalEconomicCost: round(spiritValue + operating, 0),
      costPerLiter: round((spiritValue + operating) / vat, 2),
      costPerBottleEquivalent: round((spiritValue + operating) / (vat / 0.7), 2)
    };
  }

  function vatQuality(candidates, weights, target, houseStyle) {
    var list = candidates || [];
    if (!list.length) return { quality: 0, score: 0, distance: Infinity, balance: 0 };
    var t = resolveTarget(target, houseStyle);
    var profile = E.blendProfiles(list.map(function (c, i) {
      return { profile: c.profile, weight: weights && weights[i] || 0 };
    }));
    var weightedQuality = 0, totalW = 0;
    list.forEach(function (c, i) {
      var w = Math.max(0, weights && weights[i] || 0);
      weightedQuality += w * clamp(c.quality == null ? 60 : c.quality, 1, 100);
      totalW += w;
    });
    weightedQuality = totalW > 0 ? weightedQuality / totalW : 60;
    var distance = E.profileDistance(profile, t);
    var diversity = (weights || []).filter(function (w) { return w > 0.03; }).length;
    // Marrying bonus: integration smooths sulfur/aldehyde edges.
    var married = E.cloneProfile(profile);
    married.sulfur *= 0.82;
    married.aldehyde *= 0.88;
    married.ester *= 1.04;
    var score = E.scoreProfile(married, weightedQuality);
    var quality = clamp(weightedQuality + Math.min(6, diversity * 1.2) - distance * 7, 5, 99);
    return {
      quality: round(quality, 1),
      score: score,
      distance: round(distance, 3),
      weightedCaskQuality: round(weightedQuality, 1),
      componentsUsed: diversity,
      profile: married,
      rawProfile: profile,
      notes: E.tastingNotes(married).slice(0, 6)
    };
  }

  /* Build the vat record stored in ctx.state.vat. Pure: the caller
   * pays the operating cost and deducts the draws from owned casks. */
  function marryBlend(candidates, weights, rawOpts) {
    rawOpts = rawOpts || {};
    var list = candidates || [];
    var vatLiters = clamp(rawOpts.vatLiters == null ? 1000 : rawOpts.vatLiters, 1, 200000);
    var targetName = rawOpts.targetName || 'House style';
    var q = vatQuality(list, weights, rawOpts.target || targetName, rawOpts.houseStyle);
    var cost = blendCost(list, weights, vatLiters, rawOpts.market);
    var components = [];
    var weightedAbv = 0, weightedAge = 0, totalW = 0;
    list.forEach(function (c, i) {
      var w = Math.max(0, weights && weights[i] || 0);
      if (w <= 0.0005) return;
      components.push({
        caskId: c.id, caskType: c.caskType, region: c.region,
        ageYears: c.ageYears, weight: round(w, 4),
        liters: round(w * vatLiters, 1)
      });
      weightedAbv += w * clamp(c.spiritAbv == null ? 55 : c.spiritAbv, 35, 80);
      weightedAge += w * (c.ageYears || 0);
      totalW += w;
    });
    var youngest = components.length
      ? Math.min.apply(null, components.map(function (c) { return c.ageYears; })) : 0;
    return {
      profile: q.profile,
      liters: round(vatLiters, 0),
      spiritAbv: totalW > 0 ? round(weightedAbv / totalW, 1) : 55,
      quality: q.quality,
      score: q.score,
      distanceToTarget: q.distance,
      targetName: targetName,
      components: components,
      weightedAgeYears: totalW > 0 ? round(weightedAge / totalW, 1) : 0,
      youngestAgeYears: youngest,
      bottlesEquivalent: Math.floor(vatLiters / 0.7),
      costBasis: cost.totalEconomicCost,
      operatingCost: cost.operatingCost,
      spiritMarketValue: cost.spiritMarketValue,
      marriedYear: rawOpts.year == null ? null : rawOpts.year,
      notes: q.notes.map(function (n) { return n.note; })
    };
  }

  /* Radar-chart data: one axis per compound, blend vs target,
   * normalised to a 0..1 radius against a 1.6 concentration ceiling. */
  function profileRadarData(profile, target, houseStyle) {
    var t = resolveTarget(target, houseStyle);
    var ceiling = 1.6;
    return E.COMPOUNDS.map(function (c, i) {
      var angle = (i / E.COMPOUNDS.length) * Math.PI * 2 - Math.PI / 2;
      return {
        compound: c,
        angle: round(angle, 4),
        blend: round(clamp(profile && profile[c] || 0, 0, ceiling), 3),
        target: round(clamp(t[c] || 0, 0, ceiling), 3),
        blendRadius: round(clamp((profile && profile[c] || 0) / ceiling, 0, 1), 3),
        targetRadius: round(clamp((t[c] || 0) / ceiling, 0, 1), 3),
        gap: round((profile && profile[c] || 0) - (t[c] || 0), 3)
      };
    });
  }

  /* Which compounds are furthest from target, in plain language. */
  function gapAnalysis(profile, target, houseStyle) {
    var rows = profileRadarData(profile, target, houseStyle)
      .map(function (r) {
        return {
          compound: r.compound, gap: r.gap,
          direction: Math.abs(r.gap) < 0.08 ? 'on target'
            : r.gap > 0 ? 'too much' : 'needs more',
          severity: round(Math.abs(r.gap), 3)
        };
      })
      .sort(function (a, b) { return b.severity - a.severity; });
    return rows;
  }

  var api = {
    blendCandidates: blendCandidates,
    targetPresets: targetPresets,
    marryBlend: marryBlend,
    blendCost: blendCost,
    profileRadarData: profileRadarData,
    vatQuality: vatQuality,
    optimizeForTarget: optimizeForTarget,
    equalWeightBlend: equalWeightBlend,
    maxVatLiters: maxVatLiters,
    gapAnalysis: gapAnalysis,
    houseTarget: houseTarget,
    resolveTarget: resolveTarget,
    demoCandidates: demoCandidates,
    PRESETS: PRESETS
  };

  /* ------------------------------------------------------------------ *
   * Browser UI
   * ------------------------------------------------------------------ */

  function drawRadar(canvas, radar) {
    var g = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height;
    g.clearRect(0, 0, W, H);
    var cx = W / 2, cy = H / 2 + 6;
    var R = Math.min(W, H) / 2 - 44;
    g.font = '11px Georgia,serif';

    // Grid rings and spokes.
    g.strokeStyle = '#5a3d1e'; g.lineWidth = 1;
    [0.25, 0.5, 0.75, 1].forEach(function (frac) {
      g.beginPath();
      radar.forEach(function (r, i) {
        var x = cx + Math.cos(r.angle) * R * frac;
        var y = cy + Math.sin(r.angle) * R * frac;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.closePath(); g.stroke();
    });
    radar.forEach(function (r) {
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(r.angle) * R, cy + Math.sin(r.angle) * R);
      g.stroke();
      g.fillStyle = '#c9ab7c';
      var lx = cx + Math.cos(r.angle) * (R + 26);
      var ly = cy + Math.sin(r.angle) * (R + 16);
      g.textAlign = 'center';
      g.fillText(r.compound, lx, ly);
    });
    g.textAlign = 'left';

    function polygon(key, stroke, fill) {
      g.beginPath();
      radar.forEach(function (r, i) {
        var x = cx + Math.cos(r.angle) * R * r[key];
        var y = cy + Math.sin(r.angle) * R * r[key];
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.closePath();
      g.fillStyle = fill; g.fill();
      g.strokeStyle = stroke; g.lineWidth = 2; g.stroke();
    }
    polygon('targetRadius', '#8fd0a8', 'rgba(143,208,168,0.14)');
    polygon('blendRadius', '#e8a33d', 'rgba(232,163,61,0.20)');

    g.fillStyle = '#e8a33d'; g.fillText('— your blend', 10, 16);
    g.fillStyle = '#8fd0a8'; g.fillText('— target', 96, 16);
  }

  function mount(el, ctx) {
    var state = ctx.state;
    var owned = blendCandidates(state.casks || [], { houseStyle: state.houseStyle });
    var usingDemo = owned.length < 2;
    var pool = usingDemo ? blendCandidates(demoCandidates(), {}) : owned;
    var selected = {};
    pool.forEach(function (c) { selected[c.id] = true; });
    var weights = null;         // null = equal weights until optimised
    var targetName = 'House style';

    el.innerHTML =
      '<p style="color:var(--mut)">Tick the casks for the bench, choose a target profile, ' +
      'and let the optimizer hunt the weights. Marrying vats the blend into a release-ready ' +
      'tank for the bottling hall.</p>' +
      '<div id="bPoolInfo" style="margin-bottom:8px"></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:end">' +
      '<label>Target profile<br><select id="bTarget">' +
      targetPresets(state.houseStyle).map(function (p) {
        return '<option value="' + esc(p.name) + '">' + esc(p.name) + '</option>';
      }).join('') + '</select></label>' +
      '<label>Vat size <span id="bVatV"></span><br><input id="bVat" type="range" min="100" max="6000" step="50" value="1000"></label>' +
      '</div>' +
      '<div style="margin:8px 0">' +
      '<button id="bOptimize">🎯 Optimise weights</button>' +
      '<button id="bEqual">⚖️ Equal weights</button>' +
      '<button id="bMarry">💍 Marry the blend</button>' +
      '<span id="bMsg" style="color:var(--acc2);margin-left:8px"></span></div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px">' +
      '<div><canvas id="bCanvas" width="430" height="380"></canvas></div>' +
      '<div><div id="bSummary"></div><h3>Weights</h3><div id="bWeights"></div>' +
      '<h3>Furthest from target</h3><div id="bGaps"></div></div>' +
      '</div>' +
      '<h3>Casks on the bench</h3><div id="bTable"></div>' +
      '<div id="bStored" style="margin-top:10px;color:var(--mut)"></div>';

    function $(id) { return el.querySelector('#' + id); }
    var targetSel = $('bTarget'), vatInput = $('bVat');

    function table(headers, rows) {
      return '<table><tr>' + headers.map(function (h) {
        return '<th>' + esc(h) + '</th>';
      }).join('') + '</tr>' + rows.map(function (r) {
        return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
      }).join('') + '</table>';
    }

    function chosen() {
      return pool.filter(function (c) { return selected[c.id]; });
    }
    function currentWeights(list) {
      if (weights && weights.length === list.length) return weights;
      return list.map(function () { return list.length ? 1 / list.length : 0; });
    }

    function render() {
      targetName = targetSel.value;
      var vatLiters = parseFloat(vatInput.value) || 1000;
      $('bVatV').textContent = vatLiters.toLocaleString() + ' L';
      var list = chosen();
      var w = currentWeights(list);
      var target = resolveTarget(targetName, state.houseStyle);
      var q = vatQuality(list, w, target);
      var equal = equalWeightBlend(list, target);
      var cost = blendCost(list, w, vatLiters, state.market);
      var maxVat = maxVatLiters(list, w);

      $('bPoolInfo').innerHTML = usingDemo
        ? '⚠️ Fewer than two owned casks with spirit — exploring with <strong>six fictional ' +
          'trial casks</strong>. Fill and age real casks in the warehouse to marry a true vat.'
        : '🛢 ' + owned.length + ' owned casks available for blending.';

      drawRadar($('bCanvas'), profileRadarData(q.profile, target));

      $('bSummary').innerHTML = list.length
        ? '<strong>' + esc(targetName) + '</strong> — distance to target <strong>' +
          q.distance.toFixed(3) + '</strong> (equal weights: ' + equal.distance.toFixed(3) +
          '), vat quality <strong>' + q.quality.toFixed(0) + '/100</strong>, score ' +
          q.score + '/100, ' + q.componentsUsed + ' components in play.<br>' +
          'Vat of ' + vatLiters.toLocaleString() + ' L: spirit value ' +
          ctx.money(cost.spiritMarketValue) + ' + marrying ' + ctx.money(cost.operatingCost) +
          ' = <strong>' + ctx.money(cost.totalEconomicCost) + '</strong> (' +
          ctx.money(cost.costPerBottleEquivalent) + ' per bottle equivalent). ' +
          'Largest vat these weights allow: ' + maxVat.toLocaleString() + ' L.' +
          (vatLiters > maxVat
            ? '<div style="color:var(--bad)">Vat exceeds what the chosen casks can draw — shrink it or add casks.</div>'
            : '') +
          '<div style="color:var(--mut)">Nose: ' +
          esc(q.notes.map(function (n) { return n.note; }).join(', ') || 'quiet') + '.</div>'
        : 'Tick at least one cask to start blending.';

      $('bWeights').innerHTML = list.length ? table(
        ['Cask', 'Age', 'Weight', 'Draw'],
        list.map(function (c, i) {
          return [esc(c.id), c.ageYears + ' y',
            '<strong>' + (w[i] * 100).toFixed(1) + '%</strong>',
            Math.round(w[i] * vatLiters) + ' L'];
        })) : '';

      $('bGaps').innerHTML = list.length ? table(
        ['Compound', 'Gap', 'Reading'],
        gapAnalysis(q.profile, target).slice(0, 5).map(function (r) {
          return [esc(r.compound), (r.gap >= 0 ? '+' : '') + r.gap.toFixed(2), esc(r.direction)];
        })) : '';

      $('bTable').innerHTML = table(
        ['Use', 'Cask', 'Type', 'Region', 'Age', 'Volume', 'Quality', 'Leads with'],
        pool.map(function (c) {
          return [
            '<input type="checkbox" data-cask="' + esc(c.id) + '"' +
              (selected[c.id] ? ' checked' : '') + '>',
            esc(c.id), esc(c.caskType), esc(c.region), c.ageYears + ' y',
            Math.round(c.volumeL) + ' L', c.quality, esc(c.dominantNote)
          ];
        }));
      el.querySelectorAll('[data-cask]').forEach(function (box) {
        box.addEventListener('change', function () {
          selected[box.getAttribute('data-cask')] = box.checked;
          weights = null;
          render();
        });
      });

      $('bStored').innerHTML = state.vat
        ? '💍 Married vat waiting: ' + Math.round(state.vat.liters).toLocaleString() +
          ' L at ' + Number(state.vat.spiritAbv).toFixed(1) + '% ABV, quality ' +
          Math.round(state.vat.quality) + '/100, target “' + esc(state.vat.targetName) +
          '”, youngest component ' + state.vat.youngestAgeYears + ' years. ' +
          'Bottle it in the bottling hall.'
        : '💍 No married vat yet.';
      return { list: list, weights: w, vatLiters: vatLiters, quality: q, cost: cost, maxVat: maxVat };
    }

    render();
    targetSel.addEventListener('change', function () { weights = null; render(); });
    vatInput.addEventListener('input', render);

    $('bOptimize').addEventListener('click', function () {
      var list = chosen();
      if (!list.length) { $('bMsg').textContent = 'Tick a cask first.'; return; }
      var result = optimizeForTarget(list, targetSel.value, state.houseStyle);
      weights = result.weights;
      $('bMsg').textContent = 'Optimizer: distance ' + result.equalDistance.toFixed(3) +
        ' → ' + result.distance.toFixed(3) + ' (' + result.improvementPct +
        '% closer, ' + result.componentsUsed + ' casks used).';
      render();
    });
    $('bEqual').addEventListener('click', function () {
      weights = null;
      $('bMsg').textContent = 'Back to honest equal weights.';
      render();
    });

    $('bMarry').addEventListener('click', function () {
      if (usingDemo) {
        $('bMsg').textContent = 'Trial casks cannot be married — age real casks first.';
        return;
      }
      var snap = render();
      if (!snap.list.length) { $('bMsg').textContent = 'Tick a cask first.'; return; }
      if (snap.vatLiters > snap.maxVat) {
        $('bMsg').textContent = 'Vat too big for these casks (max ' +
          snap.maxVat.toLocaleString() + ' L).';
        return;
      }
      var vat = marryBlend(snap.list, snap.weights, {
        vatLiters: snap.vatLiters, targetName: targetSel.value,
        houseStyle: state.houseStyle, market: state.market, year: state.year
      });
      if (!ctx.spend(vat.operatingCost, 'Marrying vat: ' + vat.targetName)) {
        $('bMsg').textContent = 'Not enough cash for marrying (' +
          ctx.money(vat.operatingCost) + ').';
        return;
      }
      // Deduct the draws from the owned casks.
      vat.components.forEach(function (comp) {
        var cask = (state.casks || []).filter(function (c) { return c.id === comp.caskId; })[0];
        if (cask) {
          cask.volumeL = Math.max(0, (cask.volumeL || 0) - comp.liters);
          if (cask.initialVolumeL) {
            cask.initialVolumeL = Math.max(cask.volumeL, cask.initialVolumeL - comp.liters);
          }
        }
      });
      state.casks = (state.casks || []).filter(function (c) { return (c.volumeL || 0) >= 5; });
      state.vat = vat;
      ctx.save();
      ctx.log('💍 Married a ' + vat.liters.toLocaleString() + ' L vat toward “' +
        vat.targetName + '” (quality ' + Math.round(vat.quality) + '/100, distance ' +
        vat.distanceToTarget.toFixed(3) + ', ' + vat.components.length + ' casks).');
      if (vat.distanceToTarget < 0.35 && vat.quality >= 75) {
        ctx.addReputation(0.8, 'a blend that lands on the house style');
      }
      // Refresh the bench from what remains in the warehouse.
      owned = blendCandidates(state.casks || [], { houseStyle: state.houseStyle });
      usingDemo = owned.length < 2;
      pool = usingDemo ? blendCandidates(demoCandidates(), {}) : owned;
      selected = {};
      pool.forEach(function (c) { selected[c.id] = true; });
      weights = null;
      $('bMsg').textContent = 'Vat married and resting. The bottling hall awaits.';
      render();
    });

    return function cleanup() { el.innerHTML = ''; };
  }

  var MOD = {
    id: 'blending-lab',
    title: 'Blending Lab',
    icon: '⚗️',
    group: 'Distillery',
    desc: 'Pick casks, chase the house style with the weight optimizer, compare against equal vatting, and marry a release-ready vat.',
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
