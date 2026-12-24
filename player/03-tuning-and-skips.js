  /* ---------------- Tuning sound ----------------
     While the player waits for the stream (first press, a reconnect, or right after a
     skip) it sounds like an old AM/FM set being tuned across the band: loud, bright
     static that surges and crackles; a whistle that swoops down and back up each time
     the dial crosses a station; and, right at the bottom of the swoop, a fragment of that
     station (a voice or a few notes of music) bursting through for a moment before the
     dial moves on. When our music arrives the dial lands on it: one last swoop down to
     silence, the static drops away and the music swells up underneath.
     Each song has its own tuning: everything that's left to chance (the colour of the
     static, where the whistle swoops, how fast the dial turns, which stations break
     through, the chord or voice they carry, the crackle) is drawn from that song's own
     number, so tuning in to a song always sounds the same, and different from any other.
     All made live with Web Audio (no sound files to download). */
  // Safari (iOS 17 and later): tell the phone this page plays music, like a music app, so
  // the tuning sound (Web Audio) keeps playing with the screen locked or the ring switch off
  // instead of being cut. Other browsers don't have it and already carry on.
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) { /* ignore */ }

  var tuning = (function () {
    var AC = window.AudioContext || window.webkitAudioContext;
    var ctx = null, out = null, nodes = null, on = false;
    var mergeTimer = 0, dialTimer = 0, surgeTimer = 0, offTimer = 0;
    var LEVEL = 0.36;              // overall level (the output trim below sets how it sits against the music)

    // ---- the song's own tuning ----
    var songNow = null, songNext = null;       // keys of the song playing and the one after it
    var rnd = Math.random, V = null;
    function hash(str) {                       // (FNV-1a, 32 bit)
      var h = 2166136261;
      for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
      return h >>> 0;
    }
    function seeded(seed) {                    // (mulberry32: small, fast, good enough for sound)
      return function () {
        seed = (seed + 0x6D2B79F5) | 0;
        var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    // a song's voice: one draw of every setting the dial uses (no song: chance, as before)
    var SCALE = [0, 2, 4, 7, 9];               // the stations' chords sit on a pentatonic scale
    function voiceFor(key) {
      rnd = key ? seeded(hash(String(key))) : Math.random;
      var r = rnd, root = 164.8 * Math.pow(2, SCALE[Math.floor(r() * 5)] / 12 + Math.floor(r() * 2));
      var minor = r() < 0.45, third = minor ? 3 : 4, fifth = r() < 0.2 ? 6 : 7;
      V = {
        tone: 900 + r() * 2800,                // the colour of the static
        toneQ: 0.5 + r() * 1.8,
        toneSpan: 1200 + r() * 2600,           // how far that colour wanders per turn of the dial
        hiss: 0.42 + r() * 0.22,
        whHi: 900 + r() * 1600, whSpan: 900 + r() * 2400,   // the whistle's top
        whLo: 30 + r() * 70,                   // ...and how low it swoops
        speed: 0.65 + r() * 0.9,               // how fast the dial turns (seconds a station)
        stations: 0.35 + r() * 0.5,            // how often a station breaks through
        talk: 0.2 + r() * 0.65,                // how many of them are voices (the rest music)
        pitch: 95 + r() * 140,                 // the voice
        chord: [root, root * Math.pow(2, third / 12), root * Math.pow(2, fifth / 12)],
        wave: ["triangle", "sine", "square"][Math.floor(r() * 3)],
        crackle: 0.08 + r() * 0.35,
        land: 0.85 + r() * 0.4                 // how slowly the dial settles on the song
      };
    }
    voiceFor(null);

    function context() {
      if (!AC) return null;
      if (!ctx) {
        try { ctx = new AC(); } catch (e) { AC = null; return null; }
        // (Safari: a call, another app or another tab took the sound; see taken)
        ctx.addEventListener("statechange", function () { if (ctx.state === "interrupted") engine.taken(); });
        // a small, slightly overdriven radio speaker, then a limiter so nothing clips
        var drive = ctx.createWaveShaper(); drive.curve = shaper(1.6); drive.oversample = "2x";
        var speakerLo = ctx.createBiquadFilter(); speakerLo.type = "highpass"; speakerLo.frequency.value = 200;
        var speakerHi = ctx.createBiquadFilter(); speakerHi.type = "lowpass"; speakerHi.frequency.value = 5200; speakerHi.Q.value = 0.9;
        var speakerHi2 = ctx.createBiquadFilter(); speakerHi2.type = "lowpass"; speakerHi2.frequency.value = 7000;
        var limit = ctx.createDynamicsCompressor();
        limit.threshold.value = -9; limit.knee.value = 6; limit.ratio.value = 6; limit.attack.value = 0.003; limit.release.value = 0.15;
        out = ctx.createGain(); out.gain.value = 0;
        out.connect(drive); drive.connect(speakerLo); speakerLo.connect(speakerHi); speakerHi.connect(speakerHi2); speakerHi2.connect(limit);
        var trim = ctx.createGain(); trim.gain.value = 0.2;    // well under the music (noise sounds louder than it measures)
        limit.connect(trim); trim.connect(ctx.destination);
      }
      // (Safari says "interrupted" after a lock or a call; resume either way)
      if (ctx.state === "suspended" || ctx.state === "interrupted") { try { ctx.resume(); } catch (e) { /* ignore */ } }
      return ctx;
    }
    function shaper(k) {
      var n = 1024, c = new Float32Array(n);
      for (var i = 0; i < n; i++) { var x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
      return c;
    }
    var noiseBuf = null;
    function noise(c) {
      if (noiseBuf) return noiseBuf;
      var len = c.sampleRate * 3, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) {
        var v = Math.random() * 2 - 1;
        if (Math.random() < 0.0009) v = (Math.random() < 0.5 ? -1 : 1);   // pops and ticks in the hiss
        d[i] = v;
      }
      return (noiseBuf = buf);
    }

    function build(c) {
      var t = c.currentTime, n = { all: [] };
      function keep(x) { n.all.push(x); return x; }
      // static: bright hiss whose band and level surge as the dial moves
      n.src = keep(c.createBufferSource()); n.src.buffer = noise(c); n.src.loop = true;
      n.tone = keep(c.createBiquadFilter()); n.tone.type = "peaking"; n.tone.frequency.value = V.tone; n.tone.Q.value = V.toneQ; n.tone.gain.value = 4;
      n.hiss = keep(c.createGain()); n.hiss.gain.value = V.hiss;
      n.src.connect(n.tone); n.tone.connect(n.hiss); n.hiss.connect(out);
      // the whistle: a carrier beating against the set's own oscillator
      n.wh = keep(c.createOscillator()); n.wh.type = "sine"; n.wh.frequency.value = 2000;
      n.whg = keep(c.createGain()); n.whg.gain.value = 0;
      n.wh.connect(n.whg); n.whg.connect(out);
      // a station's voice: a buzzing throat through two mouth shapes, chopped into syllables
      n.vox = keep(c.createOscillator()); n.vox.type = "sawtooth"; n.vox.frequency.value = 140;
      n.f1 = keep(c.createBiquadFilter()); n.f1.type = "bandpass"; n.f1.frequency.value = 650; n.f1.Q.value = 5;
      n.f2 = keep(c.createBiquadFilter()); n.f2.type = "bandpass"; n.f2.frequency.value = 1500; n.f2.Q.value = 7;
      n.syl = keep(c.createGain()); n.syl.gain.value = 0;
      n.vox.connect(n.f1); n.vox.connect(n.f2); n.f1.connect(n.syl); n.f2.connect(n.syl);
      // a station's music: a few notes of a chord, wobbling
      n.mus = [0, 1, 2].map(function () { var o = keep(c.createOscillator()); o.type = V.wave; o.frequency.value = 220; return o; });
      n.musg = keep(c.createGain()); n.musg.gain.value = 0;
      n.mus.forEach(function (o) { o.connect(n.musg); });
      n.st = keep(c.createGain()); n.st.gain.value = 0;      // whatever station is coming through
      n.syl.connect(n.st); n.musg.connect(n.st); n.st.connect(out);
      [n.src, n.wh, n.vox].concat(n.mus).forEach(function (s) { s.start(t); });
      return n;
    }

    function setNow(p, v, t) { p.cancelScheduledValues(t); p.setValueAtTime(v, t); }

    // one turn of the dial past a station: the whistle swoops down to nothing and back up;
    // at the bottom, sometimes, the station bursts through and the static dips
    function dial() {
      if (!on || !nodes) return;
      var c = ctx, t = c.currentTime, n = nodes;
      var d = V.speed * (0.5 + rnd() * 0.9), mid = t + d * (0.4 + rnd() * 0.2);
      var hi1 = V.whHi + rnd() * V.whSpan, hi2 = V.whHi + rnd() * V.whSpan;
      setNow(n.wh.frequency, hi1, t);
      n.wh.frequency.exponentialRampToValueAtTime(V.whLo * (0.8 + rnd() * 0.4), mid);
      n.wh.frequency.exponentialRampToValueAtTime(hi2, t + d);
      var wl = 0.16 + rnd() * 0.16;
      setNow(n.whg.gain, n.whg.gain.value, t);
      n.whg.gain.linearRampToValueAtTime(wl, t + d * 0.25);
      n.whg.gain.linearRampToValueAtTime(wl * 0.4, mid);
      n.whg.gain.linearRampToValueAtTime(wl, t + d * 0.85);
      n.whg.gain.linearRampToValueAtTime(0.01, t + d);
      setNow(n.tone.frequency, n.tone.frequency.value, t);
      n.tone.frequency.linearRampToValueAtTime(Math.max(300, V.tone - V.toneSpan / 2 + rnd() * V.toneSpan), t + d);
      if (rnd() < V.stations) station(mid, 0.18 + rnd() * 0.45);
      dialTimer = setTimeout(dial, d * 1000);
    }
    function station(at, len) {
      var n = nodes, level = 0.75 + rnd() * 0.35;
      setNow(n.st.gain, 0, at);
      n.st.gain.linearRampToValueAtTime(level, at + 0.04);
      n.st.gain.setValueAtTime(level, at + len);
      n.st.gain.linearRampToValueAtTime(0, at + len + 0.08);
      setNow(n.hiss.gain, n.hiss.gain.value, at);                // the station pushes the static down
      n.hiss.gain.linearRampToValueAtTime(0.14, at + 0.04);
      n.hiss.gain.setValueAtTime(0.14, at + len);
      n.hiss.gain.linearRampToValueAtTime(V.hiss, at + len + 0.1);
      if (rnd() < V.talk) {                                     // someone talking
        setNow(n.musg.gain, 0, at);
        var p = V.pitch * (0.85 + rnd() * 0.3);
        setNow(n.vox.frequency, p, at);
        n.vox.frequency.linearRampToValueAtTime(p * (0.85 + rnd() * 0.3), at + len);
        for (var s = at; s < at + len; s += 0.09 + rnd() * 0.1) {
          n.f1.frequency.setValueAtTime(350 + rnd() * 500, s);
          n.f2.frequency.setValueAtTime(900 + rnd() * 1500, s);
          n.syl.gain.setValueAtTime(0.25, s);
          n.syl.gain.linearRampToValueAtTime(0.9, s + 0.025);
          n.syl.gain.linearRampToValueAtTime(0.15, s + 0.08);
        }
        n.syl.gain.setValueAtTime(0, at + len + 0.08);
      } else {                                                  // a few notes of music
        setNow(n.syl.gain, 0, at);
        var up = rnd() < 0.5 ? 1 : 2, gain = V.wave === "square" ? 0.12 : 0.3;   // (a square wave is far louder)
        n.mus.forEach(function (o, i) { setNow(o.frequency, V.chord[i] * up, at); });
        setNow(n.musg.gain, gain, at);
        for (var w = at; w < at + len; w += 0.07) n.musg.gain.setValueAtTime(gain * (0.66 + rnd() * 0.5), w);
        n.musg.gain.setValueAtTime(0, at + len + 0.08);
      }
    }
    // the static never holds still: it surges and fades, and crackles now and then
    function surge() {
      if (!on || !nodes) return;
      var t = ctx.currentTime, g = nodes.hiss.gain;
      if (rnd() < V.crackle) {                                  // a crackle burst
        for (var i = 0; i < 4; i++) g.setValueAtTime(0.3 + rnd() * 0.6, t + i * 0.012);
      }
      g.setTargetAtTime(V.hiss * (0.7 + rnd() * 0.6), t + 0.05, 0.05);
      surgeTimer = setTimeout(surge, 50 + rnd() * 160);
    }
    function teardown() {
      clearTimeout(dialTimer); clearTimeout(surgeTimer);
      if (!nodes) return;
      var n = nodes; nodes = null;
      n.all.forEach(function (x) { try { if (x.stop) x.stop(); } catch (e) { /* ignore */ } try { x.disconnect(); } catch (e) { /* ignore */ } });
    }

    // start (or keep) the tuning sound; level: how loud (1 = normal). (A skip's landing stays
    // booked: a hiccup during the fast-forward used to cancel it, and the music came back
    // too soon, the old song's tail at eight times speed.)
    var quiet = false;               // the saved recording is playing (keeper): no static over it
    function start(level, toward) {
      if (quiet || (typeof skipFx !== "undefined" && skipFx && skipFx.active())) return;   // (a skip plays its own)
      clearTimeout(offTimer); offTimer = 0;
      var c = context();
      if (!c) return;
      engine.setSoft(true);
      var t = c.currentTime;
      setNow(out.gain, out.gain.value, t);
      out.gain.linearRampToValueAtTime(LEVEL * (level || 1), t + 0.12);
      if (on && nodes) return;
      on = true;
      // tuned to the song it's going to land on: the next one after a skip, else this one
      voiceFor(toward || songNow);
      if (nodes) teardown();         // (still fading out from the last song's tuning: start fresh)
      nodes = build(c);
      dial();
      surge();
    }
    // the music has arrived: land on it
    function merge(ms) {
      if (!on || !nodes) { engine.setSoft(false); return; }
      ms = Math.round((ms || 1400) * V.land);
      var t = ctx.currentTime, s = ms / 1000, n = nodes;
      clearTimeout(dialTimer); clearTimeout(surgeTimer);
      setNow(n.wh.frequency, n.wh.frequency.value, t);
      n.wh.frequency.exponentialRampToValueAtTime(30, t + s * 0.45);   // the whistle drops to zero beat
      setNow(n.whg.gain, n.whg.gain.value, t);
      n.whg.gain.linearRampToValueAtTime(0, t + s * 0.5);
      setNow(n.st.gain, 0, t);
      setNow(out.gain, out.gain.value, t);
      out.gain.setValueAtTime(out.gain.value, t + s * 0.2);
      out.gain.linearRampToValueAtTime(0, t + s * 0.75);               // the static drops away
      engine.mute(false);
      engine.swell(ms);
      engine.setSoft(false);
      on = false;
      offTimer = setTimeout(teardown, ms + 500);
    }
    function stop() {
      clearTimeout(mergeTimer); mergeTimer = 0;
      engine.setSoft(false);
      engine.mute(false);
      if (!ctx || !nodes) { on = false; rest(); return; }
      var t = ctx.currentTime;
      setNow(out.gain, out.gain.value, t);
      out.gain.linearRampToValueAtTime(0, t + 0.12);
      on = false;
      clearTimeout(offTimer);
      offTimer = setTimeout(function () { teardown(); rest(); }, 300);
    }
    // Android, the radio off (stopped or paused): the sound is put to sleep once it has
    // faded. Left running silent, Chrome kept it streaming to Bluetooth headphones for ~30 s,
    // and headphones that go by that sent the next press as "pause" (see sfx's rest). It's
    // woken by the next tuning (context).
    var ANDROID = (function () { try { return /Android/.test(navigator.userAgent); } catch (e) { return false; } })();
    function rest() {
      if (!ANDROID || !ctx || on || nodes || ctx.state !== "running") return;
      if (engine.isOn() && !engine.isHeld()) return;
      try { var p = ctx.suspend(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* ignore */ }
    }
    // a skip went through: tune away from the old song right now, and land on the next one
    // the moment it reaches this speaker (in `sec` seconds)
    function skip(sec) {
      start(1, songNext || (songNow ? songNow + " next" : null));
      engine.mute(true);                     // the old song's tail is gone right away
      clearTimeout(mergeTimer);
      // (landing on it after `sec`)
      mergeTimer = setTimeout(function () { mergeTimer = 0; merge(1300); }, Math.max(0.6, sec) * 1000);
    }

    // the music stops reaching us for a moment (slow or dropped connection): tune around
    // instead of going silent, and land back on it when it flows again
    engine.on("stall", function () { start(0.9); });
    // a stream starting silent until it's in step (see runIn, stepIn): tune meanwhile
    engine.on("settling", function () { start(0.9); });
    engine.on("flow", function () { if (!mergeTimer) merge(900); });
    engine.on("state", function (st) {
      if (st === "connecting") start();
      else if (st === "live") { if (!mergeTimer) merge(); }
      else if (st === "idle" || st === "offline" || st === "paused") stop();
    });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden && ctx && !on && !nodes) { try { ctx.suspend(); } catch (e) { /* ignore */ } }
      // back on screen while it's tuning: the phone may have stopped the sound under it (a
      // call, another app), and it stays "interrupted" until asked again
      else if (!document.hidden && ctx && on && ctx.state !== "running") { try { var r = ctx.resume(); if (r && r.catch) r.catch(function () {}); } catch (e) { /* ignore */ } }
    });
    return { start: start, stop: stop, skip: skip,
      // how long this device takes to get sound out of its speaker (Bluetooth: a quarter of a
      // second or so), when the browser says; 0 when it doesn't
      outputLatency: function () {
        var l = ctx && typeof ctx.outputLatency === "number" ? ctx.outputLatency : 0;
        return l > 0 && l < 0.5 ? l : 0;
      },
             // which song is playing and which comes next (from /now-playing), to tune to
             songs: function (now, next) { songNow = now || null; songNext = next || null; },
             quiet: function (on) { quiet = !!on; if (on) { clearTimeout(mergeTimer); mergeTimer = 0; stop(); } } };
  })();


  /* ---------------- A skip: the tuning sound and the landing ----------------
     The same with the screen on or off. On the tap (or when the vote's reply says it
     skipped) the old song goes down to a whisper (engine.skipDuck) and the tuning sound plays,
     through an <audio> element, not Web Audio: Chrome on Android won't start Web Audio in the
     background. It's the tuner's own sound, recorded (sounds/). The engine runs through the
     old song's tail to the new song's first moment (from /now-playing), where the page's
     tuning sound fades out and the stream comes back up. */
  var skipFx = (function () {
    var FILES = ["sounds/skip-tuning-0.mp3", "sounds/skip-tuning-1.mp3", "sounds/skip-tuning-2.mp3"];
    var bed = null, k = Math.floor(Math.random() * FILES.length), active = false, guard = 0, fadeT = 0, t0 = 0, primed = false;
    var canFade = (function () { try { var a = new Audio(); a.volume = 0.5; return a.volume === 0.5; } catch (e) { return false; } })();
    function el() {
      if (!bed) { bed = new Audio(); bed.preload = "auto"; bed.loop = true; bed.src = FILES[k]; }
      return bed;
    }
    // iOS lets a page start a sound later (from a headset, say) only on an element it once
    // started inside a tap: start it, silently, on the first one
    function prime() {
      if (primed) return;
      primed = true;
      var b = el();
      b.muted = true;
      var p = b.play();
      var done = function () { if (!active) { try { b.pause(); } catch (e) { /* ignore */ } } b.muted = false; };
      if (p && p.then) p.then(done, done); else done();
    }
    ["pointerdown", "keydown", "touchend"].forEach(function (ev) { document.addEventListener(ev, prime, { capture: true, passive: true }); });
    function stopBed(ms) {
      clearInterval(fadeT); fadeT = 0;
      if (!bed) return;
      var b = bed;
      if (!canFade || !ms) { try { b.pause(); } catch (e) { /* ignore */ } offStage(b, true); return; }
      var s0 = performance.now(), v0 = b.volume;
      fadeT = setInterval(function () {
        var q = Math.min(1, (performance.now() - s0) / ms);
        try { b.volume = v0 * (1 - q); } catch (e) { /* ignore */ }
        if (q >= 1) { clearInterval(fadeT); fadeT = 0; if (!active) { try { b.pause(); } catch (e) { /* ignore */ } } }
      }, 30);
    }
    function begin(why) {
      if (active) return;
      active = true; t0 = Date.now();
      tuning.stop();                                   // (the tuner's live sound, if a stall started it)
      engine.skipDuck(true);
      var b = el();
      clearInterval(fadeT); fadeT = 0;
      k = (k + 1) % FILES.length;
      if (b.src.indexOf(FILES[k]) < 0) b.src = FILES[k];
      try { b.currentTime = 0; } catch (e) { /* ignore */ }
      b.muted = false;
      try { b.volume = 1; } catch (e) { /* ignore */ }
      var p = b.play();
      // (no tuning sound: the old song comes back up rather than leave a silence, and plays
      // on until the landing, at its own speed: see engine.rush)
      if (p && p.catch) p.catch(function (e) {
        log.add("warn", "Skip's tuning sound couldn't start (" + (e && e.name || "blocked") + ")");
        if (active) engine.skipDuck(false);
      });
      // (the landing normally comes 3-6 s after the press; if it never does, the music comes
      // back anyway)
      clearTimeout(guard);
      guard = setTimeout(function () { if (active) { log.add("warn", "Skip didn't land in time: back to the stream"); end(500); } }, 10000);
    }
    function end(ms) {
      if (!active) return;
      clearTimeout(guard);
      // (Firefox gets to the new song a moment after the rest: the tuning sound lasts till then)
      if (engine.isRunning()) { guard = setTimeout(function () { end(ms); }, 50); return; }
      active = false;
      engine.skipDuck(false);
      stopBed(ms);
    }
    return {
      begin: begin,
      // landed on the skip's moment: the station's own tuning sound takes over from here
      land: function () {
        if (!active) return 0;
        var wait = t0 + CONFIG.SKIP_LANDS_MS - Date.now();
        if (wait > 30) {                                 // (not before its time: the tuning sound plays on)
          clearTimeout(guard);
          guard = setTimeout(function () { end(700); }, wait);
          return CONFIG.SKIP_LANDS_MS / 1000;
        }
        var s = (Date.now() - t0) / 1000; end(700); return s;
      },
      // the vote didn't skip after all: straight back to the song
      cancel: function () { end(150); },
      active: function () { return active; }
    };
  })();

