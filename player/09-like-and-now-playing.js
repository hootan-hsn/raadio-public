  /* ---------------- Like (the thumbs-up key) ----------------
     The reverse of a dislike: it takes back one vote waiting to skip the song, and makes
     the song come round more often (see rank.py). A listener's like counts once a day. The
     dislike key takes a like back the same way: then neither counts (see voteSkip). */
  var likeKey = (function () {
    var btn = $("save-btn"), track = null, busy = false, likedId = null, sending = null;
    function look(on) { btn.classList.toggle("is-liked", on); btn.setAttribute("aria-pressed", on ? "true" : "false"); }
    function update(d) {
      var ok = d && typeof d.id === "number" && !d.show;
      if (ok && (!track || track.id !== d.id)) {
        track = { id: d.id, title: d.title || "" };
        if (likedId !== d.id) look(false);
      }
      btn.hidden = !ok;
    }
    btn.addEventListener("click", function () {
      if (!track || busy) return;
      if (!engine.isOn()) { setStatus("Press play to like a song"); return; }
      if (likedId === track.id) { setStatus("You liked this one"); return; }
      var t = track;
      busy = true;
      btn.classList.add("is-busy");
      look(true);
      sending = postJSON(hosts.current() + CONFIG.SKIP_PATH + "?up=1&d=" + encodeURIComponent(deviceId()) + heardParam(), 4000).then(function (data) {
        setStatus(data.message || "Liked");
        if (data.liked) {
          likedId = t.id;
          resetVote();                             // (a dislike of mine is taken back: its key comes up)
          log.add("ok", data.rescued ? "Thumbs-up: took back a dislike" : "Thumbs-up");
          nowPlaying.poll();                       // (the vote count may have gone down)
        } else look(false);
      }).catch(function () {
        look(false);
        setStatus(navigator.onLine ? "Couldn't send the like" : "You're offline");
      }).then(function () { busy = false; btn.classList.remove("is-busy"); });
    });
    // the dislike key after a like: the like goes, and no dislike is sent in its place
    function takeBack() {
      return (busy ? sending : Promise.resolve()).then(function () {
        var t = track;
        if (!t || likedId !== t.id) return;        // (the like didn't go through: nothing to take back)
        busy = true;
        look(false);
        ui.skipBtn.classList.add("is-busy");
        return postJSON(hosts.current() + CONFIG.SKIP_PATH + "?undo=1&d=" + encodeURIComponent(deviceId()) + heardParam(), 4000).then(function (data) {
          setStatus(data.message || "Like taken back");
          if (data.undone) {
            likedId = null;
            resetVote();
            log.add("ok", "Thumbs-down: took back the like, no vote counted");
            nowPlaying.poll();
          } else if (track === t) look(true);
        }).catch(function () {
          if (track === t) look(true);
          setStatus(navigator.onLine ? "Couldn't take back the like" : "You're offline");
        }).then(function () { busy = false; ui.skipBtn.classList.remove("is-busy"); });
      });
    }
    return { update: update, takeBack: takeBack, on: function () { return !!track && (busy || likedId === track.id); } };
  })();

  // Live title from the backend; a new track id also frees the vote button
  function setupNowPlaying() {
    if (!CONFIG.NOW_PLAYING_PATH) return;
    var lastId = null, shownId = null, lastTitle = "", lastLive = "", failedOnce = false;
    var pendingId = null, pendingTimer = 0;
    function show(d) {
      if (d.id != null && d.id !== lastId) {
        if (lastId !== null) resetVote();
        lastId = d.id; heardSongId = d.id;
      }
      likeKey.update(d);
      var liveNow = d.live && d.live.host ? d.live.host : "";
      // (a new song always replaces the old one's name, even when it came without one)
      var newSong = d.id != null && d.id !== shownId;
      if (newSong || (d.title && d.title !== lastTitle) || liveNow !== lastLive) {
        if (d.id != null) shownId = d.id;
        lastTitle = d.title || (newSong ? "Unnamed Track" : lastTitle);
        lastLive = liveNow;
        setName(ui.songName, lastTitle);
        setName(ui.artistName, d.live && d.live.host ? "Live with " + d.live.host : d.artist || "Live stream");
        setSongCover(lastTitle, d.cover && !d.show ? hosts.current() + "/api/track/" + d.id + "/cover" : null);
        updateMeta(lastTitle, d.artist || "Raadio", !!d.show);
      }
    }
    // (waiting: the reply comes when something changes, see watch; its round trip says nothing
    // about the clocks, so it isn't used to set ours)
    function poll(waiting) {
      var tSend = Date.now() / 1000, tRecv = 0;
      return fetch(hosts.current() + CONFIG.NOW_PLAYING_PATH + "?t=" + Date.now() + (engine.isOn() ? "&on=1" : "") + (waiting ? "&v=" + npV + "&wait=1" : ""), { cache: "no-store" })
        .then(function (r) { tRecv = Date.now() / 1000; if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (d) {
          failedOnce = false;
          if (!d) return;
          if (typeof d.v === "number") npV = d.v;
          if (typeof d.delay === "number" && d.delay >= 0 && d.delay < 10) CONFIG.SERVER_DELAY_S = d.delay;
          engine.server(d, waiting ? undefined : tSend, tRecv);
          if (d.sync) watch();
          if (d.recent) guideHistory.set(d.recent);
          if (typeof d.votes === "number") voteState.votes = d.votes;
          if (typeof d.needed === "number") voteState.needed = d.needed;
          if (d.sky && typeof flamingos !== "undefined") flamingos.sky(d.sky, d.now);
          if (typeof d.notes_open === "boolean" && typeof flamingos !== "undefined" && flamingos.setOpen) flamingos.setOpen(d.notes_open);
          nextUp = d.next && d.next.title ? d.next : null;
          tuning.songs(d.id != null ? d.id + "|" + (d.title || "") : d.title, nextUp ? (nextUp.id != null ? nextUp.id + "|" : "") + nextUp.title : null);
          liveChat.set(d.live && d.live.room ? d.live : null);
          loadVibe(d);                     // the map is fetched early; it's lined up by time
          var isNew = d.id != null && d.id !== lastId && d.id !== pendingId;
          if (isNew && lastId !== null && engine.isOn() && typeof d.now === "number") {
            // The server has moved on, but this listener still hears the previous song for a
            // few seconds: show the new title when the new song actually starts here.
            var wait = d.started_at + engine.latency() - d.now;
            if (landedEarly && Date.now() - landedEarly < 20000) {
              // (our skip already landed: just show the new title when the song starts here)
              landedEarly = 0;
              pendingId = d.id;
              clearTimeout(pendingTimer);
              pendingTimer = setTimeout(function () { pendingId = null; show(d); }, Math.min(Math.max(0, wait), 45) * 1000);
              return;
            }
            if (skipping) {                // our skip: run through the old song's (muted) tail and land on the new one
              skipping = 0;
              // (the fallback, should the fast-forward never finish: as long as it can take)
              pendingId = d.id;
              clearTimeout(pendingTimer);
              engine.rush(engine.toDevice(d.started_at), function () { skipFx.land(); pendingId = null; show(d); });
              return;
            }
            if (wait > 0.2) {
              pendingId = d.id;
              clearTimeout(pendingTimer);
              pendingTimer = setTimeout(function () { pendingId = null; show(d); }, Math.min(wait, 45) * 1000);   // (up to ~31 s behind: see feed)
              return;
            }
          }
          if (d.id === pendingId) return;  // still waiting for that one to be heard
          show(d);
        }).catch(function (err) {
          if (waiting) throw err;                         // (watch tries again a little later)
          if (failedOnce) return;
          failedOnce = true;
          console.warn("now-playing failed:", err);
          log.add("error", "Song title unavailable (" + (err && err.message || "network") + ")");
        });
    }
    // The waveform's map for the song on air (see wave.setVibe). Not ready yet (the server
    // works it out in the background): try again a few times.
    var vibeKey = null;
    function loadVibe(d) {
      if (!d.wave || d.wave === vibeKey || typeof d.now !== "number") return;
      vibeKey = d.wave;
      var key = d.wave, start = d.started_at, offset = d.now - Date.now() / 1000;
      (function get(n) {
        fetch(hosts.current() + "/api/wave/" + encodeURIComponent(key))
          .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
          .then(function (v) {
            if (key !== vibeKey) return;
            var bin = atob(v.data), data = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
            wave.setVibe({ data: data, fps: v.fps || 10, start: start, offset: offset });
            expectEnd(start + Math.floor(data.length / 3) / (v.fps || 10));
          })
          .catch(function () { if (key === vibeKey && n < 6) setTimeout(function () { get(n + 1); }, 4000); });
      })(0);
    }

    // Ask again just as the song on air should end there (its length comes with the waveform's
    // map): the next one's start time is then known well before it reaches this speaker, so
    // the title changes right on its first note. (Every 15 s alone, the title was often
    // seconds late.)
    var endTimer = 0;
    function expectEnd(serverT) {
      clearTimeout(endTimer);
      var ms = (engine.toDevice(serverT) - Date.now() / 1000) * 1000 + 600;
      if (!(ms > 0 && ms < 3 * 3600e3)) return;
      endTimer = setTimeout(function () { poll(); endTimer = setTimeout(poll, 2500); }, ms);
    }

    // While playing with everyone in step (the server's SYNC): one request always waiting on the
    // server, answered the moment something changes, so a skip's cut reaches this player
    // well before everyone jumps (SKIP_IN, 1.5 s), and the title changes on the first note.
    var npV = -1, watching = false;
    function watch() {
      if (watching || !engine.isOn()) return;
      watching = true;
      (function loop() {
        if (!engine.isOn() || !engine.syncOn()) { watching = false; return; }
        poll(true).then(function () { setTimeout(loop, 200); }, function () { setTimeout(loop, 3000); });
      })();
    }
    engine.on("state", function (st) { if (st === "live") watch(); });

    nowPlaying.poll = poll;
    // Show the title before Play is pressed. Then ask once more as soon as the reply is in, over the
    // connection that's open by then: the first reply's round trip includes opening it, so it pins
    // the station's clock only loosely (see clockSample). Play pressed straight away lined up to
    // that, and moved again when a quicker reply came in a few seconds later.
    poll().then(function () { poll(); });
    // Keep polling while playing, even with the screen off, so the lock screen stays current.
    // While playing, a little more often than this speaker runs behind the server (when a
    // song has no map to say when it ends, that's what keeps its title on time).
    (function every() {
      var ms = engine.isOn() ? clamp((engine.latency() - 2) * 1000, 5000, CONFIG.NOW_PLAYING_EVERY_MS) : CONFIG.NOW_PLAYING_EVERY_MS;
      setTimeout(function () { if (engine.isOn() || !document.hidden) poll(); every(); }, ms);
    })();
    engine.on("track", function () { setTimeout(poll, 1500); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) poll(); });
  }

