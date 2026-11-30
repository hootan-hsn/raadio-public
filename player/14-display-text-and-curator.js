  /* ---------------- Scrolling text on the black display ----------------
     Text that doesn't fit moves steadily right-to-left, leaves on the left and comes
     back in from the right. Touching it holds it still. No fades at the edges. */
  var marquee = (function () {
    var SPEED = 34;                     // px per second: readable, clearly moving
    var plate = document.querySelector(".plate");
    var reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    var runs = [];
    var raf = 0, last = 0, queued = false;

    function measure() {
      queued = false;
      runs.forEach(function (r) { r.el.classList.remove("mq--run"); r.el.style.transform = ""; });
      var keep = runs;
      runs = [];
      if (reduced) return;
      Array.prototype.forEach.call(plate.querySelectorAll(".mq"), function (el) {
        var box = el.parentNode;
        if (el.scrollWidth <= el.clientWidth + 1) return;            // fits: leave it alone
        var old = null;
        for (var i = 0; i < keep.length; i++) if (keep[i].el === el) old = keep[i];
        el.classList.add("mq--run");
        var r = { el: el, box: box, w: el.offsetWidth, cw: box.clientWidth, x: old ? old.x : 0, held: old ? old.held : false };
        if (r.x < -r.w) r.x = r.cw;
        if (r.x > r.cw) r.x = r.cw;
        el.style.transform = "translate3d(" + r.x + "px,0,0)";
        if (!box._mqBound) {
          box._mqBound = true;
          box.addEventListener("pointerdown", function () { runs.forEach(function (q) { if (q.box === box) q.held = true; }); });
        }
        runs.push(r);
      });
      if (runs.length && !raf) { last = 0; raf = requestAnimationFrame(tick); }
    }

    function release() { runs.forEach(function (r) { r.held = false; }); }
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);

    function tick(t) {
      raf = 0;
      if (!runs.length) return;
      var dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
      last = t;
      if (!flipped) {
        runs.forEach(function (r) {
          if (r.held) return;
          r.x -= SPEED * dt;
          if (r.x < -r.w) r.x = r.cw;                 // gone on the left: re-enter on the right
          r.el.style.transform = "translate3d(" + r.x.toFixed(1) + "px,0,0)";
        });
      }
      raf = requestAnimationFrame(tick);
    }

    function refresh() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(measure);
    }
    if (window.MutationObserver) new MutationObserver(refresh).observe(plate, { childList: true, characterData: true, subtree: true });
    if (window.ResizeObserver) new ResizeObserver(refresh).observe(plate);
    else window.addEventListener("resize", refresh);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh);
    return { refresh: refresh };
  })();

  /* ---------------- Curator tools ----------------
     Shown to studio users with the "curator" role: live listener count, listener
     analytics drawn in 3D with Three.js (rotate / zoom / pan, tap for values, export
     as an image, or read it as a table), and the rotation tiers. */
  // three.js r159 from the site itself, not a CDN: one less address abroad (a new version
  // gets a new file name, so it can be cached for long)
  var THREE_URL = "vendor/three-r159.min.js";
  var threeReady = null;
  function loadThree() {
    if (window.THREE) return Promise.resolve(window.THREE);
    if (threeReady) return threeReady;
    threeReady = new Promise(function (resolve, reject) {
      var s = document.querySelector('script[src="' + THREE_URL + '"]');
      if (!s) {
        s = document.createElement("script");
        s.src = THREE_URL;
        s.async = true;
        document.head.appendChild(s);
      }
      s.addEventListener("load", function () { resolve(window.THREE); });
      s.addEventListener("error", function () { threeReady = null; reject(new Error("Couldn't load the 3D library")); });
      if (window.THREE) resolve(window.THREE);
    });
    return threeReady;
  }

