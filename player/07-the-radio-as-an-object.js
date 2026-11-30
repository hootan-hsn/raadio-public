  /* ---------------- Wear: dirt and scratches where this listener taps ----------------
     Every press wears the key a little. A press leaves a faint fingerprint exactly where
     the finger landed, which darkens in slowly over a few seconds; presses in the same spot
     build up. At the same time the key's grime and the scratches on its metal icon deepen
     with the number of presses, so dirt and scratches grow together: a key pressed a few
     times looks barely used, one pressed every day looks worn. Everything starts clean
     again at the start of each month. Kept on this device only (localStorage); drawn as the
     mask of the key's grime layer (styles: .controls .neu-btn::after) and the opacity of the
     icon's scratch layers. */
  (function setupWear() {
    var KEY = "raadio.wear", MAX_PER_KEY = 40, GROW_MS = 4500;
    var keys = { skip: $("skip-btn"), play: $("play-btn"), save: $("save-btn"), auth: $("auth-btn"), guide: $("guide-icon") };
    var ICONS = { auth: true, guide: true };      // no key under them: the grime goes on the icon itself
    try { localStorage.removeItem("raadio.smudges"); } catch (e) { /* the old, fading kind */ }
    function month() { var d = new Date(); return d.getFullYear() + "-" + (d.getMonth() + 1); }
    function blank() { return { m: month(), n: { skip: 0, play: 0, save: 0, auth: 0, guide: 0 }, marks: [] }; }
    var st;
    try { st = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { st = null; }
    if (!st || typeof st !== "object" || !Array.isArray(st.marks) || !st.n) st = blank();
    function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* private mode */ } }
    function newMonth() { if (st.m !== month()) { st = blank(); save(); return true; } return false; }
    // how worn a key is, 0..1: slow at first, ~half after 60 presses, nearly fully after 200
    function wear(name) { return 1 - Math.exp(-(st.n[name] || 0) / 85); }

    function render(name) {
      var el = keys[name];
      if (!el) return false;
      var dark = document.body.classList.contains("dark-mode");
      if (ICONS[name]) {                          // login and guide icons: scratches and grime on the gold
        var wi = wear(name);
        Array.prototype.forEach.call(el.querySelectorAll(".k-wear--scratch"), function (u) { u.style.opacity = ((dark ? 0.2 : 0.1) + (dark ? 0.6 : 0.5) * wi).toFixed(3); });
        Array.prototype.forEach.call(el.querySelectorAll(".k-wear--grime"), function (u) { u.style.opacity = (0.08 + 0.7 * wi).toFixed(3); });
        return false;
      }
      var now = Date.now(), layers = [], growing = false;
      st.marks.forEach(function (m) {
        if (m.k !== name) return;
        var g = Math.min(1, (now - m.t) / GROW_MS);            // darkens in slowly
        if (g < 1) growing = true;
        g = g * g * (3 - 2 * g);
        var a = 0.32 * g, r = m.r || 15;
        if (a < 0.01) return;
        layers.push("radial-gradient(" + r.toFixed(1) + "px " + (r * 0.82).toFixed(1) + "px at " + m.x.toFixed(1) + "% " + m.y.toFixed(1) +
          "%, rgba(0,0,0," + a.toFixed(3) + ") 0, rgba(0,0,0," + (a * 0.6).toFixed(3) + ") 50%, rgba(0,0,0,0) 100%)");
      });
      el.style.setProperty("--smudge", layers.length ? layers.join(",") : "linear-gradient(transparent, transparent)");
      var w = wear(name);
      el.style.setProperty("--wear", w.toFixed(3));
      // the icon's scratches deepen with the same wear
      var uses = el.querySelectorAll(".metal-icon .k-layer");
      // (at night the scratches show more: there's less light on the gold to hide them)
      if (uses[0]) uses[0].style.opacity = (dark ? 0.18 + 0.62 * w : 0.05 + 0.45 * w).toFixed(3);   // scratches, always there
      if (uses[2]) uses[2].style.opacity = (dark ? 0.55 + 0.45 * w : 0.25 + 0.75 * w).toFixed(3);   // scratches catching the light
      return growing;
    }
    var growTimer = 0;
    function renderAll() {
      newMonth();
      var growing = false;
      Object.keys(keys).forEach(function (k) { growing = render(k) || growing; });
      clearTimeout(growTimer);
      if (growing) growTimer = setTimeout(renderAll, 250);
    }
    Object.keys(keys).forEach(function (name) {
      var el = keys[name];
      if (!el) return;
      el.addEventListener("pointerdown", function (e) {
        var b = el.getBoundingClientRect();
        if (!b.width || !b.height) return;
        newMonth();
        var hero = name === "play";
        st.n[name] = (st.n[name] || 0) + 1;
        st.marks.push({
          k: name, t: Date.now(),
          x: Math.max(4, Math.min(96, (e.clientX - b.left) / b.width * 100)),
          y: Math.max(4, Math.min(96, (e.clientY - b.top) / b.height * 100)),
          r: (hero ? 17 : 13) + Math.random() * 5                // fingers aren't all the same
        });
        // keep the newest prints per key (the wear itself keeps counting)
        var mine = st.marks.filter(function (m) { return m.k === name; });
        if (mine.length > MAX_PER_KEY) {
          var drop = mine[0];
          st.marks = st.marks.filter(function (m) { return m !== drop; });
        }
        save();
        renderAll();
      });
    });
    renderAll();
    setInterval(renderAll, 3600000);                             // a new month starts clean
    new MutationObserver(renderAll).observe(document.body, { attributes: true, attributeFilter: ["class"] });   // light / dark
  })();

  /* ---------------- The radio fits the screen, and the page never scrolls ----------------
     Measures the radio side as it naturally lays out. If it's taller than the space on
     screen (short phones, browser bars), it takes the next more compact step (fit-1 .. 3,
     styles: "The radio never scrolls") until it fits; then the page is locked so it
     can't be dragged up and down. Rechecked when the screen size changes. */
  (function fitRadio() {
    var de = document.documentElement, front = document.querySelector(".face--front"), stage = document.querySelector(".stage");
    if (!front || !stage) return;
    var LEVELS = ["fit-1", "fit-2", "fit-3"], timer = 0;
    function natural() {
      var was = front.style.minHeight;
      front.style.minHeight = "0px";
      var h = front.offsetHeight;
      front.style.minHeight = was;
      return h;
    }
    function room() {
      var cs = getComputedStyle(stage);
      var vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      return vh - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 6;   // a little room for the float
    }
    function fit() {
      LEVELS.forEach(function (c) { de.classList.remove(c); });
      var level = 0, ok = natural() <= room();
      while (!ok && level < LEVELS.length) {
        de.classList.add(LEVELS[level++]);
        ok = natural() <= room();
      }
      de.classList.toggle("no-scroll", ok);
      if (ok) window.scrollTo(0, 0);
    }
    // The top row lines up with the display window too: the name plate's left edge on the
    // window's left edge, the login icon's drawn right edge on its right edge (each drawing
    // has a little margin inside its box, so this goes by what's actually drawn)
    var np = document.querySelector(".face--front .nameplate"), auth = $("auth-btn");
    function align() {
      var plate = front.querySelector(".plate");
      if (!plate || !plate.offsetWidth) return;
      var pr = plate.getBoundingClientRect();
      try {
        var svg = np && np.querySelector("svg"), body = svg && svg.querySelector("rect");
        if (body) {
          np.style.marginLeft = "";
          var m = body.getScreenCTM(), bb = body.getBBox();
          var left = m ? bb.x * m.a + m.e : null;
          if (left != null && Math.abs(left - pr.left) < 20) np.style.marginLeft = (parseFloat(getComputedStyle(np).marginLeft) - (left - pr.left)).toFixed(2) + "px";
        }
        var icon = auth && auth.querySelector("svg"), use = icon && icon.querySelector("use");
        if (use && auth.offsetWidth) {
          auth.style.marginRight = "";
          var m2 = use.getScreenCTM(), ub = use.getBBox();
          var right = m2 ? (ub.x + ub.width) * m2.a + m2.e : null;
          if (right != null && Math.abs(pr.right - right) < 24) auth.style.marginRight = (parseFloat(getComputedStyle(auth).marginRight) - (pr.right - right)).toFixed(2) + "px";
        }
        // and the guide book at the bottom: its drawn left edge on the window's left edge
        var gi = $("guide-icon"), gsvg = gi && !gi.hidden && gi.querySelector("svg"), guse = gsvg && gsvg.querySelector("use");
        if (guse) {
          gsvg.style.marginLeft = "0px";
          var m3 = guse.getScreenCTM(), gb = guse.getBBox();
          var gl = m3 ? gb.x * m3.a + m3.e : null;
          if (gl != null && Math.abs(gl - pr.left) < 16) gsvg.style.marginLeft = (pr.left - gl).toFixed(2) + "px";
        }
      } catch (e) { /* leave the CSS spacing */ }
    }
    var gIcon = $("guide-icon");
    if (gIcon && "MutationObserver" in window) new MutationObserver(function () { soon(); }).observe(gIcon, { attributes: true, attributeFilter: ["hidden"] });
    function soon() { clearTimeout(timer); timer = setTimeout(function () { fit(); align(); }, 120); }
    window.addEventListener("resize", soon);
    window.addEventListener("orientationchange", soon);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", soon);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(soon);
    window.addEventListener("load", soon);
    fit();
    align();
  })();

  /* ---------------- Tilt the phone, move the light ----------------
     On phones, the card's one light (the logo shine, the metal key shines, and through the
     shine the glass reflections) follows how the phone is tilted instead of sweeping on its
     own: tip it left and right and the light slides across, like a real reflection. The
     CSS sweep animations are simply held at the matching point of their 7 s loop. Whatever
     angle the phone rests at counts as the middle (it slowly re-centres), so holding it
     naturally doesn't park the light at an edge. iPhones ask once for motion access, on the
     first tap. Off on desktops, with reduced motion and in the lighter mode. */
  (function setupTilt() {
    if (!("DeviceOrientationEvent" in window)) return;
    if (!window.matchMedia || !matchMedia("(pointer: coarse)").matches) return;
    var SEL = ".face--front .np-shine, .face--front .k-shine";
    var HALF = 3500;                     // the sweeps go there (0 -> 3.5 s) and back
    var RANGE = 22;                      // degrees of tilt from one side to the middle
    var base = null, target = 0.5, shown = 0.5, live = false, anims = [], found = 0, raf = 0, lastEvent = 0, lastDraw = 0, watch = 0;

    function allowed() { return !perf.reducedMotion && !perf.isLite() && !document.hidden; }
    function screenAngle() {
      var a = (screen.orientation && typeof screen.orientation.angle === "number") ? screen.orientation.angle : (window.orientation || 0);
      return ((a % 360) + 360) % 360;
    }
    function onTilt(e) {
      if (e.gamma == null || e.beta == null) return;
      var a = screenAngle();
      // left/right tilt as the viewer sees it, whichever way the phone is turned
      var x = a === 90 ? e.beta : a === 270 ? -e.beta : a === 180 ? -e.gamma : e.gamma;
      if (Math.abs(x) > 80) return;                       // lying flat and flipping: ignore
      if (base == null) base = x;
      base += (x - base) * 0.004;                         // slowly re-centre on how it's held
      var d = Math.max(-RANGE, Math.min(RANGE, x - base));
      target = 0.5 + d / (2 * RANGE);
      lastEvent = performance.now();
      if (!live) {
        live = true; shown = target;
        // nothing coming in for a while (sensor off, page in the background): give the sweep back
        watch = setInterval(function () { if (performance.now() - lastEvent > 4000 || !allowed()) release(); }, 2000);
      }
      if (!raf && (Math.abs(target - shown) > 0.003 || !anims.length)) raf = requestAnimationFrame(step);   // first reading: take the light over
    }
    function grab() {
      anims = [];
      Array.prototype.forEach.call(document.querySelectorAll(SEL), function (el) {
        if (el.getAnimations) el.getAnimations().forEach(function (an) { anims.push(an); });
      });
      found = performance.now();
    }
    function release() {
      anims.forEach(function (an) { try { an.play(); } catch (x) { /* gone */ } });
      anims = [];
      live = false;
      base = null;
      clearInterval(watch);
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }
    // eases the light towards the tilt at ~30 fps, and stops as soon as it has caught up
    function step(t) {
      raf = 0;
      if (!live || !allowed()) return;
      if (t - lastDraw < 30) { raf = requestAnimationFrame(step); return; }
      var dt = Math.min(100, t - (lastDraw || t - 33));
      lastDraw = t;
      if (t - found > 1000 || !anims.length) grab();                   // icons can be redrawn
      shown += (target - shown) * (1 - Math.pow(0.78, dt / 33));
      if (Math.abs(target - shown) < 0.003) shown = target;
      var at = shown * HALF;
      anims.forEach(function (an) {
        try { if (an.playState !== "paused") an.pause(); an.currentTime = at; } catch (x) { /* gone */ }
      });
      if (shown !== target) raf = requestAnimationFrame(step);
    }
    function listen() { window.addEventListener("deviceorientation", onTilt, { passive: true }); }

    // iPhones: motion access has to be asked for from a tap
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      var ask = function () {
        document.removeEventListener("click", ask, true);
        DeviceOrientationEvent.requestPermission().then(function (r) { if (r === "granted") listen(); }).catch(function () { /* said no */ });
      };
      document.addEventListener("click", ask, true);
    } else {
      listen();
    }
    document.addEventListener("visibilitychange", function () { if (document.hidden && live) release(); });
    perf.onChange(function () { if (!allowed() && live) release(); });
  })();

  /* ---------------- Sound effects for the paper and the card ----------------
     Made on the spot with Web Audio (no files): the guide's paper crinkles as each fold
     turns and creases flat at the end, and swishes as it flies to (or from) its key; the
     radio turning over to the studio whooshes past edge-on and lands with a soft knock. */
  var sfx = (function () {
    var ctx = null, out = null, noise = null;
    function setup() {
      if (ctx) { if (ctx.state === "suspended") { try { ctx.resume(); } catch (e) { /* ignore */ } } return ctx; }
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 4;
      out = ctx.createGain(); out.gain.value = 1.1;
      out.connect(comp); comp.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      var d = noise.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return ctx;
    }
    function ok() { return !perf.reducedMotion && setup(); }
    // a burst of noise through a filter, with an envelope
    function hiss(at, dur, type, f0, f1, q, peak, attack) {
      var src = ctx.createBufferSource(); src.buffer = noise;
      var flt = ctx.createBiquadFilter(); flt.type = type; flt.Q.value = q;
      flt.frequency.setValueAtTime(f0, at); flt.frequency.exponentialRampToValueAtTime(f1, at + dur);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(peak, at + (attack || dur * 0.4));
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      src.connect(flt); flt.connect(g); g.connect(out);
      src.start(at, Math.random() * 0.5, dur + 0.05);
    }
    function tone(at, dur, f0, f1, peak) {
      var o = ctx.createOscillator(); o.type = "sine";
      o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(peak, at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g); g.connect(out); o.start(at); o.stop(at + dur + 0.02);
    }
    return {
      // one fold of the paper turning over (folding = creased flat at the end)
      paper: function (ms, folding) {
        if (!ok()) return;
        var t = ctx.currentTime + 0.01, D = ms / 1000;
        hiss(t, D * 0.95, "lowpass", 700, 3200, 0.7, 0.07, D * 0.55);          // the sheet moving through air
        var n = Math.round(D * 26);
        for (var i = 0; i < n; i++) {                                         // crinkles, thicker toward the end
          var at = t + D * Math.pow(Math.random(), 0.7) * 0.92;
          hiss(at, 0.012 + Math.random() * 0.035, "bandpass", 2400 + Math.random() * 3800, 1800 + Math.random() * 2500, 1.6, 0.04 + Math.random() * 0.1, 0.002);
        }
        if (folding) {                                                         // pressed flat: the crease
          hiss(t + D * 0.94, 0.07, "lowpass", 1100, 400, 0.8, 0.22, 0.004);
          tone(t + D * 0.94, 0.06, 150, 90, 0.12);
        } else {
          hiss(t + D * 0.9, 0.1, "lowpass", 900, 450, 0.7, 0.18, 0.01);      // opening out: a soft flap
        }
      },
      // the folded paper flying to its key (or back out of it)
      whisk: function (ms) {
        if (!ok()) return;
        var t = ctx.currentTime + 0.01, D = (ms || 500) / 1000;
        hiss(t, D, "bandpass", 1600, 500, 1.1, 0.08, D * 0.35);
      },
      // the radio card turning over: a whoosh past edge-on, then it lands
      flip: function (ms) {
        if (!ok()) return;
        var t = ctx.currentTime + 0.01, D = (ms || 700) / 1000, mid = D * 0.43;
        hiss(t, mid, "bandpass", 300, 1700, 0.9, 0.16, mid * 0.9);
        hiss(t + mid, D - mid, "bandpass", 1700, 420, 0.9, 0.12, 0.02);
        tone(t + D, 0.09, 210, 140, 0.16);                                     // the soft knock as it settles
        hiss(t + D, 0.02, "highpass", 2500, 2000, 0.7, 0.05, 0.002);
      }
    };
  })();

