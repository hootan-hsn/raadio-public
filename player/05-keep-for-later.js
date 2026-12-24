  /* ---------------- Keep the stream for later ----------------
     Hold Play for 3 seconds while it's playing: a second connection saves the stream on this
     device (IndexedDB), in one-minute pieces that are each a complete .opus file (.mp3 where
     Opus doesn't play), the last 3 hours of it. A pulsing arrow by the Play button shows it's
     saving; hold again to stop. If the live stream stops reaching this device, the radio plays
     on from what it saved (no static over it), and goes back to live by itself, with a
     crossfade, once the connection returns. */
  var keeper = (function () {
    var DB = "raadio-keep", STORE = "pieces", KEEP_S = 3 * 3600, PIECE_S = 60;
    var QUIET_MS = 15000;              // nothing arriving for this long: the connection is dead
    var db = null, on = false, ctl = null, retry = 0, piece = null, heads = null, ogg = true, small = false;
    var tape = null, tapeOn = false, tapeAt = 0, deadSince = 0, ate = false, holdT = 0;
    var badge = document.createElement("span");
    badge.className = "rec-badge"; badge.hidden = true; badge.setAttribute("aria-hidden", "true");
    badge.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 4v11m-5-5 5 5 5-5M5 19h14"/></svg>';
    var ring = document.createElement("span");
    ring.className = "hold-ring"; ring.setAttribute("aria-hidden", "true");
    ui.playBtn.appendChild(ring);
    ui.playBtn.appendChild(badge);

    // the display shows it beside On air: "Saving" while it saves, "Tape" while it plays the
    // saved stream because the live one stopped reaching this device
    function keepChip(text) { var c = $("keep-chip"); setText(c, text); c.hidden = !text; c.classList.toggle("is-tape", text === "Tape"); }
    function open() {
      if (db) return Promise.resolve(db);
      return new Promise(function (res, rej) {
        if (!window.indexedDB) { rej(new Error("No storage here")); return; }
        var r = indexedDB.open(DB, 1);
        r.onupgradeneeded = function () { r.result.createObjectStore(STORE, { keyPath: "at" }); };
        r.onsuccess = function () { db = r.result; res(db); };
        r.onerror = function () { rej(r.error || new Error("Storage refused")); };
      });
    }
    function tx(mode, fn) {
      return open().then(function (d) {
        return new Promise(function (res, rej) {
          var t = d.transaction(STORE, mode), st = t.objectStore(STORE), out = fn(st);
          t.oncomplete = function () { res(out && out.result !== undefined ? out.result : out); };
          t.onerror = t.onabort = function () { rej(t.error || new Error("Storage error")); };
        });
      });
    }
    function list() { return tx("readonly", function (st) { return st.getAll(); }); }
    function prune() {
      return tx("readwrite", function (st) {
        var cut = Date.now() / 1000 - KEEP_S;
        st.openCursor().onsuccess = function (e) { var c = e.target.result; if (c && c.key < cut) { c.delete(); c.continue(); } };
      });
    }
    // pieces left from an earlier visit go once they're over 3 hours old
    if (window.indexedDB && indexedDB.databases) setTimeout(function () {
      indexedDB.databases().then(function (l) { if (l.some(function (d) { return d.name === DB; })) return prune(); }).catch(function () {});
    }, 5000);
    function save(p) {
      if (!p || !p.chunks.length || p.secs < 5) return Promise.resolve();
      var blob = new Blob((ogg ? heads : []).concat(p.chunks), { type: ogg ? "audio/ogg" : "audio/mpeg" });
      var rec = { at: p.at, secs: p.secs, ext: ogg ? "opus" : "mp3", blob: blob };
      return tx("readwrite", function (st) {
        st.put(rec);
        // the last 3 hours only
        var cut = Date.now() / 1000 - KEEP_S;
        st.openCursor().onsuccess = function (e) { var c = e.target.result; if (c && c.key < cut) { c.delete(); c.continue(); } };
      }).catch(function (e) { log.add("warn", "Couldn't save part of the stream: " + e.message); });
    }
    // what came in, split into pieces: Ogg pages (the first two are the headers every piece
    // starts with), or MP3 bytes
    var spill = new Uint8Array(0);
    function take(bytes) {
      if (!piece) piece = { at: Date.now() / 1000, chunks: [], secs: 0, g0: null, bytes: 0 };
      if (!ogg) {
        piece.chunks.push(bytes); piece.bytes += bytes.length;
        piece.secs = piece.bytes / (small ? 8000 : 20000);   // (MP3 at 64k or 160k: HQ_MP3_BITRATE, MP3_LITE_BITRATE)
      } else {
        var b = new Uint8Array(spill.length + bytes.length);
        b.set(spill); b.set(bytes, spill.length);
        var i = 0;
        while (i + 27 <= b.length) {
          if (b[i] !== 79 || b[i + 1] !== 103 || b[i + 2] !== 103 || b[i + 3] !== 83) { i++; continue; }   // "OggS"
          var n = b[i + 26];
          if (i + 27 + n > b.length) break;
          var len = 27 + n;
          for (var k = 0; k < n; k++) len += b[i + 27 + k];
          if (i + len > b.length) break;
          var page = b.slice(i, i + len);
          var g = 0;
          for (var j = 7; j >= 0; j--) g = g * 256 + page[6 + j];
          if (heads.length < 2) heads.push(page);
          else {
            if (piece.g0 == null) piece.g0 = g;
            piece.chunks.push(page);
            piece.secs = Math.max(0, (g - piece.g0) / 48000);
          }
          i += len;
        }
        spill = b.slice(i);
      }
      if (piece.secs >= PIECE_S) { var p = piece; piece = null; save(p); }
    }
    function connect() {
      if (!on) return;
      var opus = engine.opus();
      small = engine.quality() === "saver";
      ogg = opus; heads = []; spill = new Uint8Array(0); piece = null;
      var url = hosts.current() + (opus ? (small ? CONFIG.STREAM_OPUS_LITE : CONFIG.STREAM_OPUS) : (small ? CONFIG.STREAM_MP3_LITE : CONFIG.STREAM_MP3)) + "?keep=1&t=" + Date.now();
      var my = ctl = "AbortController" in window ? new AbortController() : null, quiet = 0;
      // (a connection that died with the line, the phone changing networks say, never errors by
      // itself: it said "Saving" and saved nothing more. Let go, and a new one below: its burst,
      // ~28 s of Opus, covers the wait)
      function alive() { clearTimeout(quiet); quiet = setTimeout(function () { if (my) my.abort(); }, QUIET_MS); }
      alive();
      fetch(url, { cache: "no-store", signal: my ? my.signal : undefined }).then(function (r) {
        if (!r.ok || !r.body) throw new Error("HTTP " + r.status);
        var rd = r.body.getReader();
        return (function read() {
          return rd.read().then(function (x) { if (x.done || !on) return; alive(); take(x.value); return read(); });
        })();
      }).catch(function () { /* the connection dropped: try again below */ }).then(function () {
        clearTimeout(quiet);
        if (piece) { var p = piece; piece = null; save(p); }
        if (on) retry = setTimeout(connect, 5000);
      });
    }
    function start() {
      if (on) return;
      open().then(function () {
        on = true; badge.hidden = false;
        ui.playBtn.classList.add("is-keeping");
        keepChip("Saving");
        setStatus("Saving the stream on this device");
        log.add("ok", "Saving the stream on this device (the last 3 hours)");
        connect();
      }).catch(function (e) { setStatus("Can't save here: " + e.message); });
    }
    function stop() {
      if (!on) return;
      on = false; badge.hidden = true;
      ui.playBtn.classList.remove("is-keeping");
      keepChip(tapeOn ? "Tape" : "");
      clearTimeout(retry);
      try { if (ctl) ctl.abort(); } catch (e) { /* ignore */ }
      setStatus("Stopped saving");
      list().then(function (all) {
        var mins = Math.round(all.reduce(function (a, p) { return a + p.secs; }, 0) / 60);
        log.add("ok", "Stopped saving. " + mins + " min kept on this device.");
      }).catch(function () {});
    }

    // ---- hold Play for 3 s ----
    ui.playBtn.addEventListener("pointerdown", function (e) {
      if (e.button !== 0 || !engine.isOn() || engine.isPaused()) return;
      clearTimeout(holdT);
      ui.playBtn.classList.add("is-holding");
      holdT = setTimeout(function () {
        holdT = 0; ate = true;
        ui.playBtn.classList.remove("is-holding");
        if (navigator.vibrate) { try { navigator.vibrate(30); } catch (x) { /* ignore */ } }
        if (on) stop(); else start();
      }, 3000);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) {
      ui.playBtn.addEventListener(n, function () { clearTimeout(holdT); holdT = 0; ui.playBtn.classList.remove("is-holding"); });
    });
    ui.playBtn.addEventListener("contextmenu", function (e) { if (engine.isOn()) e.preventDefault(); });

    // ---- the connection dropped: play what was saved ----
    function playTape() {
      if (tapeOn) return;
      list().then(function (all) {
        // only what was saved in the last 3 hours (older pieces stayed on the device until the
        // next save pruned them: a piece from days ago played as "live" whenever the stream
        // hiccupped in the background, the same song every time)
        var cut = Date.now() / 1000 - KEEP_S;
        all = all.filter(function (p) { return p.blob && p.blob.size && p.at >= cut; });
        if (!all.length || tapeOn || !engine.isOn()) return;
        all.sort(function (a, b) { return a.at - b.at; });
        // (a fresh drop starts on the newest piece: the minutes just before the line went)
        if (Date.now() / 1000 - tapeAt > 15 * 60) tapeAt = all[all.length - 1].at;
        tapeOn = true;
        tuning.quiet(true);
        keepChip("Tape");
        tape = tape || new Audio();
        log.add("warn", "No connection: playing what was saved on this device");
        setStatus("Offline: playing the saved stream");
        var i = all.findIndex(function (p) { return p.at >= tapeAt; });
        if (i < 0) i = all.length - 1;                           // (played through: the newest again, never the oldest)
        (function next() {
          if (!tapeOn) return;
          if (i >= all.length) i = Math.max(0, all.length - 3);  // (round again over the last few minutes)
          var p = all[i++];
          tapeAt = p.at + 1;
          var url = URL.createObjectURL(p.blob);
          tape.src = url; tape.volume = 1;
          tape.onended = function () { URL.revokeObjectURL(url); next(); };
          tape.onerror = function () { URL.revokeObjectURL(url); setTimeout(next, 200); };
          var pr = tape.play();
          if (pr && pr.catch) pr.catch(function () { /* the phone said no: the live retry carries on */ });
        })();
      }).catch(function () {});
    }
    function stopTape() {
      if (!tapeOn) return;
      tapeOn = false;
      keepChip(on ? "Saving" : "");
      tuning.quiet(false);
      var t = tape, s0 = performance.now();
      // fade out under the live stream (a timer, not animation frames: those don't run while
      // the app is in the background, so the tape used to play on over live there)
      var ft = setInterval(function () {
        var k = Math.min(1, (performance.now() - s0) / 1200);
        try { t.volume = 1 - k; } catch (e) { /* iPhone: no volume */ }
        if (k >= 1 || document.hidden) { clearInterval(ft); t.onended = t.onerror = null; t.pause(); t.removeAttribute("src"); try { t.load(); } catch (e) { /* ignore */ } }
      }, 30);
      log.add("ok", "Back to live");
      setStatus("Back to live");
    }
    // nothing heard from live for 4 s (stalled, reconnecting or offline) while there's
    // something saved: the tape. Live flowing again: back to it.
    engine.on("stall", function () { if (!deadSince) deadSince = Date.now(); });
    engine.on("connecting", function () { if (!deadSince) deadSince = Date.now(); });
    engine.on("offline", function () { if (!deadSince) deadSince = Date.now(); });
    engine.on("flow", function () { deadSince = 0; if (tapeOn) stopTape(); });
    engine.on("state", function (st) {
      if (st === "live") { deadSince = 0; if (tapeOn) stopTape(); }
      else if (st === "idle") { deadSince = 0; if (tapeOn) { tapeOn = false; tuning.quiet(false); tape.pause(); keepChip(on ? "Saving" : ""); } }
    });
    setInterval(function () {
      if (deadSince && !tapeOn && engine.isOn() && Date.now() - deadSince > 4000) playTape();
    }, 1000);

    return {
      ateClick: function () { var a = ate; ate = false; return a; },
      isOn: function () { return on; },
      pieces: list
    };
  })();


  ui.playBtn.addEventListener("click", function () { if (keeper.ateClick()) return; engine.toggle(); });
  ui.playBtn.addEventListener("pointerdown", function (e) {
    if (e.button === 0 && !engine.isOn()) engine.warm();
  });

