/*
 * WhiskyBoss Distillery + IB — Label Studio (IB Brand)
 * ====================================================
 * Design the independent bottler's label on canvas: brand name,
 * series, colours, layout templates, age statement and ABV. The
 * design is scored for presentation — contrast, hierarchy, restraint,
 * alignment — and that score (0..1) is persisted on ctx.state.brand
 * so the bottling hall can feed it into each release's presentation,
 * which in turn moves critic scores and demand.
 *
 * Pure logic lives in `api` (no DOM, testable in Node): templates,
 * WCAG colour contrast, presentation scoring, a resolution-free
 * renderLabelData() drawing list, series naming and brand identity.
 * The browser UI is built only inside mount(el, ctx).
 *
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
 */
(function (global) {
  'use strict';

  var E = (typeof window !== 'undefined' && window.WB_ENGINE) ||
    (typeof require !== 'undefined' ? require('../js/engine.js') : null);

  /* ------------------------------------------------------------------ *
   * Helpers
   * ------------------------------------------------------------------ */

  function clamp(v, lo, hi) {
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
  }

  function round2(v) { return Math.round(v * 100) / 100; }
  function round3(v) { return Math.round(v * 1000) / 1000; }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function asRng(seedOrRng, fallbackSeed) {
    if (typeof seedOrRng === 'function') return seedOrRng;
    if (typeof seedOrRng === 'number' && isFinite(seedOrRng)) {
      return E.mulberry32(seedOrRng >>> 0 || 1);
    }
    if (typeof seedOrRng === 'string' && seedOrRng.length) {
      return E.mulberry32(E.hashString(seedOrRng));
    }
    return E.mulberry32((fallbackSeed >>> 0) || 1007);
  }

  /* ------------------------------------------------------------------ *
   * Colour: hex parsing, WCAG relative luminance and contrast ratio,
   * palette derivation (tints/shades/complement) from a brand colour.
   * ------------------------------------------------------------------ */

  function parseHex(hex) {
    var s = String(hex || '').trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(s)) {
      s = s.split('').map(function (c) { return c + c; }).join('');
    }
    if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
    return {
      r: parseInt(s.slice(0, 2), 16),
      g: parseInt(s.slice(2, 4), 16),
      b: parseInt(s.slice(4, 6), 16)
    };
  }

  function toHex(rgb) {
    function part(v) {
      var h = clamp(Math.round(v), 0, 255).toString(16);
      return h.length === 1 ? '0' + h : h;
    }
    return '#' + part(rgb.r) + part(rgb.g) + part(rgb.b);
  }

  function normaliseHex(hex, fallback) {
    var rgb = parseHex(hex);
    return rgb ? toHex(rgb) : (fallback || '#b3541e');
  }

  function relativeLuminance(hex) {
    var rgb = parseHex(hex) || { r: 0, g: 0, b: 0 };
    function channel(v) {
      var c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) +
      0.0722 * channel(rgb.b);
  }

  // WCAG contrast ratio, 1 (identical) to 21 (black on white).
  function colorContrast(hexA, hexB) {
    var la = relativeLuminance(hexA);
    var lb = relativeLuminance(hexB);
    var hi = Math.max(la, lb), lo = Math.min(la, lb);
    return round2((hi + 0.05) / (lo + 0.05));
  }

  function mixHex(hexA, hexB, t) {
    var a = parseHex(hexA) || { r: 0, g: 0, b: 0 };
    var b = parseHex(hexB) || { r: 255, g: 255, b: 255 };
    t = clamp(t, 0, 1);
    return toHex({
      r: a.r + (b.r - a.r) * t,
      g: a.g + (b.g - a.g) * t,
      b: a.b + (b.b - a.b) * t
    });
  }

  function rgbToHsl(rgb) {
    var r = rgb.r / 255, g = rgb.g / 255, b = rgb.b / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;
    }
    return { h: h, s: s, l: l };
  }

  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    s = clamp(s, 0, 1); l = clamp(l, 0, 1);
    function hue(p, q, t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    if (s === 0) {
      var grey = Math.round(l * 255);
      return toHex({ r: grey, g: grey, b: grey });
    }
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    return toHex({
      r: hue(p, q, h + 1 / 3) * 255,
      g: hue(p, q, h) * 255,
      b: hue(p, q, h - 1 / 3) * 255
    });
  }

  function paletteFromColor(hex) {
    var base = normaliseHex(hex);
    var hsl = rgbToHsl(parseHex(base));
    return {
      base: base,
      deep: hslToHex(hsl.h, clamp(hsl.s * 1.05, 0, 1), clamp(hsl.l * 0.45, 0.04, 0.9)),
      shade: hslToHex(hsl.h, hsl.s, clamp(hsl.l * 0.72, 0.04, 0.92)),
      tint: hslToHex(hsl.h, clamp(hsl.s * 0.75, 0, 1), clamp(hsl.l + (1 - hsl.l) * 0.45, 0, 0.96)),
      pale: hslToHex(hsl.h, clamp(hsl.s * 0.4, 0, 1), 0.92),
      complement: hslToHex(hsl.h + 180, clamp(hsl.s * 0.8, 0, 1), clamp(hsl.l, 0.15, 0.8)),
      analogous: hslToHex(hsl.h + 32, hsl.s, hsl.l),
      inkOnBase: colorContrast(base, '#ffffff') >= colorContrast(base, '#14100a')
        ? '#ffffff' : '#14100a'
    };
  }

  /* ------------------------------------------------------------------ *
   * Layout templates. Each declares its typographic hierarchy (title
   * vs body size ratio), element budget, alignment discipline and a
   * restraint rating — the raw material of the presentation score.
   * ------------------------------------------------------------------ */

  var TEMPLATES = [
    {
      id: 'heritage-serif', name: 'Heritage Serif',
      blurb: 'Centred serif, rule lines, distillery name proud at the top.',
      align: 'center', titleScale: 3.1, elementBudget: 8, restraint: 0.9,
      font: 'Georgia, "Times New Roman", serif', tracking: 0.04,
      bg: '#f4ead2', ink: '#2a1c10', accent: '#b3541e', border: 'double'
    },
    {
      id: 'apothecary', name: 'Apothecary',
      blurb: 'Clinical small print, cask number, strength, outturn — data as design.',
      align: 'left', titleScale: 2.2, elementBudget: 11, restraint: 0.78,
      font: '"Courier New", monospace', tracking: 0.01,
      bg: '#efe9dc', ink: '#23201a', accent: '#5a6e4e', border: 'single'
    },
    {
      id: 'noir', name: 'Noir',
      blurb: 'Black label, thin gold type, almost nothing else. Confidence.',
      align: 'center', titleScale: 3.6, elementBudget: 6, restraint: 1.0,
      font: 'Georgia, serif', tracking: 0.14,
      bg: '#14100a', ink: '#e8c87a', accent: '#e8c87a', border: 'hairline'
    },
    {
      id: 'coastal', name: 'Coastal',
      blurb: 'Sea-glass tones and a wave rule for peated, briny casks.',
      align: 'center', titleScale: 2.7, elementBudget: 8, restraint: 0.82,
      font: 'Georgia, serif', tracking: 0.06,
      bg: '#dfe9e4', ink: '#17352e', accent: '#2e7d6b', border: 'wave'
    },
    {
      id: 'art-deco', name: 'Art Deco',
      blurb: 'Geometric sunburst corners, stepped borders, 1920s glamour.',
      align: 'center', titleScale: 3.3, elementBudget: 9, restraint: 0.7,
      font: 'Georgia, serif', tracking: 0.1,
      bg: '#1d2430', ink: '#f0dfb8', accent: '#c99b3f', border: 'deco'
    },
    {
      id: 'minimalist', name: 'Minimalist',
      blurb: 'White space, one line of type, age in huge numerals.',
      align: 'left', titleScale: 4.2, elementBudget: 5, restraint: 0.98,
      font: 'Helvetica, Arial, sans-serif', tracking: 0.02,
      bg: '#fafafa', ink: '#161616', accent: '#161616', border: 'none'
    },
    {
      id: 'warehouse-stencil', name: 'Warehouse Stencil',
      blurb: 'Stencilled cask-end markings, chalk and tar. Honest and loud.',
      align: 'left', titleScale: 2.5, elementBudget: 9, restraint: 0.62,
      font: '"Arial Black", Arial, sans-serif', tracking: 0.05,
      bg: '#3a2c1c', ink: '#f2e3c2', accent: '#e8a33d', border: 'stencil'
    },
    {
      id: 'botanical', name: 'Botanical',
      blurb: 'Engraved herbs and orchard fruit for light, floral spirit.',
      align: 'center', titleScale: 2.9, elementBudget: 10, restraint: 0.76,
      font: 'Georgia, serif', tracking: 0.03,
      bg: '#f6f1e2', ink: '#33402a', accent: '#7a8b4f', border: 'vine'
    }
  ];

  function labelTemplates() {
    return TEMPLATES.map(function (t) {
      return {
        id: t.id, name: t.name, blurb: t.blurb, align: t.align,
        titleScale: t.titleScale, elementBudget: t.elementBudget,
        restraint: t.restraint, font: t.font, tracking: t.tracking,
        bg: t.bg, ink: t.ink, accent: t.accent, border: t.border
      };
    });
  }

  function templateById(id) {
    for (var i = 0; i < TEMPLATES.length; i++) {
      if (TEMPLATES[i].id === id) return TEMPLATES[i];
    }
    return TEMPLATES[0];
  }

  /* ------------------------------------------------------------------ *
   * Design normalisation + validation
   * ------------------------------------------------------------------ */

  function normaliseDesign(design) {
    design = design || {};
    var template = templateById(design.template || design.templateId);
    return {
      brandName: String(design.brandName || design.name || 'WhiskyBoss IB').slice(0, 48),
      series: String(design.series || 'Boss Cask Series').slice(0, 48),
      distillery: String(design.distillery || design.source || 'Achavann').slice(0, 48),
      region: String(design.region || 'Speyside-style').slice(0, 32),
      caskType: String(design.caskType || 'First-fill sherry butt').slice(0, 48),
      ageYears: clamp(Math.floor(Number(design.ageYears) || 0), 0, 60),
      abv: clamp(Number(design.abv) || 46, 40, 75),
      bottleMl: clamp(Number(design.bottleMl) || 700, 50, 5000),
      caskNo: String(design.caskNo || 'No. 001').slice(0, 24),
      outturn: design.outturn == null ? null
        : clamp(Math.floor(Number(design.outturn) || 0), 0, 100000),
      template: template.id,
      bg: normaliseHex(design.bg || design.background, template.bg),
      ink: normaliseHex(design.ink, template.ink),
      accent: normaliseHex(design.accent || design.color, template.accent),
      showAge: design.showAge !== false,
      showAbv: design.showAbv !== false,
      showCaskNo: design.showCaskNo !== false,
      showRegion: design.showRegion !== false,
      naturalColor: design.naturalColor !== false,
      chillFiltered: !!design.chillFiltered,
      extraLines: Array.isArray(design.extraLines)
        ? design.extraLines.slice(0, 6).map(function (s) { return String(s).slice(0, 60); })
        : []
    };
  }

  function validateDesign(design) {
    var d = normaliseDesign(design);
    var warnings = [];
    var contrast = colorContrast(d.bg, d.ink);
    if (contrast < 3) warnings.push('Ink on background contrast is ' + contrast +
      ':1 — barely legible on a shelf.');
    else if (contrast < 4.5) warnings.push('Contrast ' + contrast +
      ':1 is below the 4.5:1 readability guideline.');
    if (colorContrast(d.bg, d.accent) < 1.6) {
      warnings.push('Accent colour nearly vanishes against the background.');
    }
    if (!d.brandName.trim()) warnings.push('Brand name is empty.');
    if (d.brandName.length > 28) warnings.push('Brand name is long — it will shrink to fit.');
    if (!d.showAge && d.ageYears >= 12) {
      warnings.push('Hiding a ' + d.ageYears + '-year age statement wastes its value.');
    }
    if (!d.showAbv) warnings.push('ABV must appear on a real label; collectors check it first.');
    var elements = countElements(d);
    var budget = templateById(d.template).elementBudget;
    if (elements > budget + 2) {
      warnings.push(elements + ' elements on a template budgeted for ' +
        budget + ' — cluttered.');
    }
    return { design: d, warnings: warnings, contrast: contrast, elements: elements };
  }

  function countElements(d) {
    var n = 4; // brand, series, distillery, footer
    if (d.showAge) n++;
    if (d.showAbv) n++;
    if (d.showCaskNo) n++;
    if (d.showRegion) n++;
    n += d.extraLines.length;
    return n;
  }

  /* ------------------------------------------------------------------ *
   * Presentation score (0..1): contrast, hierarchy, restraint,
   * alignment/information completeness. This is the number that
   * flows into release.presentation -> criticScore/demand.
   * ------------------------------------------------------------------ */

  function scoreBreakdown(design) {
    var d = normaliseDesign(design);
    var template = templateById(d.template);

    // Contrast: full marks at WCAG AAA-ish 7:1, fading below 4.5:1.
    var contrastRatio = colorContrast(d.bg, d.ink);
    var contrast = clamp((contrastRatio - 1.4) / (7 - 1.4), 0, 1);
    // Accent should be visible but not fight the ink.
    var accentRatio = colorContrast(d.bg, d.accent);
    var accentScore = clamp(1 - Math.abs(accentRatio - 3.2) / 4.5, 0, 1);

    // Hierarchy: title/body ratio near 3 reads best; brand name
    // length that fits without shrinking also helps.
    var hierarchy = clamp(1 - Math.abs(template.titleScale - 3.1) / 2.6, 0, 1);
    if (d.brandName.length > 24) hierarchy *= 0.88;
    if (d.brandName.length < 3) hierarchy *= 0.8;

    // Restraint: template restraint minus clutter beyond its budget.
    var elements = countElements(d);
    var clutter = Math.max(0, elements - template.elementBudget);
    var restraint = clamp(template.restraint - clutter * 0.09 -
      d.extraLines.length * 0.03, 0, 1);

    // Information: age, ABV, cask number and region are what an IB
    // buyer scans for; each shown element earns its place.
    var info = 0.35 +
      (d.showAge ? 0.25 : 0) + (d.showAbv ? 0.18 : 0) +
      (d.showCaskNo ? 0.12 : 0) + (d.showRegion ? 0.1 : 0);
    info = clamp(info, 0, 1);

    var total = clamp(
      contrast * 0.3 + accentScore * 0.1 + hierarchy * 0.22 +
      restraint * 0.2 + info * 0.18, 0.02, 0.99);

    return {
      total: round3(total),
      contrast: round3(contrast),
      contrastRatio: contrastRatio,
      accent: round3(accentScore),
      hierarchy: round3(hierarchy),
      restraint: round3(restraint),
      information: round3(info),
      elements: elements,
      template: template.id,
      grade: total >= 0.85 ? 'Shelf-stopping'
        : total >= 0.7 ? 'Polished'
        : total >= 0.55 ? 'Serviceable'
        : total >= 0.4 ? 'Amateur hour'
        : 'Illegible'
    };
  }

  function presentationScore(design) {
    return scoreBreakdown(design).total;
  }

  /* ------------------------------------------------------------------ *
   * renderLabelData: a resolution-free drawing list (unit space
   * 0..1) the canvas paints and tests can assert on. Elements carry
   * type, text, position, relative size, colour and alignment.
   * ------------------------------------------------------------------ */

  function renderLabelData(design) {
    var d = normaliseDesign(design);
    var template = templateById(d.template);
    var align = template.align;
    var x = align === 'left' ? 0.09 : 0.5;
    var elements = [];

    elements.push({ type: 'background', color: d.bg, x: 0, y: 0, w: 1, h: 1 });
    if (template.border !== 'none') {
      elements.push({
        type: 'border', style: template.border, color: d.accent,
        x: 0.045, y: 0.035, w: 0.91, h: 0.93
      });
    }
    elements.push({
      type: 'text', role: 'series', text: d.series.toUpperCase(),
      x: x, y: 0.13, size: 0.032, color: d.accent, align: align,
      tracking: template.tracking + 0.12, font: template.font
    });
    elements.push({
      type: 'text', role: 'brand', text: d.brandName,
      x: x, y: 0.24, size: 0.032 * template.titleScale, color: d.ink,
      align: align, tracking: template.tracking, font: template.font, bold: true
    });
    elements.push({
      type: 'rule', x: align === 'left' ? 0.09 : 0.32, y: 0.315,
      w: align === 'left' ? 0.3 : 0.36, color: d.accent
    });
    elements.push({
      type: 'text', role: 'distillery', text: d.distillery,
      x: x, y: 0.39, size: 0.052, color: d.ink, align: align,
      font: template.font, italic: true
    });
    if (d.showRegion) {
      elements.push({
        type: 'text', role: 'region', text: d.region + ' single malt',
        x: x, y: 0.445, size: 0.03, color: d.ink, align: align,
        font: template.font
      });
    }
    elements.push({
      type: 'text', role: 'cask', text: d.caskType,
      x: x, y: 0.495, size: 0.03, color: d.ink, align: align,
      font: template.font
    });

    if (d.showAge && d.ageYears >= 3) {
      elements.push({
        type: 'text', role: 'age', text: String(d.ageYears),
        x: x, y: 0.66, size: 0.16, color: d.accent, align: align,
        font: template.font, bold: true
      });
      elements.push({
        type: 'text', role: 'ageUnit', text: 'YEARS OLD',
        x: x, y: 0.72, size: 0.03, color: d.ink, align: align,
        tracking: 0.3, font: template.font
      });
    } else {
      elements.push({
        type: 'text', role: 'age', text: 'Single Cask',
        x: x, y: 0.64, size: 0.055, color: d.accent, align: align,
        font: template.font, italic: true
      });
    }

    var footerBits = [];
    if (d.showAbv) footerBits.push(d.abv.toFixed(1) + '% vol');
    footerBits.push(d.bottleMl + 'ml');
    if (d.showCaskNo) footerBits.push('Cask ' + d.caskNo);
    if (d.outturn) footerBits.push('1 of ' + d.outturn);
    elements.push({
      type: 'text', role: 'footer', text: footerBits.join('  ·  '),
      x: x, y: 0.84, size: 0.03, color: d.ink, align: align,
      font: template.font
    });

    var claims = [];
    if (d.naturalColor) claims.push('Natural colour');
    claims.push(d.chillFiltered ? 'Chill-filtered' : 'Non-chill-filtered');
    elements.push({
      type: 'text', role: 'claims', text: claims.join('  ·  '),
      x: x, y: 0.885, size: 0.026, color: d.accent, align: align,
      tracking: 0.08, font: template.font
    });

    d.extraLines.forEach(function (line, i) {
      elements.push({
        type: 'text', role: 'extra', text: line,
        x: x, y: 0.76 + i * 0.035, size: 0.026, color: d.ink,
        align: align, font: template.font
      });
    });

    return {
      width: 420,
      height: 560,
      design: d,
      template: template.id,
      align: align,
      elements: elements,
      presentation: presentationScore(d)
    };
  }

  /* ------------------------------------------------------------------ *
   * Series naming: deterministic fictional series names from themes.
   * ------------------------------------------------------------------ */

  var SERIES_THEMES = {
    maritime: {
      heads: ['Harbour', 'Tidewater', 'Saltmarsh', 'Lighthouse', 'Anchorage', 'Driftwood'],
      tails: ['Series', 'Collection', 'Casks', 'Reserve', 'Selection']
    },
    highland: {
      heads: ['Heather', 'Granite', 'Stag', 'Corrie', 'Summit', 'Rowan'],
      tails: ['Series', 'Collection', 'Casks', 'Reserve', 'Edition']
    },
    nocturne: {
      heads: ['Midnight', 'Velvet', 'Ember', 'Lantern', 'Nocturne', 'Moonlit'],
      tails: ['Series', 'Collection', 'Casks', 'Reserve', 'Archive']
    },
    workshop: {
      heads: ['Cooper', 'Copper', 'Stillhouse', 'Mash Tun', 'Worm Tub', 'Bung'],
      tails: ['Series', 'Collection', 'Casks', 'Selection', 'Ledger']
    },
    orchard: {
      heads: ['Orchard', 'Blossom', 'Cider Press', 'Hedgerow', 'Apricot', 'Pearmain'],
      tails: ['Series', 'Collection', 'Casks', 'Reserve', 'Harvest']
    }
  };

  function seriesNaming(seedOrTheme, count, theme) {
    var rng;
    var themeKey = theme;
    if (typeof seedOrTheme === 'string' && SERIES_THEMES[seedOrTheme]) {
      themeKey = seedOrTheme;
      rng = asRng(count && typeof count === 'object' ? count.seed : null, 777);
      if (typeof count !== 'number') count = 6;
    } else {
      rng = asRng(seedOrTheme, 777);
    }
    var themes = Object.keys(SERIES_THEMES);
    var n = clamp(Math.floor(count == null ? 6 : count), 1, 40);
    var names = [];
    var seen = {};
    var guard = 0;
    while (names.length < n && guard++ < n * 30) {
      var key = themeKey && SERIES_THEMES[themeKey]
        ? themeKey
        : themes[Math.floor(rng() * themes.length)];
      var bank = SERIES_THEMES[key];
      var name = bank.heads[Math.floor(rng() * bank.heads.length)] + ' ' +
        bank.tails[Math.floor(rng() * bank.tails.length)];
      if (seen[name]) continue;
      seen[name] = true;
      names.push(name);
    }
    return names;
  }

  /* ------------------------------------------------------------------ *
   * Brand identity: derive a coherent identity card from the saved
   * brand plus release history (consistency rewards presentation).
   * ------------------------------------------------------------------ */

  function brandIdentity(brand, releases) {
    brand = brand || {};
    var name = String(brand.name || 'WhiskyBoss IB');
    var series = String(brand.series || 'Boss Cask Series');
    var color = normaliseHex(brand.color || brand.accent, '#b3541e');
    var palette = paletteFromColor(color);
    var design = normaliseDesign({
      brandName: name, series: series,
      template: brand.template, bg: brand.bg, ink: brand.ink,
      accent: color, ageYears: 14, abv: 46
    });
    var score = presentationScore(design);
    var rel = Array.isArray(releases) ? releases : [];
    var avgPresentation = rel.length
      ? rel.reduce(function (s, r) { return s + (r.presentation || 0.5); }, 0) / rel.length
      : null;
    var consistency = avgPresentation == null ? 0.6
      : clamp(1 - Math.abs(avgPresentation - score) * 1.6, 0, 1);
    var identityScore = round3(clamp(score * 0.7 + consistency * 0.3, 0, 1));
    var taglines = [
      'Single casks, honestly labelled.',
      'We hunt. You pour.',
      'No chill, no colour, no nonsense.',
      'From quiet warehouses to loud shelves.',
      'Every cask earns its label.'
    ];
    var tagline = taglines[E.hashString(name + series) % taglines.length];
    return {
      name: name,
      series: series,
      color: color,
      palette: palette,
      template: design.template,
      presentation: score,
      identityScore: identityScore,
      consistency: round3(consistency),
      releaseCount: rel.length,
      tagline: tagline,
      voice: score >= 0.8 ? 'Confident, restrained, collector-grade.'
        : score >= 0.6 ? 'Clear and credible; room to sharpen.'
        : 'Muddy — simplify the label before the next release.'
    };
  }

  function ageStatementText(ageYears, showAge) {
    var age = Math.floor(Number(ageYears) || 0);
    if (showAge === false || age < 3) return 'Single Cask';
    return age + ' Years Old';
  }

  var api = {
    labelTemplates: labelTemplates,
    presentationScore: presentationScore,
    colorContrast: colorContrast,
    renderLabelData: renderLabelData,
    seriesNaming: seriesNaming,
    brandIdentity: brandIdentity,
    scoreBreakdown: scoreBreakdown,
    validateDesign: validateDesign,
    normaliseDesign: normaliseDesign,
    paletteFromColor: paletteFromColor,
    relativeLuminance: relativeLuminance,
    mixHex: mixHex,
    ageStatementText: ageStatementText,
    SERIES_THEMES: Object.keys(SERIES_THEMES)
  };

  /* ------------------------------------------------------------------ *
   * Canvas painting from renderLabelData (UI only)
   * ------------------------------------------------------------------ */

  function paintLabel(canvas, design) {
    var data = renderLabelData(design);
    var g = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height;
    g.clearRect(0, 0, W, H);
    data.elements.forEach(function (el) {
      if (el.type === 'background') {
        g.fillStyle = el.color;
        g.fillRect(0, 0, W, H);
      } else if (el.type === 'border') {
        g.strokeStyle = el.color;
        g.lineWidth = el.style === 'double' ? 3 : 1.5;
        g.strokeRect(el.x * W, el.y * H, el.w * W, el.h * H);
        if (el.style === 'double' || el.style === 'deco') {
          g.lineWidth = 1;
          g.strokeRect((el.x + 0.018) * W, (el.y + 0.014) * H,
            (el.w - 0.036) * W, (el.h - 0.028) * H);
        }
        if (el.style === 'deco') {
          g.fillStyle = el.color;
          [[0.07, 0.06], [0.93, 0.06], [0.07, 0.94], [0.93, 0.94]].forEach(function (pt) {
            g.save();
            g.translate(pt[0] * W, pt[1] * H);
            g.rotate(Math.PI / 4);
            g.fillRect(-6, -6, 12, 12);
            g.restore();
          });
        }
        if (el.style === 'wave') {
          g.beginPath();
          for (var x = 0; x <= W; x += 4) {
            var y = H * 0.93 + Math.sin(x / 26) * 5;
            if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
          }
          g.stroke();
        }
      } else if (el.type === 'rule') {
        g.strokeStyle = el.color;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(el.x * W, el.y * H);
        g.lineTo((el.x + el.w) * W, el.y * H);
        g.stroke();
      } else if (el.type === 'text') {
        var px = Math.max(9, el.size * H);
        g.fillStyle = el.color;
        g.font = (el.italic ? 'italic ' : '') + (el.bold ? 'bold ' : '') +
          px + 'px ' + (el.font || 'Georgia, serif');
        g.textAlign = el.align === 'left' ? 'left' : 'center';
        g.textBaseline = 'middle';
        var text = el.text;
        // Shrink-to-fit long brand names rather than overflowing.
        var maxW = W * (el.align === 'left' ? 0.82 : 0.86);
        while (g.measureText(text).width > maxW && px > 10) {
          px -= 1;
          g.font = (el.italic ? 'italic ' : '') + (el.bold ? 'bold ' : '') +
            px + 'px ' + (el.font || 'Georgia, serif');
        }
        if (el.tracking && el.tracking > 0.05 && text.length < 40) {
          text = text.split('').join(' ');
        }
        g.fillText(text, el.x * W, el.y * H);
      }
    });
    return data;
  }

  /* ------------------------------------------------------------------ *
   * UI
   * ------------------------------------------------------------------ */

  function mount(el, ctx) {
    var destroyed = false;
    var brand = ctx.state.brand || {};
    var firstCask = (ctx.state.casks || [])[0] || {};
    var design = normaliseDesign({
      brandName: brand.name || 'WhiskyBoss IB',
      series: brand.series || 'Boss Cask Series',
      accent: brand.color || '#b3541e',
      template: brand.template || 'heritage-serif',
      bg: brand.bg, ink: brand.ink,
      distillery: firstCask.source || 'Achavann',
      region: firstCask.region || 'Speyside-style',
      caskType: firstCask.caskType || 'First-fill sherry butt',
      ageYears: firstCask.ageYears || 14,
      abv: 46
    });

    el.innerHTML =
      '<div style="display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start">' +
        '<div>' +
          '<canvas data-role="label" width="420" height="560" ' +
            'style="width:min(420px,90vw);height:auto"></canvas>' +
          '<div data-role="score" style="margin-top:8px;max-width:420px"></div>' +
        '</div>' +
        '<div style="min-width:280px;flex:1">' +
          '<label>Brand name<br><input data-role="brandName" style="width:100%"></label><br>' +
          '<label>Series<br><input data-role="series" style="width:100%"></label> ' +
          '<button data-act="seriesIdea">🎲 Series idea</button><br>' +
          '<label>Template <select data-role="template">' +
            TEMPLATES.map(function (t) {
              return '<option value="' + t.id + '">' + esc(t.name) + '</option>';
            }).join('') + '</select></label>' +
          '<div data-role="templateBlurb" style="color:var(--mut);font-size:13px"></div>' +
          '<label>Background <input data-role="bg" type="color"></label> ' +
          '<label>Ink <input data-role="ink" type="color"></label> ' +
          '<label>Accent <input data-role="accent" type="color"></label><br>' +
          '<label>Distillery <input data-role="distillery"></label> ' +
          '<label>Cask type <input data-role="caskType"></label><br>' +
          '<label>Age <input data-role="age" type="range" min="0" max="45" step="1"> ' +
            '<span data-role="ageLabel"></span></label><br>' +
          '<label>ABV <input data-role="abv" type="range" min="40" max="65" step="0.1"> ' +
            '<span data-role="abvLabel"></span></label><br>' +
          '<label><input data-role="showAge" type="checkbox" checked> Age statement</label> ' +
          '<label><input data-role="showAbv" type="checkbox" checked> ABV</label> ' +
          '<label><input data-role="showCaskNo" type="checkbox" checked> Cask no.</label> ' +
          '<label><input data-role="showRegion" type="checkbox" checked> Region</label><br>' +
          '<label><input data-role="natural" type="checkbox" checked> Natural colour</label> ' +
          '<label><input data-role="chill" type="checkbox"> Chill-filtered</label><br>' +
          '<button data-act="save" style="font-size:16px">💾 Save as house brand</button> ' +
          '<button data-act="palette">Apply palette from accent</button>' +
          '<div data-role="warnings" style="margin-top:8px"></div>' +
          '<div data-role="identity" style="margin-top:8px;color:var(--mut)"></div>' +
        '</div>' +
      '</div>';

    var q = function (sel) { return el.querySelector(sel); };

    function writeInputs() {
      q('[data-role="brandName"]').value = design.brandName;
      q('[data-role="series"]').value = design.series;
      q('[data-role="template"]').value = design.template;
      q('[data-role="bg"]').value = design.bg;
      q('[data-role="ink"]').value = design.ink;
      q('[data-role="accent"]').value = design.accent;
      q('[data-role="distillery"]').value = design.distillery;
      q('[data-role="caskType"]').value = design.caskType;
      q('[data-role="age"]').value = design.ageYears;
      q('[data-role="abv"]').value = design.abv;
      q('[data-role="showAge"]').checked = design.showAge;
      q('[data-role="showAbv"]').checked = design.showAbv;
      q('[data-role="showCaskNo"]').checked = design.showCaskNo;
      q('[data-role="showRegion"]').checked = design.showRegion;
      q('[data-role="natural"]').checked = design.naturalColor;
      q('[data-role="chill"]').checked = design.chillFiltered;
    }

    function readInputs() {
      design = normaliseDesign({
        brandName: q('[data-role="brandName"]').value,
        series: q('[data-role="series"]').value,
        template: q('[data-role="template"]').value,
        bg: q('[data-role="bg"]').value,
        ink: q('[data-role="ink"]').value,
        accent: q('[data-role="accent"]').value,
        distillery: q('[data-role="distillery"]').value,
        caskType: q('[data-role="caskType"]').value,
        ageYears: Number(q('[data-role="age"]').value),
        abv: Number(q('[data-role="abv"]').value),
        showAge: q('[data-role="showAge"]').checked,
        showAbv: q('[data-role="showAbv"]').checked,
        showCaskNo: q('[data-role="showCaskNo"]').checked,
        showRegion: q('[data-role="showRegion"]').checked,
        naturalColor: q('[data-role="natural"]').checked,
        chillFiltered: q('[data-role="chill"]').checked,
        region: design.region
      });
    }

    function bar(label, value) {
      var pct = Math.round(clamp(value, 0, 1) * 100);
      return '<div style="display:flex;align-items:center;gap:8px;font-size:13px">' +
        '<span style="width:110px;color:var(--mut)">' + esc(label) + '</span>' +
        '<span style="flex:1;background:#120b05;border:1px solid var(--line);' +
        'border-radius:6px;height:10px;display:inline-block">' +
        '<span style="display:block;height:100%;border-radius:6px;width:' + pct +
        '%;background:var(--acc)"></span></span><span>' + pct + '</span></div>';
    }

    function render() {
      readInputs();
      paintLabel(q('[data-role="label"]'), design);
      var score = scoreBreakdown(design);
      q('[data-role="ageLabel"]').textContent = ageStatementText(design.ageYears, true);
      q('[data-role="abvLabel"]').textContent = design.abv.toFixed(1) + '%';
      q('[data-role="templateBlurb"]').textContent =
        templateById(design.template).blurb;
      q('[data-role="score"]').innerHTML =
        '<strong>Presentation ' + Math.round(score.total * 100) + ' / 100 — ' +
        esc(score.grade) + '</strong> ' +
        '<span style="color:var(--mut)">(contrast ' + score.contrastRatio +
        ':1, ' + score.elements + ' elements)</span>' +
        bar('Contrast', score.contrast) +
        bar('Hierarchy', score.hierarchy) +
        bar('Restraint', score.restraint) +
        bar('Information', score.information) +
        bar('Accent', score.accent);
      var validation = validateDesign(design);
      q('[data-role="warnings"]').innerHTML = validation.warnings.length
        ? '<span style="color:var(--bad)">⚠️ ' +
          validation.warnings.map(esc).join('<br>⚠️ ') + '</span>'
        : '<span style="color:var(--ok)">✓ Label passes every check.</span>';
      var identity = brandIdentity({
        name: design.brandName, series: design.series, color: design.accent,
        template: design.template, bg: design.bg, ink: design.ink
      }, ctx.state.releases);
      q('[data-role="identity"]').innerHTML =
        '<em>“' + esc(identity.tagline) + '”</em><br>Identity score ' +
        Math.round(identity.identityScore * 100) + '/100 · ' + esc(identity.voice);
    }

    ['brandName', 'series', 'bg', 'ink', 'accent', 'distillery', 'caskType',
     'age', 'abv', 'showAge', 'showAbv', 'showCaskNo', 'showRegion',
     'natural', 'chill'].forEach(function (role) {
      var input = q('[data-role="' + role + '"]');
      input.addEventListener('input', render);
      input.addEventListener('change', render);
    });

    q('[data-role="template"]').addEventListener('change', function () {
      // Switching template adopts its palette, keeping the words.
      var t = templateById(q('[data-role="template"]').value);
      design.bg = t.bg; design.ink = t.ink; design.accent = t.accent;
      design.template = t.id;
      writeInputs();
      render();
    });

    q('[data-act="seriesIdea"]').addEventListener('click', function () {
      var ideas = seriesNaming(Math.floor(ctx.rng() * 1e9), 1);
      if (ideas.length) q('[data-role="series"]').value = ideas[0];
      render();
    });

    q('[data-act="palette"]').addEventListener('click', function () {
      var palette = paletteFromColor(q('[data-role="accent"]').value);
      q('[data-role="bg"]').value = palette.pale;
      q('[data-role="ink"]').value = palette.deep;
      render();
    });

    q('[data-act="save"]').addEventListener('click', function () {
      readInputs();
      var score = presentationScore(design);
      ctx.state.brand = {
        name: design.brandName,
        series: design.series,
        color: design.accent,
        template: design.template,
        bg: design.bg,
        ink: design.ink,
        presentation: score
      };
      ctx.log('🎨 Brand saved: ' + design.brandName + ' · ' + design.series +
        ' (' + templateById(design.template).name + ', presentation ' +
        Math.round(score * 100) + '/100). Future bottlings inherit it.');
      if (score >= 0.85) ctx.addReputation(0.8, 'shelf-stopping label design');
      ctx.save();
      render();
    });

    writeInputs();
    render();

    return function cleanup() {
      if (destroyed) return;
      destroyed = true;
      el.innerHTML = '';
    };
  }

  var MOD = {
    id: 'label-studio',
    title: 'Label Studio',
    icon: '🎨',
    group: 'IB Brand',
    desc: 'Design the IB label on canvas — templates, colour contrast, ' +
      'hierarchy and restraint scored into release presentation.',
    mount: mount,
    api: api
  };

  if (typeof window !== 'undefined') {
    (window.DISTILLERY_MODULES = window.DISTILLERY_MODULES || []).push(MOD);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MOD;
  }
})(typeof window !== 'undefined' ? window : globalThis);
