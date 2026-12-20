/*
 * WhiskyBoss Distillery + IB — Releases & Auctions (IB Brand)
 * ===========================================================
 * Launch bottled releases into the market: deterministic critic
 * scoring from the shared engine, a demand model feeding the
 * engine's release economics, revenue and reputation consequences,
 * then a secondary-market auction simulation that tracks how each
 * bottle's price evolves as collectors compete over the years.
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

  function asRng(seedOrRng, fallbackSeed) {
    if (typeof seedOrRng === 'function') return seedOrRng;
    if (typeof seedOrRng === 'number' && isFinite(seedOrRng)) {
      return E.mulberry32(seedOrRng >>> 0 || 1);
    }
    if (typeof seedOrRng === 'string' && seedOrRng.length) {
      return E.mulberry32(E.hashString(seedOrRng));
    }
    return E.mulberry32((fallbackSeed >>> 0) || 1007);
  }

  function releaseSeed(release) {
    return E.hashString(
      (release && release.name || 'release') + '|' +
      (release && release.year || '') + '|' +
      (release && release.caskId || ''));
  }

  /* ------------------------------------------------------------------ *
   * Critics. The headline score is the engine's criticScore with a
   * rng seeded by the release identity, so the same release always
   * earns the same score. A three-critic panel adds texture: each
   * critic weights quality, presentation and value differently.
   * ------------------------------------------------------------------ */

  var CRITICS = [
    { name: 'The Ledger Review', focus: 'value', blurb: 'Scores the liquid against the price tag.' },
    { name: 'Cask & Quill', focus: 'quality', blurb: 'Pure palate; presentation barely registers.' },
    { name: 'The Shelf Watcher', focus: 'presentation', blurb: 'Judges how a bottle fights for attention.' }
  ];

  function criticScore(release) {
    return E.criticScore(release, E.mulberry32(releaseSeed(release)));
  }

  function criticPanel(release) {
    var base = E.scoreProfile(release.profile || {}, release.quality);
    var presentation = clamp(
      release.presentation == null ? 0.6 : release.presentation, 0, 1);
    var value = clamp(1.15 - (release.bottlePrice || 120) / 900, 0.55, 1.1);
    return CRITICS.map(function (critic, i) {
      var rng = E.mulberry32(releaseSeed(release) + i * 7919);
      var weights = critic.focus === 'quality'
        ? { base: 0.92, pres: 4, value: 0.3 }
        : critic.focus === 'presentation'
          ? { base: 0.62, pres: 26, value: 0.7 }
          : { base: 0.74, pres: 8, value: 1.35 };
      var score = clamp(Math.round(
        base * weights.base + presentation * weights.pres * value +
        (rng() - 0.5) * 5), 40, 100);
      return {
        critic: critic.name,
        focus: critic.focus,
        blurb: critic.blurb,
        score: score,
        verdict: verdictFor(score)
      };
    });
  }

  function verdictFor(score) {
    if (score >= 92) return 'Instant classic — buy two, drink one.';
    if (score >= 86) return 'Outstanding single cask.';
    if (score >= 79) return 'Excellent; a credit to the bottler.';
    if (score >= 71) return 'Very good, fairly priced.';
    if (score >= 63) return 'Decent, if unremarkable.';
    if (score >= 55) return 'Flawed or overpriced — choose carefully.';
    return 'A misfire. The cask deserved better.';
  }

  /* ------------------------------------------------------------------ *
   * Demand model: fraction of the outturn the market absorbs at
   * launch (0..1.6; >1 means a waiting list). Critic score leads,
   * then value-for-money against age/quality expectations, scarcity,
   * presentation, reputation and market hype.
   * ------------------------------------------------------------------ */

  function expectedPrice(release) {
    var age = clamp(release.ageYears || 0, 0, 60);
    var quality = clamp(release.quality || 65, 1, 100);
    return 38 + age * 6.5 + Math.max(0, quality - 60) * 2.6 +
      Math.max(0, age - 20) * 9;
  }

  function demandModel(release, market, reputation) {
    market = market || {};
    var hype = clamp(market.hype == null ? 1 : market.hype, 0.4, 3);
    var rep = clamp(reputation == null ? 50 : reputation, 0, 100);
    var score = release.criticScore != null
      ? release.criticScore : criticScore(release);
    var price = clamp(release.bottlePrice || 120, 5, 50000);
    var valueRatio = expectedPrice(release) / price; // >1 = bargain
    var bottles = Math.max(1, release.bottles || 200);
    var scarcity = clamp(1.25 - Math.log10(bottles) * 0.22, 0.55, 1.2);
    var presentation = clamp(
      release.presentation == null ? 0.6 : release.presentation, 0, 1);

    var demand =
      0.18 +
      clamp((score - 55) / 55, -0.3, 0.75) +          // critics
      clamp((valueRatio - 1) * 0.55, -0.45, 0.5) +    // value
      (scarcity - 0.85) * 0.5 +                        // scarcity
      (presentation - 0.6) * 0.35 +                    // shelf appeal
      (rep - 50) / 260 +                               // brand trust
      (hype - 1) * 0.22;                               // market mood
    return round3(clamp(demand, 0, 1.6));
  }

  function demandBreakdown(release, market, reputation) {
    var score = release.criticScore != null
      ? release.criticScore : criticScore(release);
    var price = clamp(release.bottlePrice || 120, 5, 50000);
    return {
      demand: demandModel(release, market, reputation),
      criticScore: score,
      expectedPrice: Math.round(expectedPrice(release)),
      valueRatio: round2(expectedPrice(release) / price),
      scarcity: round2(clamp(
        1.25 - Math.log10(Math.max(1, release.bottles || 200)) * 0.22, 0.55, 1.2)),
      hype: clamp((market && market.hype) == null ? 1 : market.hype, 0.4, 3)
    };
  }

  /* ------------------------------------------------------------------ *
   * Reputation consequence of a launch: critics and sell-through
   * move the brand; a flop at a greedy price hurts most.
   * ------------------------------------------------------------------ */

  function reputationDelta(release, score, sellThrough) {
    var s = score == null ? criticScore(release) : score;
    var st = clamp(sellThrough == null ? 0.7 : sellThrough, 0, 1);
    var price = clamp(release.bottlePrice || 120, 5, 50000);
    var greed = clamp(price / Math.max(1, expectedPrice(release)) - 1, -0.6, 1.6);
    var delta =
      (s - 72) / 9 +
      (st - 0.65) * 3.2 -
      Math.max(0, greed) * 1.1 +
      (st >= 0.98 && s >= 85 ? 1.2 : 0); // sold-out classic bonus
    return round2(clamp(delta, -5, 6));
  }

  /* ------------------------------------------------------------------ *
   * Launch a release. Pure: returns the enriched release plus the
   * economics; the UI applies earn()/addReputation() and stores the
   * enriched copy back into ctx.state.releases.
   * ------------------------------------------------------------------ */

  function launchRelease(release, opts) {
    opts = opts || {};
    if (!release) throw new Error('launchRelease needs a release');
    var market = opts.market || { hype: 1, sherryShortage: 0.3 };
    var reputation = opts.reputation == null ? 50 : opts.reputation;
    var year = Math.floor(opts.year || release.year || 2026);

    var enriched = {};
    Object.keys(release).forEach(function (k) { enriched[k] = release[k]; });
    enriched.profile = E.cloneProfile(release.profile || {});
    enriched.criticScore = criticScore(release);
    enriched.criticPanel = criticPanel(release);
    enriched.demand = demandModel(enriched, market, reputation);

    var econ = E.releaseEconomics({
      bottles: enriched.bottles,
      bottlePrice: enriched.bottlePrice,
      demand: enriched.demand,
      caskCost: enriched.caskCost || 0,
      unitCost: enriched.unitCost || 14,
      fixedCost: enriched.fixedCost == null ? 2500 : enriched.fixedCost
    });

    enriched.sold = econ.sold;
    enriched.sellThrough = round3(econ.sellThrough);
    enriched.revenue = econ.revenue;
    enriched.profit = econ.profit;
    enriched.launchedYear = year;
    enriched.status = econ.sellThrough >= 0.98 ? 'sold-out'
      : econ.sellThrough >= 0.5 ? 'launched' : 'slow';
    enriched.reputationDelta = reputationDelta(
      enriched, enriched.criticScore, econ.sellThrough);
    enriched.waitingList = Math.max(0,
      Math.round(enriched.bottles * Math.max(0, enriched.demand - 1)));

    return {
      release: enriched,
      criticScore: enriched.criticScore,
      criticPanel: enriched.criticPanel,
      demand: enriched.demand,
      sold: econ.sold,
      bottles: econ.bottles,
      sellThrough: econ.sellThrough,
      revenue: econ.revenue,
      cost: econ.cost,
      profit: econ.profit,
      reputationDelta: enriched.reputationDelta,
      waitingList: enriched.waitingList,
      verdict: verdictFor(enriched.criticScore),
      notes: E.tastingNotes(enriched.profile).slice(0, 5)
    };
  }

  /* ------------------------------------------------------------------ *
   * Secondary market: auction price path over years. Bottles that
   * sold out with high scores appreciate as the remaining stock is
   * drunk; slow sellers drift down toward a floor. Deterministic
   * per release unless an rng is supplied. Prices never negative.
   * ------------------------------------------------------------------ */

  function auctionPath(release, years, market, seedOrRng) {
    market = market || {};
    var n = clamp(Math.floor(years == null ? 10 : years), 0, 40);
    var rng = asRng(seedOrRng, releaseSeed(release) ^ 0xA0C710);
    var score = release.criticScore != null
      ? release.criticScore : criticScore(release);
    var sellThrough = release.sellThrough == null
      ? clamp(demandModel(release, market, 50), 0, 1)
      : clamp(release.sellThrough, 0, 1);
    var hype = clamp(market.hype == null ? 1 : market.hype, 0.4, 3);
    var retail = Math.max(5, release.bottlePrice || 120);

    // Opening secondary premium: sold-out + acclaimed = instant flip.
    var premium = clamp(
      0.92 + (score - 72) / 90 + (sellThrough - 0.7) * 0.55 +
      (hype - 1) * 0.12, 0.45, 2.4);
    var price = retail * premium;

    // Annual drift: quality and depletion push up, hype mean-reverts.
    var baseDrift = clamp(
      (score - 74) / 260 + (sellThrough - 0.75) * 0.09 +
      Math.max(0, (release.ageYears || 0) - 18) / 900, -0.09, 0.16);
    var remaining = clamp(1 - sellThrough * 0.35, 0.2, 1);

    var path = [];
    for (var y = 0; y <= n; y++) {
      var collectorDemand = round3(clamp(
        0.25 + (score - 60) / 90 + (1 - remaining) * 0.45 +
        (hype - 1) * 0.15, 0, 1.6));
      path.push({
        yearOffset: y,
        year: (release.launchedYear || release.year || 2026) + y,
        price: Math.max(1, Math.round(price)),
        index: round2(price / retail * 100),
        collectorDemand: collectorDemand,
        remainingFraction: round3(remaining),
        lotsPerYear: Math.max(0, Math.round(
          (release.bottles || 200) * remaining * (0.02 + collectorDemand * 0.05)))
      });
      // Step to next year: drift + depletion scarcity + noise, with
      // occasional auction-room spikes for acclaimed bottles.
      var depletion = (1 - remaining) * 0.035;
      var noise = (rng() - 0.48) * 0.11;
      var spike = (score >= 88 && rng() < 0.14) ? 0.1 + rng() * 0.18 : 0;
      var crash = rng() < 0.05 ? -(0.08 + rng() * 0.1) : 0;
      price = Math.max(retail * 0.22,
        price * (1 + baseDrift + depletion + noise + spike + crash));
      remaining = clamp(remaining * (1 - 0.05 - collectorDemand * 0.05), 0.02, 1);
      hype = clamp(hype + (1 - hype) * 0.12 + (rng() - 0.5) * 0.08, 0.4, 3);
    }
    return path;
  }

  function auctionStats(path) {
    if (!path || !path.length) {
      return { start: 0, end: 0, peak: 0, peakYearOffset: 0, totalReturnPct: 0, cagrPct: 0 };
    }
    var start = path[0].price;
    var end = path[path.length - 1].price;
    var peak = path[0];
    path.forEach(function (p) { if (p.price > peak.price) peak = p; });
    var years = Math.max(1, path.length - 1);
    return {
      start: start,
      end: end,
      peak: peak.price,
      peakYearOffset: peak.yearOffset,
      totalReturnPct: round2((end / Math.max(1, start) - 1) * 100),
      cagrPct: round2((Math.pow(end / Math.max(1, start), 1 / years) - 1) * 100)
    };
  }

  /* ------------------------------------------------------------------ *
   * Collector index across the whole release catalogue: a weighted
   * gauge of secondary-market heat for the brand.
   * ------------------------------------------------------------------ */

  function collectorIndex(releases, market, currentYear) {
    var rel = (releases || []).filter(function (r) { return r && r.bottles; });
    if (!rel.length) {
      return {
        index: 100, releaseCount: 0, avgCritic: 0, totalRetailValue: 0,
        totalSecondaryValue: 0, hottest: null, heat: 'cold'
      };
    }
    var year = currentYear || 2026;
    var weightedIndex = 0, weightSum = 0, criticSum = 0;
    var retailValue = 0, secondaryValue = 0, hottest = null;
    rel.forEach(function (r) {
      var age = clamp(year - (r.launchedYear || r.year || year), 0, 40);
      var path = auctionPath(r, age, market);
      var now = path[path.length - 1];
      var weight = Math.max(1, r.bottles);
      weightedIndex += now.index * weight;
      weightSum += weight;
      criticSum += (r.criticScore != null ? r.criticScore : criticScore(r));
      retailValue += (r.bottlePrice || 0) * r.bottles;
      secondaryValue += now.price * r.bottles * now.remainingFraction;
      if (!hottest || now.index > hottest.index) {
        hottest = { name: r.name, index: now.index, price: now.price };
      }
    });
    var index = round2(weightedIndex / Math.max(1, weightSum));
    return {
      index: index,
      releaseCount: rel.length,
      avgCritic: round2(criticSum / rel.length),
      totalRetailValue: Math.round(retailValue),
      totalSecondaryValue: Math.round(secondaryValue),
      hottest: hottest,
      heat: index >= 180 ? 'frenzied'
        : index >= 135 ? 'hot'
        : index >= 108 ? 'warm'
        : index >= 92 ? 'steady'
        : 'cold'
    };
  }

  /* ------------------------------------------------------------------ *
   * A readable report card for one release.
   * ------------------------------------------------------------------ */

  function releaseReport(release, market, reputation) {
    var score = release.criticScore != null
      ? release.criticScore : criticScore(release);
    var demand = release.demand != null
      ? release.demand : demandModel(release, market, reputation);
    var path = auctionPath(release, 10, market);
    var stats = auctionStats(path);
    var notes = E.tastingNotes(release.profile || {}).slice(0, 4)
      .map(function (n) { return n.note; });
    var grade = score >= 88 ? 'A'
      : score >= 80 ? 'B'
      : score >= 71 ? 'C'
      : score >= 62 ? 'D' : 'E';
    var lines = [
      release.name + ' — ' + (release.ageYears || 0) + ' Year Old, ' +
        Number(release.abv || 46).toFixed(1) + '% ABV, ' +
        (release.bottles || 0) + ' bottles at £' + (release.bottlePrice || 0) + '.',
      'Critic score ' + score + '/100 (grade ' + grade + '): ' + verdictFor(score),
      'Tasting notes: ' + (notes.join(', ') || 'quiet on the nose') + '.',
      'Launch demand ' + Math.round(demand * 100) + '% of outturn' +
        (release.sold != null
          ? '; sold ' + release.sold + ' bottles for £' +
            Math.round(release.revenue || 0).toLocaleString('en-GB') + '.'
          : ' (not yet launched).'),
      'Secondary market: £' + stats.start + ' at launch, £' + stats.end +
        ' after 10 years (' + (stats.totalReturnPct >= 0 ? '+' : '') +
        stats.totalReturnPct + '%), peak £' + stats.peak +
        ' in year +' + stats.peakYearOffset + '.'
    ];
    return {
      name: release.name,
      grade: grade,
      criticScore: score,
      demand: demand,
      verdict: verdictFor(score),
      notes: notes,
      auction: stats,
      lines: lines,
      text: lines.join('\n')
    };
  }

  var api = {
    launchRelease: launchRelease,
    demandModel: demandModel,
    auctionPath: auctionPath,
    collectorIndex: collectorIndex,
    reputationDelta: reputationDelta,
    releaseReport: releaseReport,
    criticScore: criticScore,
    criticPanel: criticPanel,
    demandBreakdown: demandBreakdown,
    expectedPrice: expectedPrice,
    auctionStats: auctionStats,
    verdictFor: verdictFor,
    CRITICS: CRITICS.map(function (c) { return c.name; })
  };

  /* ------------------------------------------------------------------ *
   * UI
   * ------------------------------------------------------------------ */

  function demoRelease() {
    var wash = E.ferment({ barley: 'Golden Promise-style', yeast: 'Fruity ester bomb', tempC: 26, days: 4, peatPpm: 6 });
    var spirit = E.distill(wash, { reflux: 0.55, cutStart: 0.18, cutEnd: 0.72 });
    var aged = E.ageCask(spirit, { cask: 'First-fill sherry butt', years: 14 });
    return {
      id: 'demo-release', name: 'WhiskyBoss IB Achavann 14 Year Old (sample)',
      caskId: 'demo-cask', source: 'Achavann', region: 'Speyside-style',
      caskType: 'First-fill sherry butt', ageYears: 14, abv: 46,
      bottles: 320, bottleMl: 700, bottlePrice: 145, profile: aged.profile,
      quality: Math.round(aged.quality), presentation: 0.78, year: 2026,
      unitCost: 19, caskCost: 30000, fixedCost: 2400, status: 'bottled', sold: 0,
      demo: true
    };
  }

  function mount(el, ctx) {
    var destroyed = false;
    var selectedId = null;
    var auctionYears = 12;

    el.innerHTML =
      '<div data-role="index"></div>' +
      '<div data-role="table" style="overflow-x:auto;margin-top:10px"></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start;margin-top:12px">' +
        '<div style="min-width:300px;flex:1"><div data-role="detail"></div></div>' +
        '<div style="min-width:320px;flex:1">' +
          '<label>Auction horizon <span data-role="yearsLabel"></span><br>' +
          '<input data-role="years" type="range" min="1" max="30" step="1" value="12" style="width:100%"></label>' +
          '<canvas data-role="chart" width="560" height="280" style="width:100%"></canvas>' +
          '<div data-role="auctionOut" style="color:var(--mut)"></div>' +
          '<button data-act="advance">📅 Advance one year</button>' +
        '</div>' +
      '</div>';

    var q = function (sel) { return el.querySelector(sel); };

    function releases() {
      var rel = ctx.state.releases || [];
      return rel.length ? rel : [demoRelease()];
    }

    function selected() {
      var rel = releases();
      var found = rel.filter(function (r) { return r.id === selectedId; })[0];
      return found || rel[rel.length - 1];
    }

    function renderIndex() {
      var real = ctx.state.releases || [];
      var idx = collectorIndex(real, ctx.state.market, ctx.state.year);
      q('[data-role="index"]').innerHTML =
        '<strong>Collector index ' + idx.index + '</strong> (' + esc(idx.heat) +
        ') · ' + idx.releaseCount + ' releases · avg critic ' +
        (idx.avgCritic || '—') + ' · retail value ' +
        ctx.money(idx.totalRetailValue) + ' · est. secondary value ' +
        ctx.money(idx.totalSecondaryValue) +
        (idx.hottest ? ' · hottest: ' + esc(idx.hottest.name) +
          ' (index ' + idx.hottest.index + ')' : '') +
        '<br><span style="color:var(--mut)">Market hype ×' +
        (ctx.state.market.hype || 1).toFixed(2) + ' · reputation ' +
        Math.round(ctx.state.reputation) + '/100 · year ' + ctx.state.year + '</span>';
    }

    function renderTable() {
      var rel = releases();
      var sel = selected();
      q('[data-role="table"]').innerHTML =
        '<table style="width:100%"><thead><tr><th>Release</th><th>Age</th>' +
        '<th>Bottles</th><th>Price</th><th>Critic</th><th>Status</th><th>Sold</th>' +
        '<th></th></tr></thead><tbody>' +
        rel.map(function (r) {
          var score = r.criticScore != null ? r.criticScore : criticScore(r);
          return '<tr' + (sel && sel.id === r.id
            ? ' style="background:rgba(232,163,61,.12)"' : '') + '>' +
            '<td><strong>' + esc(r.name) + '</strong></td>' +
            '<td>' + (r.ageYears || 0) + 'y</td><td>' + r.bottles + '</td>' +
            '<td>' + ctx.money(r.bottlePrice) + '</td><td>' + score + '</td>' +
            '<td>' + esc(r.status || 'bottled') + '</td>' +
            '<td>' + (r.sold || 0) + '</td>' +
            '<td><button data-pick="' + esc(r.id) + '">View</button></td></tr>';
        }).join('') + '</tbody></table>' +
        ((ctx.state.releases || []).length ? ''
          : '<p style="color:var(--mut)">Sample release shown — bottle a cask ' +
            'in the Bottling Hall to launch for real.</p>');
      q('[data-role="table"]').querySelectorAll('[data-pick]').forEach(function (b) {
        b.addEventListener('click', function () {
          selectedId = b.getAttribute('data-pick');
          render();
        });
      });
    }

    function renderDetail() {
      var r = selected();
      if (!r) {
        q('[data-role="detail"]').innerHTML = '<p>No releases yet.</p>';
        return;
      }
      var report = releaseReport(r, ctx.state.market, ctx.state.reputation);
      var panel = criticPanel(r);
      var breakdown = demandBreakdown(r, ctx.state.market, ctx.state.reputation);
      var launched = r.status && r.status !== 'bottled';
      q('[data-role="detail"]').innerHTML =
        '<h3 style="margin:0 0 6px">' + esc(r.name) + '</h3>' +
        report.lines.map(function (line) {
          return '<p style="margin:4px 0">' + esc(line) + '</p>';
        }).join('') +
        '<table style="width:100%;margin-top:8px">' +
        panel.map(function (c) {
          return '<tr><td>' + esc(c.critic) + '<br><small style="color:var(--mut)">' +
            esc(c.blurb) + '</small></td><td><strong>' + c.score +
            '</strong></td><td>' + esc(c.verdict) + '</td></tr>';
        }).join('') + '</table>' +
        '<p style="color:var(--mut)">Demand drivers: expected price ' +
          ctx.money(breakdown.expectedPrice) + ' vs shelf ' +
          ctx.money(r.bottlePrice) + ' (value ×' + breakdown.valueRatio +
          '), scarcity ×' + breakdown.scarcity + ', hype ×' +
          breakdown.hype.toFixed(2) + ' → demand ' +
          Math.round(breakdown.demand * 100) + '% of outturn.</p>' +
        (r.demo
          ? '<button disabled>🚀 Sample only — bottle a cask first</button>'
          : launched
            ? '<button disabled>🚀 Launched in ' + (r.launchedYear || r.year) +
              ' — sold ' + (r.sold || 0) + '/' + r.bottles + '</button>'
            : '<button data-act="launch" style="font-size:16px">🚀 Launch release</button>');

      var launchBtn = q('[data-role="detail"] [data-act="launch"]');
      if (launchBtn) {
        launchBtn.addEventListener('click', function () {
          var result = launchRelease(r, {
            market: ctx.state.market,
            reputation: ctx.state.reputation,
            year: ctx.state.year
          });
          var idx = ctx.state.releases.findIndex(function (x) { return x.id === r.id; });
          if (idx >= 0) ctx.state.releases[idx] = result.release;
          selectedId = result.release.id;
          ctx.earn(result.revenue, 'Release sales: ' + r.name);
          ctx.addReputation(result.reputationDelta,
            r.name + ' scored ' + result.criticScore + ', sold ' +
            result.sold + '/' + result.bottles);
          ctx.log('🚀 Launched "' + r.name + '" — critic ' + result.criticScore +
            '/100, sold ' + result.sold + '/' + result.bottles + ' for ' +
            ctx.money(result.revenue) + ' (profit ' + ctx.money(result.profit) +
            ')' + (result.waitingList
              ? ', waiting list ' + result.waitingList : '') + '.');
          ctx.save();
          render();
        });
      }
    }

    function drawChart() {
      var r = selected();
      var cv = q('[data-role="chart"]');
      var g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      if (!r) return;
      var path = auctionPath(r, auctionYears, ctx.state.market);
      var stats = auctionStats(path);
      q('[data-role="yearsLabel"]').textContent = auctionYears + ' years';
      q('[data-role="auctionOut"]').innerHTML =
        'Secondary price: ' + ctx.money(stats.start) + ' → ' +
        ctx.money(stats.end) + ' over ' + auctionYears + 'y (' +
        (stats.totalReturnPct >= 0 ? '+' : '') + stats.totalReturnPct +
        '%, CAGR ' + stats.cagrPct + '%/yr), peak ' + ctx.money(stats.peak) +
        ' at year +' + stats.peakYearOffset + '.';

      var padL = 58, padR = 14, padT = 26, padB = 30;
      var w = cv.width - padL - padR, h = cv.height - padT - padB;
      var maxPrice = Math.max.apply(null, path.map(function (p) { return p.price; })
        .concat([r.bottlePrice || 1])) * 1.12;
      var minPrice = 0;
      function X(i) { return padL + w * (path.length <= 1 ? 0 : i / (path.length - 1)); }
      function Y(v) { return padT + h * (1 - (v - minPrice) / (maxPrice - minPrice)); }

      g.fillStyle = '#f7ead2'; g.font = '13px Georgia';
      g.fillText('Auction price path — ' + r.name, padL, 16);
      g.strokeStyle = '#5a3d1e'; g.lineWidth = 1;
      for (var i = 0; i <= 4; i++) {
        var v = minPrice + (maxPrice - minPrice) * i / 4;
        g.beginPath(); g.moveTo(padL, Y(v)); g.lineTo(padL + w, Y(v)); g.stroke();
        g.fillStyle = '#c9ab7c';
        g.fillText('£' + Math.round(v), 6, Y(v) + 4);
      }
      // Retail price reference line.
      g.strokeStyle = '#8fd0a8'; g.setLineDash([5, 4]);
      g.beginPath();
      g.moveTo(padL, Y(r.bottlePrice || 0));
      g.lineTo(padL + w, Y(r.bottlePrice || 0));
      g.stroke(); g.setLineDash([]);
      g.fillStyle = '#8fd0a8';
      g.fillText('retail', padL + w - 38, Y(r.bottlePrice || 0) - 5);
      // Price path.
      g.strokeStyle = '#e8a33d'; g.lineWidth = 2.5;
      g.beginPath();
      path.forEach(function (p, i) {
        if (i === 0) g.moveTo(X(i), Y(p.price)); else g.lineTo(X(i), Y(p.price));
      });
      g.stroke();
      g.fillStyle = '#e8a33d';
      path.forEach(function (p, i) {
        g.beginPath(); g.arc(X(i), Y(p.price), 3, 0, Math.PI * 2); g.fill();
      });
      g.fillStyle = '#c9ab7c';
      g.fillText(String(path[0].year), padL, cv.height - 8);
      var lastYear = String(path[path.length - 1].year);
      g.fillText(lastYear, padL + w - g.measureText(lastYear).width, cv.height - 8);
    }

    function render() {
      renderIndex();
      renderTable();
      renderDetail();
      drawChart();
    }

    q('[data-role="years"]').addEventListener('input', function () {
      auctionYears = Number(q('[data-role="years"]').value);
      drawChart();
    });
    q('[data-act="advance"]').addEventListener('click', function () {
      ctx.advanceYears(1);
      render();
    });

    render();

    return function cleanup() {
      if (destroyed) return;
      destroyed = true;
      el.innerHTML = '';
    };
  }

  var MOD = {
    id: 'releases-auctions',
    title: 'Releases & Auctions',
    icon: '🔨',
    group: 'IB Brand',
    desc: 'Launch releases to critics and the market, bank the revenue, ' +
      'then watch collectors fight over bottles at auction for years.',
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
