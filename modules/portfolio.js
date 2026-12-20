'use strict';
/*
 * WhiskyBoss Distillery + IB — Cask Investment Portfolio (Empire)
 * ================================================================
 * Valuation, Monte Carlo paths, risk, diversification, selling, and a
 * buy-young / sell-mature strategy backtest for the casks the house owns.
 *
 * Pure logic lives in `api` and has no DOM dependency, so every number
 * here is testable in Node. The browser UI is built only inside mount().
 * All distillery / cask names used for demo data are fictional.
 *
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
 */
(function () {
  var E = (typeof window !== 'undefined' && window.WB_ENGINE) ||
    (typeof require !== 'undefined' ? require('../js/engine.js') : null);

  /* ---------------------------------------------------------------- *
   * Small helpers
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

  function sum(arr) {
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += num(arr[i]);
    return s;
  }

  function mean(arr) { return arr.length ? sum(arr) / arr.length : 0; }

  function stdev(arr) {
    if (arr.length < 2) return 0;
    var m = mean(arr), s = 0;
    for (var i = 0; i < arr.length; i++) s += (arr[i] - m) * (arr[i] - m);
    return Math.sqrt(s / (arr.length - 1));
  }

  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    var idx = clamp(p, 0, 1) * (sorted.length - 1);
    var lo = Math.floor(idx), hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }

  function sortedCopy(arr) {
    return arr.slice().sort(function (a, b) { return a - b; });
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

  /* Standard-normal draw via Box-Muller, driven by the seeded rng so
     Monte Carlo runs are exactly reproducible for a given seed. */
  function gauss(rng) {
    var u = Math.max(1e-12, rng());
    var v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function money(v) {
    return '£' + Math.round(num(v)).toLocaleString('en-GB');
  }

  function pct(v, digits) {
    return (num(v) * 100).toFixed(digits == null ? 1 : digits) + '%';
  }

  /* ---------------------------------------------------------------- *
   * Cask shape and age bands
   *   {id, source, region, caskType, ageYears, volumeL, quality,
   *    profile, spiritAbv, costBasis}
   * ---------------------------------------------------------------- */

  var AGE_BANDS = [
    { id: 'new-make', label: 'New make (0–2y)', lo: 0, hi: 3 },
    { id: 'young', label: 'Young (3–7y)', lo: 3, hi: 8 },
    { id: 'mid', label: 'Mid-aged (8–14y)', lo: 8, hi: 15 },
    { id: 'mature', label: 'Mature (15–24y)', lo: 15, hi: 25 },
    { id: 'old', label: 'Old & rare (25y+)', lo: 25, hi: Infinity }
  ];

  function ageBand(ageYears) {
    var a = Math.max(0, num(ageYears));
    for (var i = 0; i < AGE_BANDS.length; i++) {
      if (a >= AGE_BANDS[i].lo && a < AGE_BANDS[i].hi) return AGE_BANDS[i];
    }
    return AGE_BANDS[AGE_BANDS.length - 1];
  }

  function normaliseCask(cask, index) {
    cask = cask || {};
    return {
      id: cask.id != null ? String(cask.id) : 'cask-' + (index || 0),
      source: cask.source || 'Unknown fictional distillery',
      region: cask.region || 'Highland-style',
      caskType: cask.caskType || 'First-fill bourbon barrel',
      ageYears: Math.max(0, num(cask.ageYears)),
      volumeL: clamp(cask.volumeL == null ? 200 : cask.volumeL, 1, 1000),
      quality: clamp(cask.quality == null ? 60 : cask.quality, 1, 100),
      profile: cask.profile || null,
      spiritAbv: clamp(cask.spiritAbv == null ? 63.5 : cask.spiritAbv, 38, 78),
      costBasis: Math.max(0, num(cask.costBasis))
    };
  }

  function priceOf(cask, market) {
    if (E && E.caskPrice) return Math.max(0, E.caskPrice(cask, market || {}));
    /* Fallback mirrors the engine shape if it failed to load. */
    var ageFactor = Math.pow(1 + Math.max(0, cask.ageYears || 0), 1.32);
    var qualityFactor = 0.45 + Math.pow(clamp(cask.quality || 60, 1, 100) / 100, 2.1) * 2.4;
    var hype = clamp((market && market.hype) || 1, 0.4, 3);
    return Math.max(50, Math.round(900 * ageFactor * qualityFactor * hype *
      clamp((cask.volumeL || 200) / 200, 0.2, 3)));
  }

  /* ---------------------------------------------------------------- *
   * portfolioValue(casks, market)
   * Mark-to-market valuation of every cask via engine.caskPrice, with
   * cost basis, unrealised gain, shares, and region / age breakdowns.
   * ---------------------------------------------------------------- */

  function portfolioValue(casks, market) {
    var list = (Array.isArray(casks) ? casks : []).map(normaliseCask);
    var lines = list.map(function (c) {
      var value = priceOf(c, market);
      var gain = value - c.costBasis;
      return {
        id: c.id, source: c.source, region: c.region, caskType: c.caskType,
        ageYears: c.ageYears, ageBand: ageBand(c.ageYears).id,
        volumeL: c.volumeL, quality: c.quality, spiritAbv: c.spiritAbv,
        value: value, costBasis: c.costBasis, gain: gain,
        gainPct: c.costBasis > 0 ? gain / c.costBasis : 0,
        valuePerLitre: c.volumeL > 0 ? value / c.volumeL : 0,
        share: 0
      };
    });

    var total = sum(lines.map(function (l) { return l.value; }));
    var costBasis = sum(lines.map(function (l) { return l.costBasis; }));
    lines.forEach(function (l) { l.share = total > 0 ? l.value / total : 0; });
    lines.sort(function (a, b) { return b.value - a.value; });

    var byRegion = {}, byAgeBand = {}, byCaskType = {};
    lines.forEach(function (l) {
      byRegion[l.region] = (byRegion[l.region] || 0) + l.value;
      byAgeBand[l.ageBand] = (byAgeBand[l.ageBand] || 0) + l.value;
      byCaskType[l.caskType] = (byCaskType[l.caskType] || 0) + l.value;
    });

    var weightedAge = 0, weightedQuality = 0, totalVolume = 0;
    lines.forEach(function (l) {
      weightedAge += l.ageYears * l.share;
      weightedQuality += l.quality * l.share;
      totalVolume += l.volumeL;
    });

    return {
      total: total,
      value: total,
      costBasis: costBasis,
      unrealized: total - costBasis,
      unrealizedPct: costBasis > 0 ? (total - costBasis) / costBasis : 0,
      count: lines.length,
      totalVolumeL: totalVolume,
      avgValue: lines.length ? total / lines.length : 0,
      weightedAge: weightedAge,
      weightedQuality: weightedQuality,
      byRegion: byRegion,
      byAgeBand: byAgeBand,
      byCaskType: byCaskType,
      lines: lines,
      market: {
        hype: clamp(market && market.hype != null ? market.hype : 1, 0.4, 3),
        sherryShortage: clamp(market && market.sherryShortage, 0, 1)
      }
    };
  }

  /* Shares of a value map, sorted descending: [{key, value, share}]. */
  function shareTable(map) {
    var total = sum(Object.keys(map).map(function (k) { return map[k]; }));
    return Object.keys(map).map(function (k) {
      return { key: k, value: map[k], share: total > 0 ? map[k] / total : 0 };
    }).sort(function (a, b) { return b.value - a.value; });
  }

  function herfindahl(shares) {
    return sum(shares.map(function (s) { return s * s; }));
  }

  function shannonEntropy(shares) {
    var h = 0;
    shares.forEach(function (s) { if (s > 0) h -= s * Math.log(s); });
    return h;
  }

  /* ---------------------------------------------------------------- *
   * diversification(casks, market)
   * Concentration across region, age band and cask type. Score blends
   * effective-number-of-bets (1/HHI) for each axis into 0..100.
   * ---------------------------------------------------------------- */

  function axisScore(table, idealBuckets) {
    if (!table.length) return 0;
    var shares = table.map(function (r) { return r.share; });
    var effective = 1 / Math.max(1e-9, herfindahl(shares));
    return clamp(effective / Math.max(1, idealBuckets), 0, 1);
  }

  function diversification(casks, market) {
    var val = portfolioValue(casks, market);
    var regionShares = shareTable(val.byRegion);
    var ageShares = shareTable(val.byAgeBand);
    var caskTypeShares = shareTable(val.byCaskType);

    var regionScore = axisScore(regionShares, 5);
    var ageScore = axisScore(ageShares, 4);
    var typeScore = axisScore(caskTypeShares, 4);
    var score = val.count === 0 ? 0 :
      Math.round(100 * (0.45 * regionScore + 0.35 * ageScore + 0.20 * typeScore));

    var warnings = [], recommendations = [];
    if (val.count === 0) {
      warnings.push('No casks owned — the portfolio is empty.');
      recommendations.push('Buy young casks across at least three regions to start the ladder.');
    }
    if (regionShares.length && regionShares[0].share > 0.6) {
      warnings.push(regionShares[0].key + ' is ' + pct(regionShares[0].share, 0) +
        ' of value — a single-region shock would dominate returns.');
      recommendations.push('Add casks from under-represented regions before adding more ' +
        regionShares[0].key + '.');
    }
    if (ageShares.length === 1 && val.count > 1) {
      warnings.push('Every cask sits in one age band (' + ageShares[0].key +
        ') — nothing matures into the sell window in staggered years.');
      recommendations.push('Build an age ladder: some young, some mid-aged, some mature.');
    }
    var sherryShare = sum(caskTypeShares.filter(function (r) {
      return /sherry/i.test(r.key);
    }).map(function (r) { return r.share; }));
    if (sherryShare > 0.55) {
      warnings.push('Sherry wood is ' + pct(sherryShare, 0) +
        ' of value — exposed if the sherry shortage eases.');
    }
    if (val.count > 0 && val.count < 4) {
      warnings.push('Only ' + val.count + ' cask(s): single-cask outcomes (leaks, ' +
        'off-notes) cannot be diversified away.');
    }
    if (score >= 70) recommendations.push('Well spread. Rebalance only when a band drifts past 50%.');
    else if (val.count >= 4) recommendations.push('Target no region above 40% and no age band above 45%.');

    return {
      score: score,
      grade: score >= 80 ? 'Excellent' : score >= 65 ? 'Good' :
        score >= 45 ? 'Fair' : score >= 25 ? 'Concentrated' : 'Fragile',
      regionShares: regionShares,
      ageShares: ageShares,
      caskTypeShares: caskTypeShares,
      regionCount: regionShares.length,
      ageBandCount: ageShares.length,
      caskTypeCount: caskTypeShares.length,
      effectiveRegions: regionShares.length ?
        1 / Math.max(1e-9, herfindahl(regionShares.map(function (r) { return r.share; }))) : 0,
      entropy: shannonEntropy(regionShares.map(function (r) { return r.share; })),
      hhi: herfindahl(val.lines.map(function (l) { return l.share; })),
      largestShare: val.lines.length ? val.lines[0].share : 0,
      sherryShare: sherryShare,
      warnings: warnings,
      recommendations: recommendations,
      total: val.total
    };
  }

  /* ---------------------------------------------------------------- *
   * monteCarloPaths(casks, market, opts)
   * Each path ages every cask year by year while market hype follows a
   * mean-reverting log random walk and the sherry shortage drifts.
   * Angel's-share volume loss and storage/insurance costs are charged.
   * Deterministic for a given seed.
   * ---------------------------------------------------------------- */

  function monteCarloPaths(casks, market, opts) {
    opts = opts || {};
    var years = Math.max(1, Math.min(40, Math.floor(opts.years || 10)));
    var pathCount = Math.max(1, Math.min(2000, Math.floor(opts.paths || 200)));
    var drift = clamp(opts.drift == null ? 0.02 : opts.drift, -0.3, 0.3);
    var volatility = clamp(opts.volatility == null ? 0.16 : opts.volatility, 0, 0.8);
    var storageRate = clamp(opts.storageRate == null ? 0.012 : opts.storageRate, 0, 0.2);
    var angelShare = clamp(opts.angelShare == null ? 0.02 : opts.angelShare, 0, 0.1);
    var rng = rngFrom(opts);
    var list = (Array.isArray(casks) ? casks : []).map(normaliseCask);
    var startValue = portfolioValue(list, market).total;
    var startHype = clamp(market && market.hype != null ? market.hype : 1, 0.4, 3);
    var startShortage = clamp(market && market.sherryShortage, 0, 1);

    var paths = [];
    for (var p = 0; p < pathCount; p++) {
      var hype = startHype, shortage = startShortage;
      var aged = list.map(function (c) {
        return Object.assign({}, c);
      });
      var path = [startValue];
      var cumulativeCosts = 0;
      for (var y = 1; y <= years; y++) {
        /* Mean-reverting hype: pull toward 1.0, plus a market shock. */
        var shock = gauss(rng);
        hype = clamp(hype * Math.exp(drift - 0.5 * volatility * volatility +
          volatility * shock) + (1 - hype) * 0.08, 0.4, 3);
        shortage = clamp(shortage + (rng() - 0.5) * 0.16 + (0.3 - shortage) * 0.05, 0, 1);
        aged.forEach(function (c) {
          c.ageYears += 1;
          c.volumeL = Math.max(1, c.volumeL * (1 - angelShare));
          /* Quality drifts: improves to a peak, then very old wood fades. */
          var peak = c.ageYears < 22 ? 0.35 : -0.8;
          c.quality = clamp(c.quality + peak + gauss(rng) * 0.7, 5, 99);
        });
        var gross = portfolioValue(aged, { hype: hype, sherryShortage: shortage }).total;
        cumulativeCosts += gross * storageRate;
        path.push(Math.max(0, gross - cumulativeCosts));
      }
      paths.push(path);
    }

    var finals = sortedCopy(paths.map(function (path) { return path[years]; }));
    var bands = [];
    for (var yy = 0; yy <= years; yy++) {
      var column = sortedCopy(paths.map(function (path) { return path[yy]; }));
      bands.push({
        yearOffset: yy,
        p10: percentile(column, 0.10),
        p25: percentile(column, 0.25),
        p50: percentile(column, 0.50),
        p75: percentile(column, 0.75),
        p90: percentile(column, 0.90),
        mean: mean(column)
      });
    }
    var losses = finals.filter(function (v) { return v < startValue; }).length;

    return {
      paths: paths,
      bands: bands,
      years: years,
      pathCount: pathCount,
      startValue: startValue,
      final: {
        p10: percentile(finals, 0.10), p25: percentile(finals, 0.25),
        p50: percentile(finals, 0.50), p75: percentile(finals, 0.75),
        p90: percentile(finals, 0.90), mean: mean(finals),
        min: finals[0] || 0, max: finals[finals.length - 1] || 0
      },
      probLoss: pathCount ? losses / pathCount : 0,
      probDouble: pathCount ?
        finals.filter(function (v) { return v >= 2 * startValue; }).length / pathCount : 0,
      medianCagr: startValue > 0 ?
        Math.pow(Math.max(0, percentile(finals, 0.5)) / startValue, 1 / years) - 1 : 0,
      assumptions: { drift: drift, volatility: volatility, storageRate: storageRate,
        angelShare: angelShare, seed: opts.seed == null ? 1007 : opts.seed }
    };
  }

  /* ---------------------------------------------------------------- *
   * riskMetrics(casksOrSeries, market, opts)
   * Accepts either casks (concentration + simulated distribution) or a
   * plain value series (returns-based volatility / drawdown).
   * ---------------------------------------------------------------- */

  function maxDrawdownOf(series) {
    var peak = -Infinity, worst = 0;
    series.forEach(function (v) {
      if (v > peak) peak = v;
      if (peak > 0) worst = Math.max(worst, (peak - v) / peak);
    });
    return clamp(worst, 0, 1);
  }

  function seriesReturns(series) {
    var out = [];
    for (var i = 1; i < series.length; i++) {
      if (series[i - 1] > 0) out.push(series[i] / series[i - 1] - 1);
    }
    return out;
  }

  function riskMetrics(input, market, opts) {
    opts = opts || {};
    var isSeries = Array.isArray(input) && input.length > 0 &&
      typeof input[0] === 'number';

    if (isSeries) {
      var rets = seriesReturns(input);
      var vol = stdev(rets);
      var dd = maxDrawdownOf(input);
      var sortedRets = sortedCopy(rets);
      var var95 = rets.length ? Math.max(0, -percentile(sortedRets, 0.05)) : 0;
      var tail = sortedRets.filter(function (r) { return r <= -var95; });
      return {
        volatility: vol,
        maxDrawdown: dd,
        meanReturn: mean(rets),
        sharpeLike: vol > 0 ? mean(rets) / vol : 0,
        var95: var95,
        cvar95: tail.length ? Math.max(0, -mean(tail)) : var95,
        hhi: 0, concentration: 0,
        riskScore: Math.round(clamp(vol * 220 + dd * 55, 0, 100)),
        grade: gradeForRisk(clamp(vol * 220 + dd * 55, 0, 100)),
        observations: input.length
      };
    }

    var casks = Array.isArray(input) ? input : [];
    var val = portfolioValue(casks, market);
    var div = diversification(casks, market);
    var mc = monteCarloPaths(casks, market, {
      years: opts.years || 10, paths: opts.paths || 160,
      seed: opts.seed == null ? 4242 : opts.seed,
      volatility: opts.volatility
    });
    /* Volatility from the dispersion of simulated final outcomes. */
    var finals = mc.paths.map(function (p) { return p[p.length - 1]; });
    var finalMean = mean(finals);
    var dispersion = finalMean > 0 ? stdev(finals) / finalMean : 0;
    var annualVol = clamp(dispersion / Math.sqrt(mc.years), 0, 1.5);
    var drawdowns = mc.paths.map(maxDrawdownOf);
    var medianDrawdown = percentile(sortedCopy(drawdowns), 0.5);
    var worstDrawdown = percentile(sortedCopy(drawdowns), 0.95);
    var sortedFinals = sortedCopy(finals);
    var var95Value = val.total > 0 ?
      clamp((val.total - percentile(sortedFinals, 0.05)) / val.total, 0, 1) : 0;
    var tailFinals = finals.filter(function (v) {
      return v <= percentile(sortedFinals, 0.05);
    });
    var cvar95Value = val.total > 0 && tailFinals.length ?
      clamp((val.total - mean(tailFinals)) / val.total, 0, 1) : var95Value;

    /* Hype beta: reprice at hype +/-10% and measure sensitivity. */
    var hype = clamp(market && market.hype != null ? market.hype : 1, 0.4, 3);
    var up = portfolioValue(casks, { hype: hype * 1.1,
      sherryShortage: market && market.sherryShortage }).total;
    var beta = val.total > 0 ? ((up - val.total) / val.total) / 0.1 : 0;

    var concentration = div.hhi;
    var riskScore = val.count === 0 ? 0 : Math.round(clamp(
      annualVol * 160 + medianDrawdown * 45 + concentration * 38 +
      (100 - div.score) * 0.18, 0, 100));

    return {
      volatility: annualVol,
      maxDrawdown: medianDrawdown,
      worstDrawdown: worstDrawdown,
      meanReturn: mc.medianCagr,
      sharpeLike: annualVol > 0 ? mc.medianCagr / annualVol : 0,
      var95: var95Value,
      cvar95: cvar95Value,
      hhi: concentration,
      concentration: concentration,
      largestShare: div.largestShare,
      diversificationScore: div.score,
      betaToHype: beta,
      probLoss: mc.probLoss,
      riskScore: riskScore,
      grade: gradeForRisk(riskScore),
      total: val.total,
      count: val.count
    };
  }

  function gradeForRisk(score) {
    return score < 20 ? 'Low' : score < 40 ? 'Moderate' :
      score < 60 ? 'Elevated' : score < 80 ? 'High' : 'Speculative';
  }

  /* ---------------------------------------------------------------- *
   * sellCask(...)
   *   sellCask(casks, id, market)  -> pure: {sold, proceeds, remaining}
   *   sellCask(ctx, id)            -> removes from ctx.state.casks and
   *                                   calls ctx.earn(proceeds, label)
   * A 2% broker / auction fee is charged on the headline price.
   * ---------------------------------------------------------------- */

  var SELL_FEE_RATE = 0.02;

  function sellCask(input, id, market) {
    var isCtx = input && typeof input === 'object' && !Array.isArray(input) &&
      input.state && Array.isArray(input.state.casks);
    var casks = isCtx ? input.state.casks : (Array.isArray(input) ? input : []);
    var mkt = market || (isCtx ? input.state.market : null);
    var idx = -1;
    for (var i = 0; i < casks.length; i++) {
      if (String(casks[i].id) === String(id)) { idx = i; break; }
    }
    if (idx < 0) {
      return { sold: false, reason: 'cask not found', id: id, proceeds: 0,
        fee: 0, gain: 0, remaining: casks.slice() };
    }
    var cask = normaliseCask(casks[idx], idx);
    var headline = priceOf(cask, mkt);
    var fee = Math.round(headline * SELL_FEE_RATE);
    var proceeds = Math.max(0, headline - fee);
    var remaining = casks.filter(function (_, j) { return j !== idx; });
    var result = {
      sold: true, id: cask.id, cask: casks[idx], headline: headline,
      fee: fee, feeRate: SELL_FEE_RATE, proceeds: proceeds,
      costBasis: cask.costBasis, gain: proceeds - cask.costBasis,
      gainPct: cask.costBasis > 0 ? (proceeds - cask.costBasis) / cask.costBasis : 0,
      remaining: remaining
    };
    if (isCtx) {
      input.state.casks = remaining;
      if (typeof input.earn === 'function') {
        input.earn(proceeds, 'Sold cask ' + cask.id + ' (' + cask.source + ')');
      }
      if (typeof input.log === 'function') {
        input.log('💰 Sold cask ' + cask.id + ' for ' + money(proceeds) +
          ' (gain ' + money(result.gain) + ').');
      }
      if (typeof input.save === 'function') input.save();
    }
    return result;
  }

  /* ---------------------------------------------------------------- *
   * strategyBacktest(opts)
   * Simulates three uses of the same starting cash over `years`:
   *   buyYoungSellMature — buy 3y casks, sell at sellAge, recycle.
   *   buyMatureHold      — buy mature casks and simply hold.
   *   cash               — leave it in the bank at cashRate.
   * Market hype follows one shared seeded path so the comparison is
   * apples-to-apples. Fictional casks, fictional prices.
   * ---------------------------------------------------------------- */

  var FICTIONAL_SOURCES = [
    { source: 'Glen Fictional', region: 'Speyside-style' },
    { source: 'Port Imaginary', region: 'Islay-style' },
    { source: 'Castle Makebelieve', region: 'Highland-style' },
    { source: 'Lowfield Invented', region: 'Lowland-style' },
    { source: 'Harbour Storybook', region: 'Campbeltown-style' },
    { source: 'Isle of Fable', region: 'Island-style' },
    { source: 'Formosa Fictional', region: 'Taiwan-style' },
    { source: 'Sakura Imagined', region: 'Japanese-style' }
  ];
  var CASK_TYPES = ['First-fill bourbon barrel', 'Refill bourbon barrel',
    'First-fill sherry butt', 'Refill sherry butt', 'Port pipe',
    'Virgin oak cask', 'Wine barrique', 'Mizunara-style oak'];

  function fictionalCask(rng, ageYears, serial) {
    var src = FICTIONAL_SOURCES[Math.floor(rng() * FICTIONAL_SOURCES.length)];
    return {
      id: 'BT-' + serial,
      source: src.source, region: src.region,
      caskType: CASK_TYPES[Math.floor(rng() * CASK_TYPES.length)],
      ageYears: ageYears,
      volumeL: 190 + Math.round(rng() * 60),
      quality: clamp(58 + rng() * 34, 5, 99),
      profile: null, spiritAbv: 63.5, costBasis: 0
    };
  }

  function strategyBacktest(opts) {
    opts = opts || {};
    var years = Math.max(1, Math.min(40, Math.floor(opts.years || 20)));
    var startCash = Math.max(1000, num(opts.startCash, 250000));
    var buyAge = clamp(opts.buyAge == null ? 3 : opts.buyAge, 0, 20);
    var sellAge = clamp(opts.sellAge == null ? 15 : opts.sellAge, buyAge + 1, 40);
    var cashRate = clamp(opts.cashRate == null ? 0.03 : opts.cashRate, -0.05, 0.2);
    var storagePerCaskYear = clamp(opts.storagePerCaskYear == null ? 85 :
      opts.storagePerCaskYear, 0, 2000);
    var rng = rngFrom(opts);

    /* One shared market path. */
    var hypePath = [1], shortagePath = [0.3];
    for (var y = 1; y <= years; y++) {
      hypePath.push(clamp(hypePath[y - 1] *
        Math.exp(0.015 + 0.14 * gauss(rng)) + (1 - hypePath[y - 1]) * 0.07, 0.4, 3));
      shortagePath.push(clamp(shortagePath[y - 1] + (rng() - 0.5) * 0.15, 0, 1));
    }
    function marketAt(year) {
      return { hype: hypePath[year], sherryShortage: shortagePath[year] };
    }

    function runStrategy(mode) {
      var cash = startCash, holdings = [], serial = 0, trades = 0;
      var series = [{ yearOffset: 0, cash: cash, casks: 0, netWorth: cash }];
      var targetAge = mode === 'buyMatureHold' ? sellAge : buyAge;
      for (var year = 0; year <= years; year++) {
        /* Sell anything that reached the sell age (young strategy). */
        if (mode === 'buyYoungSellMature' && year > 0) {
          holdings = holdings.filter(function (c) {
            if (c.ageYears >= sellAge) {
              cash += priceOf(c, marketAt(year)) * (1 - SELL_FEE_RATE);
              trades++;
              return false;
            }
            return true;
          });
        }
        /* Deploy most free cash into casks at the target age. */
        if (mode !== 'cash' && year < years) {
          var guard = 0;
          while (cash > startCash * 0.04 && guard++ < 60) {
            var candidate = fictionalCask(rng, targetAge, mode + '-' + (serial++));
            var price = priceOf(candidate, marketAt(year));
            if (price > cash * 0.92) break;
            candidate.costBasis = price;
            cash -= price;
            holdings.push(candidate);
            trades++;
          }
        }
        if (year === years) break;
        /* Age one year: angel's share, quality drift, storage bill. */
        cash += cash * cashRate;
        holdings.forEach(function (c) {
          c.ageYears += 1;
          c.volumeL = Math.max(1, c.volumeL * 0.98);
          c.quality = clamp(c.quality + (c.ageYears < 22 ? 0.3 : -0.7) +
            gauss(rng) * 0.6, 5, 99);
          cash -= storagePerCaskYear;
        });
        var caskValue = portfolioValue(holdings, marketAt(year + 1)).total;
        series.push({ yearOffset: year + 1, cash: cash, casks: holdings.length,
          netWorth: cash + caskValue });
      }
      var finalWorth = series[series.length - 1].netWorth;
      return {
        mode: mode,
        finalNetWorth: finalWorth,
        totalReturn: finalWorth / startCash - 1,
        cagr: Math.pow(Math.max(0, finalWorth) / startCash, 1 / years) - 1,
        trades: trades,
        finalCasks: holdings.length,
        finalCash: cash,
        maxDrawdown: maxDrawdownOf(series.map(function (s) { return s.netWorth; })),
        series: series
      };
    }

    var strategies = {
      buyYoungSellMature: runStrategy('buyYoungSellMature'),
      buyMatureHold: runStrategy('buyMatureHold'),
      cash: runStrategy('cash')
    };
    var winner = Object.keys(strategies).sort(function (a, b) {
      return strategies[b].finalNetWorth - strategies[a].finalNetWorth;
    })[0];

    return {
      strategies: strategies,
      winner: winner,
      years: years,
      startCash: startCash,
      hypePath: hypePath,
      assumptions: { buyAge: buyAge, sellAge: sellAge, cashRate: cashRate,
        storagePerCaskYear: storagePerCaskYear, sellFeeRate: SELL_FEE_RATE,
        seed: opts.seed == null ? 1007 : opts.seed },
      note: 'Simulated on fictional casks and a seeded market path; ' +
        'past simulation is not a promise of cask returns.'
    };
  }

  /* Demo casks for an empty warehouse (fictional sources only). */
  function demoCasks(seed) {
    var rng = rngFrom({ seed: seed == null ? 77 : seed });
    var ages = [2, 4, 6, 9, 12, 17];
    return ages.map(function (age, i) {
      var c = fictionalCask(rng, age, 'DEMO-' + (i + 1));
      c.id = 'DEMO-' + (i + 1);
      c.costBasis = Math.round(priceOf(c, { hype: 0.92, sherryShortage: 0.3 }) * 0.82);
      return c;
    });
  }

  /* ---------------------------------------------------------------- *
   * Browser UI
   * ---------------------------------------------------------------- */

  function mount(el, ctx) {
    ctx = ctx || {};
    var state = ctx.state || { casks: [], market: { hype: 1, sherryShortage: 0.3 }, cash: 0 };
    var fmt = typeof ctx.money === 'function' ? ctx.money : money;
    var lastMc = null, lastBacktest = null;

    el.innerHTML =
      '<div style="font-family:system-ui,sans-serif">' +
      '<p style="opacity:.85">Mark-to-market value of every cask you own, Monte Carlo ' +
      'futures for the whole warehouse, concentration risk, and a backtest of ' +
      '<b>buy young, sell mature</b> against buying mature casks or holding cash.</p>' +
      '<div data-role="cards" style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0"></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0">' +
      '<button data-act="mc">Run Monte Carlo (10y × 300)</button>' +
      '<button data-act="backtest">Backtest strategies (20y)</button>' +
      '<button data-act="demo">Seed demo portfolio</button>' +
      '<label>Years <input data-role="years" type="number" value="10" min="1" max="40" ' +
      'style="width:56px"></label>' +
      '</div>' +
      '<canvas width="880" height="300" style="width:100%;max-width:880px;' +
      'background:rgba(127,127,127,.08);border-radius:12px;display:block"></canvas>' +
      '<div data-role="insight" style="font-size:13px;line-height:1.65;margin:10px 0"></div>' +
      '<div data-role="table" style="overflow:auto"></div>' +
      '</div>';

    var cardsEl = el.querySelector('[data-role="cards"]');
    var insightEl = el.querySelector('[data-role="insight"]');
    var tableEl = el.querySelector('[data-role="table"]');
    var yearsEl = el.querySelector('[data-role="years"]');
    var canvas = el.querySelector('canvas');

    function card(label, value, sub) {
      return '<div style="border:1px solid rgba(127,127,127,.35);border-radius:10px;' +
        'padding:8px 12px;min-width:130px"><div style="font-size:11px;opacity:.7">' +
        esc(label) + '</div><div style="font-size:19px;font-weight:700">' + esc(value) +
        '</div><div style="font-size:11px;opacity:.7">' + esc(sub || '') + '</div></div>';
    }

    function drawBands(mc) {
      var g = canvas.getContext('2d');
      var W = canvas.width, H = canvas.height, pad = 46;
      g.clearRect(0, 0, W, H);
      if (!mc) {
        g.font = '14px system-ui,sans-serif'; g.fillStyle = '#888';
        g.fillText('Run Monte Carlo to see the fan of possible futures.', pad, H / 2);
        return;
      }
      var maxV = Math.max.apply(null, mc.bands.map(function (b) { return b.p90; })) * 1.08;
      var minV = Math.min.apply(null, mc.bands.map(function (b) { return b.p10; })) * 0.92;
      function X(i) { return pad + (W - pad * 1.4) * i / mc.years; }
      function Y(v) { return H - 30 - (H - 60) * (v - minV) / Math.max(1, maxV - minV); }
      function band(loKey, hiKey, fill) {
        g.beginPath();
        mc.bands.forEach(function (b, i) {
          if (i === 0) g.moveTo(X(i), Y(b[hiKey])); else g.lineTo(X(i), Y(b[hiKey]));
        });
        for (var i = mc.bands.length - 1; i >= 0; i--) g.lineTo(X(i), Y(mc.bands[i][loKey]));
        g.closePath(); g.fillStyle = fill; g.fill();
      }
      band('p10', 'p90', 'rgba(179,84,30,.18)');
      band('p25', 'p75', 'rgba(179,84,30,.32)');
      g.beginPath();
      mc.bands.forEach(function (b, i) {
        if (i === 0) g.moveTo(X(i), Y(b.p50)); else g.lineTo(X(i), Y(b.p50));
      });
      g.strokeStyle = '#b3541e'; g.lineWidth = 2.5; g.stroke();
      g.lineWidth = 1; g.font = '12px system-ui,sans-serif'; g.fillStyle = '#888';
      g.fillText('Median ' + fmt(mc.final.p50) + ' in ' + mc.years + 'y · p10 ' +
        fmt(mc.final.p10) + ' · p90 ' + fmt(mc.final.p90), pad, 20);
      g.fillText('today ' + fmt(mc.startValue), pad, H - 10);
      g.fillText('+' + mc.years + ' years', W - 110, H - 10);
    }

    function render() {
      var val = portfolioValue(state.casks, state.market);
      var div = diversification(state.casks, state.market);
      var risk = val.count ? riskMetrics(state.casks, state.market, { paths: 120 }) : null;
      cardsEl.innerHTML =
        card('Portfolio value', fmt(val.total), val.count + ' casks · ' +
          Math.round(val.totalVolumeL) + ' L') +
        card('Cost basis', fmt(val.costBasis), 'what you paid') +
        card('Unrealised gain', fmt(val.unrealized), pct(val.unrealizedPct) + ' on cost') +
        card('Weighted age', val.weightedAge.toFixed(1) + 'y',
          'quality ' + val.weightedQuality.toFixed(0) + ' / 100') +
        card('Diversification', div.score + ' / 100', div.grade) +
        card('Risk', risk ? risk.riskScore + ' / 100' : '—',
          risk ? risk.grade + ' · vol ' + pct(risk.volatility, 0) : 'no casks yet');

      var html = '';
      if (div.warnings.length) {
        html += '<b>Concentration warnings</b><br>' + div.warnings.map(function (w) {
          return '⚠️ ' + esc(w);
        }).join('<br>') + '<br>';
      }
      html += div.recommendations.map(function (r) { return '💡 ' + esc(r); }).join('<br>');
      if (risk) {
        html += '<br>Median simulated drawdown ' + pct(risk.maxDrawdown) +
          ' · 95% VaR ' + pct(risk.var95) + ' · hype beta ' + risk.betaToHype.toFixed(2) +
          ' · chance of loss over 10y ' + pct(risk.probLoss, 0) + '.';
      }
      if (lastMc) {
        html += '<br><b>Monte Carlo:</b> median ' + fmt(lastMc.final.p50) + ' in ' +
          lastMc.years + 'y (CAGR ' + pct(lastMc.medianCagr) + '), p10 ' +
          fmt(lastMc.final.p10) + ', p90 ' + fmt(lastMc.final.p90) +
          ', loss probability ' + pct(lastMc.probLoss, 0) + '.';
      }
      if (lastBacktest) {
        var s = lastBacktest.strategies;
        html += '<br><b>Backtest (' + lastBacktest.years + 'y, ' +
          fmt(lastBacktest.startCash) + ' start):</b> buy-young/sell-mature ' +
          fmt(s.buyYoungSellMature.finalNetWorth) + ' · buy-mature/hold ' +
          fmt(s.buyMatureHold.finalNetWorth) + ' · cash ' + fmt(s.cash.finalNetWorth) +
          ' — winner: <b>' + esc(lastBacktest.winner) + '</b>. ' + esc(lastBacktest.note);
      }
      insightEl.innerHTML = html;

      if (!val.lines.length) {
        tableEl.innerHTML = '<p>No casks yet. Hunt casks in the IB modules, or seed a ' +
          'fictional demo portfolio above.</p>';
      } else {
        tableEl.innerHTML =
          '<table style="border-collapse:collapse;font-size:13px;width:100%">' +
          '<tr><th align="left">Cask</th><th align="left">Region</th><th>Age</th>' +
          '<th>Quality</th><th align="right">Value</th><th align="right">Gain</th>' +
          '<th align="right">Share</th><th></th></tr>' +
          val.lines.map(function (l) {
            return '<tr style="border-top:1px solid rgba(127,127,127,.25)">' +
              '<td>' + esc(l.id) + '<br><span style="opacity:.65">' + esc(l.source) +
              ' · ' + esc(l.caskType) + '</span></td>' +
              '<td>' + esc(l.region) + '</td><td align="center">' +
              l.ageYears.toFixed(0) + 'y</td><td align="center">' +
              l.quality.toFixed(0) + '</td><td align="right">' + fmt(l.value) +
              '</td><td align="right">' + fmt(l.gain) + ' (' + pct(l.gainPct, 0) +
              ')</td><td align="right">' + pct(l.share) + '</td>' +
              '<td><button data-sell="' + esc(l.id) + '">Sell</button></td></tr>';
          }).join('') + '</table>';
      }
      drawBands(lastMc);
    }

    function onClick(ev) {
      var sellId = ev.target && ev.target.getAttribute &&
        ev.target.getAttribute('data-sell');
      if (sellId) {
        var res = sellCask(ctx, sellId);
        if (!res.sold && ctx.log) ctx.log('Could not sell ' + sellId + ': ' + res.reason);
        render();
        return;
      }
      var act = ev.target && ev.target.getAttribute &&
        ev.target.getAttribute('data-act');
      if (!act) return;
      if (act === 'mc') {
        var years = clamp(parseInt(yearsEl.value, 10) || 10, 1, 40);
        lastMc = monteCarloPaths(state.casks, state.market,
          { years: years, paths: 300, seed: Math.floor((ctx.rng ? ctx.rng() : Math.random()) * 1e9) });
        if (ctx.log) ctx.log('📈 Monte Carlo: median ' + fmt(lastMc.final.p50) +
          ' in ' + years + 'y across ' + lastMc.pathCount + ' paths.');
      } else if (act === 'backtest') {
        lastBacktest = strategyBacktest({ years: 20,
          startCash: Math.max(50000, state.cash || 250000),
          seed: Math.floor((ctx.rng ? ctx.rng() : Math.random()) * 1e9) });
        if (ctx.log) ctx.log('🧪 Backtest winner: ' + lastBacktest.winner + '.');
      } else if (act === 'demo') {
        var demo = demoCasks(Math.floor((ctx.rng ? ctx.rng() : Math.random()) * 1e6));
        var cost = sum(demo.map(function (c) { return c.costBasis; }));
        if (typeof ctx.spend === 'function' && !ctx.spend(cost, 'Demo cask portfolio')) {
          render(); return;
        }
        state.casks = (state.casks || []).concat(demo);
        if (ctx.save) ctx.save();
        if (ctx.log) ctx.log('🛢️ Seeded ' + demo.length + ' fictional demo casks for ' +
          fmt(cost) + '.');
      }
      render();
    }

    el.addEventListener('click', onClick);
    render();

    return function cleanup() {
      el.removeEventListener('click', onClick);
      el.innerHTML = '';
    };
  }

  /* ---------------------------------------------------------------- *
   * Registration
   * ---------------------------------------------------------------- */

  var api = {
    portfolioValue: portfolioValue,
    monteCarloPaths: monteCarloPaths,
    riskMetrics: riskMetrics,
    diversification: diversification,
    sellCask: sellCask,
    strategyBacktest: strategyBacktest,
    ageBand: ageBand,
    shareTable: shareTable,
    maxDrawdownOf: maxDrawdownOf,
    demoCasks: demoCasks,
    AGE_BANDS: AGE_BANDS,
    SELL_FEE_RATE: SELL_FEE_RATE
  };

  var MOD = {
    id: 'portfolio',
    title: 'Cask Investment Portfolio',
    icon: '📈',
    group: 'Empire',
    desc: 'Warehouse valuation, Monte Carlo futures, concentration risk, ' +
      'diversification, selling, and a buy-young / sell-mature backtest.',
    mount: mount,
    api: api
  };

  if (typeof window !== 'undefined') {
    (window.DISTILLERY_MODULES = window.DISTILLERY_MODULES || []).push(MOD);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})();
