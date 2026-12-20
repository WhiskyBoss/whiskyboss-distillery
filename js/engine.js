'use strict';
/* WhiskyBoss Distillery + IB — shared flavor-chemistry & business engine.
   Pure logic, no DOM. Used by every module; tested in Node.
   Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
   Copyright (c) 2026 WhiskyBoss. All Rights Reserved. */
(function(global){
function clamp(v,lo,hi){return v<lo?lo:(v>hi?hi:v);}
function mulberry32(seed){var a=(seed>>>0)||1;return function(){a|=0;a=a+0x6D2B79F5|0;
  var t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;
  return((t^t>>>14)>>>0)/4294967296;};}
function hashString(s){var h=0x811c9dc5;s=String(s);
  for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193);}return h>>>0;}

/* Flavor compound families tracked everywhere (relative concentration units).
   ester=fruity, aldehyde=green/grassy, lactone=coconut/creamy,
   phenol=smoke/peat, vanillin=vanilla, tannin=oak/dry, sulfur=meaty/rubber,
   acid=sour/citrus, alcoholHeat=spirit heat, sugarSweet=malt sweetness. */
var COMPOUNDS=['ester','aldehyde','lactone','phenol','vanillin','tannin',
  'sulfur','acid','alcoholHeat','sugarSweet'];
function zeroProfile(){var p={};COMPOUNDS.forEach(function(c){p[c]=0;});return p;}
function cloneProfile(p){var o=zeroProfile();COMPOUNDS.forEach(function(c){o[c]=p[c]||0;});return o;}
function profileDistance(a,b){var s=0;COMPOUNDS.forEach(function(c){
  var d=(a[c]||0)-(b[c]||0);s+=d*d;});return Math.sqrt(s);}
function blendProfiles(items){ /* items: [{profile, weight}] weights normalized */
  var tot=0,out=zeroProfile();
  items.forEach(function(it){tot+=Math.max(0,it.weight);});
  if(tot<=0)return out;
  items.forEach(function(it){var w=Math.max(0,it.weight)/tot;
    COMPOUNDS.forEach(function(c){out[c]+=(it.profile[c]||0)*w;});});
  return out;
}

/* ---- Fermentation: barley + yeast + temperature + duration -> wash ---- */
var BARLEY={
  'Concerto-style':{extract:0.82,protein:0.095,flavor:0.5},
  'Golden Promise-style':{extract:0.78,protein:0.105,flavor:0.72},
  'Bere heritage':{extract:0.71,protein:0.12,flavor:0.9},
  'Rye-malted blend':{extract:0.76,protein:0.11,flavor:0.85},
  'Peated malt':{extract:0.80,protein:0.098,flavor:0.65},
  'Chocolate malt':{extract:0.74,protein:0.115,flavor:0.88}
};
var YEAST={
  'Distillers M-style':{ester:0.55,attenuation:0.86,tempOpt:30},
  'Fruity ester bomb':{ester:0.95,attenuation:0.82,tempOpt:26},
  'Brewers ale':{ester:0.7,attenuation:0.80,tempOpt:22},
  'Wild ambient':{ester:0.8,attenuation:0.75,tempOpt:20},
  'Clean neutral':{ester:0.3,attenuation:0.90,tempOpt:32}
};
function ferment(opts){
  opts=opts||{};
  var barley=BARLEY[opts.barley]||BARLEY['Concerto-style'];
  var yeast=YEAST[opts.yeast]||YEAST['Distillers M-style'];
  var tempC=clamp(opts.tempC==null?28:opts.tempC,14,40);
  var days=clamp(opts.days==null?3:opts.days,1,7);
  var peatPpm=clamp(opts.peatPpm||0,0,80);
  var tempFactor=Math.exp(-Math.pow(tempC-yeast.tempOpt,2)/90);
  var timeFactor=1-Math.exp(-days/1.8);
  var washAbv=clamp(11*barley.extract*yeast.attenuation*tempFactor*timeFactor,2,12);
  var p=zeroProfile();
  p.ester=clamp(yeast.ester*tempFactor*(0.5+timeFactor)*1.4,0,2);
  p.aldehyde=clamp(0.7*(1-timeFactor)+0.15,0,1.5);
  p.sugarSweet=clamp(barley.flavor*(1-yeast.attenuation*timeFactor)*1.6,0,1.5);
  p.acid=clamp(0.12+0.25*Math.max(0,days-3)/4+0.1*(1-tempFactor),0,1);
  p.sulfur=clamp(0.35*(1-tempFactor)+0.08,0,1);
  p.phenol=clamp(peatPpm/45,0,1.8);
  p.alcoholHeat=clamp(washAbv/14,0,1);
  p.lactone=0.05; p.vanillin=0.02; p.tannin=0.01;
  return {washAbv:washAbv,profile:p,yieldLitersPerTonne:clamp(430*barley.extract*yeast.attenuation,200,460)};
}

/* ---- Pot still distillation: reflux + cut points shape new-make spirit ---- */
function distill(wash,opts){
  opts=opts||{};
  var reflux=clamp(opts.reflux==null?0.5:opts.reflux,0,1);       // tall still / slow run
  var cutStart=clamp(opts.cutStart==null?0.18:opts.cutStart,0.02,0.6); // heads cut fraction
  var cutEnd=clamp(opts.cutEnd==null?0.72:opts.cutEnd,0.3,0.98);       // tails cut fraction
  if(cutEnd<=cutStart+0.05)cutEnd=cutStart+0.05;
  var hearts=cutEnd-cutStart;
  var p=cloneProfile(wash.profile);
  /* Heads carry aldehydes/sulfur; tails carry phenols/heavy oils. */
  p.aldehyde*=clamp(1-cutStart*2.2,0.08,1);
  p.sulfur*=clamp(1-cutStart*1.8,0.1,1)*(0.4+0.6*reflux);
  p.phenol*=clamp(0.45+cutEnd*0.75,0.3,1.25);
  p.ester*=clamp(0.55+hearts*0.8-reflux*0.18,0.25,1.3);
  p.sugarSweet*=clamp(0.7+hearts*0.4,0.4,1.2);
  p.acid*=clamp(1.15-cutEnd*0.5,0.5,1.15);
  p.alcoholHeat=clamp(0.55+reflux*0.35-hearts*0.25,0.15,1);
  var spiritAbv=clamp(58+reflux*14-hearts*10,52,78);
  return {profile:p,spiritAbv:spiritAbv,heartsFraction:hearts,
    newMakeLitersPerTonne:clamp(wash.yieldLitersPerTonne*hearts*1.9,60,420)};
}

/* ---- Cask aging: extraction kinetics + angel's share + oxidation ---- */
var CASKS={
  'First-fill bourbon barrel':{vanillin:0.9,lactone:0.85,tannin:0.45,sweet:0.7,rate:1.0,sizeL:200},
  'Refill bourbon barrel':{vanillin:0.4,lactone:0.4,tannin:0.3,sweet:0.4,rate:0.55,sizeL:200},
  'First-fill sherry butt':{vanillin:0.55,lactone:0.35,tannin:0.85,sweet:0.95,rate:0.8,sizeL:500},
  'Refill sherry butt':{vanillin:0.3,lactone:0.2,tannin:0.55,sweet:0.6,rate:0.45,sizeL:500},
  'Port pipe':{vanillin:0.45,lactone:0.3,tannin:0.6,sweet:1.0,rate:0.85,sizeL:550},
  'Virgin oak cask':{vanillin:1.1,lactone:1.0,tannin:1.0,sweet:0.8,rate:1.25,sizeL:250},
  'Wine barrique':{vanillin:0.5,lactone:0.45,tannin:0.7,sweet:0.65,rate:0.9,sizeL:225},
  'Mizunara-style oak':{vanillin:0.6,lactone:0.5,tannin:0.5,sweet:0.55,rate:0.6,sizeL:480}
};
function ageCask(spirit,opts){
  opts=opts||{};
  var cask=CASKS[opts.cask]||CASKS['First-fill bourbon barrel'];
  var years=clamp(opts.years==null?12:opts.years,0,50);
  var tempC=clamp(opts.warehouseTempC==null?11:opts.warehouseTempC,2,32);
  var humidity=clamp(opts.humidity==null?0.75:opts.humidity,0.3,0.98);
  var charLevel=clamp(opts.charLevel==null?3:opts.charLevel,0,4);
  var climateRate=Math.exp((tempC-11)/14);                 // warm warehouse = faster
  var surface=Math.pow(200/cask.sizeL,0.33);               // small cask = more wood contact
  var extraction=1-Math.exp(-years*0.16*cask.rate*climateRate*surface*(0.7+charLevel*0.14));
  var p=cloneProfile(spirit.profile);
  p.vanillin+=cask.vanillin*extraction*1.5;
  p.lactone+=cask.lactone*extraction*1.3;
  p.tannin+=cask.tannin*extraction*1.25;
  p.sugarSweet+=cask.sweet*extraction*0.9;
  /* Volatile loss + oxidation mellowing with time. */
  var mellow=1-Math.exp(-years*0.07*climateRate);
  p.aldehyde*=1-0.75*mellow;
  p.sulfur*=1-0.85*mellow;
  p.phenol*=1-0.35*mellow;
  p.ester*=1+0.45*mellow-0.2*Math.max(0,years-30)/20;      // very old: fruit fades
  p.alcoholHeat*=1-0.5*mellow;
  p.acid+=0.18*mellow;
  /* Angel's share: volume loss/yr; ABV drift depends on humidity. */
  var lossRate=clamp(0.02*climateRate*(1.25-humidity*0.5),0.004,0.09);
  var volumeFactor=Math.pow(1-lossRate,years);
  var abvDrift=(humidity-0.72)*years*0.55;                  // humid: ABV falls; dry: rises
  var finalAbv=clamp((spirit.spiritAbv||63.5)-abvDrift-Math.max(0,years-25)*0.12,38,72);
  var quality=clamp(52+38*(1-Math.exp(-years/13))*Math.min(1.15,cask.rate+0.25)
    -Math.max(0,p.tannin-1.15)*14-Math.max(0,p.sulfur-0.25)*22
    -Math.max(0,years-42)*1.1,5,99);
  return {profile:p,years:years,finalAbv:finalAbv,volumeFactor:volumeFactor,
    lossRatePerYear:lossRate,extraction:extraction,quality:quality,caskSizeL:cask.sizeL};
}

/* ---- Tasting notes generated from compound concentrations ---- */
var NOTE_BANDS={
  ester:[[0.25,'green apple'],[0.55,'pear drops'],[0.9,'tropical fruit'],[1.3,'banana foam']],
  aldehyde:[[0.2,'cut grass'],[0.5,'green leaves'],[0.9,'raw spirit']],
  lactone:[[0.25,'coconut'],[0.6,'creamy fudge'],[1.0,'buttered popcorn']],
  phenol:[[0.15,'gentle smoke'],[0.5,'bonfire smoke'],[0.95,'peat reek'],[1.4,'medicinal iodine']],
  vanillin:[[0.25,'vanilla pod'],[0.65,'vanilla custard'],[1.1,'bourbon vanilla blast']],
  tannin:[[0.3,'polished oak'],[0.7,'dry oak spice'],[1.1,'over-oaked bitterness']],
  sulfur:[[0.18,'struck match'],[0.45,'rubbery'],[0.8,'meaty funk']],
  acid:[[0.2,'citrus zest'],[0.5,'sour apple'],[0.85,'vinegary edge']],
  alcoholHeat:[[0.45,'warming'],[0.75,'fiery'],[1.0,'raw heat']],
  sugarSweet:[[0.35,'honey'],[0.7,'malt biscuit'],[1.1,'demerara sugar']]
};
function tastingNotes(profile){
  var scored=[];
  COMPOUNDS.forEach(function(c){
    var v=profile[c]||0,bands=NOTE_BANDS[c],note=null;
    bands.forEach(function(b){if(v>=b[0])note=b[1];});
    if(note)scored.push({compound:c,note:note,intensity:v});
  });
  scored.sort(function(a,b){return b.intensity-a.intensity;});
  return scored;
}
function scoreProfile(profile,quality){
  var notes=tastingNotes(profile);
  var balance=100-profileDistance(profile,{ester:0.8,aldehyde:0.12,lactone:0.55,
    phenol:0.35,vanillin:0.6,tannin:0.45,sulfur:0.05,acid:0.25,alcoholHeat:0.4,
    sugarSweet:0.7})*26;
  return clamp(Math.round((quality==null?balance:quality*0.62+balance*0.38)
    +Math.min(4,notes.length*0.4)),1,100);
}

/* ---- Blending optimizer: coordinate descent on weights ---- */
function optimizeBlend(candidates,target,iters){
  var n=candidates.length;
  if(!n)return{weights:[],profile:zeroProfile(),distance:Infinity};
  var w=candidates.map(function(){return 1/n;});
  function dist(weights){return profileDistance(
    blendProfiles(candidates.map(function(c,i){return{profile:c.profile,weight:weights[i]};})),
    target);}
  var best=dist(w),step=0.25;
  iters=iters||400;
  for(var it=0;it<iters;it++){
    var improved=false;
    for(var i=0;i<n;i++)for(var j=0;j<n;j++){
      if(i===j||w[j]<=0)continue;
      var move=Math.min(step,w[j]);
      var trial=w.slice();trial[i]+=move;trial[j]-=move;
      var d=dist(trial);
      if(d<best-1e-9){w=trial;best=d;improved=true;}
    }
    if(!improved){step*=0.55;if(step<1e-5)break;}
  }
  return {weights:w,distance:best,
    profile:blendProfiles(candidates.map(function(c,i){return{profile:c.profile,weight:w[i]};}))};
}

/* ---- Market: cask price from age/quality/region hype, never negative ---- */
var REGIONS={
  'Speyside-style':{fruit:1.15,peat:0.1,hype:1.05},
  'Islay-style':{fruit:0.7,peat:1.6,hype:1.25},
  'Highland-style':{fruit:0.95,peat:0.45,hype:1.0},
  'Lowland-style':{fruit:0.9,peat:0.05,hype:0.85},
  'Campbeltown-style':{fruit:0.8,peat:0.7,hype:1.35},
  'Island-style':{fruit:0.85,peat:0.8,hype:1.1},
  'Taiwan-style':{fruit:1.25,peat:0.15,hype:1.2},
  'Japanese-style':{fruit:1.05,peat:0.3,hype:1.45}
};
function caskPrice(cask,market){
  market=market||{};
  var region=REGIONS[cask.region]||REGIONS['Highland-style'];
  var hype=clamp(market.hype==null?1:market.hype,0.4,3);
  var shortage=clamp(market.sherryShortage||0,0,1);
  var ageFactor=Math.pow(1+Math.max(0,cask.ageYears||0),1.32);
  var qualityFactor=0.45+Math.pow(clamp(cask.quality||60,1,100)/100,2.1)*2.4;
  var sherryBoost=/sherry/i.test(cask.caskType||'')?1+shortage*0.9:1;
  var price=900*ageFactor*qualityFactor*region.hype*hype*sherryBoost
    *clamp((cask.volumeL||200)/200,0.2,3);
  return Math.max(50,Math.round(price));
}
function releaseEconomics(opts){
  var bottles=Math.max(1,Math.floor(opts.bottles||200));
  var price=clamp(opts.bottlePrice||120,5,20000);
  var demand=clamp(opts.demand==null?0.7:opts.demand,0,1.6);
  var sold=Math.min(bottles,Math.round(bottles*demand));
  var revenue=sold*price;
  var cost=(opts.caskCost||0)+bottles*clamp(opts.unitCost||14,1,500)+(opts.fixedCost||2500);
  return {bottles:bottles,sold:sold,revenue:revenue,cost:cost,profit:revenue-cost,
    sellThrough:bottles?sold/bottles:0};
}
function criticScore(release,rng){
  rng=rng||mulberry32(hashString(release.name||'release'));
  var base=scoreProfile(release.profile,release.quality);
  var presentation=clamp(release.presentation==null?0.6:release.presentation,0,1);
  var value=clamp(1.15-(release.bottlePrice||120)/900,0.55,1.1);
  var noise=(rng()-0.5)*6;
  return clamp(Math.round(base*0.78+presentation*12*value+noise),40,100);
}

var api={clamp:clamp,mulberry32:mulberry32,hashString:hashString,COMPOUNDS:COMPOUNDS,
  zeroProfile:zeroProfile,cloneProfile:cloneProfile,profileDistance:profileDistance,
  blendProfiles:blendProfiles,BARLEY:BARLEY,YEAST:YEAST,ferment:ferment,distill:distill,
  CASKS:CASKS,ageCask:ageCask,NOTE_BANDS:NOTE_BANDS,tastingNotes:tastingNotes,
  scoreProfile:scoreProfile,optimizeBlend:optimizeBlend,REGIONS:REGIONS,
  caskPrice:caskPrice,releaseEconomics:releaseEconomics,criticScore:criticScore};
global.WB_ENGINE=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
