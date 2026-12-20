/*
 * WhiskyBoss Distillery + IB — Cask Hunting (IB Brand)
 * ====================================================
 * Hunt mature casks from fictional distilleries across every region,
 * nose a sample for partial information, negotiate against a seller
 * with a hidden floor, and feel rival independent bottlers bidding
 * the price up round by round. Buying pushes a cask in the shared
 * shape {id,source,region,caskType,ageYears,volumeL,quality,profile,
 * spiritAbv,costBasis} into ctx.state.casks.
 *
 * Pure logic lives in `api` (no DOM, testable in Node); the browser
 * UI is built only inside mount(el, ctx).
 *
 * All distillery names are invented. Regional style labels such as
 * "Speyside-style" describe a flavour family, not a real producer.
 *
 * Copyright (c) 2026 WhiskyBoss. All Rights Reserved.
 * Fingerprint: WHISKYBOSS-DISTILLERY-1007-2DFDF110E0CB2D32
 */
(function (global) {
  'use strict';

  var E = (typeof window !== 'undefined' && window.WB_ENGINE) ||
    (typeof require !== 'undefined' ? require('../js/engine.js') : null);

  /* ------------------------------------------------------------------ *
   * Small helpers
   * ------------------------------------------------------------------ */

  function clamp(v, lo, hi) {
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
  }

  function round2(v) { return Math.round(v * 100) / 100; }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Accept a seed number, an rng function, or nothing, and always hand
  // back a callable rng so every public function is deterministic when
  // the caller wants it to be.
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

  function pick(rng, arr) {
    return arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];
  }

  function pickWeighted(rng, entries) {
    var total = 0, i;
    for (i = 0; i < entries.length; i++) total += entries[i][1];
    var roll = rng() * total;
    for (i = 0; i < entries.length; i++) {
      roll -= entries[i][1];
      if (roll <= 0) return entries[i][0];
    }
    return entries[entries.length - 1][0];
  }

  /* ------------------------------------------------------------------ *
   * Fictional distilleries, by regional style. Every name invented:
   * Gaelic-ish morphemes (ach-, brae-, carn-, dun-, kil-, loch-,
   * strath-, tom-) glued to invented suffixes, never a real producer.
   * ------------------------------------------------------------------ */

  var DISTILLERIES = {
    'Speyside-style': [
      { name: 'Achavann', character: 'orchard fruit, honeyed malt', fruitBias: 1.2 },
      { name: 'Braeforgan', character: 'pear drops and barley sugar', fruitBias: 1.1 },
      { name: 'Carntullich', character: 'green apple, light oak', fruitBias: 1.05 },
      { name: 'Strathmellan', character: 'apricot, vanilla, soft spice', fruitBias: 1.15 }
    ],
    'Islay-style': [
      { name: 'Kilvorra', character: 'medicinal peat, sea spray', fruitBias: 0.7 },
      { name: 'Dunphail', character: 'bonfire smoke, tar, citrus', fruitBias: 0.75 },
      { name: 'Portnahaven', character: 'ash, iodine, smoked fish', fruitBias: 0.65 },
      { name: 'Ardchoille', character: 'peat reek over sweet malt', fruitBias: 0.8 }
    ],
    'Highland-style': [
      { name: 'Tomnavoulin', character: 'heather honey, firm oak', fruitBias: 0.95 },
      { name: 'Cragganbrae', character: 'dried fruit, leather, spice', fruitBias: 0.9 },
      { name: 'Lochgarve', character: 'malt biscuit, gentle smoke', fruitBias: 0.92 },
      { name: 'Benvohrin', character: 'meaty, savoury, dark fruit', fruitBias: 0.85 }
    ],
    'Lowland-style': [
      { name: 'Auchterlinn', character: 'lemon, grass, triple-distilled lightness', fruitBias: 0.95 },
      { name: 'Glenkinvie', character: 'floral, creamy, delicate', fruitBias: 0.9 },
      { name: 'Millbrae', character: 'fresh herbs, vanilla cream', fruitBias: 0.88 },
      { name: 'Castlehill', character: 'soft cereal, white flowers', fruitBias: 0.85 }
    ],
    'Campbeltown-style': [
      { name: 'Kilbrannock', character: 'oily, briny, funky fruit', fruitBias: 0.82 },
      { name: 'Glenvarra', character: 'salted caramel, engine oil', fruitBias: 0.8 },
      { name: 'Springbrae', character: 'damp earth, tropical funk', fruitBias: 0.86 },
      { name: 'Hazelbrae', character: 'wet wool, citrus oil, smoke', fruitBias: 0.78 }
    ],
    'Island-style': [
      { name: 'Torvaig', character: 'peppery peat, sea salt', fruitBias: 0.85 },
      { name: 'Scarinish', character: 'brine, sweet smoke, malt', fruitBias: 0.88 },
      { name: 'Juravaig', character: 'pine, honey, light peat', fruitBias: 0.9 },
      { name: 'Arranach', character: 'orchard fruit, coastal spice', fruitBias: 0.95 }
    ],
    'Taiwan-style': [
      { name: 'Yilara', character: 'tropical fruit, fast oak', fruitBias: 1.3 },
      { name: 'Nantora', character: 'mango, lychee, warm spice', fruitBias: 1.25 },
      { name: 'Formosa Cask Co.', character: 'pineapple, vanilla, heat-aged depth', fruitBias: 1.2 },
      { name: 'Alishen', character: 'high-mountain tea, stone fruit', fruitBias: 1.15 }
    ],
    'Japanese-style': [
      { name: 'Yamabara', character: 'mizunara incense, precise fruit', fruitBias: 1.05 },
      { name: 'Morihaku', character: 'forest herbs, gentle smoke', fruitBias: 1.0 },
      { name: 'Chibara', character: 'dense malt, craft intensity', fruitBias: 1.1 },
      { name: 'Kurogane', character: 'coal smoke, salty richness', fruitBias: 0.9 }
    ]
  };

  var RIVAL_BOTTLERS = [
    'Copper & Quill Bottlers', 'The Velvet Cask Society', 'Northlight Spirits',
    'Barrel & Banner Ltd', 'The Quiet Warehouse', 'Foxglove Bottling Co.',
    'Maritime Cask Traders', 'The Gilded Bung'
  ];

  var SELLER_TYPES = [
    { kind: 'broker', patience: 0.55, markup: 1.12, label: 'Cask broker' },
    { kind: 'distillery', patience: 0.8, markup: 1.05, label: 'Distillery direct' },
    { kind: 'estate', patience: 0.4, markup: 1.0, label: 'Estate sale' },
    { kind: 'fund', patience: 0.9, markup: 1.18, label: 'Whisky fund' },
    { kind: 'collector', patience: 0.65, markup: 1.1, label: 'Private collector' }
  ];

  function fictionalDistilleries(region) {
    if (region && DISTILLERIES[region]) {
      return DISTILLERIES[region].map(function (d) {
        return { name: d.name, region: region, character: d.character, fruitBias: d.fruitBias };
      });
    }
    var out = [];
    Object.keys(DISTILLERIES).forEach(function (r) {
      DISTILLERIES[r].forEach(function (d) {
        out.push({ name: d.name, region: r, character: d.character, fruitBias: d.fruitBias });
      });
    });
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Pricing
   * ------------------------------------------------------------------ */

  // Fair value is the shared engine's cask price. The asking price is
  // fair value plus a seller markup — the gap you negotiate away.
  function fairValue(cask, market) {
    return E.caskPrice(cask, market || {});
  }

  function askingPrice(cask, market, markup) {
    var m = markup == null ? 1.07 : clamp(markup, 0.8, 1.6);
    return Math.max(50, Math.round(fairValue(cask, market) * m));
  }

  // The seller's hidden floor: a fraction of asking, stiffer when
  // rival interest is high and when the seller is patient. Derived
  // deterministically from the listing id when not stored, so the
  // floor never moves between negotiation rounds.
  function sellerFloor(listing) {
    if (listing.floorPrice) return listing.floorPrice;
    var ask = listing.askingPrice || askingPrice(listing, listing.market);
    var h = (E.hashString(listing.id || listing.source || 'cask') % 1000) / 1000;
    var rival = clamp(listing.rivalInterest == null ? 0.4 : listing.rivalInterest, 0, 1);
    var patience = clamp(listing.sellerPatience == null ? 0.6 : listing.sellerPatience, 0, 1);
    var frac = 0.68 + h * 0.08 + rival * 0.12 + patience * 0.05;
    return Math.round(ask * clamp(frac, 0.62, 0.95));
  }

  /* ------------------------------------------------------------------ *
   * Listing generation: run the real engine pipeline per cask.
   * ferment (barley/yeast/peat by region) -> distill (reflux/cuts)
   * -> ageCask (wood, climate, angel's share) -> market pricing.
   * ------------------------------------------------------------------ */

  function synthesiseCask(rng, region, distillery, market, year) {
    var reg = E.REGIONS[region] || E.REGIONS['Highland-style'];
    var barleyNames = Object.keys(E.BARLEY);
    var yeastNames = Object.keys(E.YEAST);
    var caskNames = Object.keys(E.CASKS);

    // Peat level follows the regional style, with individual variance.
    var peatPpm = clamp(reg.peat * 32 * (0.55 + rng() * 0.9), 0, 80);
    var barley = peatPpm > 18 && rng() < 0.7
      ? 'Peated malt' : pick(rng, barleyNames);
    var wash = E.ferment({
      barley: barley,
      yeast: pick(rng, yeastNames),
      tempC: 20 + rng() * 12,
      days: 2 + Math.floor(rng() * 4),
      peatPpm: peatPpm
    });
    var spirit = E.distill(wash, {
      reflux: clamp(0.25 + rng() * 0.65, 0, 1),
      cutStart: 0.1 + rng() * 0.22,
      cutEnd: 0.6 + rng() * 0.3
    });

    // Age distribution: mostly 8-25 years, a long tail of old casks.
    var ageRoll = rng();
    var ageYears = ageRoll < 0.55
      ? 8 + Math.floor(rng() * 10)
      : ageRoll < 0.88
        ? 18 + Math.floor(rng() * 12)
        : 30 + Math.floor(rng() * 16);

    // Sherry wood is scarcer (and pricier) during a shortage.
    var shortage = clamp((market && market.sherryShortage) || 0, 0, 1);
    var caskType = pickWeighted(rng, caskNames.map(function (name) {
      var w = 1;
      if (/sherry/i.test(name)) w = 1.15 - shortage * 0.75;
      if (/bourbon/i.test(name)) w = 1.5;
      if (/mizunara/i.test(name)) w = region === 'Japanese-style' ? 1.4 : 0.3;
      if (/virgin/i.test(name)) w = 0.45;
      return [name, Math.max(0.08, w)];
    }));

    var warm = region === 'Taiwan-style';
    var aged = E.ageCask(spirit, {
      cask: caskType,
      years: ageYears,
      warehouseTempC: warm ? 24 + rng() * 6 : 8 + rng() * 7,
      humidity: 0.6 + rng() * 0.35,
      charLevel: Math.floor(rng() * 5)
    });

    // Regional fruit character nudges esters after aging.
    var profile = E.cloneProfile(aged.profile);
    profile.ester = clamp(profile.ester * reg.fruit * distillery.fruitBias, 0, 2.2);
    profile.phenol = clamp(profile.phenol * (0.7 + reg.peat * 0.35), 0, 2.2);

    // Individual cask luck: quality varies around the engine estimate.
    var quality = clamp(Math.round(
      aged.quality + (rng() - 0.5) * 14 +
      (E.scoreProfile(profile, null) - 70) * 0.12), 20, 99);

    var fillLevel = clamp(0.82 + rng() * 0.18, 0.5, 1);
    var volumeL = Math.round(aged.caskSizeL * aged.volumeFactor * fillLevel);

    return {
      source: distillery.name,
      region: region,
      character: distillery.character,
      caskType: caskType,
      ageYears: ageYears,
      distilledYear: (year || 2026) - ageYears,
      volumeL: Math.max(30, volumeL),
      fillLevel: round2(fillLevel),
      quality: quality,
      profile: profile,
      spiritAbv: round2(aged.finalAbv),
      extraction: round2(aged.extraction),
      lossRatePerYear: round2(aged.lossRatePerYear * 100) / 100
    };
  }

  function generateListings(seedOrRng, count, market, year) {
    // Also accept generateListings({seed, count, market, year}).
    if (seedOrRng && typeof seedOrRng === 'object') {
      year = seedOrRng.year;
      market = seedOrRng.market;
      count = seedOrRng.count;
      seedOrRng = seedOrRng.seed != null ? seedOrRng.seed : seedOrRng.rng;
    }
    var rng = asRng(seedOrRng, 20261220);
    var n = clamp(Math.floor(count == null ? 10 : count), 1, 60);
    market = market || { hype: 1, sherryShortage: 0.3 };
    var regions = Object.keys(E.REGIONS);
    var listings = [];
    var usedIds = {};

    for (var i = 0; i < n; i++) {
      var region = pick(rng, regions);
      var distillery = pick(rng, DISTILLERIES[region]);
      var cask = synthesiseCask(rng, region, distillery, market, year);
      var seller = pick(rng, SELLER_TYPES);
      var rivalInterest = round2(clamp(
        0.15 + rng() * 0.6 +
        (cask.quality - 60) / 160 +
        (cask.ageYears > 24 ? 0.15 : 0) +
        ((market.hype || 1) - 1) * 0.2, 0, 1));

      var id = 'cask-' + E.hashString(
        distillery.name + '|' + cask.distilledYear + '|' + i + '|' +
        Math.floor(rng() * 1e9)).toString(36);
      while (usedIds[id]) id += 'x';
      usedIds[id] = true;

      var listing = {
        id: id,
        source: cask.source,
        region: cask.region,
        character: cask.character,
        caskType: cask.caskType,
        ageYears: cask.ageYears,
        distilledYear: cask.distilledYear,
        volumeL: cask.volumeL,
        fillLevel: cask.fillLevel,
        quality: cask.quality,
        profile: cask.profile,
        spiritAbv: cask.spiritAbv,
        seller: seller.label,
        sellerKind: seller.kind,
        sellerPatience: seller.patience,
        rivalInterest: rivalInterest,
        market: { hype: market.hype, sherryShortage: market.sherryShortage },
        status: 'listed',
        rounds: 0,
        nosed: false,
        provenance: provenanceLine(rng, cask, seller)
      };
      listing.fairValue = fairValue(listing, market);
      listing.askingPrice = askingPrice(listing, market, seller.markup);
      listing.sellerAsk = listing.askingPrice;
      listing.floorPrice = sellerFloor(listing);
      listings.push(listing);
    }
    // Cheapest first reads like a market board; ties keep seed order.
    listings.sort(function (a, b) { return a.askingPrice - b.askingPrice; });
    return listings;
  }

  function provenanceLine(rng, cask, seller) {
    var warehouses = ['a dunnage warehouse by the harbour',
      'a racked warehouse inland', 'the distillery\'s oldest dunnage',
      'a bonded warehouse near the port', 'a low, damp earth-floor store'];
    var stories = [
      'Filled ' + cask.distilledYear + ', rested in ' + pick(rng, warehouses) + '.',
      'One of a small parcel released by the ' + seller.label.toLowerCase() + '.',
      'Regauged last spring; fill level and strength verified.',
      'Bought as new-make by a syndicate, now offered whole.',
      'Quietly held since ' + cask.distilledYear + '; first time on the market.'
    ];
    return pick(rng, stories);
  }

  /* ------------------------------------------------------------------ *
   * Nosing a sample: pay a small fee, learn partial truth. You get
   * the loudest tasting notes, a quality *range* (never the exact
   * number), fault flags, and a confidence that rises with age —
   * young spirit is harder to read. Deterministic per listing.
   * ------------------------------------------------------------------ */

  function sampleFee(listing) {
    var base = 25 + (listing.ageYears || 0) * 2.2;
    var rarity = /sherry|mizunara|port/i.test(listing.caskType || '') ? 1.5 : 1;
    return Math.round(base * rarity);
  }

  function noseSample(listing, seedOrRng) {
    var rng = asRng(seedOrRng, E.hashString('nose:' + (listing.id || listing.source)));
    var notes = E.tastingNotes(listing.profile || {});
    // A 20 ml sample reveals the top notes clearly, the rest faintly.
    var revealed = notes.slice(0, 5).map(function (n, i) {
      var clarity = i < 3 ? 'clear' : 'faint';
      return {
        compound: n.compound,
        note: n.note,
        intensity: round2(n.intensity * (0.9 + rng() * 0.2)),
        clarity: clarity
      };
    });
    var confidence = round2(clamp(
      0.45 + Math.min(0.35, (listing.ageYears || 0) / 90) + rng() * 0.12, 0, 0.95));
    var spread = Math.round((1 - confidence) * 26) + 3;
    var q = listing.quality || 60;
    var faults = [];
    var p = listing.profile || {};
    if ((p.sulfur || 0) > 0.3) faults.push('sulfur note — struck match / rubber');
    if ((p.tannin || 0) > 1.05) faults.push('heavy tannin — risk of over-oaking');
    if ((p.aldehyde || 0) > 0.45) faults.push('green, grassy edge still present');
    if ((p.alcoholHeat || 0) > 0.8) faults.push('hot spirit — needs time or water');
    if ((listing.spiritAbv || 55) < 45) faults.push('strength drifting toward bottling minimum');
    if ((listing.fillLevel || 1) < 0.85) faults.push('ullage larger than typical for its age');

    var verdict;
    if (faults.length >= 2) verdict = 'Proceed with caution — faults on the nose.';
    else if (q >= 85) verdict = 'Exceptional sample. Rivals will smell this too.';
    else if (q >= 72) verdict = 'Very promising — classic ' + listing.region + ' character.';
    else if (q >= 58) verdict = 'Sound, honest cask. Price will decide.';
    else verdict = 'Ordinary spirit. Only buy it cheap.';

    return {
      listingId: listing.id,
      fee: sampleFee(listing),
      notes: revealed,
      hiddenNoteCount: Math.max(0, notes.length - revealed.length),
      qualityRange: [clamp(q - spread, 1, 100), clamp(q + spread, 1, 100)],
      confidence: confidence,
      sampleAbv: listing.spiritAbv,
      faults: faults,
      verdict: verdict
    };
  }

  /* ------------------------------------------------------------------ *
   * Negotiation. Seller concedes geometrically toward the floor;
   * insulting offers burn patience; a rival may snatch the cask if
   * you dither. Repeated midpoint offers always converge.
   * ------------------------------------------------------------------ */

  function negotiateStep(listing, offer, state) {
    state = state || {};
    var ask = state.sellerAsk || listing.sellerAsk || listing.askingPrice ||
      askingPrice(listing, listing.market);
    var floor = state.floorPrice || sellerFloor(listing);
    var round = (state.round || listing.rounds || 0) + 1;
    var patience = state.patience == null
      ? clamp(listing.sellerPatience == null ? 0.6 : listing.sellerPatience, 0, 1)
      : state.patience;
    offer = Math.max(0, Math.round(offer || 0));

    var result = {
      round: round,
      offer: offer,
      previousAsk: ask,
      sellerAsk: ask,
      counter: null,
      accepted: false,
      walkedAway: false,
      patience: patience,
      floorPrice: floor,
      status: 'negotiating',
      message: ''
    };

    if (offer >= ask) {
      result.accepted = true;
      result.sellerAsk = ask;
      result.counter = ask;
      result.status = 'accepted';
      result.message = 'Seller accepts ' + ask.toLocaleString('en-GB') +
        ' — at the asking price, no haggling needed.';
      return result;
    }

    var ratio = ask > 0 ? offer / ask : 0;
    if (ratio < 0.5) {
      result.patience = round2(clamp(patience - 0.35, 0, 1));
      result.message = 'The seller is offended by an offer under half the ask.';
      if (result.patience <= 0.05) {
        result.walkedAway = true;
        result.status = 'walked-away';
        result.message += ' They walk away from the table.';
      }
      return result;
    }

    if (offer >= floor) {
      // Inside the acceptable zone: accept if close, else split the
      // remaining gap once and accept next time you meet it.
      var gap = ask - offer;
      if (gap <= Math.max(150, ask * 0.02) || round >= 4) {
        result.accepted = true;
        result.sellerAsk = offer;
        result.counter = offer;
        result.status = 'accepted';
        result.message = 'Deal. The seller shakes on your offer.';
        return result;
      }
      var split = Math.round(offer + gap * (0.35 + patience * 0.2));
      result.counter = clamp(split, floor, ask - 1);
      result.sellerAsk = result.counter;
      result.message = 'Close. The seller counters, splitting the difference.';
      result.patience = round2(clamp(patience - 0.06, 0, 1));
      return result;
    }

    // Below the floor: concede a shrinking slice of the ask-floor gap.
    var concession = (ask - floor) * (0.38 - patience * 0.14) *
      Math.pow(0.72, round - 1);
    var counter = Math.round(Math.max(floor, ask - Math.max(concession, ask * 0.008)));
    if (counter >= ask) counter = Math.max(floor, ask - 1);
    result.counter = counter;
    result.sellerAsk = counter;
    result.patience = round2(clamp(patience - 0.09, 0, 1));
    result.message = counter <= floor
      ? 'The seller is at their floor and will not move again.'
      : 'The seller comes down a little and waits.';
    if (result.patience <= 0.02 && offer < floor) {
      result.walkedAway = true;
      result.status = 'walked-away';
      result.message = 'Patience exhausted — the seller withdraws the cask.';
    }
    result.gapPct = round2((result.sellerAsk - offer) / Math.max(1, result.sellerAsk) * 100);
    return result;
  }

  /* ------------------------------------------------------------------ *
   * Rival IB bidding pressure. Each round a rival may table a bid
   * creeping toward (and occasionally past) the asking price. The
   * pressure score tells the UI how hot the cask is.
   * ------------------------------------------------------------------ */

  function rivalBid(listing, round, seedOrRng) {
    var rng = asRng(seedOrRng,
      E.hashString('rival:' + (listing.id || '') + ':' + (round || 0)));
    var ask = listing.askingPrice || askingPrice(listing, listing.market);
    var interest = clamp(listing.rivalInterest == null ? 0.4 : listing.rivalInterest, 0, 1);
    var r = Math.max(0, Math.floor(round || 0));
    var name = RIVAL_BOTTLERS[
      E.hashString(listing.id || listing.source || 'x') % RIVAL_BOTTLERS.length];
    // Probability a rival is at the table grows with rounds & interest.
    var presentChance = clamp(0.25 + interest * 0.6 + r * 0.09, 0, 0.97);
    var present = rng() < presentChance;
    var creep = 0.62 + interest * 0.22 + Math.min(0.3, r * 0.055) + rng() * 0.06;
    var bid = present ? Math.round(ask * clamp(creep, 0.5, 1.18)) : 0;
    var pressure = round2(clamp(
      interest * 0.55 + Math.min(0.35, r * 0.07) + (present ? bid / ask * 0.25 : 0), 0, 1));
    return {
      rivalName: name,
      present: present,
      bid: bid,
      bidPctOfAsk: ask ? round2(bid / ask * 100) : 0,
      pressure: pressure,
      round: r,
      willBuyAtAsk: present && bid >= ask * 0.98,
      message: !present
        ? 'No rival at the table this round.'
        : bid >= ask
          ? name + ' has bid at or above asking — move now or lose it.'
          : name + ' is circling at ' + Math.round(bid / ask * 100) + '% of asking.'
    };
  }

  /* ------------------------------------------------------------------ *
   * Deal scoring: is this cask worth it at this price?
   * ------------------------------------------------------------------ */

  function dealScore(listing, price, market) {
    var fair = fairValue(listing, market || listing.market);
    var p = price == null ? (listing.askingPrice || fair) : price;
    var valueRatio = p > 0 ? fair / p : 0; // >1 means under fair value
    var valueScore = clamp(50 + (valueRatio - 1) * 160, 0, 100);
    var qualityScore = clamp(listing.quality || 60, 0, 100);
    var profileScore = E.scoreProfile(listing.profile || {}, listing.quality);
    var ageScore = clamp(35 + (listing.ageYears || 0) * 2.2, 0, 100);
    var scarcity = clamp(40 +
      (/sherry|mizunara|port/i.test(listing.caskType || '') ? 22 : 0) +
      (listing.ageYears > 25 ? 20 : listing.ageYears > 18 ? 10 : 0) +
      (listing.rivalInterest || 0) * 18, 0, 100);
    var score = Math.round(clamp(
      valueScore * 0.42 + qualityScore * 0.24 + profileScore * 0.16 +
      ageScore * 0.08 + scarcity * 0.1, 0, 100));
    var grade = score >= 85 ? 'Exceptional deal'
      : score >= 72 ? 'Strong buy'
      : score >= 58 ? 'Fair price'
      : score >= 42 ? 'Overpriced'
      : 'Walk away';
    return {
      score: score,
      grade: grade,
      fairValue: fair,
      price: p,
      discountPct: round2((1 - p / Math.max(1, fair)) * 100),
      components: {
        value: Math.round(valueScore),
        quality: Math.round(qualityScore),
        profile: Math.round(profileScore),
        age: Math.round(ageScore),
        scarcity: Math.round(scarcity)
      }
    };
  }

  function profileSummary(listing) {
    var notes = E.tastingNotes(listing.profile || {});
    return {
      headline: notes.slice(0, 3).map(function (n) { return n.note; }).join(', '),
      notes: notes,
      score: E.scoreProfile(listing.profile || {}, listing.quality)
    };
  }

  // Convert a won listing into the shared owned-cask shape.
  function toOwnedCask(listing, pricePaid) {
    return {
      id: listing.id,
      source: listing.source,
      region: listing.region,
      caskType: listing.caskType,
      ageYears: listing.ageYears,
      volumeL: listing.volumeL,
      quality: listing.quality,
      profile: E.cloneProfile(listing.profile || {}),
      spiritAbv: listing.spiritAbv,
      costBasis: Math.round(pricePaid == null ? listing.askingPrice : pricePaid)
    };
  }

  var api = {
    generateListings: generateListings,
    noseSample: noseSample,
    negotiateStep: negotiateStep,
    rivalBid: rivalBid,
    askingPrice: askingPrice,
    dealScore: dealScore,
    fairValue: fairValue,
    sellerFloor: sellerFloor,
    sampleFee: sampleFee,
    fictionalDistilleries: fictionalDistilleries,
    profileSummary: profileSummary,
    toOwnedCask: toOwnedCask,
    RIVAL_BOTTLERS: RIVAL_BOTTLERS.slice(),
    SELLER_TYPES: SELLER_TYPES.map(function (s) { return s.label; })
  };

  /* ------------------------------------------------------------------ *
   * UI
   * ------------------------------------------------------------------ */

  function mount(el, ctx) {
    var market = (ctx.state && ctx.state.market) || { hype: 1, sherryShortage: 0.3 };
    var seed = Math.floor(ctx.rng() * 1e9) + 1;
    var listings = generateListings(seed, 12, market, ctx.state.year);
    var selected = listings[0] || null;
    var nego = null;      // negotiation state for the selected listing
    var lastNose = null;
    var lastRival = null;
    var destroyed = false;

    el.innerHTML =
      '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">' +
        '<strong>Market board</strong>' +
        '<span style="color:var(--mut)">hype ×' + (market.hype || 1).toFixed(2) +
        ' · sherry shortage ' + Math.round((market.sherryShortage || 0) * 100) + '%</span>' +
        '<button data-act="refresh">↻ New listings</button>' +
        '<select data-role="region"><option value="">All regions</option>' +
        Object.keys(E.REGIONS).map(function (r) {
          return '<option>' + esc(r) + '</option>';
        }).join('') + '</select>' +
        '<label>Sort <select data-role="sort">' +
          '<option value="price">price ↑</option><option value="age">age ↓</option>' +
          '<option value="quality">quality ↓</option><option value="deal">deal score ↓</option>' +
        '</select></label>' +
      '</div>' +
      '<div data-role="board" style="overflow-x:auto;margin-top:10px"></div>' +
      '<div data-role="detail" style="margin-top:14px"></div>';

    var boardEl = el.querySelector('[data-role="board"]');
    var detailEl = el.querySelector('[data-role="detail"]');
    var regionSel = el.querySelector('[data-role="region"]');
    var sortSel = el.querySelector('[data-role="sort"]');

    function visibleListings() {
      var rows = listings.filter(function (l) {
        return !regionSel.value || l.region === regionSel.value;
      });
      var key = sortSel.value;
      rows.sort(function (a, b) {
        if (key === 'age') return b.ageYears - a.ageYears;
        if (key === 'quality') return b.quality - a.quality;
        if (key === 'deal') {
          return dealScore(b, b.askingPrice, market).score -
                 dealScore(a, a.askingPrice, market).score;
        }
        return a.askingPrice - b.askingPrice;
      });
      return rows;
    }

    function renderBoard() {
      var rows = visibleListings();
      if (!rows.length) {
        boardEl.innerHTML = '<p style="color:var(--mut)">No casks match that region today.</p>';
        return;
      }
      boardEl.innerHTML =
        '<table style="width:100%"><thead><tr><th>Distillery (fictional)</th><th>Region</th>' +
        '<th>Age</th><th>Cask</th><th>Vol</th><th>ABV</th><th>Asking</th><th>Deal</th>' +
        '<th>Rival heat</th><th></th></tr></thead><tbody>' +
        rows.map(function (l) {
          var deal = dealScore(l, l.askingPrice, market);
          var heat = Math.round((l.rivalInterest || 0) * 100);
          var gone = l.status !== 'listed' && l.status !== 'negotiating';
          return '<tr' + (selected && selected.id === l.id
            ? ' style="background:rgba(232,163,61,.12)"' : '') + '>' +
            '<td><strong>' + esc(l.source) + '</strong><br><small style="color:var(--mut)">' +
              esc(l.character) + '</small></td>' +
            '<td>' + esc(l.region) + '</td><td>' + l.ageYears + 'y</td>' +
            '<td>' + esc(l.caskType) + '</td><td>' + l.volumeL + 'L</td>' +
            '<td>' + l.spiritAbv.toFixed(1) + '%</td>' +
            '<td>' + ctx.money(l.sellerAsk || l.askingPrice) + '</td>' +
            '<td title="' + esc(deal.grade) + '">' + deal.score + '</td>' +
            '<td><div style="background:#120b05;border:1px solid var(--line);' +
              'border-radius:6px;width:70px;height:10px">' +
              '<div style="height:100%;border-radius:6px;width:' + heat + '%;' +
              'background:' + (heat > 65 ? 'var(--bad)' : 'var(--acc)') + '"></div></div></td>' +
            '<td>' + (gone ? esc(l.status)
              : '<button data-pick="' + esc(l.id) + '">Inspect</button>') + '</td></tr>';
        }).join('') + '</tbody></table>';
      boardEl.querySelectorAll('[data-pick]').forEach(function (b) {
        b.addEventListener('click', function () {
          selected = listings.filter(function (l) {
            return l.id === b.getAttribute('data-pick');
          })[0] || selected;
          nego = null; lastNose = null; lastRival = null;
          renderBoard(); renderDetail();
        });
      });
    }

    function pressureCanvas() {
      return '<canvas data-role="pressure" width="520" height="54" ' +
        'style="width:100%;max-width:520px"></canvas>';
    }

    function drawPressure() {
      var cv = detailEl.querySelector('[data-role="pressure"]');
      if (!cv || !selected) return;
      var g = cv.getContext('2d');
      var pressure = lastRival ? lastRival.pressure : (selected.rivalInterest || 0);
      g.clearRect(0, 0, cv.width, cv.height);
      g.fillStyle = '#f7ead2'; g.font = '13px Georgia';
      g.fillText('Rival pressure', 4, 16);
      g.strokeStyle = '#5a3d1e'; g.strokeRect(4, 24, cv.width - 8, 16);
      var grad = g.createLinearGradient(0, 0, cv.width, 0);
      grad.addColorStop(0, '#57e6a3'); grad.addColorStop(0.6, '#e8a33d');
      grad.addColorStop(1, '#ff8a7a');
      g.fillStyle = grad;
      g.fillRect(5, 25, (cv.width - 10) * clamp(pressure, 0, 1), 14);
      g.fillStyle = '#c9ab7c';
      g.fillText(lastRival ? lastRival.message
        : 'Negotiate a round and rivals may appear.', 4, 52);
    }

    function renderDetail() {
      if (!selected) {
        detailEl.innerHTML = '<p style="color:var(--mut)">Pick a cask to inspect.</p>';
        return;
      }
      var l = selected;
      var ask = (nego && nego.sellerAsk) || l.sellerAsk || l.askingPrice;
      var deal = dealScore(l, ask, market);
      var summary = profileSummary(l);
      var offerPct = nego && nego.lastOfferPct ? nego.lastOfferPct : 82;
      detailEl.innerHTML =
        '<h3 style="margin:0 0 4px">' + esc(l.source) + ' ' + l.ageYears +
          ' Year Old — ' + esc(l.caskType) + '</h3>' +
        '<p style="color:var(--mut);margin:0 0 8px">' + esc(l.provenance) +
          ' Seller: ' + esc(l.seller) + '. Distilled ' + l.distilledYear +
          ' · ' + l.volumeL + 'L at ' + l.spiritAbv.toFixed(1) + '% ABV.</p>' +
        '<p>Asking <strong>' + ctx.money(ask) + '</strong> · fair value ≈ ' +
          ctx.money(deal.fairValue) + ' · deal score <strong>' + deal.score +
          '</strong> (' + esc(deal.grade) + ') · headline notes: ' +
          esc(summary.headline || '—') + '</p>' +
        pressureCanvas() +
        '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px">' +
          '<button data-act="nose">👃 Nose a sample (' + ctx.money(sampleFee(l)) + ')</button>' +
          '<label>Offer <input data-role="offerPct" type="range" min="45" max="105" ' +
            'value="' + offerPct + '" style="vertical-align:middle"> ' +
            '<span data-role="offerLabel"></span></label>' +
          '<button data-act="offer">Make offer</button>' +
          '<button data-act="buy">Buy at ' + ctx.money(ask) + '</button>' +
          '<button data-act="walk">Walk away</button>' +
        '</div>' +
        '<div data-role="noseOut" style="margin-top:8px"></div>' +
        '<div data-role="negoOut" style="margin-top:8px;color:var(--mut)"></div>';

      var pctInput = detailEl.querySelector('[data-role="offerPct"]');
      var pctLabel = detailEl.querySelector('[data-role="offerLabel"]');
      function syncOffer() {
        var pct = Number(pctInput.value);
        pctLabel.textContent = pct + '% = ' + ctx.money(Math.round(ask * pct / 100));
      }
      pctInput.addEventListener('input', syncOffer);
      syncOffer();
      drawPressure();
      if (lastNose) showNose(lastNose);
      if (nego && nego.message) {
        detailEl.querySelector('[data-role="negoOut"]').textContent = nego.message;
      }

      detailEl.querySelector('[data-act="nose"]').addEventListener('click', function () {
        var fee = sampleFee(l);
        if (!ctx.spend(fee, 'Sample: ' + l.source + ' ' + l.ageYears + 'y')) return;
        lastNose = noseSample(l);
        l.nosed = true;
        ctx.log('👃 Nosed ' + l.source + ' ' + l.ageYears + 'y — quality likely ' +
          lastNose.qualityRange[0] + '–' + lastNose.qualityRange[1] + '.');
        showNose(lastNose);
        ctx.save();
      });

      detailEl.querySelector('[data-act="offer"]').addEventListener('click', function () {
        var pct = Number(pctInput.value);
        var offer = Math.round(ask * pct / 100);
        var step = negotiateStep(l, offer, nego || {});
        step.lastOfferPct = pct;
        nego = step;
        l.rounds = step.round;
        l.sellerAsk = step.sellerAsk;
        l.status = step.status === 'accepted' ? 'agreed'
          : step.walkedAway ? 'withdrawn' : 'negotiating';
        lastRival = rivalBid(l, step.round, ctx.rng);
        var msg = 'Round ' + step.round + ': you offered ' + ctx.money(offer) +
          '. ' + step.message +
          (step.counter && !step.accepted
            ? ' Counter: ' + ctx.money(step.counter) + '.' : '') +
          ' ' + lastRival.message;
        nego.message = msg;
        ctx.log('🤝 ' + l.source + ' — ' + msg);
        if (lastRival.willBuyAtAsk && !step.accepted && ctx.rng() < 0.35) {
          l.status = 'sold-to-rival';
          nego.message = msg + ' ' + lastRival.rivalName +
            ' bought it while you haggled!';
          ctx.log('💨 ' + l.source + ' ' + l.ageYears + 'y sold to ' +
            lastRival.rivalName + '.');
        }
        renderBoard(); renderDetail();
      });

      detailEl.querySelector('[data-act="buy"]').addEventListener('click', function () {
        buySelected(ask);
      });

      detailEl.querySelector('[data-act="walk"]').addEventListener('click', function () {
        ctx.log('🚶 Walked away from ' + l.source + ' ' + l.ageYears + 'y.');
        nego = null; lastRival = null;
        renderDetail();
      });
    }

    function showNose(nose) {
      var out = detailEl.querySelector('[data-role="noseOut"]');
      if (!out) return;
      out.innerHTML =
        '<div style="border:1px solid var(--line);border-radius:10px;padding:10px">' +
        '<strong>Sample notes</strong> (confidence ' +
        Math.round(nose.confidence * 100) + '%, quality likely ' +
        nose.qualityRange[0] + '–' + nose.qualityRange[1] + ')<br>' +
        nose.notes.map(function (n) {
          return esc(n.note) + ' <small style="color:var(--mut)">(' +
            esc(n.clarity) + ')</small>';
        }).join(' · ') +
        (nose.faults.length
          ? '<br><span style="color:var(--bad)">⚠️ ' +
            nose.faults.map(esc).join('; ') + '</span>' : '') +
        '<br><em>' + esc(nose.verdict) + '</em></div>';
    }

    function buySelected(price) {
      var l = selected;
      if (!l || (l.status !== 'listed' && l.status !== 'negotiating' &&
                 l.status !== 'agreed')) return;
      if (!ctx.spend(price, 'Cask: ' + l.source + ' ' + l.ageYears + 'y ' + l.caskType)) {
        return;
      }
      var cask = toOwnedCask(l, price);
      ctx.state.casks.push(cask);
      l.status = 'bought';
      var deal = dealScore(l, price, market);
      ctx.log('🛢️ Bought ' + l.source + ' ' + l.ageYears + 'y (' + l.caskType +
        ', ' + l.volumeL + 'L) for ' + ctx.money(price) +
        ' — deal score ' + deal.score + '.');
      if (deal.score >= 80) ctx.addReputation(0.6, 'shrewd cask purchase');
      nego = null;
      ctx.save();
      renderBoard(); renderDetail();
    }

    el.querySelector('[data-act="refresh"]').addEventListener('click', function () {
      seed = Math.floor(ctx.rng() * 1e9) + 1;
      listings = generateListings(seed, 12, ctx.state.market, ctx.state.year);
      selected = listings[0] || null;
      nego = null; lastNose = null; lastRival = null;
      ctx.log('📋 Fresh cask listings on the board (' + listings.length + ').');
      renderBoard(); renderDetail();
    });
    regionSel.addEventListener('change', renderBoard);
    sortSel.addEventListener('change', renderBoard);

    renderBoard();
    renderDetail();

    return function cleanup() {
      if (destroyed) return;
      destroyed = true;
      el.innerHTML = '';
    };
  }

  var MOD = {
    id: 'cask-hunting',
    title: 'Cask Hunting',
    icon: '🛢️',
    group: 'IB Brand',
    desc: 'Hunt mature casks from fictional distilleries: nose samples, ' +
      'negotiate against hidden floors, and beat rival bottlers to the deal.',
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
