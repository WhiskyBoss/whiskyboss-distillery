'use strict';
/* WhiskyBoss Distillery + IB hub: module registry, shared empire state,
   lazy loader. Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32 */
window.DISTILLERY_MODULES=window.DISTILLERY_MODULES||[];
window.DISTILLERY_CATALOGS=window.DISTILLERY_CATALOGS||{};
var MANIFEST=[
  {id:'fermentation',file:'modules/fermentation.js',group:'Distillery'},
  {id:'still-house',file:'modules/still-house.js',group:'Distillery'},
  {id:'cask-warehouse',file:'modules/cask-warehouse.js',group:'Distillery'},
  {id:'blending-lab',file:'modules/blending-lab.js',group:'Distillery'},
  {id:'cask-hunting',file:'modules/cask-hunting.js',group:'IB Brand'},
  {id:'bottling',file:'modules/bottling.js',group:'IB Brand'},
  {id:'label-studio',file:'modules/label-studio.js',group:'IB Brand'},
  {id:'releases-auctions',file:'modules/releases-auctions.js',group:'IB Brand'},
  {id:'flavor-chemistry',file:'modules/flavor-chemistry.js',group:'World'},
  {id:'regions-water',file:'modules/regions-water.js',group:'World'},
  {id:'market-finance',file:'modules/market-finance.js',group:'World'},
  {id:'awards-visitor',file:'modules/awards-visitor.js',group:'World'},
  {id:'portfolio',file:'modules/portfolio.js',group:'Empire'},
  {id:'house-legacy',file:'modules/house-legacy.js',group:'Empire'},
  {id:'quality-lab',file:'modules/quality-lab.js',group:'Empire'},
  {id:'catalog-explorer',file:'modules/catalog-explorer.js',group:'Data'}
];
var CATALOGS=[
  {id:'barley-yeast',file:'data/catalog-barley-yeast.js'},
  {id:'cask-market',file:'data/catalog-cask-market.js'},
  {id:'distilleries',file:'data/catalog-distilleries.js'},
  {id:'compounds',file:'data/catalog-compounds.js'},
  {id:'tasting-lexicon',file:'data/catalog-tasting-lexicon.js'},
  {id:'cooperage',file:'data/catalog-cooperage.js'},
  {id:'vintages',file:'data/catalog-vintages.js'},
  {id:'auctions',file:'data/catalog-auctions.js'},
  {id:'labels',file:'data/catalog-labels.js'},
  {id:'regions-climate',file:'data/catalog-regions-climate.js'}
];
var LS_KEY='whiskyboss-distillery-v1';
function defaultState(){
  return {foundedAt:Date.now(),visits:0,year:2026,cash:250000,reputation:50,
    brandValue:100000,houseStyle:{fruit:0.6,peat:0.2,oak:0.5,sweet:0.6},
    brand:{name:'WhiskyBoss IB',series:'Boss Cask Series',color:'#b3541e'},
    casks:[],releases:[],ledger:[],awards:[],market:{hype:1,sherryShortage:0.3}};
}
var state;
try{state=Object.assign(defaultState(),JSON.parse(localStorage.getItem(LS_KEY)||'{}'));}
catch(e){state=defaultState();}
state.visits=(state.visits||0)+1;
var saveTimer=null;
function save(){clearTimeout(saveTimer);saveTimer=setTimeout(function(){
  try{localStorage.setItem(LS_KEY,JSON.stringify(state));}catch(e){}},250);}
save();
var seed=(Date.now()%2147483647)||1;
function rng(){seed|=0;seed=seed+0x6D2B79F5|0;
  var t=Math.imul(seed^seed>>>15,1|seed);
  t=t+Math.imul(t^t>>>7,61|t)^t;
  return((t^t>>>14)>>>0)/4294967296;}
var logEl=null;
function log(msg){if(!logEl)logEl=document.getElementById('log');
  if(logEl){var d=document.createElement('div');
    d.textContent=new Date().toLocaleTimeString()+'  '+msg;
    logEl.prepend(d);while(logEl.children.length>80)logEl.lastChild.remove();}}
function money(v){return '£'+Math.round(v).toLocaleString('en-GB');}
function renderStats(){
  var el=document.getElementById('hubStats');if(!el)return;
  var cards=[
    ['Site','#1007','Distillery + IB'],
    ['Empire year',String(state.year),'simulated time'],
    ['Cash',money(state.cash),'working capital'],
    ['Reputation',Math.round(state.reputation)+' / 100','house + IB brand'],
    ['Brand value',money(state.brandValue),'WhiskyBoss IB'],
    ['Casks owned',String((state.casks||[]).length),'in your warehouses'],
    ['Releases',String((state.releases||[]).length),'bottlings shipped'],
    ['Modules',String(MANIFEST.length),'lazy-loaded']
  ];
  el.innerHTML=cards.map(function(c){
    return '<div class="stat"><div class="k">'+c[0]+'</div><div class="v">'+c[1]+
      '</div><div class="u">'+c[2]+'</div></div>';}).join('');
}
var ctx={
  state:state,rng:rng,log:log,save:save,money:money,engine:window.WB_ENGINE,
  catalogs:CATALOGS,manifest:MANIFEST,
  spend:function(amount,label){
    amount=Math.max(0,amount||0);
    if(state.cash<amount){log('⚠️ Not enough cash for '+(label||'that')+' ('+money(amount)+')');return false;}
    state.cash-=amount;
    state.ledger.push({year:state.year,type:'spend',amount:-amount,label:label||''});
    renderStats();save();return true;
  },
  earn:function(amount,label){
    amount=Math.max(0,amount||0);state.cash+=amount;
    state.ledger.push({year:state.year,type:'earn',amount:amount,label:label||''});
    renderStats();save();return state.cash;
  },
  addReputation:function(delta,why){
    state.reputation=Math.max(0,Math.min(100,state.reputation+(delta||0)));
    state.brandValue=Math.max(10000,state.brandValue*(1+(delta||0)/220));
    if(why)log('⭐ Reputation '+(delta>=0?'+':'')+delta.toFixed(1)+' — '+why);
    renderStats();save();return state.reputation;
  },
  advanceYears:function(n){
    n=Math.max(0,Math.floor(n||1));state.year+=n;
    (state.casks||[]).forEach(function(c){c.ageYears=(c.ageYears||0)+n;});
    state.market.hype=Math.max(0.5,Math.min(2.4,
      state.market.hype+(rng()-0.47)*0.22));
    state.market.sherryShortage=Math.max(0,Math.min(1,
      state.market.sherryShortage+(rng()-0.5)*0.18));
    log('📅 Year '+state.year+' — market hype ×'+state.market.hype.toFixed(2));
    renderStats();save();return state.year;
  },
  loadCatalog:function(id){
    return new Promise(function(resolve,reject){
      if(window.DISTILLERY_CATALOGS[id])return resolve(window.DISTILLERY_CATALOGS[id]);
      var entry=CATALOGS.filter(function(c){return c.id===id;})[0];
      if(!entry)return reject(new Error('unknown catalog '+id));
      var s=document.createElement('script');s.src=entry.file;
      s.onload=function(){resolve(window.DISTILLERY_CATALOGS[id]);};
      s.onerror=function(){reject(new Error('failed to load '+entry.file));};
      document.head.appendChild(s);
    });
  }
};
window.DISTILLERY_CTX=ctx;
var loaded={},cleanup=null,currentGroup='All';
function loadModule(entry){
  return new Promise(function(resolve,reject){
    var existing=window.DISTILLERY_MODULES.filter(function(m){return m.id===entry.id;})[0];
    if(existing)return resolve(existing);
    if(loaded[entry.id])return loaded[entry.id].then(resolve,reject);
    loaded[entry.id]=new Promise(function(res,rej){
      var s=document.createElement('script');s.src=entry.file;
      s.onload=function(){
        var m=window.DISTILLERY_MODULES.filter(function(x){return x.id===entry.id;})[0];
        if(m)res(m);else rej(new Error(entry.file+' did not register '+entry.id));
      };
      s.onerror=function(){rej(new Error('failed to load '+entry.file));};
      document.head.appendChild(s);
    });
    loaded[entry.id].then(resolve,reject);
  });
}
function openModule(entry){
  var stage=document.getElementById('stage');
  stage.innerHTML='<h2>Loading '+entry.id+'…</h2>';
  loadModule(entry).then(function(mod){
    if(cleanup){try{cleanup();}catch(e){}cleanup=null;}
    stage.innerHTML='<h2>'+(mod.icon||'🥃')+' '+mod.title+'</h2>'+
      '<p style="color:var(--mut)">'+(mod.desc||'')+'</p><div id="modRoot"></div>';
    cleanup=mod.mount(document.getElementById('modRoot'),ctx)||null;
    log('Opened: '+mod.title);
    stage.scrollIntoView({behavior:'smooth',block:'start'});
  }).catch(function(err){
    stage.innerHTML='<h2>Could not load '+entry.id+'</h2><p style="color:var(--bad)">'+err.message+'</p>';
  });
}
function renderGrid(){
  var groups=['All'].concat(MANIFEST.map(function(m){return m.group;})
    .filter(function(g,i,a){return a.indexOf(g)===i;}));
  document.getElementById('groupTabs').innerHTML=groups.map(function(g){
    return '<button data-group="'+g+'" class="'+(g===currentGroup?'on':'')+'">'+g+'</button>';
  }).join('');
  document.querySelectorAll('#groupTabs button').forEach(function(b){
    b.addEventListener('click',function(){currentGroup=b.getAttribute('data-group');renderGrid();});
  });
  var items=MANIFEST.filter(function(m){return currentGroup==='All'||m.group===currentGroup;});
  document.getElementById('moduleGrid').innerHTML=items.map(function(m){
    return '<div class="card"><h3>'+m.id+'</h3><p>'+m.group+' · lazy-loaded module</p>'+
      '<button class="modbtn" data-open="'+m.id+'">Open</button></div>';
  }).join('');
  document.querySelectorAll('[data-open]').forEach(function(b){
    b.addEventListener('click',function(){
      openModule(MANIFEST.filter(function(m){return m.id===b.getAttribute('data-open');})[0]);
    });
  });
}
renderStats();renderGrid();
log('🥃 WhiskyBoss Distillery + IB open for business. Year '+state.year+', visit #'+state.visits+'.');
