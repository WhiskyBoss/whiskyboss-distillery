'use strict';
/*
 * WhiskyBoss Distillery + IB — Catalog Explorer (Data)
 * ====================================================
 * The empire's reference shelves: ten lazy-loaded catalogs
 * (barley & yeast, cask market, distilleries, compounds, tasting
 * lexicon, cooperage, vintages, auctions, labels, regions & climate)
 * in window.DISTILLERY_CATALOGS[id] = {title, fields, rows} form.
 *
 * Every catalog is genuinely consumed here — statistics, search,
 * sampling — and two get domain treatment: cask-market rows become
 * a scored watchlist, tasting-lexicon rows become usable notes.
 * Pure logic in `api`; DOM only in mount(). Fictional data only.
 *
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
 */
(function () {
  var E = (typeof window !== 'undefined' && window.WB_ENGINE) ||
    (typeof require !== 'undefined' ? require('../js/engine.js') : null);
  function clamp(v, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) v = lo;
    return v < lo ? lo : (v > hi ? hi : v);
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function rngFrom(rngOrSeed) {
    if (typeof rngOrSeed === 'function') return rngOrSeed;
    if (typeof rngOrSeed === 'number' && E && E.mulberry32) {
      return E.mulberry32(rngOrSeed);
    }
    return Math.random;
  }
  function rowsOf(cat) {
    return cat && Array.isArray(cat.rows) ? cat.rows : [];
  }
  function fieldsOf(cat) {
    if (cat && Array.isArray(cat.fields) && cat.fields.length) return cat.fields;
    var rows = rowsOf(cat);
    var width = rows.length && Array.isArray(rows[0]) ? rows[0].length : 0;
    var fields = [];
    for (var i = 0; i < width; i++) fields.push('field' + i);
    return fields;
  }
  function fieldIndex(fields, patterns) {
    for (var p = 0; p < patterns.length; p++) {
      for (var i = 0; i < fields.length; i++) {
        if (patterns[p].test(String(fields[i]))) return i;
      }
    }
    return -1;
  }
  function catalogStats(cat) {
    var rows = rowsOf(cat);
    var fields = fieldsOf(cat);
    var numeric = [], text = [];
    fields.forEach(function (field, c) {
      var values = [], counts = {}, nonEmpty = 0;
      rows.forEach(function (row) {
        var v = Array.isArray(row) ? row[c] : undefined;
        if (v == null || v === '') return;
        nonEmpty++;
        if (typeof v === 'number' && isFinite(v)) values.push(v);
        else counts[String(v)] = (counts[String(v)] || 0) + 1;
      });
      if (values.length > nonEmpty / 2 && values.length > 0) {
        var sorted = values.slice().sort(function (a, b) { return a - b; });
        var mean = values.reduce(function (s, v) { return s + v; }, 0) / values.length;
        var variance = values.length > 1
          ? values.reduce(function (s, v) { return s + (v - mean) * (v - mean); }, 0) /
            (values.length - 1)
          : 0;
        numeric.push({
          field: field, index: c, n: values.length, mean: mean,
          sd: Math.sqrt(variance), min: sorted[0], max: sorted[sorted.length - 1],
          median: sorted[Math.floor(sorted.length / 2)]
        });
      } else {
        var distinct = Object.keys(counts);
        var top = distinct.sort(function (a, b) { return counts[b] - counts[a]; })[0];
        text.push({
          field: field, index: c, distinct: distinct.length,
          topValue: top == null ? null : top,
          topCount: top == null ? 0 : counts[top]
        });
      }
    });
    return {
      title: (cat && cat.title) || 'Untitled catalog',
      rows: rows.length,
      rowCount: rows.length,
      fields: fields,
      fieldCount: fields.length,
      numeric: numeric,
      text: text,
      numericFields: numeric.map(function (s) { return s.field; }),
      textFields: text.map(function (s) { return s.field; })
    };
  }
  function searchCatalog(cat, query, limit) {
    var rows = rowsOf(cat);
    var q = String(query == null ? '' : query).toLowerCase();
    var cap = Math.max(0, Math.floor(limit == null ? 50 : limit));
    var out = [];
    for (var i = 0; i < rows.length && out.length < cap; i++) {
      var row = rows[i];
      if (!q) { out.push(row); continue; }
      var cells = Array.isArray(row) ? row : [row];
      for (var c = 0; c < cells.length; c++) {
        if (String(cells[c]).toLowerCase().indexOf(q) >= 0) {
          out.push(row);
          break;
        }
      }
    }
    return out;
  }
  function sampleCatalog(cat, n, rngOrSeed) {
    var rows = rowsOf(cat);
    var rng = rngFrom(rngOrSeed);
    var wanted = Math.min(Math.max(0, Math.floor(n == null ? 8 : n)), rows.length);
    var out = [], seen = {}, guard = 0;
    while (out.length < wanted && guard++ < wanted * 60 + 60) {
      var i = Math.floor(rng() * rows.length);
      if (seen[i]) continue;
      seen[i] = 1;
      out.push(rows[i]);
    }
    return out;
  }
  function watchlistFromRows(rowsOrCat, fields, limit) {
    var rows, cols;
    if (rowsOrCat && !Array.isArray(rowsOrCat) && Array.isArray(rowsOrCat.rows)) {
      rows = rowsOrCat.rows;
      cols = fields || fieldsOf(rowsOrCat);
    } else {
      rows = Array.isArray(rowsOrCat) ? rowsOrCat : [];
      cols = fields || (rows.length && Array.isArray(rows[0])
        ? rows[0].map(function (_, i) { return 'field' + i; }) : []);
    }
    var idx = {
      name: fieldIndex(cols, [/distiller|source|name|cask.?id|^id$/i]),
      region: fieldIndex(cols, [/region/i]),
      caskType: fieldIndex(cols, [/cask|wood|barrel|butt/i]),
      age: fieldIndex(cols, [/age|years|vintage/i]),
      price: fieldIndex(cols, [/price|asking|cost|value/i]),
      quality: fieldIndex(cols, [/quality|score|rating/i]),
      volume: fieldIndex(cols, [/volume|litre|liter|size/i])
    };
    var entries = rows.filter(Array.isArray).map(function (row, i) {
      function cell(k) { return idx[k] >= 0 ? row[idx[k]] : null; }
      function numCell(k) {
        var v = Number(cell(k));
        return isFinite(v) ? v : null;
      }
      var age = numCell('age');
      var price = numCell('price');
      var quality = numCell('quality');
      var label = cell('name') != null ? String(cell('name'))
        : row.slice(0, 2).join(' · ') || ('Row ' + (i + 1));
      var pricePerYear = price != null && age != null && age > 0
        ? price / age : null;
      var score = 50;
      if (quality != null) score += (clamp(quality, 0, 100) - 60) * 0.55;
      if (age != null) score += clamp(age, 0, 30) * 0.7;
      if (pricePerYear != null) score -= clamp(Math.log10(pricePerYear + 1) * 7, 0, 32);
      if (/sherry/i.test(String(cell('caskType') || ''))) score += 4;
      score = Math.round(clamp(score, 0, 100));
      var reasons = [];
      if (quality != null && quality >= 85) reasons.push('high quality (' + quality + ')');
      if (age != null && age >= 15) reasons.push('mature at ' + age + 'y');
      if (pricePerYear != null && pricePerYear < 900) {
        reasons.push('cheap per year of age (£' + Math.round(pricePerYear) + '/y)');
      }
      if (/sherry/i.test(String(cell('caskType') || ''))) reasons.push('sherry wood');
      if (!reasons.length) reasons.push('worth a closer look');
      return {
        label: label,
        region: cell('region') != null ? String(cell('region')) : null,
        caskType: cell('caskType') != null ? String(cell('caskType')) : null,
        ageYears: age, price: price, quality: quality,
        volumeL: numCell('volume'),
        pricePerYear: pricePerYear,
        score: score,
        reason: reasons.join('; '),
        row: row
      };
    }).sort(function (a, b) { return b.score - a.score; });
    var cap = Math.max(0, Math.floor(limit == null ? 12 : limit));
    return cap ? entries.slice(0, cap) : entries;
  }
  function lexiconNotes(rowsOrCat, rngOrSeed, n) {
    var rows, cols;
    if (rowsOrCat && !Array.isArray(rowsOrCat) && Array.isArray(rowsOrCat.rows)) {
      rows = rowsOrCat.rows;
      cols = fieldsOf(rowsOrCat);
    } else {
      rows = Array.isArray(rowsOrCat) ? rowsOrCat : [];
      cols = rows.length && Array.isArray(rows[0])
        ? rows[0].map(function (_, i) { return 'field' + i; }) : [];
    }
    var idx = {
      term: fieldIndex(cols, [/term|note|descriptor|word|name/i]),
      category: fieldIndex(cols, [/categor|family|group|type/i]),
      definition: fieldIndex(cols, [/definition|meaning|description|detail/i]),
      intensity: fieldIndex(cols, [/intensity|strength|level/i])
    };
    var picked = n == null ? rows : sampleCatalog({ rows: rows }, n, rngOrSeed);
    return picked.filter(Array.isArray).map(function (row) {
      function cell(k, fallbackIdx) {
        var v = idx[k] >= 0 ? row[idx[k]] : row[fallbackIdx];
        return v == null ? '' : String(v);
      }
      var term = cell('term', 0) || 'unnamed note';
      var category = cell('category', 1);
      var definition = cell('definition', 2);
      var intensity = idx.intensity >= 0 ? Number(row[idx.intensity]) : null;
      var usage = '“' + term + '”' +
        (category ? ' (' + category + ')' : '') +
        (definition ? ' — ' + definition : '') +
        (intensity != null && isFinite(intensity)
          ? ' [intensity ' + intensity + ']' : '');
      return {
        term: term, category: category, definition: definition,
        intensity: intensity != null && isFinite(intensity) ? intensity : null,
        usage: usage, row: row
      };
    });
  }
  function catalogSummary(cat) {
    var stats = catalogStats(cat);
    var sample = sampleCatalog(cat, 3, 1007);
    var numericPart = stats.numeric.slice(0, 3).map(function (s) {
      return s.field + ' averages ' + s.mean.toFixed(2) +
        ' (' + s.min + '…' + s.max + ')';
    }).join('; ');
    var headline = stats.title + ': ' + stats.rows.toLocaleString() + ' rows × ' +
      stats.fieldCount + ' fields (' + stats.fields.join(', ') + ').' +
      (numericPart ? ' ' + numericPart + '.' : '') +
      (stats.text.length && stats.text[0].topValue != null
        ? ' Most common ' + stats.text[0].field + ': ' + stats.text[0].topValue + '.'
        : '');
    return {
      title: stats.title,
      rows: stats.rows,
      fields: stats.fields,
      numericFields: stats.numericFields,
      textFields: stats.textFields,
      stats: stats,
      sample: sample,
      headline: headline
    };
  }
  function mount(el, ctx) {
    ctx = ctx || {};
    var catalogs = Array.isArray(ctx.catalogs) ? ctx.catalogs : [];
    var current = null, currentId = null;
    el.innerHTML =
      '<div style="font-family:system-ui,sans-serif">' +
      '<p style="opacity:.85">Ten reference catalogs, loaded on demand. Inspect ' +
      'statistics, search, sample — then put them to work: cask-market rows become ' +
      'a scored watchlist, tasting-lexicon rows become label-ready notes.</p>' +
      '<div data-role="btns" style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0"></div>' +
      '<div data-role="out" style="font-size:13px;line-height:1.65"></div></div>';
    var btns = el.querySelector('[data-role="btns"]');
    var out = el.querySelector('[data-role="out"]');
    function rowLine(row) {
      return (Array.isArray(row) ? row : [row]).map(function (c) {
        return String(c);
      }).join(' · ');
    }
    function renderCatalog(id, cat) {
      current = cat; currentId = id;
      var summary = catalogSummary(cat);
      var stats = summary.stats;
      var html = '<h3>' + esc(summary.title) + '</h3><p>' + esc(summary.headline) + '</p>';
      html += stats.numeric.map(function (s) {
        return '<div>📊 ' + esc(s.field) + ': mean ' + s.mean.toFixed(3) +
          ' · sd ' + s.sd.toFixed(3) + ' · range ' + s.min + ' … ' + s.max + '</div>';
      }).join('');
      html += stats.text.map(function (s) {
        return '<div>🏷️ ' + esc(s.field) + ': ' + s.distinct + ' distinct' +
          (s.topValue != null ? ' · most common “' + esc(s.topValue) +
            '” ×' + s.topCount : '') + '</div>';
      }).join('');
      html += '<p style="display:flex;flex-wrap:wrap;gap:6px">' +
        '<input data-role="q" placeholder="search this catalog" style="min-width:200px">' +
        '<button data-act="search">Search</button>' +
        '<button data-act="sample">Sample 8 rows</button>' +
        '<button data-act="watchlist">Cask watchlist from rows</button>' +
        '<button data-act="lexicon">Tasting notes from rows</button></p>' +
        '<pre data-role="rows" style="overflow:auto;white-space:pre-wrap;' +
        'background:rgba(127,127,127,.08);border-radius:10px;padding:10px"></pre>';
      out.innerHTML = html;
      out.querySelector('[data-role="rows"]').textContent =
        sampleCatalog(cat, 8, ctx.rng).map(rowLine).join('\n');
      if (ctx.log) ctx.log('🗄️ Catalog ' + id + ': ' + stats.rows.toLocaleString() +
        ' rows loaded.');
    }
    catalogs.forEach(function (entry) {
      var b = document.createElement('button');
      b.textContent = entry.id;
      b.addEventListener('click', function () {
        out.innerHTML = 'Loading ' + esc(entry.id) + '…';
        if (typeof ctx.loadCatalog !== 'function') {
          out.innerHTML = 'Catalog loader unavailable in this context.';
          return;
        }
        ctx.loadCatalog(entry.id).then(function (cat) {
          renderCatalog(entry.id, cat);
        }).catch(function (err) {
          out.innerHTML = '<span style="color:var(--bad,#c0392b)">' +
            esc(err && err.message ? err.message : err) + '</span>';
        });
      });
      btns.appendChild(b);
    });
    if (!catalogs.length) {
      out.innerHTML = '<p>No catalogs registered in this context.</p>';
    }
    function onClick(ev) {
      var act = ev.target && ev.target.getAttribute &&
        ev.target.getAttribute('data-act');
      if (!act || !current) return;
      var rowsEl = out.querySelector('[data-role="rows"]');
      if (act === 'search') {
        var q = out.querySelector('[data-role="q"]').value;
        var hits = searchCatalog(current, q, 30);
        rowsEl.textContent = hits.length
          ? hits.map(rowLine).join('\n')
          : '(no matches for “' + q + '”)';
      } else if (act === 'sample') {
        rowsEl.textContent = sampleCatalog(current, 8, ctx.rng).map(rowLine).join('\n');
      } else if (act === 'watchlist') {
        var watch = watchlistFromRows(sampleCatalog(current, 60, ctx.rng)
          .length ? { title: current.title, fields: current.fields,
            rows: sampleCatalog(current, 60, ctx.rng) } : current, null, 10);
        rowsEl.textContent = watch.map(function (w) {
          return '⭐ ' + w.score + '/100 · ' + w.label +
            (w.region ? ' · ' + w.region : '') +
            (w.ageYears != null ? ' · ' + w.ageYears + 'y' : '') +
            (w.price != null ? ' · £' + Number(w.price).toLocaleString('en-GB') : '') +
            '\n   ' + w.reason;
        }).join('\n');
        watch.slice(0, 3).forEach(function (w) {
          if (ctx.log) ctx.log('👀 Watchlist (' + currentId + '): ' + w.label +
            ' scored ' + w.score + '/100 — ' + w.reason + '.');
        });
      } else if (act === 'lexicon') {
        var notes = lexiconNotes(current, ctx.rng, 8);
        rowsEl.textContent = notes.map(function (n) { return n.usage; }).join('\n');
        if (ctx.log && notes.length) {
          ctx.log('📝 Lexicon note: ' + notes[0].usage);
        }
      }
    }
    el.addEventListener('click', onClick);
    return function cleanup() {
      el.removeEventListener('click', onClick);
      el.innerHTML = '';
    };
  }
  var api = {
    catalogStats: catalogStats,
    searchCatalog: searchCatalog,
    sampleCatalog: sampleCatalog,
    watchlistFromRows: watchlistFromRows,
    lexiconNotes: lexiconNotes,
    catalogSummary: catalogSummary
  };
  var MOD = {
    id: 'catalog-explorer',
    title: 'Catalog Explorer',
    icon: '🗄️',
    group: 'Data',
    desc: 'Search, sample and summarise the ten lazy-loaded catalogs; ' +
      'cask-market watchlists and tasting-lexicon notes included.',
    mount: mount,
    api: api
  };
  if (typeof window !== 'undefined') {
    (window.DISTILLERY_MODULES = window.DISTILLERY_MODULES || []).push(MOD);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})();
