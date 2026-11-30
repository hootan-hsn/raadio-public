  /* ---------------- Glass (three.js) ----------------
     The display and the waveform sit behind a real slab of glass, drawn with three.js
     over each panel:
       - reflection strength from the glass's index of refraction (Fresnel, n = 1.5):
         ~4% face-on, rising steeply at grazing angles and on the bevelled edges
       - thickness: light entering bends (Snell's law); the longer slanted path through
         the edges absorbs more, so the rim darkens and tints like thick glass
       - the card's one moving light reflects off the face and wraps around the bevel as
         it reaches the edge; edges split colour slightly (dispersion) and glow where
         light is trapped inside (total internal reflection)
       - the waveform's bars are refracted through the glass: they bend at the edges
       - fine scratches are dents in the surface that catch the light
     The browser can't hand page text to WebGL, so the display's text is reflected over
     and tinted, not bent. Lite mode / no WebGL: the CSS glass stays. */
  var glass = (function () {
    var VERT = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
    var FRAG = [
      "precision highp float;",
      "varying vec2 vUv;",
      "uniform vec2 uSize; uniform float uRadius, uBevel, uThick, uIor, uBeam, uDark, uHas, uDpr;",
      "uniform vec2 uTilt; uniform vec3 uWell; uniform vec4 uCRect;",
      "uniform sampler2D uScratch, uContent;",
      "float sdRR(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r; }",
      // the room the glass reflects: a warm ceiling, darker floor, and the card's light strip
      "vec3 env(vec3 r, vec2 p) {",
      "  float up = clamp(r.y * 0.5 + 0.5, 0.0, 1.0);",
      "  vec3 amb = mix(vec3(0.20, 0.17, 0.13), vec3(1.0, 0.97, 0.9), smoothstep(0.15, 0.95, up));",
      "  amb *= mix(0.55, 0.22, uDark);",
      // the strip: a soft band of light above the card (CSS 115deg beam), seen in reflection
      // on the flat face the band sits exactly on the card's light line (like the logo's
      // shine); only the curved edge bends it
      "  vec2 flat0 = p / 1100.0 - uTilt;",
      "  vec2 hit = p + (r.xy / max(r.z, 0.08) - flat0) * 260.0;",
      "  vec2 bn = vec2(0.906, -0.423);",                  // the CSS 115deg beam, with y pointing up
      "  float s = dot(hit - vec2(uBeam, 0.0), bn);",
      "  float band = 0.85 * exp(-s * s / 2800.0) + 0.32 * exp(-s * s / 19000.0);",
      "  vec3 light = vec3(1.0, 0.96, 0.88) * band * mix(1.65, 0.95, uDark);",
      // a second, small key light up-left: makes the bevel catch a highlight at rest
      "  float key = pow(max(dot(normalize(r), normalize(vec3(-0.5, 0.65, 0.58))), 0.0), 20.0) * 0.55;",
      "  return amb + light + vec3(key);",
      "}",
      "float fresnel(float c, float ior) { float f0 = (ior - 1.0) / (ior + 1.0); f0 *= f0; return f0 + (1.0 - f0) * pow(1.0 - c, 5.0); }",
      "void main() {",
      "  vec2 p = (vUv - 0.5) * uSize;",
      "  vec2 hb = uSize * 0.5;",
      "  float d = sdRR(p, hb, uRadius);",
      "  if (d > 0.5) { gl_FragColor = vec4(0.0); return; }",
      "  float aa = clamp(0.5 - d, 0.0, 1.0);",
      "  vec2 sg = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);",
      "  vec2 qq = abs(p) - hb + uRadius;",
      "  vec2 g = (qq.x > 0.0 && qq.y > 0.0) ? normalize(qq) * sg : (qq.x > qq.y ? vec2(sg.x, 0.0) : vec2(0.0, sg.y));",
      // bevel: flat face inside, the surface rolls over towards the edge
      "  float t = clamp(1.0 + d / uBevel, 0.0, 1.0);",
      "  float ang = asin(clamp(t, 0.0, 0.999)) * 0.7;",    // a rounded edge, halfway between v21 and v22
      "  vec3 n = normalize(vec3(g * sin(ang), cos(ang)));",
      // scratches: dents in the surface (normal map, made below)
      "  vec4 sc = texture2D(uScratch, vUv);",
      "  sc.a *= 1.0 - smoothstep(0.0, 0.5, t);",          // scratches on the flat face, not the curved edge
      "  n = normalize(n + vec3((sc.rg - 0.5) * 2.0 * 0.25 * sc.a, 0.0));",
      // looking at it: perspective from ~1100 px away, plus the float's slight tilt
      "  vec3 v = normalize(vec3(-p / 1100.0 + uTilt, 1.0));",
      "  float ci = clamp(dot(n, v), 0.001, 1.0);",
      "  vec3 r = reflect(-v, n);",
      // reflection, with dispersion on the edges (red bends least, blue most)
      "  vec3 refl;",
      "  refl = env(r, p) * fresnel(ci, uIor);",
      "  if (t > 0.0) {",                                   // the colour split fades in over the edge
      "    vec3 rr = reflect(-v, normalize(n + vec3(g * 0.012, 0.0)));",
      "    vec3 rb = reflect(-v, normalize(n - vec3(g * 0.012, 0.0)));",
      "    vec3 split = vec3(env(rr, p).r * fresnel(ci, uIor - 0.012), env(r, p).g * fresnel(ci, uIor), env(rb, p).b * fresnel(ci, uIor + 0.018));",
      "    refl = mix(refl, split, smoothstep(0.0, 0.5, t));",
      "  }",
      // thickness: the refracted path (Snell) through the glass, and what it absorbs
      "  float si2 = 1.0 - ci * ci;",
      "  float ct = sqrt(max(0.0, 1.0 - si2 / (uIor * uIor)));",
      "  float path = uThick / max(ct, 0.18) * (1.0 + t * 1.6);",
      "  vec3 absorb = vec3(0.0022, 0.0018, 0.0028) * mix(1.0, 0.7, uDark);",   // faintly warm glass
      "  vec3 T = exp(-absorb * path) * (1.0 - fresnel(ci, uIor));",
      // light trapped inside runs along the edge: a thin bright inner rim; the very edge, seen
      // at a grazing angle, goes dark
      "  float rim = smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.15, 0.55, t));",
      "  float beamNear = exp(-pow(dot(p - vec2(uBeam, 0.0), vec2(0.906, -0.423)) / 140.0, 2.0));",
      "  refl += vec3(1.0, 0.95, 0.86) * rim * 0.16 * beamNear * mix(1.0, 0.7, uDark);",   // only where the light is
      "  float edgeDark = smoothstep(0.85, 1.0, t) * 0.08;",
      // scratches catch the light only where it is
      "  refl += vec3(1.0, 0.97, 0.9) * sc.a * (0.012 + 0.32 * beamNear * beamNear) * mix(1.0, 1.4, uDark);",
      "  float dark = clamp(1.0 - (T.r + T.g + T.b) / 3.0 + edgeDark, 0.0, 0.85);",
      "  vec4 outc = vec4(refl, dark);",
      // the waveform panel: what's under the bevel is drawn here, refracted (it bends)
      "  if (uHas > 0.5 && t > 0.0) {",
      "    vec3 rd = refract(-v, n, 1.0 / uIor);",
      "    vec2 q = vec2(p.x + hb.x, hb.y - p.y) + rd.xy / max(-rd.z, 0.2) * uThick * 1.4;",
      "    vec2 cuv = (q - uCRect.xy) / uCRect.zw;",
      "    vec4 c = (cuv.x < 0.0 || cuv.x > 1.0 || cuv.y < 0.0 || cuv.y > 1.0) ? vec4(0.0) : texture2D(uContent, vec2(cuv.x, 1.0 - cuv.y));",
      "    vec3 under = mix(uWell, c.rgb / max(c.a, 0.001), c.a) * T;",
      "    float cover = smoothstep(0.0, 0.12, t);",
      "    outc = vec4(mix(outc.rgb, under + refl, cover), mix(dark, 1.0, cover));",
      "  }",
      "  gl_FragColor = outc * aa;",
      "}"
    ].join("\n");

    var panels = [], running = false, raf = 0, ok = false, floatAnim = null, last = 0;
    var shineEl = null, TAN25 = Math.tan(25 * Math.PI / 180), T3 = null, recheck = false;

    // Scratches as a normal map: each scratch is a groove, its normal points across it
    function scratchTexture(THREE, w, h, count, seed) {
      var c = document.createElement("canvas");
      c.width = w; c.height = h;
      var x = c.getContext("2d");
      x.fillStyle = "rgba(128,128,0,0)"; x.fillRect(0, 0, w, h);
      var s = seed;
      function rnd() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }
      x.lineCap = "round";
      for (var i = 0; i < count; i++) {
        var x0 = rnd() * w, y0 = rnd() * h, len = (0.06 + rnd() * 0.22) * Math.max(w, h);
        var a = rnd() * Math.PI, bend = (rnd() - 0.5) * 0.6;
        var x1 = x0 + Math.cos(a) * len, y1 = y0 + Math.sin(a) * len;
        var nx = -Math.sin(a), ny = Math.cos(a);                 // across the scratch
        x.strokeStyle = "rgba(" + Math.round(128 + nx * 120) + "," + Math.round(128 - ny * 120) + ",0," + (0.25 + rnd() * 0.45).toFixed(2) + ")";
        x.lineWidth = 0.5 + rnd() * 0.6;
        x.beginPath();
        x.moveTo(x0, y0);
        x.quadraticCurveTo((x0 + x1) / 2 + nx * len * bend, (y0 + y1) / 2 + ny * len * bend, x1, y1);
        x.stroke();
      }
      var tex = new THREE.CanvasTexture(c);
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.premultiplyAlpha = false;
      return tex;
    }

    function cssColor(name, fallback) {
      var v = getComputedStyle(document.body).getPropertyValue(name).trim();
      var m = /^#([0-9a-f]{6})$/i.exec(v);
      if (!m) return fallback;
      var n = parseInt(m[1], 16);
      return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    }

    function make(THREE, host, opts) {
      var canvas = document.createElement("canvas");
      canvas.className = "glass-gl";
      canvas.setAttribute("aria-hidden", "true");
      host.appendChild(canvas);
      var renderer;
      try {
        renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
      } catch (e) { canvas.remove(); return null; }
      renderer.setClearColor(0x000000, 0);
      var scene = new THREE.Scene(), cam = new THREE.Camera();
      var uniforms = {
        uSize: { value: new THREE.Vector2(1, 1) }, uRadius: { value: 20 }, uBevel: { value: 16 },
        uThick: { value: opts.thick }, uIor: { value: 1.5 }, uBeam: { value: 0 }, uDark: { value: 0 },
        uHas: { value: opts.content ? 1 : 0 }, uDpr: { value: 1 }, uTilt: { value: new THREE.Vector2(0, 0) },
        uWell: { value: new THREE.Vector3(0.87, 0.85, 0.81) }, uCRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uScratch: { value: scratchTexture(THREE, 512, 512 * opts.aspect, opts.scratches, opts.seed) },
        uContent: { value: null }
      };
      if (opts.content) {
        var ct = new THREE.CanvasTexture(opts.content);
        ct.minFilter = THREE.LinearFilter; ct.generateMipmaps = false;
        uniforms.uContent.value = ct;
      } else {
        uniforms.uContent.value = uniforms.uScratch.value;
      }
      var mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: uniforms,
        transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false });
      scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
      var p = { host: host, canvas: canvas, renderer: renderer, scene: scene, cam: cam, u: uniforms, opts: opts, w: 0, h: 0, visible: true };
      function size() {
        var w = host.clientWidth, h = host.clientHeight;
        if (!w || !h) return;
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        p.w = w; p.h = h; geo = null;          // (measured again for the next frame)
        renderer.setPixelRatio(dpr);
        renderer.setSize(w, h, false);
        uniforms.uSize.value.set(w, h);
        uniforms.uDpr.value = dpr;
        var cs = getComputedStyle(host);
        uniforms.uRadius.value = parseFloat(cs.borderTopLeftRadius) || 20;
        uniforms.uBevel.value = Math.min(uniforms.uRadius.value * 0.6, 12);
        if (opts.content) {
          var hb = host.getBoundingClientRect(), cb = opts.content.getBoundingClientRect(), k = hb.width / (host.offsetWidth || hb.width) || 1;
          uniforms.uCRect.value.set((cb.left - hb.left) / k, (cb.top - hb.top) / k, (cb.width / k) || 1, (cb.height / k) || 1);
        }
      }
      p.size = size;
      if ("ResizeObserver" in window) new ResizeObserver(size).observe(host);
      size();
      return p;
    }

    // CSS "ease-in-out" = cubic-bezier(0.42, 0, 0.58, 1): find t for x, return y
    function easeInOut(x) {
      var t = x;
      for (var i = 0; i < 6; i++) {
        var xt = 3 * (1 - t) * (1 - t) * t * 0.42 + 3 * (1 - t) * t * t * 0.58 + t * t * t - x;
        var dx = 3 * (1 - t) * (1 - t) * 0.42 + 6 * (1 - t) * t * 0.16 + 3 * t * t * 0.42;
        if (Math.abs(dx) < 1e-6) break;
        t = Math.max(0, Math.min(1, t - xt / dx));
      }
      return 3 * (1 - t) * t * t + t * t * t;
    }
    // Where the card's one light is (same timing as the CSS float: 7 s, ease-in-out):
    // from x = -15% of the card to 45% and back
    function beamPhase() {
      var ct = null;
      try { if (floatAnim && floatAnim.currentTime != null) ct = floatAnim.currentTime; } catch (e) { /* ignore */ }
      if (ct == null) ct = performance.now();
      var u = (ct % 7000) / 3500;
      if (u > 1) u = 2 - u;
      return easeInOut(u);
    }

    // Where the light falls, measured. Asking where things are on the page in every frame (40
    // a second) made the browser stop and work the layout out each time. The card only floats
    // up and down as a whole, so the distances between the logo's shine and each glass panel
    // hold still: they're measured twice a second (every frame while the card turns over, at
    // once after a resize) and reused in between. The well's colour comes along (it changes
    // with the theme).
    var geo = null, geoAt = 0;
    function measure() {
      // One light for the whole card: take it from the logo's shine and carry the same
      // slanted line (the CSS 115deg beam leans 25deg) down to each glass panel
      if (!shineEl || !shineEl.isConnected) shineEl = [].slice.call(document.querySelectorAll(".face--front rect.np-shine")).pop() || null;
      var card = document.querySelector(".face--front"), hosts = new Map();
      panels.forEach(function (p) { if (p.visible && p.w) hosts.set(p, p.host.getBoundingClientRect()); });
      // The shine itself slides across the logo all the time (the np-shine animation), so
      // only where it was now is kept, with how far along its slide it was and the logo's
      // scale: each frame then moves it on by its slide since (see shineAt), smoothly
      var svg = shineEl && shineEl.ownerSVGElement, vb = svg && svg.viewBox && svg.viewBox.baseVal;
      var sr = svg && vb && vb.width ? svg.getBoundingClientRect() : null;
      return { card: card && card.getBoundingClientRect(), shine: shineEl && shineEl.getBoundingClientRect(),
               slid: shineSlid(), scale: sr ? sr.width / vb.width : 1,
               hosts: hosts, well: cssColor("--well", [0.87, 0.85, 0.81]) };
    }
    // how far the shine has slid along its band (its animated translate, in the logo's units):
    // read from its computed style, which costs no layout
    function shineSlid() {
      try {
        var m = /matrix\(([^)]+)\)/.exec(getComputedStyle(shineEl).transform || "");
        return m ? parseFloat(m[1].split(",")[4]) || 0 : 0;
      } catch (e) { return 0; }
    }
    var COS25 = Math.cos(25 * Math.PI / 180), SIN25 = Math.sin(25 * Math.PI / 180);
    // the shine's centre now: where it was measured, moved on along its 25deg band
    function shineAt() {
      var sb = geo.shine, d = (shineSlid() - geo.slid) * geo.scale;
      return { x: (sb.left + sb.right) / 2 + d * COS25, y: (sb.top + sb.bottom) / 2 + d * SIN25 };
    }
    window.addEventListener("resize", function () { geo = null; });

    function frame(t) {
      raf = 0;
      if (!running || document.hidden) return;
      if (guideUp) { raf = requestAnimationFrame(frame); return; }   // hidden under the paper
      if (t - last > 1000 / 40) {
        last = t;
        // a 3D surface the phone took away while the page was in the background: new glass
        if (recheck) {
          recheck = false;
          panels = panels.map(function (p) {
            var gone = true;
            try { gone = p.renderer.getContext().isContextLost(); } catch (e) { /* treat as lost */ }
            if (!gone || !T3 || !glRebuild("glass")) return p;
            p.canvas.remove();
            try { p.renderer.dispose(); } catch (e) { /* ignore */ }
            return make(T3, p.host, p.opts) || p;
          });
        }
        // the radio floating down for skywriting moves under the room's light: the beam
        // slides across the glass and its angle changes (see sky())
        var drop = cardDrop();
        var e = beamPhase(), dark = document.body.classList.contains("dark-mode") ? 1 : 0;
        if (!geo || turning || t - geoAt > 500) { geo = measure(); geoAt = t; }
        var cb = geo.card, sb = geo.shine, useShine = sb && sb.width > 0, well = geo.well;
        var sh = useShine ? shineAt() : null;
        panels.forEach(function (p) {
          if (!p.visible || !p.w) return;
          var hb = geo.hosts.get(p);
          if (!hb) return;
          var k = hb.width / p.w || 1;
          var beamX;
          if (useShine) {
            var sx = sh.x, sy = sh.y;
            beamX = (sx - (hb.top + hb.height / 2 - sy) * TAN25 - hb.left) / k - p.w / 2;
          } else {
            beamX = cb ? ((cb.left + cb.width * (-0.15 + 0.6 * e)) - hb.left) / k - p.w / 2 : 0;
          }
          p.u.uBeam.value = beamX - drop * TAN25 * 2.4 / k;
          p.u.uTilt.value.set(0, (e - 0.5) * 0.05 - drop * 0.0012);
          p.u.uDark.value = dark;
          p.u.uWell.value.set(well[0], well[1], well[2]);
          if (p.opts.content) p.u.uContent.value.needsUpdate = true;
          p.renderer.render(p.scene, p.cam);
        });
      }
      raf = requestAnimationFrame(frame);
    }
    function start() { if (ok && !running) { running = true; raf = requestAnimationFrame(frame); } }
    function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }

    function init() {
      if (ok || perf.isLite() || perf.reducedMotion) return;
      loadThree().then(function (THREE) {
        if (ok || perf.isLite()) return;
        T3 = THREE;
        var plate = document.querySelector(".face--front .plate"), wv = document.querySelector(".face--front .wave");
        var a = plate && make(THREE, plate, { thick: 9, scratches: 9, seed: 7, aspect: 1, content: null });
        var b = wv && make(THREE, wv, { thick: 6, scratches: 5, seed: 11, aspect: 0.25, content: $("wave") });
        panels = [a, b].filter(Boolean);
        if (!panels.length) return;
        ok = true;
        var fw = document.querySelector(".float-wrap");
        try { floatAnim = fw && fw.getAnimations ? fw.getAnimations()[0] : null; } catch (e) { floatAnim = null; }
        document.body.classList.add("glass-on");
        start();
      }).catch(function () { /* no 3D library: the CSS glass stays */ });
    }
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { recheck = true; start(); } });
    perf.onChange(function () {
      if (perf.isLite()) { stop(); document.body.classList.remove("glass-on"); }
      else if (ok) { document.body.classList.add("glass-on"); start(); }
      else init();
    });
    return {
      init: init,
      // the radio side turned away / back
      setShown: function (on) { if (on) start(); else stop(); }
    };
  })();

  // Rebuilding a lost 3D surface is allowed now and then, never in a rush: with too many 3D
  // surfaces a browser takes one away to make a new one, and rebuilding eagerly made them
  // take each other's place over and over (the page then froze)
  var guideUp = false;      // the guide's paper covers the radio: the 3D glass and sky rest
  var glRebuild = (function () {
    var last = {}, count = {};
    return function (name) {
      var now = Date.now();
      if ((count[name] || 0) >= 3 || now - (last[name] || 0) < 60000) return false;
      last[name] = now; count[name] = (count[name] || 0) + 1;
      return true;
    };
  })();

  // How far the radio has floated down for skywriting at this moment (px, mid-glide too)
  function cardDrop() {
    var f = $("flip");
    if (!f || !document.body.classList.contains("is-skywriting") && !f._gliding) return 0;
    var v = (getComputedStyle(f).translate || "").split(" ");
    return parseFloat(v[1]) || 0;
  }

  /* ---------------- Ambient (Three.js, loaded only when the device can afford it) ---------------- */
  var ambient = (function () {
    var running = false, stopFn = null;
    function load() {
      if (perf.isLite() || perf.reducedMotion) return;
      // the same copy of the 3D library the glass and the keys use (whichever asks first
      // loads it; if it's already there, start straight away)
      loadThree().then(start).catch(function () { /* no 3D library: no background */ });
    }
    function start() {
      if (!window.THREE || perf.isLite() || running) return;
      var THREE = window.THREE;
      var canvas = $("ambient");
      var renderer;
      try { renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: false, powerPreference: "low-power" }); }
      catch (e) {
        // Safari sometimes refuses a 3D context while others are starting: try once more
        if (!start.retried) { start.retried = true; setTimeout(start, 2500); }
        else log.add("warn", "3D background unavailable in this browser");
        return;
      }
      running = true;
      renderer.setPixelRatio(1);
      renderer.setClearColor(0x000000, 0);
      var scene = new THREE.Scene();
      var camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
      camera.position.set(0, 0, 12);

      var count = 90, pos = new Float32Array(count * 3);
      for (var i = 0; i < count; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 24;
        pos[i * 3 + 1] = (Math.random() - 0.5) * 24;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 16 - 4;
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      var points = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xb8894b, size: 0.06, transparent: true, opacity: 0.5, depthWrite: false }));
      scene.add(points);

      var grid = new THREE.Mesh(new THREE.PlaneGeometry(32, 32, 20, 20),
        new THREE.MeshBasicMaterial({ color: 0xb8894b, wireframe: true, transparent: true, opacity: 0.1 }));
      grid.rotation.x = -Math.PI / 2.2; grid.position.set(0, -4, -6);
      scene.add(grid);

      // A flock of flamingos flying together across the sky, in a loose V; when they've
      // gone, another flock comes a little later, at another height, either way.
      var FR = 12, atlasCv = flamingoArt.atlas(FR, 128, 64, flamingoArt.colors());
      var flock = [], fl = null;
      if (atlasCv) {
        var tex = new THREE.CanvasTexture(atlasCv);
        tex.repeat.set(1 / FR, 1);
        if ("colorSpace" in tex) tex.colorSpace = THREE.SRGBColorSpace;
        for (var j = 0; j < 11; j++) {
          var m = new THREE.MeshBasicMaterial({ map: tex.clone(), transparent: true, depthWrite: false, opacity: 0.8 });
          m.map.repeat.set(1 / FR, 1);
          m.map.needsUpdate = true;
          var bird = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), m);      // (small: far off in the sky)
          bird.visible = false;
          flock.push({ mesh: bird, phase: Math.random() * FR, rate: 0.016 + Math.random() * 0.004, k: j });
          scene.add(bird);
        }
        // light / dark: redraw the drawings in the other colours
        new MutationObserver(function () {
          var c = flamingoArt.atlas(FR, 128, 64, flamingoArt.colors());
          if (c) { atlasCv.getContext("2d").clearRect(0, 0, atlasCv.width, atlasCv.height); atlasCv.getContext("2d").drawImage(c, 0, 0); flock.forEach(function (b) { b.mesh.material.map.needsUpdate = true; }); }
        }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
      }
      var first = true;                                 // (the first flock is already in the sky on arrival)
      function halfWStart() { return 6.5 * camera.aspect + 4; }
      function newFlight(t) {
        var dir = Math.random() < 0.5 ? 1 : -1, n = 7 + Math.floor(Math.random() * 5);
        fl = { dir: dir, y: -2.5 + Math.random() * 6, z: -4 + Math.random() * 4.5, t0: t, n: n,
               speed: 0.0011 + Math.random() * 0.0005, rest: 0, lead: first ? halfWStart() : 0 };
        first = false;
        flock.forEach(function (b, i) {
          b.mesh.visible = i < n;
          b.mesh.scale.x = dir;                         // the drawing faces right
          // a loose V: the leader in front, the others behind on alternate sides
          var row = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
          b.dx = -row * 0.8; b.dy = side * row * 0.2 + (Math.random() - 0.5) * 0.08; b.dz = side * row * 0.14;
        });
      }
      function moveFlock(ts) {
        if (!flock.length) return;
        var halfW = 6.5 * camera.aspect + 4;
        if (!fl) newFlight(ts);
        if (fl.rest) { if (ts > fl.rest) newFlight(ts); return; }
        var x = -halfW + (ts - fl.t0) * fl.speed + (fl.lead || 0);              // the leader's distance along the way
        for (var i = 0; i < fl.n; i++) {
          var b = flock[i];
          var px = x + b.dx;
          b.mesh.position.set(fl.dir * px, fl.y + b.dy + Math.sin(ts * 0.0016 + i) * 0.12 + Math.sin(ts * 0.0004 + i * 1.7) * 0.1, fl.z + b.dz);
          var f = Math.floor((ts * b.rate + b.phase) % FR);       // wing beats, each bird its own timing
          b.mesh.material.map.offset.x = f / FR;
        }
        if (x - 2 * 0.8 * Math.ceil(fl.n / 2) > halfW) {     // the last one is out of sight
          flock.forEach(function (b) { b.mesh.visible = false; });
          fl.rest = ts + 1500 + Math.random() * 3000;
        }
      }

      function resize() {
        renderer.setSize(window.innerWidth, window.innerHeight, false);
        camera.aspect = window.innerWidth / Math.max(window.innerHeight, 1);
        camera.updateProjectionMatrix();
      }
      var raf = 0, last = 0;
      function tick(ts) {
        raf = 0;
        if (!running || document.hidden) return;
        raf = requestAnimationFrame(tick);
        if (ts - last < 33 || turning || guideUp) return;      // ~30 fps is plenty; paused during the flip and under the guide
        last = ts;
        var t = ts * 0.0001;
        points.rotation.y = t * 0.3;
        grid.position.y = -4 + Math.sin(t * 1.2) * 0.5;
        moveFlock(ts);
        renderer.render(scene, camera);
      }
      function wake() {
        if (!running || document.hidden) return;
        if (lost() && glRebuild("sky")) { rebuild(); return; }
        if (!raf) raf = requestAnimationFrame(tick);
      }
      // Phones take the 3D drawing surface away from pages that sit in the background for a
      // while (to save memory) and don't always give it back: the sky and the flock then
      // stayed empty until the app was reopened. Now a lost surface is replaced with a new one.
      function lost() { try { return renderer.getContext().isContextLost(); } catch (e) { return true; } }
      function rebuild() {
        stopFn();
        var fresh = canvas.cloneNode(false);
        canvas.parentNode.replaceChild(fresh, canvas);
        setTimeout(start, 300);
      }
      canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); if (raf) cancelAnimationFrame(raf); raf = 0; });
      canvas.addEventListener("webglcontextrestored", function () { if (running) { flock.forEach(function (b) { b.mesh.material.map.needsUpdate = true; }); wake(); } });
      window.addEventListener("resize", resize);
      document.addEventListener("visibilitychange", wake);
      resize(); wake();
      stopFn = function () {
        running = false; if (raf) cancelAnimationFrame(raf); raf = 0;
        window.removeEventListener("resize", resize);
        document.removeEventListener("visibilitychange", wake);
        try { renderer.dispose(); } catch (e) { /* ignore */ }
      };
    }
    perf.onChange(function (lite) { if (lite && stopFn) { stopFn(); stopFn = null; } else if (!lite && !running) load(); });
    return { load: load };
  })();

