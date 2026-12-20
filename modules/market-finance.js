/*
 * WhiskyBoss Distillery + IB — Market & Finance (World)
 * =====================================================
 * A deterministic market simulator (hype cycles, sherry-cask
 * shortage, regional/age demand), price indices, empire P&L from the
 * shared ledger, cashflow forecasting and loan mathematics.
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
   * Segment definitions for price indices. `sherrySensitivity` scales
   * how hard the sherry-butt shortage bites; `hypeSensitivity` scales
   * exposure to the hype cycle; `base` anchors the index level.
   * ------------------------------------------------------------------ */

  var SEGMENTS = {
    all: { label: 'All casks', base: 100, hypeSensitivity: 1, sherrySensitivity: 0.35, ageYears: 12 },
    sherry: { label: 'Sherry butts', base: 118, hypeSensitivity: 1.1, sherrySensitivity: 1, ageYears: 15 },
    bourbon: { label: 'Bourbon barrels', base: 96, hypeSensitivity: 0.85, sherrySensitivity: 0.05, ageYears: 10 },
    peated: { label: 'Heavily peated', base: 112, hypeSensitivity: 1.25, sherrySensitivity: 0.15, ageYears: 12 },
    old: { label: 'Old & rare (25+)', base: 240, hypeSensitivity: 1.4, sherrySensitivity: 0.5, ageYears: 28 },
    young: { label: 'Young spirit (3-6)', base: 42, hypeSensitivity: 0.6, sherrySensitivity: 0.1, ageYears: 5 }
  };

  /* ------------------------------------------------------------------ *
   * api: priceIndex
   *
   * Index level (100 = neutral market) for a segment given hype and
   * sherry shortage. Always strictly positive; monotonic in hype, and
   * monotonic in shortage for sherry-exposed segments.
   * ------------------------------------------------------------------ */

  function priceIndex(opts) {
    opts = opts || {};
    var seg = SEGMENTS[opts.segment] || SEGMENTS.all;
    var hype = clamp(opts.hype == null ? 1 : opts.hype, 0.3, 3);
    var shortage = clamp(opts.sherryShortage == null ? 0.3 : opts.sherryShortage, 0, 1);
    var region = E.REGIONS[opts.region] || null;
    var regionFactor = region ? region.hype : 1;
    var ageYears = clamp(opts.ageYears == null ? seg.ageYears : opts.ageYears, 0, 50);
    var ageFactor = Math.pow(1 + ageYears, 0.32) / Math.pow(1 + seg.ageYears, 0.32);
    var index = seg.base *
      Math.pow(hype, seg.hypeSensitivity) *
      (1 + shortage * 0.85 * seg.sherrySensitivity) *
      regionFactor * ageFactor;
    return round(Math.max(1, index), 2);
  }

  /* ------------------------------------------------------------------ *
   * api: demandCurve
   *
   * Demand (0..~1.6 sell-through multiplier, matching the engine's
   * releaseEconomics) as a function of bottle price, reputation,
   * hype, age and region. Demand falls with price, rises with the
   * rest. Also returns sampled curve points for charting.
   * ------------------------------------------------------------------ */

  function demandAt(price, o) {
    var willingness = 65 * Math.pow(1 + o.ageYears, 0.55) *
      (0.55 + o.reputation / 100) * Math.pow(o.hype, 0.7) * o.regionHype *
      (1 + o.awards * 0.05);
    var ratio = Math.max(1, price) / Math.max(10, willingness);
    return clamp(1.55 / (1 + Math.pow(ratio, 1.65)), 0.01, 1.6);
  }

  function demandCurve(opts) {
    if (typeof opts === 'number') opts = { price: opts };
    opts = opts || {};
    var o = {
      price: clamp(opts.price == null ? 120 : opts.price, 5, 20000),
      reputation: clamp(opts.reputation == null ? 50 : opts.reputation, 0, 100),
      hype: clamp(opts.hype == null ? 1 : opts.hype, 0.3, 3),
      ageYears: clamp(opts.ageYears == null ? 12 : opts.ageYears, 0, 50),
      awards: clamp(opts.awards == null ? 0 : opts.awards, 0, 30),
      regionHype: (E.REGIONS[opts.region] || { hype: 1 }).hype
    };
    var demand = demandAt(o.price, o);
    var points = [];
    [40, 60, 85, 120, 170, 240, 340, 480, 680, 950, 1400, 2000].forEach(function (p) {
      points.push({ price: p, demand: round(demandAt(p, o), 3),
        revenuePerBottleOffered: round(p * Math.min(1, demandAt(p, o)), 1) });
    });
    var best = points[0];
    points.forEach(function (pt) {
      if (pt.revenuePerBottleOffered > best.revenuePerBottleOffered) best = pt;
    });
    /* Price elasticity around the chosen price (arc elasticity). */
    var up = demandAt(o.price * 1.1, o), down = demandAt(o.price * 0.9, o);
    var elasticity = demand > 0 ? ((up - down) / demand) / 0.2 : 0;
    return {
      price: o.price, demand: round(demand, 3),
      sellThrough: round(Math.min(1, demand), 3),
      elasticity: round(elasticity, 2),
      revenueOptimalPrice: best.price,
      points: points,
      verdict: demand >= 1 ? 'Priced to sell out — consider raising the price or ' +
          'allocating bottles.'
        : demand >= 0.65 ? 'Healthy demand at this price.'
        : demand >= 0.35 ? 'Slow mover — reputation or hype must carry it.'
        : 'Priced beyond the market — expect dust on the shelf.'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: simulateMarket
   *
   * Year-by-year market path. Hype follows a mean-reverting cycle with
   * a sinusoidal boom/bust rhythm plus seeded noise; the sherry
   * shortage drifts with its own slow cycle (cooperage supply reacts
   * late). Fully deterministic for a given seed. Every price index
   * stays positive by construction.
   * ------------------------------------------------------------------ */

  function simulateMarket(opts) {
    opts = opts || {};
    var years = Math.max(1, Math.min(200, Math.floor(opts.years == null ? 30 : opts.years)));
    var startYear = Math.floor(opts.startYear == null ? 2026 : opts.startYear);
    var hype = clamp(opts.hype == null ? 1 : opts.hype, 0.4, 2.6);
    var shortage = clamp(opts.sherryShortage == null ? 0.3 : opts.sherryShortage, 0, 1);
    var rng = E.mulberry32(opts.seed == null ? 1007 : opts.seed);
    var phase = rng() * Math.PI * 2;
    var series = [];
    for (var i = 0; i < years; i++) {
      var cycle = Math.sin(phase + i * (Math.PI * 2 / 11)); /* ~11-year hype cycle */
      var shock = (rng() - 0.5) * 0.16;
      /* Mean reversion toward a cycle-driven target. */
      var target = 1.05 + cycle * 0.42;
      hype = clamp(hype + (target - hype) * 0.28 + shock, 0.4, 2.6);
      var shortageTarget = 0.42 + Math.sin(phase * 1.7 + i * (Math.PI * 2 / 17)) * 0.3;
      shortage = clamp(shortage + (shortageTarget - shortage) * 0.16 +
        (rng() - 0.5) * 0.07, 0, 1);
      var demand = demandCurve({ price: 140, hype: hype,
        reputation: clamp(opts.reputation == null ? 55 : opts.reputation, 0, 100),
        ageYears: 12 }).demand;
      series.push({
        year: startYear + i,
        hype: round(hype, 3),
        sherryShortage: round(shortage, 3),
        demand: demand,
        priceIndex: priceIndex({ segment: 'all', hype: hype, sherryShortage: shortage }),
        sherryIndex: priceIndex({ segment: 'sherry', hype: hype, sherryShortage: shortage }),
        bourbonIndex: priceIndex({ segment: 'bourbon', hype: hype, sherryShortage: shortage }),
        peatedIndex: priceIndex({ segment: 'peated', hype: hype, sherryShortage: shortage }),
        oldIndex: priceIndex({ segment: 'old', hype: hype, sherryShortage: shortage }),
        phase: cycle > 0.45 ? 'boom' : cycle < -0.45 ? 'bust' : 'steady'
      });
    }
    return series;
  }

  /* ------------------------------------------------------------------ *
   * api: pnlSummary
   *
   * Empire profit & loss from ctx.state.ledger entries
   * ({year, type, amount, label}); amounts are signed. Income and
   * expenses are reported as positive magnitudes and income -
   * expenses === net exactly (rounded to pence).
   * ------------------------------------------------------------------ */

  function pnlSummary(ledger) {
    var entries = Array.isArray(ledger) ? ledger : [];
    var income = 0, expenses = 0, byYear = {}, byLabel = {};
    var largestIncome = null, largestExpense = null;
    entries.forEach(function (e) {
      if (!e || !isFinite(e.amount)) return;
      var amt = Number(e.amount);
      if (amt >= 0) {
        income += amt;
        if (!largestIncome || amt > largestIncome.amount) {
          largestIncome = { amount: amt, label: e.label || '', year: e.year };
        }
      } else {
        expenses += -amt;
        if (!largestExpense || -amt > largestExpense.amount) {
          largestExpense = { amount: -amt, label: e.label || '', year: e.year };
        }
      }
      var y = e.year == null ? 'unknown' : e.year;
      if (!byYear[y]) byYear[y] = { year: y, income: 0, expenses: 0, net: 0, entries: 0 };
      byYear[y].entries++;
      if (amt >= 0) byYear[y].income += amt; else byYear[y].expenses += -amt;
      byYear[y].net += amt;
      var label = e.label || e.type || 'other';
      byLabel[label] = (byLabel[label] || 0) + amt;
    });
    var years = Object.keys(byYear).map(function (k) {
      var r = byYear[k];
      return { year: r.year, income: round(r.income), expenses: round(r.expenses),
        net: round(r.net), entries: r.entries };
    }).sort(function (a, b) { return String(a.year) < String(b.year) ? -1 : 1; });
    var labels = Object.keys(byLabel).map(function (k) {
      return { label: k, net: round(byLabel[k]) };
    }).sort(function (a, b) { return Math.abs(b.net) - Math.abs(a.net); });
    return {
      entries: entries.length,
      income: round(income), expenses: round(expenses),
      net: round(income - expenses),
      margin: income > 0 ? round((income - expenses) / income, 4) : 0,
      byYear: years, byLabel: labels,
      largestIncome: largestIncome, largestExpense: largestExpense,
      verdict: !entries.length ? 'No ledger entries yet — buy a cask or ship a release.'
        : income - expenses > 0 ? 'The empire is in profit. Reinvest in casks.'
        : income - expenses < 0 ? 'Spending ahead of income — mind the cash runway.'
        : 'Perfectly break-even. The accountants are suspicious.'
    };
  }

  /* ------------------------------------------------------------------ *
   * api: forecastCashflow
   *
   * Deterministic projection from empire state: casks appreciate and
   * a fraction is bottled/sold each year, releases earn against
   * demand, warehousing and overhead bleed steadily, market path from
   * simulateMarket. Revenue and costs are always non-negative; cash
   * itself may go negative (that is the warning the forecast exists
   * to give).
   * ------------------------------------------------------------------ */

  function forecastCashflow(state, years, opts) {
    state = state || {};
    opts = opts || {};
    var n = Math.max(1, Math.min(60, Math.floor(years == null ? 10 : years)));
    var cash = Number(state.cash) || 0;
    var reputation = clamp(state.reputation == null ? 50 : state.reputation, 0, 100);
    var casks = Array.isArray(state.casks) ? state.casks : [];
    var releases = Array.isArray(state.releases) ? state.releases : [];
    var market = state.market || {};
    var path = simulateMarket({ years: n, startYear: (state.year || 2026) + 1,
      hype: market.hype, sherryShortage: market.sherryShortage,
      reputation: reputation, seed: opts.seed == null ? 4242 : opts.seed });
    var caskValue = 0;
    casks.forEach(function (c) {
      caskValue += E.caskPrice(c, market);
    });
    var releaseBase = releases.length
      ? releases.reduce(function (s, r) {
          return s + (r.bottlePrice || 120) * Math.min(r.bottles || 200, 400);
        }, 0) / releases.length
      : 0;
    var sellRate = clamp(opts.caskSellRate == null ? 0.12 : opts.caskSellRate, 0, 0.9);
    var overhead = clamp(opts.overhead == null ? 18000 : opts.overhead, 0, 1e7);
    var warehousePerCask = clamp(opts.warehousePerCask == null ? 65 : opts.warehousePerCask, 0, 1e5);
    var rows = [], caskCount = casks.length;
    for (var i = 0; i < n; i++) {
      var m = path[i];
      /* Cask stock appreciates with the index; a slice is realised. */
      var appreciation = 1 + (m.priceIndex / 100 - 1) * 0.08 + 0.045;
      caskValue *= appreciation;
      var caskRevenue = caskValue * sellRate * clamp(m.demand, 0.2, 1.3);
      caskValue -= caskValue * sellRate;
      caskCount = Math.max(0, caskCount * (1 - sellRate));
      var releaseRevenue = releaseBase * clamp(m.demand, 0.1, 1.2) *
        (0.6 + reputation / 125);
      var revenue = Math.max(0, caskRevenue + releaseRevenue);
      var costs = Math.max(0, overhead + warehousePerCask * caskCount +
        revenue * 0.18);
      var net = revenue - costs;
      cash += net;
      rows.push({
        year: m.year, hype: m.hype, priceIndex: m.priceIndex,
        revenue: round(revenue), costs: round(costs), net: round(net),
        cash: round(cash), caskValue: round(Math.max(0, caskValue)),
        casksRemaining: round(caskCount, 1)
      });
    }
    return rows;
  }

  /* ------------------------------------------------------------------ *
   * api: loanMath
   *
   * Standard amortising loan: monthly payment from the annuity
   * formula, with a yearly balance schedule. Zero-interest edge case
   * handled exactly.
   * ------------------------------------------------------------------ */

  function loanMath(principal, annualRate, years) {
    var P = clamp(principal == null ? 0 : principal, 0, 1e9);
    var rate = clamp(annualRate == null ? 0.06 : annualRate, 0, 1);
    var termYears = clamp(years == null ? 5 : years, 0.25, 40);
    var months = Math.max(1, Math.round(termYears * 12));
    var r = rate / 12;
    var payment = P === 0 ? 0
      : r === 0 ? P / months
      : P * r / (1 - Math.pow(1 + r, -months));
    var balance = P, totalInterest = 0, schedule = [];
    for (var m = 1; m <= months; m++) {
      var interest = balance * r;
      var principalPaid = Math.min(balance, payment - interest);
      balance = Math.max(0, balance - principalPaid);
      totalInterest += interest;
      if (m % 12 === 0 || m === months) {
        schedule.push({ month: m, year: Math.ceil(m / 12),
          balance: round(balance), paidToDate: round(payment * m) });
      }
    }
    return {
      principal: round(P), annualRate: rate, years: termYears, months: months,
      monthlyPayment: round(payment), totalPaid: round(payment * months),
      totalInterest: round(totalInterest),
      effectiveCostRatio: P > 0 ? round((payment * months) / P, 4) : 1,
      schedule: schedule,
      verdict: P === 0 ? 'No borrowing needed.'
        : rate > 0.12 ? 'Expensive money — only for casks that will clearly outrun it.'
        : rate > 0.07 ? 'Standard commercial rate; keep the term short.'
        : 'Cheap leverage — sensible for long-maturing stock.'
    };
  }


  /* ------------------------------------------------------------------ *
   * api: portfolioValuation, sensitivity, breakEvenPrice
   * ------------------------------------------------------------------ */

  function portfolioValuation(casks, market, opts) {
    casks = Array.isArray(casks) ? casks : [];
    market = market || {};
    opts = opts || {};
    var rows = casks.map(function (c, i) {
      var value = E.caskPrice(c, market);
      var cost = Number(c.cost) || Number(c.purchasePrice) || 0;
      return { index: i, name: c.name || c.region || 'Cask ' + (i + 1),
        region: c.region || 'Highland-style', caskType: c.caskType || '',
        ageYears: c.ageYears || 0, quality: c.quality || 60,
        value: value, cost: cost,
        unrealised: cost ? value - cost : null };
    });
    var totalValue = rows.reduce(function (s, r) { return s + r.value; }, 0);
    var totalCost = rows.reduce(function (s, r) { return s + r.cost; }, 0);
    var byRegion = {};
    rows.forEach(function (r) {
      byRegion[r.region] = (byRegion[r.region] || 0) + r.value;
    });
    var concentration = totalValue > 0
      ? Math.max.apply(null, Object.keys(byRegion).map(function (k) {
          return byRegion[k];
        }).concat([0])) / totalValue : 0;
    /* Stress: hype halves, shortage resolves. */
    var stressed = casks.reduce(function (s, c) {
      return s + E.caskPrice(c, {
        hype: clamp((market.hype == null ? 1 : market.hype) * 0.55, 0.4, 3),
        sherryShortage: 0 });
    }, 0);
    var euphoric = casks.reduce(function (s, c) {
      return s + E.caskPrice(c, {
        hype: clamp((market.hype == null ? 1 : market.hype) * 1.6, 0.4, 3),
        sherryShortage: clamp((market.sherryShortage || 0) + 0.3, 0, 1) });
    }, 0);
    return {
      casks: rows.length, totalValue: Math.round(totalValue),
      totalCost: Math.round(totalCost),
      unrealisedGain: totalCost ? Math.round(totalValue - totalCost) : null,
      averageValue: rows.length ? Math.round(totalValue / rows.length) : 0,
      byRegion: byRegion,
      concentration: round(concentration, 3),
      stressedValue: Math.round(stressed),
      euphoricValue: Math.round(euphoric),
      rows: rows.sort(function (a, b) { return b.value - a.value; }),
      verdict: !rows.length ? 'No casks on the books yet.'
        : concentration > 0.7 ? 'Heavily concentrated in one region — ' +
            'a regional fashion crash would hurt.'
        : 'Reasonably diversified cask book.'
    };
  }

  function sensitivity(state, opts) {
    state = state || {};
    opts = opts || {};
    var base = forecastCashflow(state, 5, opts);
    var baseCash = base.length ? base[base.length - 1].cash : state.cash || 0;
    function variant(patch) {
      var copy = JSON.parse(JSON.stringify(state));
      Object.keys(patch).forEach(function (k) {
        if (k === 'market') {
          copy.market = Object.assign({}, copy.market, patch.market);
        } else copy[k] = patch[k];
      });
      var rows = forecastCashflow(copy, 5, opts);
      return rows.length ? rows[rows.length - 1].cash : 0;
    }
    var market = state.market || {};
    var scenarios = [
      { name: 'Hype +40%', cash: variant({ market: {
          hype: clamp((market.hype || 1) * 1.4, 0.4, 2.6) } }) },
      { name: 'Hype −40%', cash: variant({ market: {
          hype: clamp((market.hype || 1) * 0.6, 0.4, 2.6) } }) },
      { name: 'Reputation +15', cash: variant({
          reputation: clamp((state.reputation || 50) + 15, 0, 100) }) },
      { name: 'Reputation −15', cash: variant({
          reputation: clamp((state.reputation || 50) - 15, 0, 100) }) },
      { name: 'Sherry shortage maxes', cash: variant({ market: {
          sherryShortage: 1 } }) },
      { name: 'Sherry shortage ends', cash: variant({ market: {
          sherryShortage: 0 } }) }
    ].map(function (s) {
      return { name: s.name, cashIn5Years: Math.round(s.cash),
        deltaVsBase: Math.round(s.cash - baseCash) };
    }).sort(function (a, b) {
      return Math.abs(b.deltaVsBase) - Math.abs(a.deltaVsBase);
    });
    return { baseCashIn5Years: Math.round(baseCash), scenarios: scenarios,
      biggestLever: scenarios[0] ? scenarios[0].name : null };
  }

  /* Bottle price at which a release exactly covers its costs, given
   * demand at that price (solved by bisection because demand itself
   * depends on price). Returns null when no price breaks even. */
  function breakEvenPrice(opts) {
    opts = opts || {};
    var bottles = Math.max(1, Math.floor(opts.bottles || 300));
    function profitAt(price) {
      var demand = demandCurve({ price: price,
        reputation: opts.reputation, hype: opts.hype,
        ageYears: opts.ageYears, region: opts.region,
        awards: opts.awards }).demand;
      return E.releaseEconomics({ bottles: bottles, bottlePrice: price,
        demand: demand, caskCost: opts.caskCost || 9000,
        unitCost: opts.unitCost || 14,
        fixedCost: opts.fixedCost || 2500 }).profit;
    }
    var lo = 20, bestPrice = null, bestProfit = -Infinity;
    for (var p = 20; p <= 4000; p *= 1.18) {
      var profit = profitAt(p);
      if (profit > bestProfit) { bestProfit = profit; bestPrice = p; }
    }
    if (bestProfit < 0) {
      return { breakEvenPrice: null, bestPrice: Math.round(bestPrice),
        bestProfit: Math.round(bestProfit),
        verdict: 'No bottle price covers costs at this demand — ' +
          'cut cask cost or build reputation first.' };
    }
    /* Bisect between the floor price and the profit optimum: profit
     * rises through zero somewhere on that interval. */
    var hi = bestPrice;
    if (profitAt(lo) >= 0) {
      hi = lo;
    } else {
      for (var i = 0; i < 48; i++) {
        var mid = (lo + hi) / 2;
        if (profitAt(mid) >= 0) hi = mid; else lo = mid;
      }
    }
    var be = hi;
    return { breakEvenPrice: Math.round(be),
      bestPrice: Math.round(bestPrice), bestProfit: Math.round(bestProfit),
      verdict: 'Price above ' + money(be) + ' to profit; revenue peaks ' +
        'near ' + money(bestPrice) + '.' };
  }

  /* ------------------------------------------------------------------ *
   * UI
   * ------------------------------------------------------------------ */

  function mount(el, ctx) {
    var st = (ctx && ctx.state) || {};
    var ui = { years: 30, seed: 1007, price: 140, loan: 100000,
      rate: 6, term: 7, segment: 'all' };
    el.innerHTML =
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px">' +
      '<section><h3>Market simulation</h3>' +
      '<p>Current market: hype ×' + ((st.market || {}).hype || 1).toFixed(2) +
      ', sherry shortage ' + Math.round(((st.market || {}).sherryShortage || 0) * 100) + '%</p>' +
      '<label>Years <span id="mfYearsV"></span><br>' +
      '<input id="mfYears" type="range" min="5" max="60" step="1" value="30" style="width:100%"></label>' +
      '<label>Highlight segment <select id="mfSegment">' +
      Object.keys(SEGMENTS).map(function (k) {
        return '<option value="' + k + '">' + SEGMENTS[k].label + '</option>';
      }).join('') + '</select></label> ' +
      '<button id="mfReseed">New market path</button>' +
      '<canvas id="mfChart" width="360" height="240" style="width:100%;max-width:380px"></canvas>' +
      '<div id="mfMarketOut"></div></section>' +
      '<section><h3>Demand &amp; pricing</h3>' +
      '<label>Bottle price <span id="mfPriceV"></span><br>' +
      '<input id="mfPrice" type="range" min="40" max="900" step="5" value="140" style="width:100%"></label>' +
      '<canvas id="mfDemand" width="340" height="200" style="width:100%;max-width:360px"></canvas>' +
      '<div id="mfDemandOut"></div></section>' +
      '<section><h3>Empire P&amp;L</h3><div id="mfPnl"></div>' +
      '<h3>Cashflow forecast</h3><div id="mfForecast"></div></section>' +
      '<section><h3>Loan desk</h3>' +
      '<label>Principal <span id="mfLoanV"></span><br>' +
      '<input id="mfLoan" type="range" min="10000" max="500000" step="5000" value="100000" style="width:100%"></label>' +
      '<label>Rate <span id="mfRateV"></span>% · Term <span id="mfTermV"></span> years<br>' +
      '<input id="mfRate" type="range" min="1" max="16" step="0.25" value="6" style="width:48%"> ' +
      '<input id="mfTerm" type="range" min="1" max="20" step="1" value="7" style="width:48%"></label>' +
      '<div id="mfLoanOut"></div>' +
      '<p><button id="mfTakeLoan">Take this loan</button> ' +
      '<button id="mfRepay">Repay one year</button></p>' +
      '<div id="mfLoanMsg"></div></section></div>';

    function $(id) { return el.querySelector('#' + id); }
    var loanTaken = 0;

    function drawChart(series) {
      var cv = $('mfChart'), g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      var keys = [['priceIndex', '#e8a33d'], ['sherryIndex', '#a03d5c'],
        ['peatedIndex', '#6d7c8c'], ['oldIndex', '#7fb069']];
      var max = 0;
      series.forEach(function (r) {
        keys.forEach(function (k) { max = Math.max(max, r[k[0]]); });
      });
      max = Math.max(120, max * 1.08);
      g.strokeStyle = 'rgba(128,128,128,.5)';
      g.beginPath(); g.moveTo(34, 10); g.lineTo(34, 212); g.lineTo(352, 212); g.stroke();
      g.font = '10px sans-serif'; g.fillStyle = 'rgba(128,128,128,.95)';
      g.fillText(Math.round(max), 2, 16); g.fillText('0', 22, 214);
      g.fillText(String(series[0].year), 34, 228);
      g.fillText(String(series[series.length - 1].year), 318, 228);
      keys.forEach(function (k, ki) {
        g.beginPath(); g.strokeStyle = k[1]; g.lineWidth = ki === 0 ? 2.4 : 1.4;
        series.forEach(function (r, i) {
          var x = 34 + i / Math.max(1, series.length - 1) * 314;
          var y = 212 - r[k[0]] / max * 198;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        });
        g.stroke();
        g.fillStyle = k[1];
        g.fillText(k[0].replace('Index', ''), 40 + ki * 74, 24);
      });
      g.lineWidth = 1;
    }

    function drawDemand(curve) {
      var cv = $('mfDemand'), g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      g.strokeStyle = 'rgba(128,128,128,.5)';
      g.beginPath(); g.moveTo(30, 8); g.lineTo(30, 172); g.lineTo(332, 172); g.stroke();
      g.beginPath(); g.strokeStyle = '#e8a33d'; g.lineWidth = 2.2;
      curve.points.forEach(function (pt, i) {
        var x = 30 + Math.log(pt.price / 40) / Math.log(2000 / 40) * 296;
        var y = 172 - clamp(pt.demand / 1.6, 0, 1) * 158;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.stroke(); g.lineWidth = 1;
      g.font = '10px sans-serif'; g.fillStyle = 'rgba(128,128,128,.95)';
      g.fillText('£40', 28, 188); g.fillText('price →', 150, 188);
      g.fillText('£2,000', 292, 188); g.fillText('demand', 2, 16);
    }

    function render() {
      $('mfYearsV').textContent = ui.years;
      var series = simulateMarket({ years: ui.years, seed: ui.seed,
        startYear: st.year || 2026, hype: (st.market || {}).hype,
        sherryShortage: (st.market || {}).sherryShortage,
        reputation: st.reputation });
      drawChart(series);
      var peak = series[0], trough = series[0];
      series.forEach(function (r) {
        if (r.priceIndex > peak.priceIndex) peak = r;
        if (r.priceIndex < trough.priceIndex) trough = r;
      });
      var segNow = priceIndex({ segment: ui.segment,
        hype: (st.market || {}).hype, sherryShortage: (st.market || {}).sherryShortage });
      $('mfMarketOut').innerHTML =
        '<p>' + SEGMENTS[ui.segment].label + ' index now: <strong>' + segNow +
        '</strong><br>Simulated peak ' + peak.priceIndex + ' (' + peak.year +
        ', ' + peak.phase + '), trough ' + trough.priceIndex + ' (' +
        trough.year + '). Final year hype ×' + series[series.length - 1].hype +
        ', sherry shortage ' +
        Math.round(series[series.length - 1].sherryShortage * 100) + '%.</p>';

      $('mfPriceV').textContent = money(ui.price);
      var curve = demandCurve({ price: ui.price, reputation: st.reputation,
        hype: (st.market || {}).hype, ageYears: 12,
        awards: (st.awards || []).length });
      drawDemand(curve);
      $('mfDemandOut').innerHTML =
        '<p>Demand ×' + curve.demand + ' (sell-through ' +
        Math.round(curve.sellThrough * 100) + '%), elasticity ' + curve.elasticity +
        '<br>Revenue-optimal price ≈ ' + money(curve.revenueOptimalPrice) +
        '<br>' + curve.verdict + '</p>';

      var pnl = pnlSummary(st.ledger || []);
      $('mfPnl').innerHTML =
        '<p>Income <strong>' + money(pnl.income) + '</strong> · expenses ' +
        money(pnl.expenses) + ' · net <strong>' + money(pnl.net) + '</strong>' +
        ' (' + pnl.entries + ' entries)<br>' + pnl.verdict + '</p>' +
        (pnl.byYear.length
          ? '<table>' + pnl.byYear.slice(-6).map(function (r) {
              return '<tr><td>' + r.year + '</td><td>' + money(r.income) +
                '</td><td>−' + money(r.expenses) + '</td><td>' + money(r.net) +
                '</td></tr>';
            }).join('') + '</table>'
          : '');
      var fc = forecastCashflow(st, 8);
      $('mfForecast').innerHTML = '<table><tr><th>Year</th><th>Revenue</th>' +
        '<th>Costs</th><th>Cash</th></tr>' + fc.map(function (r) {
          return '<tr><td>' + r.year + '</td><td>' + money(r.revenue) +
            '</td><td>' + money(r.costs) + '</td><td>' + money(r.cash) + '</td></tr>';
        }).join('') + '</table>';

      $('mfLoanV').textContent = money(ui.loan);
      $('mfRateV').textContent = ui.rate;
      $('mfTermV').textContent = ui.term;
      var loan = loanMath(ui.loan, ui.rate / 100, ui.term);
      $('mfLoanOut').innerHTML =
        '<p>Monthly payment <strong>' + money(loan.monthlyPayment) +
        '</strong> · total interest ' + money(loan.totalInterest) +
        ' · total repaid ' + money(loan.totalPaid) + '<br>' + loan.verdict +
        (loanTaken ? '<br>Outstanding (this session): ' + money(loanTaken) : '') + '</p>';
    }

    $('mfYears').addEventListener('input', function (e) { ui.years = +e.target.value; render(); });
    $('mfSegment').addEventListener('change', function (e) { ui.segment = e.target.value; render(); });
    $('mfReseed').addEventListener('click', function () { ui.seed += 7919; render(); });
    $('mfPrice').addEventListener('input', function (e) { ui.price = +e.target.value; render(); });
    $('mfLoan').addEventListener('input', function (e) { ui.loan = +e.target.value; render(); });
    $('mfRate').addEventListener('input', function (e) { ui.rate = +e.target.value; render(); });
    $('mfTerm').addEventListener('input', function (e) { ui.term = +e.target.value; render(); });
    $('mfTakeLoan').addEventListener('click', function () {
      if (ctx && ctx.earn) {
        ctx.earn(ui.loan, 'Bank loan drawn');
        loanTaken += ui.loan;
        $('mfLoanMsg').textContent = 'Loan drawn: ' + money(ui.loan) +
          ' added to cash. The angels are not the only ones taking a share now.';
        if (ctx.log) ctx.log('🏦 Loan drawn: ' + money(ui.loan));
        render();
      }
    });
    $('mfRepay').addEventListener('click', function () {
      var loan = loanMath(ui.loan, ui.rate / 100, ui.term);
      var due = Math.round(loan.monthlyPayment * 12);
      if (ctx && ctx.spend && ctx.spend(due, 'Loan repayment (1 year)')) {
        loanTaken = Math.max(0, loanTaken - due);
        $('mfLoanMsg').textContent = 'Repaid ' + money(due) + ' (one year of payments).';
        render();
      } else {
        $('mfLoanMsg').textContent = 'Not enough cash to repay ' + money(due) + '.';
      }
    });

    render();
    return function cleanup() { el.innerHTML = ''; };
  }

  var api = {
    simulateMarket: simulateMarket,
    priceIndex: priceIndex,
    demandCurve: demandCurve,
    pnlSummary: pnlSummary,
    forecastCashflow: forecastCashflow,
    loanMath: loanMath,
    portfolioValuation: portfolioValuation,
    sensitivity: sensitivity,
    breakEvenPrice: breakEvenPrice,
    SEGMENTS: SEGMENTS
  };

  var MOD = {
    id: 'market-finance',
    title: 'Market & Finance',
    icon: '📈',
    group: 'World',
    desc: 'Hype cycles, the sherry-cask shortage, demand curves, empire ' +
      'P&L, cashflow forecasts and a loan desk.',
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
