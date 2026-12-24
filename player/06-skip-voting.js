  /* ---------------- Skip voting ---------------- */
  var voting = false;
  var voted = false;

  var voteTimer = 0;
  var nowPlaying = { poll: function () {} };
  var skipping = 0;                      // a skip we caused, until the new song's start is known
  // (while our skip is still running up to its moment: the new song's name waits for it, see whenHeard)
  var landing = null;
  function landed() { var l = landing; landing = null; if (l) l.forEach(function (fn) { fn(); }); }
  var landedEarly = 0;                   // ...or landed already, on the moment the vote's reply gave
  var voteState = { votes: 0, needed: 2 };   // from the last now-playing
  var nextUp = null;                         // the song lined up next, once the server has it

  function resetVote() {
    voted = false;
    clearTimeout(voteTimer);
    ui.skipBtn.setAttribute("aria-pressed", "false");
    ui.badge.hidden = true;
  }

  function markVoted(message) {
    voted = true;
    ui.skipBtn.setAttribute("aria-pressed", "true");
    var m = /(\d+)\s*\/\s*(\d+)/.exec(message || "");
    if (m) { setText(ui.badge, m[1] + "/" + m[2]); ui.badge.hidden = false; }
    // votes expire on the server too, so free the button again after the window
    clearTimeout(voteTimer);
    voteTimer = setTimeout(resetVote, CONFIG.VOTE_WINDOW_MS);
  }

  // A random id for this browser, so two devices on the same Wi-Fi count as two voters
  // (the server still allows only a few per internet address)
  function deviceId() {
    var id = store.get("raadio.device", null);
    if (!id || !/^[a-z0-9]{8,32}$/.test(id)) {
      id = "";
      var abc = "abcdefghijklmnopqrstuvwxyz0123456789";
      var rnd = window.crypto && crypto.getRandomValues ? crypto.getRandomValues(new Uint8Array(16)) : null;
      for (var i = 0; i < 16; i++) id += abc[(rnd ? rnd[i] : Math.floor(Math.random() * 256)) % abc.length];
      store.set("raadio.device", id);
    }
    return id;
  }

  function postJSON(url, ms, headers, body) {
    if (CONFIG.READ_ONLY) return Promise.resolve({ status: "error", message: "Voting and notes are off in this demo" });
    var ctrl = "AbortController" in window ? new AbortController() : null;
    var t = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms);
    return fetch(url, { method: "POST", cache: "no-store", headers: headers || {}, body: body, signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) {
        clearTimeout(t);
        return res.json().catch(function () { return { status: "error", message: "Unexpected reply (" + res.status + ")" }; });
      }, function (err) { clearTimeout(t); throw err; });
  }

  // (a press within this long of a skip going through is taken as the same press: a headset's
  // or lock screen's presses can arrive late, all together, and skipped song after song)
  var SKIP_COOLDOWN_MS = 10000, lastSkipAt = 0;
  function voteSkip(source) {
    if (voting) return;
    if (Date.now() - lastSkipAt < SKIP_COOLDOWN_MS) { setStatus("Skipping…"); return; }
    if (!engine.isOn()) { setStatus("Press play to dislike"); return; }
    // (liked a moment ago: the dislike only takes that back. No vote counts, and both keys come up)
    if (likeKey.on()) {
      voting = true;
      likeKey.takeBack().then(function () { voting = false; });
      return;
    }
    if (voted) { setStatus("You disliked it — waiting for one more listener"); return; }
    voting = true;
    // answer the tap at once; the server's reply follows in a moment
    ui.skipBtn.classList.add("is-busy");
    ui.skipBtn.setAttribute("aria-pressed", "true");
    setStatus("Dislike sent…");
    // This vote will surely skip (alone on the station, or the last one needed): tune away
    // from the old song on the tap itself instead of after the server's answer
    var myWeight = 1;
    // The same with the screen on or off (a headset, the lock screen, the notification): see skipFx
    var sure = CONFIG.CONTINUOUS_STREAM && voteState.votes + myWeight >= voteState.needed;
    if (sure) skipFx.begin();

    var order = [hosts.current()].concat(hosts.others());
    var i = 0;
    function tryNext() {
      var host = order[i++];
      // signed in to the studio? send it along (only over HTTPS): some users' votes count double
      var auth = session && session.token && /^https:/i.test(host) ? { Authorization: "Bearer " + session.token } : null;
      return postJSON(host + CONFIG.SKIP_PATH + "?d=" + encodeURIComponent(deviceId()) + heardParam(), 4000, auth).catch(function (err) {
        if (i < order.length && navigator.onLine) return tryNext();
        throw err;
      });
    }

    tryNext().then(function (data) {
      setStatus(data.message || "Dislike sent");
      if (!data.skipped && sure) skipFx.cancel();   // it didn't go through after all
      if (data.skipped) {
        lastSkipAt = Date.now();
        resetVote();
        engine.skip();
        log.add("ok", "Track skipped by listeners");
        if (CONFIG.CONTINUOUS_STREAM) {
          // The server has moved on, but this speaker is still a few seconds behind it.
          // Don't make the listener sit through the old song's tail: dip it under the
          // tuning sound now, and lock on to the next song the moment it arrives here.
          if (!sure) skipFx.begin();
          setStatus("Skipping — tuning in…");
          // The reply says where the skip lands (the next song, right after the old one's fade):
          // run through the tail to there now instead of waiting for /now-playing to show it
          var landsAt = typeof data.lands_at === "number" && data.lands_at > 0 ? data.lands_at : 0;
          if (landsAt) {
            skipping = 0; landedEarly = Date.now();
            landing = [];
            engine.rush(engine.toDevice(landsAt), function () { landed(); skipFx.land(); });
            [0, 2500, 4500].forEach(function (ms) { setTimeout(function () { nowPlaying.poll(); }, ms); });
          } else {
            // (an older server: ask for the new song's exact start time straight away, and a few more times)
            skipping = Date.now();
            [300, 900, 1600, 2600, 4000].forEach(function (ms) { setTimeout(function () { if (skipping) nowPlaying.poll(); }, ms); });
            setTimeout(function () { skipping = 0; }, 6000);
          }
        }
      }
      else if (data.status === "success" || data.status === "ignored") markVoted(data.message);
      else resetVote();
    }).catch(function () {
      resetVote();
      if (sure) skipFx.cancel();
      setStatus(navigator.onLine ? "Skip server unreachable" : "You're offline");
      log.add("error", "Dislike failed" + (source ? " (" + source + ")" : ""));
    }).then(function () {
      voting = false;
      ui.skipBtn.classList.remove("is-busy");
    });
  }

  ui.skipBtn.addEventListener("click", function () { voteSkip("button"); });

  // Swipe left anywhere on the radio face = next track
  (function setupSwipe() {
    var sx = 0, sy = 0, st = 0, active = false;
    ui.player.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target.closest("button, input, a, label")) return;
      active = true; sx = e.clientX; sy = e.clientY; st = performance.now();
    }, { passive: true });
    ui.player.addEventListener("pointerup", function (e) {
      if (!active) return;
      active = false;
      var dx = e.clientX - sx, dy = e.clientY - sy;
      if (dx < -60 && Math.abs(dy) < 45 && performance.now() - st < 700) {
        if (!perf.isLite()) {
          ui.songCard.classList.add("nudge");
          setTimeout(function () { ui.songCard.classList.remove("nudge"); }, 220);
        }
        voteSkip("swipe");
      }
    }, { passive: true });
    ui.player.addEventListener("pointercancel", function () { active = false; });
  })();

  // Keyboard & hardware keys
  document.addEventListener("keydown", function (e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    var tag = (e.target && e.target.tagName) || "";
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || document.querySelector("dialog[open]")) return;
    if (e.key === "MediaTrackNext" || e.key === "n" || e.key === "N") { e.preventDefault(); voteSkip("key"); }
    else if (e.key === "MediaPlayPause" || (e.key === " " && tag !== "BUTTON") || e.key === "k") { e.preventDefault(); engine.toggle(); }
  });

