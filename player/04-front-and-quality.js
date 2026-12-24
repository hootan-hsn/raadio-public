  /* ---------------- Front-face UI ---------------- */
  var ui = {
    player: $("player"),
    status: $("status"),
    onair: $("onair"),
    playBtn: $("play-btn"),
    playIcon: $("play-icon"),
    skipBtn: $("skip-btn"),
    badge: $("vote-badge"),
    songCard: $("song-card"),
    songName: $("song-name"),
    artistName: $("artist-name")
  };
  var state = "idle";
  // The song this listener is hearing (its id: shown when it starts here, see show). A dislike
  // or a like names it: the music here runs up to ~30 s behind the station (the buffer, see
  // the engine's feed), so near a song's end the station may already be on the next one.
  var heardSongId = null;
  function heardParam() { return heardSongId != null ? "&id=" + encodeURIComponent(heardSongId) : ""; }

  function setStatus(text) { setText(ui.status, text); }

  // Android stops ("freezes") an app some 10 s after it goes quiet in the background. A call
  // pauses the radio, so Chrome was frozen during any call longer than that, and when the phone
  // gave the sound back nobody was there to take it: the radio stayed off until it was opened.
  // While the phone has the sound the radio still counts as playing, which keeps Chrome awake,
  // for half an hour at most. The price: Chrome drops a press of Play or Pause on the lock
  // screen or a headset meanwhile. It does pass on Next and Previous, so those bring the radio
  // back (see setupMediaSession).
  var KEEP_AWAKE = /Android/.test(navigator.userAgent) && /Chrome\//.test(navigator.userAgent), awakeTimer = 0;
  function setState(next) {
    state = next;
    ui.player.classList.toggle("is-live", next === "live");
    ui.player.classList.toggle("is-connecting", next === "connecting");
    setText(ui.onair, next === "live" ? "On air" : next === "connecting" ? "Tuning" : next === "offline" ? "Offline" : next === "paused" ? "Paused" : "Off air");
    var playing = next === "live" || next === "connecting";
    // every layer of the metal icon (base, scratches, shine) switches together
    Array.prototype.forEach.call(ui.playBtn.querySelectorAll("use"), function (u) {
      u.setAttribute("href", playing ? "#i-pause" : "#i-play");
    });
    ui.playBtn.setAttribute("aria-label", playing ? "Stop" : "Play");
    if ("mediaSession" in navigator) {
      var wait = next === "paused" && KEEP_AWAKE && engine.isWaiting();
      clearTimeout(awakeTimer);
      if (wait) awakeTimer = setTimeout(function () { if (state === "paused") try { navigator.mediaSession.playbackState = "paused"; } catch (e) { /* ignore */ } }, 1800000);
      try { navigator.mediaSession.playbackState = playing || wait ? "playing" : "paused"; } catch (e) { /* ignore */ }
    }
    wave.setLive(next === "live");
  }

  engine.on("state", function (s) {
    setState(s);
    if (s === "live") setStatus(hosts.isRelay() ? "Playing live via relay" : "Playing live");
    else if (s === "connecting") setStatus("Tuning in…");
    else if (s === "offline") setStatus("Offline — music resumes when you reconnect");
    else if (s === "idle") setStatus("Ready to play");
    else if (s === "paused") setStatus(engine.isWaiting() ? "Paused by your phone — back when you return" : "Paused — press play to carry on");
  });
  // (fed in: the connection broke but the music plays on from the buffer while it reconnects)
  engine.on("resuming", function (d) {
    log.add("warn", (d.how === "offline" ? "Phone went offline" : d.how === "server" ? "Stream closed by the server" : "Connection broke") + ", playing on from the buffer (" + d.ahead + " s in hand)");
  });
  engine.on("resumed", function (d) {
    if (d.ok) log.add("ok", "Reconnected after " + (d.ms / 1000).toFixed(1) + " s without a break in the music");
    else log.add("warn", "Connection was gone longer than the buffer, reconnecting");
  });
  engine.on("connecting", function (reason) {
    if (reason === "skip") setStatus("Skipping…");
    else if (reason === "start") setStatus("Tuning in…");
    if (reason === "source-closed") log.add("warn", "Stream ended on its own, reconnected");
    else if (reason !== "start" && reason !== "skip" && reason !== "quality") log.add("warn", "Reconnecting (" + reason + ")");
  });
  // every drop-out goes in the studio's log strip, with how long the sound was gone, so a
  // cut-off can be matched to its cause (the connection, or the stream itself)
  (function () {
    var since = 0;
    engine.on("stall", function () { since = Date.now(); });
    engine.on("flow", function () {
      if (!since) return;
      var sec = (Date.now() - since) / 1000 + 0.7;   // (a stall is noticed 0.7 s in)
      since = 0;
      if (sec >= 1.2) log.add("warn", "Sound dropped for " + sec.toFixed(1) + " s (" + (navigator.onLine ? "data stopped arriving" : "offline") + ")");
    });
  })();
  engine.on("retry", function (r) {
    if (r.n >= 4 && state !== "live") setStatus(r.reason === "start" || r.reason === "online" || r.reason === "resume" ? "Still connecting…" : "Waiting for the next track…");
    if (r.n === 6) log.add("warn", "Stream not answering yet, still trying");
  });
  engine.on("host", function (h) { setStatus("Trying another route…"); log.add("warn", "Switched to " + hosts.label(h)); });
  engine.on("track", function () { resetVote(); log.add("ok", "Connected via " + hosts.label()); });
  engine.on("codec", function (c) {
    if (c === "direct") log.add("warn", "Stream kept stuttering here, playing the Icecast stream directly");
    else log.add(c === "opus" ? "ok" : "warn", c === "opus" ? "Opus stream" : "Opus not supported here, using MP3");
    showQuality();
  });

  /* ---------------- Quality chip: HQ / Saver ---------------- */
  var qualityBtn = $("quality-btn");
  function showQuality() {
    if (!qualityBtn) return;
    var saver = engine.quality() === "saver";
    var mb = engine.opus() ? { hq: 36, saver: 14 } : { hq: 72, saver: 29 };   // per hour
    setText(qualityBtn, saver ? "Saver" : "HQ");
    qualityBtn.setAttribute("aria-pressed", saver ? "false" : "true");
    qualityBtn.title = saver
      ? "Data saver: ~" + mb.saver + " MB an hour. Tap for high quality."
      : "High quality: ~" + mb.hq + " MB an hour. Tap to save data.";
    if (engine.autoSaver()) qualityBtn.title = "Weak connection: data saver for now. Back to high quality once it's steady.";
    qualityBtn.classList.toggle("is-auto", engine.autoSaver());
    qualityBtn.setAttribute("aria-label", qualityBtn.title);
  }
  if (qualityBtn) {
    qualityBtn.addEventListener("click", function () {
      engine.setQuality(engine.quality() === "saver" ? "high" : "saver");
    });
    showQuality();
  }
  engine.on("autoq", function (r) {
    showQuality();
    if (r.q === "saver") { log.add("warn", "Weak connection: switched to data saver"); setStatus("Weak connection: data saver"); }
    else { log.add("ok", "Connection steady: back to high quality"); setStatus("Back to high quality"); }
  });
  engine.on("quality", function (r) {
    showQuality();
    if (r.auto) return;
    if (r.fallback) log.add("warn", "Data saver stream not available here, using HQ");
    else {
      log.add("ok", r.q === "saver" ? "Data saver on" : "High quality on");
      if (engine.isOn()) setStatus(r.q === "saver" ? "Data saver on" : "High quality on");
    }
  });
  engine.on("blocked", function () { setStatus("Tap play to resume"); });
  engine.on("offline", function () { log.add("error", "Device went offline"); if (!engine.isOn()) setStatus("Offline"); });
  engine.on("online", function () { log.add("ok", "Back online"); if (!engine.isOn()) setStatus("Ready to play"); });

