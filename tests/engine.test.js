'use strict';
/* Shared engine invariants: chemistry, aging, blending, market, scoring. */
const E = require('../js/engine.js');
let n = 0, fails = 0;
function ok(c, m){ n++; if(!c){ fails++; console.log('FAIL', m); } }
function between(v, lo, hi, m){ ok(v >= lo && v <= hi, m + ' (' + v + ')'); }

/* fermentation */
for(const barley of Object.keys(E.BARLEY)) for(const yeast of Object.keys(E.YEAST)){
  const w = E.ferment({barley, yeast, tempC: 28, days: 3, peatPpm: 20});
  between(w.washAbv, 2, 12, 'wash ABV bounds');
  ok(w.profile.phenol > 0.2, 'peat shows in wash');
  E.COMPOUNDS.forEach(c => ok(isFinite(w.profile[c]) && w.profile[c] >= 0, 'profile finite ' + c));
}
const cold = E.ferment({tempC: 15, days: 3}), warm = E.ferment({tempC: 30, days: 3});
ok(warm.washAbv > cold.washAbv, 'warm ferment yields more alcohol');
const shortF = E.ferment({days: 1}), longF = E.ferment({days: 6});
ok(longF.profile.acid >= shortF.profile.acid, 'long ferment more acid');

/* distillation cuts */
const wash = E.ferment({peatPpm: 40});
const tight = E.distill(wash, {cutStart: 0.35, cutEnd: 0.55, reflux: 0.8});
const wide = E.distill(wash, {cutStart: 0.05, cutEnd: 0.95, reflux: 0.1});
ok(tight.profile.aldehyde < wide.profile.aldehyde, 'later heads cut removes aldehydes');
ok(wide.profile.phenol > tight.profile.phenol, 'wide tails cut keeps phenols');
between(tight.spiritAbv, 52, 78, 'spirit ABV bounds');
ok(wide.heartsFraction > tight.heartsFraction, 'wide cut more hearts');

/* aging kinetics */
const spirit = E.distill(wash, {});
let prevExtraction = -1, prevVolume = 2;
for(const years of [0, 3, 8, 12, 18, 25, 40, 50]){
  const a = E.ageCask(spirit, {cask: 'First-fill sherry butt', years});
  ok(a.extraction >= prevExtraction, 'extraction monotonic at ' + years + 'y');
  ok(a.volumeFactor <= prevVolume && a.volumeFactor > 0, 'angel share shrinks volume ' + years + 'y');
  between(a.finalAbv, 38, 72, 'final ABV bounds');
  between(a.quality, 5, 99, 'quality bounds');
  prevExtraction = a.extraction; prevVolume = a.volumeFactor;
}
const young = E.ageCask(spirit, {years: 3}), old = E.ageCask(spirit, {years: 25});
ok(old.profile.vanillin > young.profile.vanillin, 'vanillin grows with age');
ok(old.profile.sulfur < young.profile.sulfur, 'sulfur mellows with age');
const warmWh = E.ageCask(spirit, {years: 12, warehouseTempC: 28});
const coldWh = E.ageCask(spirit, {years: 12, warehouseTempC: 6});
ok(warmWh.extraction > coldWh.extraction, 'warm warehouse extracts faster');
ok(warmWh.volumeFactor < coldWh.volumeFactor, 'warm warehouse loses more');
for(const cask of Object.keys(E.CASKS)){
  const a = E.ageCask(spirit, {cask, years: 15});
  E.COMPOUNDS.forEach(c => ok(isFinite(a.profile[c]), cask + ' finite ' + c));
}

/* tasting notes from concentrations */
const peaty = E.tastingNotes(Object.assign(E.zeroProfile(), {phenol: 1.5, ester: 0.1}));
ok(peaty.length && peaty[0].compound === 'phenol', 'peat dominates notes');
ok(E.tastingNotes(E.zeroProfile()).length === 0, 'blank profile no notes');
between(E.scoreProfile(old.profile, old.quality), 1, 100, 'score bounds');

/* blending optimizer beats equal weights */
const cands = [3, 12, 25].map(y => ({profile: E.ageCask(spirit, {years: y}).profile}));
const target = E.ageCask(spirit, {years: 16}).profile;
const opt = E.optimizeBlend(cands, target);
const equal = E.profileDistance(E.blendProfiles(cands.map(c => ({profile: c.profile, weight: 1}))), target);
ok(opt.distance <= equal + 1e-9, 'optimizer improves blend (' + opt.distance.toFixed(3) + ' <= ' + equal.toFixed(3) + ')');
ok(Math.abs(opt.weights.reduce((a, b) => a + b, 0) - 1) < 1e-6, 'weights sum to 1');
ok(opt.weights.every(w => w >= 0), 'weights non-negative');

/* market pricing */
for(const region of Object.keys(E.REGIONS)){
  const p = E.caskPrice({region, ageYears: 18, quality: 85, volumeL: 500, caskType: 'First-fill sherry butt'},
    {hype: 1.2, sherryShortage: 0.5});
  ok(p > 0 && isFinite(p), 'price positive ' + region);
}
const youngPrice = E.caskPrice({region: 'Speyside-style', ageYears: 3, quality: 70, volumeL: 200}, {});
const oldPrice = E.caskPrice({region: 'Speyside-style', ageYears: 30, quality: 90, volumeL: 200}, {});
ok(oldPrice > youngPrice * 3, 'old quality casks cost much more');
const sherryScarce = E.caskPrice({region: 'Highland-style', ageYears: 12, quality: 80, volumeL: 500, caskType: 'First-fill sherry butt'}, {sherryShortage: 1});
const sherryPlenty = E.caskPrice({region: 'Highland-style', ageYears: 12, quality: 80, volumeL: 500, caskType: 'First-fill sherry butt'}, {sherryShortage: 0});
ok(sherryScarce > sherryPlenty, 'sherry shortage raises sherry cask price');

/* release economics + critic determinism */
const eco = E.releaseEconomics({bottles: 300, bottlePrice: 150, demand: 0.8, caskCost: 20000});
ok(eco.sold <= eco.bottles && eco.sold > 0, 'sold bounded');
ok(eco.profit === eco.revenue - eco.cost, 'profit arithmetic');
const rel = {name: 'Test Release', profile: old.profile, quality: old.quality, presentation: 0.8, bottlePrice: 180};
ok(E.criticScore(rel) === E.criticScore(rel), 'critic deterministic');
between(E.criticScore(rel), 40, 100, 'critic bounds');

/* persistence round-trip shape (state serialization) */
const state = {year: 2040, cash: 123456, casks: [{id: 1, profile: old.profile}], releases: [rel]};
const round = JSON.parse(JSON.stringify(state));
ok(round.cash === state.cash && round.casks[0].profile.ester === old.profile.ester,
  'state JSON round-trip');

console.log(`engine: ${n} assertions, ${fails} failures`);
process.exit(fails ? 1 : 0);
