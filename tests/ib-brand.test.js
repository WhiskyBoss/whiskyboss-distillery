'use strict';
/* WhiskyBoss Distillery + IB — IB Brand module tests (Node, no deps).
   Run: node tests/ib-brand.test.js */
global.window = global;
global.DISTILLERY_MODULES = [];

var E = require('../js/engine.js');
var hunting = require('../modules/cask-hunting.js');
var bottling = require('../modules/bottling.js');
var label = require('../modules/label-studio.js');
var releases = require('../modules/releases-auctions.js');

var assertions = 0;
var failures = 0;

function ok(cond, msg) {
  assertions++;
  if (!cond) {
    failures++;
    console.error('FAIL: ' + msg);
  }
}
function eq(a, b, msg) {
  ok(a === b, msg + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')');
}
function near(a, b, tol, msg) {
  ok(Math.abs(a - b) <= tol, msg + ' (got ' + a + ', want ~' + b + ' ±' + tol + ')');
}
function between(v, lo, hi, msg) {
  ok(v >= lo && v <= hi, msg + ' (got ' + v + ', want ' + lo + '..' + hi + ')');
}

var MARKET = { hype: 1, sherryShortage: 0.3 };

/* ---- registration shape ---- */
var mods = [hunting, bottling, label, releases];
var expectedIds = ['cask-hunting', 'bottling', 'label-studio', 'releases-auctions'];
mods.forEach(function (mod, i) {
  eq(mod.id, expectedIds[i], 'module id ' + i);
  eq(mod.group, 'IB Brand', mod.id + ' group');
  ok(typeof mod.title === 'string' && mod.title.length > 0, mod.id + ' title');
  ok(typeof mod.icon === 'string' && mod.icon.length > 0, mod.id + ' icon');
  ok(typeof mod.desc === 'string' && mod.desc.length > 10, mod.id + ' desc');
  eq(typeof mod.mount, 'function', mod.id + ' mount is function');
  var fns = Object.keys(mod.api).filter(function (k) {
    return typeof mod.api[k] === 'function';
  });
  ok(fns.length >= 6, mod.id + ' api has >=6 functions (got ' + fns.length + ')');
});
eq(global.DISTILLERY_MODULES.length, 4, 'all four modules registered on window');
expectedIds.forEach(function (id) {
  ok(global.DISTILLERY_MODULES.some(function (m) { return m.id === id; }),
    'registry contains ' + id);
});

/* ---- cask-hunting: listings ---- */
var H = hunting.api;
var listingsA = H.generateListings(42, 12, MARKET, 2026);
var listingsB = H.generateListings(42, 12, MARKET, 2026);
var listingsC = H.generateListings(43, 12, MARKET, 2026);
eq(listingsA.length, 12, 'generateListings count');
eq(JSON.stringify(listingsA), JSON.stringify(listingsB),
  'listings deterministic by seed');
ok(JSON.stringify(listingsA) !== JSON.stringify(listingsC),
  'different seed gives different listings');
eq(H.generateListings({ seed: 42, count: 12, market: MARKET, year: 2026 }).length,
  12, 'generateListings accepts options object');
eq(H.generateListings(7, 1, MARKET).length, 1, 'count lower bound');
ok(H.generateListings(7, 500, MARKET).length <= 60, 'count capped');

var fictionalNames = H.fictionalDistilleries().map(function (d) { return d.name; });
ok(fictionalNames.length >= 24, 'fictional distillery roster size');
listingsA.forEach(function (l, i) {
  ok(l.askingPrice > 0, 'listing ' + i + ' asking price > 0');
  ok(l.fairValue > 0, 'listing ' + i + ' fair value > 0');
  ok(E.REGIONS[l.region], 'listing ' + i + ' region is an engine region');
  ok(fictionalNames.indexOf(l.source) >= 0,
    'listing ' + i + ' source is a fictional distillery');
  between(l.quality, 1, 100, 'listing ' + i + ' quality bounds');
  between(l.ageYears, 3, 50, 'listing ' + i + ' age bounds');
  ok(l.volumeL > 0, 'listing ' + i + ' volume > 0');
  between(l.spiritAbv, 38, 75, 'listing ' + i + ' ABV bounds');
  E.COMPOUNDS.forEach(function (c) {
    ok(typeof l.profile[c] === 'number' && l.profile[c] >= 0,
      'listing ' + i + ' profile.' + c + ' present');
  });
  ok(l.floorPrice < l.askingPrice, 'listing ' + i + ' floor below ask');
  ok(l.floorPrice > l.askingPrice * 0.5, 'listing ' + i + ' floor sane');
});

/* asking price is engine caskPrice with markup */
var sample = listingsA[0];
eq(H.fairValue(sample, MARKET), E.caskPrice(sample, MARKET),
  'fairValue equals engine.caskPrice');
near(H.askingPrice(sample, MARKET, 1), E.caskPrice(sample, MARKET), 1,
  'askingPrice with markup 1 equals engine price');
ok(H.askingPrice(sample, MARKET, 1.2) > H.askingPrice(sample, MARKET, 1.0),
  'higher markup raises asking price');
var sherryCask = {
  region: 'Speyside-style', caskType: 'First-fill sherry butt',
  ageYears: 15, quality: 80, volumeL: 450
};
ok(H.askingPrice(sherryCask, { hype: 1, sherryShortage: 1 }) >
   H.askingPrice(sherryCask, { hype: 1, sherryShortage: 0 }),
  'sherry shortage raises sherry cask price');
ok(H.askingPrice(sherryCask, { hype: 2, sherryShortage: 0 }) >
   H.askingPrice(sherryCask, { hype: 0.6, sherryShortage: 0 }),
  'market hype raises asking price');

/* ---- nosing ---- */
var nose1 = H.noseSample(sample);
var nose2 = H.noseSample(sample);
eq(JSON.stringify(nose1), JSON.stringify(nose2), 'noseSample deterministic');
ok(nose1.fee > 0, 'sample fee > 0');
eq(nose1.fee, H.sampleFee(sample), 'nose fee matches sampleFee');
ok(nose1.notes.length >= 1 && nose1.notes.length <= 5,
  'nose reveals at most 5 notes (partial info)');
ok(nose1.qualityRange[0] <= sample.quality &&
   sample.quality <= nose1.qualityRange[1],
  'quality range brackets true quality');
ok(nose1.qualityRange[1] - nose1.qualityRange[0] >= 5,
  'quality range is a range, not the exact number');
between(nose1.confidence, 0, 0.95, 'nose confidence bounds');
ok(typeof nose1.verdict === 'string' && nose1.verdict.length > 0, 'nose verdict');
var faulty = JSON.parse(JSON.stringify(sample));
faulty.profile.sulfur = 0.9; faulty.profile.tannin = 1.4;
ok(H.noseSample(faulty).faults.length >= 2, 'faulty cask flags faults');

/* ---- negotiation ---- */
var ask = sample.askingPrice;
var atAsk = H.negotiateStep(sample, ask, {});
ok(atAsk.accepted, 'offer at ask accepted');
eq(atAsk.sellerAsk, ask, 'accepted at ask price');
var aboveAsk = H.negotiateStep(sample, ask * 1.1, {});
ok(aboveAsk.accepted && aboveAsk.sellerAsk === ask,
  'offer above ask still settles at ask');
var low = H.negotiateStep(sample, Math.round(ask * 0.8), {});
ok(!low.accepted || low.sellerAsk <= ask, 'low offer not accepted above ask');
if (low.counter) {
  between(low.counter, sample.floorPrice, ask, 'counter between floor and ask');
}
var insult = H.negotiateStep(sample, Math.round(ask * 0.3), {});
ok(!insult.accepted, 'insulting offer rejected');
ok(insult.patience < (sample.sellerPatience || 1), 'insult burns patience');
var walkState = { patience: 0.3, sellerAsk: ask, round: 0 };
var walked = H.negotiateStep(sample, Math.round(ask * 0.3), walkState);
ok(walked.walkedAway, 'repeated insults make seller walk away');

/* midpoint offers converge to a deal at or above the floor */
var state = {};
var offer = Math.round(ask * 0.7);
var accepted = false;
var lastCounter = ask;
for (var round = 0; round < 16 && !accepted; round++) {
  var step = H.negotiateStep(sample, offer, state);
  if (step.counter) {
    ok(step.counter <= lastCounter, 'counter never rises (round ' + round + ')');
    lastCounter = step.counter;
  }
  state = step;
  accepted = step.accepted;
  if (!accepted && step.counter) offer = Math.round((offer + step.counter) / 2);
  if (step.walkedAway) break;
}
ok(accepted, 'midpoint negotiation converges to acceptance');
ok(state.sellerAsk >= sample.floorPrice, 'deal price at or above floor');
ok(state.sellerAsk <= ask, 'deal price at or below ask');

/* ---- rival bidding ---- */
for (var r = 0; r < 8; r++) {
  var rival = H.rivalBid(sample, r, 99 + r);
  between(rival.pressure, 0, 1, 'rival pressure bounds round ' + r);
  ok(rival.bid >= 0 && rival.bid <= ask * 1.2, 'rival bid bounds round ' + r);
  ok(typeof rival.rivalName === 'string' && rival.rivalName.length > 0,
    'rival named round ' + r);
}
eq(JSON.stringify(H.rivalBid(sample, 2, 7)), JSON.stringify(H.rivalBid(sample, 2, 7)),
  'rivalBid deterministic with seed');
var hotCask = JSON.parse(JSON.stringify(sample));
hotCask.rivalInterest = 1;
var coldCask = JSON.parse(JSON.stringify(sample));
coldCask.rivalInterest = 0;
ok(H.rivalBid(hotCask, 3, 5).pressure >= H.rivalBid(coldCask, 3, 5).pressure,
  'higher rival interest means higher pressure');

/* ---- deal score + owned cask shape ---- */
var dealAtAsk = H.dealScore(sample, ask, MARKET);
between(dealAtAsk.score, 0, 100, 'deal score bounds');
ok(H.dealScore(sample, ask * 0.6, MARKET).score > dealAtAsk.score,
  'cheaper price scores a better deal');
ok(H.dealScore(sample, ask * 1.6, MARKET).score < dealAtAsk.score,
  'pricier scores a worse deal');
ok(H.dealScore(sample, ask * 1.2, MARKET).discountPct < 0,
  'price above fair value shows negative discount');
ok(H.dealScore(sample, dealAtAsk.fairValue * 0.8, MARKET).discountPct > 0,
  'price below fair value shows positive discount');
var owned = H.toOwnedCask(sample, ask * 0.9);
['id', 'source', 'region', 'caskType', 'ageYears', 'volumeL', 'quality',
 'profile', 'spiritAbv', 'costBasis'].forEach(function (key) {
  ok(key in owned, 'owned cask has ' + key);
});
eq(owned.costBasis, Math.round(ask * 0.9), 'owned cask cost basis is price paid');

/* ---- bottling: dilution exactness ---- */
var B = bottling.api;
var dil = B.dilutionMath(200, 60, 46);
near(dil.finalVolumeL, 200 * 60 / 46, 0.001, 'dilution final volume exact');
near(dil.waterL, 200 * 60 / 46 - 200, 0.001, 'dilution water exact');
near(dil.pureAlcoholL, 120, 0.001, 'pure alcohol conserved');
near(dil.finalVolumeL * 46 / 100, 120, 0.01, 'final ABV check');
near(B.abvAfterWater(200, 60, dil.waterL), 46, 0.01, 'abvAfterWater inverts dilution');
var noDil = B.dilutionMath(200, 46, 60);
eq(noDil.waterL, 0, 'cannot dilute upward');
eq(noDil.finalVolumeL, 200, 'no-dilution volume unchanged');
eq(B.dilutionMath(0, 60, 46).finalVolumeL, 0, 'zero volume dilutes to zero');
near(B.dilutionMath({ volumeL: 100, fromAbv: 50, toAbv: 40 }).finalVolumeL,
  125, 0.001, 'dilutionMath accepts options object');

/* outturn bounds */
var turn = B.outturn(200, 60, 46, 700);
ok(turn.bottles > 0, 'outturn positive');
ok(turn.bottles * 0.7 <= turn.usableL + 1e-9, 'bottled volume within usable');
ok(turn.leftoverL < 0.7, 'leftover less than one bottle');
ok(turn.leftoverL >= 0, 'leftover non-negative');
ok(B.outturn(200, 60, 40, 700).bottles > turn.bottles,
  'lower strength yields more bottles');
ok(B.outturn(200, 60, 46, 1500).bottles < turn.bottles,
  'bigger bottles yield fewer bottles');
eq(B.outturn(0, 60, 46, 700).bottles, 0, 'empty cask yields no bottles');
ok(B.outturn(200, 60, 46, 700, 0.1).bottles < turn.bottles,
  'higher loss allowance reduces outturn');

/* filtration */
var profile = {
  ester: 1.0, aldehyde: 0.2, lactone: 0.9, phenol: 0.4, vanillin: 0.7,
  tannin: 0.6, sulfur: 0.3, acid: 0.3, alcoholHeat: 0.4, sugarSweet: 0.8
};
var chilled = B.filtrationEffect(profile, true, 2);
var unchilled = B.filtrationEffect(profile, false);
ok(chilled.profile.lactone < profile.lactone, 'chill filtration removes lactone');
ok(chilled.profile.ester < profile.ester, 'chill filtration removes ester');
ok(chilled.removed.lactone > chilled.removed.ester,
  'lactone stripped harder than ester');
eq(unchilled.profile.lactone, profile.lactone, 'non-chill keeps lactone');
eq(unchilled.profile.ester, profile.ester, 'non-chill keeps ester');
ok(chilled.clarity > unchilled.clarity, 'chill filtration raises clarity');
ok(chilled.hazeRisk < unchilled.hazeRisk, 'chill filtration lowers haze risk');
ok(chilled.mouthfeelDelta < 0, 'chill filtration thins mouthfeel');
E.COMPOUNDS.forEach(function (c) {
  ok(chilled.removed[c] >= 0, 'removed.' + c + ' non-negative');
  ok(chilled.profile[c] <= profile[c] + 1e-9, 'filtration never adds ' + c);
});
ok(B.filtrationEffect(profile, true, -4).profile.lactone <
   B.filtrationEffect(profile, true, 12).profile.lactone,
  'colder filtration strips more');
eq(profile.lactone, 0.9, 'filtration does not mutate input profile');
ok(B.colourEffect(true, 'First-fill sherry butt').labelClaim === 'Natural colour',
  'natural colour claim');
ok(B.colourEffect(false, 'Refill bourbon barrel').colourDepth >
   B.colourEffect(true, 'Refill bourbon barrel').colourDepth,
  'caramel colouring deepens pale spirit');

/* costs + pricing */
var costs = B.bottlingCost({ bottles: 300, bottleMl: 700, abv: 46, packaging: 'premium' });
var breakdownSum = Object.keys(costs.breakdown).reduce(function (s, k) {
  return s + costs.breakdown[k];
}, 0);
near(costs.unitCost, breakdownSum, 0.02, 'unit cost equals breakdown sum');
near(costs.totalCost, costs.unitCost * 300 + costs.fixedCost, 0.02,
  'total cost = unit x bottles + fixed');
ok(B.bottlingCost({ bottles: 10, abv: 60 }).unitCost >
   B.bottlingCost({ bottles: 10, abv: 40 }).unitCost,
  'duty makes stronger bottling costlier');
ok(B.bottlingCost({ bottles: 10, packaging: 'luxury' }).unitCost >
   B.bottlingCost({ bottles: 10, packaging: 'standard' }).unitCost,
  'luxury packaging costs more');
ok(B.bottlingCost({ bottles: 10, packaging: 'luxury' }).presentation >
   B.bottlingCost({ bottles: 10, packaging: 'standard' }).presentation,
  'luxury packaging presents better');

var suggestion = B.suggestPrice({
  bottles: 300, unitCost: costs.unitCost, costBasis: 60000,
  ageYears: 14, quality: 85, presentation: 0.8, reputation: 50
});
ok(suggestion.price > suggestion.breakEvenPerBottle,
  'suggested price above break-even');
ok(B.suggestPrice({ bottles: 300, unitCost: 19, costBasis: 60000, ageYears: 25, quality: 92 }).price >
   B.suggestPrice({ bottles: 300, unitCost: 19, costBasis: 60000, ageYears: 10, quality: 65 }).price,
  'older, better cask suggests higher price');

/* bottleRelease shape + partial use */
var cask = {
  id: 'c1', source: 'Achavann', region: 'Speyside-style',
  caskType: 'First-fill sherry butt', ageYears: 14, volumeL: 300,
  quality: 85, profile: profile, spiritAbv: 55, costBasis: 60000
};
var bottled = B.bottleRelease(cask, { targetAbv: 46, volumeUsedL: 150, year: 2026 });
var rel = bottled.release;
['name', 'caskId', 'ageYears', 'abv', 'bottles', 'bottlePrice', 'profile',
 'quality', 'presentation', 'year'].forEach(function (key) {
  ok(key in rel, 'release has ' + key);
});
eq(rel.caskId, 'c1', 'release caskId');
eq(rel.ageYears, 14, 'release age');
eq(rel.year, 2026, 'release year');
ok(rel.bottles > 0, 'release bottles > 0');
eq(rel.bottles, B.outturn(150, 55, 46, 700).bottles,
  'release bottles match outturn maths');
between(rel.presentation, 0, 1, 'release presentation bounds');
ok(bottled.remainingCask && bottled.remainingCask.volumeL === 150,
  'partial bottling leaves remaining cask');
eq(bottled.remainingCask.costBasis, 30000, 'remaining cost basis halves');
var full = B.bottleRelease(cask, { targetAbv: 46, year: 2026 });
eq(full.remainingCask, null, 'full bottling leaves no cask');
ok(full.release.bottles > rel.bottles, 'full cask yields more bottles');
var chilledRel = B.bottleRelease(cask, { chillFiltered: true }).release;
ok(chilledRel.profile.lactone < rel.profile.lactone,
  'chill-filtered release has less lactone');
eq(rel.naturalColor, true, 'natural colour defaults on');
eq(cask.volumeL, 300, 'bottleRelease does not mutate the cask');

/* vatting */
var cask2 = {
  id: 'c2', source: 'Kilvorra', region: 'Islay-style',
  caskType: 'Refill bourbon barrel', ageYears: 10, volumeL: 100,
  quality: 78, profile: E.cloneProfile(profile), spiritAbv: 52, costBasis: 20000
};
cask2.profile.phenol = 1.2;
var vat = B.vatCasks([cask, cask2]);
eq(vat.ageYears, 10, 'vat age statement is youngest component');
eq(vat.volumeL, 400, 'vat volume sums');
between(vat.spiritAbv, 52, 55, 'vat ABV volume-weighted between components');
between(vat.profile.phenol, profile.phenol, 1.2, 'vat profile blends phenol');
eq(B.vatCasks([]), null, 'empty vat is null');
eq(B.ageStatement(14), '14 Years Old', 'age statement text');

/* ---- label studio ---- */
var L = label.api;
var templates = L.labelTemplates();
ok(templates.length >= 6, 'at least six label templates');
var templateIds = {};
templates.forEach(function (t) {
  ok(!templateIds[t.id], 'template id unique: ' + t.id);
  templateIds[t.id] = true;
  between(L.presentationScore({ template: t.id }), 0, 1,
    'presentation bounds for ' + t.id);
});
near(L.colorContrast('#000000', '#ffffff'), 21, 0.01, 'black/white contrast 21');
eq(L.colorContrast('#b3541e', '#b3541e'), 1, 'identical colours contrast 1');
eq(L.colorContrast('#123456', '#fedcba'), L.colorContrast('#fedcba', '#123456'),
  'contrast is symmetric');
ok(L.colorContrast('#000', '#fff') > L.colorContrast('#777777', '#999999'),
  'stronger pairing contrasts more');
between(L.relativeLuminance('#ffffff'), 0.99, 1, 'white luminance ~1');
between(L.relativeLuminance('#000000'), 0, 0.01, 'black luminance ~0');

var goodDesign = { template: 'heritage-serif', brandName: 'WhiskyBoss IB', ageYears: 18, abv: 52.4 };
var badDesign = {
  template: 'heritage-serif', brandName: 'WhiskyBoss IB',
  bg: '#808080', ink: '#828282', accent: '#7f7f7f',
  showAge: false, showAbv: false, showCaskNo: false, showRegion: false,
  extraLines: ['a', 'b', 'c', 'd', 'e', 'f']
};
ok(L.presentationScore(goodDesign) > L.presentationScore(badDesign),
  'legible restrained design outscores muddy cluttered one');
between(L.presentationScore(badDesign), 0, 1, 'bad design score still bounded');
var breakdown = L.scoreBreakdown(goodDesign);
['total', 'contrast', 'hierarchy', 'restraint', 'information'].forEach(function (k) {
  between(breakdown[k], 0, 1, 'score breakdown ' + k + ' bounded');
});
ok(L.validateDesign(badDesign).warnings.length >= 2,
  'validator warns on bad design');
eq(L.validateDesign(goodDesign).warnings.length, 0, 'good design passes validation');

var labelData = L.renderLabelData(goodDesign);
ok(labelData.elements.length >= 8, 'label data has elements');
var roles = labelData.elements.map(function (e) { return e.role; });
['brand', 'series', 'distillery', 'age', 'footer'].forEach(function (role) {
  ok(roles.indexOf(role) >= 0, 'label data includes ' + role);
});
var ageEl = labelData.elements.filter(function (e) { return e.role === 'age'; })[0];
eq(ageEl.text, '18', 'age numeral on label');
labelData.elements.forEach(function (e, i) {
  if (e.type === 'text') {
    between(e.x, 0, 1, 'element ' + i + ' x in unit space');
    between(e.y, 0, 1, 'element ' + i + ' y in unit space');
    ok(e.size > 0, 'element ' + i + ' size positive');
  }
});
near(labelData.presentation, L.presentationScore(goodDesign), 0.001,
  'label data presentation matches score');

var names1 = L.seriesNaming(42, 8);
eq(names1.length, 8, 'seriesNaming count');
eq(JSON.stringify(names1), JSON.stringify(L.seriesNaming(42, 8)),
  'seriesNaming deterministic');
eq(new Set(names1).size, names1.length, 'series names unique');
ok(L.seriesNaming('maritime', 4).length === 4, 'themed series naming');

var identity = L.brandIdentity(
  { name: 'WhiskyBoss IB', series: 'Boss Cask Series', color: '#b3541e' }, [rel]);
between(identity.identityScore, 0, 1, 'identity score bounds');
between(identity.presentation, 0, 1, 'identity presentation bounds');
ok(identity.palette.base === '#b3541e', 'palette keeps brand colour');
ok(L.colorContrast(identity.palette.deep, identity.palette.pale) > 3,
  'palette deep/pale contrast usable');
eq(L.ageStatementText(18, true), '18 Years Old', 'age statement shown');
eq(L.ageStatementText(18, false), 'Single Cask', 'age statement hidden');

/* ---- releases & auctions ---- */
var R = releases.api;
var release = {
  name: 'WhiskyBoss IB Achavann 14 Year Old', caskId: 'c1', source: 'Achavann',
  region: 'Speyside-style', caskType: 'First-fill sherry butt', ageYears: 14,
  abv: 46, bottles: 320, bottleMl: 700, bottlePrice: 145, profile: profile,
  quality: 86, presentation: 0.8, year: 2026, unitCost: 19,
  caskCost: 30000, fixedCost: 2400, status: 'bottled', sold: 0
};
eq(R.criticScore(release), R.criticScore(release), 'critic score deterministic');
between(R.criticScore(release), 40, 100, 'critic score bounds');
eq(R.criticScore(release), E.criticScore(release, E.mulberry32(
  E.hashString(release.name + '|2026|c1'))),
  'critic score is engine score with identity seed');
var panel = R.criticPanel(release);
eq(panel.length, 3, 'three critics on panel');
panel.forEach(function (c) { between(c.score, 40, 100, c.critic + ' score bounds'); });
eq(JSON.stringify(R.criticPanel(release)), JSON.stringify(panel),
  'critic panel deterministic');

between(R.demandModel(release, MARKET, 50), 0, 1.6, 'demand bounds');
var cheap = Object.assign({}, release, { bottlePrice: 70 });
var pricey = Object.assign({}, release, { bottlePrice: 600 });
ok(R.demandModel(cheap, MARKET, 50) > R.demandModel(pricey, MARKET, 50),
  'cheaper release demands more');
ok(R.demandModel(release, { hype: 2 }, 50) > R.demandModel(release, { hype: 0.5 }, 50),
  'hype lifts demand');
ok(R.demandModel(release, MARKET, 90) > R.demandModel(release, MARKET, 10),
  'reputation lifts demand');
ok(R.expectedPrice(release) > 0, 'expected price positive');

var launch = R.launchRelease(release, { market: MARKET, reputation: 50, year: 2026 });
ok(launch.sold <= launch.bottles, 'sold never exceeds bottles');
ok(launch.sold >= 0, 'sold non-negative');
eq(launch.revenue, launch.sold * release.bottlePrice, 'revenue = sold x price');
between(launch.sellThrough, 0, 1, 'sell-through bounds');
eq(launch.release.criticScore, R.criticScore(release), 'launch stamps critic score');
eq(launch.release.sold, launch.sold, 'launch stamps sold count');
ok(launch.release.status !== 'bottled', 'launch moves status');
between(launch.reputationDelta, -5, 6, 'reputation delta bounds');
ok(R.reputationDelta(release, 95, 1) > R.reputationDelta(release, 50, 0.2),
  'acclaimed sell-out beats flop for reputation');
eq(release.sold, 0, 'launchRelease does not mutate input');

var path = R.auctionPath(launch.release, 10, MARKET);
eq(path.length, 11, 'auction path covers year 0..10');
path.forEach(function (p, i) {
  ok(p.price >= 0, 'auction price non-negative year ' + i);
  eq(p.yearOffset, i, 'auction year offset ' + i);
  between(p.remainingFraction, 0, 1, 'remaining fraction bounds year ' + i);
  ok(p.collectorDemand >= 0, 'collector demand non-negative year ' + i);
});
eq(JSON.stringify(R.auctionPath(launch.release, 10, MARKET)),
  JSON.stringify(path), 'auction path deterministic');
eq(R.auctionPath(launch.release, 0, MARKET).length, 1, 'zero-year path is launch only');
var stats = R.auctionStats(path);
eq(stats.start, path[0].price, 'auction stats start');
ok(stats.peak >= stats.end, 'peak at least final price');

var emptyIndex = R.collectorIndex([], MARKET, 2026);
eq(emptyIndex.index, 100, 'empty collector index is 100');
eq(emptyIndex.releaseCount, 0, 'empty index count');
var index = R.collectorIndex([launch.release], MARKET, 2030);
ok(index.index > 0, 'collector index positive');
eq(index.releaseCount, 1, 'collector index count');
ok(index.hottest && index.hottest.name === release.name, 'hottest release named');

var report = R.releaseReport(launch.release, MARKET, 50);
ok(report.lines.length >= 4, 'report has lines');
ok(report.text.indexOf(release.name) >= 0, 'report names the release');
between(report.demand, 0, 1.6, 'report demand bounds');

/* ---- end-to-end IB chain: hunt -> bottle -> label -> launch ---- */
var hunted = H.generateListings(2026, 20, MARKET, 2026)
  .filter(function (l) { return l.askingPrice < 120000; })[0] ||
  H.generateListings(2026, 20, MARKET, 2026)[0];
var chainCask = H.toOwnedCask(hunted, hunted.askingPrice);
var chainDesign = {
  template: 'noir', brandName: 'WhiskyBoss IB', series: 'Boss Cask Series',
  distillery: chainCask.source, ageYears: chainCask.ageYears, abv: 46
};
var chainBottled = B.bottleRelease(chainCask, {
  targetAbv: 46, year: 2026,
  presentation: L.presentationScore(chainDesign),
  reputation: 50
});
ok(chainBottled.release.bottles > 0, 'chain: bottles produced');
between(chainBottled.release.presentation, 0, 1, 'chain: presentation flows in');
var chainLaunch = R.launchRelease(chainBottled.release, {
  market: MARKET, reputation: 50, year: 2026
});
ok(chainLaunch.sold <= chainLaunch.bottles, 'chain: sold within outturn');
ok(chainLaunch.revenue >= 0, 'chain: revenue non-negative');
ok(R.auctionPath(chainLaunch.release, 5, MARKET).every(function (p) {
  return p.price >= 0;
}), 'chain: auction prices non-negative');

console.log('ib-brand: ' + assertions + ' assertions, ' + failures + ' failures');
if (failures > 0) process.exit(1);
