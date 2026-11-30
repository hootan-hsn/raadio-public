  /* ---------------- Wave ---------------- */
  var wave = (function () {
    var c = $("wave"), ctx = c.getContext("2d");
    var w = 1, h = 1, dpr = 1, live = false, raf = 0, last = 0;
    var colOn = "#b8894b", colOff = "rgba(95,90,81,0.22)", colBase = "rgba(95,90,81,0.34)";

    function size() {
      // Layout size, not getBoundingClientRect(): that one includes transforms, so a
      // measurement taken mid-flip (card edge-on) came out ~0 px wide and the waveform
      // was drawn one pixel wide, stretched into a solid band
      var cw = c.clientWidth, ch = c.clientHeight;
      if (!cw || !ch) return;              // not laid out yet: keep the last good size
      dpr = Math.min(window.devicePixelRatio || 1, perf.isLite() ? 1 : 2);
      w = Math.max(1, Math.round(cw * dpr));
      h = Math.max(1, Math.round(ch * dpr));
      c.width = w; c.height = h;
      // (the times' type: set once here, where resizing the canvas has just cleared it, and
      // not in every frame's draw, where parsing the font cost more than the bars)
      ctx.font = "700 " + (10.5 * dpr) + "px Mulish, system-ui, sans-serif";
      ctx.textBaseline = "middle";
      draw(performance.now());
    }
    // (Mulish arriving after the first size: set the type again, or the times keep the fallback)
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", function () { size(); });
    // Each song's map (vibe.py on the server): bass / mid / high, 10 frames a second.
    // The previous song's map is kept for the few seconds its tail still plays here.
    var vibes = [];                         // [{ data, fps, start, offset }] newest first
    function setVibe(v) { vibes.unshift(v); if (vibes.length > 2) vibes.length = 2; }

    function peaksFor(v, n) {
      if (v.peaks && v.peaks.length === n) return v.peaks;
      var frames = Math.floor(v.data.length / 3), out = new Array(n);
      for (var i = 0; i < n; i++) {
        var a = Math.floor(i * frames / n), b = Math.max(a + 1, Math.floor((i + 1) * frames / n)), sum = 0, top = 0;
        for (var f = a; f < b && f < frames; f++) {
          var e = v.data[f * 3] * 0.45 + v.data[f * 3 + 1] * 0.35 + v.data[f * 3 + 2] * 0.2;
          sum += e; if (e > top) top = e;
        }
        out[i] = 0.6 * sum / (b - a) + 0.4 * top;      // mostly the average, a little of the hits
      }
      // stretch between this song's own quiet and loud parts, like SoundCloud's shapes
      var sorted = out.slice().sort(function (x, y) { return x - y; });
      var lo = sorted[Math.floor(n * 0.05)] * 0.7, hi = sorted[n - 1] || 1;
      for (var j = 0; j < n; j++) {
        var x = Math.max(0, Math.min(1, (out[j] - lo) / Math.max(1, hi - lo)));
        out[j] = out[j] < 3 ? 0 : 0.07 + 0.93 * Math.pow(x, 1.35);   // true silence stays flat
      }
      v.peaks = out;
      return out;
    }
    function current() {
      // the song this listener hears now (the newest one whose start has reached them)
      for (var k = 0; k < vibes.length; k++) {
        var v = vibes[k];
        var pos = engine.heardAt() + v.offset - v.start;
        if (pos >= 0) return { v: v, pos: pos, dur: Math.floor(v.data.length / 3) / v.fps };
      }
      return null;
    }
    function clock(sec) {
      sec = Math.max(0, Math.floor(sec));
      return Math.floor(sec / 60) + ":" + ("0" + (sec % 60)).slice(-2);
    }

    // A window onto the song's waveform, SoundCloud style: the playhead stays in the middle
    // and the song scrolls past it (heard part caramel on the left, what's coming grey on the
    // right). Each bar is BAR_S seconds of the song (about 26 s on screen); the bars right at the playhead also
    // bounce with what's playing this moment, so it feels alive, not just a progress bar.
    var BAR_S = 0.3;
    function draw() {
      ctx.clearRect(0, 0, w, h);
      // times sit at the two ends, centred on the waveform's height; the bars run between them
      var bw = 4 * dpr, gap = 2 * dpr, pitch = bw + gap;
      var lab = 38 * dpr, L = lab, R = w - lab;
      var top = 2 * dpr, bottom = h - 2 * dpr, mid = Math.round(top + (bottom - top) * 0.64);
      var cx = Math.round((L + R) / 2), fade = 26 * dpr;
      var cur = live ? current() : null;
      function edgeAt(x) { return Math.min(1, Math.max(0, Math.min(x - L, R - x - bw) / fade)); }
      function times(a, b) {
        ctx.fillStyle = colOn; ctx.textAlign = "left";
        ctx.fillText(a, 2 * dpr, h / 2);
        ctx.fillStyle = colBase; ctx.textAlign = "right";
        ctx.fillText(b, w - 2 * dpr, h / 2);
      }

      drawn = null;
      if (!cur) {                           // stopped / no map yet: a quiet placeholder
        var bars = Math.max(10, Math.floor((R - L + gap) / pitch)), x0 = L + ((R - L) - (bars * pitch - gap)) / 2;
        ctx.fillStyle = colOff;
        for (var i = 0; i < bars; i++) {
          var p0 = 0.16 + 0.05 * Math.sin(i * 0.9), x = x0 + i * pitch;
          ctx.globalAlpha = edgeAt(x);
          ctx.fillRect(x, mid - p0 * (mid - top), bw, p0 * (mid - top));
          ctx.globalAlpha *= 0.45;
          ctx.fillRect(x, mid + dpr, bw, p0 * (bottom - mid) * 0.7);
        }
        ctx.globalAlpha = 1;
        times("0:00", "0:00");
        return;
      }

      var n = Math.max(1, Math.ceil(cur.dur / BAR_S));
      var peaks = peaksFor(cur.v, n);
      var at = cur.pos / BAR_S;              // playhead, in bars (fractional: smooth scroll)
      drawn = { n: n, peaks: peaks, at: at, cx: cx, pitch: pitch, L: L, R: R, fade: fade, bw: bw };
      var first = Math.max(0, Math.floor(at - (cx - L) / pitch) - 1);
      var last = Math.min(n - 1, Math.ceil(at + (R - cx) / pitch) + 1);
      for (var k = first; k <= last; k++) {
        // (whole pixels and each bar's own fixed height: no shimmer as they scroll, no jumping
        // where the heard caramel meets the grey)
        var xk = Math.round(cx + (k - at) * pitch);
        var p = peaks[k];
        var up = Math.round(Math.max(2 * dpr, p * (mid - top)));
        var down = Math.round(Math.max(1 * dpr, p * (bottom - mid) * 0.8));
        var edge = edgeAt(xk);
        if (edge <= 0) continue;
        var heard = xk + bw <= cx;
        ctx.fillStyle = heard ? colOn : colBase;
        ctx.globalAlpha = edge;
        ctx.fillRect(xk, mid - up, bw, up);
        ctx.globalAlpha = edge * 0.45;
        ctx.fillRect(xk, mid + dpr, bw, down);
        if (!heard && xk < cx) {             // the bar the playhead is crossing: part caramel
          ctx.fillStyle = colOn; ctx.globalAlpha = edge;
          ctx.fillRect(xk, mid - up, cx - xk, up);
          ctx.globalAlpha = edge * 0.45;
          ctx.fillRect(xk, mid + dpr, cx - xk, down);
        }
      }
      ctx.globalAlpha = 1;
      // (no playhead line: where caramel turns grey is "now")
      times(clock(cur.pos), clock(cur.dur));
    }
    // how tall the bars are at this spot (0-1; 0 where there are none: before a song's start,
    // past its end, its silent bits), for the pool float riding on them
    var drawn = null;
    function barsAt(px) {
      if (!drawn || !live) return 0;
      var d = drawn, x = px * dpr;
      if (x < d.L || x > d.R) return 0;
      var k = Math.round(d.at + (x - d.cx) / d.pitch), lo = 0;
      for (var j = k - 1; j <= k + 1; j++) if (j >= 0 && j < d.n) lo = Math.max(lo, d.peaks[j] || 0);
      return lo;
    }
    // how visible the bars are at this spot (0-1), the way they're drawn: none where there
    // are none or they've dropped into a silence, and fading out over the window's two ends
    function seenAt(px) {
      if (!drawn || !live) return 0;
      var d = drawn, x = px * dpr;
      var edge = Math.min(1, Math.max(0, Math.min(x - d.L, d.R - x - d.bw) / d.fade));
      return edge * Math.min(1, barsAt(px) / 0.12);
    }
    var shown = true;                       // false while the studio side is facing up
    function loop(t) {
      raf = 0;
      if (!live || !shown || document.hidden) return;
      // every screen refresh, so the scroll is smooth (lite / reduced motion: ~24 fps)
      var interval = perf.isLite() || perf.reducedMotion ? 1000 / 24 : 0;
      if (t - last >= interval - 1) { last = t; draw(t); }
      raf = requestAnimationFrame(loop);
    }
    function kick() { if (!raf && live && shown && !document.hidden) raf = requestAnimationFrame(loop); }

    document.addEventListener("visibilitychange", kick);
    if ("ResizeObserver" in window) new ResizeObserver(size).observe(c);
    else window.addEventListener("resize", size);
    perf.onChange(size);

    return {
      init: size,
      seenAt: seenAt,
      setVibe: setVibe,
      setLive: function (on) { if (on === live) return; live = on; if (!on) draw(0); kick(); },
      // the radio side turned away / back: no drawing while nobody can see it
      setShown: function (on) { shown = on; if (on) { size(); kick(); } },
      refreshColors: function () {
        var cs = getComputedStyle(document.body);
        colOn = cs.getPropertyValue("--gold").trim() || colOn;
        colOff = cs.getPropertyValue("--wave-off").trim() || colOff;
        colBase = cs.getPropertyValue("--wave-base").trim() || colBase;
        draw(performance.now());
      }
    };
  })();
  var waveView = wave;                     // (the pool float asks it where the bars are)

