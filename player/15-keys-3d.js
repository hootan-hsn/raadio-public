  /* ---------------- The three keys, as real keycaps (Three.js) ----------------
     Round calculator-style keycaps: a soft dome-edged cap with a visible side wall, lit from
     the card's top-left light, sitting in the card. Each one is drawn by one small shared
     WebGL renderer and copied into a canvas inside its button, and only redrawn when
     something changes (a press, playing / not playing, light / dark), so it costs nothing
     while you just listen. Pressing sinks the cap into the card (the wall disappears
     into it) and the icon, the dirt and the scratches go down with it. Until the 3D library
     loads, and in the lighter mode, the same keycap is drawn in CSS. */
  var keys3d = (function () {
    var PHI = 68 * Math.PI / 180;        // how steeply we look down at the keys
    var CAP_H = 0.6, TRAVEL = 0.6;       // wall height and press depth, in key radii
    var keys = [], THREE = null, renderer = null, scene = null, cam = null, mesh = null, mat = null, ok = false;
    var lightK = null, lightFill = null, hemi = null, clip = null;
    var HEMI_L = 1.92, KEY_L = 1.92, HEMI_D = 1.39, KEY_D = 1.39;     // tuned so the top shows exactly --key-top

    function capGeometry() {
      // profile from the middle of the top, out over a rounded edge and down the wall
      var pts = [], e = 0.2, i;
      pts.push(new THREE.Vector2(0, CAP_H - 0.025));                       // a hair of dish in the top
      pts.push(new THREE.Vector2(0.55, CAP_H - 0.012));
      for (i = 0; i <= 8; i++) {                                           // the rounded top edge
        var a = (i / 8) * Math.PI / 2;
        pts.push(new THREE.Vector2(1 - e + Math.sin(a) * e, CAP_H - e + Math.cos(a) * e));
      }
      pts.push(new THREE.Vector2(1.0, 0.0));
      pts.push(new THREE.Vector2(1.03, -0.6));                             // (hidden in the card)
      return new THREE.LatheGeometry(pts.reverse(), 72);                 // bottom to top: faces point out
    }
    function color(name, fb) {
      var v = getComputedStyle(document.body).getPropertyValue(name).trim();
      return /^#[0-9a-f]{6}$/i.test(v) ? v : fb;
    }
    function setup() {
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "low-power" });
      } catch (e) { return false; }
      renderer.setClearColor(0x000000, 0);
      renderer.localClippingEnabled = true;
      if ("outputColorSpace" in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
      scene = new THREE.Scene();
      clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);               // the card's surface
      mat = new THREE.MeshStandardMaterial({ color: 0xf2efea, roughness: 0.62, metalness: 0.0, clippingPlanes: [clip] });
      mesh = new THREE.Mesh(capGeometry(), mat);
      scene.add(mesh);
      // neutral white light (the cap keeps exactly its colour on top), mostly from above and
      // the left, so the rounded edge and the wall facing us fall into soft shade and read
      // as an edge, the way the dark keys do
      hemi = new THREE.HemisphereLight(0xffffff, 0x8f8676, 1.5);
      lightK = new THREE.DirectionalLight(0xffffff, 1.5);
      // the card's one light, as the glass has it: from the top left of the screen, a little
      // in front (world: x = right, y = out of the card, -z = up the screen)
      lightK.position.set(-2.5, 2.9, -3.25);
      lightFill = new THREE.DirectionalLight(0xffffff, 0.12);
      lightFill.position.set(2.5, 2.0, 1.0);
      scene.add(hemi, lightK, lightFill);
      cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
      var d = 6;
      cam.position.set(0, CAP_H + Math.sin(PHI) * d, Math.cos(PHI) * d);
      cam.up.set(0, 1, 0);
      cam.lookAt(0, CAP_H, 0);
      return true;
    }

    // Where the canvas sits around the button (the button is the top of the cap)
    // room around the cap for its soft shadow (too little and the shadow was cut off flat)
    var M = { side: 0.55, top: 0.2, bottom: 1.0 };
    function frame(k) {
      var W = k.el.offsetWidth, s = W / 2;                                 // px per key radius
      var topR = Math.sin(PHI);                                            // the top face, seen from above
      var up = topR + M.top, down = topR + CAP_H * Math.cos(PHI) + M.bottom;
      return { W: W, s: s, left: -(1 + M.side), right: 1 + M.side, up: up, down: down,
               cssH: (up + down) * s, offX: -M.side * s, offY: -(up - topR) * s - (k.el.offsetHeight - W * topR) / 2 };
    }
    function draw(k) {
      if (!ok || !k.el.offsetWidth) return;
      // drawn at the screen's full sharpness (up to 3x), and rendered at twice that and
      // scaled down, so the round edges are smooth even where the phone's 3D has no
      // anti-aliasing (that's what made them look pixelated)
      var gone = false;
      try { gone = renderer.getContext().isContextLost(); } catch (e) { gone = true; }
      if (gone) {                     // the phone took the 3D surface away: make a new one
        if (!glRebuild("keys")) return;
        try { renderer.dispose(); } catch (e) { /* ignore */ }
        if (!setup()) return;
      }
      var f = frame(k), dpr = Math.min(window.devicePixelRatio || 1, 3);
      var cssW = Math.round((f.right - f.left) * f.s), ch = Math.round(f.cssH);
      var pw = Math.round(cssW * dpr), ph = Math.round(ch * dpr);
      var ss = Math.max(1, Math.min(2, 1400 / Math.max(pw, ph)));
      if (k.cv.width !== pw || k.cv.height !== ph) { k.cv.width = pw; k.cv.height = ph; }
      k.cv.style.width = cssW + "px";
      k.cv.style.height = ch + "px";
      k.cv.style.left = Math.round(f.offX) + "px";          // whole pixels: no resampling blur
      k.cv.style.top = Math.round(f.offY) + "px";
      // the cap
      var dark = document.body.classList.contains("dark-mode");
      var live = k.hero && (ui.player.classList.contains("is-live") || ui.player.classList.contains("is-connecting"));
      mat.color.set(live ? color("--well", dark ? "#161512" : "#dfd9cf") : color("--key-top", dark ? "#33302a" : "#f2efea"));
      hemi.intensity = dark ? HEMI_D : HEMI_L;
      // floating down for skywriting, the keys pass under the light: it reaches them from
      // higher up the card and a touch dimmer
      var drop = cardDrop();
      lightK.position.set(-2.5, 2.9, -3.25 - drop * 0.03);
      lightK.intensity = (dark ? KEY_D : KEY_L) * (1 - Math.min(drop, 140) * 0.0012);
      var depth = Math.min(1, Math.max(k.press, live ? 0.35 : 0, k.held ? 0.5 : 0));
      if (!(f.s > 0) || !(dpr > 0)) return;
      mesh.position.y = -depth * TRAVEL * CAP_H;
      cam.left = f.left; cam.right = f.right; cam.top = f.up; cam.bottom = -f.down;
      cam.updateProjectionMatrix();
      renderer.setPixelRatio(1);
      renderer.setSize(Math.round(pw * ss), Math.round(ph * ss), false);
      renderer.render(scene, cam);
      var x = k.cv.getContext("2d");
      x.clearRect(0, 0, pw, ph);
      // the shadow on the card: soft, under the lower edge, tighter as the key goes down
      var cx = pw / 2 + f.s * dpr * 0.14, cy = (f.up + Math.sin(PHI) * 0.15 + CAP_H * Math.cos(PHI) * (1 - depth * TRAVEL)) * f.s * dpr;
      var rx = Math.max(1, f.s * dpr * (1.18 - depth * 0.12)), ry = rx * 0.55;
      x.save();
      x.translate(cx, cy); x.scale(1, ry / rx);
      var g = x.createRadialGradient(0, rx * 0.12, rx * 0.5, 0, rx * 0.12, rx);
      var a = (dark ? 0.55 : 0.3) * (1 - depth * 0.4);
      g.addColorStop(0, "rgba(40,30,15," + a + ")"); g.addColorStop(1, "rgba(40,30,15,0)");
      x.fillStyle = g; x.beginPath(); x.arc(0, rx * 0.12, rx, 0, Math.PI * 2); x.fill();
      x.restore();
      x.imageSmoothingEnabled = true;
      try { x.imageSmoothingQuality = "high"; } catch (e) { /* older browsers */ }
      x.drawImage(renderer.domElement, 0, 0, renderer.domElement.width, renderer.domElement.height, 0, 0, pw, ph);
      // the icon, dirt and scratches ride on the cap
      k.el.style.setProperty("--sink", (depth * TRAVEL * CAP_H * Math.cos(PHI) * f.s).toFixed(2) + "px");
    }
    function drawAll() { keys.forEach(draw); }

    function animate(k, to, ms) {
      var from = k.press, t0 = performance.now();
      cancelAnimationFrame(k.raf);
      (function step(t) {
        var u = Math.min(1, Math.max(0, (t - t0) / ms));   // (a frame can be stamped before t0)
        k.press = from + (to - from) * (1 - Math.pow(1 - u, 3));
        draw(k);
        if (u < 1) k.raf = requestAnimationFrame(step);
      })(t0);
    }
    function hook(el, hero) {
      var cv = document.createElement("canvas");
      cv.className = "key-cap";
      cv.setAttribute("aria-hidden", "true");
      el.insertBefore(cv, el.firstChild);
      var k = { el: el, cv: cv, hero: hero, press: 0, held: false, raf: 0 };
      el.addEventListener("pointerdown", function () { animate(k, 1, 80); });
      ["pointerup", "pointerleave", "pointercancel"].forEach(function (ev) {
        el.addEventListener(ev, function () { if (k.press > 0) animate(k, 0, 180); });
      });
      el.addEventListener("keydown", function (e) { if (e.key === " " || e.key === "Enter") { animate(k, 1, 60); setTimeout(function () { animate(k, 0, 160); }, 120); } });
      keys.push(k);
      return k;
    }

    function init() {
      if (ok || perf.isLite() || !window.WebGLRenderingContext) return;
      loadThree().then(function (T) {
        if (ok || perf.isLite()) return;
        THREE = T;
        if (!setup()) return;
        ok = true;
        hook(ui.skipBtn, false); hook(ui.playBtn, true); hook($("save-btn"), false);
        document.body.classList.add("keys-3d");
        drawAll();
        // redraw on the things that change how a key looks
        new MutationObserver(function () { keys.forEach(function (k) { k.held = k.el.getAttribute("aria-pressed") === "true" && !k.hero; }); drawAll(); })
          .observe(document.body, { attributes: true, attributeFilter: ["class"], subtree: false });
        new MutationObserver(drawAll).observe(ui.player, { attributes: true, attributeFilter: ["class"] });
        keys.forEach(function (k) {
          new MutationObserver(function () { k.held = k.el.getAttribute("aria-pressed") === "true" && !k.hero; draw(k); })
            .observe(k.el, { attributes: true, attributeFilter: ["aria-pressed", "hidden"] });
        });
        if ("ResizeObserver" in window) new ResizeObserver(drawAll).observe(ui.skipBtn.parentNode);
        window.addEventListener("resize", drawAll);
      }).catch(function () { /* no 3D library: the CSS keycaps stay */ });
    }
    perf.onChange(function (lite) {
      if (lite) { document.body.classList.remove("keys-3d"); }
      else if (ok) { document.body.classList.add("keys-3d"); drawAll(); }
      else init();
    });
    document.addEventListener("visibilitychange", function () { if (!document.hidden && ok) drawAll(); });
    return { init: init, redraw: drawAll };
  })();

  var curator = (function () {
    var root = $("curator");
    var range = "week", data = null, open = false, tracks = [];
    var livePoll = 0, statsPoll = 0, statsAt = 0, tracksAt = 0, warm = null, statsKey = "", tracksKey = "";
    var openTile = null;
    var tiles = Array.prototype.slice.call(root.querySelectorAll(".an-tile"));
    function tile(name) { return root.querySelector('.an-tile[data-tile="' + name + '"]'); }

    // words and dates in the studio's language (Farsi: Persian calendar, Latin digits like the charts)
    function tr(en, fa) { return studioLang === "fa" ? fa : en; }
    function fmtL(date, opts) {
      try { return new Intl.DateTimeFormat(studioLang === "fa" ? "fa-IR-u-nu-latn" : undefined, opts).format(date); }
      catch (e) { return fmt(date, opts); }
    }
    function isCurator() { return !!(session && session.role === "curator"); }
    function n0(v) { return v == null ? "–" : (Math.round(v * 10) / 10).toLocaleString(); }
    function hourLabel(h) { return fmtL(new Date(2024, 0, 1, h), { hour: "numeric" }); }
    function dayName(i) { return fmtL(new Date(2024, 0, 1 + i), { weekday: "short" }); }   // 2024-01-01 was a Monday
    function rangeWord() { return range === "day" ? tr("today", "امروز") : range === "week" ? tr("this week", "این هفته") : tr("this month", "این ماه"); }
    function listenTime(min) {
      if (!min) return tr("0 min", "0 دقیقه");
      if (min < 120) return Math.round(min) + tr(" min", " دقیقه");
      return (min / 60 < 100 ? (Math.round(min / 6) / 10) : Math.round(min / 60)).toLocaleString() + tr(" h", " ساعت");
    }
    var regionName = (function () {
      // the device's language if it's a valid tag, else English; Persian in the Farsi studio
      var dn = null, dnFa = null;
      [navigator.language, "en"].some(function (lang) {
        try { dn = new Intl.DisplayNames([lang], { type: "region" }); return true; } catch (e) { return false; }
      });
      try { dnFa = new Intl.DisplayNames(["fa"], { type: "region" }); } catch (e) { /* (English names, then) */ }
      return function (cc) {
        if (!cc || cc === "??") return tr("Unknown", "نامشخص");
        var names = studioLang === "fa" && dnFa ? dnFa : dn;
        try { return (names && names.of(cc)) || cc; } catch (e) { return cc; }
      };
    })();
    function flag(cc) {
      if (!/^[A-Z]{2}$/.test(cc || "")) return "\u{1F310}";
      return String.fromCodePoint(0x1F1E6 + cc.charCodeAt(0) - 65, 0x1F1E6 + cc.charCodeAt(1) - 65);
    }
    function node(tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }

    // Rough middle of each country (latitude, longitude), for the pins on the globe
    var GEO = {};
    ("AD:42.5,1.5 AE:24,54 AF:33,65 AL:41,20 AM:40,45 AO:-12.5,18.5 AR:-34,-64 AT:47.3,13.3 AU:-25,134 AZ:40.5,47.5 " +
     "BA:44,18 BD:24,90 BE:50.8,4.5 BG:42.7,25.5 BH:26,50.5 BO:-17,-65 BR:-10,-55 BY:53,28 CA:56,-106 CH:47,8 " +
     "CL:-30,-71 CN:35,105 CO:4,-72 CR:10,-84 CU:21.5,-80 CY:35,33 CZ:49.8,15.5 DE:51,10 DK:56,10 DO:19,-70.7 " +
     "DZ:28,3 EC:-2,-77.5 EE:59,26 EG:27,30 ES:40,-4 ET:8,38 FI:64,26 FR:46,2 GB:54,-2 GE:42,43.5 GH:8,-2 GR:39,22 " +
     "HK:22.3,114.2 HR:45.2,15.5 HU:47,20 ID:-5,120 IE:53,-8 IL:31.5,34.8 IN:20,77 IQ:33,44 IR:32,53 IS:65,-18 " +
     "IT:42.8,12.8 JO:31,36 JP:36,138 KE:1,38 KG:41,75 KR:37,127.5 KW:29.5,47.8 KZ:48,68 LB:33.8,35.8 LK:7,81 " +
     "LT:56,24 LU:49.8,6.1 LV:57,25 LY:25,17 MA:32,-5 MD:47,29 MX:23,-102 MY:2.5,112.5 NG:10,8 NL:52.5,5.75 NO:62,10 " +
     "NP:28,84 NZ:-41,174 OM:21,57 PA:9,-80 PE:-10,-76 PH:13,122 PK:30,70 PL:52,20 PT:39.5,-8 QA:25.5,51.25 RO:46,25 " +
     "RS:44,21 RU:60,100 SA:25,45 SE:62,15 SG:1.37,103.8 SI:46,15 SK:48.7,19.5 SY:35,38 TH:15,100 TJ:39,71 TM:40,60 " +
     "TN:34,9 TR:39,35 TW:23.5,121 UA:49,32 UG:1,32 US:38,-97 UY:-33,-56 UZ:41,64 VE:8,-66 VN:16,106 YE:15,48 ZA:-29,24")
      .split(" ").forEach(function (s) { var a = s.split(/[:,]/); GEO[a[0]] = [+a[1], +a[2]]; });

    /* ---------- data ---------- */
    function loadStats() {
      return api.get("/api/curator/stats?range=" + range + "&tz=" + encodeURIComponent(tzName())).then(function (d) {
        statsAt = Date.now();
        var key = range + "|" + JSON.stringify(d.timeline) + JSON.stringify(d.audience || null) + JSON.stringify(d.heat) + JSON.stringify(d.listening || null) + JSON.stringify(d.mostPlayed || null);
        setLive(d.live);
        if (key === statsKey && data) return;
        statsKey = key;
        data = d;
        renderAll();
      }).catch(function (ex) {
        if (ex.status === 403) { root.hidden = true; return; }
        log.add("error", ex.message || tr("Couldn't load the analytics", "آمار بارگیری نشد"));
      });
    }
    function setLive(n) {
      setText($("an-now"), n == null ? "–" : String(n));
    }
    function pollLive() {
      api.get("/api/curator/live").then(function (d) { setLive(d.listeners); }).catch(function () { /* keep the last value */ });
    }

    /* ---------- charts: flat and labeled, drawn to the size of their box ----------
       One accent (the flamingo pink, --an-mark) for the data, warm gray (--an-mark-2) for what
       it's compared with, hairline grid, the axis carrying the values that aren't labeled.
       Every mark names its value on hover and focus (<title>); the open tile has the table. */
    var SVGNS = "http://www.w3.org/2000/svg";
    function svgEl(name, attrs, text) {
      var e = document.createElementNS(SVGNS, name);
      for (var k in attrs) e.setAttribute(k, attrs[k]);
      if (text != null) e.textContent = text;
      return e;
    }
    function titled(el, text) { el.appendChild(svgEl("title", {}, text)); return el; }
    function plot(box, label) {
      var w = box.clientWidth, h = box.clientHeight;
      box.replaceChildren();
      if (w < 40 || h < 30) return null;
      var s = svgEl("svg", { width: w, height: h, viewBox: "0 0 " + w + " " + h, class: "an-svg", role: "img", "aria-label": label });
      box.appendChild(s);
      return { s: s, w: w, h: h };
    }
    function niceMax(v) {
      if (!(v > 0)) return 1;
      var p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
      return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].filter(function (x) { return x >= m - 1e-9; })[0] * p;
    }
    function short(v) { return v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace(/\.0$/, "") + "K" : String(Math.round(v * 10) / 10); }
    // the y axis: 0 and a round top, as hairlines with their numbers
    function yAxis(c, max, L, T, ph) {
      [0, max].forEach(function (v) {
        var y = T + ph - v / max * ph;
        c.s.appendChild(svgEl("line", { x1: L, x2: c.w, y1: y, y2: y, class: "an-grid" }));
        c.s.appendChild(svgEl("text", { x: L - 5, y: y + 3, "text-anchor": "end", class: "an-tick" }, short(v)));
      });
    }
    // Columns from one baseline. items: [{v, label, tip, tone}] (v null: no data there).
    // Labels along the bottom where there's room; the highest column carries its number.
    function columns(box, items, o) {
      o = o || {};
      var c = plot(box, o.label || "");
      if (!c || !items.length) return;
      var max = niceMax(Math.max.apply(null, items.map(function (it) { return it.v || 0; })));
      var L = o.noAxis ? 0 : 24, T = 14, B = 16, pw = c.w - L, ph = c.h - T - B;
      if (!o.noAxis) yAxis(c, max, L, T, ph);
      else c.s.appendChild(svgEl("line", { x1: 0, x2: c.w, y1: T + ph, y2: T + ph, class: "an-grid" }));
      var slot = pw / items.length, bw = Math.max(2, Math.min(24, slot - 2));
      var top = -1;
      items.forEach(function (it, i) { if (it.v != null && it.v > 0 && (top < 0 || it.v > items[top].v)) top = i; });
      var room = Math.max(1, Math.floor(pw / 36)), every = o.allLabels ? 1 : Math.ceil(items.length / room);
      items.forEach(function (it, i) {
        var x = L + i * slot + (slot - bw) / 2, cx = L + i * slot + slot / 2;
        if (it.v != null && it.v > 0) {
          var hgt = Math.max(1.5, it.v / max * ph), y = T + ph - hgt, r = Math.min(4, bw / 2, hgt);
          var bar = svgEl("path", { class: "an-bar" + (it.tone ? " an-bar--" + it.tone : ""),
            d: "M" + x + " " + (T + ph) + "V" + (y + r) + "Q" + x + " " + y + " " + (x + r) + " " + y +
               "H" + (x + bw - r) + "Q" + (x + bw) + " " + y + " " + (x + bw) + " " + (y + r) + "V" + (T + ph) + "Z" });
          c.s.appendChild(bar);
          if (o.valueEach || i === top) c.s.appendChild(svgEl("text", { x: cx, y: y - 4, "text-anchor": "middle", class: "an-val" }, short(it.v)));
        }
        // the hit area is the whole slot, not just the painted bar
        if (it.tip) c.s.appendChild(titled(svgEl("rect", { x: L + i * slot, y: T, width: slot, height: ph, class: "an-hit" }), it.tip));
        if (it.label && (i % every === 0 || o.allLabels)) c.s.appendChild(svgEl("text", { x: cx, y: c.h - 3, "text-anchor": "middle", class: "an-tick" }, it.label));
      });
    }
    // Lines over the same days: series [{name, values, tone}], the first is the one that matters
    // (accent), the rest are context (gray). Legend at the top, value at the end of the accent line.
    function lines(box, labels, series, label) {
      var c = plot(box, label);
      if (!c || !labels.length) return;
      var all = [];
      series.forEach(function (sr) { sr.values.forEach(function (v) { if (v != null) all.push(v); }); });
      var max = niceMax(Math.max.apply(null, all.concat([0])));
      // legend: a short stroke of each line's color, then its name (a second row if it doesn't fit)
      var lx = 24, ly = 7;
      series.forEach(function (sr) {
        var wd = 22 + sr.name.length * 5.2;
        if (lx > 24 && lx + wd > c.w) { lx = 24; ly += 13; }
        c.s.appendChild(svgEl("line", { x1: lx, x2: lx + 12, y1: ly, y2: ly, class: "an-line an-line--" + sr.tone }));
        c.s.appendChild(svgEl("text", { x: lx + 16, y: ly + 3, class: "an-key" }, sr.name));
        lx += wd;
      });
      var L = 24, T = ly + 15, B = 16, R = 6, pw = c.w - L - R, ph = c.h - T - B;
      yAxis(c, max, L, T, ph);
      function X(i) { return L + (labels.length < 2 ? pw / 2 : i / (labels.length - 1) * pw); }
      function Y(v) { return T + ph - v / max * ph; }
      series.slice().reverse().forEach(function (sr) {          // the accent drawn last, on top
        var d = "";
        sr.values.forEach(function (v, i) { if (v != null) d += (d && sr.values[i - 1] != null ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1); });
        if (d) c.s.appendChild(svgEl("path", { d: d, class: "an-line an-line--" + sr.tone }));
      });
      var main = series[0], last = -1;
      main.values.forEach(function (v, i) { if (v != null) last = i; });
      if (last >= 0) {
        c.s.appendChild(svgEl("circle", { cx: X(last), cy: Y(main.values[last]), r: 4, class: "an-dot an-dot--" + main.tone }));
        // beside the dot, kept clear of the legend above the plot
        c.s.appendChild(svgEl("text", { x: X(last) - 7, y: Math.max(T + 8, Y(main.values[last]) - 7), "text-anchor": "end", class: "an-val" }, short(main.values[last])));
      }
      labels.forEach(function (lb, i) {
        c.s.appendChild(svgEl("text", { x: X(i), y: c.h - 3, "text-anchor": i === 0 ? "start" : i === labels.length - 1 ? "end" : "middle", class: "an-tick" }, lb));
        var tip = lb + ": " + series.map(function (sr) { return sr.name + " " + (sr.values[i] == null ? "–" : short(sr.values[i])); }).join(" · ");
        var wd = pw / Math.max(1, labels.length - 1);
        c.s.appendChild(titled(svgEl("rect", { x: X(i) - wd / 2, y: T, width: wd, height: ph, class: "an-hit" }), tip));
      });
    }
    // Horizontal bars as a list: name and value on one line, the bar under them
    function hbars(box, rows, label) {
      box.replaceChildren();
      if (!rows.length) return;
      var max = Math.max.apply(null, rows.map(function (r) { return r.v; }).concat([1]));
      var ul = node("ul", "an-hb");
      ul.setAttribute("aria-label", label);
      rows.forEach(function (r) {
        var li = node("li");
        li.title = r.name + ": " + r.text;
        var nm = node("span", "an-hb-name", r.name);
        nm.dir = "auto";
        li.appendChild(nm);
        li.appendChild(node("b", "", r.text));
        var track = node("span", "an-hb-track"), fill = node("i");
        fill.style.width = Math.max(3, r.v / max * 100) + "%";
        track.appendChild(fill);
        li.appendChild(track);
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    // what each bucket of a range is called on an axis, and in a tooltip
    function bucketLabel(t, i, first) {
      var d = new Date(t * 1000);
      if (range === "day") return d.getHours() % 6 === 0 || first ? fmtL(d, { hour: "numeric" }) : "";
      if (range === "week") return fmtL(d, { weekday: "narrow" });
      return d.getDate() === 1 || i % 7 === 0 ? fmtL(d, { day: "numeric", month: "short" }) : "";
    }
    function bucketName(t) {
      var d = new Date(t * 1000);
      return range === "day" ? fmtL(d, { hour: "numeric" }) : fmtL(d, { weekday: "short", day: "numeric", month: "short" });
    }

    /* ---------- tiles ---------- */
    function renderAll() {
      if (!data) return;
      var aud = data.audience || { countries: [], votes: { total: 0, series: [], top: [] }, skips: { total: 0, series: [], top: [] }, saves: { total: 0, series: [], top: [] } };
      aud.likes = aud.likes || { total: 0, series: [], top: [] };
      renderNow(aud);
      renderGlobe(aud);
      renderTime();
      renderLength();
      renderHeat();
      renderSkips(aud);
      renderLikes(aud);
      renderSaves(aud);
      renderPosters(data.posters || { people: [], unsigned: 0 });
      renderCompare();
      renderPlayed();
    }

    function renderNow(aud) {
      var live = aud.countries.filter(function (c) { return c.now > 0; }).sort(function (a, b) { return b.now - a.now; });
      setText($("an-now-sub"), tr("Average ", "میانگین ") + n0(data.average) + tr(" · peak ", " · بیشترین ") + (data.peak || 0));
      var fl = $("an-now-flags");
      fl.replaceChildren();
      live.slice(0, 5).forEach(function (c) { fl.appendChild(node("span", "", flag(c.cc))); });
      var more = $("an-now-more");
      more.replaceChildren();
      more.appendChild(node("h3", "an-h", tr("Right now", "همین حالا")));
      if (!live.length) more.appendChild(node("p", "an-empty", tr("Nobody is listening at the moment.", "الان کسی گوش نمی‌دهد.")));
      var ul = node("ul", "an-list");
      live.forEach(function (c) {
        var li = node("li");
        li.appendChild(node("span", "an-flag", flag(c.cc)));
        li.appendChild(node("span", "an-name", regionName(c.cc)));
        li.appendChild(node("b", "", String(c.now)));
        ul.appendChild(li);
      });
      more.appendChild(ul);
      if (data.peaks && data.peaks.length) {
        more.appendChild(node("h3", "an-h", tr("Busiest moments ", "شلوغ‌ترین لحظه‌های ") + rangeWord()));
        var pl = node("ul", "an-list");
        data.peaks.forEach(function (p) {
          var li = node("li");
          li.appendChild(node("span", "an-name", fmtL(new Date(p.t * 1000), { weekday: "short", hour: "numeric", minute: "2-digit" })));
          li.appendChild(node("b", "", p.listeners + (p.vsAverage ? "  ·  " + p.vsAverage + "×" : "")));
          pl.appendChild(li);
        });
        more.appendChild(pl);
      }
    }

    function renderGlobe(aud) {
      var cs = aud.countries.filter(function (c) { return c.minutes > 0 || c.now > 0; });
      hbars($("an-globe-chart"), cs.slice(0, 4).map(function (c) {
        return { name: flag(c.cc) + " " + regionName(c.cc), v: c.share, text: Math.round(c.share * 100) + "%" };
      }), tr("Share of listening time by country", "سهم زمان شنیدن به تفکیک کشور"));
      setText($("an-globe-top"), cs.length ? tr("Share of listening time", "سهم زمان شنیدن") : tr("No data yet", "هنوز داده‌ای نیست"));
      var more = $("an-globe-more");
      more.replaceChildren();
      var tbl = node("div", "an-table");
      var head = node("div", "an-tr an-tr--head");
      [tr("Country", "کشور"), tr("Listening", "شنیدن"), tr("Dislikes", "نپسندیدن"), tr("Downloads", "دانلود")].forEach(function (h) { head.appendChild(node("span", "", h)); });
      tbl.appendChild(head);
      cs.forEach(function (c) {
        var r = node("div", "an-tr");
        var nm = node("span", "an-name");
        nm.appendChild(node("span", "an-flag", flag(c.cc)));
        nm.appendChild(document.createTextNode(regionName(c.cc)));
        if (c.now) nm.appendChild(node("i", "an-now-pill", c.now + tr(" now", " الان")));
        r.appendChild(nm);
        var lt = node("span", "an-share");
        lt.appendChild(node("i", "", ""));
        lt.firstChild.style.width = Math.max(2, Math.round(c.share * 100)) + "%";
        lt.appendChild(node("small", "", listenTime(c.minutes) + " · " + Math.round(c.share * 100) + "%"));
        r.appendChild(lt);
        r.appendChild(node("span", "an-num", String(c.votes)));
        r.appendChild(node("span", "an-num", String(c.saves)));
        tbl.appendChild(r);
      });
      if (!cs.length) more.appendChild(node("p", "an-empty", tr("Countries appear once people listen.", "کشورها وقتی کسی گوش بدهد اینجا می‌آیند.")));
      else more.appendChild(tbl);
      renderCountryDetails(more);
    }

    /* ---------- busiest hours, people, session lengths (data.listening) ---------- */
    function slotLabel(m) {
      return fmtL(new Date(2024, 0, 1, 0, m), m % 60 ? { hour: "numeric", minute: "2-digit" } : { hour: "numeric" });
    }
    function slotRange(m) { return slotLabel(m) + "–" + slotLabel(m + 60); }
    function dayLabel(iso) { var p = iso.split("-"); return fmtL(new Date(+p[0], +p[1] - 1, +p[2]), { weekday: "short", month: "short", day: "numeric" }); }
    function sessionLength(sec) {
      if (sec == null) return null;
      if (sec < 60) return Math.round(sec) + tr(" sec", " ثانیه");
      if (sec < 3600) return Math.round(sec / 60) + tr(" min", " دقیقه");
      var h = Math.floor(sec / 3600), m = Math.round((sec - h * 3600) / 60);
      return h + tr(" h", " ساعت") + (m ? " " + m + tr(" min", " دقیقه") : "");
    }
    function figs(items) {
      var dl = node("dl", "an-figs");
      items.forEach(function (it) {
        var d = node("div", "an-fig");
        d.appendChild(node("dt", "", it[0]));
        d.appendChild(node("dd", "", it[1] == null ? "–" : String(it[1])));
        dl.appendChild(d);
      });
      return dl;
    }
    function peopleFigs(p) {
      return [
        [tr("People a day (average)", "نفر در روز (میانگین)"), p.perDay],
        [tr("Most people in a day", "بیشترین نفر در یک روز"), p.maxDay],
        [tr("Most at once", "بیشترین هم‌زمان"), p.peak]
      ];
    }
    function sessionFigs(s) {
      return [
        [tr("Longest", "طولانی‌ترین"), sessionLength(s.longest)],
        [tr("Shortest", "کوتاه‌ترین"), sessionLength(s.shortest)],
        [tr("Median", "میانه"), sessionLength(s.median)],
        [tr("Average", "میانگین"), sessionLength(s.mean)],
        [tr("Sessions", "نوبت شنیدن"), s.count]
      ];
    }
    // One bar per hour of the day, left to right; the busiest three solid
    function hourBars(hours) {
      var box = node("div", "an-hrs");
      var max = Math.max.apply(null, hours.map(function (h) { return h.avg; }).concat([0])) || 1;
      var tops = hours.slice().sort(function (a, b) { return b.avg - a.avg; }).slice(0, 3).map(function (h) { return h.m; });
      hours.forEach(function (h, i) {
        var col = node("span", h.avg > 0 && tops.indexOf(h.m) >= 0 ? "is-top" : "");
        col.title = slotRange(h.m) + ": " + tr(n0(h.avg) + " listening on average", "میانگین " + n0(h.avg) + " شنونده");
        var bar = node("i");
        bar.style.height = (h.avg > 0 ? Math.max(3, h.avg / max * 100) : 0) + "%";
        col.appendChild(bar);
        if (i % 6 === 0) col.appendChild(node("small", "", slotLabel(h.m)));
        box.appendChild(col);
      });
      box.setAttribute("role", "img");
      box.setAttribute("aria-label", tr("Average listeners for each hour of the day", "میانگین شنونده‌ها در هر ساعت از روز"));
      return box;
    }
    function topHours(top) {
      var ul = node("ul", "an-list an-tops");
      top.forEach(function (h) {
        var li = node("li");
        li.appendChild(node("span", "an-name", slotRange(h.m)));
        li.appendChild(node("span", "", ""));
        li.appendChild(node("b", "", tr(n0(h.avg) + " avg", "میانگین " + n0(h.avg)) + (h.people ? tr(" · up to " + h.people + (h.people === 1 ? " person" : " people"), " · تا " + h.people + " نفر") : "")));
        ul.appendChild(li);
      });
      return ul;
    }
    function zoneNote() {
      var tz = (data.listening && data.listening.tz) || "UTC", off = "";
      try {
        off = new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(new Date())
          .filter(function (p) { return p.type === "timeZoneName"; })[0].value;
      } catch (e) { /* (the name alone, then) */ }
      var name = tz + (off ? " (" + off + ")" : "");
      return node("p", "an-note", tr("Hours are in this device's time zone: " + name + ". \"Avg\" is how many were listening at that time, averaged over the period.",
        "ساعت‌ها به وقت این دستگاه است: " + name + ". «میانگین» یعنی چند نفر در آن ساعت گوش می‌دادند، به طور میانگین در این دوره."));
    }
    // Plainly what's measured since when: nothing before these dates exists
    function fromNote() {
      var ls = data.listening, day = function (ts) { return fmtL(new Date(ts * 1000), { month: "short", day: "numeric", year: "numeric" }); };
      var from = ls.sessionsFrom || ls.peopleFrom;
      return node("p", "an-note", from
        ? tr("People and session lengths have been recorded since " + day(Math.min(ls.sessionsFrom || from, ls.peopleFrom || from)) + "; nothing earlier exists. Listening hours go further back.",
             "تعداد نفرها و طول شنیدن از " + day(Math.min(ls.sessionsFrom || from, ls.peopleFrom || from)) + " ثبت می‌شود و پیش از آن داده‌ای نیست. ساعت‌های شنیدن قدیمی‌ترند.")
        : tr("People and session lengths are recorded from this update on, so there's no history for them yet. Listening hours go further back.",
             "تعداد نفرها و طول شنیدن از همین به‌روزرسانی ثبت می‌شود و هنوز سابقه‌ای ندارد. ساعت‌های شنیدن قدیمی‌ترند."));
    }
    function howCounted() {
      return node("p", "an-note", tr("From the web player only. A person is one internet address, so a household sharing one counts once. A session ends after 3 minutes without the player; a server restart splits it. Addresses are never stored.",
        "فقط از پخش‌کننده‌ی وب. هر نفر یعنی یک نشانی اینترنتی، پس خانواده‌ای با یک نشانی یک نفر حساب می‌شود. نوبت شنیدن پس از 3 دقیقه بی‌خبری از پخش‌کننده تمام می‌شود و راه‌اندازی دوباره‌ی سرور آن را دو تکه می‌کند. نشانی‌ها هرگز ذخیره نمی‌شوند."));
    }
    function renderCountryDetails(more) {
      var ls = data.listening;
      if (!ls) return;
      var was = {};
      var list = ls.countries.filter(function (c) { return c.minutes > 0 || c.sessions.count > 0; });
      Array.prototype.forEach.call(root.querySelectorAll(".an-cc[open]"), function (d) { was[d.dataset.cc] = true; });
      if (!list.length) return;
      more.appendChild(node("h3", "an-h", tr("Each country: hours, people, how long", "هر کشور: ساعت‌ها، نفرها، مدت")));
      more.appendChild(zoneNote());
      list.forEach(function (c, i) {
        var d = node("details", "an-cc");
        d.dataset.cc = c.cc;
        if (was[c.cc] || (i === 0 && !Object.keys(was).length)) d.open = true;
        var sum = node("summary");
        sum.appendChild(node("span", "an-flag", flag(c.cc)));
        sum.appendChild(node("span", "an-name", regionName(c.cc)));
        sum.appendChild(node("b", "", listenTime(c.minutes) + " · " + Math.round(c.share * 100) + "%"));
        d.appendChild(sum);
        var body = node("div", "an-cc-body");
        if (c.minutes > 0) { body.appendChild(hourBars(c.hours)); body.appendChild(topHours(c.top)); }
        body.appendChild(figs(peopleFigs(c.people).concat(sessionFigs(c.sessions))));
        d.appendChild(body);
        more.appendChild(d);
      });
      more.appendChild(fromNote());
      more.appendChild(howCounted());
    }
    // The 10 most played, this week and this month, and why the station picked each
    function whyWord(r) {
      return ({ pinned: tr("Pinned in the channel", "سنجاق‌شده در کانال"), "new": tr("Newly added", "تازه اضافه‌شده"),
                summer: tr("Summer song", "آهنگ تابستانی"),
                rotation: tr("Random rotation", "چرخش تصادفی") })[r] || r;
    }
    function playedList(items) {
      var ol = node("ol", "an-plays");
      items.forEach(function (s) {
        var li = node("li");
        var top = node("div", "an-play-top");
        var t = node("span", "an-name", s.title); t.dir = "auto";
        top.appendChild(t);
        top.appendChild(node("b", "", s.plays + "×"));
        li.appendChild(top);
        if (s.why) {
          var why = node("div", "an-play-why");
          Object.keys(s.why).sort(function (a, b) { return s.why[b] - s.why[a]; }).forEach(function (r) {
            why.appendChild(node("span", "an-why an-why--" + r, whyWord(r) + " " + s.why[r] + "×"));
          });
          li.appendChild(why);
          var bits = [s.likes + tr(s.likes === 1 ? " like" : " likes", " پسند"), s.votes + tr(s.votes === 1 ? " dislike" : " dislikes", " نپسندیدن")];
          if (s.posted) bits.push(tr("added ", "افزوده ") + fmtL(new Date(s.posted * 1000), { month: "short", day: "numeric", year: "numeric" }));
          li.appendChild(node("small", "an-play-info", bits.join(" · ")));
        }
        ol.appendChild(li);
      });
      return ol;
    }
    function renderPlayed() {
      var mp = data.mostPlayed;
      if (!mp) return;
      var box = $("an-played-chart"), first = mp.week.length ? mp.week : mp.allTime;
      hbars(box, first.slice(0, 3).map(function (s) { return { name: s.title, v: s.plays, text: s.plays + "×" }; }), tr("Most played songs", "پرپخش‌ترین آهنگ‌ها"));
      setText($("an-played-sub"), mp.week.length ? tr(mp.plays.week + " plays in the last 7 days", mp.plays.week + " پخش در 7 روز اخیر") : tr("All time, until this week's list fills", "همه‌ی زمان‌ها، تا پر شدن فهرست این هفته"));
      var more = $("an-played-more");
      more.replaceChildren();
      [[tr("Last 7 days: top 10", "7 روز اخیر: 10 تای اول"), mp.week], [tr("Last 30 days: top 10", "30 روز اخیر: 10 تای اول"), mp.month]].forEach(function (sec) {
        more.appendChild(node("h3", "an-h", sec[0]));
        if (sec[1].length) more.appendChild(playedList(sec[1]));
        else more.appendChild(node("p", "an-empty", tr("Nothing recorded yet.", "هنوز چیزی ثبت نشده.")));
      });
      var day = mp.since ? fmtL(new Date(mp.since * 1000), { month: "short", day: "numeric", year: "numeric" }) : null;
      more.appendChild(node("p", "an-note", (day
        ? tr("Plays and their reasons have been recorded since " + day + "; nothing earlier exists, so the lists fill up as songs play.", "پخش‌ها و دلیلشان از " + day + " ثبت می‌شود و پیش از آن داده‌ای نیست.")
        : tr("Plays and their reasons are recorded from this update on.", "پخش‌ها و دلیلشان از همین به‌روزرسانی ثبت می‌شود."))));
      more.appendChild(node("p", "an-note", tr("Why: each play shows the slot that picked it. Random rotation is a shuffle of the whole channel. Likes never pick a song: they only cancel dislikes, which keeps it from dropping to a tier that plays less, so they're shown beside the reasons.",
        "دلیل: هر پخش نشان می‌دهد کدام نوبت آن را انتخاب کرده. چرخش تصادفی یعنی بُر زدن همه‌ی کانال. پسند هرگز آهنگی را انتخاب نمی‌کند: فقط نپسندیدن را خنثی می‌کند تا آهنگ به رده‌ی کم‌پخش‌تر نیفتد، برای همین کنار دلیل‌ها نشان داده می‌شود.")));
      if (mp.allTime.length) {
        more.appendChild(node("h3", "an-h", tr("All time: top 10", "همه‌ی زمان‌ها: 10 تای اول")));
        more.appendChild(playedList(mp.allTime));
      }
    }
    function renderLength() {
      var ls = data.listening, s = ls && ls.overall.sessions;
      var has = !!(s && s.count);
      setText($("an-length"), has ? sessionLength(s.median) : "–");
      setText($("an-length-unit"), tr("median", "میانه"));
      setText($("an-length-sub"), has ? tr("Longest ", "طولانی‌ترین ") + sessionLength(s.longest) : tr("Recording started", "ثبت شروع شده"));
      var names = { lt5: ["<5m", "<5د"], "5to15": ["5–15m", "5–15د"], "15to30": ["15–30m", "15–30د"], "30to60": ["30–60m", "30–60د"], "1to2h": ["1–2h", "1–2س"], gt2h: ["2h+", "2س+"] };
      var box = $("an-length-chart");
      if (has) columns(box, ls.overall.bands.map(function (b) {
        var nm = tr(names[b.band][0], names[b.band][1]);
        return { v: b.n, label: nm, tip: nm + ": " + b.n };
      }), { label: tr("Sessions by length", "نوبت‌ها به تفکیک مدت"), noAxis: true, allLabels: true });
      else box.replaceChildren();
      var more = $("an-length-more");
      more.replaceChildren();
      if (!ls) return;
      if (has) {
        more.appendChild(figs(sessionFigs(s).concat([[tr("Total in sessions", "مجموع نوبت‌ها"), sessionLength(s.total)], [tr("Tune-ins under 30 sec", "کمتر از 30 ثانیه"), s.brief]])));
        var rows = ls.countries.filter(function (c) { return c.sessions.count > 0; });
        more.appendChild(node("h3", "an-h", tr("By country", "به تفکیک کشور")));
        var tbl = node("div", "an-table an-table--len");
        var head = node("div", "an-tr an-tr--head");
        [tr("Country", "کشور"), tr("Sessions", "نوبت"), tr("Median", "میانه"), tr("Longest", "بیشترین"), tr("Shortest", "کمترین")].forEach(function (h) { head.appendChild(node("span", "", h)); });
        tbl.appendChild(head);
        rows.forEach(function (c) {
          var r = node("div", "an-tr");
          var nm = node("span", "an-name");
          nm.appendChild(node("span", "an-flag", flag(c.cc)));
          nm.appendChild(document.createTextNode(regionName(c.cc)));
          r.appendChild(nm);
          [c.sessions.count, sessionLength(c.sessions.median), sessionLength(c.sessions.longest), sessionLength(c.sessions.shortest)].forEach(function (v) { r.appendChild(node("span", "an-num", String(v))); });
          tbl.appendChild(r);
        });
        more.appendChild(tbl);
      }
      more.appendChild(fromNote());
      more.appendChild(howCounted());
    }

    // Average listeners per hour (a day) or per stretch of hours / day: one column each,
    // empty stretches left empty (nobody measured), not drawn as zero
    function renderTime() {
      setText($("an-avg"), n0(data.average));
      var bucket = data.bucket || 3600, from = data.from || 0, to = data.to || 0;
      var n = Math.max(1, Math.min(60, Math.round((to - from) / bucket)));
      var slots = [];
      for (var i = 0; i < n; i++) slots.push({ t: from + i * bucket, avg: null, max: null });
      (data.timeline || []).forEach(function (p) {
        var k = Math.floor((p.t - from) / bucket);
        if (k >= 0 && k < n) { slots[k].avg = p.avg; slots[k].max = p.max; }
      });
      var lastDay = -1, lastAt = -9;
      columns($("an-time-chart"), slots.map(function (sl, k) {
        var d = new Date(sl.t * 1000), label = "";
        if (range === "day") label = d.getHours() % 6 === 0 ? fmtL(d, { hour: "numeric" }) : "";
        else if (range === "week") {                  // one letter a day, near its middle, never crowded
          if (d.getDay() !== lastDay && d.getHours() >= 8) { lastDay = d.getDay(); if (k - lastAt >= 3) { label = fmtL(d, { weekday: "narrow" }); lastAt = k; } }
        }
        else label = k % 7 === 0 ? fmtL(d, { day: "numeric", month: "short" }) : "";
        return { v: sl.avg, label: label, tip: bucketName(sl.t) + ": " + (sl.avg == null ? tr("no data", "بدون داده") : tr(n0(sl.avg) + " on average, " + sl.max + " at most", "میانگین " + n0(sl.avg) + "، حداکثر " + sl.max)) };
      }), { label: tr("Average listeners ", "میانگین شنونده‌ها ") + rangeWord(), allLabels: range === "week" });
      setText($("an-time-sub"), tr("Most at once: ", "بیشترین هم‌زمان: ") + (data.peak || 0));
      var more = $("an-time-more");
      more.replaceChildren();
      more.appendChild(node("p", "an-note", tr("Each column is the average number of people listening " +
        (range === "day" ? "in that hour" : range === "week" ? "in that stretch of hours" : "that day") + ". Hover or tap a column for its numbers.",
        "هر ستون میانگین تعداد شنونده‌ها " + (range === "day" ? "در آن ساعت" : range === "week" ? "در آن چند ساعت" : "در آن روز") + " است. برای دیدن عددها روی ستون بزنید.")));
      var ls = data.listening;
      if (!ls || !ls.overall.minutes) return;
      var o = ls.overall;
      more.appendChild(node("h3", "an-h", tr("Busiest hours ", "شلوغ‌ترین ساعت‌های ") + rangeWord()));
      more.appendChild(hourBars(o.hours));
      more.appendChild(topHours(o.top));
      var change = o.minutesBefore ? Math.round((o.minutes - o.minutesBefore) / o.minutesBefore * 100) : null;
      more.appendChild(figs([
        [tr("Total listening", "کل زمان شنیدن"), listenTime(o.minutes)],
        [tr("Versus the period before", "نسبت به دوره‌ی قبل"), change == null ? null : (change > 0 ? "+" : "") + change + "%"],
        [tr("Quietest hour", "خلوت‌ترین ساعت"), o.quiet ? slotRange(o.quiet.m) : null],
        [tr("Busiest day", "شلوغ‌ترین روز"), o.bestDay ? dayLabel(o.bestDay.date) + " · " + listenTime(o.bestDay.minutes) : null]
      ].concat(peopleFigs(o.people))));
      more.appendChild(zoneNote());
      more.appendChild(fromNote());
    }

    // A typical week: days down the side, hours along the bottom, darker = more listeners
    function renderHeat() {
      var h = data.heat || [];
      var full = openTile === tile("heat");
      var cols = full ? 24 : 12, step = 24 / cols;
      var max = 0, busiest = null;
      h.forEach(function (row) { (row || []).forEach(function (v) { if (v > max) max = v; }); });
      var L = 30, B = 14, gap = 2, box = $("an-heat");
      // open, the box is as tall as its seven rows (squares a little wider than tall)
      box.style.height = full ? Math.round(7 * (box.clientWidth - L) / cols * 0.8 + B + 2) + "px" : "";
      var c = plot(box, tr("Average listeners by day and hour, last 4 weeks", "میانگین شنونده‌ها به تفکیک روز و ساعت، 4 هفته‌ی اخیر"));
      if (c) {
        var cw = (c.w - L) / cols, ch = Math.min(Math.max(cw * (full ? 0.8 : 1.2), full ? 0 : 13), (c.h - B) / 7);
        for (var d = 0; d < 7; d++) {
          var y = d * ch;
          c.s.appendChild(svgEl("text", { x: L - 6, y: y + ch / 2 + 3, "text-anchor": "end", class: "an-tick" },
            studioLang === "fa" ? fmtL(new Date(2024, 0, 1 + d), { weekday: "narrow" }) : dayName(d)));
          for (var k = 0; k < cols; k++) {
            var sum = 0, cnt = 0;
            for (var j = 0; j < step; j++) { var v = h[d] && h[d][k * step + j]; if (v != null) { sum += v; cnt++; } }
            var avg = cnt ? sum / cnt : null, a = avg == null || !max ? 0 : avg / max;
            var cell = svgEl("rect", { x: L + k * cw, y: y, width: Math.max(1, cw - gap), height: Math.max(1, ch - gap), rx: 2,
              class: avg == null ? "an-cell an-cell--none" : "an-cell", "fill-opacity": avg == null ? 1 : (0.12 + 0.88 * a).toFixed(3) });
            c.s.appendChild(titled(cell, dayName(d) + " " + hourLabel(k * step) + (step > 1 ? "–" + hourLabel((k * step + step) % 24) : "") + ": " +
              (avg == null ? tr("no data", "بدون داده") : tr(n0(avg) + " listeners on average", "میانگین " + n0(avg) + " شنونده"))));
            if (avg != null && (!busiest || avg > busiest.v)) busiest = { d: d, h: k * step, v: avg };
          }
        }
        ((c.w - L) < 170 ? [0, 12] : [0, 6, 12, 18]).forEach(function (hr) {
          c.s.appendChild(svgEl("text", { x: L + hr / step * cw, y: 7 * ch + 11, class: "an-tick" }, hourLabel(hr)));
        });
      }
      setText($("an-heat-sub"), busiest ? tr("Busiest: ", "شلوغ‌ترین: ") + dayName(busiest.d) + " " + hourLabel(busiest.h) : tr("No history yet", "هنوز سابقه‌ای نیست"));
      var more = $("an-heat-more");
      more.replaceChildren();
      more.appendChild(node("p", "an-note", busiest
        ? tr("Busiest: " + dayName(busiest.d) + " around " + hourLabel(busiest.h) + " (" + n0(busiest.v) + " listeners on average). From the last 4 weeks; hover or tap a square for its number.",
             "شلوغ‌ترین زمان: " + dayName(busiest.d) + " حدود " + hourLabel(busiest.h) + " (میانگین " + n0(busiest.v) + " شنونده). از 4 هفته‌ی اخیر؛ برای دیدن عدد روی هر خانه بزنید.")
        : tr("Fills in as listener history builds up.", "با جمع شدن سابقه‌ی شنونده‌ها پر می‌شود.")));
    }

    function songList(title, items, unit) {
      var wrap = document.createDocumentFragment();
      wrap.appendChild(node("h3", "an-h", title));
      if (!items.length) { wrap.appendChild(node("p", "an-empty", tr("None ", "هیچ‌کدام ") + rangeWord() + ".")); return wrap; }
      var ul = node("ol", "an-list an-list--songs");
      var max = items[0].n || 1;
      items.forEach(function (s) {
        var li = node("li");
        li.appendChild(node("span", "an-name", s.title));
        var bar = node("span", "an-share");
        bar.appendChild(node("i", ""));
        bar.firstChild.style.width = Math.round(s.n / max * 100) + "%";
        li.appendChild(bar);
        li.appendChild(node("b", "", s.n + " " + unit));
        ul.appendChild(li);
      });
      wrap.appendChild(ul);
      return wrap;
    }

    function renderSkips(aud) {
      var votes = aud.votes.total, skipped = aud.skips.total;
      setText($("an-skips"), String(votes));
      var starts = aud.buckets || [];
      columns($("an-skips-chart"), (aud.votes.series || []).map(function (v, i) {
        return { v: v, label: starts[i] ? bucketLabel(starts[i], i, i === 0) : "", tip: (starts[i] ? bucketName(starts[i]) + ": " : "") + v + tr(v === 1 ? " skip vote" : " skip votes", " نپسندیدن") };
      }), { label: tr("Dislikes ", "نپسندیدن‌ها ") + rangeWord(), noAxis: true });
      var by = aud.countries.filter(function (c) { return c.votes > 0; }).sort(function (a, b) { return b.votes - a.votes; });
      var parts = by.slice(0, 3).map(function (c) { return { cc: c.cc, n: c.votes }; });
      var rest = by.slice(3).reduce(function (s, c) { return s + c.votes; }, 0);
      if (rest) parts.push({ cc: "", n: rest });
      setText($("an-skips-sub"), skipped + tr(skipped === 1 ? " song skipped" : " songs skipped", " آهنگ رد شد"));
      var more = $("an-skips-more");
      more.replaceChildren();
      more.appendChild(node("h3", "an-h", tr("Dislikes by country", "نپسندیدن به تفکیک کشور")));
      var bc = node("div", "an-chart an-chart--list");
      more.appendChild(bc);
      hbars(bc, parts.map(function (p) { return { name: p.cc ? flag(p.cc) + " " + regionName(p.cc) : tr("Others", "بقیه"), v: p.n, text: String(p.n) }; }), tr("Dislikes by country", "نپسندیدن به تفکیک کشور"));
      more.appendChild(songList(tr("Most dislikes", "بیشترین نپسندیدن"), aud.votes.top, tr("votes", "رأی")));
      more.appendChild(songList(tr("Skipped by listeners", "رد شده توسط شنونده‌ها"), aud.skips.top, "×"));
    }

    // Liked songs: thumbs-up over the range, the songs liked most, and likes beside skip votes
    // day by day (more likes than skip votes: the music is landing)
    function renderLikes(aud) {
      var L = aud.likes, starts = aud.buckets || [];
      setText($("an-likes"), String(L.total));
      columns($("an-likes-chart"), (L.series || []).map(function (v, i) {
        return { v: v, label: starts[i] ? bucketLabel(starts[i], i, i === 0) : "", tip: (starts[i] ? bucketName(starts[i]) + ": " : "") + v + tr(v === 1 ? " like" : " likes", " پسند") };
      }), { label: tr("Likes ", "پسندها ") + rangeWord(), noAxis: true });
      setText($("an-likes-sub"), L.top.length ? tr("Most liked: ", "محبوب‌ترین: ") + L.top[0].title : tr("No likes yet", "هنوز پسندی نیست"));
      var more = $("an-likes-more");
      more.replaceChildren();
      more.appendChild(node("h3", "an-h", tr("Likes and dislikes each day", "پسندها و نپسندیدن‌ها در هر روز")));
      var cmp = node("div", "an-chart an-chart--pair");
      more.appendChild(cmp);
      lines(cmp, (L.series || []).map(function (v, i) { return starts[i] ? bucketLabel(starts[i], i, true) : ""; }), [
        { name: tr("Likes", "پسندها"), tone: "main", values: L.series || [] },
        { name: tr("Dislikes", "نپسندیدن‌ها"), tone: "ref", values: aud.votes.series || [] }
      ], tr("Likes and dislikes each day", "پسندها و نپسندیدن‌ها در هر روز"));
      var votes = aud.votes.total;
      more.appendChild(node("p", "an-note", L.total + votes
        ? tr(Math.round(L.total / (L.total + votes) * 100) + "% of listeners' reactions " + rangeWord() + " were likes (" + L.total + " likes, " + votes + " skip votes).",
             Math.round(L.total / (L.total + votes) * 100) + "٪ واکنش‌های شنونده‌ها " + rangeWord() + " پسند بود (" + L.total + " پسند، " + votes + " نپسندیدن).")
        : tr("No reactions yet.", "هنوز واکنشی نیست.")));
      more.appendChild(node("h3", "an-h", tr("Most liked songs", "پسندیده‌ترین آهنگ‌ها")));
      var box = node("div", "an-chart an-chart--list");
      more.appendChild(box);
      if (L.top.length) hbars(box, L.top.map(function (t) { return { name: t.title, v: t.n, text: t.n + tr(t.n === 1 ? " like" : " likes", " پسند") }; }), tr("Most liked songs", "پسندیده‌ترین آهنگ‌ها"));
      else box.appendChild(node("p", "an-empty", tr("None ", "هیچ‌کدام ") + rangeWord() + "."));
    }

    // The flamingo notes (this tile used to count downloads): how many notes listeners gave
    // the flamingos, how often one was skywritten, what's waiting to fly now, and from where
    // Who posts the channel's songs: how many, how often they're played, how listeners take
    // them ("kept": heard to the end rather than voted off). Ranked by a fair score that
    // doesn't let one lucky song win (see Tiers.posters on the server).
    function renderPosters(P) {
      var people = P.people || [];
      var songs = people.reduce(function (a, p) { return a + p.songs; }, 0);
      // in words: who listeners like most, then how many songs each person posted
      setText($("an-posters-kicker"), people.length ? tr("Most liked", "محبوب‌ترین") : "");
      setText($("an-posters"), people.length ? people[0].name : "–");
      var box = $("an-posters-chart");
      box.replaceChildren();
      if (people.length) {
        box.appendChild(node("div", "an-rank-head", tr("Songs posted", "آهنگ‌های گذاشته‌شده")));
        var ol = node("ol", "an-rank");
        people.slice().sort(function (x, y) { return y.songs - x.songs; }).slice(0, 3).forEach(function (p) {
          var li = node("li");
          var nm = node("span", "an-rank-name", p.name);
          nm.dir = "auto";                    // (a Latin name is cut at its own end in the Farsi studio)
          li.appendChild(nm);
          li.appendChild(node("b", "", String(p.songs)));
          ol.appendChild(li);
        });
        box.appendChild(ol);
      }
      setText($("an-posters-sub"), people.length
        ? tr(songs + " songs from " + people.length + (people.length === 1 ? " person" : " people"), songs + " آهنگ از " + people.length + " نفر")
        : tr("Nobody's name on the posts yet", "هنوز نام کسی روی پست‌ها نیست"));
      var more = $("an-posters-more");
      more.replaceChildren();
      // one card per person, in plain words, ranked by how much listeners like their songs
      more.appendChild(node("h3", "an-h", tr("Ranked by how much listeners like their songs", "به ترتیب علاقه‌ی شنونده‌ها به آهنگ‌هایشان")));
      if (!people.length) more.appendChild(node("p", "an-empty", tr("No signed posts yet.", "هنوز پست امضاشده‌ای نیست.")));
      else {
        var cards = node("ol", "an-people");
        people.forEach(function (p, i) {
          var li = node("li", "an-person");
          li.tabIndex = 0;
          li.setAttribute("role", "button");
          li.setAttribute("aria-expanded", "false");
          var top = node("div", "an-person-top");
          top.appendChild(node("span", "an-person-rank", String(i + 1)));
          var nm = node("b", "an-person-name", p.name);
          nm.dir = "auto";
          top.appendChild(nm);
          top.appendChild(node("span", "an-person-hint"));
          li.appendChild(top);
          var body = node("div", "an-person-body");
          li.appendChild(body);
          function line(text, soft) { return body.appendChild(node("p", "an-person-line" + (soft ? " an-person-line--soft" : ""), text)); }
          function songs(title, list, unit) {
            body.appendChild(node("div", "an-person-h", title));
            if (!list || !list.length) { line(tr("None yet", "هنوز هیچ"), true); return; }
            var ol = node("ol", "an-rank");
            list.forEach(function (s2) {
              var r = node("li");
              var t = node("bdi", "an-rank-name", s2.title);
              r.appendChild(t);
              r.appendChild(node("b", "", s2.n + " " + unit));
              ol.appendChild(r);
            });
            body.appendChild(ol);
          }
          function summary() {
            body.replaceChildren();
            line(tr(p.songs + (p.songs === 1 ? " song posted" : " songs posted") + " · " + (p.played || 0) + " played",
                    p.songs + " آهنگ گذاشته · " + (p.played || 0) + " پخش شده"));
            line(tr("Played " + p.plays + (p.plays === 1 ? " time" : " times") + " in all", "روی هم " + p.plays + " بار پخش شده"));
            var react = node("p", "an-person-line an-person-react");
            react.innerHTML = '<span><svg class="icon icon--sm" aria-hidden="true"><use href="#i-like"/></svg></span><span><svg class="icon icon--sm" aria-hidden="true"><use href="#i-dislike"/></svg></span>';
            react.firstChild.appendChild(document.createTextNode(" " + (p.likes || 0) + tr(" liked", " پسند")));
            react.lastChild.appendChild(document.createTextNode(" " + (p.dislikes || 0) + tr(" disliked", " رد")));
            body.appendChild(react);
            if (p.kept != null) {
              var pct = Math.round(p.kept * 100);
              var meter = node("div", "an-person-meter");
              var track = node("span", "an-hb-track"), fill = node("i");
              fill.style.width = pct + "%";
              track.appendChild(fill);
              meter.appendChild(track);
              meter.appendChild(node("span", "", tr(pct + "% heard to the end", pct + "٪ تا آخر شنیده شده")));
              body.appendChild(meter);
            }
            line(tr(p.saves + (p.saves === 1 ? " download" : " downloads"), p.saves + " دانلود"), true);
            li.querySelector(".an-person-hint").textContent = tr("Songs ›", "آهنگ‌ها ‹");
          }
          function detail() {
            body.replaceChildren();
            songs(tr("Most liked songs", "پسندیده‌ترین آهنگ‌ها"), p.liked, tr("likes", "پسند"));
            songs(tr("Most disliked songs", "آهنگ‌های بیشتر ردشده"), p.disliked, tr("dislikes", "نپسندیدن"));
            li.querySelector(".an-person-hint").textContent = tr("‹ Back", "بازگشت ›");
          }
          // a tap (or Enter / Space) switches between the summary and the songs
          function flip() {
            var open = li.getAttribute("aria-expanded") !== "true";
            li.setAttribute("aria-expanded", String(open));
            li.classList.remove("is-switching");
            void li.offsetWidth;                 // (restart the fade)
            li.classList.add("is-switching");
            if (open) detail(); else summary();
          }
          li.addEventListener("click", flip);
          li.addEventListener("keydown", function (e) {
            if (e.target === li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); flip(); }
          });
          summary();
          cards.appendChild(li);
        });
        more.appendChild(cards);
      }
      if (P.unsigned) {
        more.appendChild(node("p", "an-note", tr(P.unsigned + " song" + (P.unsigned === 1 ? " doesn't" : "s don't") +
          " say who posted it. Turn on “Sign messages” in the channel's settings and new posts carry the admin's name.",
          P.unsigned + " آهنگ نام فرستنده را ندارد. «امضای پیام‌ها» را در تنظیمات کانال روشن کنید تا پست‌های تازه نام ادمین را داشته باشند.")));
      }
    }

    function renderSaves(aud) {
      var n = aud.notes || { total: 0, series: [], flights: 0, countries: [], waiting: [] };
      var waiting = n.waiting || [];
      setText($("an-saves"), String(n.total || 0));
      setText($("an-saves-sub"), waiting.length + tr(" waiting", " در انتظار") + (n.full ? tr(" · sky full", " · آسمان پر است") : "") + " · " + (n.flights || 0) + tr(" skywritten", " بار در آسمان"));
      var starts = aud.buckets || [];
      columns($("an-saves-chart"), (n.series || []).map(function (v, i) {
        return { v: v, label: starts[i] ? bucketLabel(starts[i], i, i === 0) : "", tip: (starts[i] ? bucketName(starts[i]) + ": " : "") + v + tr(v === 1 ? " note" : " notes", " یادداشت") };
      }), { label: tr("Flamingo notes ", "یادداشت‌های فلامینگو ") + rangeWord(), noAxis: true });
      var more = $("an-saves-more");
      more.replaceChildren();
      more.appendChild(node("h3", "an-h", tr("Waiting to fly", "در انتظار پرواز")));
      if (!waiting.length) more.appendChild(node("p", "an-empty", tr("No notes right now.", "الان یادداشتی نیست.")));
      else {
        var ul = node("ul", "an-list");
        waiting.forEach(function (w) {
          var li = node("li");
          var t = node("span", "an-name", w.text); t.dir = "auto";
          li.appendChild(t);
          li.appendChild(node("b", "", Math.max(0, Math.round((Date.now() / 1000 - w.created) / 60)) + tr(" min", " دقیقه")));
          ul.appendChild(li);
        });
        more.appendChild(ul);
      }
      if ((n.countries || []).length) {
        more.appendChild(node("h3", "an-h", tr("Notes by country", "یادداشت‌ها به تفکیک کشور")));
        var cl = node("ul", "an-list");
        n.countries.forEach(function (c) {
          var li = node("li");
          li.appendChild(node("span", "an-flag", flag(c.cc)));
          li.appendChild(node("span", "an-name", regionName(c.cc)));
          li.appendChild(node("b", "", String(c.n)));
          cl.appendChild(li);
        });
        more.appendChild(cl);
      }
    }

    function renderCompare() {
      var cmp = data.compare || [];
      lines($("an-compare-chart"), cmp.map(function (c) { return fmtL(new Date(c.date + "T12:00:00"), { weekday: "narrow" }); }), [
        { name: tr("This week", "این هفته"), tone: "main", values: cmp.map(function (c) { return c.this; }) },
        { name: tr("Last week", "هفته‌ی قبل"), tone: "ref", values: cmp.map(function (c) { return c.last; }) }
      ], tr("Average listeners each day, this week and last", "میانگین شنونده‌ها در هر روز، این هفته و هفته‌ی قبل"));
      function avg(key) { var v = cmp.map(function (c) { return c[key]; }).filter(function (x) { return x != null; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; }
      var a = avg("this"), b = avg("last");
      setText($("an-compare-sub"), a != null && b ? (a >= b ? "+" : "−") + Math.abs(Math.round((a / b - 1) * 100)) + tr("% on last week", "٪ نسبت به هفته‌ی قبل") : tr("Not enough data yet", "هنوز داده‌ی کافی نیست"));
      var more = $("an-compare-more");
      more.replaceChildren();
      var tbl = node("div", "an-table an-table--3");
      var head = node("div", "an-tr an-tr--head");
      [tr("Day", "روز"), tr("This week", "این هفته"), tr("Last week", "هفته‌ی قبل")].forEach(function (h) { head.appendChild(node("span", "", h)); });
      tbl.appendChild(head);
      cmp.forEach(function (c) {
        var r = node("div", "an-tr");
        r.appendChild(node("span", "an-name", fmtL(new Date(c.date + "T12:00:00"), { weekday: "short", day: "numeric", month: "short" })));
        r.appendChild(node("span", "an-num", n0(c.this)));
        r.appendChild(node("span", "an-num", n0(c.last)));
        tbl.appendChild(r);
      });
      more.appendChild(tbl);
    }

    /* ---------- tiles: open to the details ---------- */
    tiles.forEach(function (t) {
      t.addEventListener("click", function (e) {
        if (e.target.closest(".an-more") && t === openTile) return;   // using the details
        toggle(t);
      });
      t.addEventListener("keydown", function (e) {
        if (e.target !== t) return;
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(t); }
        else if (e.key === "Escape" && t === openTile) { e.preventDefault(); toggle(t); }
      });
    });

    // Open / close with a FLIP: every tile glides from where it was to where it lands
    function toggle(t) {
      var next = t === openTile ? null : t;
      var before = tiles.map(function (x) { return x.getBoundingClientRect(); });
      if (openTile) { openTile.classList.remove("is-open"); openTile.setAttribute("aria-expanded", "false"); }
      openTile = next;
      if (next) { next.classList.add("is-open"); next.setAttribute("aria-expanded", "true"); }
      if (data) renderAll();                          // drawn at the new size (the heat grid shows every hour when open)
      if (!perf.isLite() && !perf.reducedMotion && typeof tiles[0].animate === "function") {
        tiles.forEach(function (x, i) {
          var a = before[i], b2 = x.getBoundingClientRect();
          if (!a.width || !b2.width) return;
          var dx = a.left - b2.left, dy = a.top - b2.top, sx = a.width / b2.width, sy = a.height / b2.height;
          if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
          x.animate([
            { transformOrigin: "0 0", transform: "translate(" + dx + "px," + dy + "px) scale(" + sx + "," + sy + ")" },
            { transformOrigin: "0 0", transform: "none" }
          ], { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
        });
      }
      if (next) setTimeout(function () { try { next.scrollIntoView({ block: "nearest", behavior: perf.reducedMotion ? "auto" : "smooth" }); } catch (e) { /* ignore */ } }, 200);
    }

    // range: day / week / month for every tile at once
    $("an-range").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-range]");
      if (!b || b.dataset.range === range) return;
      range = b.dataset.range;
      Array.prototype.forEach.call($("an-range").querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      loadStats();
    });

    // the charts are drawn to the size of their box: again when a box changes size
    if ("ResizeObserver" in window) {
      var redraw = 0;
      var ro = new ResizeObserver(function () {
        cancelAnimationFrame(redraw);
        redraw = requestAnimationFrame(function () { if (data) renderAll(); });
      });
      Array.prototype.forEach.call(root.querySelectorAll(".an-chart"), function (el) { ro.observe(el); });
    }

    /* ---------- tiers ---------- */
    var TIER_PAGE = 30;
    // tiers (controller/rank.py): star 2 (two weeks, then 1), 1, 0 where every song starts, -1, blocked -2
    var TIER_KEYS = [2, 1, 0, -1, -2];
    var TIER_NAMES = { 2: "★ Star", 1: "Tier 1", 0: "Tier 0", "-1": "Tier −1", "-2": "Blocked" };
    var TIER_SEND = { 2: "star", 1: "1", 0: "0", "-1": "-1", "-2": "blocked" };
    var TIER_TONE = { 2: 1, 1: 2, 0: 3, "-1": 4, "-2": 5 };      // (the old tiers' colours: star darkest, blocked gray)
    function tierName(k) {
      return k === 2 ? tr("★ Star", "★ ستاره") : k === -2 ? tr("Blocked", "مسدود") : tr("Tier ", "رده‌ی ") + String(k).replace("-", "−");
    }
    function loadTracks() {
      return api.get("/api/curator/tracks").then(function (r) {
        tracksAt = Date.now();
        var key = JSON.stringify(r.items || []);
        if (key === tracksKey) return;
        tracksKey = key;
        tracks = r.items || [];
        renderTiers();
      })
        .catch(function (ex) { if (ex.status !== 403) log.add("error", ex.message); });
    }
    // The Rotation tile: a summary per tier (closed: one line; open: a breakdown beside the
    // radar), then the songs, filtered by tier, searched and sorted, each with its numbers
    var tierFilter = null, shownCap = TIER_PAGE;
    function ic(name) { return '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }
    function renderTiers() {
      var counts = { 2: 0, 1: 0, 0: 0, "-1": 0, "-2": 0 };
      tracks.forEach(function (t) { counts[t.tier] = (counts[t.tier] || 0) + 1; });
      var total = tracks.length;
      setText($("an-tiers-sub"), total ? total.toLocaleString() + tr(" songs · stars play most, for two weeks", " آهنگ · ستاره‌ها دو هفته بیشترین پخش را دارند") : tr("No songs yet", "هنوز آهنگی نیست"));

      // songs in each tier, star (plays most) darkest; blocked in gray
      columns($("an-tiers-chart"), TIER_KEYS.map(function (k) {
        return { v: counts[k], label: tierName(k), tone: k === -2 ? "ref" : "t" + TIER_TONE[k],
                 tip: tierName(k) + (k === 2 ? tr(" (plays most, two weeks)", " (بیشترین پخش، دو هفته)") : "") + ": " + counts[k].toLocaleString() + tr(" songs", " آهنگ") };
      }), { label: tr("Songs in each tier", "آهنگ‌ها در هر رده"), allLabels: true, valueEach: true });

      // tier chips
      var chips = document.createDocumentFragment();
      [null].concat(TIER_KEYS).forEach(function (k) {
        var c = node("button", "rot-chip");
        c.type = "button";
        c.dataset.tier = k === null ? "all" : String(k);
        c.setAttribute("aria-pressed", String(tierFilter === k));
        c.appendChild(document.createTextNode(k !== null ? tierName(k) : tr("All", "همه")));
        c.appendChild(node("b", "", (k !== null ? counts[k] : total).toLocaleString()));
        chips.appendChild(c);
      });
      $("tiers-bar").replaceChildren(chips);

      // the songs
      var q = $("tiers-search").value.trim().toLowerCase();
      var sort = $("tiers-sort").value;
      var items = tracks.filter(function (t) {
        return (tierFilter === null || t.tier === tierFilter) && (!q || t.title.toLowerCase().indexOf(q) !== -1);
      });
      function rate(t) { return t.plays ? t.skips / t.plays : 0; }
      items.sort(function (x, y) {
        if (sort === "title") return x.title.localeCompare(y.title);
        var a2 = sort === "rate" ? rate(x) : (x[sort] || 0), b2 = sort === "rate" ? rate(y) : (y[sort] || 0);
        return b2 - a2 || x.title.localeCompare(y.title);
      });
      var list = document.createDocumentFragment();
      items.slice(0, q ? items.length : shownCap).forEach(function (t) {
        var row = node("div", "tier-row");
        row.dataset.id = String(t.id);
        var body = node("div", "tier-row-body");
        var head = node("span", "rot-head");
        head.appendChild(node("span", "tier-title", t.title));
        if (tierFilter === null) head.appendChild(node("em", "rot-tier rot-tier--" + TIER_TONE[t.tier], t.tier === 2 || t.tier === -2 ? tierName(t.tier) : tr("T", "ر") + String(t.tier).replace("-", "−")));
        body.appendChild(head);
        var st = node("span", "rot-stats");
        st.innerHTML =
          "<i title=\"" + tr("Plays", "پخش") + "\">" + ic("play") + (t.plays || 0) + "</i>" +
          "<i title=\"" + tr("Downloads", "دانلود") + "\">" + ic("download") + (t.saves || 0) + "</i>" +
          "<i title=\"" + tr("Dislikes", "نپسندیدن‌ها") + "\">" + ic("dislike") + (t.votes || 0) + "</i>" +
          "<i title=\"" + tr("Times skipped", "دفعات رد") + "\">" + ic("next") + (t.skips || 0) + "</i>";
        body.appendChild(st);
        var r = rate(t), rb = node("span", "rot-rate");
        rb.title = Math.round(r * 100) + tr("% of plays skipped", "٪ پخش‌ها رد شد");
        rb.appendChild(node("b"));
        rb.firstChild.style.width = Math.min(100, Math.round(r * 100)) + "%";
        body.appendChild(rb);
        row.appendChild(body);
        var k = t.tier;
        row.appendChild(tierBtn("up", tr("Move up to ", "بالا ببر به ") + tierName(k + 1), k >= 1));
        row.appendChild(tierBtn("down", k === -1 ? tr("Block", "مسدود کن") : tr("Move down to ", "پایین ببر به ") + tierName(k - 1), k === -2));
        var star = tierBtn("star", k === 2 ? tr("A star until ", "ستاره تا ") + new Date(t.starUntil * 1000).toLocaleDateString(studioLang === "fa" ? "fa-IR" : undefined, { day: "numeric", month: "short" }) + tr(". Tap to give it two weeks from today", ". برای دو هفته از امروز بزنید")
                                       : tr("Make it a star for two weeks", "ستاره کن برای دو هفته"), false);
        if (k === 2) star.classList.add("is-on");
        row.appendChild(star);
        list.appendChild(row);
      });
      if (!q && items.length > shownCap) {
        var more = node("button", "tier-more", tr("Show " + Math.min(TIER_PAGE * 4, items.length - shownCap) + " more of " + items.length.toLocaleString(), Math.min(TIER_PAGE * 4, items.length - shownCap) + " تای دیگر از " + items.length.toLocaleString()));
        more.type = "button";
        list.appendChild(more);
      }
      if (!items.length) list.appendChild(node("p", "tiers-empty", tracks.length ? tr("No song matches.", "آهنگی پیدا نشد.") : tr("Songs appear here after they've played once.", "آهنگ‌ها بعد از اولین پخش اینجا می‌آیند.")));
      $("tiers-list").replaceChildren(list);
    }
    function tierBtn(kind, label2, disabled) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "tier-btn";
      b.dataset.act = kind;
      b.setAttribute("aria-label", label2);
      b.title = label2;
      b.disabled = !!disabled;
      b.innerHTML = '<svg class="icon icon--sm"><use href="#i-' + kind + '"/></svg>';
      return b;
    }
    $("tiers-bar").addEventListener("click", function (e) {
      var c = e.target.closest(".rot-chip");
      if (!c) return;
      tierFilter = c.dataset.tier === "all" ? null : +c.dataset.tier;
      shownCap = TIER_PAGE;
      renderTiers();
    });
    $("tiers-sort").addEventListener("change", function () { shownCap = TIER_PAGE; renderTiers(); });
    $("tiers-list").addEventListener("click", function (e) {
      if (e.target.closest(".tier-more")) { shownCap += TIER_PAGE * 4; renderTiers(); return; }
      var b = e.target.closest(".tier-btn");
      if (!b || b.disabled) return;
      var id = +b.closest(".tier-row").dataset.id;
      var t = tracks.filter(function (x) { return x.id === id; })[0];
      if (!t) return;
      var to = b.dataset.act === "up" ? t.tier + 1 : b.dataset.act === "down" ? t.tier - 1 : 2;
      var change = { tier: TIER_SEND[to] };
      b.disabled = true;
      api.post("/api/curator/tracks/" + id, change).then(function (upd) {
        // keep this song's listener numbers (the update answer only has the tier fields)
        tracks = tracks.map(function (x) { return x.id === id ? Object.assign({}, x, upd) : x; });
        renderTiers();
        log.add("ok", "“" + upd.title + "” is now " + TIER_NAMES[upd.tier] + (upd.tier === 2 ? " for two weeks" : ""));
      }).catch(function (ex) {
        b.disabled = false;
        log.add("error", ex.message || "Couldn't change the tier");
      });
    });
    $("tiers-search").addEventListener("input", renderTiers);

    function opened() {
      placeNotes();
      root.hidden = !isCurator();
      if (root.hidden) return;
      open = true;
      var now = Date.now();
      if (!data || now - statsAt > 60000) loadStats();
      if (!tracks.length || now - tracksAt > 60000) loadTracks();
      pollLive();
      clearInterval(livePoll); clearInterval(statsPoll);
      livePoll = setInterval(function () { if (!document.hidden) pollLive(); }, 5000);
      statsPoll = setInterval(function () { if (!document.hidden) loadStats(); }, 60000);
    }
    // Background preparation: data, before the studio opens
    function prewarm() {
      if (warm || !isCurator()) return warm;
      root.hidden = false;
      placeNotes();
      warm = Promise.all([loadStats(), loadTracks()]).catch(function () { warm = null; });
      return warm;
    }
    // Called when a flip ends
    studioLangHooks.push(function () { if (data) renderAll(); if (tracks.length) renderTiers(); });
    function settled() { if (open && data) renderAll(); }   // (drawn to size once the card has turned)
    function closed() {
      open = false;
      clearInterval(livePoll); clearInterval(statsPoll);
    }
    function refreshRole() {
      placeNotes();
      root.hidden = !isCurator();
      if (root.hidden) { closed(); warm = null; statsKey = tracksKey = ""; data = null; tracks = []; }
    }
    return { opened: opened, closed: closed, refreshRole: refreshRole, prewarm: prewarm, settled: settled };
  })();

