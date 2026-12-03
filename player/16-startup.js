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
  (function () { var was = hosts.current(); hosts.pick().then(function (h) { if (h !== was) engine.moved(); }); })();
  perf.refine();
