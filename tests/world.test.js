'use strict';
/* WhiskyBoss Distillery + IB — World modules tests (Node, no deps).
 * Covers flavor-chemistry, regions-water, market-finance, awards-visitor.
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32 */
global.window = global;
global.DISTILLERY_MODULES = [];

var E = require('../js/engine.js');
var flavor = require('../modules/flavor-chemistry.js');
var regions = require('../modules/regions-water.js');
var market = require('../modules/market-finance.js');
var awards = require('../modules/awards-visitor.js');

var assertions = 0, failures = 0;
function ok(cond, msg) {
  assertions++;
  if (!cond) { failures++; console.log('FAIL: ' + msg); }
}
function approx(a, b, tol, msg) {
  ok(Math.abs(a - b) <= tol, msg + ' (' + a + ' vs ' + b + ')');
}
function between(v, lo, hi, msg) {
  ok(v >= lo && v <= hi, msg + ' (' + v + ' not in [' + lo + ',' + hi + '])');
}

/* ---- registration contract ---- */
[flavor, regions, market, awards].forEach(function (m) {
  ok(m.group === 'World', m.id + ' group World');
  ok(typeof m.mount === 'function', m.id + ' mount fn');
  ok(Object.keys(m.api).length >= 6, m.id + ' api >=6');
  ok(global.DISTILLERY_MODULES.indexOf(m) >= 0, m.id + ' registered');
});
ok(flavor.id === 'flavor-chemistry', 'flavor id');
ok(regions.id === 'regions-water', 'regions id');
ok(market.id === 'market-finance', 'market id');
ok(awards.id === 'awards-visitor', 'awards id');

/* ================= flavor-chemistry ================= */
var F = flavor.api;
var allCompounds = F.compoundInfo();
ok(allCompounds.length === E.COMPOUNDS.length, 'compoundInfo lists all');
allCompounds.forEach(function (c) {
  ok(!!c.formula && !!c.source && !!c.descriptor, c.id + ' has chemistry info');
  ok(c.threshold > 0 && c.threshold < 1, c.id + ' threshold sane');
  between(c.volatility, 0, 1, c.id + ' volatility bounds');
  between(c.waterAffinity, 0, 1, c.id + ' waterAffinity bounds');
  ok(c.noteBands.length >= 3, c.id + ' note bands');
});
ok(F.compoundInfo('nonsense') === null, 'unknown compound null');
ok(F.compoundInfo('phenol').exemplar.length > 0, 'phenol exemplar');

var preset = F.presetProfiles();
ok(preset.length >= 5, 'presets exist');
var base = preset[1].profile;

/* perception bounds + monotonicity in concentration */
[0, 0.2, 0.5, 1, 1.6, 2.5].forEach(function (level) {
  var p = E.zeroProfile(); p.ester = level; p.phenol = level / 2;
  var perc = F.perceptionModel(p, { abv: 46, tempC: 20, dilution: 0 });
  E.COMPOUNDS.forEach(function (c) {
    between(perc.perceived[c], 0, 2.6, 'perceived bounds ' + c + '@' + level);
  });
  between(perc.intensity, 0, 100, 'intensity bounds');
  between(perc.balance, 0, 100, 'balance bounds');
});
var prevEster = -1, monotonic = true;
[0, 0.1, 0.25, 0.5, 0.9, 1.4, 2].forEach(function (level) {
  var p = E.zeroProfile(); p.ester = level;
  var v = F.perceptionModel(p).perceived.ester;
  if (v < prevEster) monotonic = false;
  prevEster = v;
});
ok(monotonic, 'perception monotonic in ester concentration');
/* saturation: second doubling adds less than first */
var sat1 = F.perceptionModel({ ester: 0.4 }).perceived.ester -
  F.perceptionModel({ ester: 0.2 }).perceived.ester;
var sat2 = F.perceptionModel({ ester: 1.6 }).perceived.ester -
  F.perceptionModel({ ester: 0.8 }).perceived.ester;
ok(sat2 < sat1 * 1.6, 'perception saturates');
/* temperature lifts volatile aroma */
ok(F.perceptionModel(base, { tempC: 30 }).perceived.ester >
   F.perceptionModel(base, { tempC: 10 }).perceived.ester,
  'warmth lifts ester perception');
/* dilution reduces heat */
ok(F.perceptionModel(base, { abv: 55, dilution: 0.35 }).heat <
   F.perceptionModel(base, { abv: 55, dilution: 0 }).heat,
  'dilution reduces perceived heat');
ok(F.perceptionModel(base).dominant !== null, 'dominant compound named');

var cmpSame = F.compareProfiles(base, base);
approx(cmpSame.similarity, 100, 0.01, 'identical profiles 100% similar');
approx(cmpSame.distance, 0, 1e-9, 'identical profiles zero distance');
var cmpDiff = F.compareProfiles(preset[2].profile, preset[4].profile);
ok(cmpDiff.similarity < cmpSame.similarity, 'different profiles less similar');
between(cmpDiff.similarity, 0, 100, 'similarity bounds');
ok(cmpDiff.diffs.length === E.COMPOUNDS.length, 'compare diffs complete');
ok(cmpDiff.diffs[0].absDelta >= cmpDiff.diffs[9].absDelta, 'diffs sorted desc');
approx(F.compareProfiles(base, preset[0].profile).distance,
  F.compareProfiles(preset[0].profile, base).distance, 1e-9, 'distance symmetric');

var dil = F.dilutionEffect(base, 55, 43);
approx(dil.factor, 43 / 55, 0.001, 'dilution factor');
ok(dil.heatChange < 0, 'dilution heat change negative');
ok(dil.waterAddedPer100ml > 20 && dil.waterAddedPer100ml < 35, 'water added sane');
E.COMPOUNDS.forEach(function (c) {
  approx(dil.profile[c], base[c] * 43 / 55, 0.001, 'diluted concentration ' + c);
});
var dilNone = F.dilutionEffect(base, 46, 46);
approx(dilNone.factor, 1, 1e-9, 'no dilution factor 1');
approx(dilNone.heatChange, 0, 0.001, 'no dilution no heat change');
ok(F.dilutionEffect(base, 46, 60).toAbv === 46, 'cannot un-dilute');
ok(F.dilutionEffect(base, 60, 35).heatChange <
   F.dilutionEffect(base, 60, 50).heatChange, 'more water, less heat');

/* peat scale */
var peatBands = F.peatScale();
ok(peatBands.length >= 5, 'peat bands listed');
ok(F.peatScale(0).label === 'Unpeated', '0 ppm unpeated');
ok(F.peatScale(0).intensity === 0, '0 ppm intensity 0');
var prevIntensity = -1, peatMono = true;
[0, 2, 8, 15, 25, 40, 60, 90].forEach(function (ppm) {
  var s = F.peatScale(ppm);
  if (s.intensity < prevIntensity) peatMono = false;
  prevIntensity = s.intensity;
  between(s.intensity, 0, 10, 'peat intensity bounds ' + ppm);
  ok(s.phenolConcentration >= 0, 'phenol conc non-negative');
});
ok(peatMono, 'peat intensity monotonic');
ok(F.peatScale(45).label !== F.peatScale(2).label, 'peat labels change');
approx(F.peatScale(45).phenolConcentration, 1, 0.01, '45ppm -> phenol 1.0');
ok(F.peatScale(35).note !== null, 'peated note named');

var note1 = F.noteGenerator(base, { name: 'Test' });
var note2 = F.noteGenerator(base, { name: 'Test' });
ok(note1.summary === note2.summary, 'note generator deterministic');
ok(note1.nose.length >= 1 && note1.palate.length >= 1 && note1.finish.length >= 1,
  'note sections populated');
between(note1.score, 1, 100, 'note score bounds');
ok(F.noteGenerator(preset[2].profile).summary !== note1.summary,
  'different spirits, different notes');
var interactions = F.interactionModel(base);
ok(interactions.effects.length >= 6, 'interactions listed');
between(interactions.harmony, 0, 100, 'harmony bounds');
var thresholds = F.thresholdMultiples(base);
ok(thresholds.length === E.COMPOUNDS.length, 'threshold multiples complete');
ok(thresholds[0].multiple >= thresholds[thresholds.length - 1].multiple,
  'threshold multiples sorted');
var advice = F.servingAdvice(base, { abv: 55 });
between(advice.recommended.glassAbv, 20, 55, 'serving advice strength');
ok(advice.restMinutes >= 4, 'rest minutes positive');

/* ================= regions-water ================= */
var R = regions.api;
var names = R.regionNames();
ok(names.length === Object.keys(E.REGIONS).length, 'all engine regions modelled');
var profiles = names.map(function (n) { return R.regionProfile(n); });
profiles.forEach(function (p) {
  ok(p && p.profile, p.name + ' profile synthesized');
  E.COMPOUNDS.forEach(function (c) {
    ok(p.profile[c] >= 0 && p.profile[c] <= 3, p.name + ' ' + c + ' bounds');
  });
  between(p.score, 1, 100, p.name + ' score bounds');
  ok(p.notes.length >= 2, p.name + ' has notes');
});
/* region profiles distinct pairwise */
for (var i = 0; i < profiles.length; i++) {
  for (var j = i + 1; j < profiles.length; j++) {
    ok(E.profileDistance(profiles[i].profile, profiles[j].profile) > 0.08,
      profiles[i].name + ' distinct from ' + profiles[j].name);
  }
}
ok(R.regionProfile('Nowhere-style') === null, 'unknown region null');
var islay = R.regionProfile('Islay-style');
var lowland = R.regionProfile('Lowland-style');
ok(islay.profile.phenol > lowland.profile.phenol + 0.3, 'Islay peatier than Lowland');
ok(R.regionProfile('Speyside-style').profile.ester >
   R.regionProfile('Islay-style').profile.ester, 'Speyside fruitier than Islay');
ok(R.regionProfile('Taiwan-style', { years: 12 }).volumeFactor <
   R.regionProfile('Highland-style', { years: 12 }).volumeFactor,
  'hot warehouse loses more volume');
ok(R.regionProfile('Highland-style', { years: 25 }).quality >=
   R.regionProfile('Highland-style', { years: 5 }).quality - 5,
  'older generally not much worse');

/* water effect direction */
var soft = R.waterEffect({ hardness: 15, peat: 0.05, mineral: 0.1, ph: 6.4 }, base);
var hard = R.waterEffect({ hardness: 280, peat: 0.05, mineral: 0.85, ph: 7.7 }, base);
ok(soft.modifiers.ester > hard.modifiers.ester, 'soft water lifts ester');
ok(hard.modifiers.mouthfeel > soft.modifiers.mouthfeel, 'hard water more mouthfeel');
ok(hard.profile.ester < soft.profile.ester, 'adjusted profile follows modifiers');
var peaty = R.waterEffect({ hardness: 40, peat: 0.95, mineral: 0.2, ph: 5.8 }, base);
var clean = R.waterEffect({ hardness: 40, peat: 0.0, mineral: 0.2, ph: 5.8 }, base);
ok(peaty.profile.phenol > clean.profile.phenol, 'peaty water adds phenol');
ok(peaty.modifiers.phenolAdd > clean.modifiers.phenolAdd, 'phenol modifier direction');
ok(R.waterEffect('Peat Moor Burn').water.peat > 0.8, 'named source resolves');
ok(R.waterEffect({ hardness: 10 }).classification === 'soft', 'soft classification');
ok(R.waterEffect({ hardness: 300 }).classification === 'very hard', 'hard classification');

var sources = R.waterSources();
ok(sources.length >= 6, 'water sources listed');
sources.forEach(function (w) {
  ok(w.hardness >= 0 && w.peat >= 0 && w.peat <= 1, w.name + ' chemistry sane');
  between(w.ph, 4.5, 9, w.name + ' ph sane');
});
ok(R.waterSources('Granite Spring').name === 'Granite Spring', 'source lookup');
ok(R.waterSources('Atlantis') === null, 'unknown source null');

/* climate */
var hot = R.climateModel({ tempC: 24, humidity: 0.8 });
var cold = R.climateModel({ tempC: 8, humidity: 0.8 });
ok(hot.maturationRate > cold.maturationRate, 'warm matures faster');
ok(hot.angelsSharePerYear > cold.angelsSharePerYear, 'warm loses more');
ok(hot.yearsToPeak < cold.yearsToPeak, 'warm peaks sooner');
between(hot.volumeAfter12Years, 0, 1, 'volume factor bounds');
var humid = R.climateModel({ tempC: 11, humidity: 0.9 });
var dry = R.climateModel({ tempC: 11, humidity: 0.45 });
ok(humid.abvAfter12Years < dry.abvAfter12Years, 'humid ABV falls, dry rises');
ok(R.climateModel('Taiwan-style').tempC > R.climateModel('Highland-style').tempC,
  'regional climates differ');
ok(R.climateModel('Nowhere') === null, 'unknown climate region null');

names.forEach(function (n) {
  var ch = R.regionalCharacter(n);
  ok(ch && ch.signature.length >= 2, n + ' character');
  ['fruit', 'peat', 'oak', 'sweet', 'body', 'funk'].forEach(function (k) {
    between(ch.style[k], 0, 100, n + ' style ' + k);
  });
});
ok(R.regionalCharacter('Islay-style').style.peat >
   R.regionalCharacter('Lowland-style').style.peat, 'character peat ordering');
ok(R.regionalCharacter('Nope') === null, 'unknown character null');

/* terroir: ideal water beats mismatched water */
var idealIslay = R.terroirScore('Islay-style', { hardness: 45, peat: 0.9 });
var wrongIslay = R.terroirScore('Islay-style', { hardness: 280, peat: 0 });
ok(idealIslay.score > wrongIslay.score, 'terroir fit rewards matching water');
between(idealIslay.score, 0, 100, 'terroir bounds');
ok(R.terroirScore('Nowhere', {}) === null, 'terroir unknown null');

var seasonal = R.seasonalClimate('Highland-style');
ok(seasonal.months.length === 12, 'seasonal 12 months');
ok(seasonal.warmest.tempC > seasonal.coldest.tempC, 'seasons vary');
var blend = R.regionBlend('Speyside-style', 'Islay-style', 0.5);
ok(blend.distanceToA > 0 && blend.distanceToB > 0, 'blend between parents');
approx(R.regionBlend('Speyside-style', 'Islay-style', 1).distanceToA, 0, 0.01,
  '100% blend equals parent');
ok(R.regionBlend('Nope', 'Islay-style') === null, 'blend unknown null');
var treated = R.waterTreatment({ hardness: 240, peat: 0.8, mineral: 0.8, ph: 7.6 },
  { soften: 0.8, depeat: 0.9 });
ok(treated.after.hardness < treated.before.hardness, 'softening works');
ok(treated.after.peat < treated.before.peat, 'de-peat works');
ok(treated.annualCost > 0, 'treatment costs money');
ok(R.warehouseTypes().length >= 3, 'warehouse types listed');

/* ================= market-finance ================= */
var M = market.api;
var series = M.simulateMarket({ years: 50, seed: 777 });
ok(series.length === 50, 'simulate 50 years');
series.forEach(function (r) {
  ok(r.priceIndex > 0 && r.sherryIndex > 0 && r.bourbonIndex > 0 &&
     r.peatedIndex > 0 && r.oldIndex > 0, 'prices positive ' + r.year);
  between(r.hype, 0.4, 2.6, 'hype bounds ' + r.year);
  between(r.sherryShortage, 0, 1, 'shortage bounds ' + r.year);
  ok(r.demand >= 0, 'demand non-negative');
});
var series2 = M.simulateMarket({ years: 50, seed: 777 });
ok(JSON.stringify(series) === JSON.stringify(series2), 'market deterministic by seed');
ok(JSON.stringify(M.simulateMarket({ years: 10, seed: 1 })) !==
   JSON.stringify(M.simulateMarket({ years: 10, seed: 2 })), 'seed changes path');
ok(series[0].year === 2026 && series[49].year === 2075, 'years sequential');

ok(M.priceIndex({ hype: 1.8 }) > M.priceIndex({ hype: 0.7 }), 'index rises with hype');
ok(M.priceIndex({ segment: 'sherry', sherryShortage: 1 }) >
   M.priceIndex({ segment: 'sherry', sherryShortage: 0 }), 'shortage lifts sherry');
ok(M.priceIndex({ segment: 'old' }) > M.priceIndex({ segment: 'young' }),
  'old segment above young');
ok(M.priceIndex({ hype: 0.3, sherryShortage: 0 }) > 0, 'index never non-positive');
ok(M.priceIndex({ region: 'Japanese-style' }) >
   M.priceIndex({ region: 'Lowland-style' }), 'region hype in index');
ok(M.priceIndex({ ageYears: 30 }) > M.priceIndex({ ageYears: 5 }), 'age lifts index');

var demandLow = M.demandCurve({ price: 70, reputation: 60, hype: 1.1 });
var demandHigh = M.demandCurve({ price: 500, reputation: 60, hype: 1.1 });
ok(demandLow.demand > demandHigh.demand, 'demand falls with price');
ok(M.demandCurve({ price: 140, reputation: 90 }).demand >
   M.demandCurve({ price: 140, reputation: 20 }).demand, 'reputation lifts demand');
ok(M.demandCurve({ price: 140, hype: 1.8 }).demand >
   M.demandCurve({ price: 140, hype: 0.6 }).demand, 'hype lifts demand');
ok(M.demandCurve({ price: 140, ageYears: 25 }).demand >
   M.demandCurve({ price: 140, ageYears: 5 }).demand, 'age lifts demand');
between(demandLow.demand, 0, 1.6, 'demand bounds');
ok(demandLow.points.length >= 8, 'demand curve points');
ok(demandLow.elasticity < 0, 'elasticity negative');
ok(demandLow.revenueOptimalPrice > 0, 'optimal price positive');

/* P&L sums match ledger exactly */
var ledger = [
  { year: 2026, type: 'spend', amount: -50000, label: 'Cask purchase' },
  { year: 2026, type: 'earn', amount: 32000, label: 'Release sales' },
  { year: 2027, type: 'earn', amount: 47500.5, label: 'Release sales' },
  { year: 2027, type: 'spend', amount: -8200.25, label: 'Bottling' },
  { year: 2028, type: 'earn', amount: 12000, label: 'Visitor centre' }
];
var pnl = M.pnlSummary(ledger);
approx(pnl.income, 91500.5, 0.01, 'pnl income sum');
approx(pnl.expenses, 58200.25, 0.01, 'pnl expenses sum');
approx(pnl.income - pnl.expenses, pnl.net, 0.01, 'pnl net identity');
approx(pnl.byYear.reduce(function (s, r) { return s + r.net; }, 0), pnl.net, 0.01,
  'byYear nets sum to total');
approx(pnl.byLabel.reduce(function (s, r) { return s + r.net; }, 0), pnl.net, 0.01,
  'byLabel nets sum to total');
ok(pnl.entries === 5, 'pnl entry count');
ok(pnl.largestIncome.amount === 47500.5, 'largest income found');
ok(M.pnlSummary([]).net === 0, 'empty ledger zero');
ok(M.pnlSummary(null).entries === 0, 'null ledger safe');

var state = { year: 2026, cash: 250000, reputation: 62,
  market: { hype: 1.15, sherryShortage: 0.4 },
  casks: [
    { region: 'Speyside-style', caskType: 'First-fill sherry butt', ageYears: 14, quality: 84, volumeL: 500 },
    { region: 'Islay-style', caskType: 'Refill bourbon barrel', ageYears: 9, quality: 78, volumeL: 200 },
    { region: 'Highland-style', caskType: 'First-fill bourbon barrel', ageYears: 18, quality: 88, volumeL: 200 }
  ],
  releases: [{ name: 'Boss 12', bottlePrice: 140, bottles: 300 }] };
var forecast = M.forecastCashflow(state, 10);
ok(forecast.length === 10, 'forecast length');
forecast.forEach(function (r) {
  ok(r.revenue >= 0 && r.costs >= 0, 'forecast flows non-negative ' + r.year);
  ok(isFinite(r.cash), 'forecast cash finite');
});
approx(forecast[0].net, forecast[0].revenue - forecast[0].costs, 0.01, 'forecast net identity');
var forecast2 = M.forecastCashflow(state, 10);
ok(JSON.stringify(forecast) === JSON.stringify(forecast2), 'forecast deterministic');
ok(M.forecastCashflow({ cash: 1000, casks: [], releases: [] }, 3).length === 3,
  'forecast empty empire');

/* loan math */
var loan = M.loanMath(120000, 0.06, 10);
ok(loan.months === 120, 'loan months');
ok(loan.monthlyPayment > 120000 / 120, 'payment above interest-free');
approx(loan.totalPaid, loan.monthlyPayment * 120, 1.5, 'total paid identity');
approx(loan.totalInterest, loan.totalPaid - 120000, 1.5, 'interest identity');
approx(loan.schedule[loan.schedule.length - 1].balance, 0, 1, 'loan amortises to zero');
var free = M.loanMath(12000, 0, 1);
approx(free.monthlyPayment, 1000, 0.01, 'zero-rate payment exact');
approx(free.totalInterest, 0, 0.01, 'zero-rate no interest');
ok(M.loanMath(0, 0.06, 5).monthlyPayment === 0, 'zero principal zero payment');
ok(M.loanMath(100000, 0.12, 5).monthlyPayment >
   M.loanMath(100000, 0.04, 5).monthlyPayment, 'higher rate higher payment');
ok(M.loanMath(100000, 0.06, 15).totalInterest >
   M.loanMath(100000, 0.06, 5).totalInterest, 'longer term more interest');
var balances = loan.schedule.map(function (s) { return s.balance; });
var decreasing = balances.every(function (b, idx) {
  return idx === 0 || b < balances[idx - 1];
});
ok(decreasing, 'balance strictly decreasing');

var valuation = M.portfolioValuation(state.casks, state.market);
ok(valuation.totalValue > 0, 'portfolio valued');
ok(valuation.stressedValue < valuation.totalValue, 'stress lowers value');
ok(valuation.euphoricValue > valuation.totalValue, 'euphoria raises value');
between(valuation.concentration, 0, 1, 'concentration bounds');
ok(M.portfolioValuation([], {}).totalValue === 0, 'empty portfolio zero');
var sens = M.sensitivity(state);
ok(sens.scenarios.length === 6, 'sensitivity scenarios');
ok(!!sens.biggestLever, 'biggest lever named');
var be = M.breakEvenPrice({ bottles: 300, caskCost: 9000, reputation: 65, hype: 1.1 });
ok(be.bestPrice > 0, 'break-even search ran');
if (be.breakEvenPrice != null) ok(be.breakEvenPrice <= be.bestPrice + 1,
  'break-even below optimum');

/* ================= awards-visitor ================= */
var A = awards.api;
var thresholds = A.medalThresholds();
ok(thresholds.length >= 5, 'medal thresholds listed');
for (var t = 1; t < thresholds.length; t++) {
  ok(thresholds[t].min < thresholds[t - 1].min, 'thresholds descending');
}
ok(A.medalForScore(97) === 'Double Gold', '97 double gold');
ok(A.medalForScore(91) === 'Gold', '91 gold');
ok(A.medalForScore(85) === 'Silver', '85 silver');
ok(A.medalForScore(79) === 'Bronze', '79 bronze');
ok(A.medalForScore(50) === 'No medal', '50 no medal');
ok(A.medalForScore(100) === 'Double Gold', '100 double gold');
ok(A.medalForScore(0) === 'No medal', '0 no medal');

var greatEntry = { name: 'Great Cask', quality: 94, ageYears: 18,
  bottlePrice: 190, presentation: 0.9,
  profile: { ester: 0.85, aldehyde: 0.08, lactone: 0.65, phenol: 0.3,
    vanillin: 0.7, tannin: 0.45, sulfur: 0.03, acid: 0.24,
    alcoholHeat: 0.38, sugarSweet: 0.78 } };
var poorEntry = { name: 'Rough Cask', quality: 42, ageYears: 3,
  bottlePrice: 300, presentation: 0.25,
  profile: { ester: 0.25, aldehyde: 0.85, lactone: 0.08, phenol: 0.05,
    vanillin: 0.05, tannin: 0.1, sulfur: 0.75, acid: 0.6,
    alcoholHeat: 0.95, sugarSweet: 0.2 } };
var judged1 = A.judgeEntry(greatEntry, { seed: 42 });
var judged2 = A.judgeEntry(greatEntry, { seed: 42 });
ok(judged1.score === judged2.score, 'judging deterministic by seed');
ok(JSON.stringify(judged1.judgeScores) === JSON.stringify(judged2.judgeScores),
  'panel deterministic');
between(judged1.score, 40, 100, 'score bounds');
ok(judged1.medal === A.medalForScore(judged1.score), 'medal matches score');
ok(judged1.judgeScores.length === 5, 'five judges');
var judgedPoor = A.judgeEntry(poorEntry, { seed: 42 });
ok(judged1.score > judgedPoor.score + 12, 'quality wins medals');
ok(judgedPoor.feedback.length >= 1, 'feedback given');
ok(judged1.entryFee > 0, 'entry fee present');
var seedSpread = [1, 2, 3, 4, 5].map(function (s) {
  return A.judgeEntry(greatEntry, { seed: s }).score;
});
ok(Math.max.apply(null, seedSpread) - Math.min.apply(null, seedSpread) <= 6,
  'seed noise bounded');

var goldImpact = A.awardImpact('Gold');
var bronzeImpact = A.awardImpact('Bronze');
var noneImpact = A.awardImpact('No medal');
ok(goldImpact.reputationDelta > bronzeImpact.reputationDelta, 'gold beats bronze');
ok(bronzeImpact.reputationDelta > noneImpact.reputationDelta, 'bronze beats none');
approx(noneImpact.reputationDelta, 0, 1e-9, 'no medal no reputation');
ok(goldImpact.brandValueMultiplier > 1, 'brand multiplier above 1');
var manyAwards = A.awardImpact([{ medal: 'Gold' }, { medal: 'Gold' },
  { medal: 'Gold' }, { medal: 'Gold' }]);
ok(manyAwards.reputationDelta < goldImpact.reputationDelta * 4,
  'diminishing returns on awards');
ok(manyAwards.reputationDelta > goldImpact.reputationDelta, 'more awards still help');
ok(A.awardImpact([]).reputationDelta === 0, 'empty awards zero');

/* footfall + tours + shop non-negative & monotonic */
var footBase = A.footfallModel({ reputation: 55, awards: 3, ticketPrice: 18, season: 'summer' });
ok(footBase.dailyVisitors > 0, 'footfall positive');
ok(A.footfallModel({ reputation: 90, ticketPrice: 18 }).dailyVisitors >
   A.footfallModel({ reputation: 25, ticketPrice: 18 }).dailyVisitors,
  'reputation drives footfall');
ok(A.footfallModel({ reputation: 55, ticketPrice: 8 }).dailyVisitors >
   A.footfallModel({ reputation: 55, ticketPrice: 45 }).dailyVisitors,
  'cheaper tickets more footfall');
ok(A.footfallModel({ reputation: 55, awards: 12 }).dailyVisitors >
   A.footfallModel({ reputation: 55, awards: 0 }).dailyVisitors,
  'awards drive footfall');
ok(A.footfallModel({ reputation: 55, season: 'summer' }).dailyVisitors >
   A.footfallModel({ reputation: 55, season: 'winter' }).dailyVisitors,
  'summer beats winter');
ok(A.footfallModel({ reputation: 55, marketing: 40000 }).dailyVisitors >
   A.footfallModel({ reputation: 55, marketing: 0 }).dailyVisitors,
  'marketing drives footfall');
between(footBase.utilisation, 0, 1, 'utilisation bounds');
ok(footBase.annualVisitors > footBase.dailyVisitors, 'annual exceeds daily');

var tours = A.tourEconomics({ ticketPrice: 20, visitorsPerDay: 120, daysOpen: 300 });
ok(tours.visitors === 36000, 'tour visitor count');
approx(tours.revenue, 36000 * 20, 0.01, 'tour revenue identity');
ok(tours.revenue >= 0 && tours.costs >= 0, 'tour flows non-negative');
approx(tours.profit, tours.revenue - tours.costs, 0.01, 'tour profit identity');
ok(tours.breakEvenVisitors > 0, 'break-even visitors positive');
var toursCheap = A.tourEconomics({ ticketPrice: 3, visitorsPerDay: 120 });
ok(toursCheap.profit < tours.profit, 'cheap tickets less profit');
ok(A.tourEconomics({ ticketPrice: 18, reputation: 70 }).visitors > 0,
  'tours derive footfall');
ok(A.tourEconomics({ ticketPrice: 0, visitorsPerDay: 50 }).revenue === 0,
  'free tours zero revenue');

var shop = A.shopSales({ visitors: 30000, reputation: 65, awards: 4 });
ok(shop.buyers > 0 && shop.buyers <= 30000, 'buyers within visitors');
approx(shop.revenue, shop.buyers * shop.avgSpend, 1, 'shop revenue identity');
approx(shop.categories.reduce(function (s, c) { return s + c.revenue; }, 0),
  shop.revenue, 0.01, 'shop categories sum to revenue');
between(shop.conversion, 0, 1, 'conversion bounds');
ok(A.shopSales({ visitors: 30000, reputation: 90 }).revenue >
   A.shopSales({ visitors: 30000, reputation: 20 }).revenue,
  'reputation lifts shop');
ok(A.shopSales({ visitors: 0 }).revenue === 0, 'no visitors no sales');

var strategy = A.competitionStrategy(greatEntry, { seed: 9, trials: 60 });
between(strategy.medalChance, 0, 1, 'medal chance bounds');
var probSum = Object.keys(strategy.probabilities).reduce(function (s, k) {
  return s + strategy.probabilities[k];
}, 0);
approx(probSum, 1, 0.01, 'medal probabilities sum to 1');
ok(strategy.expectedScore > A.competitionStrategy(poorEntry,
  { seed: 9, trials: 60 }).expectedScore, 'strategy ranks entries');
ok(A.competitionStrategy(greatEntry, { seed: 9, trials: 60 }).expectedScore ===
   strategy.expectedScore, 'strategy deterministic');
var tiers = A.ticketTiers({ ticketPrice: 18, reputation: 60, season: 'summer' });
ok(tiers.totalRevenue >= tiers.flatPriceRevenue, 'tiering not worse');
approx(tiers.tiers.reduce(function (s, t2) { return s + t2.revenue; }, 0),
  tiers.totalRevenue, 0.01, 'tier revenues sum');
var segments = A.visitorSegments({ reputation: 60, season: 'summer' });
ok(segments.segments.length === 3, 'visitor segments');
approx(segments.segments.reduce(function (s, x) { return s + x.share; }, 0),
  1, 0.01, 'segment shares sum to 1');
ok(segments.totalShopRevenue >= 0, 'segment revenue non-negative');

console.log('world: ' + assertions + ' assertions, ' + failures + ' failures');
process.exit(failures ? 1 : 0);
