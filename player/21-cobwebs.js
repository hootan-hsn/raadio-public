  /* ---------------- Cobwebs: the installed app, left alone for a week ----------------
     Installed (opened as an app, not in a browser tab) and not listened to for 7 days or
     more: spiders have moved in. Orb webs are strung across the gaps of the radio itself,
     tied to the real edges: from the display down to the wave panel on both sides, and
     from the wave panel down between the buttons, with a cobweb in the top corner. Each is
     built like a real one: a frame, spokes out of a hub, one capture spiral wound outwards,
     sagging a little, catching the light. A light breeze sways them, and dust and a seed or
     two drift through. Listening clears them a strand at a time (the outer turns first),
     gone after about ten minutes of music. ?webs=0.9 shows them in any browser. */
  (function cobwebs() {
    var DAY = 86400000, AWAY = 7 * DAY, CLEAR_S = 600;
    var KEY = "raadio.webs", LAST = "raadio.last-listen", FIRST = "raadio.first-open";
    var app = false;
    try { app = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true; } catch (e) { /* ignore */ }
    var forced = parseFloat(new URLSearchParams(location.search).get("webs"));
    var now = Date.now(), amount = parseFloat(store.get(KEY, 0)) || 0;
    if (app && !store.get(FIRST, 0)) store.set(FIRST, now);
    var last = store.get(LAST, 0) || store.get(FIRST, 0);
    var SPIDERS = "raadio.spiders", spiders = parseInt(store.get(SPIDERS, 0), 10) || 0;
    if (app && last && now - last >= AWAY) {
      // a week away: the webs are up; every further week another spider moves in (up to five)
      amount = 1;
      spiders = Math.max(spiders, Math.min(5, 1 + Math.floor((now - last - AWAY) / AWAY)));
      store.set(KEY, amount); store.set(SPIDERS, spiders);
    }
    if (!isNaN(forced)) { amount = Math.max(0, Math.min(1, forced)); spiders = Math.max(1, Math.min(5, parseInt(new URLSearchParams(location.search).get("spiders"), 10) || 1)); }
    function noteListening() { if (engine.isOn()) store.set(LAST, Date.now()); }
    if (amount <= 0.001) {
      setInterval(noteListening, 30000);
      engine.on("state", noteListening);
      return;
    }
    var card = document.querySelector(".face--front");
    var layer = document.createElement("div");
    layer.className = "webs";
    layer.setAttribute("aria-hidden", "true");
    card.appendChild(layer);
    var calm = perf.reducedMotion;

    function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
    function f(n) { return n.toFixed(1); }
    // where a ray from the hub leaves the frame
    function hit(h, a, poly) {
      var dx = Math.cos(a), dy = Math.sin(a), best = null;
      for (var i = 0; i < poly.length; i++) {
        var p = poly[i], q = poly[(i + 1) % poly.length];
        var ex = q[0] - p[0], ey = q[1] - p[1], den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        var t = ((p[0] - h[0]) * ey - (p[1] - h[1]) * ex) / den, u = ((p[0] - h[0]) * dy - (p[1] - h[1]) * dx) / den;
        if (t > 0 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
      }
      return best;
    }
    // one orb web inside a frame (points around it, in card pixels). Every thread has a
    // "t": it's there while the webs are thicker than t (spiral: outer turns go first).
    function orb(poly, seed, opts) {
      var R = rng(seed), out = [], dew = [];
      var cx = 0, cy = 0;
      poly.forEach(function (p) { cx += p[0]; cy += p[1]; });
      cx /= poly.length; cy /= poly.length;
      var hub = [cx + (R() - 0.5) * 8, cy - 3 - R() * 5];                  // a real hub sits a little high
      // the frame floats inside the gap, a little in from where it's tied; each corner hangs
      // from one or two mooring lines out to the radio's edges (anchors)
      var anchors = poly;
      poly = anchors.map(function (p) {
        var k = 0.16 + R() * 0.12;
        return [p[0] + (hub[0] - p[0]) * k + (R() - 0.5) * 4, p[1] + (hub[1] - p[1]) * k + (R() - 0.5) * 4];
      });
      poly.forEach(function (p, i) {
        var q = anchors[i];
        out.push({ d: "M" + f(p[0]) + " " + f(p[1]) + "L" + f(q[0]) + " " + f(q[1]), t: 0.02 + R() * 0.03, k: "moor" });
        if (R() < 0.55) {                                                 // a second line, splayed: a "Y"
          var nb = anchors[(i + 1) % anchors.length], u = 0.12 + R() * 0.16;
          var q2 = [q[0] + (nb[0] - q[0]) * u, q[1] + (nb[1] - q[1]) * u];
          out.push({ d: "M" + f(p[0]) + " " + f(p[1]) + "L" + f(q2[0]) + " " + f(q2[1]), t: 0.03 + R() * 0.05, k: "moor" });
        }
      });
      for (var i = 0; i < poly.length; i++) {
        var a = poly[i], b = poly[(i + 1) % poly.length];
        var mx = (a[0] + b[0]) / 2 + (hub[0] - (a[0] + b[0]) / 2) * (0.08 + R() * 0.08), my = (a[1] + b[1]) / 2 + (hub[1] - (a[1] + b[1]) / 2) * (0.08 + R() * 0.08) + 1.2;
        out.push({ d: "M" + f(a[0]) + " " + f(a[1]) + "Q" + f(mx) + " " + f(my) + " " + f(b[0]) + " " + f(b[1]), t: 0.02 + R() * 0.04, k: "frame" });
      }
      // spokes
      var n = opts.spokes, ang = [], len = [];
      for (var j = 0; j < n; j++) {
        var a2 = (j + (R() - 0.5) * 0.35) / n * Math.PI * 2;
        var L = hit(hub, a2, poly);
        if (!L || L < 6) continue;
        ang.push(a2); len.push(L * 0.985);
      }
      n = ang.length;
      if (n < 5) return { paths: [], dew: [] };
      ang.forEach(function (a3, k) {
        out.push({ d: "M" + f(hub[0]) + " " + f(hub[1]) + "L" + f(hub[0] + Math.cos(a3) * len[k]) + " " + f(hub[1] + Math.sin(a3) * len[k]), t: 0.04 + R() * 0.08, k: "spoke" });
      });
      // the hub: a few tight irregular loops
      var hubPath = "";
      for (var hl = 1; hl <= 3; hl++) {
        var hr = 1.4 * hl + R() * 0.8;
        for (var hk = 0; hk < n; hk++) {
          var aa = ang[hk], ab = ang[(hk + 1) % n];
          hubPath += (hk ? "L" : "M") + f(hub[0] + Math.cos(aa) * hr) + " " + f(hub[1] + Math.sin(aa) * hr);
          if (hk === n - 1) hubPath += "L" + f(hub[0] + Math.cos(ab) * hr) + " " + f(hub[1] + Math.sin(ab) * hr);
        }
      }
      out.push({ d: hubPath, t: 0.03, k: "hub" });
      // the capture spiral: wound outwards from a free zone round the hub, spoke to spoke,
      // at an even spacing; where a turn would cross the frame it stops (as real ones do)
      var free = Math.max(5, Math.min.apply(null, len) * 0.18), gap = opts.gap, maxL = Math.max.apply(null, len);
      var turn = 0, r = free, k2 = 0, prev = null;
      while (turn < 60) {
        var i2 = k2 % n, rr = r + (R() - 0.5) * gap * 0.4;
        var limit = len[i2] * (0.74 + ((i2 * 7919) % 13) / 100);
        var pt = rr < limit ? [hub[0] + Math.cos(ang[i2]) * rr, hub[1] + Math.sin(ang[i2]) * rr, rr] : null;
        if (prev && pt && R() > 0.05) {                                     // (now and then a strand is broken)
          // a little slack: the middle hangs towards the hub and down
          var mx2 = (prev[0] + pt[0]) / 2, my2 = (prev[1] + pt[1]) / 2;
          mx2 += (hub[0] - mx2) * 0.07; my2 += (hub[1] - my2) * 0.07 + 0.6;
          var outer = Math.max(prev[2], pt[2]) / maxL;
          out.push({ d: "M" + f(prev[0]) + " " + f(prev[1]) + "Q" + f(mx2) + " " + f(my2) + " " + f(pt[0]) + " " + f(pt[1]),
                     t: 0.1 + 0.85 * outer * (0.75 + R() * 0.25), k: "spiral" });
          if (R() < 0.07) dew.push({ x: mx2, y: my2, r: 0.6 + R() * 0.7, t: 0.1 + 0.85 * outer });
        }
        prev = pt;
        k2++;
        r += gap / n;
        if (k2 % n === 0) { turn++; if (r > maxL) break; }
      }
      // a torn spoke, hanging loose
      if (opts.loose) {
        var ka = Math.floor(R() * n), lx = hub[0] + Math.cos(ang[ka]) * len[ka] * 0.6, ly = hub[1] + Math.sin(ang[ka]) * len[ka] * 0.6;
        out.push({ d: "M" + f(lx) + " " + f(ly) + "q" + f(4 + R() * 6) + " " + f(10 + R() * 8) + " " + f(-2 + R() * 4) + " " + f(18 + R() * 14), t: 0.5 + R() * 0.3, k: "loose" });
      }
      return { paths: out, dew: dew, hub: hub };
    }
    // the frames, from where things actually are on the radio
    function frames() {
      var c = card.getBoundingClientRect();
      function rel(el) {
        if (!el || el.hidden || !el.offsetWidth) return null;
        var r = el.getBoundingClientRect();
        return { l: r.left - c.left, t: r.top - c.top, r: r.right - c.left, b: r.bottom - c.top, w: r.width, h: r.height, cx: r.left - c.left + r.width / 2, cy: r.top - c.top + r.height / 2 };
      }
      var plate = rel(card.querySelector(".plate")), wave = rel(card.querySelector(".wave"));
      var skip = rel($("skip-btn")), play = rel($("play-btn")), save = rel($("save-btn"));
      var W = c.width, out = [];
      if (plate && wave && wave.t - plate.b > 24) {
        // from the display's lower corners down to the wave panel, both sides of the title
        var wl = Math.min(110, W * 0.3), wr = Math.min(86, W * 0.24);
        out.push({ id: "pl", poly: [[plate.l + 8, plate.b - 2], [plate.l + wl, plate.b - 1], [wave.l + wl * 0.7, wave.t + 1], [wave.l + 6, wave.t + 2]], spokes: 19, gap: 5.6, loose: true, spider: false });
        out.push({ id: "pr", poly: [[plate.r - wr, plate.b - 1], [plate.r - 8, plate.b - 2], [wave.r - 6, wave.t + 2], [wave.r - wr * 0.75, wave.t + 1]], spokes: 17, gap: 5.4, loose: false, spider: true });
      }
      // under the wave panel, between the buttons
      function between(a, b, id) {
        if (!a || !b || !wave) return;
        var ra = a.w / 2, rb = b.w / 2, gx = (a.r + b.l) / 2;
        function on(btn, rad, deg) { var t = deg * Math.PI / 180; return [btn.cx + Math.cos(t) * rad * 0.98, btn.cy + Math.sin(t) * rad * 0.98]; }
        var top = wave.b + 1;
        if (a.t - top > 30) return;
        out.push({ id: id, poly: [[gx - 18, top], [gx + 18, top], on(b, rb, b.cx > gx ? -150 : -30), on(b, rb, b.cx > gx ? 160 : 20), on(a, ra, a.cx < gx ? 25 : 155), on(a, ra, a.cx < gx ? -35 : -145)],
                   spokes: 15, gap: 5, loose: false, spider: false });
      }
      between(skip, play, "bl");
      between(play, save, "br");
      // a small one in the top corner of the radio
      out.push({ id: "tl", poly: [[5, 5], [Math.min(92, W * 0.24), 4], [6, 74]], spokes: 13, gap: 5.2, loose: true, spider: false });
      return out;
    }
    var SPIDER = '<g class="web-spider-legs">' +
      '<path d="M-2.2 -1.6 L-6 -5.2 L-9 -3.6 M-2.6 -0.4 L-7.2 -2.2 L-10.2 0.2 M-2.4 0.8 L-6.6 2.6 L-8.8 6.4 M-1.8 1.8 L-4.2 5.6 L-5.2 9.4"/>' +
      '<path d="M2.2 -1.6 L6 -5.2 L9 -3.6 M2.6 -0.4 L7.2 -2.2 L10.2 0.2 M2.4 0.8 L6.6 2.6 L8.8 6.4 M1.8 1.8 L4.2 5.6 L5.2 9.4"/></g>' +
      '<ellipse class="web-spider-abdomen" cx="0" cy="4.2" rx="2.9" ry="3.6"/><ellipse cx="0" cy="-0.6" rx="2.1" ry="2.3"/>' +
      '<path class="web-spider-mark" d="M0 2.2 V6.6 M-1.2 3.6 H1.2"/>';
    var built = false, parts = [];
    function build() {
      var W = card.offsetWidth, H = card.offsetHeight;
      if (!W || !H) return;
      var svg = '<svg class="webs-svg" viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '"><defs>' +
        // light travelling over the strands
        '<linearGradient id="web-sheen" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="' + W + '" y2="' + H * 0.4 + '">' +
        '<stop offset="0" class="web-c"/><stop offset="0.42" class="web-c"/><stop offset="0.5" class="web-hi"/><stop offset="0.58" class="web-c"/><stop offset="1" class="web-c"/>' +
        (calm ? "" : '<animate attributeName="x1" values="' + (-W) + ";" + W + '" dur="9s" repeatCount="indefinite"/><animate attributeName="x2" values="0;' + 2 * W + '" dur="9s" repeatCount="indefinite"/>') +
        "</linearGradient></defs>";
      // where the spiders go, in the order they move in: the first hangs on a thread from the
      // left web, the next sit in the middle of other webs or hang from them
      var PLACES = [["pl", "hang"], ["pr", "sit"], ["tl", "hang"], ["bl", "sit"], ["br", "hang"]];
      var homes = {};
      PLACES.slice(0, spiders).forEach(function (pl, k) { homes[pl[0]] = { how: pl[1], t: (0.25 + 0.55 * (spiders - 1 - k) / Math.max(1, spiders - 1)).toFixed(3) }; });
      var DR = rng(4242), dust = "";
      frames().forEach(function (fr, n) {
        var w = orb(fr.poly, 101 + n * 977, fr);
        if (!w.paths.length) return;
        var hub = w.hub, home = homes[fr.id];
        svg += '<g class="web-sway" style="transform-origin:' + f(hub[0]) + "px " + f(hub[1]) + "px;animation-duration:" + (5.5 + n * 0.9).toFixed(1) + "s;animation-delay:-" + (n * 1.3).toFixed(1) + 's">';
        w.paths.forEach(function (p) { svg += '<path class="web-' + p.k + '" data-t="' + p.t.toFixed(3) + '" d="' + p.d + '"/>'; });
        w.dew.forEach(function (d) { svg += '<circle class="web-dew" data-t="' + d.t.toFixed(3) + '" cx="' + f(d.x) + '" cy="' + f(d.y) + '" r="' + d.r.toFixed(2) + '"/>'; });
        if (home && home.how === "sit") {
          svg += '<g class="web-spider" data-t="' + home.t + '" transform="translate(' + f(hub[0]) + " " + f(hub[1] + 1) + ') rotate(' + (165 + n * 9) + ')">' + SPIDER + "</g>";
        }
        svg += "</g>";
        if (home && home.how === "hang") {
          // on its own thread from the bottom of the web, turning slowly in the breeze
          var tx = hub[0] + (fr.id === "pl" ? -6 : 4), ty = hub[1] + 6, drop = 34 + (n % 3) * 10;
          svg += '<g class="web-spider web-hanging" data-t="' + home.t + '" style="transform-origin:' + f(tx) + "px " + f(ty) + "px;animation-duration:" + (4.6 + n * 0.7).toFixed(1) + 's">' +
            '<path class="web-silk" d="M' + f(tx) + " " + f(ty) + "L" + f(tx) + " " + f(ty + drop) + '"/>' +
            '<g transform="translate(' + f(tx) + " " + f(ty + drop + 4) + ')">' + SPIDER + "</g></g>";
        }
      });
      // dust settled on the radio: more on the top edges, specks and the odd bit of lint
      ["nameplate", "plate", "wave", "skip-btn", "play-btn", "save-btn", "song-card"].forEach(function (key, ki) {
        var el = key.indexOf("-btn") > 0 ? $(key) : card.querySelector("." + key + ", #" + key);
        if (!el || el.hidden || !el.offsetWidth) return;
        var c = card.getBoundingClientRect(), r = el.getBoundingClientRect();
        var n = Math.round(Math.min(40, r.width * r.height / 1400)) + 4;
        for (var d = 0; d < n; d++) {
          var x = r.left - c.left + DR() * r.width, y = r.top - c.top + Math.pow(DR(), 1.8) * r.height;   // settles near the top
          if (key.indexOf("-btn") > 0) { var a = DR() * Math.PI * 2, rr = Math.sqrt(DR()) * r.width / 2 * 0.9; x = r.left - c.left + r.width / 2 + Math.cos(a) * rr; y = r.top - c.top + r.height / 2 + Math.sin(a) * rr * 0.9 - 2; }
          var t = (0.08 + DR() * 0.85).toFixed(3);
          if (DR() < 0.07) {
            var L = 3 + DR() * 5, ang = DR() * 6.28;
            dust += '<path class="web-lint" data-t="' + t + '" d="M' + f(x) + " " + f(y) + "q" + f(Math.cos(ang) * L / 2 + 1.5) + " " + f(Math.sin(ang) * L / 2 - 1) + " " + f(Math.cos(ang) * L) + " " + f(Math.sin(ang) * L) + '"/>';
          } else {
            dust += '<circle class="web-speck" data-t="' + t + '" cx="' + f(x) + '" cy="' + f(y) + '" r="' + (0.35 + DR() * DR() * 1.1).toFixed(2) + '" style="opacity:' + (0.25 + DR() * 0.45).toFixed(2) + '"/>';
          }
        }
      });
      svg = svg.replace("</defs>", "</defs><g class=\"web-dust\">" + dust + "</g>");
      svg += "</svg>";
      // the breeze: dust and a seed drifting across between the webs
      var drift = "";
      if (!calm) for (var m = 0; m < 7; m++) {
        var y = 8 + (m * 37 % 84), dur = 11 + (m * 5) % 9;
        drift += '<i class="web-mote' + (m % 3 === 0 ? " web-mote--seed" : "") + '" data-t="' + (0.15 + m * 0.09).toFixed(2) + '" style="top:' + y + "%;animation-duration:" + dur + "s;animation-delay:-" + (m * 2.7).toFixed(1) + 's"></i>';
      }
      layer.innerHTML = svg + drift;
      parts = Array.prototype.slice.call(layer.querySelectorAll("[data-t]"));
      built = true;
      show();
    }
    function show() {
      parts.forEach(function (el) { el.classList.toggle("is-gone", amount <= parseFloat(el.getAttribute("data-t"))); });
      layer.classList.toggle("is-clear", amount <= 0.001);
    }
    // laid out (and re-laid out when the radio changes size)
    setTimeout(build, 700);
    var rt = 0;
    window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(build, 400); });
    var lastTick = Date.now(), saved = 0;
    var timer = setInterval(function () {
      var t = Date.now(), dt = (t - lastTick) / 1000;
      lastTick = t;
      if (!engine.isOn() || document.hidden) return;
      store.set(LAST, t);
      amount = Math.max(0, amount - Math.min(dt, 5) / CLEAR_S);
      if (built) show();
      if (t - saved > 15000 || amount <= 0) { saved = t; if (isNaN(forced)) store.set(KEY, amount); }
      if (amount <= 0) {
        clearInterval(timer);
        if (isNaN(forced)) store.set(SPIDERS, 0);
        setTimeout(function () { layer.remove(); }, 4000);
      }
    }, 1000);
  })();

  // The 3D glass, background and keys are decoration (three.js, ~170 KB). A slow or metered
  // line (Save-Data on, or the browser's estimate is 3G or slower) does without them, and
  // they never download while the music is starting: on a slow line (from Iran, say) they
  // used to compete with the stream's first seconds. They follow 4 s after it's on air.
  function decorAllowed() {
    var c = navigator.connection;
    return !(c && (c.saveData || /(^|-)(2g|3g)$/.test(c.effectiveType || "")));
  }
  function afterStart(fn) {
    if (state !== "connecting") { fn(); return; }
    var done = false;
    engine.on("state", function (st) { if (!done && st === "live") { done = true; setTimeout(fn, 4000); } });
  }
  onIdle(function () {
    perf.probe();
    if (!decorAllowed()) return;
    afterStart(function () { ambient.load(); glass.init(); keys3d.init(); });
  });
  // Curators: load the 3D library and draw the charts in the background, so the
  // studio opens with everything already there
  if (session) setTimeout(function () { onIdle(function () { curator.prewarm(); }); }, 1500);
