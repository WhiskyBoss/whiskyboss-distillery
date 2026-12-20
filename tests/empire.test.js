'use strict';
/* Empire + Data modules tests: portfolio, house-legacy, quality-lab,
   catalog-explorer. Node, no dependencies. Run: node tests/empire.test.js */
global.window = global;
global.DISTILLERY_MODULES = [];

var portfolio = require('../modules/portfolio.js');
var legacy = require('../modules/house-legacy.js');
var quality = require('../modules/quality-lab.js');
var explorer = require('../modules/catalog-explorer.js');
var engine = require('../js/engine.js');

var assertions = 0, failures = 0;
function ok(cond, label) {
  assertions++;
  if (!cond) { failures++; console.log('FAIL: ' + label); }
}
function eq(a, b, label) { ok(a === b, label + ' (got ' + a + ', want ' + b + ')'); }
function near(a, b, tol, label) {
  ok(Math.abs(a - b) <= tol, label + ' (got ' + a + ', want ~' + b + ')');
}
function between(v, lo, hi, label) {
  ok(isFinite(v) && v >= lo && v <= hi,
    label + ' (got ' + v + ', want ' + lo + '..' + hi + ')');
}

/* ---------------- Registration shape ---------------- */
var mods = [portfolio, legacy, quality, explorer];
var expected = [
  ['portfolio', 'Empire'], ['house-legacy', 'Empire'],
  ['quality-lab', 'Empire'], ['catalog-explorer', 'Data']
];
mods.forEach(function (mod, i) {
  eq(mod.id, expected[i][0], 'module id ' + i);
  eq(mod.group, expected[i][1], 'module group ' + mod.id);
  ok(typeof mod.title === 'string' && mod.title.length > 0, mod.id + ' title');
  ok(typeof mod.icon === 'string' && mod.icon.length > 0, mod.id + ' icon');
  ok(typeof mod.desc === 'string' && mod.desc.length > 10, mod.id + ' desc');
  eq(typeof mod.mount, 'function', mod.id + ' mount is function');
  ok(mod.api && typeof mod.api === 'object', mod.id + ' api object');
  var fns = Object.keys(mod.api).filter(function (k) {
    return typeof mod.api[k] === 'function';
  });
  ok(fns.length >= 6, mod.id + ' api has >=6 functions (' + fns.length + ')');
});
eq(global.DISTILLERY_MODULES.length, 4, 'all four modules registered');
expected.forEach(function (pair) {
  ok(global.DISTILLERY_MODULES.some(function (m) { return m.id === pair[0]; }),
    'registry contains ' + pair[0]);
});
['portfolioValue', 'monteCarloPaths', 'riskMetrics', 'diversification',
 'sellCask', 'strategyBacktest'].forEach(function (name) {
  eq(typeof portfolio.api[name], 'function', 'portfolio.api.' + name);
});
['legacyScore', 'styleEvolution', 'milestoneCheck', 'eraName',
 'reputationPath', 'succession'].forEach(function (name) {
  eq(typeof legacy.api[name], 'function', 'legacy.api.' + name);
});
['assaySample', 'detectFaults', 'consistencyScore', 'correctionPlan',
 'measurementNoise', 'qcReport'].forEach(function (name) {
  eq(typeof quality.api[name], 'function', 'quality.api.' + name);
});
['catalogStats', 'searchCatalog', 'sampleCatalog', 'watchlistFromRows',
 'lexiconNotes', 'catalogSummary'].forEach(function (name) {
  eq(typeof explorer.api[name], 'function', 'explorer.api.' + name);
});

/* ---------------- Portfolio fixtures ---------------- */
function cask(id, region, caskType, age, qual, cost) {
  return { id: id, source: 'Fictional ' + id, region: region, caskType: caskType,
    ageYears: age, volumeL: 200, quality: qual, profile: null,
    spiritAbv: 63.5, costBasis: cost };
}
var market = { hype: 1.1, sherryShortage: 0.4 };
var casks = [
  cask('A1', 'Speyside-style', 'First-fill bourbon barrel', 4, 72, 4000),
  cask('A2', 'Islay-style', 'Refill bourbon barrel', 9, 80, 9000),
  cask('A3', 'Highland-style', 'First-fill sherry butt', 16, 88, 20000),
  cask('A4', 'Taiwan-style', 'Port pipe', 7, 76, 8000),
  cask('A5', 'Japanese-style', 'Mizunara-style oak', 21, 92, 35000),
  cask('A6', 'Lowland-style', 'Wine barrique', 12, 68, 7000)
];

var val = portfolio.api.portfolioValue(casks, market);
ok(val.total >= 0, 'portfolio value >= 0');
eq(val.count, 6, 'portfolio count');
var lineSum = val.lines.reduce(function (s, l) { return s + l.value; }, 0);
near(lineSum, val.total, 0.001, 'line values sum to total');
var shareSum = val.lines.reduce(function (s, l) { return s + l.share; }, 0);
near(shareSum, 1, 1e-9, 'shares sum to 1');
eq(val.costBasis, 83000, 'cost basis sums');
near(val.unrealized, val.total - val.costBasis, 0.001, 'unrealized = total - cost');
val.lines.forEach(function (l) {
  ok(l.value > 0, 'cask ' + l.id + ' value positive');
  eq(l.value, engine.caskPrice(
    casks.filter(function (c) { return c.id === l.id; })[0], market),
    'cask ' + l.id + ' priced via engine.caskPrice');
});
var regionSum = Object.keys(val.byRegion).reduce(function (s, k) {
  return s + val.byRegion[k];
}, 0);
near(regionSum, val.total, 0.001, 'byRegion sums to total');
var ageSum = Object.keys(val.byAgeBand).reduce(function (s, k) {
  return s + val.byAgeBand[k];
}, 0);
near(ageSum, val.total, 0.001, 'byAgeBand sums to total');
between(val.weightedAge, 4, 21, 'weighted age within holdings');
between(val.weightedQuality, 68, 92, 'weighted quality within holdings');
var emptyVal = portfolio.api.portfolioValue([], market);
eq(emptyVal.total, 0, 'empty portfolio value 0');
eq(emptyVal.count, 0, 'empty portfolio count 0');
ok(portfolio.api.portfolioValue(casks, { hype: 2, sherryShortage: 0.4 }).total >
   val.total, 'higher hype raises valuation');
ok(portfolio.api.portfolioValue(casks, { hype: 1.1, sherryShortage: 1 }).total >
   portfolio.api.portfolioValue(casks, { hype: 1.1, sherryShortage: 0 }).total,
  'sherry shortage raises sherry cask valuation');

/* Monte Carlo: deterministic, finite, sane ordering */
var mc1 = portfolio.api.monteCarloPaths(casks, market, { years: 10, paths: 120, seed: 42 });
var mc2 = portfolio.api.monteCarloPaths(casks, market, { years: 10, paths: 120, seed: 42 });
var mc3 = portfolio.api.monteCarloPaths(casks, market, { years: 10, paths: 120, seed: 43 });
eq(mc1.paths.length, 120, 'MC path count');
eq(mc1.paths[0].length, 11, 'MC path length years+1');
near(mc1.paths[0][0], val.total, 0.001, 'MC starts at portfolio value');
eq(JSON.stringify(mc1.final), JSON.stringify(mc2.final), 'MC deterministic for same seed');
ok(JSON.stringify(mc1.final) !== JSON.stringify(mc3.final), 'MC differs for other seed');
ok(mc1.paths.every(function (p) {
  return p.every(function (v) { return isFinite(v) && v >= 0; });
}), 'MC paths finite and non-negative');
ok(mc1.final.p10 <= mc1.final.p50 && mc1.final.p50 <= mc1.final.p90,
  'MC percentiles ordered');
between(mc1.probLoss, 0, 1, 'MC probLoss in [0,1]');
between(mc1.probDouble, 0, 1, 'MC probDouble in [0,1]');
ok(isFinite(mc1.medianCagr), 'MC median CAGR finite');
eq(mc1.bands.length, 11, 'MC bands per year');
ok(mc1.bands.every(function (b) { return b.p10 <= b.p50 && b.p50 <= b.p90; }),
  'MC bands ordered');
var mcEmpty = portfolio.api.monteCarloPaths([], market, { years: 5, paths: 10, seed: 1 });
eq(mcEmpty.final.p50, 0, 'MC of empty portfolio stays 0');

/* Risk metrics bounds */
var risk = portfolio.api.riskMetrics(casks, market, { seed: 7, paths: 80 });
between(risk.volatility, 0, 1.5, 'risk volatility bounded');
between(risk.maxDrawdown, 0, 1, 'risk drawdown in [0,1]');
between(risk.worstDrawdown, 0, 1, 'risk worst drawdown in [0,1]');
between(risk.hhi, 0, 1, 'risk HHI in [0,1]');
between(risk.var95, 0, 1, 'risk VaR95 in [0,1]');
between(risk.cvar95, risk.var95 - 1e-9, 1, 'risk CVaR95 >= VaR95');
between(risk.riskScore, 0, 100, 'risk score 0..100');
ok(risk.betaToHype > 0.5 && risk.betaToHype < 1.5, 'hype beta near 1');
var seriesRisk = portfolio.api.riskMetrics([100, 110, 99, 121, 60, 90]);
between(seriesRisk.volatility, 0, 2, 'series volatility bounded');
near(seriesRisk.maxDrawdown, (121 - 60) / 121, 1e-9, 'series max drawdown exact');
eq(portfolio.api.maxDrawdownOf([1, 2, 3, 4]), 0, 'rising series has no drawdown');

/* Diversification */
var div = portfolio.api.diversification(casks, market);
between(div.score, 0, 100, 'diversification score 0..100');
eq(div.regionCount, 6, 'six regions held');
ok(div.effectiveRegions > 2, 'effective regions > 2 for spread portfolio');
var concentrated = portfolio.api.diversification(
  [cask('X1', 'Islay-style', 'Refill bourbon barrel', 10, 80, 1000),
   cask('X2', 'Islay-style', 'Refill bourbon barrel', 11, 81, 1000),
   cask('X3', 'Islay-style', 'Refill bourbon barrel', 12, 82, 1000),
   cask('X4', 'Islay-style', 'Refill bourbon barrel', 13, 83, 1000)], market);
ok(concentrated.score < div.score, 'concentrated portfolio scores lower');
ok(concentrated.warnings.length > 0, 'concentrated portfolio warns');
eq(portfolio.api.diversification([], market).score, 0, 'empty diversification 0');

/* Selling: pure and ctx forms */
var sale = portfolio.api.sellCask(casks, 'A3', market);
ok(sale.sold, 'sellCask sold');
eq(sale.remaining.length, 5, 'sellCask remaining count');
eq(casks.length, 6, 'pure sellCask does not mutate input');
ok(sale.proceeds > 0 && sale.proceeds < sale.headline, 'proceeds net of fee');
near(sale.fee, Math.round(sale.headline * 0.02), 0.001, '2% broker fee');
near(sale.gain, sale.proceeds - sale.costBasis, 0.001, 'sale gain arithmetic');
var noSale = portfolio.api.sellCask(casks, 'NOPE', market);
ok(!noSale.sold && noSale.proceeds === 0, 'selling missing cask fails cleanly');
var earned = 0;
var ctx = { state: { casks: casks.slice(), market: market },
  earn: function (amt) { earned += amt; }, log: function () {}, save: function () {} };
var ctxSale = portfolio.api.sellCask(ctx, 'A1');
ok(ctxSale.sold && ctx.state.casks.length === 5, 'ctx sell removes cask');
near(earned, ctxSale.proceeds, 0.001, 'ctx sell earns proceeds');

/* Strategy backtest */
var bt1 = portfolio.api.strategyBacktest({ years: 20, startCash: 250000, seed: 99 });
var bt2 = portfolio.api.strategyBacktest({ years: 20, startCash: 250000, seed: 99 });
eq(bt1.winner, bt2.winner, 'backtest deterministic winner');
['buyYoungSellMature', 'buyMatureHold', 'cash'].forEach(function (name) {
  var s = bt1.strategies[name];
  ok(isFinite(s.finalNetWorth) && s.finalNetWorth > 0, name + ' final worth positive');
  ok(isFinite(s.cagr), name + ' CAGR finite');
  between(s.maxDrawdown, 0, 1, name + ' drawdown bounded');
  eq(s.series.length, 21, name + ' series length');
});
ok(bt1.strategies.cash.finalNetWorth > 250000, 'cash grows at cash rate');
ok(bt1.strategies.buyYoungSellMature.trades > 0, 'young strategy trades');
ok(['buyYoungSellMature', 'buyMatureHold', 'cash'].indexOf(bt1.winner) >= 0,
  'winner is a strategy');

/* ---------------- House legacy ---------------- */
var houseStyle = { fruit: 0.6, peat: 0.2, oak: 0.5, sweet: 0.6 };
function release(name, year, profile, score) {
  return { name: name, year: year, profile: profile, criticScore: score,
    quality: score, bottlePrice: 120 };
}
var fruity = { ester: 1.0, aldehyde: 0.1, lactone: 0.4, phenol: 0.1,
  vanillin: 0.5, tannin: 0.35, sulfur: 0.03, acid: 0.35,
  alcoholHeat: 0.4, sugarSweet: 0.7 };
var peaty = { ester: 0.45, aldehyde: 0.08, lactone: 0.35, phenol: 1.3,
  vanillin: 0.45, tannin: 0.5, sulfur: 0.05, acid: 0.25,
  alcoholHeat: 0.44, sugarSweet: 0.55 };
var baseState = { year: 2026, reputation: 50, brandValue: 100000,
  houseStyle: houseStyle, brand: { name: 'WhiskyBoss IB' },
  casks: [], releases: [], awards: [], ledger: [] };
var richState = { year: 2051, reputation: 88, brandValue: 4200000,
  houseStyle: houseStyle, brand: { name: 'WhiskyBoss IB' },
  casks: casks,
  releases: [release('First Fable', 2027, fruity, 84),
    release('Smoke Story', 2032, peaty, 89),
    release('Orchard Ember', 2040, fruity, 91),
    release('Old Ledger', 2048, peaty, 93)],
  awards: [{ name: 'Fictional Gold', year: 2035 },
    { name: 'Imaginary Trophy', year: 2044 }],
  ledger: [{ year: 2040, type: 'earn', amount: 150000, label: 'Auction lot' }] };

var legacyBase = legacy.api.legacyScore(baseState);
var legacyRich = legacy.api.legacyScore(richState);
between(legacyBase.score, 0, 100, 'legacy base score bounded');
between(legacyRich.score, 0, 100, 'legacy rich score bounded');
ok(legacyRich.score > legacyBase.score, 'richer house has higher legacy score');
var moreRep = legacy.api.legacyScore(Object.assign({}, richState, { reputation: 95 }));
ok(moreRep.score >= legacyRich.score, 'legacy monotonic in reputation');
var moreReleases = legacy.api.legacyScore(Object.assign({}, richState, {
  releases: richState.releases.concat([release('Extra', 2050, fruity, 90)])
}));
ok(moreReleases.score >= legacyRich.score, 'legacy monotonic in releases');
var moreAwards = legacy.api.legacyScore(Object.assign({}, richState, {
  awards: richState.awards.concat([{ name: 'Another', year: 2050 }])
}));
ok(moreAwards.score >= legacyRich.score, 'legacy monotonic in awards');
Object.keys(legacyRich.components).forEach(function (k) {
  between(legacyRich.components[k], 0, 1, 'legacy component ' + k + ' in [0,1]');
});
eq(legacyRich.houseAge, 25, 'house age from year');

var evolution = legacy.api.styleEvolution(richState);
eq(evolution.points.length, 4, 'style evolution points');
eq(evolution.points[0].year, 2027, 'style evolution sorted by year');
['fruit', 'peat', 'oak', 'sweet'].forEach(function (axis) {
  between(evolution.current[axis], 0, 1, 'current style ' + axis + ' in [0,1]');
  ok(isFinite(evolution.drift[axis]), 'drift ' + axis + ' finite');
});
between(evolution.consistency, 0, 1, 'consistency in [0,1]');
ok(evolution.summary.length > 10, 'evolution summary present');
var emptyEvolution = legacy.api.styleEvolution(baseState);
eq(emptyEvolution.points.length, 0, 'empty evolution has no points');
near(emptyEvolution.current.fruit, 0.6, 1e-9, 'empty evolution falls back to house style');

var milestones = legacy.api.milestoneCheck(richState);
eq(milestones.totalCount, milestones.milestones.length, 'milestone total matches');
ok(milestones.achievedCount > 0, 'rich house achieved milestones');
ok(milestones.achievedCount < milestones.totalCount, 'rich house still has goals');
milestones.milestones.forEach(function (m) {
  between(m.progress, 0, 1, 'milestone ' + m.id + ' progress bounded');
  eq(m.achieved, m.value >= m.target, 'milestone ' + m.id + ' achieved flag');
});
ok(milestones.next.length <= 3, 'next milestones capped at 3');
between(milestones.completion, 0, 1, 'milestone completion bounded');
eq(legacy.api.milestoneCheck(baseState).achievedCount, 0,
  'new house has no milestones yet');

var era1 = legacy.api.eraName(richState);
var era2 = legacy.api.eraName(richState);
eq(era1, era2, 'era name deterministic');
ok(/2050s/.test(era1), 'era name carries decade');
ok(legacy.api.eraName(2028).length > 5, 'era name from bare year');
var eraInfo = legacy.api.eraInfo(2043, { houseStyle: houseStyle });
eq(eraInfo.decade, 2040, 'era decade computed');
between(eraInfo.houseAge, 17, 17, 'era house age');

var path1 = legacy.api.reputationPath(richState, { years: 25, seed: 5 });
var path2 = legacy.api.reputationPath(richState, { years: 25, seed: 5 });
eq(path1.length, 26, 'reputation path length years+1');
eq(JSON.stringify(path1), JSON.stringify(path2), 'reputation path deterministic');
ok(path1.every(function (p) {
  return p.reputation >= 0 && p.reputation <= 100 && p.brandValue >= 10000;
}), 'reputation path bounded');
eq(path1[0].year, 2051, 'reputation path starts today');

var succession = legacy.api.succession(richState);
ok(succession.heir.name.length > 3, 'heir named');
between(succession.readinessScore, 0, 100, 'succession readiness bounded');
ok(succession.recommendedYear > richState.year, 'handover in the future');
ok(succession.transitionPlan.length >= 4, 'transition plan steps');
ok(succession.risks.length >= 1, 'succession risks listed');
eq(legacy.api.succession(richState).heir.name, succession.heir.name,
  'heir deterministic for house');
ok(legacy.api.timelineEvents(richState).length >= 8, 'timeline events built');
ok(legacy.api.decadeSummary(richState).length >= 3, 'decade summary built');

/* ---------------- Quality lab ---------------- */
var rng = engine.mulberry32(1234);
for (var i = 0; i < 40; i++) {
  var reading = quality.api.measurementNoise(0.5, rng, { compound: 'ester' });
  between(reading, 0.5 * 0.55 - 0.008, 0.5 * 1.6 + 0.024,
    'noise reading bounded #' + i);
}
eq(quality.api.measurementNoise(0, engine.mulberry32(1), { compound: 'sulfur' }) >= 0,
  true, 'noise of zero never negative');
var noiseA = quality.api.measurementNoise(0.8, engine.mulberry32(9), { compound: 'tannin' });
var noiseB = quality.api.measurementNoise(0.8, engine.mulberry32(9), { compound: 'tannin' });
eq(noiseA, noiseB, 'noise deterministic with seeded rng');
ok(quality.api.noiseSigma('sulfur', 0.5) > quality.api.noiseSigma('vanillin', 0.5),
  'sulfur assay noisier than vanillin');

var target = quality.api.targetProfileFromStyle(houseStyle);
engine.COMPOUNDS.forEach(function (c) {
  ok(isFinite(target[c]) && target[c] >= 0, 'target ' + c + ' sane');
});
ok(quality.api.targetProfileFromStyle({ fruit: 0.5, peat: 1, oak: 0.5, sweet: 0.5 }).phenol >
   quality.api.targetProfileFromStyle({ fruit: 0.5, peat: 0, oak: 0.5, sweet: 0.5 }).phenol,
  'peatier style targets more phenol');

var assay1 = quality.api.assaySample(target, { seed: 31, replicates: 6 });
var assay2 = quality.api.assaySample(target, { seed: 31, replicates: 6 });
eq(assay1.replicates.length, 6, 'assay replicate count');
eq(JSON.stringify(assay1.measured), JSON.stringify(assay2.measured),
  'assay deterministic with seed');
engine.COMPOUNDS.forEach(function (c) {
  ok(assay1.measured[c] >= 0, 'measured ' + c + ' non-negative');
  ok(assay1.stats[c].sd >= 0, 'assay sd ' + c + ' non-negative');
  near(assay1.stats[c].trueValue, target[c], 1e-9, 'assay truth ' + c);
});
between(assay1.precision, 0, 1, 'assay precision bounded');
ok(assay1.distanceFromTruth < 0.35, 'measured profile near truth');
between(assay1.estimatedScore, 1, 100, 'estimated score bounded');

function profileWith(patch) {
  var p = Object.assign({}, target);
  Object.keys(patch).forEach(function (k) { p[k] = patch[k]; });
  return p;
}
var cleanFaults = quality.api.detectFaults(target);
eq(cleanFaults.length, 0, 'house target has no faults');
var sulfurFaults = quality.api.detectFaults(profileWith({ sulfur: 0.95 }));
ok(sulfurFaults.some(function (f) { return f.id === 'sulfur'; }),
  'high sulfur triggers sulfur fault');
eq(sulfurFaults[0].id, 'sulfur', 'sulfur is the leading fault');
between(sulfurFaults[0].severity, 0.5, 1, 'severe sulfur severity high');
var oakFaults = quality.api.detectFaults(profileWith({ tannin: 1.55 }));
ok(oakFaults.some(function (f) { return f.id === 'over-oak'; }),
  'high tannin triggers over-oak fault');
var soapyFaults = quality.api.detectFaults(profileWith({ lactone: 1.3, acid: 0.08 }));
ok(soapyFaults.some(function (f) { return f.id === 'soapy'; }),
  'lactone excess with low acid triggers soapy fault');
ok(quality.api.soapyIndex(profileWith({ lactone: 1.3, acid: 0.08 })) >
   quality.api.soapyIndex(target), 'soapy index separates soapy sample');
var rawFaults = quality.api.detectFaults(profileWith({ aldehyde: 0.9, alcoholHeat: 1.0 }));
ok(rawFaults.some(function (f) { return f.id === 'raw-spirit'; }), 'raw fault triggers');
ok(rawFaults.some(function (f) { return f.id === 'fiery'; }), 'fiery fault triggers');
sulfurFaults.concat(oakFaults).forEach(function (f) {
  between(f.severity, 0, 1, 'fault ' + f.id + ' severity bounded');
  ok(f.advice.length > 10, 'fault ' + f.id + ' has advice');
});

var onStyle = quality.api.consistencyScore(target, houseStyle);
eq(onStyle.score, 100, 'target profile scores 100 consistency');
near(onStyle.distance, 0, 1e-9, 'target distance zero');
var offStyle = quality.api.consistencyScore(profileWith({ phenol: 1.5, ester: 0.1 }),
  houseStyle);
ok(offStyle.score < onStyle.score, 'off-style profile scores lower');
between(offStyle.score, 0, 100, 'consistency score bounded');
eq(offStyle.deviations.length, engine.COMPOUNDS.length, 'deviation per compound');
ok(offStyle.worst.absDelta >= offStyle.deviations[1].absDelta,
  'worst deviation first');

var faulty = profileWith({ sulfur: 0.9, tannin: 1.4 });
var plan = quality.api.correctionPlan(faulty, houseStyle);
ok(plan.actions.length >= 1, 'correction plan has actions');
ok(plan.predictedScore >= plan.currentScore, 'correction improves consistency');
ok(plan.predictedDistance <= plan.currentDistance + 1e-9,
  'correction reduces distance');
between(plan.baseShare, 0.55, 1, 'correction keeps majority base spirit');
ok(plan.faultsAfter.length <= plan.faultsBefore.length,
  'correction does not add faults');
engine.COMPOUNDS.forEach(function (c) {
  ok(plan.predictedProfile[c] >= 0, 'predicted ' + c + ' non-negative');
});
var cleanPlan = quality.api.correctionPlan(target, houseStyle);
eq(cleanPlan.currentScore, 100, 'clean plan current score 100');
ok(cleanPlan.predictedScore >= 95, 'clean plan stays on style');

var reportGood = quality.api.qcReport(target, houseStyle, { seed: 3 });
ok(reportGood.pass, 'house target passes QC');
ok(['A', 'B'].indexOf(reportGood.grade) >= 0, 'house target grade A/B');
var reportBad = quality.api.qcReport(
  profileWith({ sulfur: 1.1, tannin: 1.6, aldehyde: 0.9 }), houseStyle, { seed: 3 });
ok(!reportBad.pass || reportBad.grade === 'C' || reportBad.grade === 'D',
  'faulty sample does not cleanly pass');
ok(reportBad.faultCount >= 2, 'faulty report counts faults');
ok(reportBad.summary.length > 20, 'QC summary present');
eq(reportBad.consistency.deviations.length, 10, 'QC deviations complete');

/* ---------------- Catalog explorer ---------------- */
var marketCat = {
  title: 'Fictional Cask Market',
  fields: ['distillery', 'region', 'caskType', 'ageYears', 'price', 'quality'],
  rows: [
    ['Glen Fictional', 'Speyside-style', 'First-fill bourbon barrel', 12, 14000, 88],
    ['Port Imaginary', 'Islay-style', 'Refill bourbon barrel', 8, 9000, 79],
    ['Castle Makebelieve', 'Highland-style', 'First-fill sherry butt', 18, 26000, 91],
    ['Glen Fictional', 'Speyside-style', 'Port pipe', 6, 6500, 74],
    ['Isle of Fable', 'Island-style', 'Wine barrique', 15, 17000, 85],
    ['Lowfield Invented', 'Lowland-style', 'Refill sherry butt', 21, 24000, 90]
  ]
};
var stats = explorer.api.catalogStats(marketCat);
eq(stats.rows, 6, 'catalog row count');
eq(stats.fieldCount, 6, 'catalog field count');
ok(stats.numericFields.indexOf('price') >= 0, 'price detected numeric');
ok(stats.numericFields.indexOf('ageYears') >= 0, 'age detected numeric');
ok(stats.textFields.indexOf('region') >= 0, 'region detected text');
var priceStats = stats.numeric.filter(function (s) { return s.field === 'price'; })[0];
near(priceStats.mean, (14000 + 9000 + 26000 + 6500 + 17000 + 24000) / 6, 0.001,
  'price mean exact');
eq(priceStats.min, 6500, 'price min');
eq(priceStats.max, 26000, 'price max');
ok(priceStats.sd > 0, 'price sd positive');
var regionStats = stats.text.filter(function (s) { return s.field === 'region'; })[0];
eq(regionStats.distinct, 5, 'region distinct count');
eq(explorer.api.catalogStats(null).rows, 0, 'null catalog stats safe');
eq(explorer.api.catalogStats({ title: 'Empty', fields: ['a'], rows: [] }).rows, 0,
  'empty catalog stats safe');

eq(explorer.api.searchCatalog(marketCat, 'glen fictional').length, 2,
  'search finds both Glen rows');
eq(explorer.api.searchCatalog(marketCat, 'SHERRY').length, 2,
  'search is case-insensitive');
eq(explorer.api.searchCatalog(marketCat, 'no-such-thing').length, 0,
  'search miss returns empty');
eq(explorer.api.searchCatalog(marketCat, '', 3).length, 3,
  'empty search browses with limit');
eq(explorer.api.searchCatalog(marketCat, 'style', 2).length, 2,
  'search respects limit');

var sample1 = explorer.api.sampleCatalog(marketCat, 4, 777);
var sample2 = explorer.api.sampleCatalog(marketCat, 4, 777);
eq(sample1.length, 4, 'sample size');
eq(JSON.stringify(sample1), JSON.stringify(sample2), 'sample deterministic with seed');
var sampleKeys = sample1.map(function (r) { return r.join('|'); });
eq(new Set(sampleKeys).size, 4, 'sample rows unique');
eq(explorer.api.sampleCatalog(marketCat, 99, 1).length, 6,
  'sample capped at catalog size');
eq(explorer.api.sampleCatalog(marketCat, 0, 1).length, 0, 'sample of zero');

var watch = explorer.api.watchlistFromRows(marketCat, null, 4);
eq(watch.length, 4, 'watchlist limited');
ok(watch[0].score >= watch[1].score && watch[1].score >= watch[2].score,
  'watchlist sorted by score');
watch.forEach(function (w) {
  between(w.score, 0, 100, 'watchlist score bounded for ' + w.label);
  ok(w.label.length > 0, 'watchlist label present');
  ok(w.reason.length > 0, 'watchlist reason present');
});
ok(watch.some(function (w) { return w.region && /style/.test(w.region); }),
  'watchlist carries region');
var watchFromRows = explorer.api.watchlistFromRows(marketCat.rows, marketCat.fields, 2);
eq(watchFromRows.length, 2, 'watchlist from bare rows + fields');
eq(explorer.api.watchlistFromRows([], null).length, 0, 'watchlist of nothing');

var lexiconCat = {
  title: 'Fictional Tasting Lexicon',
  fields: ['term', 'category', 'definition', 'intensity'],
  rows: [
    ['pear drops', 'fruit', 'boiled-sweet pear ester note', 0.7],
    ['bonfire smoke', 'peat', 'dry woodsmoke over embers', 0.9],
    ['vanilla custard', 'oak', 'sweet vanilla with cream', 0.6],
    ['struck match', 'sulfur', 'brief flinty sulfur spark', 0.3]
  ]
};
var notes = explorer.api.lexiconNotes(lexiconCat, 55, 3);
eq(notes.length, 3, 'lexicon notes sampled');
notes.forEach(function (n) {
  ok(n.term.length > 0, 'lexicon term present');
  ok(n.usage.indexOf(n.term) >= 0, 'lexicon usage quotes term');
});
var allNotes = explorer.api.lexiconNotes(lexiconCat);
eq(allNotes.length, 4, 'lexicon notes all rows without n');
eq(allNotes[0].term, 'pear drops', 'lexicon first term');
eq(allNotes[0].category, 'fruit', 'lexicon category parsed');

var summary = explorer.api.catalogSummary(marketCat);
eq(summary.rows, 6, 'summary row count');
ok(summary.headline.indexOf('Fictional Cask Market') >= 0, 'summary headline titled');
ok(summary.headline.indexOf('6 rows') >= 0, 'summary headline counts rows');
eq(summary.sample.length, 3, 'summary sample of three');
ok(summary.numericFields.length >= 3, 'summary numeric fields listed');

console.log('empire: ' + assertions + ' assertions, ' + failures + ' failures');
if (failures > 0) process.exit(1);
