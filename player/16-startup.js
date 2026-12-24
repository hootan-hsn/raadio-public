  /* ---------------- PWA ---------------- */
  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    if (location.protocol !== "https:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") return;
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () { /* offline support unavailable */ });
    });
  }

  /* ---------------- Init ---------------- */
  Array.prototype.forEach.call(document.querySelectorAll("[data-tz]"), function (el) { el.textContent = tzLabel(); });
  wave.init();
  applyTheme();
  setInterval(applyTheme, 60000);
  updateAuthButton();
  news.render();
  news.refresh();
  marquee.refresh();
  setState("idle");
  setupMediaSession();
  setupNowPlaying();
  registerSW();
  log.add("ok", "Studio ready");
  // A saved login may have expired or been revoked; check it quietly
  if (session) {
    api.get("/api/me").then(function (me) {
      if (session && me && me.role && me.role !== session.role) {     // role changed on the server
        session.role = me.role;
        store.set("raadio.session", session);
      }
      return schedules.load();
    }).catch(function (ex) {
      if (ex.status !== 401) log.add("warn", ex.message);   // 401 already signed us out
    });
  }
  if (!navigator.onLine) { setState("offline"); setStatus("Offline — music resumes when you reconnect"); }
  // A phone short of memory closes the page, or the whole browser, with the music on. No event
  // comes first; what tells is a note kept while the radio's on, gone when it's stopped or
  // paused, or the page is left the usual way. Found at the start (within half an hour), the
  // music carries on by itself where the browser lets a page start its sound (the installed app on
  // Android), tried with a silent clip; elsewhere the display says so, and Play starts it.
  // (Kept twice: Chrome on Android drops a tab's sessionStorage with the browser, and can take a
  // minute to write localStorage to the disk; what's in IndexedDB is there at once. Leaving the
  // usual way there's no time for IndexedDB, so localStorage has when that was. Every tab sees the
  // note, so a tab that finds it asks first, and one with the radio on answers.)
  (function cutOff() {
    var KEY = "raadio.on-since", LEFT = "raadio.on-left", ASK = "raadio.on-asked", HERE = "raadio.on-here", mine = 0, other = false, at = 0;
    function disk(fn) {
      return new Promise(function (res) {
        var r = window.indexedDB.open("raadio-on", 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("on"); };
        r.onerror = function () { res(0); };
        r.onsuccess = function () {
          var d = r.result, t = d.transaction("on", "readwrite"), q = fn(t.objectStore("on"));
          t.oncomplete = t.onerror = t.onabort = function () { d.close(); res(Number(q.result) || 0); };
        };
      }).catch(function () { return 0; });
    }
    function forget() { store.del(KEY); disk(function (o) { return o.delete("since"); }); }
    function note(on) {
      var now = Date.now();
      if (on && now - mine < 30000) return;
      if (on) { store.set(KEY, now); disk(function (o) { return o.put(now, "since"); }); } else if (mine) forget();
      mine = on ? now : 0;
    }
    function keep() { note(engine.isOn() && state !== "paused"); }
    var found = Number(store.get(KEY, 0)) || 0, left = Number(store.get(LEFT, 0)) || 0;
    engine.on("state", keep);
    setInterval(function () { if (engine.isOn()) keep(); }, 60000);
    window.addEventListener("pagehide", function () { if (mine) store.set(LEFT, Date.now()); note(false); });
    window.addEventListener("pageshow", function (e) { if (e.persisted) keep(); });
    window.addEventListener("storage", function (e) {
      if (e.key === ASK && e.newValue && engine.isOn()) { store.set(HERE, Date.now()); keep(); }
      if (e.key === HERE) other = true;
    });
    function free() { return !other && !engine.isOn(); }
    function back() {
      if (document.hidden) { document.addEventListener("visibilitychange", back, { once: true }); return; }
      store.set(ASK, Date.now());
      setTimeout(carryOn, 1000);
    }
    function carryOn() {
      if (!free()) return;
      forget();
      if (Date.now() - at > 1800000) return;
      log.add("warn", "The device closed the page with the music on (short of memory, most likely)");
      if (!navigator.onLine) return;
      setStatus("Cut off — press play");
      var a = new Audio(engine.silence());
      Promise.resolve(a.play()).then(function () { a.pause(); if (free()) engine.play(); }).catch(function () { /* (it wants a tap) */ });
    }
    onPageLoad(function () {
      disk(function (o) { return o.get("since"); }).then(function (d) { at = Math.max(found, d); if (at > left) back(); });
    });
  })();
  (function () { var was = hosts.current(); hosts.pick().then(function (h) { if (h !== was) engine.moved(); }); })();
  perf.refine();
