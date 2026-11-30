  /* ---------------- Studio: the three tabs ----------------
     Home (status, notes, numbers), Schedule (record, upload, the list) and Live. One tab
     shows at a time; the last one used is remembered on this device. Arrow keys move
     between the tabs. Starting a stream (or finding yours still on) brings Live forward. */
  (function studioTabs() {
    var root = $("studio"), tabs = Array.prototype.slice.call(root.querySelectorAll(".studio-tab"));
    function select(name, focus) {
      tabs.forEach(function (t) {
        var on = t.dataset.tab === name;
        t.setAttribute("aria-selected", on ? "true" : "false");
        t.tabIndex = on ? 0 : -1;
        $(t.getAttribute("aria-controls")).hidden = !on;
        if (on && focus) t.focus();
      });
      root.dataset.tab = name;
      store.set("raadio.studioTab", name);
    }
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () {
        if (t.getAttribute("aria-selected") !== "true") { select(t.dataset.tab); root.scrollTop = 0; }
      });
      t.addEventListener("keydown", function (e) {
        var step = { ArrowRight: 1, ArrowLeft: -1, Home: -i, End: tabs.length - 1 - i }[e.key];
        if (step == null) return;
        if (document.dir === "rtl" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) step = -step;
        e.preventDefault();
        select(tabs[(i + step + tabs.length) % tabs.length].dataset.tab, true);
      });
    });
    var panel = $("live-panel");
    new MutationObserver(function () {
      var s = panel.dataset.state;
      if ((s === "live" || s === "ready") && root.dataset.tab !== "live") select("live");
    }).observe(panel, { attributes: true, attributeFilter: ["data-state"] });
    var saved = store.get("raadio.studioTab", "home");
    select(tabs.some(function (t) { return t.dataset.tab === saved; }) ? saved : "home");
  })();

  /* ---------------- Studio: the bar and the on-air card ----------------
     Copies what the radio side already knows into the studio: the song on air (the
     "Now playing" card and the small bar above the tabs on a phone), whether it plays
     (their buttons press the radio's own play key), the listener count from the numbers,
     and the "on air" marks while a stream is on. Nothing here asks the server. */
  var studioChrome = (function () {
    var root = $("studio"), panel = $("live-panel");
    function song() {
      var name = $("song-name").textContent.trim(), artist = $("artist-name").textContent.trim();
      var air = $("onair").textContent.trim();
      setText($("st-now-song"), name); setText($("st-now-artist"), artist);
      setText($("st-mini-song"), artist && artist !== name ? name + " — " + artist : name);
      setText($("st-now-state"), air); setText($("st-mini-state"), air);
      var playing = ($("play-icon").getAttribute("href") || "") === "#i-pause";
      ["st-now-icon", "st-mini-icon"].forEach(function (id) { $(id).setAttribute("href", playing ? "#i-pause" : "#i-play"); });
      ["st-now-play", "st-mini-play"].forEach(function (id) { $(id).setAttribute("aria-label", playing ? "Pause" : "Play"); });
    }
    function tuning() {
      var n = $("an-now").textContent.trim();
      $("st-tuning").hidden = !/^\d/.test(n);
      setText($("st-tuning-n"), n);
    }
    function onAir() {
      var s = panel.dataset.state;
      root.classList.toggle("is-on-air", s === "live" || s === "watch");
      $("st-rec").hidden = s !== "live";
    }
    ["st-now-play", "st-mini-play"].forEach(function (id) {
      $(id).addEventListener("click", function () { $("play-btn").click(); });
    });
    var watch = { childList: true, characterData: true, subtree: true, attributes: true };
    ["song-name", "artist-name", "onair", "play-icon"].forEach(function (id) { new MutationObserver(song).observe($(id), watch); });
    new MutationObserver(tuning).observe($("an-now"), watch);
    new MutationObserver(onAir).observe(panel, { attributes: true, attributeFilter: ["data-state"] });
    song(); tuning(); onAir();
    return { refresh: function () {} };   // (nothing in the bar depends on who is signed in)
  })();

  /* ---------------- Studio: going live ----------------
     "Go live" asks for a name, then the browser records the microphone and sends it to the
     radio every half second; the radio fades the music out and plays the host instead.
     The panel shows the time on air, the mic level and the chat (which the host answers
     from here). The radio on this device is paused meanwhile, so the mic doesn't pick it
     up. Another host who's live: their chat shows here too (a curator can end it). */
  /* Each host's high-quality recording: made on this device while the show's on (nothing of it
     crosses a bad line during the show), kept in IndexedDB, and uploaded afterwards in small
     numbered pieces. A dropped line, a closed tab, a phone that dies: it goes on from where it
     was the next time the studio opens. */
  var liveTakes = (function () {
    var dbp = null, listeners = [], paused = false, running = false;
    var mem = { takes: {}, pieces: {} };                 // (private browsing: no database, this page's memory)
    function db() {
      if (dbp) return dbp;
      dbp = new Promise(function (ok) {
        try {
          var q = indexedDB.open("raadio-live", 1);
          q.onupgradeneeded = function () {
            q.result.createObjectStore("takes", { keyPath: "id" });
            q.result.createObjectStore("pieces", { keyPath: ["take", "n"] });
          };
          q.onsuccess = function () { ok(q.result); };
          q.onerror = function () { ok(null); };
        } catch (e) { ok(null); }
      });
      return dbp;
    }
    function tx(store, mode, fn) {
      return db().then(function (d) {
        if (!d) return null;
        return new Promise(function (ok, bad) {
          var t = d.transaction(store, mode), r = fn(t.objectStore(store));
          t.oncomplete = function () { ok(r && r.result); };
          t.onerror = t.onabort = function () { bad(t.error); };
        });
      });
    }
    function putTake(m) { mem.takes[m.id] = m; return tx("takes", "readwrite", function (s) { return s.put(m); }).catch(function () {}); }
    function allTakes() {
      return tx("takes", "readonly", function (s) { return s.getAll(); }).catch(function () { return null; }).then(function (l) {
        var by = {};
        (l || []).forEach(function (m) { by[m.id] = m; });
        Object.keys(mem.takes).forEach(function (k) { by[k] = mem.takes[k]; });
        return Object.keys(by).map(function (k) { return by[k]; });
      });
    }
    function putPiece(take, n, blob) {
      (mem.pieces[take] = mem.pieces[take] || {})[n] = blob;
      return tx("pieces", "readwrite", function (s) { return s.put({ take: take, n: n, blob: blob }); })
        .then(function (r) { if (r !== null && r !== undefined) delete mem.pieces[take][n]; }).catch(function () {});
    }
    function pieceKeys(take) {
      return tx("pieces", "readonly", function (s) { return s.getAllKeys(IDBKeyRange.bound([take, 0], [take, 1e9])); }).catch(function () { return null; }).then(function (k) {
        var ns = (k || []).map(function (x) { return x[1]; }).concat(Object.keys(mem.pieces[take] || {}).map(Number));
        return ns.filter(function (n, i) { return ns.indexOf(n) === i; }).sort(function (a, b) { return a - b; });
      });
    }
    function getPiece(take, n) {
      if (mem.pieces[take] && mem.pieces[take][n]) return Promise.resolve(mem.pieces[take][n]);
      return tx("pieces", "readonly", function (s) { return s.get([take, n]); }).then(function (r) { return r && r.blob; });
    }
    function forget(take) {
      delete mem.takes[take]; delete mem.pieces[take];
      return Promise.all([
        tx("takes", "readwrite", function (s) { return s.delete(take); }),
        tx("pieces", "readwrite", function (s) { return s.delete(IDBKeyRange.bound([take, 0], [take, 1e9])); })
      ]).catch(function () {});
    }
    function emit(p) { listeners.forEach(function (fn) { fn(p); }); }
    function pickMime() {
      var types = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];
      for (var i = 0; i < types.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(types[i])) return types[i];
      return "";
    }
    function begin(sid, p, stream, now) {
      var mime = pickMime();
      if (!mime) return null;
      // (96 kbit/s of Opus is transparent for a voice, ~43 MB an hour; AAC needs a little more)
      var rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: /mp4/.test(mime) ? 128000 : 96000 });
      var t = { rec: rec, id: null, n: 0, waiting: [], stopped: false, lost: false };
      function keep(blob) {
        if (t.id) {
          putPiece(t.id, t.n++, blob);
          putTake({ id: t.id, ended: false, at: Date.now() });   // (still being recorded: see resume)
        } else t.waiting.push(blob);
      }
      rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) keep(ev.data); };
      rec.onstop = function () {
        t.stopped = true;
        if (t.id) markEnded(t);
      };
      var t0 = now();
      rec.start(5000);
      (function declare(tries) {
        api.post("/api/live/" + encodeURIComponent(sid) + "/takes", { p: p, mime: mime, t0: t0 }).then(function (r) {
          t.id = r.take;
          return putTake({ id: t.id, ended: false, at: Date.now() });
        }).then(function () {
          t.waiting.forEach(keep);
          t.waiting = [];
          if (t.stopped) markEnded(t);
        }).catch(function () {
          if (tries < 20 && !t.stopped) setTimeout(function () { declare(tries + 1); }, 3000);
          else t.lost = true;                            // (the on-air version is still there)
        });
      })(0);
      return t;
    }
    function markEnded(t) {
      putTake({ id: t.id, ended: true, at: Date.now() }).then(upload);
    }
    function finish(t) {
      try { if (t.rec.state !== "inactive") t.rec.stop(); } catch (e) { /* ignore */ }
    }
    function send(take, n, blob, last) {
      return fetch(hosts.current() + "/api/live/takes/" + take + "/" + n + "?last=" + (last ? 1 : 0), {
        method: "PUT", headers: { Authorization: "Bearer " + (session && session.token), "Content-Type": "application/octet-stream" }, body: blob, cache: "no-store"
      }).then(function (r) {
        if (r.status === 404 || r.status === 403 || r.status === 400 || r.status === 413) throw Object.assign(new Error("gone"), { gone: true });
        if (!r.ok) throw new Error("HTTP " + r.status);
      });
    }
    function upload() {
      if (running || paused || !session) return;
      running = true;
      var wait = 3000;
      function step() {
        if (paused || !session) { running = false; emit(null); return; }
        allTakes().then(function (list) {
          var todo = list.filter(function (m) { return m.ended; })[0];
          if (!todo) { running = false; emit(null); return; }
          return api.get("/api/live/takes/" + todo.id).then(function (st) {
            if (st.done) return forget(todo.id);
            return pieceKeys(todo.id).then(function (ns) {
              if (!ns.length) return forget(todo.id);
              var have = {}, last = ns[ns.length - 1], i = 0;
              st.have.forEach(function (n) { have[n] = 1; });
              var left = ns.filter(function (n) { return !have[n]; });
              var total = last + 1;
              return (function next() {
                if (i >= left.length) return left.length ? forget(todo.id) : send(todo.id, last, null, true).catch(function () {}).then(function () { return forget(todo.id); });
                if (paused) return null;
                emit(Math.round((total - left.length + i) / total * 100));
                return getPiece(todo.id, left[i]).then(function (blob) {
                  return send(todo.id, left[i], blob, left[i] === last);
                }).then(function () { i++; wait = 3000; return next(); });
              })();
            });
          });
        }).then(function () { if (running) step(); }).catch(function (e) {
          if (e && (e.gone || e.status === 404 || e.status === 403)) {   // past its week, or not this login's: nothing more to do
            allTakes().then(function (l) { var m = l.filter(function (x) { return x.ended; })[0]; return m && forget(m.id); }).then(step);
            return;
          }
          wait = Math.min(30000, wait * 1.5);            // a bad line: keep trying, gently
          setTimeout(step, wait);
        });
      }
      step();
    }
    return {
      begin: begin,
      finish: finish,
      pause: function (on) { paused = on; if (!on) upload(); },   // (nothing else on the line while a show's on air)
      onProgress: function (fn) { listeners.push(fn); },
      // left from before (a closed tab, a phone that died): whatever it had goes up now
      resume: function () {
        if (paused) return;
        allTakes().then(function (list) {
          var old = list.filter(function (m) { return !m.ended && Date.now() - m.at > 60000; });   // (not one another tab's still recording)
          return Promise.all(old.map(function (m) { return putTake({ id: m.id, ended: true, at: m.at }); }));
        }).then(upload).catch(function () {});
      }
    };
  })();

  var liveStudio = (function () {
    var panel = $("live-panel"), btn = $("live-btn"), sub = $("live-sub");
    var SLICE = 400;               // ms of audio in a piece: shorter is sooner, but more requests on a bad line
    var RATES = [32000, 20000, 12000];   // on air: speech stays clear at all of these
    var me = null;                 // this device on air: {id, p, name, author, room, title, started, gen, level, rec, queue, hq, ...}
    var joining = false;           // the form is for joining a show, not starting one
    var mic = null;                // {ac, src, gain, dest, an, stream, id}: the microphone, through Web Audio so it can be swapped mid-show
    var other = null;              // someone else's (from the server)
    var clockTimer = 0, meterRaf = 0, wake = null;
    var canLive = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
    function base() { return hosts.current(); }
    function authH() { return session && session.token ? "Bearer " + session.token : ""; }
    function pad2(n) { return String(n).padStart(2, "0"); }
    function state(name) {
      panel.dataset.state = name;
      panel.hidden = name === "off";
      $("live-end").hidden = name === "watch" ? !(other && other.canEnd) : false;
      setText($("live-end"), me && !me.author ? "Leave" : "End the stream");
      $("live-join").hidden = !(name === "watch" && other && !other.full && canLive);
      $("live-desk").hidden = name !== "live";
      $("live-music").hidden = !(name === "live" && me && me.author);
      btn.hidden = name !== "off";
      var h = name === "ready" ? (joining ? "Join the broadcast" : "Go live") : name === "live" ? "You're live" : name === "watch" && other ? other.host + " is live" : "Live";
      setText($("h-live"), h);
      if (name === "live" || name === "watch") liveChat.poll();
      renderChat();
    }
    function renderChat() {
      if (panel.dataset.state === "live" || panel.dataset.state === "watch") liveChat.renderList($("live-chat-list"));
      var l = liveChat.state();
      setText($("live-room"), l ? "Chat: " + l.room + " · everyone listening can join" : "Starting…");
    }
    liveChat.onChange(function (l) {
      renderChat();
      // the server says nobody is live: my stream ended there (e.g. the connection dropped)
      if (!l && me && me.confirmed) { finish("The stream ended on the radio's side"); }
      if (l && (!me || me.room !== l.room)) {
        var was = other || {};
        other = Object.assign({}, l, { id: was.id, headphones: was.headphones, full: was.full, canEnd: was.canEnd });
        if (panel.dataset.state === "off" || panel.dataset.state === "watch") { if (flipped) state("watch"); }
        offerJoin();
        if (!was.id && session && flipped) liveStudioOpened();
      }
      if (!l && !me) {
        other = null; joining = false; btn.disabled = !canLive; setText(sub, canLive ? "Talk to everyone listening, right now, and chat with them" : "Not supported in this browser");
        if (panel.dataset.state === "watch") state("off");
        loadRecordings();
      }
      if (l && me && me.room === l.room) me.confirmed = true;
    });
    if (!canLive) { btn.disabled = true; setText(sub, "Not supported in this browser"); }

    function offerJoin() {
      if (!other) return;
      btn.disabled = !canLive;
      setText(sub, other.host + " is live: join them");
    }
    function liveStudioOpened() { api.get("/api/live").then(function (r) {
      if (me || !r.live || !other) return;
      Object.assign(other, { id: r.id, headphones: r.headphones, full: r.full, canEnd: r.can_end });
      if (panel.dataset.state === "watch") state("watch");
    }).catch(function () { /* ignore */ }); }

    // ---- the microphone: through Web Audio, so it can be swapped or muted without stopping
    // the recorders (a MediaRecorder can't change its track)
    function looksLikeHeadphones(label) { return /head(phone|set)|ear(phone|bud|pod)|airpods|buds|bluetooth|هدفون|هندزفری/i.test(label || ""); }
    function micConstraints(id) {
      // (on headphones there's no echo to cancel, and cancelling it costs quality)
      var c = { echoCancellation: !$("live-phones").checked, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
      if (id) c.deviceId = { exact: id };
      return { audio: c };
    }
    function fillMics() {
      return navigator.mediaDevices.enumerateDevices().then(function (list) {
        var inputs = list.filter(function (d) { return d.kind === "audioinput"; });
        var phones = list.filter(function (d) { return looksLikeHeadphones(d.label) && (d.kind === "audioinput" || d.kind === "audiooutput"); });
        if (phones.length && !mic.phonesSeen) { mic.phonesSeen = true; $("live-phones").checked = true; updateReady(); }
        ["live-mic", "live-mic-on"].forEach(function (id) {
          var sel = $(id);
          while (sel.firstChild) sel.removeChild(sel.firstChild);
          inputs.forEach(function (d, i) {
            var o = document.createElement("option");
            o.value = d.deviceId; o.textContent = d.label || "Microphone " + (i + 1);
            sel.appendChild(o);
          });
          if (mic && mic.id) sel.value = mic.id;
          if (sel.selectedIndex < 0 && sel.options.length) sel.selectedIndex = 0;
        });
      }).catch(function () { /* the default one, then */ });
    }
    function openMic(id) {
      return navigator.mediaDevices.getUserMedia(micConstraints(id)).then(function (stream) {
        if (!mic) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
        if (mic.src) { try { mic.src.disconnect(); } catch (e) { /* ignore */ } }
        if (mic.stream) mic.stream.getTracks().forEach(function (t) { t.stop(); });
        var track = stream.getAudioTracks()[0], set = track && track.getSettings ? track.getSettings() : {};
        mic.stream = stream;
        mic.id = set.deviceId || id || "";
        mic.src = mic.ac.createMediaStreamSource(stream);
        mic.src.connect(mic.gain);
        return fillMics();
      });
    }
    function prepareMic(early) {
      if (mic) return Promise.resolve();
      var AC = window.AudioContext || window.webkitAudioContext;
      var ac = early || new AC();                        // (made on the tap: phones allow sound then)
      if (ac.state === "suspended" && ac.resume) ac.resume().catch(function () {});
      mic = { ac: ac, src: null, gain: ac.createGain(), dest: ac.createMediaStreamDestination(), an: ac.createAnalyser(), stream: null, id: "" };
      mic.dest.channelCount = 1;
      mic.an.fftSize = 512;
      mic.gain.connect(mic.dest);
      mic.gain.connect(mic.an);
      meter();
      return openMic("");
    }
    function closeMic() {
      if (!mic) return;
      cancelAnimationFrame(meterRaf);
      if (mic.stream) mic.stream.getTracks().forEach(function (t) { t.stop(); });
      try { mic.ac.close(); } catch (e) { /* ignore */ }
      mic = null;
    }
    function meter() {
      var buf = new Uint8Array(mic.an.fftSize), bars = [$("live-level"), $("live-level-form")], m = mic;
      (function tick() {
        if (mic !== m) return;
        m.an.getByteTimeDomainData(buf);
        var peak = 0;
        for (var i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i] - 128));
        var t = "scaleX(" + Math.min(1, peak / 90).toFixed(3) + ")";
        bars[0].style.transform = t; bars[1].style.transform = t;
        meterRaf = requestAnimationFrame(tick);
      })();
    }
    function changeMic(e) {
      if (!mic) return;
      openMic(e.target.value).catch(function (ex) { log.add("error", ex.message || "Couldn't open that microphone"); fillMics(); });
    }
    $("live-mic").addEventListener("change", changeMic);
    $("live-mic-on").addEventListener("change", changeMic);
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
      navigator.mediaDevices.addEventListener("devicechange", function () { if (mic) fillMics(); });
    }

    // ---- the form ----
    function needPhones() { return joining ? !!(other && other.headphones) : $("live-need-phones").checked; }
    function updateReady() {
      var need = needPhones(), ok = !need || $("live-phones").checked;
      $("live-start").disabled = !ok || !mic;
      setText($("live-mic-hint"), need && !$("live-phones").checked
        ? "This show needs everyone on headphones. Put yours on and tick the box."
        : "Choose the phone or computer's microphone, or the one on your headphones. Bluetooth headphone microphones usually sound thinner; wired ones and the device's are clearer.");
    }
    $("live-need-phones").addEventListener("change", updateReady);
    $("live-phones").addEventListener("change", function () {
      updateReady();
      if (mic && mic.stream) openMic(mic.id).catch(function () { /* keep the one it has */ });   // (echo cancelling on or off)
    });
    function openForm(join, early) {
      joining = join;
      $("live-title").hidden = join;
      $("live-need-row").hidden = join;
      $("live-name").value = store.get("raadio.liveName", "") || (session && session.user) || "";
      setText($("live-start"), join ? "Join" : "Start");
      state("ready");
      updateReady();
      prepareMic(early).then(updateReady).catch(function (ex) {
        closeMic();
        log.add("error", ex && ex.name === "NotAllowedError" ? "Microphone access was blocked" : (ex.message || "Couldn't open the microphone"));
        state(other ? "watch" : "off");
      });
    }
    btn.addEventListener("click", function () {
      // (ask first: on a slow line the chat's news that someone's live may not have come yet)
      var AC = window.AudioContext || window.webkitAudioContext;
      var early = new AC();                              // (made on the tap: the wait below would lose it)
      if (early.state === "suspended" && early.resume) early.resume().catch(function () {});
      api.get("/api/live").then(function (r) {
        other = r.live ? Object.assign({}, r.live, { id: r.id, headphones: r.headphones, full: r.full, canEnd: r.can_end }) : null;
        if (r.live && r.full) { try { early.close(); } catch (e) { /* ignore */ } state("watch"); return; }
        mic = null;
        openForm(!!r.live, early);
      }).catch(function (ex) { try { early.close(); } catch (e) { /* ignore */ } log.add("error", ex.message); });
    });
    $("live-join").addEventListener("click", function () { openForm(true); });
    $("live-cancel").addEventListener("click", function () { closeMic(); joining = false; state(other ? "watch" : "off"); });

    function pickMime() {
      var types = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm", "audio/mp4"];
      for (var i = 0; i < types.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(types[i])) return types[i];
      return "";
    }
    // ---- on air: low bitrate pieces, one request at a time. What piles up while one's on its
    // way goes together in the next. If the line really can't keep up: start a new recording at
    // a lower bitrate (a new generation; the server starts a new decoder) and skip what's waiting.
    function startRecorder() {
      var gen = ++me.gen, mime = pickMime(), bits = RATES[me.level];
      var rec = mime ? new MediaRecorder(mic.dest.stream, { mimeType: mime, audioBitsPerSecond: bits }) : new MediaRecorder(mic.dest.stream);
      if (me.rec) { try { if (me.rec.state !== "inactive") me.rec.stop(); } catch (e) { /* ignore */ } }
      me.rec = rec;
      me.queue = [];
      rec.ondataavailable = function (ev) {
        if (me && gen === me.gen && ev.data && ev.data.size) { me.queue.push(ev.data); pump(); }
      };
      rec.start(SLICE);
      showLine();
    }
    function showLine() { setText($("live-line"), me && me.level > 0 ? "Your line is weak, so you're on air at a lower quality. The high-quality recording isn't affected." : "Your line is good."); }
    // (at the lowest bitrate a restart gains nothing: only after a real outage. A slow line then
    // stays on air, late, and the server's own limit keeps it from drifting further.)
    function behind() { return me.queue.length * SLICE > (me.level < RATES.length - 1 ? 4000 : 12000); }
    function pump() {
      if (!me || me.sending || !me.queue.length) return;
      if (behind() && Date.now() - me.changed > 3000) {   // falling behind
        me.changed = Date.now();
        if (me.level < RATES.length - 1) me.level++;
        startRecorder();
        return;
      }
      if (me.level > 0 && me.queue.length <= 2 && Date.now() - me.changed > 120000) {   // steady for a while: try better
        me.changed = Date.now();
        me.level--;
        startRecorder();
        return;
      }
      var blob = new Blob(me.queue), gen = me.gen, sid = me.id, tries = 0;
      me.queue = [];
      me.sending = true;
      (function send() {
        var ctrl = window.AbortController ? new AbortController() : null;
        var t = setTimeout(function () { if (ctrl) ctrl.abort(); }, 8000);
        return fetch(base() + "/api/live/" + encodeURIComponent(sid) + "/audio?p=" + encodeURIComponent(me.p) + "&g=" + gen, {
          method: "PUT", headers: { Authorization: authH(), "Content-Type": "application/octet-stream" }, body: blob, cache: "no-store",
          signal: ctrl ? ctrl.signal : undefined
        }).then(function (r) {
          clearTimeout(t);
          if (r.status === 404 || r.status === 403) throw Object.assign(new Error("ended"), { ended: true });
          if (r.status === 409) throw Object.assign(new Error("again"), { again: true });
          if (!r.ok) throw new Error("HTTP " + r.status);
          me.sentOk = Date.now();
        }).catch(function (e) {
          clearTimeout(t);
          if (!me) return;
          if (e.ended) { finish("You're off air"); return; }
          if (e.again) { startRecorder(); return; }
          // (the same piece again, while this recording is still the one: a piece lost mid-recording can't be skipped)
          if (gen === me.gen && !behind()) return new Promise(function (r) { setTimeout(r, 300); }).then(function () { if (me && ++tries < 50) return send(); });
          log.add("warn", "A moment of the stream didn't get through (connection)");
        });
      })().then(function () {
        if (!me) return;
        me.sending = false;
        pump();
      });
    }
    // ---- hearing the others: Opus over one long response, decoded here so it isn't held up
    // by the browser's own buffering for streams. Played a little behind, more if the line's jittery.
    var RET_URL = "vendor/ogg-opus-decoder-1.6.14.min.js";
    function loadDecoder() {
      if (window["ogg-opus-decoder"]) return Promise.resolve();
      return new Promise(function (ok, bad) {
        var el = document.createElement("script");
        el.src = RET_URL; el.onload = ok; el.onerror = function () { bad(new Error("Couldn't load the audio decoder")); };
        document.head.appendChild(el);
      });
    }
    function startReturn() {
      stopReturn();
      if (!me || !mic) return;
      var my = me, run = { on: true, ctrl: new AbortController(), next: 0, jitter: 0.25, kbit: my.retKbit || 24 };
      my.ret = run;
      var out = mic.ac.createGain();
      out.connect(mic.ac.destination);
      run.out = out;
      loadDecoder().then(function () {
        var dec = new window["ogg-opus-decoder"].OggOpusDecoder();
        run.dec = dec;
        return dec.ready;
      }).then(function () {
        if (!run.on) return;
        return fetch(base() + "/api/live/" + encodeURIComponent(my.id) + "/return?p=" + encodeURIComponent(my.p) + "&kbit=" + run.kbit, {
          headers: { Authorization: authH() }, cache: "no-store", signal: run.ctrl.signal
        }).then(function (r) {
          if (!r.ok || !r.body) throw new Error("HTTP " + r.status);
          var reader = r.body.getReader();
          return (function more() {
            return reader.read().then(function (got) {
              if (got.done || !run.on) return;
              return Promise.resolve(run.dec.decode(got.value)).then(function (d) {
                if (run.on && d && d.samplesDecoded) playBack(run, d);
                return more();
              });
            });
          })();
        });
      }).catch(function (e) {
        if (run.on) log.add("warn", "Lost the others' sound for a moment (" + (e.message || "connection") + ")");
      }).then(function () {
        if (run.on && me === my && my.ret === run) setTimeout(function () { if (run.on && me === my) startReturn(); }, 1500);   // the line dropped: again
      });
    }
    function playBack(run, d) {
      var ac = mic && mic.ac;
      if (!ac) return;
      var n = d.samplesDecoded, buf = ac.createBuffer(1, n, d.sampleRate), now = ac.currentTime;
      buf.copyToChannel(d.channelData[0], 0);
      if (run.next < now) {                              // ran dry: hold a little more back from now on
        if (run.next) run.jitter = Math.min(1.2, run.jitter + 0.1);
        run.next = now + run.jitter;
      } else if (run.next - now > 2.5) {                 // too far behind: this line can't carry it. Less, and start over
        if (me && me.ret === run) {
          me.retKbit = run.kbit === 24 ? 16 : 12;
          startReturn();
        }
        return;
      }
      var src = ac.createBufferSource();
      src.buffer = buf;
      src.connect(run.out);
      src.start(run.next);
      run.next += n / d.sampleRate;
    }
    function stopReturn() {
      if (!me || !me.ret) return;
      var run = me.ret;
      me.ret = null;
      run.on = false;
      try { run.ctrl.abort(); } catch (e) { /* ignore */ }
      try { run.out.disconnect(); } catch (e) { /* ignore */ }
      try { if (run.dec && run.dec.free) run.dec.free(); } catch (e) { /* ignore */ }
    }
    function setHear(on) {
      if (!me) return;
      me.hear = on;
      var b = $("live-hear");
      b.setAttribute("aria-pressed", on ? "true" : "false");
      setText(b, on ? "Hearing the others" : "Hear the others");
      if (on) startReturn(); else stopReturn();
    }
    $("live-hear").addEventListener("click", function () {
      if (!me) return;
      if (!me.hear && !$("live-phones").checked) { log.add("warn", "Put on headphones to hear the others: on a speaker their voices would get back into your microphone."); $("live-phones").checked = true; }
      setHear(!me.hear);
    });
    $("live-mute").addEventListener("click", function () {
      if (!mic) return;
      var off = mic.gain.gain.value > 0;
      mic.gain.gain.value = off ? 0 : 1;
      var b = $("live-mute");
      b.setAttribute("aria-pressed", off ? "true" : "false");
      setText(b, off ? "Muted" : "Mute");
    });
    function renderHosts(list) {
      var ul = $("live-hosts"), frag = document.createDocumentFragment();
      (list || []).forEach(function (h) {
        var li = document.createElement("li"), dot = document.createElement("i"), nm = document.createElement("span");
        dot.className = "live-host-dot" + (h.ok ? " is-ok" : "");
        nm.textContent = h.name; nm.dir = "auto"; nm.className = "live-host-name";
        li.appendChild(dot); li.appendChild(nm);
        if (h.author || !h.ok) {
          var note = document.createElement("small");
          note.textContent = h.author ? "running the show" : "weak line";
          li.appendChild(note);
        }
        if (me && me.author && h.p !== me.p) {
          var x = document.createElement("button");
          x.type = "button"; x.className = "btn live-host-x"; x.textContent = "Remove";
          x.addEventListener("click", function () { control("kick", { who: h.p }); });
          li.appendChild(x);
        }
        frag.appendChild(li);
      });
      while (ul.firstChild) ul.removeChild(ul.firstChild);
      ul.appendChild(frag);
    }
    function noteClock(tSend, srvNow) {
      if (!me || typeof srvNow !== "number") return;
      var tRecv = Date.now() / 1000, rtt = tRecv - tSend;
      if (rtt <= (me.rtt == null ? 1e9 : me.rtt) + 0.02) { me.rtt = rtt; me.off = srvNow - (tSend + tRecv) / 2; }
    }
    $("live-ready").addEventListener("submit", function (e) {
      e.preventDefault();
      var startBtn = $("live-start");
      if (startBtn.disabled || !mic) return;
      startBtn.disabled = true;
      var name = $("live-name").value.replace(/\s+/g, " ").trim(), tSend = Date.now() / 1000, phones = $("live-phones").checked;
      store.set("raadio.liveName", name);
      var go = joining && other && other.id
        ? api.post("/api/live/" + encodeURIComponent(other.id) + "/join", { name: name, headphones: phones })
        : api.post("/api/live/start", { title: $("live-title").value, name: name, headphones: $("live-need-phones").checked });
      go.then(function (r) {
        if (engine.isOn()) engine.stop();             // the mic mustn't pick up the radio
        me = { id: r.id, p: r.p, name: r.name, room: r.room, title: r.title, started: Date.now(), author: !joining, gen: -1, level: 0,
               changed: Date.now(), rec: null, queue: [], sending: false, hear: false, off: 0, rtt: null };
        other = null;
        joining = false;
        noteClock(tSend, r.now);
        startRecorder();
        liveTakes.pause(true);
        // (some browsers may not manage a second recorder: the show goes on, with the on-air version)
        try { me.hq = liveTakes.begin(r.id, r.p, mic.dest.stream, function () { return Date.now() / 1000 + (me ? me.off : 0); }); }
        catch (err) { me.hq = null; log.add("warn", "This device can't make a high-quality recording; the on-air version will still be saved"); }
        clockTimer = setInterval(function () {
          if (!me) return;
          var t = Math.floor((Date.now() - me.started) / 1000);
          setText($("live-clock"), (t >= 3600 ? Math.floor(t / 3600) + ":" : "") + pad2(Math.floor(t / 60) % 60) + ":" + pad2(t % 60));
        }, 500);
        try { if (navigator.wakeLock) navigator.wakeLock.request("screen").then(function (w) { wake = w; }).catch(function () {}); } catch (err) { /* ignore */ }
        state("live");
        fillMics();
        setHear(phones);
        lastMusic = null; uploads = []; renderMusic({ playing: null, queue: [], talk: false, hold: false });
        pollMusic();
        log.add("ok", "You're live. Chat: " + r.room);
        setTimeout(function () { nowPlaying.poll && nowPlaying.poll(); liveChat.poll(); }, 1500);
      }).catch(function (ex) {
        log.add("error", ex.message || "Couldn't go live");
        if (ex.status === 409) {                         // someone went live just now: join them instead
          api.get("/api/live").then(function (r) {
            if (me || !r.live) return;
            other = Object.assign({}, r.live, { id: r.id, headphones: r.headphones, full: r.full, canEnd: r.can_end });
            openForm(true);
          }).catch(function () { /* ignore */ });
        }
      }).then(function () { startBtn.disabled = false; updateReady(); });
    });
    // this device stops (the server is told separately)
    function finish(why) {
      if (!me) return;
      var m = me;
      stopReturn();
      me = null;
      clearInterval(clockTimer); clearTimeout(musicTimer);
      try { if (m.rec && m.rec.state !== "inactive") m.rec.stop(); } catch (e) { /* ignore */ }
      if (m.hq) liveTakes.finish(m.hq);
      liveTakes.pause(false);
      closeMic();
      try { if (wake) wake.release(); } catch (e) { /* ignore */ }
      wake = null;
      setText($("live-clock"), "");
      var mb = $("live-mute"); mb.setAttribute("aria-pressed", "false"); setText(mb, "Mute");
      log.add("ok", why || "You're off air");
      state("off");
      setTimeout(function () { nowPlaying.poll && nowPlaying.poll(); liveChat.poll(); loadRecordings(); }, 800);
    }
    $("live-end").addEventListener("click", function () {
      if (me) {
        var id = me.id, p = me.p, author = me.author;
        finish(author ? "You're off air. The chat is closed." : "You've left the show");
        if (author) api.post("/api/live/" + encodeURIComponent(id) + "/stop").catch(function () { /* it ends by itself */ });
        else api.post("/api/live/" + encodeURIComponent(id) + "/leave", { p: p }).catch(function () { /* ignore */ });
        return;
      }
      if (other && other.id) {                          // a show left running on my login, or a curator ending someone's
        api.post("/api/live/" + encodeURIComponent(other.id) + "/stop").then(function () { log.add("ok", "The stream is ended"); liveChat.poll(); nowPlaying.poll(); })
          .catch(function (ex) { log.add("error", ex.message); });
        return;
      }
      state("off");
    });
    $("live-chat-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var inp = $("live-chat-text"), text = inp.value.replace(/\s+/g, " ").trim();
      if (!text) return;
      liveChat.say(text, (me && me.name) || (session && session.user)).then(function () { inp.value = ""; })
        .catch(function (ex) { log.add("error", ex.message); });
    });
    // ---- the recordings, for a week ----
    var recsTimer = 0;
    function loadRecordings() {
      clearTimeout(recsTimer);
      if (!session) return;
      api.get("/api/live/recordings").then(function (r) {
        renderRecordings(r.items || [], r.now);
        if ((r.items || []).some(function (i) { return !i.mix && (i.takes_in < i.takes || i.mixing); })) recsTimer = setTimeout(loadRecordings, 20000);
      }).catch(function () { /* next time */ });
    }
    function renderRecordings(items, nowS) {
      var ul = $("live-recs-list"), frag = document.createDocumentFragment();
      $("live-recs").hidden = !items.length && $("live-recs-up").hidden;
      items.forEach(function (i) {
        var li = document.createElement("li"), t = document.createElement("b"), meta = document.createElement("small"), btns = document.createElement("div");
        t.textContent = i.title; t.dir = "auto";
        var days = Math.max(1, Math.ceil((i.expires - nowS) / 86400));
        meta.dir = "auto";
        meta.textContent = i.hosts.join(", ");
        var left = document.createElement("small");
        left.textContent = "Deleted in " + days + (days === 1 ? " day" : " days");
        btns.className = "live-rec-btns";
        function add(kind, label, primary) {
          var b = document.createElement("button");
          b.type = "button"; b.className = "btn" + (primary ? " btn--primary" : ""); b.textContent = label;
          b.addEventListener("click", function () {
            api.post("/api/live/recordings/" + encodeURIComponent(i.id) + "/link", { kind: kind }).then(function (r) {
              var a = document.createElement("a");
              a.href = hosts.current() + r.url; a.download = ""; a.rel = "noopener";
              document.body.appendChild(a); a.click(); a.remove();
            }).catch(function (ex) { log.add("error", ex.message); });
          });
          btns.appendChild(b);
        }
        if (i.mix) add("mix", "High quality", true);
        if (i.air) add("air", "On-air version", !i.mix);
        li.appendChild(t); li.appendChild(meta); li.appendChild(left);
        if (!i.mix && (i.mixing || i.takes)) {
          var w = document.createElement("small");
          w.textContent = i.mixing || i.takes_in === i.takes ? "Mixing the high-quality file…" : "Waiting for high-quality recordings: " + i.takes_in + " of " + i.takes + " in";
          li.appendChild(w);
        }
        li.appendChild(btns);
        frag.appendChild(li);
      });
      while (ul.firstChild) ul.removeChild(ul.firstChild);
      ul.appendChild(frag);
    }
    liveTakes.onProgress(function (pct) {
      var el = $("live-recs-up");
      el.hidden = pct == null;
      if (pct != null) { setText(el, "Your high-quality recording is uploading: " + pct + "%. Keep this page open if you can; it carries on next time you open the studio."); $("live-recs").hidden = false; }
      else loadRecordings();
    });
    // ---- music in the show ----
    var when = "queue", musicTimer = 0, uploads = [];        // uploads: songs on their way up
    function setWhen(w) {
      when = w;
      $("live-when-queue").setAttribute("aria-checked", w === "queue" ? "true" : "false");
      $("live-when-now").setAttribute("aria-checked", w === "now" ? "true" : "false");
    }
    $("live-when-queue").addEventListener("click", function () { setWhen("queue"); });
    $("live-when-now").addEventListener("click", function () { setWhen("now"); });
    function fmtDur(sec) { if (!sec) return ""; sec = Math.round(sec); return Math.floor(sec / 60) + ":" + pad2(sec % 60); }
    function renderMusic(m) {
      var box = $("live-now"), ol = $("live-queue");
      var playing = m && m.playing;
      box.hidden = !playing;
      if (playing) setText($("live-now-name"), playing.name);
      var talk = !!(m && m.talk);
      $("live-music-talk").setAttribute("aria-pressed", talk ? "true" : "false");
      setText($("live-music-talk"), talk ? "Talking" : "Talk");
      setText($("live-now-hint"), talk ? "Everyone hears you over the song (turned down)." : "Your mic is off while the song plays.");
      $("live-music-play").hidden = !(m && m.hold && !playing && m.queue.length);
      ol.replaceChildren();
      uploads.forEach(function (u) {
        var li = document.createElement("li");
        li.innerHTML = '<span class="lq-n">↑</span><span class="lq-name"></span><span class="lq-state"></span>';
        li.querySelector(".lq-name").textContent = u.name;
        li.querySelector(".lq-state").textContent = u.err ? u.err : Math.round(u.p * 100) + "%";
        ol.appendChild(li);
      });
      ((m && m.queue) || []).forEach(function (q, i) {
        var li = document.createElement("li");
        li.innerHTML = '<span class="lq-n"></span><span class="lq-name" dir="auto"></span><span class="lq-state"></span>' +
          '<button type="button" class="lq-del" aria-label="Remove from the queue"><svg class="icon icon--sm"><use href="#i-close"/></svg></button>';
        li.querySelector(".lq-n").textContent = String(i + 1);
        li.querySelector(".lq-name").textContent = q.name;
        li.querySelector(".lq-state").textContent = fmtDur(q.dur);
        li.querySelector(".lq-del").addEventListener("click", function () { control("remove", { qid: q.qid }); });
        ol.appendChild(li);
      });
    }
    function control(action, extra) {
      if (!me) return Promise.resolve();
      return api.post("/api/live/" + encodeURIComponent(me.id) + "/control", Object.assign({ action: action, p: me.p }, extra || {}))
        .then(renderMusic).catch(function (ex) { log.add("error", ex.message); });
    }
    function pollMusic() {
      clearTimeout(musicTimer);
      if (!me) return;
      var tSend = Date.now() / 1000;
      api.get("/api/live?p=" + encodeURIComponent(me.p)).then(function (r) {
        if (!me) return;
        noteClock(tSend, r.now);
        if (!r.live || r.id !== me.id || !r.mine) { me.gone = (me.gone || 0) + 1; if (me.gone >= 2) finish("You're off air"); return; }
        me.gone = 0;
        me.author = r.author;
        renderHosts(r.hosts);
        $("live-music").hidden = !me.author;
        if (me.author) renderMusic(r.music);
      }).catch(function () { /* next time */ })
        .then(function () { if (me) musicTimer = setTimeout(pollMusic, 2000); });
    }
    function addSongs(files) {
      if (!me) return;
      var list = Array.prototype.filter.call(files || [], function (f) { return /^audio\//.test(f.type) || /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm)$/i.test(f.name); });
      if (!list.length) { log.add("warn", "Those aren't audio files"); return; }
      var now = when === "now";
      // one at a time, in order; with "Play now", the first plays at once and the rest queue up after it
      (function next(i) {
        if (i >= list.length || !me) return;
        var f = list[i], name = f.name.replace(/\.[a-z0-9]+$/i, "");
        var u = { name: name, p: 0 };
        uploads.push(u); renderMusic(null); pollMusic();
        api.upload(f, name, "upload", function (p) { u.p = p; renderMusic(lastMusic); }).then(function (media) {
          if (!me) return;
          return api.post("/api/live/" + encodeURIComponent(me.id) + "/music", { media: media.id, now: now && i === 0, p: me.p });
        }).then(function (m) {
          uploads.splice(uploads.indexOf(u), 1);
          if (m) { lastMusic = m; renderMusic(m); }
        }).catch(function (ex) {
          u.err = ex.message || "Couldn't add it";
          renderMusic(lastMusic);
          setTimeout(function () { var k = uploads.indexOf(u); if (k >= 0) uploads.splice(k, 1); renderMusic(lastMusic); }, 5000);
        }).then(function () { next(i + 1); });
      })(0);
    }
    var lastMusic = null;
    var _render = renderMusic;
    renderMusic = function (m) { if (m) lastMusic = m; _render(m || lastMusic); };
    $("live-file").addEventListener("change", function (e) { addSongs(e.target.files); e.target.value = ""; });
    var drop = $("live-drop");
    ["dragenter", "dragover"].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.add("is-over"); }); });
    ["dragleave", "drop"].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.remove("is-over"); }); });
    drop.addEventListener("drop", function (e) { addSongs(e.dataTransfer && e.dataTransfer.files); });
    $("live-music-stop").addEventListener("click", function () { control("stop"); });
    $("live-music-skip").addEventListener("click", function () { control("skip"); });
    $("live-music-play").addEventListener("click", function () { control("play"); });
    $("live-music-talk").addEventListener("click", function () {
      var on = $("live-music-talk").getAttribute("aria-pressed") !== "true";
      $("live-music-talk").setAttribute("aria-pressed", on ? "true" : "false");
      control("talk", { on: on });
    });

    window.addEventListener("pagehide", function () {
      if (!me) return;
      // (this device leaves; the others carry on. Its high-quality recording goes up next time.)
      try { fetch(base() + "/api/live/" + encodeURIComponent(me.id) + "/leave", { method: "POST", headers: { Authorization: authH(), "Content-Type": "application/json" }, body: JSON.stringify({ p: me.p }), keepalive: true }); } catch (e) { /* ignore */ }
    });
    return {
      opened: function () {
        if (!session) return;
        liveTakes.resume();
        loadRecordings();
        if (me) return;
        api.get("/api/live").then(function (r) {
          if (me) return;
          if (r.live) {
            other = Object.assign({}, r.live, { id: r.id, headphones: r.headphones, full: r.full, canEnd: r.can_end });
            if (panel.dataset.state !== "ready") state("watch");
            offerJoin();
          } else if (panel.dataset.state !== "ready") state("off");
        }).catch(function () { /* ignore */ });
      }
    };
  })();

