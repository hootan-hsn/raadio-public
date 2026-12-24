
  // (the page's "load", or at once when it has gone already)
  function onPageLoad(fn) { if (document.readyState === "complete") setTimeout(fn, 0); else window.addEventListener("load", fn); }

  /* ---------------- Config ---------------- */
  var CONFIG = {
    // A pretend login for trying the studio: any name and password work, they never leave the
    // browser, and nothing is saved. Set to false on your own station to use real accounts.
    DEMO_LOGIN: true,
    // The demo on GitHub Pages only listens: no skip votes or notes reach the station.
    READ_ONLY: /\.github\.io$/.test(location.hostname),
    // Tried in order; the first that answers wins, the rest are fallbacks.
    HOSTS: [
      "https://raadio.xyz",
      "https://raadio.run.place"     // (the old name, same server: a second way in)
    ],
    // Opus uses ~50% less data than MP3; browsers that can't play it get MP3 automatically.
    // Opus comes in two qualities, picked with the HQ/Saver chip on the display.
    STREAM_OPUS: "/radio.opus",
    STREAM_OPUS_LITE: "/radio-lite.opus",
    STREAM_MP3: "/radio.mp3",
    STREAM_MP3_LITE: "/radio-lite.mp3",
    SKIP_PATH: "/skip",
    // a skip is heard (the new song) never sooner than this after the press, screen on or
    // off, in every browser: later only when the stream can't be there safely yet (the
    // station cuts for everyone SKIP_IN, 1.5 s, after the vote, so 2 s is always in hand)
    SKIP_LANDS_MS: 2000,
    // The controller keeps one connection open through track changes, so the player
    // must not reconnect after a skip. Set to false only with the old per-track controller.
    CONTINUOUS_STREAM: true,
    NOW_PLAYING_PATH: "/now-playing",   // returns {"id", "title", "artist"}; set null to disable
    NOW_PLAYING_EVERY_MS: 15000,
    VOTE_WINDOW_MS: 90000,              // same as VOTE_WINDOW on the server
    CROSSFADE_MS: 400,
    // How late a listener hears the server = whatever this browser has buffered, measured
    // live, minus how far the stream runs ahead of real time (the server's `edge`; servers
    // from before it sent this as `delay`). The song title, the waveform and its progress all
    // use that, so they move with the music.
    SERVER_DELAY_S: 0,
    ANNOUNCEMENTS: [],           // e.g. [{ text: "Weekend mix", at: "2026-10-17T20:00:00Z" }]
    RECORD_MAX_MS: 10 * 60 * 1000,
    UPLOAD_MAX_MB: 50
  };

  /* ---------------- Small helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  function setText(el, text) { if (el && el.textContent !== text) el.textContent = text; }

  // Song names typed in Unicode's "mathematical" letters (𝑶𝒏𝒆, 𝐁𝐨𝐥𝐝, 𝘚𝘢𝘯𝘴…), the way to get
  // bold or italic into a plain-text title. Mulish has none of them, so a phone drew them in
  // some serif. Shown here as the plain letters in the station's own font, still bold or
  // italic. The name itself stays as written: nameOf() gives it back for copying, the tab's
  // title and the lock screen.
  var LETTERLIKE = "ℊℋℌℍℎℐℑℒℕℙℚℛℜℝℤℨℬℭℯℰℱℳℴ";
  function mathStyle(cp) {                    // 1 bold, 2 italic, 3 both, 0 plain; -1 not one of them
    if (cp === 0x210E) return 2;                                           // (italic h lives here)
    if (cp < 0x1D400 || cp > 0x1D7FF) return LETTERLIKE.indexOf(String.fromCodePoint(cp)) >= 0 ? 0 : -1;
    if (cp < 0x1D6A4) return [1, 2, 3, 0, 1, 0, 0, 1, 0, 1, 2, 3, 0][(cp - 0x1D400) / 52 | 0];
    if (cp < 0x1D6A8) return 2;                                            // (dotless i and j)
    if (cp < 0x1D7CA) return [1, 2, 3, 1, 3][(cp - 0x1D6A8) / 58 | 0];     // Greek
    if (cp < 0x1D7CE) return 1;
    return [1, 0, 0, 1, 0][(cp - 0x1D7CE) / 10 | 0];                       // digits
  }
  function setName(el, text) {
    if (!el) return;
    text = text || "";
    if (el.getAttribute("data-name") === text && el.textContent) return;
    el.setAttribute("data-name", text);
    if (!/[\uD835]/.test(text)) { el.textContent = text; return; }
    el.textContent = "";
    var run = "", style = 0;
    function flush() {
      if (!run) return;
      if (!style) el.appendChild(document.createTextNode(run));
      else {
        var s = document.createElement("span");
        s.className = (style & 1 ? "fx-b" : "") + (style === 3 ? " " : "") + (style & 2 ? "fx-i" : "");
        s.textContent = run; el.appendChild(s);
      }
      run = "";
    }
    Array.from(text).forEach(function (ch) {
      var st = mathStyle(ch.codePointAt(0)), plain = st < 0 ? ch : ch.normalize("NFKC");
      if (st < 0) st = /\s/.test(ch) && run ? style : 0;     // (a space inside a bold word run stays in it)
      if (st !== style) { flush(); style = st; }
      run += plain;
    });
    flush();
  }
  function nameOf(el) { return el ? (el.hasAttribute("data-name") ? el.getAttribute("data-name") : el.textContent) : ""; }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };

  function fmt(date, opts) {
    try { return new Intl.DateTimeFormat(undefined, opts).format(date); }
    catch (e) { return date.toLocaleString(); }
  }
  function fmtClock(d) { return fmt(d, { hour: "2-digit", minute: "2-digit" }); }
  function fmtFull(d) {
    return fmt(d, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
  }
  function fmtSoon(d) {
    var now = new Date();
    var tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
    if (d.toDateString() === now.toDateString()) return fmtClock(d);
    if (d.toDateString() === tomorrow.toDateString()) return fmt(d, { weekday: "short" }) + " " + fmtClock(d);
    if (d - now < 6 * 864e5) return fmt(d, { weekday: "short", hour: "2-digit", minute: "2-digit" });
    return fmt(d, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }
  function tzLabel() {
    try {
      var parts = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" }).formatToParts(new Date());
      for (var i = 0; i < parts.length; i++) if (parts[i].type === "timeZoneName") return parts[i].value;
    } catch (e) { /* ignore */ }
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "local time"; } catch (e) { return "local time"; }
  }
  // The picker starts at the next 5-minute mark at least 3 minutes away (e.g. 22:03 -> 22:10)
  function defaultAirTime() {
    var d = new Date(Date.now() + 3 * 60 * 1000);
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    return d;
  }
  function onIdle(fn) {
    if ("requestIdleCallback" in window) requestIdleCallback(fn, { timeout: 3000 });
    else setTimeout(fn, 600);
  }

  /* ---------------- Performance mode ---------------- */
  var perf = (function () {
    var listeners = [];
    var params = new URLSearchParams(location.search);
    var forced = params.get("lite");
    if (forced === "1" || forced === "0") store.set("raadio.lite", forced === "1");
    var pref = store.get("raadio.lite", null);

    // The UA string is frozen on modern Chrome ("Android 10; K", "Chrome/138.0.0.0"),
    // so a plain UA match for "Android 9" / "138.0.7204.179" never fires there.
    // This sync check only catches older browsers that still send the real version.
    var ua = navigator.userAgent;
    var m = ua.match(/Android (\d+)/);
    var oldAndroidUA = !!(m && +m[1] <= 9 && ua.indexOf("; K)") === -1);
    // Only browsers that report memory (Chrome) are judged weak by numbers: Safari doesn't
    // report it and can report a small, rounded core count on fast iPhones and Macs, which
    // used to switch every effect off there (the 3D background, glass and keys)
    var weak = !!navigator.deviceMemory &&
               (navigator.deviceMemory <= 2 || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2));

    var lite = pref !== null ? pref : !!(oldAndroidUA || weak);
    document.body.classList.toggle("lite", lite);

    function set(on, reason) {
      if (on === lite) return;
      lite = on;
      document.body.classList.toggle("lite", on);
      if (on && reason) log.add("warn", "Lite mode on (" + reason + ")");
      listeners.forEach(function (fn) { fn(on); });
    }

    // Real Android / Chrome versions via UA Client Hints (Chrome 90+).
    function refine() {
      var uad = navigator.userAgentData;
      if (pref !== null || !uad || !uad.getHighEntropyValues) return;
      uad.getHighEntropyValues(["platformVersion", "fullVersionList"]).then(function (h) {
        var android = parseInt(h.platformVersion, 10);
        var list = h.fullVersionList || [];
        var chrome = 0;
        for (var i = 0; i < list.length; i++) if (/Chrom/.test(list[i].brand)) chrome = parseInt(list[i].version, 10);
        if (uad.platform === "Android" && android > 0 && android <= 9) {
          set(true, "Android " + android + (chrome ? ", Chrome " + chrome : ""));
        }
      }).catch(function () { /* hints unavailable */ });
    }

    // If the page really can't keep up, drop the effects. Measured only after things have
    // settled (the 3D effects compile their shaders in the first seconds, which stutters on
    // any machine, Safari most of all: it used to switch the effects off on fast Macs), and
    // only if two separate checks in a row both come out slow.
    function probe() {
      if (lite || pref !== null) return;
      var slow = 0;
      function measure() {
        if (lite || document.hidden) { setTimeout(measure, 4000); return; }
        var frames = 0, start = 0, hid = false;
        function tick(t) {
          if (document.hidden) hid = true;
          if (!start) start = t;
          frames++;
          if (t - start < 2000) { requestAnimationFrame(tick); return; }
          var fps = frames * 1000 / (t - start);
          if (hid) { setTimeout(measure, 3000); return; }
          // (Safari runs at 30 fps in Low Power Mode and while recording the screen: that's fine)
          if (fps < 20) {
            if (++slow >= 3) set(true, "low frame rate, " + Math.round(fps) + " fps");
            else setTimeout(measure, 2000);
          }
        }
        requestAnimationFrame(tick);
      }
      setTimeout(measure, 4000);
    }

    return {
      isLite: function () { return lite; },
      onChange: function (fn) { listeners.push(fn); },
      refine: refine,
      probe: probe,
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches
    };
  })();

  /* ---------------- Server log (studio panel C) ---------------- */
  var log = (function () {
    var el = $("server-log");
    var items = [];
    var dirty = false;
    var visible = false;

    function render() {
      dirty = false;
      var frag = document.createDocumentFragment();
      items.forEach(function (it) {
        var li = document.createElement("li");
        var t = document.createElement("time");
        t.dateTime = it.at.toISOString();
        t.textContent = fmtClock(it.at);
        var s = document.createElement("span");
        s.className = "log-" + it.type;
        s.textContent = it.text;
        li.appendChild(t); li.appendChild(s);
        frag.appendChild(li);
      });
      el.replaceChildren(frag);
    }
    return {
      add: function (type, text) {
        if (items.length && items[0].text === text) return;
        items.unshift({ type: type, text: text, at: new Date() });
        if (items.length > 3) items.length = 3;      // the strip shows exactly three
        // Only touch the DOM when the studio is showing (keeps audio transitions light)
        if (visible) onIdle(render); else dirty = true;
      },
      show: function (on) { visible = on; if (on && dirty) render(); }
    };
  })();

  /* ---------------- Theme ---------------- */
  function applyTheme() {
    var h = new Date().getHours();
    var dark = h >= 18 || h < 6;
    if (document.body.classList.contains("dark-mode") === dark && applyTheme.done) return;
    applyTheme.done = true;
    document.body.classList.toggle("dark-mode", dark);
    $("theme-color").setAttribute("content", dark ? "#1d1b18" : "#ebe7e0");
    wave.refreshColors();
  }

  /* ---------------- Hosts ---------------- */
  var hosts = (function () {
    var list = CONFIG.HOSTS.slice();
    // Opened from our own server under another name or its bare address (e.g. a new
    // domain, or the IP where a domain is blocked)? Try that address first, so the
    // stream and the API come from wherever the page itself got through.
    (function () {
      var o = location.origin;
      if (!/^https?:/.test(location.protocol) || /\.github\.io$|^localhost$|^127\./.test(location.hostname)) return;
      if (list.indexOf(o) === -1) { list.unshift(o); list.fromPage = true; }
    })();
    // The first address always has priority (raadio.xyz, or a relay the page was opened from);
    // the others only stand in while it doesn't answer. Which one worked last isn't remembered:
    // one bad moment used to keep a listener on the old name for good. Only that the first
    // didn't answer is (where it's blocked, the next one starts straight away, not after a
    // wait), until it answers again.
    var down = list.length > 1 && store.get("raadio.down", null) === list[0];
    var idx = down ? 1 : 0;
    function firstUp() { idx = 0; down = false; store.del("raadio.down"); }
    function firstDown() { if (!down && navigator.onLine !== false) { down = true; store.set("raadio.down", list[0]); } }
    store.del("raadio.host");
    setInterval(function () {                        // (standing in: back to the first once it answers)
      if (idx !== 0 && !document.hidden && navigator.onLine !== false) probe(list[0], 0).then(firstUp, function () { /* not yet */ });
    }, 60000);

    // Asks for the stream itself (not the page: a VPN or a relay that refuses foreign
    // addresses can let the page through, or the service worker can answer it from its
    // copy, while the stream never arrives), but only its headers (HEAD): a GET hung up
    // after the headers still brought in the start of Icecast's burst, tens of KB per
    // address on every page load, on lines from Iran where every KB counts.
    function probe(host, delay) {
      return new Promise(function (resolve, reject) {
        setTimeout(function () {
          var ctrl = "AbortController" in window ? new AbortController() : null;
          var t = setTimeout(function () { if (ctrl) ctrl.abort(); reject(new Error("timeout")); }, 6000);
          fetch(host + CONFIG.STREAM_OPUS_LITE + "?probe=" + Date.now(), { method: "HEAD", mode: "no-cors", cache: "no-store", signal: ctrl ? ctrl.signal : undefined })
            .then(function () { clearTimeout(t); if (ctrl) ctrl.abort(); resolve(host); })
            .catch(function (e) { clearTimeout(t); reject(e); });
        }, delay);
      });
    }

    return {
      current: function () { return list[idx]; },
      count: function () { return list.length; },
      others: function () { return list.filter(function (_, i) { return i !== idx; }); },
      next: function () { if (idx === 0) firstDown(); idx = (idx + 1) % list.length; return list[idx]; },
      label: function (h) { try { return new URL(h || list[idx]).hostname; } catch (e) { return h; } },
      // a relay: an address that isn't one of ours (the page opened from a relay's own domain)
      isRelay: function () { return CONFIG.HOSTS.indexOf(list[idx]) === -1; },
      pick: function () {
        if (list.length < 2 || !Promise.any) return Promise.resolve(list[idx]);
        // the first gets a head start: another is used only if it hasn't answered by then (or
        // at once if it's refused, or was down last time). It takes over again when it answers.
        var first = probe(list[0], 0), answered = false;
        first.then(function () { answered = true; firstUp(); }, function () { /* see below */ });
        var late = new Promise(function (go) { if (down) go(); else { setTimeout(go, 2500); first.catch(go); } });
        return Promise.any([first].concat(list.slice(1).map(function (h) { return late.then(function () { return probe(h, 0); }); })))
          .then(function (h) { if (!answered) { firstDown(); idx = list.indexOf(h); } return list[idx]; })
          .catch(function () { return list[idx]; });
      }
    };
  })();

  // A player with nothing to play now (the silent loop, a stream just let go, a skip's sound) is muted on an iPhone and iPad. Safari picks one player to stand for the page
  // on the lock screen, and picked one of these, emptied or paused, over the stream playing: it
  // told the phone the radio was paused, and the first press of pause came to the page as play
  // and did nothing (seen in WebKit's own log). It passes over a muted one.
  var QUIET_IDLE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  function offStage(el, idle) { if (QUIET_IDLE) try { el.muted = idle; } catch (e) { /* ignore */ } }
