'use strict';
/*
 * WhiskyBoss Distillery + IB — House Legacy (Empire)
 * ==================================================
 * The decades view: how the house style evolved release by release,
 * where reputation and brand value have travelled, which milestones
 * the house has earned, what each era is called, and who inherits
 * the keys when the founder finally hands over the warehouse ledger.
 *
 * Pure logic lives in `api` (no DOM, Node-testable). mount() only
 * renders it and wires the "advance years" events into ctx.
 * Every person, era and event named here is fictional.
 *
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
 */
(function () {
  var E = (typeof window !== 'undefined' && window.WB_ENGINE) ||
    (typeof require !== 'undefined' ? require('../js/engine.js') : null);

  /* ---------------------------------------------------------------- *
   * Helpers
   * ---------------------------------------------------------------- */

  function clamp(v, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) v = lo;
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : (fallback || 0);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function rngFrom(opts) {
    opts = opts || {};
    if (typeof opts.rng === 'function') return opts.rng;
    if (E && E.mulberry32) return E.mulberry32(opts.seed == null ? 1007 : opts.seed);
    var a = (opts.seed >>> 0) || 1;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function hashOf(s) {
    if (E && E.hashString) return E.hashString(s);
    var h = 0x811c9dc5, str = String(s);
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function money(v) {
    return '£' + Math.round(num(v)).toLocaleString('en-GB');
  }

  var FOUNDING_YEAR = 2026;
  var STYLE_AXES = ['fruit', 'peat', 'oak', 'sweet'];
  var AXIS_LABELS = {
    fruit: 'Fruit', peat: 'Peat & smoke', oak: 'Oak', sweet: 'Sweetness'
  };

  function houseAge(state) {
    state = state || {};
    var founded = num(state.foundedYear, FOUNDING_YEAR) || FOUNDING_YEAR;
    return Math.max(0, Math.floor(num(state.year, FOUNDING_YEAR)) - founded);
  }

  function releasesOf(state) {
    return state && Array.isArray(state.releases) ? state.releases : [];
  }

  function awardsOf(state) {
    return state && Array.isArray(state.awards) ? state.awards : [];
  }

  function casksOf(state) {
    return state && Array.isArray(state.casks) ? state.casks : [];
  }

  /* ---------------------------------------------------------------- *
   * Style axes
   * A release may carry a compound profile (ester/phenol/tannin/…)
   * from the engine, or a ready-made {fruit,peat,oak,sweet} style.
   * Both are projected onto the four house-style axes in 0..1.
   * ---------------------------------------------------------------- */

  function styleFromProfile(profile) {
    if (!profile) return null;
    if (STYLE_AXES.some(function (a) { return typeof profile[a] === 'number'; }) &&
        typeof profile.ester !== 'number') {
      var direct = {};
      STYLE_AXES.forEach(function (a) { direct[a] = clamp(profile[a], 0, 1); });
      return direct;
    }
    return {
      fruit: clamp(((profile.ester || 0) * 0.8 + (profile.acid || 0) * 0.35) / 1.15, 0, 1),
      peat: clamp((profile.phenol || 0) / 1.5, 0, 1),
      oak: clamp(((profile.tannin || 0) * 0.75 + (profile.vanillin || 0) * 0.45) / 1.3, 0, 1),
      sweet: clamp(((profile.sugarSweet || 0) * 0.8 + (profile.lactone || 0) * 0.4) / 1.25, 0, 1)
    };
  }

  function releaseStyle(release) {
    if (!release) return null;
    return styleFromProfile(release.style || release.profile || release.houseStyle);
  }

  function releaseYear(release, fallback) {
    var y = num(release && (release.year != null ? release.year : release.releaseYear));
    return y > 1900 ? Math.floor(y) : fallback;
  }

  function releaseScore(release) {
    if (!release) return 0;
    if (typeof release.criticScore === 'number') return clamp(release.criticScore, 0, 100);
    if (typeof release.score === 'number') return clamp(release.score, 0, 100);
    if (E && release.profile) return E.scoreProfile(release.profile, release.quality);
    return clamp(release.quality == null ? 60 : release.quality, 0, 100);
  }

  function defaultStyle(state) {
    var s = (state && state.houseStyle) || { fruit: 0.6, peat: 0.2, oak: 0.5, sweet: 0.6 };
    var out = {};
    STYLE_AXES.forEach(function (a) {
      out[a] = clamp(s[a] == null ? 0.5 : s[a], 0, 1);
    });
    return out;
  }

  /* ---------------------------------------------------------------- *
   * styleEvolution(releases, houseStyle?)
   * Chronological points with each release's style and the running
   * (cumulative-average) house style, plus total drift per axis.
   * Accepts either a releases array or a whole state object.
   * ---------------------------------------------------------------- */

  function styleEvolution(input, houseStyle) {
    var releases, fallbackStyle;
    if (input && !Array.isArray(input) && typeof input === 'object') {
      releases = releasesOf(input);
      fallbackStyle = defaultStyle(input);
    } else {
      releases = Array.isArray(input) ? input : [];
      fallbackStyle = defaultStyle({ houseStyle: houseStyle });
    }

    var dated = releases.map(function (r, i) {
      return { release: r, index: i, year: releaseYear(r, FOUNDING_YEAR + i) };
    }).sort(function (a, b) {
      return a.year - b.year || a.index - b.index;
    });

    var running = { fruit: 0, peat: 0, oak: 0, sweet: 0 };
    var points = dated.map(function (d, i) {
      var style = releaseStyle(d.release) || fallbackStyle;
      STYLE_AXES.forEach(function (a) {
        running[a] = (running[a] * i + style[a]) / (i + 1);
      });
      return {
        year: d.year,
        name: (d.release && d.release.name) || 'Unnamed release',
        score: releaseScore(d.release),
        style: Object.assign({}, style),
        cumulative: Object.assign({}, running)
      };
    });

    var first = points.length ? points[0].cumulative : fallbackStyle;
    var current = points.length ? points[points.length - 1].cumulative : fallbackStyle;
    var drift = {}, driftMagnitude = 0;
    STYLE_AXES.forEach(function (a) {
      drift[a] = current[a] - first[a];
      driftMagnitude += drift[a] * drift[a];
    });
    driftMagnitude = Math.sqrt(driftMagnitude);

    var dominant = STYLE_AXES.slice().sort(function (a, b) {
      return current[b] - current[a];
    })[0];
    var rising = STYLE_AXES.slice().sort(function (a, b) {
      return drift[b] - drift[a];
    })[0];
    var falling = STYLE_AXES.slice().sort(function (a, b) {
      return drift[a] - drift[b];
    })[0];

    var summary;
    if (!points.length) {
      summary = 'No releases yet — the house style is still a promise: ' +
        AXIS_LABELS[dominant].toLowerCase() + '-led on paper.';
    } else if (driftMagnitude < 0.08) {
      summary = 'A remarkably consistent house: ' + AXIS_LABELS[dominant].toLowerCase() +
        '-led, barely drifting across ' + points.length + ' releases.';
    } else {
      summary = 'The house has drifted toward ' + AXIS_LABELS[rising].toLowerCase() +
        ' and away from ' + AXIS_LABELS[falling].toLowerCase() +
        '; today it reads ' + AXIS_LABELS[dominant].toLowerCase() + '-led.';
    }

    return {
      points: points,
      releaseCount: points.length,
      first: Object.assign({}, first),
      current: Object.assign({}, current),
      drift: drift,
      driftMagnitude: driftMagnitude,
      dominantAxis: dominant,
      risingAxis: rising,
      fallingAxis: falling,
      consistency: clamp(1 - driftMagnitude, 0, 1),
      summary: summary
    };
  }

  /* ---------------------------------------------------------------- *
   * legacyScore(state)
   * 0..100 blend of longevity, catalogue depth, reputation, brand
   * value, awards and style consistency. Every component is monotone
   * in its input, so earning more of anything never lowers the score.
   * ---------------------------------------------------------------- */

  function legacyScore(state) {
    state = state || {};
    var age = houseAge(state);
    var releases = releasesOf(state);
    var awards = awardsOf(state);
    var reputation = clamp(state.reputation == null ? 50 : state.reputation, 0, 100);
    var brandValue = Math.max(0, num(state.brandValue));
    var evolution = styleEvolution(state);
    var avgScore = releases.length ?
      releases.reduce(function (s, r) { return s + releaseScore(r); }, 0) / releases.length : 0;

    var components = {
      longevity: clamp(1 - Math.exp(-age / 28), 0, 1),
      catalogue: clamp(1 - Math.exp(-releases.length / 22), 0, 1),
      reputation: reputation / 100,
      brand: clamp(Math.log10(brandValue + 1) / 7, 0, 1),
      awards: clamp(1 - Math.exp(-awards.length / 7), 0, 1),
      quality: clamp(avgScore / 100, 0, 1),
      consistency: releases.length ? evolution.consistency : 0.5
    };
    var weights = {
      longevity: 0.18, catalogue: 0.20, reputation: 0.20, brand: 0.14,
      awards: 0.12, quality: 0.10, consistency: 0.06
    };
    var total = 0;
    Object.keys(weights).forEach(function (k) { total += weights[k] * components[k]; });
    var score = Math.round(clamp(total, 0, 1) * 100);

    return {
      score: score,
      total: score,
      grade: score >= 85 ? 'Legendary house' : score >= 70 ? 'Established name' :
        score >= 55 ? 'Respected bottler' : score >= 40 ? 'Rising house' :
        score >= 25 ? 'Young upstart' : 'Newly founded',
      components: components,
      weights: weights,
      houseAge: age,
      releaseCount: releases.length,
      awardCount: awards.length,
      avgReleaseScore: avgScore,
      reputation: reputation,
      brandValue: brandValue
    };
  }

  /* ---------------------------------------------------------------- *
   * milestoneCheck(state)
   * Thresholds across catalogue, cellar, reputation, brand, awards
   * and sheer survival. progress is 0..1 toward each target.
   * ---------------------------------------------------------------- */

  var MILESTONES = [
    { id: 'first-release', label: 'First bottling shipped', target: 1,
      measure: function (s) { return releasesOf(s).length; }, unit: 'releases' },
    { id: 'ten-releases', label: 'Ten releases in the catalogue', target: 10,
      measure: function (s) { return releasesOf(s).length; }, unit: 'releases' },
    { id: 'twentyfive-releases', label: 'A quarter-century of bottlings (25)', target: 25,
      measure: function (s) { return releasesOf(s).length; }, unit: 'releases' },
    { id: 'fifty-releases', label: 'Fifty releases — a real archive', target: 50,
      measure: function (s) { return releasesOf(s).length; }, unit: 'releases' },
    { id: 'cellar-25', label: 'Warehouse holds 25 casks', target: 25,
      measure: function (s) { return casksOf(s).length; }, unit: 'casks' },
    { id: 'cellar-100', label: 'Warehouse holds 100 casks', target: 100,
      measure: function (s) { return casksOf(s).length; }, unit: 'casks' },
    { id: 'first-award', label: 'First competition award', target: 1,
      measure: function (s) { return awardsOf(s).length; }, unit: 'awards' },
    { id: 'ten-awards', label: 'Ten awards on the shelf', target: 10,
      measure: function (s) { return awardsOf(s).length; }, unit: 'awards' },
    { id: 'rep-70', label: 'Reputation reaches 70', target: 70,
      measure: function (s) { return clamp(s.reputation, 0, 100); }, unit: 'reputation' },
    { id: 'rep-90', label: 'Reputation reaches 90 — whispered about', target: 90,
      measure: function (s) { return clamp(s.reputation, 0, 100); }, unit: 'reputation' },
    { id: 'brand-1m', label: 'Brand valued at £1,000,000', target: 1000000,
      measure: function (s) { return Math.max(0, num(s.brandValue)); }, unit: '£' },
    { id: 'brand-10m', label: 'Brand valued at £10,000,000', target: 10000000,
      measure: function (s) { return Math.max(0, num(s.brandValue)); }, unit: '£' },
    { id: 'decade', label: 'Survived a full decade', target: 10,
      measure: function (s) { return houseAge(s); }, unit: 'years' },
    { id: 'quarter-century', label: 'Quarter-century house', target: 25,
      measure: function (s) { return houseAge(s); }, unit: 'years' },
    { id: 'half-century', label: 'Half-century house', target: 50,
      measure: function (s) { return houseAge(s); }, unit: 'years' },
    { id: 'old-cask', label: 'Own a cask aged 25 years or more', target: 25,
      measure: function (s) {
        return casksOf(s).reduce(function (m, c) {
          return Math.max(m, num(c.ageYears));
        }, 0);
      }, unit: 'years' }
  ];

  function milestoneCheck(state) {
    state = state || {};
    var list = MILESTONES.map(function (m) {
      var value = Math.max(0, num(m.measure(state)));
      var progress = clamp(value / m.target, 0, 1);
      return {
        id: m.id, label: m.label, target: m.target, unit: m.unit,
        value: value, progress: progress, achieved: value >= m.target,
        detail: m.unit === '£'
          ? money(value) + ' of ' + money(m.target)
          : Math.floor(value) + ' of ' + m.target + ' ' + m.unit
      };
    });
    var achieved = list.filter(function (m) { return m.achieved; });
    var next = list.filter(function (m) { return !m.achieved; })
      .sort(function (a, b) { return b.progress - a.progress; });
    return {
      milestones: list,
      achieved: achieved,
      achievedCount: achieved.length,
      totalCount: list.length,
      next: next.slice(0, 3),
      completion: list.length ? achieved.length / list.length : 0
    };
  }

  /* ---------------------------------------------------------------- *
   * eraName(stateOrYear, opts)
   * Deterministic fictional era names. The same decade + style always
   * earns the same name, so the timeline never renames history.
   * ---------------------------------------------------------------- */

  var ERA_OPENERS = ['The Ember', 'The Quiet', 'The Gilded', 'The Patient',
    'The Smoky', 'The Golden', 'The Iron', 'The Velvet', 'The Restless',
    'The Patient', 'The Amber', 'The Copper'];
  var ERA_CLOSERS = {
    fruit: ['Orchard Years', 'Blossom Ascendancy', 'Pear-Drop Decade', 'Harvest Era'],
    peat: ['Smoke Years', 'Peat Ascendancy', 'Bonfire Decade', 'Ember Era'],
    oak: ['Oak Years', 'Cask Ascendancy', 'Cooper Decade', 'Timber Era'],
    sweet: ['Honey Years', 'Malt Ascendancy', 'Sugar Decade', 'Caramel Era']
  };
  var ERA_STAGES = [
    { maxAge: 4, label: 'Founding' },
    { maxAge: 12, label: 'Ascendancy' },
    { maxAge: 25, label: 'Establishment' },
    { maxAge: 45, label: 'Maturity' },
    { maxAge: Infinity, label: 'Dynasty' }
  ];

  function eraInfo(stateOrYear, opts) {
    opts = opts || {};
    var year, style, brandName;
    if (typeof stateOrYear === 'number') {
      year = Math.floor(stateOrYear);
      style = defaultStyle({ houseStyle: opts.houseStyle });
      brandName = opts.brandName || 'WhiskyBoss IB';
    } else {
      var state = stateOrYear || {};
      year = Math.floor(num(state.year, FOUNDING_YEAR)) || FOUNDING_YEAR;
      style = styleEvolution(state).current;
      brandName = (state.brand && state.brand.name) || opts.brandName || 'WhiskyBoss IB';
    }
    var decade = Math.floor(year / 10) * 10;
    var dominant = STYLE_AXES.slice().sort(function (a, b) {
      return style[b] - style[a];
    })[0];
    var seed = hashOf(brandName + '|' + decade + '|' + dominant);
    var opener = ERA_OPENERS[seed % ERA_OPENERS.length];
    var closers = ERA_CLOSERS[dominant];
    var closer = closers[Math.floor(seed / 13) % closers.length];
    var age = Math.max(0, year - FOUNDING_YEAR);
    var stage = ERA_STAGES.filter(function (s) { return age <= s.maxAge; })[0];
    return {
      name: opener + ' ' + closer,
      decade: decade,
      decadeLabel: decade + 's',
      year: year,
      houseAge: age,
      stage: stage.label,
      dominantAxis: dominant,
      style: style,
      fullLabel: opener + ' ' + closer + ' (' + decade + 's · ' + stage.label + ')'
    };
  }

  function eraName(stateOrYear, opts) {
    return eraInfo(stateOrYear, opts).fullLabel;
  }

  /* ---------------------------------------------------------------- *
   * reputationPath(state, opts)
   * Forward simulation: reputation mean-reverts toward a level set by
   * release quality, brand value compounds with reputation, and the
   * occasional seeded shock (a dud batch, a glowing review) lands.
   * Bounded and deterministic for a given seed.
   * ---------------------------------------------------------------- */

  function reputationPath(state, opts) {
    state = state || {};
    opts = opts || {};
    var years = Math.max(1, Math.min(60, Math.floor(opts.years || 25)));
    var rng = rngFrom(opts);
    var startYear = Math.floor(num(state.year, FOUNDING_YEAR)) || FOUNDING_YEAR;
    var reputation = clamp(state.reputation == null ? 50 : state.reputation, 0, 100);
    var brandValue = Math.max(10000, num(state.brandValue, 100000));
    var releases = releasesOf(state);
    var avgScore = releases.length ?
      releases.reduce(function (s, r) { return s + releaseScore(r); }, 0) / releases.length :
      clamp(opts.releaseQuality == null ? 72 : opts.releaseQuality, 0, 100);
    var releasesPerYear = clamp(opts.releasesPerYear == null ? 2 : opts.releasesPerYear, 0, 12);

    var points = [{ year: startYear, reputation: reputation, brandValue: brandValue,
      event: 'Today' }];
    for (var i = 1; i <= years; i++) {
      var target = clamp(avgScore * 0.92 + Math.min(8, releasesPerYear * 1.5), 5, 97);
      reputation += (target - reputation) * 0.14;
      var shock = (rng() - 0.5) * 5;
      var event = null;
      var roll = rng();
      if (roll > 0.93) { shock += 4 + rng() * 4; event = 'A glowing fictional review lands'; }
      else if (roll < 0.06) { shock -= 4 + rng() * 4; event = 'A dud batch is quietly withdrawn'; }
      reputation = clamp(reputation + shock, 0, 100);
      var growth = 0.015 + (reputation - 50) / 900 + (rng() - 0.5) * 0.03;
      brandValue = Math.max(10000, brandValue * (1 + growth));
      points.push({
        year: startYear + i,
        reputation: reputation,
        brandValue: Math.round(brandValue),
        event: event
      });
    }
    return points;
  }

  /* ---------------------------------------------------------------- *
   * timelineEvents(state)
   * Everything the house can point at on a wall chart: founding,
   * releases, awards, ledger highlights and the current era.
   * ---------------------------------------------------------------- */

  function timelineEvents(state) {
    state = state || {};
    var events = [{
      year: FOUNDING_YEAR, kind: 'founding',
      label: 'House founded — first fictional casks laid down'
    }];
    releasesOf(state).forEach(function (r, i) {
      events.push({
        year: releaseYear(r, FOUNDING_YEAR + i), kind: 'release',
        label: 'Released ' + ((r && r.name) || 'an unnamed bottling') +
          ' (score ' + Math.round(releaseScore(r)) + ')'
      });
    });
    awardsOf(state).forEach(function (a, i) {
      events.push({
        year: releaseYear(a, FOUNDING_YEAR + i), kind: 'award',
        label: 'Award: ' + ((a && (a.name || a.title)) || 'unnamed medal')
      });
    });
    var ledger = Array.isArray(state.ledger) ? state.ledger : [];
    ledger.filter(function (e) { return Math.abs(num(e.amount)) >= 100000; })
      .slice(-6).forEach(function (e) {
        events.push({
          year: Math.floor(num(e.year, state.year)) || FOUNDING_YEAR,
          kind: 'ledger',
          label: (e.label || e.type || 'Ledger entry') + ' (' + money(e.amount) + ')'
        });
      });
    events.push({
      year: Math.floor(num(state.year, FOUNDING_YEAR)) || FOUNDING_YEAR,
      kind: 'era', label: 'Current era: ' + eraName(state)
    });
    return events.sort(function (a, b) { return a.year - b.year; });
  }

  function decadeSummary(state) {
    var events = timelineEvents(state);
    var byDecade = {};
    events.forEach(function (e) {
      var d = Math.floor(e.year / 10) * 10;
      if (!byDecade[d]) byDecade[d] = { decade: d, events: 0, releases: 0, awards: 0 };
      byDecade[d].events++;
      if (e.kind === 'release') byDecade[d].releases++;
      if (e.kind === 'award') byDecade[d].awards++;
    });
    return Object.keys(byDecade).map(function (d) {
      var row = byDecade[d];
      row.era = eraName(row.decade + 5, {
        houseStyle: state && state.houseStyle,
        brandName: state && state.brand && state.brand.name
      });
      return row;
    }).sort(function (a, b) { return a.decade - b.decade; });
  }

  /* ---------------------------------------------------------------- *
   * succession(state, opts)
   * A fictional heir, a readiness score, and a transition plan. The
   * heir is chosen deterministically from the brand name so the same
   * house always grooms the same successor.
   * ---------------------------------------------------------------- */

  var HEIRS = [
    { name: 'Maren Copperfield', title: 'Master Blender-in-waiting',
      philosophy: 'Fruit first, oak in support; never bottle a cask you would not sign.' },
    { name: 'Tomas Emberly', title: 'Head of Cask Hunting',
      philosophy: 'Buy young, wait longer than feels comfortable, sell only at the peak.' },
    { name: 'Ines Barrelwright', title: 'Keeper of the Warehouse Ledger',
      philosophy: 'Every cask accounted for; romance is fine, arithmetic is mandatory.' },
    { name: 'Callum Storybook', title: 'Brand Storyteller',
      philosophy: 'A label should promise exactly what the glass delivers — no more.' },
    { name: 'Yuna Fable', title: 'Quality Lab Director',
      philosophy: 'Assay everything twice; faults found in the lab never reach a glass.' },
    { name: 'Rory Makebelieve', title: 'Still House Lead',
      philosophy: 'Slow runs, honest cuts, and patience measured in decades.' }
  ];

  function succession(state, opts) {
    state = state || {};
    opts = opts || {};
    var brandName = (state.brand && state.brand.name) || 'WhiskyBoss IB';
    var heir = HEIRS[hashOf(brandName + '|heir') % HEIRS.length];
    if (opts.heirName) {
      heir = Object.assign({}, heir, { name: String(opts.heirName) });
    }
    var legacy = legacyScore(state);
    var milestones = milestoneCheck(state);
    var evolution = styleEvolution(state);
    var readiness = Math.round(clamp(
      legacy.score * 0.55 + milestones.completion * 100 * 0.25 +
      evolution.consistency * 100 * 0.20, 0, 100));
    var currentYear = Math.floor(num(state.year, FOUNDING_YEAR)) || FOUNDING_YEAR;
    var recommendedYear = currentYear + (readiness >= 70 ? 2 : readiness >= 45 ? 6 : 12);
    var shift = opts.styleShift && STYLE_AXES.indexOf(opts.styleShift) >= 0
      ? opts.styleShift : evolution.risingAxis;

    var plan = [
      'Shadow the founder through two full blending seasons.',
      'Co-sign every release for three years; the heir holds a veto on faults.',
      'Hand over the warehouse ledger and cask map with a full physical audit.',
      'Announce the succession alongside a commemorative bottling, not a press release.',
      'Founder keeps a tasting seat for five years, then only an invitation.'
    ];
    var risks = [];
    if (evolution.releaseCount < 5) {
      risks.push('Thin catalogue: the heir inherits a promise more than an archive.');
    }
    if (clamp(state.reputation, 0, 100) < 45) {
      risks.push('Reputation is fragile — rebuild trust before changing the name on the door.');
    }
    if (casksOf(state).length < 10) {
      risks.push('Shallow cellar: few mature casks to fund the transition years.');
    }
    if (!risks.length) risks.push('No structural risks; the main danger is complacency.');

    return {
      heir: heir,
      currentEra: eraInfo(state),
      nextEra: eraInfo(recommendedYear + 1, {
        houseStyle: evolution.current, brandName: brandName
      }),
      readinessScore: readiness,
      readinessLabel: readiness >= 70 ? 'Ready to hand over' :
        readiness >= 45 ? 'Nearly ready' : 'Keep building the house first',
      recommendedYear: recommendedYear,
      styleShift: shift,
      styleNote: 'Expect the house to lean further into ' +
        AXIS_LABELS[shift].toLowerCase() + ' under ' + heir.name.split(' ')[0] + '.',
      transitionPlan: plan,
      risks: risks,
      legacyScore: legacy.score
    };
  }

  /* Fictional year events used when advancing time from the UI. */
  var YEAR_EVENTS = [
    { text: 'A fictional food writer calls your latest bottling "quietly superb".', rep: 1.6 },
    { text: 'A warehouse roof leaks; two casks are re-gauged and none are lost.', rep: -0.4 },
    { text: 'Collectors bid up your earliest release at a fictional auction.', rep: 1.2 },
    { text: 'A rival bottler copies your label colours. Flattery, probably.', rep: 0.3 },
    { text: 'The cooperage raises prices; sherry wood gets dearer.', rep: -0.2 },
    { text: 'Your visitor tour sells out for the season.', rep: 0.9 },
    { text: 'A cask you forgot about turns out to be magnificent.', rep: 1.4 },
    { text: 'A batch is bottled a touch hot; critics notice, politely.', rep: -0.8 },
    { text: 'An old customer returns a bottle from year one, unopened, as a gift.', rep: 0.6 },
    { text: 'Nothing dramatic happens. The casks simply get older and better.', rep: 0.4 }
  ];

  function yearEvent(rng) {
    var r = typeof rng === 'function' ? rng : Math.random;
    return YEAR_EVENTS[Math.floor(r() * YEAR_EVENTS.length) % YEAR_EVENTS.length];
  }

  /* ---------------------------------------------------------------- *
   * Browser UI
   * ---------------------------------------------------------------- */

  function mount(el, ctx) {
    ctx = ctx || {};
    var state = ctx.state || { year: FOUNDING_YEAR, reputation: 50, brandValue: 100000,
      houseStyle: { fruit: 0.6, peat: 0.2, oak: 0.5, sweet: 0.6 },
      brand: { name: 'WhiskyBoss IB' }, casks: [], releases: [], awards: [], ledger: [] };
    var fmt = typeof ctx.money === 'function' ? ctx.money : money;

    el.innerHTML =
      '<div style="font-family:system-ui,sans-serif">' +
      '<p style="opacity:.85">The decades view of the house: style drift, reputation ' +
      'and brand value over time, milestones earned, era names, and the succession plan.</p>' +
      '<div data-role="cards" style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0"></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0">' +
      '<button data-act="advance1">Advance 1 year</button>' +
      '<button data-act="advance5">Advance 5 years</button>' +
      '<button data-act="advance10">Advance a decade</button>' +
      '</div>' +
      '<canvas width="880" height="300" style="width:100%;max-width:880px;' +
      'background:rgba(127,127,127,.08);border-radius:12px;display:block"></canvas>' +
      '<div data-role="body" style="font-size:13px;line-height:1.65;margin:10px 0"></div>' +
      '</div>';

    var cardsEl = el.querySelector('[data-role="cards"]');
    var bodyEl = el.querySelector('[data-role="body"]');
    var canvas = el.querySelector('canvas');

    function card(label, value, sub) {
      return '<div style="border:1px solid rgba(127,127,127,.35);border-radius:10px;' +
        'padding:8px 12px;min-width:140px"><div style="font-size:11px;opacity:.7">' +
        esc(label) + '</div><div style="font-size:18px;font-weight:700">' + esc(value) +
        '</div><div style="font-size:11px;opacity:.7">' + esc(sub || '') + '</div></div>';
    }

    function bar(label, fraction, detail) {
      var pctW = Math.round(clamp(fraction, 0, 1) * 100);
      return '<div style="margin:3px 0">' + esc(label) +
        ' <span style="opacity:.65">' + esc(detail || '') + '</span>' +
        '<div style="height:8px;background:rgba(127,127,127,.2);border-radius:4px">' +
        '<div style="height:8px;width:' + pctW + '%;background:#b3541e;border-radius:4px">' +
        '</div></div></div>';
    }

    function drawPath(points) {
      var g = canvas.getContext('2d');
      var W = canvas.width, H = canvas.height, pad = 48;
      g.clearRect(0, 0, W, H);
      var maxBrand = Math.max.apply(null, points.map(function (p) { return p.brandValue; }));
      var minYear = points[0].year, maxYear = points[points.length - 1].year;
      function X(year) { return pad + (W - pad * 1.5) * (year - minYear) / Math.max(1, maxYear - minYear); }
      function YRep(v) { return H - 34 - (H - 70) * clamp(v, 0, 100) / 100; }
      function YBrand(v) { return H - 34 - (H - 70) * v / Math.max(1, maxBrand); }
      g.strokeStyle = 'rgba(127,127,127,.35)'; g.lineWidth = 1;
      [0, 50, 100].forEach(function (v) {
        g.beginPath(); g.moveTo(pad, YRep(v)); g.lineTo(W - pad / 2, YRep(v)); g.stroke();
        g.fillStyle = '#888'; g.font = '11px system-ui,sans-serif';
        g.fillText(String(v), 14, YRep(v) + 4);
      });
      g.beginPath();
      points.forEach(function (p, i) {
        if (i === 0) g.moveTo(X(p.year), YBrand(p.brandValue));
        else g.lineTo(X(p.year), YBrand(p.brandValue));
      });
      g.strokeStyle = 'rgba(46,125,50,.75)'; g.lineWidth = 2; g.stroke();
      g.beginPath();
      points.forEach(function (p, i) {
        if (i === 0) g.moveTo(X(p.year), YRep(p.reputation));
        else g.lineTo(X(p.year), YRep(p.reputation));
      });
      g.strokeStyle = '#b3541e'; g.lineWidth = 2.5; g.stroke();
      g.fillStyle = '#888'; g.font = '12px system-ui,sans-serif';
      g.fillText('Reputation (orange) and brand value (green), simulated 25 years', pad, 20);
      g.fillText(String(minYear), pad, H - 10);
      g.fillText(String(maxYear), W - 70, H - 10);
    }

    function render() {
      var legacy = legacyScore(state);
      var evolution = styleEvolution(state);
      var milestones = milestoneCheck(state);
      var era = eraInfo(state);
      var plan = succession(state);
      var path = reputationPath(state, { years: 25, seed: 1007 + legacy.houseAge });

      cardsEl.innerHTML =
        card('Legacy score', legacy.score + ' / 100', legacy.grade) +
        card('House age', legacy.houseAge + ' years', 'founded ' + FOUNDING_YEAR +
          ' · now ' + state.year) +
        card('Current era', era.name, era.decadeLabel + ' · ' + era.stage) +
        card('Reputation', Math.round(clamp(state.reputation, 0, 100)) + ' / 100',
          'brand ' + fmt(state.brandValue)) +
        card('Catalogue', legacy.releaseCount + ' releases',
          legacy.awardCount + ' awards · avg score ' +
          (legacy.releaseCount ? legacy.avgReleaseScore.toFixed(0) : '—')) +
        card('Milestones', milestones.achievedCount + ' / ' + milestones.totalCount,
          Math.round(milestones.completion * 100) + '% complete');

      var html = '<p>' + esc(evolution.summary) + '</p>';
      html += '<h3>House style today</h3>' + STYLE_AXES.map(function (a) {
        var drift = evolution.drift[a];
        return bar(AXIS_LABELS[a], evolution.current[a],
          Math.round(evolution.current[a] * 100) + '% · drift ' +
          (drift >= 0 ? '+' : '') + Math.round(drift * 100) + ' pts');
      }).join('');

      html += '<h3>Next milestones</h3>';
      html += milestones.next.length ? milestones.next.map(function (m) {
        return bar(m.label, m.progress, m.detail);
      }).join('') : '<p>Every milestone earned. The house is a legend.</p>';
      if (milestones.achieved.length) {
        html += '<p>🏆 Earned: ' + milestones.achieved.map(function (m) {
          return esc(m.label);
        }).join(' · ') + '</p>';
      }

      html += '<h3>Succession</h3><p><b>' + esc(plan.heir.name) + '</b> — ' +
        esc(plan.heir.title) + '. “' + esc(plan.heir.philosophy) + '”<br>' +
        'Readiness ' + plan.readinessScore + ' / 100 (' + esc(plan.readinessLabel) +
        '); recommended handover <b>' + plan.recommendedYear + '</b>, opening ' +
        esc(plan.nextEra.fullLabel) + '. ' + esc(plan.styleNote) + '</p>' +
        '<ol>' + plan.transitionPlan.map(function (step) {
          return '<li>' + esc(step) + '</li>';
        }).join('') + '</ol>' +
        plan.risks.map(function (r) { return '⚠️ ' + esc(r); }).join('<br>');

      html += '<h3>Timeline</h3>' + timelineEvents(state).slice(-14).map(function (e) {
        return '<div><b>' + e.year + '</b> · ' + esc(e.label) + '</div>';
      }).join('');

      bodyEl.innerHTML = html;
      drawPath(path);
    }

    function advance(n) {
      if (typeof ctx.advanceYears === 'function') ctx.advanceYears(n);
      else state.year = num(state.year, FOUNDING_YEAR) + n;
      for (var i = 0; i < n; i++) {
        var ev = yearEvent(ctx.rng);
        if (ctx.log) ctx.log('📜 ' + state.year + ': ' + ev.text);
        if (typeof ctx.addReputation === 'function' && ev.rep) {
          ctx.addReputation(ev.rep / Math.max(1, n / 2), 'house legacy event');
        }
      }
      if (ctx.save) ctx.save();
      render();
    }

    function onClick(ev) {
      var act = ev.target && ev.target.getAttribute &&
        ev.target.getAttribute('data-act');
      if (act === 'advance1') advance(1);
      else if (act === 'advance5') advance(5);
      else if (act === 'advance10') advance(10);
    }

    el.addEventListener('click', onClick);
    render();

    return function cleanup() {
      el.removeEventListener('click', onClick);
      el.innerHTML = '';
    };
  }

  /* ---------------------------------------------------------------- *
   * Registration
   * ---------------------------------------------------------------- */

  var api = {
    legacyScore: legacyScore,
    styleEvolution: styleEvolution,
    milestoneCheck: milestoneCheck,
    eraName: eraName,
    eraInfo: eraInfo,
    reputationPath: reputationPath,
    succession: succession,
    timelineEvents: timelineEvents,
    decadeSummary: decadeSummary,
    styleFromProfile: styleFromProfile,
    houseAge: houseAge,
    yearEvent: yearEvent,
    FOUNDING_YEAR: FOUNDING_YEAR,
    STYLE_AXES: STYLE_AXES
  };

  var MOD = {
    id: 'house-legacy',
    title: 'House Legacy',
    icon: '🏛️',
    group: 'Empire',
    desc: 'Decades timeline: house style evolution, reputation and brand ' +
      'history, milestones, era naming, legacy score and succession.',
    mount: mount,
    api: api
  };

  if (typeof window !== 'undefined') {
    (window.DISTILLERY_MODULES = window.DISTILLERY_MODULES || []).push(MOD);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})();
