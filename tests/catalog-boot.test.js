'use strict';
/* Catalog consumption + boot smoke for Distillery + IB #1007. */
const fs = require('fs'), path = require('path');
let n = 0, fails = 0;
function ok(c, m){ n++; if(!c){ fails++; console.log('FAIL', m); } }
const root = path.join(__dirname, '..');
const manifest = ['fermentation','still-house','cask-warehouse','blending-lab',
  'cask-hunting','bottling','label-studio','releases-auctions',
  'flavor-chemistry','regions-water','market-finance','awards-visitor',
  'portfolio','house-legacy','quality-lab','catalog-explorer'];
global.window = global; global.DISTILLERY_MODULES = [];
global.WB_ENGINE = require(path.join(root, 'js', 'engine.js'));
for(const id of manifest){
  const before = global.DISTILLERY_MODULES.length;
  const mod = require(path.join(root, 'modules', id + '.js'));
  const reg = global.DISTILLERY_MODULES.filter(m => m.id === id)[0];
  ok(!!reg, id + ' registers');
  ok(reg && typeof reg.mount === 'function', id + ' has mount');
  ok(reg && reg.api && Object.keys(reg.api).length >= 3, id + ' has api');
  ok(global.DISTILLERY_MODULES.length === before + 1, id + ' registers once');
  ok(mod === reg, id + ' exports registered module');
}
ok(global.DISTILLERY_MODULES.length === 16, '16 modules total');

const explorer = require(path.join(root, 'modules', 'catalog-explorer.js'));
const catalogs = ['barley-yeast','cask-market','distilleries','compounds',
  'tasting-lexicon','cooperage','vintages','auctions','labels','regions-climate'];
let totalRows = 0;
for(const cid of catalogs){
  const file = path.join(root, 'data', 'catalog-' + cid + '.js');
  const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size;
  const headBuf = Buffer.alloc(4000), tailBuf = Buffer.alloc(4000);
  fs.readSync(fd, headBuf, 0, 4000, 0);
  fs.readSync(fd, tailBuf, 0, 4000, size - 4000);
  fs.closeSync(fd);
  const lineCount = parseInt(require('child_process')
    .execFileSync('wc', ['-l', file]).toString().trim().split(/\s+/)[0], 10);
  const head = headBuf.toString('utf8').split('\n');
  const tail = tailBuf.toString('utf8').split('\n');
  ok(head[0].includes('DISTILLERY_CATALOGS'), cid + ' header');
  ok(head[1].includes("'" + cid + "'"), cid + ' registers id');
  ok(size < 100 * 1024 * 1024, cid + ' under 100MB');
  const rowCount = lineCount - 3;
  totalRows += rowCount;
  ok(rowCount > 100000, cid + ' >100k rows (' + rowCount + ')');
  const tailRows = tail.filter(l => l.startsWith('['));
  const sampleLines = head.slice(2, 8).concat(tailRows.slice(-2));
  const seen = new Set(); let fields = null;
  sampleLines.forEach((l, idx) => {
    const row = JSON.parse(l.replace(/,$/, ''));
    if(fields === null) fields = row.length;
    ok(row.length === fields, cid + ' sample ' + idx + ' field count');
    ok(!seen.has(JSON.stringify(row)), cid + ' sample unique');
    seen.add(JSON.stringify(row));
  });
  const slice = {title: cid, fields: Array.from({length: fields}, (_, i) => 'f' + i),
    rows: sampleLines.map(l => JSON.parse(l.replace(/,$/, '')))};
  const stats = explorer.api.catalogStats(slice);
  ok(stats.rows === slice.rows.length, cid + ' explorer stats');
  let rs = 7;
  const sampled = explorer.api.sampleCatalog(slice, 3,
    () => { rs = (rs * 1103515245 + 12345) % 2147483648; return rs / 2147483648; });
  ok(sampled.length === 3, cid + ' explorer sample');
  const hits = explorer.api.searchCatalog(slice, String(slice.rows[0][1]).slice(0, 4), 10);
  ok(hits.length >= 1, cid + ' explorer search finds rows');
}
console.log('catalog rows total:', totalRows);
ok(totalRows > 7000000, 'over 7M catalog rows');
console.log(`catalog-boot: ${n} assertions, ${fails} failures`);
process.exit(fails ? 1 : 0);
