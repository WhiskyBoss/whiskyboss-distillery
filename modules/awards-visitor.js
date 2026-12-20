/*
 * WhiskyBoss Distillery + IB — Awards & Visitor Centre (World)
 * ============================================================
 * Competition judging for releases and casks (deterministic seeded
 * panel), medal thresholds, award impact on reputation, and a visitor
 * centre simulator: tours, ticket pricing, footfall and shop sales.
 * Pure logic lives in `api`; DOM only inside mount().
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
    var f = Math.pow(10, places == null ? 2 : places);
    return Math.round(v * f) / f;
  }
  function money(v) { return '£' + Math.round(v).toLocaleString('en-GB'); }

  /* ------------------------------------------------------------------ *
   * Competitions and medals
   * ------------------------------------------------------------------ */

  var COMPETITIONS = [
    { id: 'boss-cup', name: 'The Boss Cup', entryFee: 350, prestige: 1.2,
      desc: 'Our fictional flagship contest; blind tasting, five judges.' },
    { id: 'cask-masters', name: 'Cask Masters Trophy', entryFee: 600, prestige: 1.5,
      desc: 'Single-cask only. Brutal panel, glorious stickers.' },
    { id: 'new-make-awards', name: 'New Make & Young Spirit Awards', entryFee: 180, prestige: 0.7,
      desc: 'Rewards distilling craft before the wood takes over.' },
    { id: 'ib-showcase', name: 'Independent Bottlers Showcase', entryFee: 450, prestige: 1.1,
      desc: 'Judged on cask selection and presentation as much as spirit.' }
  ];

  var MEDALS = [
    { medal: 'Double Gold', min: 95, reputation: 6, demandBoost: 0.22 },
    { medal: 'Gold', min: 90, reputation: 4, demandBoost: 0.15 },
    { medal: 'Silver', min: 84, reputation: 2.2, demandBoost: 0.08 },
    { medal: 'Bronze', min: 78, reputation: 1, demandBoost: 0.04 },
    { medal: 'Commended', min: 70, reputation: 0.4, demandBoost: 0.015 },
    { medal: 'No medal', min: 0, reputation: 0, demandBoost: 0 }
  ];

  function medalThresholds() {
    return MEDALS.map(function (m) {
      return { medal: m.medal, min: m.min, reputation: m.reputation,
        demandBoost: m.demandBoost };
    });
  }

  function medalForScore(score) {
    var s = clamp(score, 0, 100);
    for (var i = 0; i < MEDALS.length; i++) {
      if (s >= MEDALS[i].min) return MEDALS[i].medal;
    }
    return 'No medal';
  }

  function competitionById(id) {
    for (var i = 0; i < COMPETITIONS.length; i++) {
      if (COMPETITIONS[i].id === id) return COMPETITIONS[i];
    }
    return COMPETITIONS[0];
  }

  /* ------------------------------------------------------------------ *
   * api: judgeEntry
   *
   * A seeded panel of judges scores an entry {name, profile, quality,
   * bottlePrice, presentation, ageYears}. Each judge has a palate
   * bias (peat lover, fruit hunter, oak sceptic...) applied to the
   * profile, plus small seeded noise. Same entry + same seed always
   * produces the same result; higher quality scores higher.
   * ------------------------------------------------------------------ */

  var JUDGES = [
    { name: 'Judge Peat', bias: { phenol: 3.2, sulfur: 1.2, ester: -0.8 } },
    { name: 'Judge Orchard', bias: { ester: 3.0, acid: 1.0, tannin: -1.6 } },
    { name: 'Judge Oak', bias: { vanillin: 2.2, lactone: 1.8, tannin: 1.2 } },
    { name: 'Judge Balance', bias: { sulfur: -3.4, aldehyde: -2.6, alcoholHeat: -1.8 } },
    { name: 'Judge Sweet', bias: { sugarSweet: 2.4, lactone: 1.4, acid: -1.2 } },
    { name: 'Judge Funk', bias: { sulfur: 2.0, aldehyde: 0.8, ester: 1.0 } },
    { name: 'Judge Classic', bias: { ester: 1.2, vanillin: 1.2, phenol: 0.8 } }
  ];

  function judgeEntry(entry, opts) {
    entry = entry || {};
    opts = opts || {};
    var comp = competitionById(opts.competition || entry.competition);
    var profile = entry.profile || E.zeroProfile();
    var quality = clamp(entry.quality == null ? 70 : entry.quality, 1, 100);
    var seed = opts.seed == null
      ? E.hashString((entry.name || 'entry') + '|' + comp.id)
      : opts.seed;
    var rng = E.mulberry32(seed);
    var panelSize = Math.max(1, Math.min(JUDGES.length,
      Math.floor(opts.judges == null ? 5 : opts.judges)));
    var base = E.scoreProfile(profile, quality);
    var presentation = clamp(entry.presentation == null ? 0.6 : entry.presentation, 0, 1);
    var ageBonus = clamp(Math.log(1 + (entry.ageYears || 0)) * 0.9, 0, 3.2);
    var valuePenalty = clamp(((entry.bottlePrice || 120) - 260) / 260, 0, 3.5);
    var judgeScores = [];
    for (var i = 0; i < panelSize; i++) {
      var judge = JUDGES[i % JUDGES.length];
      var biasScore = 0;
      Object.keys(judge.bias).forEach(function (c) {
        biasScore += judge.bias[c] * clamp((profile[c] || 0) - 0.45, -0.6, 1.1);
      });
      var noise = (rng() - 0.5) * 3.2;
      var score = clamp(base * 0.86 + presentation * 7 + ageBonus -
        valuePenalty + biasScore + noise, 40, 100);
      judgeScores.push({ judge: judge.name, score: round(score, 1) });
    }
    var sorted = judgeScores.map(function (j) { return j.score; })
      .sort(function (a, b) { return a - b; });
    /* Trimmed mean: drop high and low when the panel is big enough. */
    var trimmed = sorted.length >= 5 ? sorted.slice(1, -1) : sorted;
    var mean = trimmed.reduce(function (s, v) { return s + v; }, 0) / trimmed.length;
    var score = Math.round(clamp(mean, 40, 100));
    var medal = medalForScore(score);
    var notes = E.tastingNotes(profile);
    var feedback = [];
    if ((profile.sulfur || 0) > 0.4) feedback.push('Sulfur funk divided the panel.');
    if ((profile.tannin || 0) > 1.1) feedback.push('Oak dominance cost marks with fruit judges.');
    if ((profile.ester || 0) > 0.85) feedback.push('Fruit expression praised across the panel.');
    if ((profile.phenol || 0) > 0.9) feedback.push('Peat intensity: glorious or excessive, depending on the judge.');
    if (presentation < 0.4) feedback.push('Presentation let the spirit down.');
    if (!feedback.length) feedback.push('A composed, well-made entry with no obvious faults.');
    return {
      name: entry.name || 'Unnamed entry',
      competition: comp.name, competitionId: comp.id, entryFee: comp.entryFee,
      score: score, medal: medal, judgeScores: judgeScores,
      panelMean: round(mean, 2),
      spread: round(sorted[sorted.length - 1] - sorted[0], 1),
      notes: notes.slice(0, 5).map(function (n) { return n.note; }),
      feedback: feedback,
      sticker: medal === 'No medal' ? 'No sticker this year — enter again after another year in cask.'
        : medal + ' sticker approved for the label.'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: awardImpact
   *
   * Accepts a medal name, an award object, or an array of awards
   * ({medal, competitionId|prestige}). Returns reputation delta,
   * demand/footfall boosts and a brand-value multiplier. Arrays use
   * diminishing returns so the tenth bronze matters less than the
   * first gold.
   * ------------------------------------------------------------------ */

  function singleAwardImpact(medal, prestige) {
    var row = MEDALS.filter(function (m) { return m.medal === medal; })[0] ||
      MEDALS[MEDALS.length - 1];
    var p = clamp(prestige == null ? 1 : prestige, 0.3, 2.5);
    return {
      reputationDelta: row.reputation * p,
      demandBoost: row.demandBoost * p,
      footfallBoost: row.demandBoost * 0.8 * p
    };
  }

  function awardImpact(awards, opts) {
    opts = opts || {};
    var list;
    if (Array.isArray(awards)) list = awards;
    else if (typeof awards === 'string') list = [{ medal: awards }];
    else if (awards && typeof awards === 'object') list = [awards];
    else list = [];
    var rep = 0, demand = 0, footfall = 0;
    list.forEach(function (a, i) {
      var prestige = a.prestige != null ? a.prestige
        : a.competitionId ? competitionById(a.competitionId).prestige : 1;
      var one = singleAwardImpact(a.medal, prestige);
      var decay = 1 / (1 + i * 0.35);
      rep += one.reputationDelta * decay;
      demand += one.demandBoost * decay;
      footfall += one.footfallBoost * decay;
    });
    return {
      awards: list.length,
      reputationDelta: round(rep, 2),
      demandBoost: round(demand, 4),
      footfallBoost: round(footfall, 4),
      brandValueMultiplier: round(1 + rep / 220, 4),
      summary: list.length === 0 ? 'No awards yet — the trophy cabinet echoes.'
        : list.length + ' award(s): reputation +' + round(rep, 1) +
          ', demand +' + Math.round(demand * 100) + '%, footfall +' +
          Math.round(footfall * 100) + '%.'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: footfallModel
   *
   * Daily visitor-centre footfall from reputation, awards, ticket
   * price, season and marketing spend. Monotonic up in reputation /
   * awards / marketing, down in ticket price. Always non-negative.
   * ------------------------------------------------------------------ */

  var SEASONS = { spring: 0.9, summer: 1.35, autumn: 1.0, winter: 0.62, festival: 1.8 };

  function footfallModel(opts) {
    opts = opts || {};
    var reputation = clamp(opts.reputation == null ? 50 : opts.reputation, 0, 100);
    var awards = clamp(opts.awards == null ? 0 : opts.awards, 0, 60);
    var ticketPrice = clamp(opts.ticketPrice == null ? 18 : opts.ticketPrice, 0, 250);
    var marketing = clamp(opts.marketing == null ? 0 : opts.marketing, 0, 200000);
    var season = SEASONS[opts.season] || 1;
    var capacity = clamp(opts.capacityPerDay == null ? 420 : opts.capacityPerDay, 10, 5000);
    var base = 26 + reputation * 1.55;
    var awardFactor = 1 + Math.min(0.65, awards * 0.045);
    var priceFactor = clamp(Math.pow(18 / Math.max(4, ticketPrice), 0.72), 0.18, 2.1);
    var marketingFactor = 1 + Math.min(0.8, Math.log(1 + marketing / 4000) * 0.22);
    var daily = clamp(base * awardFactor * priceFactor * marketingFactor * season,
      0, capacity);
    var daysOpen = clamp(opts.daysOpen == null ? 300 : opts.daysOpen, 1, 366);
    return {
      dailyVisitors: round(daily, 1),
      annualVisitors: Math.round(daily * daysOpen),
      capacityPerDay: capacity,
      utilisation: round(daily / capacity, 3),
      factors: {
        base: round(base, 1), awardFactor: round(awardFactor, 3),
        priceFactor: round(priceFactor, 3),
        marketingFactor: round(marketingFactor, 3), seasonFactor: season
      },
      verdict: daily >= capacity * 0.92 ? 'Sold-out tours — raise prices or add guides.'
        : daily >= 150 ? 'A thriving visitor centre.'
        : daily >= 60 ? 'Steady footfall; marketing could lift it.'
        : 'Quiet — reputation, awards or pricing need work.'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: tourEconomics
   *
   * Tour P&L. Either pass visitorsPerDay directly or let footfallModel
   * derive it from reputation/awards/price. Revenue and costs are
   * non-negative; profit may be negative (that is the point).
   * ------------------------------------------------------------------ */

  function tourEconomics(opts) {
    opts = opts || {};
    var ticketPrice = clamp(opts.ticketPrice == null ? 18 : opts.ticketPrice, 0, 250);
    var daysOpen = clamp(opts.daysOpen == null ? 300 : opts.daysOpen, 1, 366);
    var visitorsPerDay = opts.visitorsPerDay == null
      ? footfallModel(opts).dailyVisitors
      : clamp(opts.visitorsPerDay, 0, 5000);
    var visitors = Math.round(visitorsPerDay * daysOpen);
    var ticketRevenue = visitors * ticketPrice;
    var guides = Math.max(1, Math.ceil(visitorsPerDay / 60));
    var staffCost = guides * clamp(opts.guideSalary == null ? 28000 : opts.guideSalary, 0, 200000);
    var fixedCost = clamp(opts.fixedCost == null ? 45000 : opts.fixedCost, 0, 1e7);
    var perVisitorCost = clamp(opts.perVisitorCost == null ? 2.4 : opts.perVisitorCost, 0, 100);
    var dramCost = visitors * clamp(opts.dramCost == null ? 3.1 : opts.dramCost, 0, 100);
    var costs = staffCost + fixedCost + visitors * perVisitorCost + dramCost;
    var profit = ticketRevenue - costs;
    var contribution = ticketPrice - perVisitorCost -
      clamp(opts.dramCost == null ? 3.1 : opts.dramCost, 0, 100);
    return {
      ticketPrice: ticketPrice, daysOpen: daysOpen,
      visitorsPerDay: round(visitorsPerDay, 1), visitors: visitors,
      guides: guides, revenue: round(ticketRevenue), costs: round(costs),
      profit: round(profit),
      margin: ticketRevenue > 0 ? round(profit / ticketRevenue, 4) : 0,
      breakEvenVisitors: contribution > 0
        ? Math.ceil((staffCost + fixedCost) / contribution) : null,
      verdict: profit > 0 ? 'Tours pay for themselves and then some.'
        : contribution <= 0 ? 'Ticket price does not cover per-visitor costs — reprice.'
        : 'Tours lose money at this footfall; the shop must rescue the day.'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: shopSales
   *
   * Visitor-shop economics: conversion and basket size rise with
   * reputation and awards. Category split always sums to revenue.
   * ------------------------------------------------------------------ */

  function shopSales(opts) {
    opts = opts || {};
    var visitors = clamp(opts.visitors == null ? 20000 : opts.visitors, 0, 5e6);
    var reputation = clamp(opts.reputation == null ? 50 : opts.reputation, 0, 100);
    var awards = clamp(opts.awards == null ? 0 : opts.awards, 0, 60);
    var conversion = opts.conversion == null
      ? clamp(0.16 + reputation / 100 * 0.24 + Math.min(0.12, awards * 0.01), 0.02, 0.85)
      : clamp(opts.conversion, 0, 1);
    var avgSpend = opts.avgSpend == null
      ? clamp(34 + reputation * 0.55 + Math.min(30, awards * 2.2), 5, 400)
      : clamp(opts.avgSpend, 0, 5000);
    var buyers = Math.round(visitors * conversion);
    var revenue = buyers * avgSpend;
    var grossMargin = clamp(opts.grossMargin == null ? 0.46 : opts.grossMargin, 0, 0.95);
    var shares = [
      ['Bottles', 0.58], ['Miniatures & samples', 0.14], ['Glassware', 0.1],
      ['Clothing', 0.09], ['Books & gifts', 0.09]
    ];
    var categories = shares.map(function (s) {
      return { category: s[0], share: s[1], revenue: round(revenue * s[1]) };
    });
    /* Fix rounding drift on the largest category so parts sum exactly. */
    var drift = round(revenue) - categories.reduce(function (sum, c) {
      return sum + c.revenue;
    }, 0);
    categories[0].revenue = round(categories[0].revenue + drift);
    return {
      visitors: Math.round(visitors), buyers: buyers,
      conversion: round(conversion, 3), avgSpend: round(avgSpend),
      revenue: round(revenue), grossProfit: round(revenue * grossMargin),
      units: Math.round(buyers * 1.7), categories: categories,
      verdict: conversion >= 0.4 ? 'Visitors arrive as fans and leave as customers.'
        : conversion >= 0.25 ? 'Healthy shop conversion.'
        : 'Browsers, not buyers — tastings and exclusives would help.'
    };
  }


  /* ------------------------------------------------------------------ *
   * api: competitionStrategy, ticketTiers, visitorSegments
   * ------------------------------------------------------------------ */

  /* Expected value of entering: simulate the panel across many seeds
   * to estimate medal probabilities, then weigh reputation/demand
   * gains against the entry fee. Deterministic for a given seed. */
  function competitionStrategy(entry, opts) {
    opts = opts || {};
    var comp = competitionById(opts.competition || (entry || {}).competition);
    var trials = Math.max(10, Math.min(400,
      Math.floor(opts.trials == null ? 120 : opts.trials)));
    var baseSeed = opts.seed == null ? 2026 : opts.seed;
    var counts = {}, scoreSum = 0;
    MEDALS.forEach(function (m) { counts[m.medal] = 0; });
    for (var i = 0; i < trials; i++) {
      var r = judgeEntry(entry, { competition: comp.id,
        seed: baseSeed + i * 104729 });
      counts[r.medal]++;
      scoreSum += r.score;
    }
    var probabilities = {};
    var expectedRep = 0, expectedDemand = 0;
    MEDALS.forEach(function (m) {
      var p = counts[m.medal] / trials;
      probabilities[m.medal] = round(p, 3);
      var impact = singleAwardImpact(m.medal, comp.prestige);
      expectedRep += p * impact.reputationDelta;
      expectedDemand += p * impact.demandBoost;
    });
    var medalChance = 1 - probabilities['No medal'] -
      (probabilities.Commended || 0);
    return {
      competition: comp.name, entryFee: comp.entryFee, trials: trials,
      expectedScore: round(scoreSum / trials, 1),
      probabilities: probabilities,
      medalChance: round(medalChance, 3),
      expectedReputation: round(expectedRep, 2),
      expectedDemandBoost: round(expectedDemand, 4),
      valuePerPound: round(expectedRep / Math.max(1, comp.entryFee) * 100, 3),
      verdict: medalChance >= 0.6 ? 'Strong favourite — enter with confidence.'
        : medalChance >= 0.3 ? 'A genuine contender; the fee is a fair bet.'
        : medalChance >= 0.12 ? 'Long shot — enter for feedback, not stickers.'
        : 'Save the fee; mature or re-blend first.'
    };
  }

  /* Tiered ticket pricing: standard / tasting / connoisseur tours
   * split footfall by willingness to pay. */
  function ticketTiers(opts) {
    opts = opts || {};
    var base = clamp(opts.ticketPrice == null ? 18 : opts.ticketPrice, 0, 120);
    var foot = footfallModel(Object.assign({}, opts, { ticketPrice: base }));
    var tiers = [
      { name: 'Standard tour', price: base, share: 0.62, dramCost: 2.2 },
      { name: 'Tasting tour', price: round(base * 1.9), share: 0.28, dramCost: 7.5 },
      { name: 'Connoisseur warehouse tour', price: round(base * 3.6),
        share: 0.10, dramCost: 19 }
    ].map(function (t) {
      var visitors = Math.round(foot.annualVisitors * t.share);
      return { name: t.name, price: t.price, share: t.share,
        visitors: visitors, revenue: Math.round(visitors * t.price),
        dramCosts: Math.round(visitors * t.dramCost) };
    });
    var revenue = tiers.reduce(function (s, t) { return s + t.revenue; }, 0);
    var flat = Math.round(foot.annualVisitors * base);
    return { tiers: tiers, totalRevenue: revenue,
      flatPriceRevenue: flat, uplift: revenue - flat,
      annualVisitors: foot.annualVisitors,
      verdict: revenue > flat ? 'Tiering lifts ticket revenue by ' +
          money(revenue - flat) + ' a year.'
        : 'Tiering adds nothing at this base price.' };
  }

  function visitorSegments(opts) {
    opts = opts || {};
    var reputation = clamp(opts.reputation == null ? 50 : opts.reputation, 0, 100);
    var awards = clamp(opts.awards == null ? 0 : opts.awards, 0, 60);
    var foot = footfallModel(opts);
    var enthusiastShare = clamp(0.18 + reputation / 100 * 0.22 +
      Math.min(0.18, awards * 0.015), 0.05, 0.75);
    var segments = [
      { name: 'Whisky enthusiasts', share: enthusiastShare, spend: 96,
        conversion: 0.62 },
      { name: 'Curious tourists', share: (1 - enthusiastShare) * 0.68,
        spend: 38, conversion: 0.3 },
      { name: 'Designated drivers & groups',
        share: (1 - enthusiastShare) * 0.32, spend: 16, conversion: 0.18 }
    ].map(function (s) {
      var visitors = Math.round(foot.annualVisitors * s.share);
      return { name: s.name, share: round(s.share, 3), visitors: visitors,
        avgSpend: s.spend, conversion: s.conversion,
        shopRevenue: Math.round(visitors * s.conversion * s.spend) };
    });
    return { annualVisitors: foot.annualVisitors, segments: segments,
      totalShopRevenue: segments.reduce(function (sum, s) {
        return sum + s.shopRevenue;
      }, 0) };
  }

  /* Demo entries when the empire has no releases/casks yet. */
  var DEMO_ENTRIES = [
    { name: 'Boss Cask No.1 — Orchard 12', quality: 86, ageYears: 12,
      bottlePrice: 145, presentation: 0.8,
      profile: { ester: 0.85, aldehyde: 0.1, lactone: 0.65, phenol: 0.08,
        vanillin: 0.8, tannin: 0.45, sulfur: 0.04, acid: 0.22,
        alcoholHeat: 0.4, sugarSweet: 0.8 } },
    { name: 'Peat Reek Single Cask', quality: 82, ageYears: 10,
      bottlePrice: 160, presentation: 0.7,
      profile: { ester: 0.45, aldehyde: 0.12, lactone: 0.3, phenol: 1.3,
        vanillin: 0.35, tannin: 0.5, sulfur: 0.2, acid: 0.3,
        alcoholHeat: 0.55, sugarSweet: 0.42 } },
    { name: 'Young & Feisty New Make', quality: 64, ageYears: 3,
      bottlePrice: 55, presentation: 0.5,
      profile: { ester: 1.05, aldehyde: 0.4, lactone: 0.1, phenol: 0.02,
        vanillin: 0.08, tannin: 0.05, sulfur: 0.16, acid: 0.24,
        alcoholHeat: 0.85, sugarSweet: 0.55 } }
  ];

  /* ------------------------------------------------------------------ *
   * UI
   * ------------------------------------------------------------------ */

  function mount(el, ctx) {
    var st = (ctx && ctx.state) || {};
    var entries = [];
    (st.releases || []).forEach(function (r) {
      entries.push({ name: r.name || 'Release', quality: r.quality || 75,
        ageYears: r.ageYears || 12, bottlePrice: r.bottlePrice || 120,
        presentation: r.presentation == null ? 0.65 : r.presentation,
        profile: r.profile || E.zeroProfile() });
    });
    (st.casks || []).slice(0, 12).forEach(function (c) {
      entries.push({ name: (c.name || c.region || 'Cask') + ' cask',
        quality: c.quality || 72, ageYears: c.ageYears || 8,
        bottlePrice: 180, presentation: 0.6,
        profile: c.profile || E.zeroProfile() });
    });
    if (!entries.length) entries = DEMO_ENTRIES.slice();
    var ui = { entry: 0, competition: 'boss-cup', ticket: 18,
      season: 'summer', marketing: 8000 };
    el.innerHTML =
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px">' +
      '<section><h3>Competition entry</h3>' +
      '<label>Entry <select id="avEntry">' + entries.map(function (e, i) {
        return '<option value="' + i + '">' + e.name + '</option>';
      }).join('') + '</select></label><br>' +
      '<label>Competition <select id="avComp">' + COMPETITIONS.map(function (c) {
        return '<option value="' + c.id + '">' + c.name + ' (fee ' + money(c.entryFee) + ')</option>';
      }).join('') + '</select></label>' +
      '<div id="avCompDesc"></div>' +
      '<p><button id="avJudge">Enter &amp; judge</button></p>' +
      '<div id="avResult"></div>' +
      '<h4>Medal thresholds</h4><div id="avMedals"></div>' +
      '<h4>Trophy cabinet</h4><div id="avCabinet"></div></section>' +
      '<section><h3>Visitor centre</h3>' +
      '<label>Ticket price <span id="avTicketV"></span><br>' +
      '<input id="avTicket" type="range" min="0" max="60" step="1" value="18" style="width:100%"></label>' +
      '<label>Season <select id="avSeason">' +
      Object.keys(SEASONS).map(function (s) {
        return '<option' + (s === ui.season ? ' selected' : '') + '>' + s + '</option>';
      }).join('') + '</select></label> ' +
      '<label>Marketing <span id="avMktV"></span><br>' +
      '<input id="avMkt" type="range" min="0" max="60000" step="1000" value="8000" style="width:100%"></label>' +
      '<canvas id="avChart" width="340" height="190" style="width:100%;max-width:360px"></canvas>' +
      '<div id="avVisitorOut"></div>' +
      '<p><button id="avSeasonRun">Run one visitor season</button></p>' +
      '<div id="avSeasonMsg"></div></section></div>';

    function $(id) { return el.querySelector('#' + id); }

    function visitorModel() {
      var awards = (st.awards || []).length;
      var foot = footfallModel({ reputation: st.reputation, awards: awards,
        ticketPrice: ui.ticket, season: ui.season, marketing: ui.marketing });
      var tours = tourEconomics({ ticketPrice: ui.ticket,
        visitorsPerDay: foot.dailyVisitors });
      var shop = shopSales({ visitors: tours.visitors,
        reputation: st.reputation, awards: awards });
      return { foot: foot, tours: tours, shop: shop };
    }

    function drawChart(model) {
      var cv = $('avChart'), g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      var bars = [
        ['Tour revenue', model.tours.revenue, '#e8a33d'],
        ['Tour costs', model.tours.costs, '#c0392b'],
        ['Shop revenue', model.shop.revenue, '#7fb069'],
        ['Shop gross profit', model.shop.grossProfit, '#5b8dd9']
      ];
      var max = Math.max.apply(null, bars.map(function (b) { return b[1]; }).concat([1]));
      g.font = '10px sans-serif';
      bars.forEach(function (b, i) {
        var y = 14 + i * 44;
        g.fillStyle = 'rgba(128,128,128,.95)'; g.fillText(b[0], 2, y + 10);
        g.fillStyle = b[2];
        g.fillRect(2, y + 14, clamp(b[1] / max, 0, 1) * 300, 16);
        g.fillStyle = 'rgba(128,128,128,.95)';
        g.fillText(money(b[1]), 6, y + 26);
      });
    }

    function renderCabinet() {
      var awards = st.awards || [];
      var impact = awardImpact(awards);
      $('avCabinet').innerHTML = awards.length
        ? '<ul>' + awards.slice(-8).map(function (a) {
            return '<li>' + (a.medal || 'Award') + ' — ' + (a.name || '') +
              (a.score ? ' (' + a.score + ')' : '') + '</li>';
          }).join('') + '</ul><p>' + impact.summary + '</p>'
        : '<p>No awards yet. Enter something delicious above.</p>';
    }

    function render() {
      var comp = competitionById(ui.competition);
      $('avCompDesc').innerHTML = '<p>' + comp.desc + ' Prestige ×' + comp.prestige + '.</p>';
      $('avMedals').innerHTML = '<table>' + medalThresholds().map(function (m) {
        return '<tr><td>' + m.medal + '</td><td>≥ ' + m.min +
          '</td><td>reputation +' + m.reputation + '</td></tr>';
      }).join('') + '</table>';
      renderCabinet();
      $('avTicketV').textContent = money(ui.ticket);
      $('avMktV').textContent = money(ui.marketing);
      var model = visitorModel();
      drawChart(model);
      var seasonProfit = model.tours.profit + model.shop.grossProfit - ui.marketing;
      $('avVisitorOut').innerHTML =
        '<p>Footfall <strong>' + model.foot.dailyVisitors + '/day</strong> (' +
        model.tours.visitors.toLocaleString('en-GB') + ' a year) — ' + model.foot.verdict +
        '<br>Tours: revenue ' + money(model.tours.revenue) + ', costs ' +
        money(model.tours.costs) + ', profit ' + money(model.tours.profit) +
        ' (break-even ' + (model.tours.breakEvenVisitors == null ? 'never'
          : model.tours.breakEvenVisitors.toLocaleString('en-GB') + ' visitors') + ')' +
        '<br>Shop: ' + model.shop.buyers.toLocaleString('en-GB') + ' buyers (' +
        Math.round(model.shop.conversion * 100) + '% conversion), revenue ' +
        money(model.shop.revenue) + '<br>Season net after marketing: <strong>' +
        money(seasonProfit) + '</strong></p>';
    }

    $('avEntry').addEventListener('change', function (e) { ui.entry = +e.target.value; });
    $('avComp').addEventListener('change', function (e) { ui.competition = e.target.value; render(); });
    $('avTicket').addEventListener('input', function (e) { ui.ticket = +e.target.value; render(); });
    $('avSeason').addEventListener('change', function (e) { ui.season = e.target.value; render(); });
    $('avMkt').addEventListener('input', function (e) { ui.marketing = +e.target.value; render(); });
    $('avJudge').addEventListener('click', function () {
      var entry = entries[ui.entry];
      var comp = competitionById(ui.competition);
      if (ctx && ctx.spend && !ctx.spend(comp.entryFee, 'Competition entry: ' + comp.name)) {
        $('avResult').innerHTML = '<p>Not enough cash for the ' + money(comp.entryFee) + ' entry fee.</p>';
        return;
      }
      var result = judgeEntry(entry, { competition: ui.competition,
        seed: Math.floor((ctx && ctx.rng ? ctx.rng() : Math.random()) * 1e9) });
      var impact = awardImpact([{ medal: result.medal, competitionId: comp.id }]);
      if (result.medal !== 'No medal' && st.awards) {
        st.awards.push({ medal: result.medal, name: entry.name,
          score: result.score, competitionId: comp.id, year: st.year });
      }
      if (ctx && ctx.addReputation && impact.reputationDelta > 0) {
        ctx.addReputation(impact.reputationDelta,
          result.medal + ' at ' + comp.name + ' for ' + entry.name);
      }
      if (ctx && ctx.save) ctx.save();
      $('avResult').innerHTML =
        '<p><strong>' + result.name + '</strong> scored <strong>' + result.score +
        '/100</strong> — ' + result.medal + '<br>Panel: ' +
        result.judgeScores.map(function (j) { return j.judge + ' ' + j.score; }).join(' · ') +
        '<br>Notes: ' + result.notes.join(', ') +
        '<br>' + result.feedback.join(' ') + '<br>' + result.sticker + '</p>';
      if (ctx && ctx.log) {
        ctx.log('🏆 ' + entry.name + ': ' + result.score + '/100 (' + result.medal + ')');
      }
      render();
    });
    $('avSeasonRun').addEventListener('click', function () {
      var model = visitorModel();
      var net = Math.round(model.tours.profit + model.shop.grossProfit - ui.marketing);
      if (net >= 0) {
        if (ctx && ctx.earn) ctx.earn(net, 'Visitor centre season');
        $('avSeasonMsg').textContent = 'Season complete: +' + money(net) + ' banked.';
      } else if (ctx && ctx.spend && ctx.spend(-net, 'Visitor centre season loss')) {
        $('avSeasonMsg').textContent = 'Season complete: ' + money(net) + ' — ouch.';
      } else {
        $('avSeasonMsg').textContent = 'Season would lose ' + money(-net) +
          ' and cash cannot cover it. Reprice first.';
        return;
      }
      if (ctx && ctx.log) ctx.log('🎟️ Visitor season net ' + money(net));
      render();
    });

    render();
    return function cleanup() { el.innerHTML = ''; };
  }

  var api = {
    judgeEntry: judgeEntry,
    medalThresholds: medalThresholds,
    medalForScore: medalForScore,
    tourEconomics: tourEconomics,
    footfallModel: footfallModel,
    shopSales: shopSales,
    awardImpact: awardImpact,
    competitionStrategy: competitionStrategy,
    ticketTiers: ticketTiers,
    visitorSegments: visitorSegments,
    COMPETITIONS: COMPETITIONS
  };

  var MOD = {
    id: 'awards-visitor',
    title: 'Awards & Visitor Centre',
    icon: '🏆',
    group: 'World',
    desc: 'Enter releases and casks into competitions, win medals that ' +
      'feed reputation, and run tours and a shop for your visitors.',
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
