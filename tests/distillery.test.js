'use strict';
/* WhiskyBoss Distillery + IB — tests for the Distillery module group:
 * fermentation, still-house, cask-warehouse, blending-lab.
 * Node, no dependencies. Run: node tests/distillery.test.js
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32 */
global.window = global;
global.DISTILLERY_MODULES = [];

var E = require('../js/engine.js');
var fermentation = require('../modules/fermentation.js');
var stillHouse = require('../modules/still-house.js');
var warehouse = require('../modules/cask-warehouse.js');
var blending = require('../modules/blending-lab.js');

var assertions = 0;
var failures = 0;
function ok(cond, label) {
  assertions++;
  if (!cond) {
    failures++;
    console.error('FAIL: ' + label);
  }
}
function near(a, b, tol, label) {
  ok(Math.abs(a - b) <= tol, label + ' (got ' + a + ', want ~' + b + ')');
}
function between(v, lo, hi, label) {
  ok(v >= lo && v <= hi, label + ' (got ' + v + ', want ' + lo + '..' + hi + ')');
}

/* ---------------- Registration shape ---------------- */

var mods = [fermentation, stillHouse, warehouse, blending];
var expectedIds = ['fermentation', 'still-house', 'cask-warehouse', 'blending-lab'];
mods.forEach(function (mod, i) {
  ok(mod.id === expectedIds[i], 'module ' + i + ' id is ' + expectedIds[i]);
  ok(mod.group === 'Distillery', mod.id + ' group is Distillery');
  ok(typeof mod.title === 'string' && mod.title.length > 0, mod.id + ' has title');
  ok(typeof mod.icon === 'string' && mod.icon.length > 0, mod.id + ' has icon');
  ok(typeof mod.desc === 'string' && mod.desc.length > 20, mod.id + ' has desc');
  ok(typeof mod.mount === 'function', mod.id + ' mount is a function');
  ok(mod.api && typeof mod.api === 'object', mod.id + ' has api object');
  var fns = Object.keys(mod.api).filter(function (k) { return typeof mod.api[k] === 'function'; });
  ok(fns.length >= 6, mod.id + ' api has >=6 functions (got ' + fns.length + ')');
  ok(global.DISTILLERY_MODULES.indexOf(mod) !== -1, mod.id + ' registered in DISTILLERY_MODULES');
});
ok(global.DISTILLERY_MODULES.length === 4, 'exactly 4 modules registered by this group');

['simulateFermentation', 'esterKinetics', 'washCost', 'yeastComparison', 'optimalTemp', 'batchYield']
  .forEach(function (name) {
    ok(typeof fermentation.api[name] === 'function', 'fermentation.api.' + name + ' exists');
  });
['spiritRunCurve', 'cutAnalysis', 'refluxModel', 'stillShapes', 'spiritYield', 'headsTailsLoss']
  .forEach(function (name) {
    ok(typeof stillHouse.api[name] === 'function', 'still-house.api.' + name + ' exists');
  });
['fillCask', 'ageAllCasks', 'warehouseLoss', 'caskValue', 'sampleCask', 'climateEffect']
  .forEach(function (name) {
    ok(typeof warehouse.api[name] === 'function', 'cask-warehouse.api.' + name + ' exists');
  });
['blendCandidates', 'targetPresets', 'marryBlend', 'blendCost', 'profileRadarData', 'vatQuality']
  .forEach(function (name) {
    ok(typeof blending.api[name] === 'function', 'blending-lab.api.' + name + ' exists');
  });

/* ---------------- Fermentation ---------------- */

var F = fermentation.api;
var sim = F.simulateFermentation({});
between(sim.washAbv, 2, 12, 'default wash ABV in bounds');
ok(sim.points.length > 10, 'fermentation curve has time points');
ok(sim.points[0].abv === 0, 'fermentation starts at 0% ABV');
near(sim.points[sim.points.length - 1].abv, sim.washAbv, 0.05, 'curve ends at wash ABV');
var monoAbv = true, monoSugar = true;
for (var i = 1; i < sim.points.length; i++) {
  if (sim.points[i].abv < sim.points[i - 1].abv - 1e-9) monoAbv = false;
  if (sim.points[i].sugarGL > sim.points[i - 1].sugarGL + 1e-9) monoSugar = false;
}
ok(monoAbv, 'ABV rises monotonically through the ferment');
ok(monoSugar, 'sugar falls monotonically through the ferment');
ok(sim.peakTempC >= sim.opts.tempC, 'exothermic peak at or above pitch temperature');
between(sim.finalPh, 3.6, 5.6, 'final pH plausible');
E.COMPOUNDS.forEach(function (c) {
  ok(isFinite(sim.profile[c]) && sim.profile[c] >= 0, 'wash profile ' + c + ' finite & non-negative');
});

// Ester rises as temperature approaches the strain optimum (30C here).
var esterCold = F.simulateFermentation({ tempC: 18 }).profile.ester;
var esterWarm = F.simulateFermentation({ tempC: 25 }).profile.ester;
var esterOpt = F.simulateFermentation({ tempC: 30 }).profile.ester;
ok(esterCold < esterWarm, 'ester rises from cold to warm pitch');
ok(esterWarm < esterOpt, 'ester rises toward the strain optimum');
ok(F.simulateFermentation({ tempC: 38 }).profile.ester < esterOpt,
  'ester falls again when overheated past the optimum');
// Longer ferments attenuate further.
ok(F.simulateFermentation({ days: 6 }).washAbv > F.simulateFermentation({ days: 1 }).washAbv,
  'longer ferment gives stronger wash');
// Peat shows up as phenol.
ok(F.simulateFermentation({ peatPpm: 60 }).profile.phenol >
   F.simulateFermentation({ peatPpm: 0 }).profile.phenol + 0.5,
  'peated malt raises wash phenol');
// Extreme inputs clamp instead of exploding.
var extreme = F.simulateFermentation({ tempC: 999, days: 99, peatPpm: 9999, tonnes: -5 });
between(extreme.washAbv, 2, 12, 'extreme inputs still clamp wash ABV');
ok(extreme.opts.tempC <= 40 && extreme.opts.days <= 7, 'extreme opts clamped');

var kin = F.esterKinetics({ yeast: 'Fruity ester bomb', tempC: 26, days: 4 });
ok(kin.finalEster > 0.5, 'ester bomb makes serious ester');
ok(kin.halfTimeDays !== null && kin.halfTimeDays <= 4, 'ester half-time within the ferment');
ok(kin.rateConstantPerDay > 0, 'ester rate constant positive');
ok(kin.sweep.length >= 10, 'ester temperature sweep present');

var cost = F.washCost({ tonnes: 5 });
ok(cost.total > 0, 'batch cost positive');
var breakdownSum = Object.keys(cost.breakdown).reduce(function (s, k) { return s + cost.breakdown[k]; }, 0);
near(breakdownSum, cost.total, 6, 'cost breakdown sums to total');
ok(F.washCost({ tonnes: 10 }).total > cost.total, 'bigger batch costs more');
ok(F.washCost({ barley: 'Bere heritage' }).total > F.washCost({ barley: 'Concerto-style' }).total,
  'heritage barley costs more than the workhorse');
ok(cost.costPerLiterSpirit > 0 && cost.costPerLiterWash > 0, 'unit costs positive');

var yeasts = F.yeastComparison({});
ok(yeasts.length === 5, 'yeast comparison covers all strains');
var sortedDesc = yeasts.every(function (r, idx) { return idx === 0 || yeasts[idx - 1].score >= r.score; });
ok(sortedDesc, 'yeast comparison sorted by score');
yeasts.forEach(function (r) { between(r.washAbv, 2, 12, r.yeast + ' ABV in bounds'); });

var optT = F.optimalTemp({});
between(optT.bestTempC, 16, 38, 'optimal temp in scanned range');
ok(Math.abs(optT.bestTempC - optT.strainOptimumC) <= 3.5,
  'optimal temp near strain optimum (got ' + optT.bestTempC + ' vs ' + optT.strainOptimumC + ')');
var yld = F.batchYield({ tonnes: 5 });
ok(yld.washLiters === 26000, 'wash liters scale with grist');
ok(yld.predictedNewMakeLiters > 500, 'predicted new-make plausible');
near(F.batchYield({ tonnes: 10 }).washLiters, yld.washLiters * 2, 1, 'yield scales linearly');

var wash = F.makeWash({ barley: 'Peated malt', yeast: 'Fruity ester bomb', peatPpm: 40, tonnes: 5 }, 2026);
ok(wash.profile && typeof wash.profile === 'object', 'makeWash stores profile');
between(wash.washAbv, 2, 12, 'makeWash ABV in bounds');
ok(wash.barley === 'Peated malt' && wash.yeast === 'Fruity ester bomb', 'makeWash records recipe');
ok(wash.peatPpm === 40 && wash.liters > 0 && wash.costBasis > 0, 'makeWash records peat/liters/cost');

/* ---------------- Still house ---------------- */

var S = stillHouse.api;
var shapes = S.stillShapes();
ok(shapes.length === 6, 'six still shapes on offer');
ok(shapes[0].lightness >= shapes[shapes.length - 1].lightness, 'still shapes sorted by lightness');

var tallReflux = S.refluxModel('Tall lantern neck', 0.3, 8);
var squatReflux = S.refluxModel('Short squat pot', 0.3, 8);
ok(tallReflux.effectiveReflux > squatReflux.effectiveReflux, 'tall neck refluxes more than squat pot');
ok(S.refluxModel('Onion shape', 1, 8).effectiveReflux <
   S.refluxModel('Onion shape', 0, 8).effectiveReflux, 'driving the still hard defeats reflux');
between(tallReflux.effectiveReflux, 0, 1, 'effective reflux bounded');

var curve = S.spiritRunCurve(wash, { cutStart: 0.18, cutEnd: 0.72 });
ok(curve.points.length === 61, 'spirit run curve resolution');
ok(curve.points[0].abv > curve.points[curve.points.length - 1].abv + 20,
  'ABV collapses across the run');
ok(curve.points[0].aldehyde > curve.points[30].aldehyde, 'aldehydes front-load into heads');
ok(curve.points[curve.points.length - 1].phenol > curve.points[5].phenol,
  'phenols climb into the tails');
ok(curve.points[0].zone === 'heads' && curve.points[30].zone === 'hearts' &&
   curve.points[60].zone === 'tails', 'curve zones follow the cut points');

var cut = S.cutAnalysis(wash, { cutStart: 0.18, cutEnd: 0.72 });
near(cut.heartsFraction, 0.54, 0.001, 'hearts fraction is cutEnd - cutStart');
near(cut.headsFraction + cut.heartsFraction + cut.tailsFraction, 1, 0.001,
  'heads + hearts + tails = whole run');
between(cut.spiritAbv, 52, 78, 'new-make ABV in bounds');
between(cut.quality, 5, 99, 'cut quality in bounds');
ok(cut.headsAldehyde > cut.heartsAldehyde, 'heads carry more aldehyde than hearts');

// Later heads cut => cleaner (less aldehyde) hearts.
var greedy = S.cutAnalysis(wash, { cutStart: 0.04, cutEnd: 0.72 });
var cautious = S.cutAnalysis(wash, { cutStart: 0.32, cutEnd: 0.72 });
ok(cautious.profile.aldehyde < greedy.profile.aldehyde,
  'later heads cut lowers new-make aldehyde');
ok(cautious.heartsFraction < greedy.heartsFraction, 'cautious cut keeps a smaller hearts fraction');
// Deeper tails cut => more phenol in the hearts.
ok(S.cutAnalysis(wash, { cutStart: 0.18, cutEnd: 0.92 }).profile.phenol >
   S.cutAnalysis(wash, { cutStart: 0.18, cutEnd: 0.5 }).profile.phenol,
  'deeper tails cut pulls more phenol into hearts');
// Inverted cuts are repaired, not fatal.
var repaired = S.cutAnalysis(wash, { cutStart: 0.5, cutEnd: 0.4 });
ok(repaired.heartsFraction > 0, 'inverted cut points repaired to a positive hearts fraction');

var sy = S.spiritYield(wash, { chargeLiters: 10000 });
ok(sy.newMakeLiters > 0, 'spirit yield positive');
ok(sy.heartsLpa < sy.chargeLpa, 'hearts alcohol less than charge alcohol');
between(sy.recoveryPct, 70, 97, 'recovery percentage plausible');
var loss = S.headsTailsLoss(wash, { chargeLiters: 10000 });
ok(loss.headsLpa > 0 && loss.tailsLpa > 0, 'heads and tails losses positive');
ok(loss.heartsLpa + loss.feintsLpa <= sy.chargeLpa + 1, 'alcohol balance does not create spirit');
between(loss.lossPctOfCharge, 0, 100, 'loss percentage bounded');

var stillsCmp = S.stillComparison(wash, {});
ok(stillsCmp.length === 6, 'still comparison covers every still');
ok(stillsCmp[0].quality >= stillsCmp[stillsCmp.length - 1].quality, 'still comparison sorted');
var bestCuts = S.optimalCuts(wash, {});
between(bestCuts.cutStart, 0.02, 0.6, 'optimal heads cut in range');
between(bestCuts.cutEnd, 0.3, 0.98, 'optimal tails cut in range');
ok(bestCuts.cutEnd > bestCuts.cutStart, 'optimal cuts ordered');

var newMake = S.makeNewMake(wash, { still: 'Boil-ball still', chargeLiters: 10000 }, 2026);
ok(newMake.profile && newMake.liters > 0, 'makeNewMake stores profile and liters');
between(newMake.spiritAbv, 52, 78, 'makeNewMake ABV in bounds');
var fallback = S.chargeFromState({});
ok(fallback.isDefault === true && fallback.liters > 0, 'chargeFromState falls back to house wash');
ok(S.chargeFromState({ wash: wash }).isDefault === false, 'chargeFromState uses stored wash');

/* ---------------- Cask warehouse ---------------- */

var W = warehouse.api;
var fill = W.fillCask(newMake, {
  caskType: 'First-fill sherry butt', climate: 'Dunnage warehouse (cool, humid)',
  charLevel: 3, year: 2026, market: { sherryShortage: 0.3 }
});
var cask = fill.cask;
['id', 'source', 'region', 'caskType', 'ageYears', 'volumeL', 'quality', 'profile', 'spiritAbv', 'costBasis']
  .forEach(function (field) { ok(field in cask, 'cask record has ' + field); });
ok(cask.source === 'house', 'house-filled cask source');
ok(cask.ageYears === 0 && cask.volumeL === 500, 'sherry butt filled at 500 L, age 0');
ok(fill.cost > 0 && cask.costBasis >= fill.cost, 'fill cost recorded in cost basis');
ok(W.fillCost('First-fill sherry butt', 1, { sherryShortage: 1 }).total >
   W.fillCost('First-fill sherry butt', 1, { sherryShortage: 0 }).total,
  'sherry shortage inflates sherry wood price');

// Aging trajectory invariants.
var ages = [0, 3, 8, 12, 21, 35];
var refreshed = ages.map(function (a) {
  return W.refreshCask(Object.assign({}, cask, { ageYears: a }));
});
var extractionMono = true, volumeMono = true;
for (var j = 1; j < refreshed.length; j++) {
  if (refreshed[j].extraction < refreshed[j - 1].extraction) extractionMono = false;
  if (refreshed[j].volumeL > refreshed[j - 1].volumeL) volumeMono = false;
}
ok(extractionMono, 'wood extraction monotonic in years');
ok(volumeMono, 'volume falls monotonically (angel share)');
ok(refreshed[3].volumeL / cask.initialVolumeL < 1, 'volumeFactor below 1 after 12 years');
ok(refreshed[5].volumeL < refreshed[3].volumeL, 'volumeFactor keeps decreasing with age');
refreshed.forEach(function (r, idx) {
  between(r.quality, 5, 99, 'quality bounded at age ' + ages[idx]);
  between(r.spiritAbv, 38, 72, 'ABV bounded at age ' + ages[idx]);
});
ok(refreshed[3].profile.vanillin > refreshed[0].profile.vanillin, 'vanillin extracted with age');
ok(refreshed[3].profile.tannin > refreshed[0].profile.tannin, 'tannin extracted with age');
ok(refreshed[3].profile.sulfur <= refreshed[0].profile.sulfur, 'sulfur mellows with age');

// ageAllCasks: advances ages, does not mutate inputs.
var stock = [cask, W.fillCask(newMake, { caskType: 'First-fill bourbon barrel', year: 2026 }).cask];
var agedStock = W.ageAllCasks(stock, 12);
ok(agedStock[0].ageYears === 12 && agedStock[1].ageYears === 12, 'ageAllCasks advances every cask');
ok(stock[0].ageYears === 0, 'ageAllCasks does not mutate its inputs');
ok(agedStock[1].volumeL < 200, 'bourbon barrel loses volume to the angels');
// Stepwise aging equals one-shot aging (base-profile recompute).
var stepwise = W.ageAllCasks(W.ageAllCasks(stock, 5), 7);
near(stepwise[0].volumeL, agedStock[0].volumeL, 0.2, 'stepwise aging matches one-shot volume');
near(stepwise[0].profile.vanillin, agedStock[0].profile.vanillin, 0.01,
  'stepwise aging matches one-shot extraction');

var wloss = W.warehouseLoss(agedStock, 10);
ok(wloss.lostLiters > 0, 'warehouse loses spirit over a decade');
between(wloss.lostPct, 0, 60, 'decade loss percentage plausible');
ok(wloss.rentTotal > 0, 'warehouse rent accrues');
ok(W.warehouseLoss([], 10).lostLiters === 0, 'empty warehouse loses nothing');

var tropical = W.climateEffect('Tropical warehouse', 12, 'First-fill bourbon barrel');
var dunnage = W.climateEffect('Dunnage warehouse (cool, humid)', 12, 'First-fill bourbon barrel');
ok(tropical.lossRatePerYear > dunnage.lossRatePerYear, 'tropical angels are thirstier');
ok(tropical.extraction > dunnage.extraction, 'tropical extraction runs faster');
ok(tropical.volumeFactor < dunnage.volumeFactor, 'tropical volumeFactor lower');
between(dunnage.volumeFactor, 0.5, 1, 'dunnage volumeFactor sane over 12 years');

var youngValue = W.caskValue(stock[1], { hype: 1, sherryShortage: 0.3 });
var oldValue = W.caskValue(agedStock[1], { hype: 1, sherryShortage: 0.3 });
ok(oldValue.marketValue > youngValue.marketValue, 'aged cask worth more than new fill');
ok(oldValue.bottlesAtCaskStrength > 0, 'bottle equivalent positive');

var sample = W.sampleCask(agedStock[0]);
ok(Array.isArray(sample.notes) && sample.notes.length > 0, 'sample produces tasting notes');
between(sample.score, 1, 100, 'sample score bounded');
ok(typeof sample.colour === 'string' && sample.colour.length > 0, 'sample names a colour');
ok(sample.nose.length > 0, 'sample describes the nose');
ok(W.readiness(stock[0]).stage.length > 0, 'readiness stage named for young cask');

var inv = W.inventorySummary(agedStock, { hype: 1 });
ok(inv.caskCount === 2 && inv.totalVolumeL > 0, 'inventory totals add up');
near(inv.weightedAgeYears, 12, 0.01, 'weighted age of uniform stock');

/* ---------------- Blending lab ---------------- */

var B = blending.api;
var presets = B.targetPresets({ fruit: 0.6, peat: 0.2, oak: 0.5, sweet: 0.6 });
ok(presets.length >= 8, 'target presets on offer');
ok(presets[0].name === 'House style', 'house style target first');
presets.forEach(function (p) {
  E.COMPOUNDS.forEach(function (c) {
    ok(isFinite(p.profile[c]), 'preset ' + p.name + ' has finite ' + c);
  });
});
var peatyHouse = B.houseTarget({ fruit: 0.2, peat: 1, oak: 0.5, sweet: 0.3 });
var fruityHouse = B.houseTarget({ fruit: 1, peat: 0, oak: 0.5, sweet: 0.3 });
ok(peatyHouse.phenol > fruityHouse.phenol, 'house peat dial drives phenol target');
ok(fruityHouse.ester > peatyHouse.ester, 'house fruit dial drives ester target');

var demo = B.demoCandidates();
ok(demo.length === 6, 'six trial casks for the bench');
var candidates = B.blendCandidates(demo, { target: 'Balanced classic' });
ok(candidates.length === 6, 'all trial casks become candidates');
ok(candidates[0].distanceToTarget <= candidates[candidates.length - 1].distanceToTarget,
  'candidates sorted by distance to target');
ok(B.blendCandidates(demo, { minAgeYears: 20 }).length < 6, 'candidate age filter works');
ok(B.blendCandidates([], {}).length === 0, 'no casks, no candidates');

// Optimizer never does worse than equal weights.
['House style', 'Peat bomb', 'Sherry monster', 'Tropical fruit basket', 'Dessert dram']
  .forEach(function (targetName) {
    var res = B.optimizeForTarget(candidates, targetName, { fruit: 0.6, peat: 0.2, oak: 0.5, sweet: 0.6 });
    ok(res.distance <= res.equalDistance + 1e-9,
      'optimizer <= equal-weight distance for ' + targetName +
      ' (' + res.distance.toFixed(3) + ' vs ' + res.equalDistance.toFixed(3) + ')');
    var wSum = res.weights.reduce(function (s, w) { return s + w; }, 0);
    near(wSum, 1, 0.001, 'optimizer weights sum to 1 for ' + targetName);
    ok(res.weights.every(function (w) { return w >= 0 && w <= 1; }),
      'optimizer weights bounded for ' + targetName);
  });

var opt = B.optimizeForTarget(candidates, 'Balanced classic');
var q = B.vatQuality(candidates, opt.weights, 'Balanced classic');
between(q.quality, 5, 99, 'vat quality bounded');
between(q.score, 1, 100, 'vat score bounded');
near(q.distance, opt.distance, 0.001, 'vatQuality distance matches optimizer');
ok(q.notes.length > 0, 'vat produces tasting notes');

var bcost = B.blendCost(candidates, opt.weights, 1000, { hype: 1 });
ok(bcost.operatingCost > 0 && bcost.spiritMarketValue > 0, 'blend costs positive');
near(bcost.totalEconomicCost, bcost.spiritMarketValue + bcost.operatingCost, 2,
  'blend total = spirit value + operating cost');
ok(bcost.costPerBottleEquivalent > 0, 'per-bottle blend cost positive');

ok(B.maxVatLiters([{ volumeL: 200 }, { volumeL: 500 }], [0.5, 0.5]) === 400,
  'max vat limited by the tightest cask');
ok(B.maxVatLiters(candidates, opt.weights) > 0, 'max vat positive for real bench');

var vat = B.marryBlend(candidates, opt.weights, {
  vatLiters: 800, targetName: 'Balanced classic', year: 2038, market: { hype: 1 }
});
ok(vat.liters === 800, 'vat holds the requested volume');
ok(vat.components.length >= 1, 'vat records its components');
var drawSum = vat.components.reduce(function (s, c) { return s + c.liters; }, 0);
near(drawSum, 800, 1, 'component draws sum to vat volume');
between(vat.quality, 5, 99, 'married vat quality bounded');
between(vat.spiritAbv, 35, 80, 'married vat ABV bounded');
ok(vat.youngestAgeYears <= vat.weightedAgeYears, 'youngest component no older than weighted age');
ok(vat.operatingCost > 0 && vat.costBasis >= vat.operatingCost, 'vat cost basis recorded');

var radar = B.profileRadarData(vat.profile, 'Balanced classic');
ok(radar.length === E.COMPOUNDS.length, 'radar has one axis per compound');
radar.forEach(function (r) {
  between(r.blendRadius, 0, 1, 'radar blend radius bounded for ' + r.compound);
  between(r.targetRadius, 0, 1, 'radar target radius bounded for ' + r.compound);
});
var gaps = B.gapAnalysis(vat.profile, 'Balanced classic');
ok(gaps[0].severity >= gaps[gaps.length - 1].severity, 'gap analysis sorted by severity');

/* ---------------- End-to-end pipeline ---------------- */

// Ferment -> distill -> fill -> age 12 years -> blend -> marry.
var pipeWash = F.makeWash({ barley: 'Golden Promise-style', yeast: 'Fruity ester bomb', tempC: 26, days: 4, tonnes: 10 }, 2026);
var pipeSpirit = S.makeNewMake(pipeWash, { still: 'Tall lantern neck', chargeLiters: 20000 }, 2026);
ok(pipeSpirit.liters >= 400, 'pipeline makes enough spirit for two barrels');
var pipeCasks = [0, 1, 2].map(function (i) {
  return W.fillCask(pipeSpirit, {
    caskType: ['First-fill bourbon barrel', 'Refill sherry butt', 'Virgin oak cask'][i],
    climate: 'Racked warehouse (temperate)', year: 2026
  }).cask;
});
var pipeAged = W.ageAllCasks(pipeCasks, 12);
pipeAged.forEach(function (c) {
  ok(c.ageYears === 12 && c.volumeL > 0, 'pipeline cask ' + c.id + ' aged with spirit left');
  E.COMPOUNDS.forEach(function (comp) {
    ok(isFinite(c.profile[comp]) && c.profile[comp] >= 0,
      'pipeline cask ' + c.id + ' ' + comp + ' finite');
  });
});
var pipeCandidates = B.blendCandidates(pipeAged, { target: 'House style' });
ok(pipeCandidates.length === 3, 'pipeline casks all blendable');
var pipeOpt = B.optimizeForTarget(pipeCandidates, 'House style', { fruit: 0.7, peat: 0.1, oak: 0.5, sweet: 0.6 });
ok(pipeOpt.distance <= pipeOpt.equalDistance + 1e-9, 'pipeline optimizer beats equal weights');
var pipeVat = B.marryBlend(pipeCandidates, pipeOpt.weights, {
  vatLiters: Math.min(500, B.maxVatLiters(pipeCandidates, pipeOpt.weights)),
  targetName: 'House style', year: 2038
});
ok(pipeVat.liters > 0 && pipeVat.quality > 0, 'pipeline vat married successfully');

console.log('distillery: ' + assertions + ' assertions, ' + failures + ' failures');
if (failures > 0) process.exit(1);
