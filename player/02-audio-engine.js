  /* ---------------- Audio engine ----------------
     Two <audio> elements. A new connection is prepared on the idle one while the
     current one finishes its buffered audio, then they crossfade. A near-silent
     loop runs during any gap so Android keeps the page "playing" with the screen off
     (a silent page gets its timers frozen, which is why track changes stopped). */
  var engine = (function () {
    var A = new Audio(), B = new Audio();
    var cur = A, nxt = B;
    var keep = new Audio();
    var handlers = {};
    var wanted = false, connecting = false, unlocked = false;
    var gen = 0, held = null, holdTimer = null, fadeTimer = null;
    var lastTime = 0, lastAdvance = 0, lastBufEnd = 0, lastGrow = 0;
    var interrupted = 0, intTimer = 0;     // when the phone paused us (see the "pause" listener)
    var asked = false;                     // ...or the listener did (the lock screen, a headset): only they start it again
    var probing = 0, lastTryAt = 0, tryAway = false;   // (see probe; tryAway: the last start was made in the background)
    var bufDelay = 7; // seconds buffered ahead (Icecast's burst, see streamInfo); set from the stream on each connect (resetWatch)
    // The moment being heard, on this device's clock, driven by the audio element's own
    // playback position: it moves exactly as the sound does (stops on a stall, speeds up
    // while catching up) instead of jumping whenever the delay estimate is corrected.
    // K links the two clocks and is nudged towards the estimate only very slowly.
    var hc = { el: null, k: 0, ct: -1, at: 0, shown: 0, last: 0, exact: false };
    function heardAt() {
      if (synced && syncing()) return Date.now() / 1000;      // (the moment due now: see sync)
      // (straight from the stream when it can say: bufDelay starts each new connection at the
      // burst's size on paper, which for Opus is 1.5-2 s off, and the drift below took a
      // minute to make that up: the music ran ahead of the timeline after every reconnect)
      var due = audible(cur) ? heardDue(cur) : null;
      // (still in what a skip cut out, the old song: the new one isn't heard yet)
      var over = due != null ? cutOver(streamPos(cur)) : null;
      if (over) { hc.el = null; return over.at + srv.off - 0.3; }
      var nowS = Date.now() / 1000, est = due != null ? due : nowS + edgeOf(cur) - bufDelay;
      if (!audible(cur)) { hc.el = null; return est; }
      var ct = cur.currentTime, t = performance.now();
      if (hc.el !== cur || ct < hc.ct - 0.5) {            // new stream: start over
        hc.el = cur; hc.k = est - ct; hc.ct = ct; hc.at = t; hc.shown = 0; hc.last = t; hc.exact = due != null;
      } else if (ct !== hc.ct) { hc.ct = ct; hc.at = t; }
      // between the element's (coarse) updates, run on at the playback rate, never far
      var run = Math.min(0.25, (t - hc.at) / 1000 * (cur.playbackRate || 1));
      var target = est - ct, dt = Math.min(0.5, (t - hc.last) / 1000 || 0);
      hc.last = t;
      if (Math.abs(target - hc.k) > 2.5) hc.k = target;    // way off (e.g. after a long stall)
      else if (due != null && !hc.exact) { hc.k = target; hc.exact = true; }   // the stream can say now: from there
      else {                                               // otherwise drift, at most 3% speed
        var step = 0.03 * dt;
        hc.k += Math.max(-step, Math.min(step, target - hc.k));
      }
      var v = hc.k + ct + run;
      if (v < hc.shown && hc.shown - v < 0.3) v = hc.shown; // never step backwards
      hc.shown = v;
      return v;
    }
    var canFade = (function () { try { var a = new Audio(); a.volume = 0.5; return a.volume === 0.5; } catch (e) { return false; } })();

    [A, B].forEach(function (el) {
      // (when this stream's data started arriving, and how big a burst came with it: see lag())
      el.addEventListener("loadstart", function () { if (!el._feed) el._t0 = 0; });
      el.addEventListener("loadedmetadata", function () {
        if (el._feed || !/\/radio/.test(el.src)) return;              // (fed in: see feed)
        // when Icecast sent the burst: just after we asked for it (on a slow line the burst
        // takes a while to arrive, and its first bytes alone made this up to 1 s late)
        var nowS = Date.now() / 1000;
        el._t0 = el._req && srv.rtt < 5 ? Math.min(nowS, el._req + srv.rtt / 2) : nowS;
        var info = streamInfo(el.src);
        el._ogg = info.ogg; el._kbit = info.kbit; el._burstBytes = info.bytes; el._burst = info.burst;
        el._edge0 = edgeOf(el);
        el._ct0 = 0;
      });
      // where its clock starts: 0, or (Chrome, Opus) the encoder's clock at the burst's start
      el.addEventListener("loadeddata", function () {
        if (!el._t0 || el._feed) return;
        el._ct0 = el._aimed ? 0 : el.currentTime || 0;                  // (already moved: see aimFirst)
        if (el._ogg && sideClock === null) sideClock = !(el._ct0 > 1);   // (on the encoder's clock: no need)
      });
      el.preload = "none";
      el.setAttribute("playsinline", "");
      // (not while paused by the phone or a headset: a paused stream's connection is let go by
      // the server after a while, and reconnecting then started the music again by itself)
      el.addEventListener("ended", function () { if (el === cur && wanted && !interrupted && el.src !== keep.src) curDown("ended"); });
      el.addEventListener("error", function () {
        if (el === cur && wanted && !interrupted && el.getAttribute("src") && el.src !== keep.src) curDown("error");
      });
      // ran out of audio (slow network, dropped connection): say so at once, so the tuning
      // sound covers the gap instead of silence
      // (not our own jump into step with everyone, see sync: the player waits a moment there)
      el.addEventListener("waiting", function () { if (el === cur && wanted && !connecting && el.src !== keep.src && !(el._sought && performance.now() - el._sought < 1500)) starve(true); });
      el.addEventListener("playing", function () { if (el === cur) starve(false); });
      // The phone paused us: another app made a sound (a video, a voice message), a call came
      // in, the headphones came out. This used to count as pressing stop, so the radio stayed
      // off when the other app was done. Now it's an interruption: phones often hand the sound
      // back by themselves (then it just carries on), and otherwise it comes back the moment
      // you return to Raadio or press play on the lock screen.
      el.addEventListener("pause", function () {
        if (el !== cur || !wanted || el.ended || !el.getAttribute("src") || el.src === keep.src) return;
        if (interrupted) return;
        if (fadeTimer) {
          // Mid-crossfade it's either the phone, which pauses both streams, or the browser: Chrome
          // on Android pauses a stream that was still quiet while the page is in the background.
          // Start that one again; if the phone won't, it's an interruption after all. (Told apart
          // a moment later: the two pauses come one by one)
          var other = nxt;
          setTimeout(function () {
            if (el !== cur || !wanted || interrupted || !el.paused) return;
            if (fadeTimer && other.paused) { interrupt(); return; }
            var again = el.play();
            if (again && again.catch) again.catch(function () { if (el === cur && wanted && el.paused && !interrupted) interrupt(); });
          }, 150);
          return;
        }
        interrupt();
      });
      el.addEventListener("play", function () {
        if (el !== cur || !interrupted || probing) return;
        // They pressed pause themselves: it stays paused. (Unlocked, an iPhone puts a player back
        // to what it was doing when it was locked: a pause made on the lock screen was undone)
        if (asked) { try { el.pause(); } catch (e) { /* ignore */ } return; }
        var away = Date.now() - interrupted;
        interrupted = 0; clearTimeout(intTimer);
        // handed back quickly: carry on; after a longer pause, jump back to what's on air now
        if (away > 8000) connect("resume"); else emit("state", "live");
      });
    });

    var ANDROID_PHONE = /Android/.test(navigator.userAgent);
    function interrupt(byListener) {
      interrupted = Date.now();
      asked = !!byListener;
      // (a switch of quality under way is let go: its new stream went on by itself, kept asking
      // the phone for the sound back during a call, and left the radio off after it)
      endFade();
      if (weak.drop) weak.drop();
      emit("state", "paused");
      clearTimeout(intTimer);
      // not back within 20 s: let the connection go. The paused player itself stays as it is:
      // it's the one Android gives the sound back to when a call is over
      intTimer = setTimeout(function () {
        if (interrupted && cur.paused) { gen++; release(nxt); stopKeep(); connecting = false; if (cur._feed) cur._feed.stop(); }
      }, 20000);
      // A call in the first seconds of a stream started in the background: Android hadn't come
      // to know it yet, and doesn't give it the sound back. So it's tried again now and then, at
      // a whisper, for as long as a call may ring or be short (see probe)
      if (!byListener && ANDROID_PHONE && document.hidden && tryAway && Date.now() - lastTryAt < 5000) {
        probesTo = interrupted + 300000;
        clearTimeout(probeT); probeT = setTimeout(probe, 5000);
      }
    }
    // Safari's own pause, not the listener's: another tab (a video, a voice message on a web
    // page) starts its sound, and Safari asks the radio to pause through the lock-screen
    // "pause" (see setupMediaSession). That used to count as pressing stop, so the radio
    // stayed off for good once the other sound was done, not even the tuning sound. In the
    // background it's an interruption like a call: paused, still on, and back the moment you
    // return to Raadio or press play on the lock screen. (A try under way is let go: its
    // sound would fight the other tab's; returning starts a fresh one.)
    // byListener: it can only have been them (see setupMediaSession). Then it's a pause like any
    // music player's: it stays paused, also on coming back to the page (unlocking a phone often
    // opens it, and the music used to start by itself), until they press play.
    function hold(byListener) {
      if (!wanted) return false;
      if (Date.now() - takenAt < 500) byListener = false;              // (it was another tab: see taken)
      if (interrupted) { if (byListener) asked = true; return true; }   // (the phone already paused it: stays held)
      if (connecting || !audible(cur)) { gen++; connecting = false; clearHold(); release(nxt); stopKeep(); }
      // (the other stream of a switch first: with two playing, Chrome on Android forgets the one
      // that pauses. The other let go after it, none was left: the lock-screen player closed
      // 2.5 s later, and Play on it or on a headset did nothing)
      endFade();
      if (weak.drop) weak.drop();
      try { if (!cur.paused) cur.pause(); } catch (e) { /* ignore */ }
      interrupt(byListener);
      return true;
    }
    // On an iPhone that "pause" comes for a press on the lock screen and for another tab's sound
    // alike, with nothing in it to tell them apart. But what takes the sound also interrupts the
    // page's Web Audio, which a press never does (Safari says so ~0.1 s after the pause; iOS
    // 27). Then it wasn't the listener: the radio is back when they return to it.
    var takenAt = 0;
    function taken() {
      takenAt = Date.now();
      if (!QUIET_IDLE || !interrupted || !asked || takenAt - interrupted > 1000) return;
      asked = false;
      emit("state", "paused");
    }
    // Back on screen after the phone took the sound (Android). An incoming call lights the
    // screen up and shows the page for a moment while it's still ringing, and any sound tried
    // then is refused. Worse, Android then no longer gives the sound back to the paused stream
    // when the call is over: declined with a message, the radio stayed off until it was opened.
    // So nothing is tried until the page has stayed on screen a moment; then the paused stream
    // itself is tried, at a whisper. Let play, it goes on as usual. Refused, a call is on (other
    // apps give way, calls don't), so it's tried again every few seconds until that's over.
    var probeT = 0, probesTo = 0;
    function probeSoon() {
      clearTimeout(probeT);
      probeT = setTimeout(function () { if (!document.hidden) { probesTo = Date.now() + 600000; probe(); } }, 1500);
    }
    function probe() {
      clearTimeout(probeT); probeT = 0;
      if (probing || !wanted || !interrupted || asked || !cur.paused) return;
      var el = cur, vol = el.volume, mine = interrupted;
      probing = 1;
      try { el.volume = WHISPER; } catch (e) { /* ignore */ }
      var done = function () {
        if (!probing) return;
        probing = 0;
        try { el.volume = vol; } catch (e) { /* ignore */ }
        if (el !== cur || !wanted || interrupted !== mine || asked) return;
        if (!el.paused) { interrupted = 0; clearTimeout(intTimer); connect("resume"); }
        else if (Date.now() < probesTo) probeT = setTimeout(probe, 5000);
      };
      var p;
      try { p = el.play(); } catch (e) { done(); return; }
      if (p && p.catch) p.catch(function () { done(); });
      setTimeout(done, 700);
    }

    keep.loop = true;
    keep.preload = "auto";
    keep.src = silentWav();

    // Stopped, the radio stays in the notification bar (and on the lock screen), paused, with
    // its play button, as a music app does. Android's Chrome shows that notification only
    // while the page has a player loaded, and a stop unloads the streams (live radio isn't
    // held paused: it would go on downloading), so the notification went, and with nothing
    // playing Android soon closed the page in the background. So a stop leaves this one
    // loaded and paused in their place: 20 s of the same inaudible sound (a player under 5 s
    // doesn't get a notification), played for a moment so it counts, then paused. Play, from
    // the notification or the page, tunes in again as usual; it's put away once live.
    var park = new Audio(), parkSrc = "", parking = 0;
    park.preload = "auto";
    // Not only Android's Chrome: an iPhone, a Mac or a PC with nothing loaded has no Raadio
    // left to send a headset's or a keyboard's play to either. And Firefox (Firefox Focus on
    // Android) hands the buttons only to a player it has heard: it takes the near-silence of
    // ±1 step for silence. So pause on Bluetooth earbuds worked, and play then did nothing.
    // The parked sound is a 60 Hz hum some 70 dB down (and only for the moment it plays):
    // nothing anyone hears, but sound to Firefox.
    function parkOn() {
      if (!("mediaSession" in navigator)) return;
      try {
        if (!parkSrc) parkSrc = silentWav(20, true);
        if (park.src !== parkSrc) park.src = parkSrc;
        park.currentTime = 0;
        offStage(park, false);
        var mine = ++parking;
        var hold = function () {
          if (mine !== parking || wanted) return;
          try { park.pause(); navigator.mediaSession.playbackState = "paused"; } catch (e) { /* ignore */ }
        };
        var p = park.play();
        if (p && p.then) p.then(function () { setTimeout(hold, 500); }, function () { /* not allowed: as before */ });
        else setTimeout(hold, 500);
      } catch (e) { /* ignore */ }
    }
    function unpark() {
      parking++;
      if (!park.getAttribute("src")) return;
      try { park.pause(); park.removeAttribute("src"); park.load(); } catch (e) { /* ignore */ }
      offStage(park, true);
    }

    var starving = false;
    var stallAt = 0;
    function starve(on) {
      if (on === starving) return;
      starving = on;
      if (on) stallAt = Date.now();
      // (standing still with audio in hand, fed in: this browser's hiccup, not a weak line. Counted
      // as one, the second went down to Saver, and the count started over on the new stream)
      if (on && !(cur._sought && performance.now() - cur._sought < 1500) && ahead(cur) > 1) { hiccup("stall"); if (cur._feed) stallAt = 0; }
      else if (stallAt) { if (!(cur._sought && performance.now() - cur._sought < 1500)) weak.stalled(Date.now() - stallAt); stallAt = 0; }
      emit(on ? "stall" : "flow");
    }
    function emit(evt, data) {
      if (evt === "state" && data === "live") unpark();
      (handlers[evt] || []).forEach(function (fn) { try { fn(data); } catch (e) { console.error(e); } });
    }
    function on(evt, fn) { (handlers[evt] = handlers[evt] || []).push(fn); }

    // faint: a 60 Hz hum ~70 dB down instead (see parkOn), still far below hearing
    function silentWav(secs, faint) {
      var rate = 8000, n = rate * (secs || 1);   // (1 s unless asked), 16-bit mono
      var buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      function w(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
      w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ");
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      w(36, "data"); v.setUint32(40, n * 2, true);
      // ±1 LSB (about -90 dB): inaudible, but not digital silence, so the page still counts as playing
      for (var i = 0; i < n; i++) v.setInt16(44 + i * 2, faint ? Math.round(10 * Math.sin(2 * Math.PI * 60 * i / rate)) : (i & 1) ? 1 : -1, true);
      return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
    }

    // Opus if this browser says it can play it, MP3 otherwise. A fallback to MP3 after
    // failures lasts only until the page is reloaded: a server restart used to be enough
    // to switch a listener to MP3 for a whole day.
    store.del("raadio.codec");
    var useOpus = (function () {
      try { return !!new Audio().canPlayType('audio/ogg; codecs="opus"'); } catch (e) { return false; }
    })();
    var opusWorked = false;
    var playedHere = false;          // a stream has played from the current address (see fail)
    var QUALITY_FADE_MS = 1200;      // HQ <-> Saver: long and eased, so the change in tone isn't a step
    var everPlayed = false;          // anything has played since the page opened
    // "high" (HQ) or "saver", for Opus and MP3 alike
    var quality = store.get("raadio.quality", "high") === "saver" ? "saver" : "high";
    var prefer = quality;            // what the listener picked (quality: what's playing; see weak)
    // In Iran (the device's time zone, which a VPN doesn't change) the line abroad is long
    // and often throttled: unless the listener has picked a quality, start on Saver (half
    // the data, so the first seconds arrive sooner) and go up to HQ by itself once the stream
    // has played steadily (weak.tick), the same way as after a weak spell.
    var startLow = store.get("raadio.quality", null) === null && (function () {
      try { return Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Tehran"; } catch (e) { return false; }
    })();
    if (startLow) quality = "saver";
    var liteWorked = false;
    function lite() { return quality === "saver"; }
    // The burst Icecast sends a new listener (deploy/icecast). MP3: what browsers wait for
    // before they start playing, plus 3 s; in seconds that's exact. Opus: ~28 s more on top,
    // the buffer that carries the music through a dropped connection (see feed); Opus's
    // bitrate varies, and with the Ogg pages its bursts hold less than their bytes say
    // (measured against the encoder's clock: 56 KB was ~6.0 s for HQ, not 7, and 44 KB ~10.1 s
    // for Saver, not 11; the rest at ~8.4 KB/s and ~4.2 KB/s). Only players without that clock
    // go by these figures.
    function streamInfo(url) {
      var ogg = /\.opus/.test(url), small = /-lite\./.test(url);
      var kbit = ogg ? (small ? 32 : 80) : (small ? 64 : 160);
      var bytes = ogg ? (small ? 128000 : 320000) : (small ? 152000 : 192000);
      return { ogg: ogg, kbit: kbit, bytes: bytes, burst: ogg ? (small ? 30.1 : 29.8) : bytes * 8 / 1000 / kbit };
    }
    function burstSeconds() { return streamInfo(streamUrl()).burst; }
    function streamUrl() {
      var path = useOpus ? (lite() ? CONFIG.STREAM_OPUS_LITE : CONFIG.STREAM_OPUS)
                         : (lite() ? CONFIG.STREAM_MP3_LITE : CONFIG.STREAM_MP3);
      return hosts.current() + path + "?t=" + Date.now();
    }

    function release(el) {
      if (el._feed) { el._feed.stop(); el._feed = null; }
      el._stepping = el._running = el._aimed = el._gkIn = false;
      el._g0 = null;                   // (its side clock was for the stream it had: see openStream)
      el._stepping = false;
      try { el.pause(); } catch (e) { /* ignore */ }
      el.removeAttribute("src");
      try { el.load(); } catch (e) { /* ignore */ }
      el.volume = 1;
      el.playbackRate = 1;
      el.preload = "none";
      offStage(el, true);
    }

    function audible(el) { return !!el.getAttribute("src") && el.src !== keep.src && !el.paused && !el.ended && el.readyState >= 2; }
    function bufferedEnd(el) { try { var b = el.buffered; return b.length ? b.end(b.length - 1) : 0; } catch (e) { return 0; } }
    function ahead(el) { return Math.max(0, bufferedEnd(el) - el.currentTime); }
    // ---- Which moment is this speaker playing? ----
    // The server's /now-playing gives: `edge`, how far each stream's newest audio runs ahead
    // of its due time (the controller keeps ~1 s queued in front of real time), and `clock`,
    // when the encoder's first sample was due. started_at and the waveform are due times.
    var srv = { edge: null, clock: null, off: 0, rtt: 1e9, at: 0, sync: null, seen: [] };
    // ---- The station's clock against this device's (srv.off) ----
    // Each /now-playing reply says what time it is at the station. It was said somewhere between
    // the asking and the reply arriving, so it's right to within half the round trip: the faster
    // the reply, the closer it pins the two clocks. What counts is the best of the last 10
    // minutes' replies, each a little less trusted the older it is (two clocks can run a hair
    // apart: 50 ppm allowed, generous). Only replies from then on count once a clock is set: this
    // device's (its time moved unlike the page's steady clock: set, or it slept), or the
    // server's (a reply that can't be squared with the best one).
    // (It used to take any reply within 30 ms of the fastest, and every minute whichever came:
    // the clock moved by tens of ms every few replies, and every speaker with it. Chrome hid
    // that with its 0.2% nudge; Firefox, which can only jump, hiccupped.)
    function clockSample(off, rtt, at) {
      var s = srv.seen, b = null, i, wall = Date.now() / 1000, mono = performance.now() / 1000;
      if (s.length && Math.abs(wall - srv.wall - (mono - srv.mono)) > 0.1) s.length = 0;   // (this device's clock was set)
      srv.wall = wall; srv.mono = mono;
      function loose(x) { return x.rtt / 2 + 5e-5 * (at - x.at); }
      for (i = 0; i < s.length; i++) if (!b || loose(s[i]) < loose(b)) b = s[i];
      if (b && Math.abs(off - b.off) > rtt / 2 + loose(b) + 0.025) s.length = 0;   // (a clock was set)
      s.push({ off: off, rtt: rtt, at: at });
      while (at - s[0].at > 600 || s.length > 240) s.shift();
      for (i = 0, b = null; i < s.length; i++) if (!b || loose(s[i]) < loose(b)) b = s[i];
      srv.off = b.off; srv.rtt = b.rtt; srv.at = at;
    }
    function edgeOf(el) {
      var e = srv.edge && (el && el._ogg ? srv.edge.opus : srv.edge.mp3);
      return typeof e === "number" ? e : -CONFIG.SERVER_DELAY_S;     // (older server: its `delay`)
    }
    // Chrome plays an Opus stream on the encoder's own clock (Ogg granule positions), so
    // currentTime + clock is exactly the due time of what's playing, however much is buffered
    // or however big the burst really was (Opus's bitrate varies). Other players start at 0.
    // (Less what the skips cut out since the encoder started. Left out, a few skips made every
    // such player look like one that starts at 0: no longer in step, and its names and skips
    // timed by a guess.)
    function onClock(el) {
      if (!el._ogg || srv.clock == null || !el._t0) return false;
      var start = srv.clock + srv.off + el._ct0 - cutsBefore(el._ct0);   // the burst's first sound
      return Math.abs(start - (el._t0 + el._edge0 - el._burst)) < Math.max(5, el._burst);
    }
    // The due time (on this device's clock) of the sound under the playhead; null = unknown.
    // Otherwise from the burst: Icecast sends a new listener its burst (burstSeconds) the
    // moment it connects, ending at the stream's edge, then the stream in real time.
    // (The browser's own "buffered" can't be used: Chrome only reports the couple of seconds
    // it has unpacked, and skips were landing up to 8 s off.)
    var MP3_SHIFT = 0.015;
    function heardDue(el) {
      if (!el || !el._t0 || !(el.currentTime > 0 || (el._g0 != null && el.readyState >= 2))) return null;
      var sp = streamPos(el);
      if (sp != null) return srv.clock + srv.off + sp - cutsBefore(sp);   // (see openStream; cuts: see sync)
      // (MP3 really plays a little further along than its bytes say: measured against Opus's
      // exact clock; mostly the part-frame it skips at the burst's start)
      return el._t0 + el._edge0 - el._burst + (el.currentTime - el._ct0) + (el._ogg ? 0 : MP3_SHIFT);
    }
    // ---- Everyone hears the same moment (the server's SYNC) ----
    // The station runs `lead` seconds ahead of what's heard, and every player plays the moment
    // due now on the station's clock (its own clock set by srv.off): so all of them play the
    // same moment together, each with `lead` seconds in hand. A skip is a cut: at `at` everyone
    // jumps from stream second `from` to `to`, and the clock loses `shift` from there on.
    // Players on the encoder's clock (Opus: fed in, or Safari's side clock) can do this; MP3
    // plays on by itself as before.
    // where this player is: seconds into the encoder's stream (null: it can't tell)
    function streamPos(el) {
      if (!el || !el._ogg || srv.clock == null) return null;
      if (el._feed || onClock(el)) return el.currentTime;
      if (el._g0 != null) return el._g0 + el.currentTime;
      return null;
    }
    function setPos(el, sp) {
      try { el.currentTime = el._feed || onClock(el) ? sp : sp - el._g0; } catch (e) { /* ignore */ }
      el._seekCt = el.currentTime;                    // (where it landed: see stepIn)
      lastTime = 0;                                   // (the watchdog: a jump back isn't a stall)
    }
    // what the cuts before stream second sp took off the clock
    function cutsBefore(sp) {
      var y = srv.sync;
      if (!y) return 0;
      var z = y.before || 0;
      for (var i = 0; i < y.cuts.length; i++) if (y.cuts[i].to <= sp) z += y.cuts[i].shift;
      return z;
    }
    // What a skip cuts out is still in the stream: a player that can't jump (Chrome playing the
    // Icecast stream itself) comes past it. The cut whose cut-out part stream second `sp` is in,
    // or (with `at`, a moment on this device's clock) the cut made then.
    function cutOver(sp, at) {
      var c = srv.sync ? srv.sync.cuts : [];
      for (var i = 0; i < c.length; i++) if (at != null ? Math.abs(c[i].at + srv.off - at) < 1.5 : sp >= c[i].from && sp < c[i].to) return c[i];
      return null;
    }
    // a skip's cut made in the last few seconds
    function justCut() {
      var n = Date.now() / 1000 - srv.off;
      return !!srv.sync && srv.sync.cuts.some(function (c) { return n >= c.at - 0.5 && n < c.at + 4; });
    }
    // where everyone is now (stream seconds)
    function syncTarget() {
      var y = srv.sync, now = Date.now() / 1000, z = y.before || 0;
      for (var i = 0; i < y.cuts.length; i++) if (y.cuts[i].at + srv.off <= now) z += y.cuts[i].shift;
      return now - srv.off - srv.clock + z;
    }
    var synced = false, nudging = false;
    // Safari never changes speed and never jumps mid-song: each change of speed was a glitch of a
    // few ms, and each jump a skip; both were heard as gaps in the song. Heard and in step, being
    // off by up to HOLD (a drift, or behind after a stall) waits for the next song change and is
    // put right there with one jump, inside the blend, where it's hidden. Further off is a cut (a
    // skip landing on a new song): at once. (A device's sound clock drifts ~0.1 s an hour at most;
    // a stall leaves it behind by its length, so it plays on that far behind until the song ends.)
    // Firefox playing a plain stream the same: it can't jump there (see runIn).
    var HOLD = 3, songAtDev = null;
    var IOS = QUIET_IDLE;
    // (Chrome, Firefox and the rest on an iPhone are Safari underneath: they play as it does)
    var SAFARI = IOS || (function () {
      var u = navigator.userAgent; return /Safari\//.test(u) && !/Chrome\/|Chromium|CriOS|FxiOS|EdgiOS|Edg\/|OPR\/|Android/.test(u);
    })();
    function songChange() {
      var n = Date.now() / 1000;
      return songAtDev != null && n > songAtDev + 0.5 && n < songAtDev + 3;
    }
    function syncing() { return !!srv.sync && srv.clock != null && streamPos(cur) != null; }
    // ---- Firefox (Gecko) ----
    // Its playhead can't be read or steered as Chrome's and Safari's can, and this sync made
    // Firefox wobble (a jump every second or so, 0.1-0.4 s back and forth) and after ~20 s go
    // silent, the time still moving. Three things are different there (measured in Zen, Firefox
    // 159, on a Mac):
    // - currentTime moves in 40 ms steps, so a reading can be up to 80 ms old. Taken as the
    //   playhead, that's "a few hundredths off" all the time: the nudge switched speed up to 20
    //   times a second, and now and then a reading set off a jump.
    // - a change of speed moves the playhead ~30 ms at once, so a nudge there is a skip, not a
    //   gentle correction.
    // - after a jump the playhead stands still: ~50 ms, but after a run of jumps and speed
    //   changes a second or more. Taken as being late, that set off the next jump half a second
    //   later, and the next: the playhead never got going again (the silence), moved on only by
    //   the jumps.
    // So in Firefox the playhead is where the freshest of the last 1.5 s of readings puts it (a
    // reading is only ever behind it, never ahead; 1.5 s, so a background tab's slower timer
    // still gets a few), the speed is never changed, and after a jump nothing is judged until
    // the playhead has moved on from it. (Against the station's clock it held within 15 ms for
    // minutes with no correction at all, so jumps alone keep it in step.)
    var GECKO = typeof HTMLMediaElement !== "undefined" && typeof HTMLMediaElement.prototype.mozCaptureStream === "function";
    // Coming back on screen (the app opened again), its readings are judged afresh: in the
    // background its timers ran once a second or less, and the first readings after it hadn't
    // caught up yet. Taken as the playhead, a stale one looked far behind and set off a jump,
    // and the next, fresh, one jumped back: a skip and a repeat, heard just as the app opened
    // (Firefox Focus on Android). So for 1.5 s nothing is judged, and once this stream has been
    // in step on good readings (_gkIn), an unsure reading never sets off a jump.
    var gk = null, gkBack = 0;       // gk: { el, sought, sp, w (when sp last moved), moved, at: [[w, sp - w]] }
    function geckoPos(el, sp, now) {
      var w = now / 1000, o = sp - w, best = -1e9, i;
      if (!gk || gk.el !== el || gk.sought !== el._sought) gk = { el: el, sought: el._sought, sp: sp, w: w, moved: !el._sought, at: [] };
      if (sp !== gk.sp) { gk.moved = true; gk.sp = sp; gk.w = w; }
      if (!gk.moved) return now - el._sought > 3000 ? { sp: sp, sure: false } : null;   // (a jump still landing)
      if (w - gk.w > 0.15) { gk.at = []; return { sp: sp, sure: false }; }              // (standing still)
      while (gk.at.length && w - gk.at[0][0] > 1.5) gk.at.shift();
      for (i = 0; i < gk.at.length; i++) best = Math.max(best, gk.at[i][1]);
      if (o < best - 0.1) { gk.at = []; best = -1e9; }     // (more than a step behind the rest: it lost time unseen, start again)
      gk.at.push([w, o]);
      best = Math.max(best, o);
      return { sp: w + best, sure: w - gk.at[0][0] >= 0.25 };
    }
    // Every device should make the same sound at the same moment, not just play the same
    // moment: so each one plays that much ahead of what everyone hears as its own sound takes to
    // reach the air (its speaker, or Bluetooth headphones' quarter of a second), when the
    // browser says how long that is. And Opus in Chrome comes out 8.7 ms sooner than its
    // currentTime says (measured against a station's clicks): it's held back by that much.
    var OPUS_EARLY = 0.0087;
    function soundLate(el) {
      var l = typeof tuning !== "undefined" && tuning.outputLatency ? tuning.outputLatency() : 0;
      var opus = !GECKO && !!el._ogg;
      return Math.round((l - (opus ? OPUS_EARLY : 0)) * 1000) / 1000;
    }
    setInterval(function () {
      if (!srv.sync || srv.clock == null || !wanted || connecting || held || fadeTimer || weak.op) return;
      var el = cur;
      if (!audible(el)) return;
      var sp = streamPos(el);
      if (sp == null) { synced = false; return; }
      if (el._stepping || (SAFARI && el._g0 != null && el.seeking && performance.now() - (el._sought || 0) < 2000)) return;   // (see stepIn; a jump whose sound is still to come in)
      var t = syncTarget() + soundLate(el), now = performance.now(), g = null;
      if (GECKO && now - gkBack < 1500) { gk = null; return; }
      if (GECKO && !(g = geckoPos(el, sp, now))) return;
      if (g) sp = g.sp;
      var err = sp - t;
      // (a jump is still landing. Firefox: until its playhead is read well, unless it's far off
      // with no jump of its own just before, as when the stream has just started)
      if (g ? !g.sure && (el._gkIn || (el._sought && now - el._sought < 3000) || Math.abs(err) < 0.5) : el._sought && now - el._sought < 400) return;
      // A jump lands a little late (the player has to start again from there), and by how much
      // differs: each one learns from the last, so the next lands on time. (Firefox: only from
      // an ordinary landing, not one where the playhead stood still for long.)
      // From the lead that jump was aimed with (el._aim): the first one learnt from 0 instead of
      // the default it used, so it came out ~50 ms short, and the next jump, a skip, landed that
      // far behind and spent ~20 s on a speed change getting back
      if (el._sought && !el._learnt) {
        el._learnt = true;
        if (Math.abs(err) < (g ? 0.15 : 0.5)) el._lead = clamp((el._aim != null ? el._aim : el._lead || 0) - err, -0.1, 0.4);
      }
      var run = plainGecko(el);                             // (no jumps there: see runIn)
      var holds = synced && (SAFARI || run);                // (see HOLD)
      if (holds && Math.abs(err) > 0.03 && Math.abs(err) <= HOLD && !(songChange() && el._songJump !== songAtDev)) {
        if (nudging) { nudging = false; try { el.playbackRate = 1; } catch (e) { /* ignore */ } }
        return;
      }
      if (Math.abs(err) > (holds ? 0.03 : 0.06)) {
        // off by more than a hair (just started, a cut, back from a stall): jump there, if it's
        // in hand. (Not in hand: what everyone hears now never came here, or a relay sends
        // too little; it plays on by itself.)
        // (what's in hand is on the player's own clock. Safari counts plain Opus from 0: taken as
        // the stream's own time, nothing was ever in hand there, so an iPhone stayed ~4 s behind
        // everyone, and after a skip it played the old song to its end)
        var tt = t - (el._feed || onClock(el) ? 0 : el._g0);
        var b = el.buffered;
        if (b.length && tt >= b.start(0) && tt <= bufferedEnd(el) - 0.5) {
          if (holds) el._songJump = songAtDev;               // (once per song change: see HOLD)
          if (synced && !justCut()) hiccup("jump");             // (a skip's jump isn't one)
          if (run && err > 1) {                  // (ahead of everyone: a new stream is there sooner than waiting)
            synced = false;
            try { el.muted = true; } catch (e) { /* ignore */ }
            emit("settling"); connect("resync");
            return;
          }
          if (run) { runIn(el); return; }
          el._aim = el._lead != null ? el._lead : el._feed ? 0.03 : seekLead;
          setPos(el, t + el._aim);
          el._sought = now; el._learnt = false;
          if (!synced) emit("synced", { by: err });
          synced = true;
        } else synced = false;
        if (nudging) { nudging = false; try { el.playbackRate = 1; } catch (e) { /* ignore */ } }
        return;
      }
      synced = true;
      if (g && g.sure) el._gkIn = true;
      if (SAFARI || g) return;                               // (neither changes speed: see HOLD, geckoPos)
      // a few hundredths off (the devices' sound clocks run a hair apart): 0.2% faster or
      // slower until it's back (a pitch change of 3 cents, too small to hear: a semitone is 100)
      // (from 5 ms off, to within 2 ms: devices side by side heard a 12 ms difference as the
      // start of an echo. The pitch is set once, not at each change)
      if (!nudging && Math.abs(err) > 0.005) nudging = true;
      else if (nudging && Math.abs(err) < 0.002) nudging = false;
      var r = nudging && rateWorks ? (err > 0 ? 0.998 : 1.002) : 1;
      if (r !== 1 && !el._pitchSet) { el._pitchSet = true; try { el.preservesPitch = false; el.webkitPreservesPitch = false; el.mozPreservesPitch = false; } catch (e) { /* ignore */ } }
      if (el.playbackRate !== r) { try { el.playbackRate = r; } catch (e) { /* ignore */ } }
    }, 50);

    // Safari plays Opus from 0, not on the encoder's clock (see onClock), so it can't say which
    // moment it's playing: the timeline went by the burst's size, which varies with the music,
    // and switching HQ <-> Saver couldn't be lined up (it jumped ~4.5 s). The stream itself can
    // say: a second request made together with the player's gets the very same burst from
    // Icecast (checked: every time, within 50 ms of each other), and its first audio page's
    // granule position is that moment on the encoder's clock. Read just that, and hang up.
    var sideClock = null;            // does this browser need it? (learned from its first stream)
    function hasClock(el) { return onClock(el) || (!!el._ogg && el._g0 != null && srv.clock != null); }
    function opusSamples(b, o, len) { // 48 kHz samples in one Opus packet (RFC 6716, 3.1)
      var toc = b[o], cfg = toc >> 3, c = toc & 3;
      var fs = cfg < 12 ? [480, 960, 1920, 2880][cfg & 3] : cfg < 16 ? [480, 960][cfg & 1] : [120, 240, 480, 960][cfg & 3];
      return fs * (c === 0 ? 1 : c < 3 ? 2 : len > 1 ? b[o + 1] & 63 : 1);
    }
    // where the first audio page starts on the encoder's clock (seconds), less the stream's
    // pre-skip as Chrome counts it (checked against Chrome's own clock: the same to the ms);
    // undefined: more bytes needed
    function firstPage(b) {
      var i = 0, k, skip = 312;
      while (i + 27 <= b.length) {
        if (b[i] !== 79 || b[i + 1] !== 103 || b[i + 2] !== 103 || b[i + 3] !== 83) { i++; continue; }   // "OggS"
        var n = b[i + 26], body = i + 27 + n, size = 0;
        if (body > b.length) return undefined;
        for (k = 0; k < n; k++) size += b[i + 27 + k];
        if (body + size > b.length) return undefined;
        var lo = (b[i + 6] | b[i + 7] << 8 | b[i + 8] << 16 | b[i + 9] << 24) >>> 0;
        var hi = (b[i + 10] | b[i + 11] << 8 | b[i + 12] << 16 | b[i + 13] << 24) >>> 0;
        if (size >= 12 && b[body] === 79 && b[body + 4] === 72) skip = b[body + 10] | b[body + 11] << 8;   // "OpusHead"
        if ((lo || hi) && hi < 0x80000000 && !(b[i + 5] & 1)) {        // audio, not continued from before
          var samples = 0, len = 0, o = body;
          for (k = 0; k < n; k++) {
            len += b[i + 27 + k];
            if (b[i + 27 + k] < 255) { if (len) samples += opusSamples(b, o, len); o += len; len = 0; }
          }
          return (hi * 4294967296 + lo - samples - skip) / 48000;
        }
        i = body + size;
      }
      return undefined;
    }
    function openStream(el, url) {
      if (el._feed) { el._feed.stop(); el._feed = null; }
      el._req = Date.now() / 1000; el._g0 = null; el._g0Due = false;
      if (useMSE && /\.opus/.test(url)) { feed(el, url); return; }
      el.src = url;
      if (sideClock === false || !/\.opus/.test(url) || !window.fetch || !window.AbortController) return;
      var src = el.src, ctrl = new AbortController(), buf = new Uint8Array(0), over = false;
      el._g0Due = true;                       // (its clock is on its way)
      function done(g) {
        if (over) return;
        over = true;
        if (el.src === src) el._g0Due = false;
        try { ctrl.abort(); } catch (e) { /* ignore */ }
        if (g != null && el.src === src) el._g0 = g;
      }
      setTimeout(function () { done(null); }, 10000);
      fetch(url.replace(/\?.*/, "") + "?c=" + Date.now(), { cache: "no-store", signal: ctrl.signal }).then(function (res) {
        if (!res.ok || !res.body || !res.body.getReader) { done(null); return; }
        var reader = res.body.getReader();
        (function more() {
          reader.read().then(function (r) {
            if (over) return;
            if (r.done) { done(null); return; }
            var b = new Uint8Array(buf.length + r.value.length);
            b.set(buf); b.set(r.value, buf.length); buf = b;
            var g = firstPage(buf);
            if (g !== undefined) done(g);
            else if (buf.length > 65536) done(null);
            else more();
          }, function () { done(null); });
        })();
      }, function () { done(null); });
    }

    // ---- Ogg Opus -> WebM, for Media Source in browsers that only take WebM (Chrome, Firefox) ----
    // The station's Opus stream is Ogg; Chrome's and Firefox's Media Source take Opus only in
    // WebM. Each Ogg page's packets become one WebM cluster (no re-encoding: the same Opus
    // packets), timed from the first audio page firstPage() reads the clock from, so the feed's
    // clock (timestampOffset = that page's moment) holds just as with Ogg in Safari.
    function OggToWebm() {
      var buf = new Uint8Array(0), started = false, part = null, samples = 0;
      function vint(n) {                                  // EBML size, always 8 bytes (valid, simple)
        var b = new Uint8Array(8); b[0] = 1;
        for (var k = 7; k >= 1; k--) { b[k] = n & 255; n = Math.floor(n / 256); }
        return b;
      }
      function cat(list) {
        var n = 0, k; for (k = 0; k < list.length; k++) n += list[k].length;
        var o = new Uint8Array(n), at = 0;
        for (k = 0; k < list.length; k++) { o.set(list[k], at); at += list[k].length; }
        return o;
      }
      function el(id, body) { return cat([new Uint8Array(id), vint(body.length), body]); }
      function uint(id, v) {
        var b = []; do { b.unshift(v & 255); v = Math.floor(v / 256); } while (v > 0);
        return el(id, new Uint8Array(b));
      }
      function str(id, t) { var b = new Uint8Array(t.length); for (var k = 0; k < t.length; k++) b[k] = t.charCodeAt(k); return el(id, b); }
      function flt(id, v) { var b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v); return el(id, b); }
      function init(head) {                                // EBML header, Segment (size unknown), Info, Tracks
        var ch = head.length > 9 ? head[9] : 2;
        return cat([
          el([0x1A, 0x45, 0xDF, 0xA3], cat([uint([0x42, 0x86], 1), uint([0x42, 0xF7], 1), uint([0x42, 0xF2], 4), uint([0x42, 0xF3], 8),
                                            str([0x42, 0x82], "webm"), uint([0x42, 0x87], 4), uint([0x42, 0x85], 2)])),
          new Uint8Array([0x18, 0x53, 0x80, 0x67, 0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]),
          el([0x15, 0x49, 0xA9, 0x66], cat([uint([0x2A, 0xD7, 0xB1], 1000000), str([0x4D, 0x80], "raadio"), str([0x57, 0x41], "raadio")])),
          el([0x16, 0x54, 0xAE, 0x6B], el([0xAE], cat([uint([0xD7], 1), uint([0x73, 0xC5], 1), uint([0x83], 2), str([0x86], "A_OPUS"),
            el([0x63, 0xA2], head), uint([0x56, 0xBB], 80000000), el([0xE1], cat([flt([0xB5], 48000), uint([0x9F], ch)]))])))
        ]);
      }
      function cluster(packets) {                          // one page's packets: [{data, at (samples)}]
        if (!packets.length) return null;
        var tc = Math.round(packets[0].at / 48), blocks = [uint([0xE7], tc)];
        for (var k = 0; k < packets.length; k++) {
          var rel = Math.round(packets[k].at / 48) - tc;
          var h = new Uint8Array([0x81, (rel >> 8) & 255, rel & 255, 0x80]);   // track 1, keyframe
          blocks.push(el([0xA3], cat([h, packets[k].data])));
        }
        return el([0x1F, 0x43, 0xB6, 0x75], cat(blocks));
      }
      return {
        // more Ogg bytes in; the WebM bytes they make (an init segment first)
        push: function (bytes) {
          var b = new Uint8Array(buf.length + bytes.length); b.set(buf); b.set(bytes, buf.length); buf = b;
          var i = 0, res = [];
          while (i + 27 <= buf.length) {
            if (buf[i] !== 79 || buf[i + 1] !== 103 || buf[i + 2] !== 103 || buf[i + 3] !== 83) { i++; continue; }
            var n = buf[i + 26], body = i + 27 + n, size = 0, k;
            if (body > buf.length) break;
            for (k = 0; k < n; k++) size += buf[i + 27 + k];
            if (body + size > buf.length) break;
            var cont = buf[i + 5] & 1, lo = (buf[i + 6] | buf[i + 7] << 8 | buf[i + 8] << 16 | buf[i + 9] << 24) >>> 0;
            var hi = (buf[i + 10] | buf[i + 11] << 8 | buf[i + 12] << 16 | buf[i + 13] << 24) >>> 0;
            if (size >= 8 && buf[body] === 79 && buf[body + 4] === 72) {   // "OpusHead"
              res.push(init(buf.slice(body, body + size)));
            } else if (!started && (lo || hi) && hi < 0x80000000 && !cont) {
              started = true;                              // (from the same page as firstPage)
            }
            if (started) {
              var packets = [], o = body, len = 0;
              if (cont && !part) {                         // (the rest of a packet we never saw the start of)
                for (k = 0; k < n && buf[i + 27 + k] === 255; k++) o += 255;
                if (k < n) { o += buf[i + 27 + k]; k++; } else { i = body + size; continue; }
              } else k = 0;
              for (; k < n; k++) {
                len += buf[i + 27 + k];
                if (buf[i + 27 + k] < 255) {
                  var d = buf.slice(o, o + len);
                  if (part) { d = cat([part, d]); part = null; }
                  if (d.length) { packets.push({ data: d, at: samples }); samples += opusSamples(d, 0, d.length); }
                  o += len; len = 0;
                }
              }
              if (len) part = part ? cat([part, buf.slice(o, o + len)]) : buf.slice(o, o + len);   // (goes on next page)
              var c = cluster(packets);
              if (c) res.push(c);
            }
            i = body + size;
          }
          buf = buf.slice(i);
          return res;
        }
      };
    }

    // ---- The stream fed in by the page (Media Source): Safari on a Mac, Chrome, Firefox ----
    // A browser playing a live stream itself waits for a good deal in hand before it plays
    // (Safari ~4.5 s; Chrome a whole 32 KB beyond the playhead, ~2 s of MP3, ~4 s of Opus), so a
    // skip couldn't land sooner. Fed in by the page through Media Source, it plays on with under
    // a second in hand (measured in Safari: 8 s with 0.6-0.9 s, no stutter), at any speed, and on
    // the encoder's own clock (the first page's moment set as where the data starts), so skips,
    // lined-up quality switches and the timeline all work as before, and skips land sooner.
    // Safari takes the Ogg as it comes; Chrome and Firefox take Opus only in WebM, so the page
    // repackages it (OggToWebm). Not on iPhone (no Media Source there). ?mse=0 turns it off.
    // Firefox on Android (Firefox, Firefox Focus: GeckoView) stutters on a stream fed in by the
    // page (heard on a phone in Firefox Focus; with ?mse=0 it played smoothly). There it plays
    // the Icecast stream itself. ?mse=1 to test.
    var GECKO_ANDROID = (function () {
      try {
        return /Android/i.test(navigator.userAgent) && typeof HTMLMediaElement.prototype.mozCaptureStream === "function";
      } catch (e) { return false; }
    })();
    var mseParam = (function () {
      try { return new URLSearchParams(location.search).get("mse"); } catch (e) { return null; }
    })();
    // Any other browser where the fed stream kept hiccuping (see stutter) is remembered, and
    // plays the Icecast stream itself for 30 days. ?mse=1 still tests the fed stream.
    var directUntil = +store.get("raadio.direct", 0) || 0;
    var DIRECT = Date.now() < directUntil && mseParam !== "1";
    var MSE_TYPE = (function () {
      try {
        if (!(window.MediaSource && window.fetch && window.ReadableStream && window.AbortController)) return null;
        if (MediaSource.isTypeSupported('audio/ogg; codecs="opus"')) return 'audio/ogg; codecs="opus"';
        if (MediaSource.isTypeSupported('audio/webm; codecs="opus"')) return 'audio/webm; codecs="opus"';
      } catch (e) { /* ignore */ }
      return null;
    })();
    var useMSE = (function () {
      try {
        if (mseParam === "0" || mseParam === "1") return mseParam === "1" && !!MSE_TYPE;
        return !!MSE_TYPE && !GECKO_ANDROID && !DIRECT && !(/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
      } catch (e) { return false; }
    })();
    var mseWorked = false;
    // Stutter check: a stream the page feeds in can hiccup on a device whose browser plays it
    // badly (Firefox on Android did; a coarse or jittery clock, from privacy settings say, does
    // the same), while the stream the browser fetches itself plays smoothly. A hiccup is the
    // playhead stopping with audio still in hand (not a weak line: that runs dry), or a jump
    // to get back in step after it had been in step (not in a stream's first 10 s: a start or a
    // skip settling in). Four within a minute and this device
    // plays the Icecast stream itself, from now and for 30 days (directUntil).
    var stutter = { at: [], gone: false };
    function hiccup(why) {
      var now = Date.now();
      if (stutter.gone || mseParam === "1" || !cur._feed || !navigator.onLine || now / 1000 - (cur._req || 0) < 10) return;
      if (stutter.at.length && now - stutter.at[stutter.at.length - 1] < 2000) return;   // (one hiccup: a stall and the jump after it)
      stutter.at.push(now);
      while (now - stutter.at[0] > 60000) stutter.at.shift();
      emit("hiccup", { why: why, n: stutter.at.length });
      if (stutter.at.length < 4) return;
      stutter.gone = true;
      directUntil = now + 30 * 864e5;
      store.set("raadio.direct", directUntil);
      useMSE = false;
      emit("codec", "direct");
      connect("stutter");
    }
    var MSE_NEED = 1.5;              // seconds in hand a skip lands with (Safari plays on with less)
    // Old audio out of a fed stream: all but the last `keep` seconds before the playhead, once that's
    // more than `least` seconds of it. (Safari can leave a scrap at the very start, 0.2 s. Going by
    // where the buffer starts, that was old audio for ever: it was taken out again and again, up to
    // thousands of times a second, and nothing new went in. The music ran dry ~25 s later and the
    // stream started over: Safari on a Mac, 25 December 2026. So what was taken out is remembered.)
    function oldOut(el, sb, f, keep, least) {
      var b = el.buffered, to = el.currentTime - keep;
      if (!b.length || to - Math.max(b.start(0), f.out || 0) <= least) return false;
      f.out = to;
      sb.remove(0, to);
      return true;
    }
    // When the connection breaks (a tunnel, a lift, a phone between masts) the music plays on
    // from what's in hand while the feed quietly connects again. Icecast hands every new
    // listener its burst (~28 s of Opus, deploy/icecast), and passes the encoder's Ogg pages
    // through untouched, numbered: so the new connection's pages after the last one that
    // arrived carry on exactly where it broke off, with nothing lost or played twice. Only
    // when the break outlasted the burst (or the station restarted: a new stream) does it give
    // up, and the watchdog reconnects as before.
    var RESUME_QUIET_MS = 8000;      // nothing arriving for this long: the connection is dead (each new one costs a burst)
    function feed(el, url) {
      var ms = new MediaSource(), ctrl = null, q = [], sb = null, head = new Uint8Array(0);
      var remux = /webm/.test(MSE_TYPE) ? OggToWebm() : null;
      function add(bytes) { if (!remux) { q.push(bytes); return; } var w = remux.push(bytes); for (var k = 0; k < w.length; k++) q.push(w[k]); }
      var g0 = null, offsetSet = false, started = false;
      var serial = null, lastSeq = -1, joining = false, rest = new Uint8Array(0), quiet = 0, tries = 0, retry = 0;
      var f = el._feed = { done: false, stopped: false, resuming: false, stop: function () {
        if (f.stopped) return;
        f.stopped = true;
        clearTimeout(quiet); clearTimeout(retry);
        try { if (ctrl) ctrl.abort(); } catch (e) { /* ignore */ }
        try { URL.revokeObjectURL(f.url); } catch (e) { /* ignore */ }
      }, now: function () { if (f.resuming && !f.stopped) { clearTimeout(retry); tries = 0; reopen(); } } };
      function broke() { if (f.stopped || el._feed !== f) return; f.stop(); el.dispatchEvent(new Event("error")); }
      el._t0 = 0;
      el.src = f.url = URL.createObjectURL(ms);
      function pump() {
        if (f.stopped || !sb || sb.updating || ms.readyState !== "open" || g0 == null) return;
        var b = el.buffered;
        try {
          if (!offsetSet) { sb.timestampOffset = g0; offsetSet = true; }
          if (!started && b.length) {                                    // (from the burst's start, as streams play)
            started = true;
            el.currentTime = el._ct0 = b.start(0);
          }
          if (oldOut(el, sb, f, 30, 30)) return;
          if (q.length) { sb.appendBuffer(q[0]); q.shift(); }
        } catch (e) {
          try { if (e && e.name === "QuotaExceededError" && oldOut(el, sb, f, 5, 5)) return; } catch (x) { /* broke */ }
          broke();
        }
      }
      ms.addEventListener("sourceopen", function () {
        if (f.stopped) return;
        try {
          sb = ms.addSourceBuffer(MSE_TYPE);
          sb.mode = "sequence";                                          // (one after another, from g0)
        } catch (e) { broke(); return; }
        sb.addEventListener("updateend", pump);
        sb.addEventListener("error", broke);
        pump();
      }, { once: true });
      // whole Ogg pages out of the bytes as they come; each new one of this stream goes in
      // (a reconnection starts with the stream's header pages and a burst that mostly arrived
      // already: those are skipped by their page number). false: it can't carry on.
      function pages(bytes) {
        var b = new Uint8Array(rest.length + bytes.length); b.set(rest); b.set(bytes, rest.length);
        var i = 0, ok = true;
        while (i + 27 <= b.length) {
          if (b[i] !== 79 || b[i + 1] !== 103 || b[i + 2] !== 103 || b[i + 3] !== 83) { i++; continue; }   // "OggS"
          var n = b[i + 26], body = i + 27 + n, size = 0;
          if (body > b.length) break;
          for (var k = 0; k < n; k++) size += b[i + 27 + k];
          if (body + size > b.length) break;
          var sn = (b[i + 14] | b[i + 15] << 8 | b[i + 16] << 16 | b[i + 17] << 24) >>> 0;
          var seq = (b[i + 18] | b[i + 19] << 8 | b[i + 20] << 16 | b[i + 21] << 24) >>> 0;
          if (serial == null) serial = sn;
          if (sn !== serial) { ok = false; break; }                      // (a new stream: the station restarted)
          if (seq > lastSeq) {
            if (joining && seq !== lastSeq + 1) { ok = false; break; }   // (pages missing: the break outlasted the burst)
            joining = false; lastSeq = seq;
            add(b.subarray(i, body + size).slice());
          }
          i = body + size;
        }
        rest = b.slice(i);
        return ok;
      }
      function giveUp(why) {
        f.resuming = false; f.done = true; f.end = why;
        try { if (ctrl) ctrl.abort(); } catch (e) { /* ignore */ }
        emit("resumed", { ok: false, why: why, tries: tries });
      }
      function lost(why) {                                               // the connection ended: connect again
        if (f.stopped || el._feed !== f) return;
        clearTimeout(quiet);
        try { if (ctrl) ctrl.abort(); } catch (e) { /* ignore */ }
        if (g0 == null) { broke(); return; }                             // (never got going: as any failed start)
        if (!f.resuming) {
          f.resuming = true; f.lostAt = Date.now(); f.end = why; tries = 0;
          emit("resuming", { how: !navigator.onLine ? "offline" : why, ahead: Math.round(ahead(el)) });
        }
        clearTimeout(retry);
        retry = setTimeout(reopen, Math.min(3000, 400 + tries * 600));
      }
      function reopen() {
        if (f.stopped || el._feed !== f) return;
        tries++;
        rest = new Uint8Array(0); joining = true;
        connectFeed(url.replace(/([?&]t=)\d+/, "$1" + Date.now()));
      }
      function connectFeed(u) {
        var my = ctrl = new AbortController(), resumed = !f.resuming;
        function alive() {                                               // (a stalled connection never errors by itself)
          clearTimeout(quiet);
          quiet = setTimeout(function () { if (ctrl === my) lost("network"); }, RESUME_QUIET_MS);
        }
        alive();
        fetch(u, { cache: "no-store", signal: my.signal }).then(function (res) {
          if (ctrl !== my || f.stopped) return;
          if (!res.ok || !res.body || !res.body.getReader) { if (g0 == null) broke(); else lost("server"); return; }
          var rd = res.body.getReader();
          (function more() {
            rd.read().then(function (r) {
              if (f.stopped || ctrl !== my) return;
              if (r.done) { lost("server"); return; }
              alive();
              if (g0 == null) {
                var b = new Uint8Array(head.length + r.value.length);
                b.set(head); b.set(r.value, head.length); head = b;
                var g = firstPage(head);
                if (g === undefined) { if (head.length > 262144) broke(); else more(); return; }
                g0 = g; pages(head); head = null;
                // (what loadedmetadata says for a stream the browser fetches itself)
                var nowS = Date.now() / 1000, info = streamInfo(url);
                el._t0 = el._req && srv.rtt < 5 ? Math.min(nowS, el._req + srv.rtt / 2) : nowS;
                el._ogg = true; el._kbit = info.kbit; el._burstBytes = info.bytes; el._burst = info.burst;
                el._edge0 = edgeOf(el); el._ct0 = g0;
              } else {
                var had = lastSeq;
                if (!pages(r.value)) { giveUp(f.end === "server" ? "server" : "gap"); return; }
                if (!resumed && lastSeq > had) {                         // (carrying on: the music never stopped)
                  resumed = true; f.resuming = false;
                  emit("resumed", { ok: true, ms: Date.now() - f.lostAt, tries: tries });
                }
              }
              el.dispatchEvent(new Event("progress"));
              pump();
              more();
            }, function () { if (ctrl === my) lost("network"); });       // (the connection broke)
          })();
        }, function () { if (ctrl === my) { if (g0 == null) broke(); else lost("network"); } });
      }
      connectFeed(url);
    }

    // How far behind this stream's newest audio the playhead is: what has arrived here and
    // not been played yet (seconds), or -1 if unknown
    function lag(el) {
      var h = heardDue(el);
      if (h == null) return -1;
      var v = Date.now() / 1000 + edgeOf(el) - h;
      return v > 0 && v < 60 ? v : -1;
    }
    // How much must be in hand for the music to keep flowing. Chrome reads a stream 32 KB at
    // a time and stalls unless it has a whole 32 KB beyond what's playing: ~2 s of MP3 HQ,
    // ~4 s of Opus HQ (more in its quiet parts), ~8 s of Saver. Skips landing with less
    // stuttered 2-3 s into the new song.
    function safeLag(el) {
      if (el && el._feed) return MSE_NEED;
      if (!el || !el._kbit) return 3;
      var bps = el._kbit * 125;                                       // bytes per second
      if (onClock(el)) {                                              // (Opus: what it really is now)
        var dur = el._t0 + el._edge0 - (srv.clock + srv.off + el._ct0);
        if (dur > 2 && dur < 40) bps = el._burstBytes / dur;
      }
      return Math.min(14, 32768 / bps * 1.08 + 0.6);
    }

    // (Safari starts it again by itself too, on coming back to the page)
    var keepOn = false;
    keep.addEventListener("play", function () { if (!keepOn) keep.pause(); });
    function startKeep() { keepOn = true; if (keep.paused) { offStage(keep, false); var p = keep.play(); if (p && p.catch) p.catch(function () {}); } }
    function stopKeep() { keepOn = false; if (!keep.paused) keep.pause(); offStage(keep, true); }

    // iOS needs each element started once inside a tap; Chrome doesn't care.
    function unlock() {
      if (unlocked) return;
      unlocked = true;
      startKeep();
      var el = cur;               // the first connection goes to the other element
      if (!el.getAttribute("src")) {
        el.muted = true;
        el.src = keep.src;
        var p = el.play();
        var done = function () { el.muted = false; if (el.src === keep.src) release(el); };
        if (p && p.then) p.then(done, done); else done();
      }
    }

    function clearHold() {
      if (holdTimer) { clearInterval(holdTimer); holdTimer = null; }
      held = null;
    }

    function resetWatch() {
      var now = Date.now();
      lastTime = 0; lastAdvance = now; lastBufEnd = 0; lastGrow = now;
      bufDelay = burstSeconds();         // a new connection starts with Icecast's burst
    }

    // (byTap: Play pressed (the page, a headset, the lock screen): the stream is set playing
    // within the press, as a start is. A phone lets a page start sound only from a press, and a
    // try begun a moment later, after it, could be refused: the headphones' play did nothing)
    function connect(reason, byTap) {
      // paused by the listener: nothing but their own press starts it again (not the line
      // coming back, nor a try that was still waiting its turn)
      if (interrupted && asked && !byTap) return;
      // paused by the phone: it waits for the phone to give the sound back, or for the listener
      // to come back or press play ("resume"). The line returning during a call (mobile data
      // often stops for one) started a try that the call refused, and Android then never gave
      // the sound back; and while another app played, the radio would have started over it.
      if (interrupted && !byTap && reason !== "resume" && reason !== "background") return;
      lastTryAt = Date.now(); tryAway = document.hidden;
      if (weak.op) { clearInterval(weak.jt); weak.jt = 0; if (weak.op !== cur) release(weak.op); weak.op = null; }
      interrupted = 0; clearTimeout(intTimer);
      var my = ++gen;
      connecting = true;
      clearHold();
      if (!audible(cur)) { startKeep(); emit("state", "connecting"); }
      emit("connecting", reason);
      // After our own skip the old source needs a moment to drop off the mount. A start is
      // tried at once: it comes from a tap, and the stream is set playing within it (attempt).
      if (reason === "start" || byTap) attempt(my, reason, 0, byTap);
      else setTimeout(function () { attempt(my, reason, 0); }, reason === "skip" ? 350 : 0);
    }

    // Head start: when a finger (or mouse button) goes down on Play, start downloading the
    // stream straight away. Playing has to wait for the tap to finish (browsers only allow
    // sound then), but by that time the connection is open and audio is arriving.
    var warmEl = null, warmAt = 0, warmTimer = 0;
    function warm() {
      if (wanted || warmEl || !navigator.onLine) return;
      var el = nxt;
      if (el === cur) return;
      release(el);
      el.preload = "auto";
      el.volume = 1;
      openStream(el, streamUrl());
      if (!el._feed) { try { el.load(); } catch (e) { /* ignore */ } }
      warmEl = el; warmAt = Date.now();
      clearTimeout(warmTimer);
      warmTimer = setTimeout(function () {           // pressed but never tapped (e.g. a scroll)
        if (warmEl && !wanted) { release(warmEl); }
        warmEl = null;
      }, 4000);
    }

    function attempt(my, reason, n, byTap) {
      if (my !== gen || !wanted) return;
      lastTryAt = Date.now();
      var el = nxt;
      if (el === cur) return;
      var warmed = warmEl === el && n === 0 && Date.now() - warmAt < 4000 && !!el.getAttribute("src");
      warmEl = null; clearTimeout(warmTimer);
      // (stop and play again quickly: an older try on this same element may still answer
      // later; it must leave the element alone, it belongs to this try now)
      el._try = my;
      if (!warmed) {
        release(el);
        el.preload = "auto";
        el.volume = 1;
        openStream(el, streamUrl());
      }

      // Patient with a slow line (a VPN from Iran can take well over 9 s to bring in the first
      // few seconds): while data keeps arriving it waits up to 30 s; only 9 s with nothing
      // arriving counts as a failure. (Hanging up on a stream that's still coming in and
      // starting again from nothing is how a slow line used to never play at all.)
      var settled = false, began = Date.now(), lastData = began;
      function onData() { lastData = Date.now(); }
      function check() {
        var now = Date.now();
        if (now - lastData < 9000 && now - began < 30000) { timer = setTimeout(check, Math.max(500, 9000 - (now - lastData))); return; }
        fail("timeout");
      }
      var timer = setTimeout(check, 9000);
      el.addEventListener("progress", onData);
      // (back on screen with this try hearing nothing: it's let go and the next
      // one starts now, not up to 9 s later. A phone cuts a page's network in the background,
      // and a try made then just hangs.)
      var mine = stuckTry = function (now) { if (now || Date.now() - lastData > 2000) fail("timeout"); };
      function cleanup() { if (stuckTry === mine) stuckTry = null; clearTimeout(timer); el.removeEventListener("canplay", ok); el.removeEventListener("error", bad); el.removeEventListener("progress", onData); }
      function ok() {
        if (settled) return;
        if (aimT) { if (!startAt) startAt = performance.now(); return; }     // (see aimFirst)
        settled = true; cleanup();
        if (my !== gen) { if (el._try === my) release(el); return; }
        ready(my, el, reason);
      }
      function bad() { fail("error"); }
      function fail(why) {
        if (settled) return; settled = true; cleanup();
        if (el._try === my) release(el);
        if (my !== gen || !wanted) return;
        // The Saver stream isn't on this server (yet): use HQ instead of failing
        if (lite() && !liteWorked && n + 1 >= 3) {
          quality = "high";
          emit("quality", { q: quality, fallback: true });
        }
        // Opus never played on this device and keeps failing: fall back to MP3 for good
        // Fed in and never worked here: let the browser fetch the stream itself again
        if (useMSE && !mseWorked && n + 1 >= 3) useMSE = false;
        if (useOpus && !opusWorked && n + 1 >= 3) {
          useOpus = false;
          emit("codec", "mp3");
        }
        if (!navigator.onLine) { connecting = false; emit("state", "offline"); return; }
        // Nothing has played yet and HQ keeps timing out: start on Saver (half the data). It
        // goes back up to HQ by itself once the line has been steady (weak.tick).
        if (why === "timeout" && !everPlayed && quality === "high" && prefer === "high" && !weak.low && n + 1 >= 2) {
          weak.low = true; weak.downAt = Date.now();
          quality = "saver";
          emit("quality", { q: quality, auto: true });
          emit("autoq", { q: "saver", why: "slow" });
        }
        // A short 404 between tracks is normal; only a long run of failures means this route is
        // blocked. Before anything has played here, three failures are enough: the route is
        // most likely shut (e.g. a VPN reaching a relay in Iran that refuses foreign addresses).
        // (The list, not CONFIG.HOSTS: the page's own address is added to it, so a relay page
        // has the main server to fall back to even though CONFIG lists only one.)
        var tries = n + 1;
        if (hosts.count() > 1 && (playedHere ? tries >= 8 && tries % 4 === 0 : tries % 3 === 0)) { playedHere = false; emit("host", hosts.next()); }
        emit("retry", { n: n + 1, why: why, reason: reason });
        // Between tracks the mount is gone for under a second: poll quickly for ~2 s, then back off
        var delay = why === "timeout" && kicked ? 0 : n < 6 ? 300 : Math.min(500 * Math.pow(2, n - 6), 4000);
        kicked = false;
        setTimeout(function () { attempt(my, reason, n + 1); }, delay);
      }
      el.addEventListener("canplay", ok);
      el.addEventListener("error", bad);
      if (!warmed && !el._feed) el.load();
      else if (el.error) { bad(); return; }
      // Started by a tap on Play: the stream is set playing now, unheard, while the tap still
      // counts (after load(), which would call it off). A phone lets a page start sound only
      // from a tap, and by the time the stream could play (canplay) the listener may have put
      // the app away: its play() was refused there, and only the tuning sound went on.
      // Already playing, it's just turned up when it's ready (promote).
      if ((reason === "start" || byTap) && el.paused) {
        quietStart(el);
        var early = el.play();
        if (early && early.catch) early.catch(function () { /* promote plays it again */ });
      }
      // An iPhone's Opus, starting: Safari gets the start of the stream's burst ready, ~4 s behind
      // everyone, and only then jumps into step (stepIn), 0.3 s more. So it's pointed at the
      // right moment as soon as the stream says where it is, before it plays at all, and
      // started when that moment comes. Paused and not muted: only then does Safari finish a
      // seek in a stream that was never heard. On a slow line that moment may take long to come
      // in: after 1.5 s it plays from the start of what it has, as before. (Not from the lock
      // screen: there the page's timers come once a second, too seldom to start it on time.)
      var aim = null, startAt = 0, aimT = IOS && useOpus && !el._feed && !audible(cur) && !document.hidden ? setInterval(aimFirst, 15) : 0;
      function aimFirst() {
        var now = performance.now();
        if (settled || my !== gen) { clearInterval(aimT); aimT = 0; return; }
        var can = el._g0 != null && srv.sync && srv.clock != null && el.readyState >= 1 && !onClock(el);
        var t = can ? syncTarget() + soundLate(el) - el._g0 : 0;
        if (!aim) {
          if (can && t > 0.3) {
            aim = { from: now, pos: t + 0.25 };
            el._aimed = true;
            try { el.pause(); el.muted = false; el.currentTime = aim.pos; } catch (e) { /* ignore */ }
          } else if (startAt && (can || now - startAt > 300)) { clearInterval(aimT); aimT = 0; ok(); }
          return;
        }
        if (aim.back || now - aim.from > 1500) {
          if (!aim.back) { aim.back = now; try { el.currentTime = 0; } catch (e) { /* ignore */ } }
          else if (el.readyState >= 3 && !el.seeking) { clearInterval(aimT); aimT = 0; ok(); }
          return;
        }
        // (a seek made right after another is now and then dropped, and then it says it's
        // seeking for good: asked again after 0.3 s)
        var lost = aim.near && el.seeking && now - aim.near > 300;
        if (!lost && (el.seeking || el.readyState < 3)) return;
        var left = aim.pos - t - IPHONE_START;                          // (s until it has to start)
        if (lost || left > 0.12 || left < -0.04) {                      // (in hand now: a seek there takes ~25 ms)
          aim.near = now; aim.pos = t + IPHONE_START + 0.06;
          try { el.currentTime = aim.pos; } catch (e) { /* ignore */ }
          return;
        }
        if (left <= 0.015) { clearInterval(aimT); aimT = 0; ok(); }
      }
      if ((warmed || el._feed) && el.readyState >= 3) ok();   // already had enough while the finger was down
    }

    function ready(my, el, reason) {
      var old = cur;
      var waitForTail = reason === "source-closed" && audible(old);
      if (!waitForTail) { promote(my, el, old); return; }

      // The old connection still has a few seconds buffered: let it play out, then fade.
      held = { my: my, el: el };
      var started = Date.now();
      var endAtStart = bufferedEnd(old);
      holdTimer = setInterval(function () {
        if (!held || held.my !== gen) { clearHold(); return; }
        if (bufferedEnd(old) > endAtStart + 0.75) {
          // False alarm: the old stream is still flowing. Drop the spare connection.
          clearHold(); release(el); connecting = false; resetWatch(); return;
        }
        if (!audible(old) || ahead(old) <= CONFIG.CROSSFADE_MS / 1000 + 0.15 || Date.now() - started > 15000) {
          var h = held; clearHold(); promote(h.my, h.el, old);
        }
      }, 150);
    }

    // Music coming in under the tuning sound starts quiet and swells (see the tuner);
    // browsers that won't change an element's volume (iPhone) just start at full.
    var soft = false, volTimer = 0;
    // A skip's tail: the old song is turned down to a whisper under the tuning sound, never
    // muted: Chrome on Android pauses a muted stream in the background, and the page then
    // stays silent until it's opened. The whisper is far below hearing under the tuning sound
    // and still counts as playing, so a skip works the same with the screen on or off.
    // Browsers that won't change an element's volume (iPhone) mute it instead.
    var WHISPER = 0.003, ducked = false;
    // A stream that's starting out unheard (crossfading in, or being lined up beside the one
    // playing) is set to a whisper, never 0 or muted: Chrome on Android pauses a silent stream
    // in the background. Browsers that won't change an element's volume (iPhone) mute it:
    // Safari keeps a muted stream going.
    function quietStart(el) {
      if (canFade) { el.muted = false; el.volume = WHISPER; } else el.muted = true;
    }
    function skipDuck(on, ms) {
      ducked = !!on;
      if (!cur.getAttribute("src")) return;
      if (canFade) {
        try { cur.muted = !!cur._running; } catch (e) { /* ignore */ }
        // (down at once: the run through the tail may begin straight away, and a stream
        // that's heard must never change speed; back up gently)
        if (on) { clearInterval(volTimer); volTimer = 0; try { cur.volume = WHISPER; } catch (e) { /* ignore */ } }
        else rampVol(cur, cur.volume, 1, ms || 300);
      } else { try { cur.muted = !!on; } catch (e) { /* ignore */ } }
    }
    function rampVol(el, from, to, ms) {
      if (!canFade) return;
      clearInterval(volTimer);
      var s = performance.now();
      try { el.volume = from; } catch (e) { /* ignore */ }
      volTimer = setInterval(function () {
        var k = clamp((performance.now() - s) / ms, 0, 1), e = k * k * (3 - 2 * k);
        try { el.volume = from + (to - from) * e; } catch (x) { /* ignore */ }
        if (k >= 1) { clearInterval(volTimer); volTimer = 0; }
      }, 30);
    }

    // Opus in Safari, coming in: from its burst's start into step with everyone, under the tuning
    // sound. The sync did it once it had that moment in hand, ~2 s into the music: a jump, heard.
    // Only once the stream moves: a seek made while it's starting (or muted, not heard yet) is
    // dropped by Safari, which then says it's seeking for good (seen in its log, iOS 27).
    // Firefox hangs on a jump in a plain stream (silent for ~14 s), but plays one at any speed:
    // at 16x it gets through 6 s of music in 0.4 s. So there it's run forward, muted, under the
    // tuning sound, until it's where everyone is, and heard only then, at its own speed. (Its
    // playhead is read in 40 ms steps: slower the nearer it gets, then 0.3 s at 1x to see where
    // it really is, see geckoPos. It's heard from the start of that: it's nearly always right
    // then. Found to be off, it goes quiet again and is put right.) In the background its timers
    // come once a second: each run is spread over the time until the next.
    function plainGecko(el) { return GECKO && !!el && !el._feed && !!el._ogg && el._g0 != null && !onClock(el); }
    function runIn(el) {
      var my = gen, s0 = performance.now(), last = s0, calm = 0, tries = 0, live = false;
      function quiet() { el._running = true; el.muted = true; }
      function heard() {
        el._running = false;
        el.muted = ducked && !canFade;
        if (live) return;
        live = true; lastTime = 0;
        emit("state", "live"); emit("flow");
      }
      el._stepping = true; quiet();
      var w = setInterval(function () {
        var now = performance.now(), dt = now - last, sp = streamPos(el); last = now;
        var over = my !== gen || cur !== el || !wanted || interrupted;
        if (!over && el._g0Due && now - s0 < 1500) return;                 // (its clock is on its way)
        if (!over && sp != null && srv.sync && now - s0 < 8000) {
          if (!calm) { el._sought = now; el._learnt = true; }              // (running dry on the way isn't a stall)
          var t = syncTarget() + soundLate(el), d = t - sp;
          if (calm) {
            var g = geckoPos(el, sp, now);
            if (!g || !g.sure) return;
            d = t - g.sp;
            if (Math.abs(d) > 0.05 && ++tries < 5) { calm = 0; quiet(); setRate(el, clamp(1 + d / Math.max(0.2, dt / 1000), 0.0625, 16)); return; }
          } else {
            if (Math.abs(d) > 0.06) { setRate(el, clamp(1 + d / Math.max(0.1, dt * 1.2 / 1000), 0.0625, 16)); return; }
            setRate(el, 1); calm = 1; heard();
            return;
          }
        }
        clearInterval(w);
        setRate(el, 1);
        el._stepping = el._running = false;
        if (over) return;
        el._gkIn = true; synced = true;
        heard();
      }, 20);
      emit("settling");
    }
    function stepIn(my, el) {
      if (GECKO) { runIn(el); return; }
      emit("settling");
      var s0 = performance.now(), sought = 0, c0 = el.currentTime;
      var w = setInterval(function () {
        var now = performance.now(), sp = streamPos(el);
        var over = my !== gen || cur !== el || !wanted || interrupted;
        if (!over && sp != null && srv.sync && now - s0 < 6000) {
          if (el.seeking ? sought && now - sought < 2000 : el.currentTime < (sought ? el._seekCt : c0) + 0.03) return;
          if (el.seeking || Math.abs(sp - syncTarget() - soundLate(el)) > 0.2) {
            // (a slow line: that moment may not be here yet. A jump there sat silent until it was,
            // 11 s once; so the music plays on from where it is, and the sync jumps once it can)
            if (syncTarget() + soundLate(el) - el._g0 <= bufferedEnd(el) - 0.5) {
              setPos(el, syncTarget() + soundLate(el) + seekLead);
              sought = el._sought = now; el._learnt = true;
              return;
            }
            if (!el._aimed && now - s0 < 1000) return;
          }
        }
        clearInterval(w);
        el._stepping = false;
        if (!over) emit("state", "live");
      }, 20);
    }

    function promote(my, el, old) {
      if (my !== gen || !wanted) { release(el); return; }
      if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null; fadeEnd = null; }
      var fade = canFade && audible(old) && !ducked;
      cur = el; nxt = old;
      clearInterval(volTimer); volTimer = 0;
      el.muted = ducked && !canFade;
      el.volume = ducked ? (canFade ? WHISPER : 1) : fade ? WHISPER : (soft && canFade ? 0.15 : 1);   // (mid-skip: stays down; fading in: from a whisper, see quietStart)
      // (Opus in Safari starts where its burst does, ~4 s behind everyone: see stepIn)
      // (Firefox: the same, silent till then: see runIn. Also while its clock is still on its way:
      // played meanwhile, it was half a second of old music, then silence and the run)
      var aimed = false;
      if (GECKO && el._g0Due && !el._feed && srv.sync && srv.clock != null) { aimed = el._stepping = el._running = el.muted = true; }
      else if ((SAFARI || GECKO) && !el._feed && el._g0 != null && srv.sync && srv.clock != null && !onClock(el) &&
               syncTarget() - el._g0 > 0.3) { aimed = true; el._stepping = true; if (GECKO) el._running = el.muted = true; }
      var p = el.play(), settled = false;
      // The phone may neither start the sound nor refuse it (during a phone call, some just
      // never answer). Waiting on that left the player stuck "connecting", and the next tap
      // on Play stopped it instead of playing. Give up after a while; the next tap starts again.
      var guard = setTimeout(function () {
        if (settled || my !== gen) return;
        settled = true;
        cur = old; nxt = el; release(el);
        if (!bgRetry()) { stop(); emit("blocked"); }
      }, 6000);
      Promise.resolve(p).then(function () {
        if (settled || my !== gen) return;
        settled = true; clearTimeout(guard);
        connecting = false;
        if (weak.low && !everPlayed) weak.downAt = Date.now();     // (started low: steady time counts from here)
        playedHere = true; everPlayed = true; bgTries = 0;
        if (useOpus && !opusWorked) { opusWorked = true; emit("codec", "opus"); }
        if (el._feed) mseWorked = true;
        if (lite()) liteWorked = true;
        resetWatch();
        stopKeep();
        starving = false;
        if (fade) crossfade(old, el); else release(old);
        if (aimed) stepIn(my, el); else emit("state", "live");
        emit("track");
      }).catch(function (err) {
        if (settled || my !== gen) return;
        settled = true; clearTimeout(guard);
        cur = old; nxt = el; release(el);
        if (err && err.name === "NotAllowedError") { if (!bgRetry()) { stop(); emit("blocked"); } }
        else { connecting = false; connect("error"); }
      });
    }

    // The phone locked while the stream was still starting (the tuning sound on): Android may
    // refuse to start a new sound in the background. That used to stop the player ("Tap play
    // to resume") with the screen off. Now it keeps the page playing (keep), tries again every
    // few seconds, and starts at once when the screen comes back on (see visibilitychange).
    var bgTries = 0;
    function bgRetry() {
      if (!wanted || !document.hidden || bgTries >= 40) return false;
      bgTries++;
      connecting = false;
      startKeep();
      setTimeout(function () { if (wanted && !connecting && !audible(cur)) connect("background"); }, 3000);
      return true;
    }

    // ms: how long (a skip's new song: CROSSFADE_MS; HQ <-> Saver: longer, see retune). Eased
    // at both ends; the two levels always add up to one, which is right for two streams of the
    // same music lined up to the sample (it never dips or swells in the middle).
    var fadeEnd = null;
    function crossfade(from, to, ms) {
      var start = performance.now(), D = ms || CONFIG.CROSSFADE_MS;
      fadeEnd = function () { clearInterval(fadeTimer); fadeTimer = null; fadeEnd = null; to.volume = 1; release(from); };
      fadeTimer = setInterval(function () {
        var k = clamp((performance.now() - start) / D, 0, 1);
        k = k * k * (3 - 2 * k);
        to.volume = Math.max(k, WHISPER);         // (never 0: see quietStart)
        from.volume = 1 - k;
        if (k >= 1) fadeEnd();
      }, 30);
    }
    // A skip or a switch borrows the spare element: if it's still fading out, finish that
    // first (the fade's end used to let go of it, now the skip's stream, mid-skip)
    function endFade() { if (fadeEnd) fadeEnd(); }

    function curDown(reason) {
      if (held) { var h = held; clearHold(); promote(h.my, h.el, cur); return; }
      if (connecting) { startKeep(); emit("state", "connecting"); return; }
      connect(reason);
    }

    // Detects a stalled stream, and a source that closed. When the server ends a track the
    // download finishes (networkState goes IDLE) while 1-3 s of audio is still buffered,
    // which is enough time to open the next connection before anything goes quiet.
    // (Chrome only updates the buffered range in ~2 s steps, so it can't be used for this.)
    // The stream on air paused, and nobody paused it (no phone interruption, no stop): the
    // browser did, as Chrome on Android does to a quiet stream in the background. Nothing else
    // notices that (it isn't a stall: the time just doesn't move), so the page stayed silent
    // until it was opened. Start it again after 1.5 s; if that doesn't work, reconnect.
    var pausedSince = 0, unpauseTried = false;
    function strayPause(now) {
      if (!wanted || connecting || held || interrupted || !cur.paused || cur.ended || !cur.getAttribute("src") || cur.src === keep.src) {
        pausedSince = 0; unpauseTried = false;
        return false;
      }
      if (!pausedSince) pausedSince = now;
      else if (!unpauseTried && now - pausedSince > 1500) {
        unpauseTried = true;
        emit("unpaused", "stream paused by the browser");
        var p = cur.play();
        if (p && p.catch) p.catch(function () { if (wanted && !connecting && cur.paused) { pausedSince = 0; unpauseTried = false; connect("paused"); } });
      } else if (unpauseTried && now - pausedSince > 4000) {
        pausedSince = 0; unpauseTried = false;
        connect("paused");
      }
      return true;
    }
    setInterval(function () {
      if (strayPause(Date.now())) return;
      if (!wanted || connecting || held || !cur.getAttribute("src") || cur.paused) return;
      var now = Date.now();
      var t = cur.currentTime;
      if (t > lastTime + 0.05) { lastTime = t; lastAdvance = now; starve(false); }
      else if (rushTimer) { /* (creeping up to the new song after a skip, under the tuning sound) */ }
      else if (now - lastAdvance > 6000) { connect("stall"); return; }
      else if (now - lastAdvance > 700) starve(true);          // nothing heard for a moment
      // The download really ended only if the browser has stopped receiving AND nothing new
      // has arrived for a while AND what's left is running out. (Firefox and Safari also go
      // "idle" when they simply pause downloading because their buffer is full; reconnecting
      // then jumped the music a few seconds ahead, which sounded like the song cutting off.)
      var be = bufferedEnd(cur);
      if (be > lastBufEnd + 0.05) { lastBufEnd = be; lastGrow = now; }
      if ((cur._feed ? cur._feed.done : cur.networkState === 1 /* NETWORK_IDLE */) && now - lastGrow > 4000 && ahead(cur) < 2.5) connect("source-closed");
      // How far behind live we are: what's buffered but not played yet. Chrome updates the
      // buffered range in steps, so smooth it; ignore nonsense from browsers that report none.
      var a = lag(cur);
      if (a >= 0) bufDelay += (a - bufDelay) * 0.3;           // (exact, so it can follow closely)
      else if (bufferedEnd(cur) > 0 && (a = ahead(cur)) < 60) bufDelay += (a - bufDelay) * 0.08;
      // (No speeding up to catch up: browsers report a live stream's buffer in rough
      // steps, so it kept switching speed, and every switch made the sound drop out.)
    }, 300);

    // After a skip: what's still buffered here is the old song's tail, muted under the tuning
    // sound. Run through it at whatever speed brings the playhead to the new song's first
    // sound (`at`: that moment on this device's clock) just as enough of the new song has
    // arrived to play on without stalling (safeLag), then `done`. That's usually faster than
    // normal; straight after another skip there's little in hand and it runs slower instead
    // (muted, so the speed can't be heard). Players that won't change speed just play it out.
    // Safari won't change the speed of a stream (asked for 2x, it plays on at 1x), so there the
    // skip seeks instead: straight to the new song's first sound, as soon as Safari has a little
    // of it. Safari then holds the music, silently and under the tuning sound, until it has
    // ~5 s in hand, and goes on by itself the moment it does: the skip lands when the music
    // moves again. (Waiting for Safari's own "buffered" to show the 5 s first cost 2-3 s more:
    // it lags what has arrived and moves in 2 s steps.)
    var rateWorks = true, SEEK_NEED = 1, seekLead = 0.05;
    var rushTimer = 0;
    function rush(at, done, waited) {
      clearInterval(rushTimer); rushTimer = 0;
      if (synced && syncing()) {                     // (everyone jumps at the cut: land then)
        var ms = Math.max(0, (at - Date.now() / 1000) * 1000);
        rushTimer = setTimeout(function () { rushTimer = 0; done(); }, ms);
        return ms / 1000;
      }
      var el = cur, t0 = Date.now(), finished = false;
      function finish() {
        if (finished) return;
        finished = true;
        clearInterval(rushTimer); rushTimer = 0;
        try { el.playbackRate = 1; } catch (e) { /* ignore */ }
        var l = lag(el);
        if (l >= 0) bufDelay = l;                                        // (we're nearer live now)
        hc.el = null;                                                    // (and the heard-clock starts over from there)
        done();
      }
      if (!audible(el)) { finish(); return 0; }
      // (a stream that's being heard never changes speed: only one turned down for the skip.
      // Turned back up, the old song just plays out.)
      if (!ducked) { finish(); return 0; }
      // the moment under the playhead, straight from the stream (see heardDue()), so it stays
      // exact while the speed changes
      function heard() { var h = heardDue(el); return h != null ? h : heardAt(); }
      // (MP3 lands ~0.25 s short of what it asks for here, and that stalled it a few seconds later)
      var need = safeLag(el) + (el._ogg ? 0 : 0.25);
      var aim = at - 0.12;                                 // (a hair early: the hush between the songs)
      var limit = Math.max(0, at - heard()) + need + 4;    // seconds; at worst
      var probe = null, seeked = 0, longer = false;
      rushTimer = setInterval(function () {
        // (what the skip cut out comes first: without counting it, the skip landed where the
        // cut began, and the old song's last half minute played on under the new one's name)
        var sp = streamPos(el), cut = sp != null ? cutOver(0, at) : null;
        if (cut && sp >= cut.to) cut = null;
        if (cut && !longer) { longer = true; limit += cut.to - cut.from; }
        if (el !== cur || !wanted || Date.now() - t0 > limit * 1000) { finish(); return; }
        var left = cut ? cut.to - sp - 0.12 : aim - heard();
        // (the side clock: Safari. Fed in: the new song may be ~28 s ahead in the buffer, too
        // far to run up to in time even at 8x, and a fed-in stream seeks within it at once)
        if (!rateWorks || el._feed || (el._ogg && el._g0 != null && !onClock(el))) {
          if (seeked) { if (el.currentTime > seeked + 0.1) finish(); return; }   // (playing on from there: landed)
          if (left <= 0.3) { finish(); return; }
          var to = el.currentTime + left;
          if (bufferedEnd(el) >= to + (el._feed ? MSE_NEED : SEEK_NEED)) { try { el.currentTime = to; seeked = to; } catch (e) { finish(); } }
          return;
        }
        // (does the speed take? measured over a moment of asking for well above 1x)
        if (el.playbackRate > 1.3) {
          if (!probe) probe = { ct: el.currentTime, t: performance.now() };
          else if (performance.now() - probe.t > 800) {
            var got = (el.currentTime - probe.ct) / ((performance.now() - probe.t) / 1000);
            if (got > 0.8 && got < 1.15) { rateWorks = false; setRate(el, 1); return; }   // (1x: ignored; ~0 is a stall, not this)
            probe = null;
          }
        } else probe = null;
        var have = lag(el);
        if (have < 0) have = ahead(el);
        else if (cut) have += cut.shift;
        if (left <= 0.02 && have >= need - 0.1) { finish(); return; }
        // play `left` seconds in the time it takes `have` to grow to `need` on landing:
        // rate r gets there in left/r s, by which time have + left/r - left has arrived
        var rate = Math.max(0.1, Math.min(8, Math.max(0, left) / Math.max(0.05, left + need - have)));
        try { if (Math.abs(el.playbackRate - rate) > 0.05) el.playbackRate = rate; } catch (e) { /* ignore */ }
      }, 50);
      return limit;
    }

    function setRate(el, r) { try { if (Math.abs(el.playbackRate - r) > 0.004) el.playbackRate = r; } catch (e) { /* ignore */ } }

    // ---- A weak connection: down to Saver by itself, and back to HQ once the data has flowed
    // steadily for 10 s. Both are Opus on the encoder's clock, so the new stream is lined up
    // with the one playing to the hundredth of a second and crossfaded in (as a skip lands):
    // no jump, no gap. (MP3, or a browser without that clock: a plain crossfade.)
    // Only while the listener has HQ chosen; picking Saver or HQ by hand turns it off.
    var IPHONE_START = 0.05;         // from play() on a paused stream to its sound, on iPhones
    var weak = {
      low: startLow, stalls: [], last: 0, downAt: 0, upAt: 0, need: startLow ? 20000 : 10000, flaps: 0, op: null, jt: 0, drop: null,
      busy: function () { return !wanted || connecting || held || !!rushTimer || !!weak.op || !audible(cur); },
      stalled: function (ms) {
        var now = Date.now();
        if (weak.busy() && !weak.low) return;
        weak.last = now;
        weak.stalls = weak.stalls.filter(function (t) { return now - t < 60000; }).concat([now]);
        if (!weak.low && prefer === "high" && quality === "high" && (ms >= 2000 || weak.stalls.length >= 2)) weak.down("stalls");
      },
      down: function (why) {
        if (weak.busy()) return;
        var now = Date.now();
        // (coming back down soon after going up: wait longer before trying again)
        if (weak.upAt && now - weak.upAt < 60000) weak.need = Math.min(120000, weak.need * 3);
        weak.low = true; weak.downAt = now; weak.stalls = [];
        retune(true);
        emit("autoq", { q: "saver", why: why });
      },
      tick: function () {
        var now = Date.now();
        if (!weak.low) { if (now - weak.upAt > 600000) weak.need = 10000; return; }
        if (prefer !== "high") { weak.low = false; return; }
        if (weak.busy() || now - Math.max(weak.last, weak.downAt) < weak.need) return;
        // (not in the background: the trial's second stream starved the one playing)
        if (document.hidden) return;
        var net = navigator.connection;
        if (net && ((net.downlink && net.downlink < 0.35) || /(^|-)2g$/.test(net.effectiveType || ""))) return;
        weak.low = false; weak.upAt = now;
        retune(false);
        emit("autoq", { q: "high" });
      }
    };
    setInterval(weak.tick, 1000);
    if (navigator.connection && navigator.connection.addEventListener) {
      navigator.connection.addEventListener("change", function () {
        var net = navigator.connection;
        if (!weak.low && prefer === "high" && /(^|-)2g$/.test(net.effectiveType || "")) weak.down("network");
      });
    }
    // switch HQ <-> Saver keeping exactly the moment that's playing
    // (byHand: the listener tapped the chip; otherwise the weak-connection switch)
    function retune(small, byHand) {
      quality = small ? "saver" : "high";
      emit("quality", byHand ? { q: quality } : { q: quality, auto: true });
      if (!useOpus || !cur._ogg || !hasClock(cur) || !audible(cur)) { connect("quality"); return; }
      endFade();
      var op = nxt;
      if (op === cur) { connect("quality"); return; }
      setRate(cur, 1);
      release(op);
      op.preload = "auto"; quietStart(op);
      openStream(op, streamUrl());
      var my = gen, t0 = Date.now(), ok = 0;
      weak.op = op;
      var begun = false, aim = null, aimAt = 0, ahead1 = 0.6, going = 0;
      var p = op.play();
      if (p && p.catch) p.then(function () { begun = true; }).catch(function () { if (weak.op === op) fail(); });
      function fail() { clearInterval(weak.jt); weak.jt = 0; weak.op = null; if (op !== cur) release(op); if (my === gen && wanted) connect("quality"); }
      // the phone paused the radio (see interrupt): let go of the new stream
      weak.drop = function () {
        weak.drop = null;
        if (weak.op !== op || op === cur) return;
        clearInterval(weak.jt); weak.jt = 0; weak.op = null; release(op);
      };
      function swap() {
        weak.drop = null;
        clearInterval(weak.jt); weak.jt = 0; weak.op = null;
        var old = cur;
        cur = op; nxt = old;
        var fade = canFade && audible(old);
        if (canFade) op.volume = fade ? WHISPER : 1;   // (lined up at a whisper, see quietStart)
        op.muted = old.muted;
        if (fade) crossfade(old, op, QUALITY_FADE_MS); else release(old);
        var l = lag(op);
        if (l >= 0) bufDelay = l;
        hc.el = null;
        lastTime = 0; lastAdvance = Date.now(); lastBufEnd = 0; lastGrow = Date.now();
        if (lite()) liteWorked = true;
      }
      var seekAt = 0, seekCt = 0, hist = [];
      clearInterval(weak.jt);
      weak.jt = setInterval(function () {
        if (my !== gen || !wanted || weak.op !== op) { clearInterval(weak.jt); weak.jt = 0; if (weak.op === op) weak.op = null; if (op !== cur) release(op); return; }
        if (op.error || Date.now() - t0 > 15000) { fail(); return; }
        var hc0 = heardDue(cur), ho = heardDue(op);
        if (hc0 == null || ho == null || op.readyState < 2 || !hasClock(op)) return;
        var d = hc0 - ho;
        if (!onClock(op) && !GECKO) {
          // (Safari won't change speed: it's lined up by seeking instead. Ahead of the music, it
          // waits paused until the music gets there; then it jumps to the very moment that's
          // playing, within the burst it already has. Safari's playhead moves in steps of up
          // to 0.4 s and a reading is only ever late, so where each one really is: the latest
          // of the last second's readings)
          var nowS = Date.now() / 1000;
          hist.push([nowS, hc0 - nowS, ho - nowS]);
          while (nowS - hist[0][0] > 1) hist.shift();
          var mc = -1e9, mo = -1e9;
          hist.forEach(function (x) { mc = Math.max(mc, x[1]); mo = Math.max(mo, x[2]); });
          // (op's time for what's playing. The skips so far are put back: the readings are less
          // them, the stream isn't. Without that it waited as long as all of them together, minutes,
          // and the switch never came)
          var to = mc + nowS + cutsBefore(streamPos(cur)) - (srv.clock + srv.off + op._g0);
          if (!canFade) {
            // (iPhones: there's no whisper there, only muted, and muted, Safari never finishes a
            // seek: the new stream hung until the 15 s were up, then the player reconnected and
            // the music jumped. Paused is silent too, and then a seek is done at once. So: paused,
            // put a little ahead of the music, and started the moment the music gets there)
            if (!begun || going) return;
            if (!op.paused) { op.pause(); return; }
            if (nowS - hist[0][0] < 0.8) return;
            if (to + ahead1 < 0.05) { t0 = Math.max(t0, Date.now() - to * 1000); return; }
            if (aim == null) {
              op.muted = false;
              aim = to + ahead1; aimAt = Date.now();
              try { op.currentTime = aim; } catch (e) { fail(); }
              return;
            }
            var left = aim - to - IPHONE_START;                           // (s until it has to start)
            if (op.seeking ? Date.now() - aimAt > 1500 : left < -0.03) { aim = null; ahead1 = Math.min(3, ahead1 * 2); return; }   // (missed it: further ahead)
            if (op.seeking || left > 0.1) return;
            going = setTimeout(function () {
              if (my !== gen || weak.op !== op) return;
              var pp = op.play();
              if (pp && pp.catch) pp.catch(function () { if (weak.op === op) fail(); });
              var s0 = performance.now(), w = setInterval(function () {
                if (weak.op !== op) { clearInterval(w); return; }
                if (op.currentTime > aim + 0.005) { clearInterval(w); swap(); }       // (heard: the old one goes)
                else if (performance.now() - s0 > 1500) { clearInterval(w); fail(); }
              }, 10);
            }, Math.max(0, left * 1000));
            return;
          }
          function seekTo() {
            try { op.currentTime = to + seekLead; } catch (e) { fail(); return; }
            seekAt = Date.now(); hist = []; seekCt = op.currentTime;
            if (op.paused) { var ps = op.play(); if (ps && ps.catch) ps.catch(function () {}); }
          }
          if (Date.now() - seekAt < 1100) return;                       // (a second of readings after a seek)
          if (to < 0.05) {
            if (!op.paused) { op.pause(); t0 = Date.now() + (-to) * 1000; }
            return;
          }
          if (op.paused) { seekTo(); return; }
          if (nowS - hist[0][0] < 0.8 || op.currentTime < seekCt + 0.5) return;   // (or Safari's holding it: see SEEK_NEED)
          var dd = mc - mo;                                              // + : the new one is behind
          if (Math.abs(dd) <= 0.03 || ++ok > 4) { swap(); return; }    // (lined up, or as near as it gets)
          if (Math.abs(dd) < 0.3) seekLead = clamp(seekLead + dd, 0, 0.3);   // (Safari's own delay in a seek)
          seekTo();
          return;
        }
        // the new stream is ahead of what's playing (Saver runs further behind live than HQ's
        // burst reaches back): it waits, paused and muted, until the music gets there
        if (d < -0.6) {
          if (!op.paused) { op.pause(); t0 = Date.now() + (-d) * 1000; }
          return;
        }
        if (op.paused) { var pp = op.play(); if (pp && pp.catch) pp.catch(function () {}); return; }
        var near = 0.006;
        // (fed in, the new stream starts ~28 s back, at its burst's start: further behind than
        // the music after a skip. It jumps ahead within what it has, then lines up as below)
        if (op._feed && d > 1 && bufferedEnd(op) > op.currentTime + d + 1) {
          try { op.currentTime += d; } catch (e) { /* ignore */ }
          hist = []; ok = 0;
          return;
        }
        if (op._feed || GECKO) {
          // (fed in, Safari's playhead readings still come a few hundredths late at random: the
          // latest of the last half second's says where each one is, and 20 ms is as near as
          // they tell; inaudible under the long crossfade. Firefox's come in 40 ms steps.)
          var tS = Date.now() / 1000;
          hist.push([tS, hc0 - tS, ho - tS]);
          while (tS - hist[0][0] > 0.5) hist.shift();
          var mc2 = -1e9, mo2 = -1e9;
          hist.forEach(function (x) { mc2 = Math.max(mc2, x[1]); mo2 = Math.max(mo2, x[2]); });
          d = mc2 - mo2; near = 0.02;
        }
        if (Math.abs(d) < near) {
          setRate(op, 1);
          if (++ok >= 6) swap();
          return;
        }
        ok = 0;
        setRate(op, clamp(1 + d * 2.5, 0.5, GECKO ? 16 : 4));
      }, 50);
    }

    function play() {
      asked = false; probing = 0; clearTimeout(probeT); probeT = 0;
      if (wanted) {
        // interrupted by the phone: back on air. And on, but nothing coming out (a try that
        // hung while the phone had the sound): Play on the lock screen used to do nothing
        // then; it starts again (unless a try has only just begun)
        if (interrupted) connect("resume", true);
        else if (!audible(cur) && !(connecting && Date.now() - lastTryAt < 8000)) revive("play pressed with nothing playing", true);
        return;
      }
      wanted = true;
      unlock();
      if (!navigator.onLine) { emit("state", "offline"); return; }
      connect("start");
    }

    // Next or Previous on a headset or the notification while the phone has paused it: back on
    // air. On Android at a whisper first (see probe): if it's a call that has the sound, the
    // phone refuses, and it's tried again until the call is over.
    function heldPlayer() { return ANDROID_PHONE && cur.paused && !cur.error && cur.readyState >= 2 && !!cur.getAttribute("src") && cur.src !== keep.src; }
    function back() {
      if (!interrupted) return;
      if (heldPlayer() && !asked) { probesTo = Date.now() + 600000; probe(); } else play();
    }

    function stop() {
      wanted = false;
      probing = 0; clearTimeout(probeT); probeT = 0;
      interrupted = 0; asked = false; clearTimeout(intTimer);
      gen++;
      clearInterval(volTimer); volTimer = 0;
      starving = false;
      connecting = false;
      clearHold();
      if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null; fadeEnd = null; }
      parkOn();                        // (before the streams go: the notification stays, paused)
      release(cur); release(nxt);
      stopKeep();
      emit("state", "idle");
    }

    // A reconnection hanging on a dead line: start the next try now, and a fed stream that's
    // carrying on from its buffer reconnects now
    var stuckTry = null, kicked = false;
    function unstick() {
      if (connecting && stuckTry) { kicked = true; stuckTry(); kicked = false; }
      else if (cur._feed && cur._feed.resuming && audible(cur)) cur._feed.now();
    }
    // On, nothing coming out, and nothing trying: start over from nothing (the tuning sound
    // comes back with it). Whatever was waiting is dropped (connect moves gen on).
    function revive(why, byTap) {
      connecting = false; stuckTry = null; clearHold();
      emit("unpaused", why);
      connect("resume", byTap);
    }
    // The safety net: the player is on (not paused by the phone, not offline), there's no
    // sound, and no try has started for 45 s. A healthy start or retry never goes that long
    // between tries (each gives up within 30 s, the next follows within 4 s), so it's stuck:
    // a try that hung while the phone had the sound, say. It used to stay silent, not even
    // the tuning sound, until Play was pressed twice.
    setInterval(function () {
      if (!wanted || interrupted || held || !navigator.onLine || audible(cur)) return;
      if (Date.now() - lastTryAt > 45000) revive("nothing playing and nothing trying");
    }, 2000);
    document.addEventListener("visibilitychange", function () {
      // (a skip carries on in the background: nothing in it is muted, see skipDuck)
      if (document.hidden && wanted) {
        try { if (cur.muted && !ducked && !cur._running) cur.muted = false; } catch (e) { /* ignore */ }
      }
      if (document.visibilityState === "visible") { bgTries = 0; gkBack = performance.now(); }
      if (wanted && interrupted && asked) return;      // (they paused it: it waits for them)
      if (document.visibilityState === "visible" && wanted && interrupted && heldPlayer()) probeSoon();
      else if (document.visibilityState === "visible" && wanted && !connecting && !audible(cur)) connect("resume");
      // still "connecting", but no try is listening any more (one waited on a phone that had
      // the sound, and gave up while the page was asleep): start over, rather than sit silent
      else if (document.visibilityState === "visible" && wanted && connecting && !stuckTry && !audible(cur) && Date.now() - lastTryAt > 12000) revive("back on screen with nothing playing");
      else if (document.visibilityState === "visible" && wanted) unstick();
    });
    window.addEventListener("online", function () {
      // (fed in and still playing from the buffer: it reconnects right away and carries on)
      if (wanted && cur._feed && cur._feed.resuming && audible(cur) && ahead(cur) > 1) cur._feed.now();
      else if (wanted && !connecting) connect("online");
      emit("online");
    });
    window.addEventListener("offline", function () { emit("offline"); });

    return {
      on: on,
      play: play,
      stop: stop,
      back: back,
      hold: hold,
      taken: taken,
      toggle: function () { if (wanted && !interrupted) stop(); else play(); },
      warm: warm,
      skip: function () { if (wanted && !CONFIG.CONTINUOUS_STREAM) connect("skip"); },
      rush: rush,
      // what the server said about its streams (see srv), and its clock against ours (see
      // clockSample)
      server: function (d, tSend, tRecv) {
        if (d.edge && typeof d.edge.mp3 === "number" && typeof d.edge.opus === "number") srv.edge = d.edge;
        srv.clock = typeof d.clock === "number" ? d.clock : null;
        srv.sync = d.sync && typeof d.sync.lead === "number" && Array.isArray(d.sync.cuts) ? d.sync : null;   // (with the clock: they go together)
        if (typeof d.now !== "number" || !(tRecv >= tSend)) return;
        clockSample((tSend + tRecv) / 2 - d.now, tRecv - tSend, tRecv);
      },
      toDevice: function (t) { return t + srv.off; },
      dbg: function () { var el = cur; return { sp: streamPos(el), target: srv.sync && srv.clock != null ? syncTarget() : null, synced: synced, lag: lag(el), safe: safeLag(el), onClock: onClock(el), ct0: el._ct0, ct: el.currentTime, edge0: el._edge0, burst: el._burst, srv: srv, delay: CONFIG.SERVER_DELAY_S, src: el.src, rate: el.playbackRate}; },
      isOn: function () { return wanted; },
      silence: function () { return keep.src; },      // (a second of nothing: may a page start its sound here?)
      songAt: function (at) { songAtDev = at; },       // (when the newest song starts on this device's clock: see HOLD)
      // Firefox, silent on its way into step (see runIn)
      isRunning: function () { return !!cur._running; },
      // (another address is used now: a try still waiting on the old one starts over on it)
      moved: function () { if (connecting && stuckTry) { kicked = true; stuckTry(true); kicked = false; } },
      isPaused: function () { return !!interrupted || !audible(cur); },
      isHeld: function () { return !!interrupted; },
      // paused by the phone, not by the listener: it comes back by itself
      isWaiting: function () { return !!interrupted && !asked; },
      opus: function () { return useOpus; },
      // Seconds between a moment being due on the server and this listener hearing it:
      // this browser's buffer (smoothed, see the watchdog) less the stream's edge
      latency: function () { return synced && syncing() ? 0 : bufDelay - edgeOf(cur); },
      // everyone plays the same moment (see sync): a skip lands by itself, on the cut
      syncOn: function () { return !!srv.sync; },
      // the moment this listener is hearing now, as a time on this device's clock (seconds)
      heardAt: heardAt,
      // the tuner: start the next stream quietly / swell it up / dip it under the static
      setSoft: function (on) { soft = !!on; },
      // silence the stream at once / bring it back (works on iPhone too, unlike volume)
      mute: function (on) { try { cur.muted = !!on || !!cur._running || (ducked && !canFade); } catch (e) { /* ignore */ } },
      swell: function (ms) { if (audible(cur) && !ducked) rampVol(cur, Math.min(cur.volume, 0.15), 1, ms); },
      skipDuck: skipDuck,
      quality: function () { return quality; },
      autoSaver: function () { return weak.low; },
      // Switch quality; while playing, the new stream crossfades in over the old one
      setQuality: function (q) {
        q = q === "saver" ? "saver" : "high";
        store.set("raadio.quality", q);
        prefer = q; weak.low = false;
        if (q === quality) { emit("quality", { q: q }); return; }
        liteWorked = false;
        // Playing: the same seamless switch the weak-connection one uses (the new stream is
        // lined up with this one and faded in under it), not a reconnect with a gap
        if (wanted && !connecting && !held && audible(cur)) {
          if (weak.op) { clearInterval(weak.jt); weak.jt = 0; if (weak.op !== cur) release(weak.op); weak.op = null; }
          retune(q === "saver", true);
          return;
        }
        quality = q;
        emit("quality", { q: q });
        if (wanted) connect("quality");
      }
    };
  })();
  window.raadioStream = { dbg: engine.dbg };   // (what the player knows about the stream, for checking)

