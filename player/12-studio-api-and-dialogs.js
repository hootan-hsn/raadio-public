  /* ---------------- Studio API (controller, under /api/) ---------------- */
  function tzName() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) { return "UTC"; }
  }

  var api = (function () {
    var authLost = function () {};
    function base() { return hosts.current(); }
    function authHeader() { return session && session.token ? "Bearer " + session.token : ""; }

    // FastAPI errors look like {"detail": "message"}
    function fail(status, data, fallback) {
      var msg = data && typeof data.detail === "string" ? data.detail : "";
      var err = new Error(msg || fallback || "Server error (" + status + ")");
      err.status = status;
      if (status === 401 && session) authLost();
      return err;
    }

    function request(method, path, body) {
      if (session && session.demo && path.indexOf("/api/upcoming") !== 0) {
        if (method !== "GET") return Promise.reject(new Error("Demo login: nothing is saved"));
        return Promise.resolve(path === "/api/me" ? { user: session.user, role: session.role } : { items: [], words: [], ttl: 7200 });
      }
      var headers = {};
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (authHeader()) headers.Authorization = authHeader();
      return fetch(base() + path, {
        method: method, headers: headers, cache: "no-store",
        body: body === undefined ? undefined : JSON.stringify(body)
      }).catch(function () {
        throw new Error("Can't reach the server");
      }).then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          if (!res.ok) throw fail(res.status, data);
          return data;
        });
      });
    }

    // Raw file in the body (no multipart), so the progress bar is real
    // ctl (optional) gets an abort() so a cancelled flow stops the upload
    function upload(blob, name, kind, onProgress, ctl) {
      return new Promise(function (resolve, reject) {
        if (session && session.demo) { reject(new Error("Demo login: nothing is saved")); return; }
        var xhr = new XMLHttpRequest();
        if (ctl) ctl.abort = function () { xhr.abort(); };
        xhr.open("PUT", base() + "/api/media?name=" + encodeURIComponent(name) + "&kind=" + encodeURIComponent(kind));
        if (authHeader()) xhr.setRequestHeader("Authorization", authHeader());
        xhr.setRequestHeader("Content-Type", blob.type || "application/octet-stream");
        xhr.upload.onprogress = function (e) { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
        xhr.onload = function () {
          var data = null;
          try { data = JSON.parse(xhr.responseText); } catch (e) { /* not JSON */ }
          if (xhr.status >= 200 && xhr.status < 300) resolve(data);
          else reject(fail(xhr.status, data, xhr.status === 413 ? "File is too big" : ""));
        };
        xhr.onerror = function () { reject(new Error("Upload failed. Check your connection.")); };
        xhr.onabort = function () { var e = new Error("Upload cancelled"); e.cancelled = true; reject(e); };
        xhr.send(blob);
      });
    }

    return {
      get: function (p) { return request("GET", p); },
      post: function (p, b) { return request("POST", p, b === undefined ? {} : b); },
      patch: function (p, b) { return request("PATCH", p, b); },
      del: function (p) { return request("DELETE", p); },
      // A file from the API (e.g. the MP3 of a recording) as a Blob
      blob: function (p) {
        var headers = {};
        if (authHeader()) headers.Authorization = authHeader();
        return fetch(base() + p, { headers: headers, cache: "no-store" }).catch(function () {
          throw new Error("Can't reach the server");
        }).then(function (res) {
          if (res.ok) return res.blob();
          return res.json().catch(function () { return null; }).then(function (data) { throw fail(res.status, data); });
        });
      },
      upload: upload,
      onAuthLost: function (fn) { authLost = fn; }
    };
  })();

  /* ---------------- Schedules (the shared station calendar) ---------------- */
  store.del("raadio.schedules.v1");          // the old demo kept these on the device
  var schedules = (function () {
    var items = [];
    var listeners = [];
    function changed() { listeners.forEach(function (fn) { fn(); }); }
    function put(item) {
      for (var i = 0; i < items.length; i++) if (items[i].id === item.id) { items[i] = item; return; }
      items.push(item);
    }
    function path(id) { return "/api/schedule/" + encodeURIComponent(id); }
    return {
      all: function () { return items.slice(); },
      get: function (id) { for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i]; return null; },
      load: function () {
        if (!session) { items = []; changed(); return Promise.resolve(); }
        return api.get("/api/schedule").then(function (r) { items = (r && r.items) || []; changed(); });
      },
      add: function (data) { return api.post("/api/schedule", data).then(function (it) { put(it); changed(); return it; }); },
      update: function (id, patch) { return api.patch(path(id), patch).then(function (it) { put(it); changed(); return it; }); },
      remove: function (id) {
        return api.del(path(id)).then(function () {
          items = items.filter(function (it) { return it.id !== id; });
          changed();
        });
      },
      clear: function () { items = []; changed(); },
      put: function (it) { put(it); changed(); },
      onChange: function (fn) { listeners.push(fn); }
    };
  })();

  /* ---------------- "Coming up" on the black dashboard ---------------- */
  // Public list from the server, so every listener sees the same "Coming up"
  var news = (function () {
    var el = $("news-list");
    var lastKey = "";
    var upcoming = [];
    function refresh() {
      return api.get("/api/upcoming")
        .then(function (r) { upcoming = (r && r.items) || []; })
        .catch(function () { /* keep the last list */ })
        .then(render);
    }
    function render() {
      var now = new Date();
      var rows = [];
      upcoming.forEach(function (it) {
        var at = new Date(it.at);
        if (!isNaN(at.getTime()) && at >= now) rows.push({ at: at, text: it.name + (it.repeat > 1 ? " ×" + it.repeat : "") });
      });
      CONFIG.ANNOUNCEMENTS.forEach(function (a) {
        var at = new Date(a.at);
        if (!isNaN(at.getTime()) && at >= now) rows.push({ at: at, text: a.text });
      });
      rows.sort(function (a, b) { return a.at - b.at; });
      rows = rows.slice(0, 2);                 // two rows: the display keeps one fixed size

      var key = rows.map(function (r) { return r.at.getTime() + r.text; }).join("|");
      if (key === lastKey && el.childNodes.length) return;
      lastKey = key;

      var frag = document.createDocumentFragment();
      if (!rows.length) {
        var li = document.createElement("li");
        li.className = "news-empty";
        li.textContent = "Nothing scheduled yet";
        frag.appendChild(li);
      }
      rows.forEach(function (r) {
        var li = document.createElement("li");
        var t = document.createElement("time");
        t.className = "news-time";
        t.dateTime = r.at.toISOString();
        t.textContent = fmtSoon(r.at);
        t.title = fmtFull(r.at);
        var s = document.createElement("span");
        s.className = "news-text";
        var inner = document.createElement("span");
        inner.className = "mq";
        inner.textContent = r.text;
        s.appendChild(inner);
        li.appendChild(t); li.appendChild(s);
        frag.appendChild(li);
      });
      el.replaceChildren(frag);
    }
    schedules.onChange(refresh);
    setInterval(refresh, 60000);
    // the next show or announcement starting within `mins` minutes: {text, mins} or null
    function soon(mins) {
      var now = Date.now(), best = null;
      upcoming.map(function (it) { return { at: new Date(it.at).getTime(), text: it.name }; })
        .concat(CONFIG.ANNOUNCEMENTS.map(function (a) { return { at: new Date(a.at).getTime(), text: a.text }; }))
        .forEach(function (r) {
          if (isNaN(r.at) || r.at < now || r.at - now > mins * 60000) return;
          if (!best || r.at < best.at) best = r;
        });
      return best ? { text: best.text, mins: Math.max(1, Math.round((best.at - now) / 60000)) } : null;
    }
    return { render: render, refresh: refresh, soon: soon };
  })();

  /* ---------------- Live chat (while a host is live from the studio) ----------------
     The server says who's live in /now-playing ("live": {title, host, room}). While they
     are, the display shows the newest chat lines instead of "Coming up" (tap them to open
     the chat), and anyone can chat under a name of their choosing. When the stream ends the
     server deletes the chat and the display goes back to normal. Hosts chat from the
     studio (liveStudio) through the same feed and show up marked as hosts. */
  var liveChat = (function () {
    var live = null, msgs = [], lastId = 0, timer = 0, busy = false, listeners = [];
    var box = $("plate-chat"), list = $("chat-list"), form = $("chat-form"), textIn = $("chat-text"), msgEl = $("chat-msg");
    var nameBtn = $("chat-name-btn"), newsList = $("news-list"), label = $("news-label"), plateNews = $("plate-news");
    var plate = document.querySelector(".face--front .plate");
    function base() { return hosts.current(); }
    function auth() { return session && session.token && /^https:/i.test(base()) ? "Bearer " + session.token : ""; }
    function myName() {
      var n = store.get("raadio.chat-name", "");
      return n || "Listener " + (parseInt(deviceId().slice(-4), 36) % 900 + 100);
    }
    function changed() { listeners.forEach(function (fn) { fn(live, msgs); }); }
    function line(m) {
      var li = document.createElement("li");
      li.className = "chat-line" + (m.host ? " is-host" : "");
      var b = document.createElement("b"); b.className = "chat-who"; b.textContent = m.name; b.dir = "auto";
      li.appendChild(b);
      var t = document.createElement("span"); t.className = "chat-text"; t.dir = "auto"; t.textContent = m.text;
      li.appendChild(t);
      return li;
    }
    // a list of the chat (the display's, or the studio's): new lines appear at the bottom
    function renderList(el) {
      if (!el) return;
      var near = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      var frag = document.createDocumentFragment();
      if (!msgs.length) {
        var e = document.createElement("li"); e.className = "chat-empty";
        e.textContent = live ? "No messages yet. Say hello to " + live.host + "!" : "The chat is closed.";
        frag.appendChild(e);
      }
      msgs.forEach(function (m) { frag.appendChild(line(m)); });
      el.replaceChildren(frag);
      if (near || el._first !== false) { el.scrollTop = el.scrollHeight; el._first = false; }
    }
    // the station display: "Coming up" becomes the chat, and the display grows to hold it
    var wasOn = false;
    function render() {
      var on = !!live;
      document.body.classList.toggle("is-host-live", on);
      if (plate) plate.classList.toggle("is-chat", on);
      plateNews.classList.toggle("is-chat", on);
      box.hidden = !on;
      newsList.hidden = on;
      setText(label, on ? "Live chat · " + live.room : "Coming up");
      setText(nameBtn, "as " + myName());
      if (on) renderList(list);
      if (on !== wasOn) {
        wasOn = on;
        list._first = true;
        if (on) renderList(list);
        try { window.dispatchEvent(new Event("resize")); } catch (e) { /* old browsers */ }   // the radio re-fits the screen
      }
      changed();
    }
    function schedule() {
      clearTimeout(timer);
      if (!live) return;
      timer = setTimeout(poll, document.hidden ? (engine.isOn() ? 15000 : 30000) : 2000);
    }
    function poll() {
      if (busy) return;
      busy = true;
      fetch(base() + "/api/chat?after=" + lastId + "&t=" + Date.now(), { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (d) {
          if (!d.live) { set(null); return; }
          if (!live || d.live.room !== live.room) { start(d.live); return; }
          live = d.live;
          var added = false;
          (d.messages || []).forEach(function (m) { if (m.id > lastId) { msgs.push(m); lastId = m.id; added = true; } });
          if (msgs.length > 200) msgs = msgs.slice(-200);
          if (added) render();
        })
        .catch(function () { /* try again next time */ })
        .then(function () { busy = false; schedule(); });
    }
    function start(l) {
      live = l; msgs = []; lastId = 0;
      render();
      busy = false;
      poll();
    }
    // from /now-playing (and the chat feed itself): who's live, or null
    function set(l) {
      if (l && (!live || l.room !== live.room)) { start(l); return; }
      if (l) { live = l; return; }
      if (!live) return;
      live = null; msgs = []; lastId = 0;
      clearTimeout(timer);
      if (document.activeElement === textIn) textIn.blur();
      render();
    }
    function say(text, nameOverride) {
      var headers = { "Content-Type": "application/json" };
      if (auth()) headers.Authorization = auth();
      return fetch(base() + "/api/chat", {
        method: "POST", headers: headers, cache: "no-store",
        body: JSON.stringify({ name: nameOverride || myName(), text: text, d: deviceId() })
      }).catch(function () { throw new Error("Can't reach the radio. Check your connection."); })
        .then(function (r) {
          return r.json().catch(function () { return null; }).then(function (d) {
            if (!r.ok) throw new Error(d && d.detail || "Couldn't send that");
            clearTimeout(timer); busy = false; poll();
            return d;
          });
        });
    }
    function flash(text) {
      msgEl.textContent = text; msgEl.hidden = false;
      clearTimeout(flash.t); flash.t = setTimeout(function () { msgEl.hidden = true; }, 3500);
    }
    // the name: tap "as Listener 482" to change it, right there on the display
    nameBtn.addEventListener("click", function () {
      var inp = document.createElement("input");
      inp.className = "plate-chat-input plate-chat-rename"; inp.maxLength = 24; inp.dir = "auto";
      inp.value = myName(); inp.setAttribute("aria-label", "Your name in the chat"); inp.setAttribute("enterkeyhint", "done");
      nameBtn.hidden = true;
      form.insertBefore(inp, nameBtn);
      inp.focus(); inp.select();
      var done = false;
      function end() {
        if (done) return; done = true;
        var v = inp.value.replace(/\s+/g, " ").trim().slice(0, 24);
        store.set("raadio.chat-name", v);
        inp.remove(); nameBtn.hidden = false;
        setText(nameBtn, "as " + myName());
        textIn.focus();
      }
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); end(); } if (e.key === "Escape") { inp.value = myName(); end(); } });
      inp.addEventListener("blur", end);
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = textIn.value.replace(/\s+/g, " ").trim();
      if (!text) return;
      var send = $("chat-send");
      send.disabled = true; msgEl.hidden = true;
      say(text).then(function () { textIn.value = ""; })
        .catch(function (ex) { flash(ex.message); })
        .then(function () { send.disabled = false; });
    });
    // (typing on the display shouldn't swipe to the next song or tilt anything)
    ["pointerdown", "touchstart"].forEach(function (ev) { box.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: true }); });
    document.addEventListener("visibilitychange", function () { if (live && !document.hidden) { clearTimeout(timer); busy = false; poll(); } });
    return {
      set: set, say: say, poll: function () { clearTimeout(timer); busy = false; poll(); },
      state: function () { return live; }, messages: function () { return msgs.slice(); },
      onChange: function (fn) { listeners.push(fn); }, renderList: renderList
    };
  })();

  /* ---------------- Dialog helpers ---------------- */
  // A dialog given an origin (the button that opened it) grows out of that button into the
  // middle of the screen, fading in, and shrinks back into it, fading out, when it closes.
  // Every dialog opens and closes with motion: it grows out of what opened it (d._origin, or
  // else the button that was just pressed), or rises from the middle when there's neither.
  // Lite devices and reduced motion get a quick fade instead (cheap, and no movement).
  var lastPress = null;
  document.addEventListener("pointerdown", function (e) {
    lastPress = (e.target.closest && e.target.closest("button, [role=button], a, label")) || null;
  }, true);
  function popMotion(d) { return typeof d.animate === "function"; }
  function popQuiet() { return perf.reducedMotion || perf.isLite(); }
  function popFrames(d) {
    if (popQuiet()) return [{ opacity: 0 }, { opacity: 1 }];
    var src = d._origin || (lastPress && lastPress.isConnected && !d.contains(lastPress) ? lastPress : null);
    var o = src && src.getBoundingClientRect(), r = d.getBoundingClientRect();
    if (!o || !o.width) return [{ transform: "translateY(16px) scale(0.96)", opacity: 0 }, { transform: "none", opacity: 1 }];
    var dx = (o.left + o.width / 2) - (r.left + r.width / 2), dy = (o.top + o.height / 2) - (r.top + r.height / 2);
    var k = Math.max(0.08, Math.min(0.4, o.width / (r.width || 1)));
    return [{ transform: "translate(" + dx + "px," + dy + "px) scale(" + k + ")", opacity: 0 },
            { transform: "translate(" + dx * 0.2 + "px," + dy * 0.2 + "px) scale(0.9)", opacity: 1, offset: 0.6 },
            { transform: "none", opacity: 1 }];
  }
  function fadeBackdrop(d, on, ms) {
    try { d.animate({ opacity: on ? [0, 1] : [1, 0] }, { duration: ms, pseudoElement: "::backdrop", fill: "forwards" }); } catch (e) { /* older browsers */ }
  }
  function openDialog(d) {
    if (d._closing) { d._closing.cancel(); d._closing = null; }
    if (typeof d.showModal === "function") { if (!d.open) d.showModal(); }
    else d.setAttribute("open", "");
    if (popMotion(d)) {
      d.animate(popFrames(d), { duration: popQuiet() ? 160 : 380, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
      fadeBackdrop(d, true, popQuiet() ? 160 : 320);
    }
  }
  function closeDialog(d) {
    if (!d.open && !d.hasAttribute("open")) return;
    function shut() {
      d._closing = null;
      if (typeof d.close === "function") { if (d.open) d.close(); }
      else d.removeAttribute("open");
      if (d.getAnimations) d.getAnimations({ subtree: false }).forEach(function (a) { a.cancel(); });
    }
    if (!popMotion(d)) { shut(); return; }
    if (d._closing) return;
    var a = d.animate(popFrames(d).reverse(), { duration: popQuiet() ? 140 : 300, easing: "cubic-bezier(0.5, 0, 0.75, 0)", fill: "forwards" });
    fadeBackdrop(d, false, popQuiet() ? 140 : 280);
    d._closing = a;
    a.onfinish = shut;
  }
  Array.prototype.forEach.call(document.querySelectorAll("dialog"), function (d) {
    // Esc: close the same smooth way
    d.addEventListener("cancel", function (e) { if (popMotion(d)) { e.preventDefault(); closeDialog(d); } });
    d.addEventListener("click", function (e) {
      if (e.target.closest("[data-close]")) { closeDialog(d); return; }
      if (e.target !== d || d.hasAttribute("data-sticky")) return;
      var r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog(d);
    });
  });

  /* ---------------- Auth + flip ---------------- */
  var flipEl = $("flip");
  var front = $("player"), back = $("studio");
  var authBtn = $("auth-btn"), authIcon = $("auth-icon");
  var session = store.get("raadio.session", null);
  var flipped = false, turning = false;

  function updateAuthButton() {
    authIcon.setAttribute("href", session ? "#i-user" : "#i-login");
    // its scratches and grime follow the icon's shape
    Array.prototype.forEach.call(authBtn.querySelectorAll(".k-wear"), function (u) { u.setAttribute("href", session ? "#i-user" : "#i-login"); });
    authBtn.setAttribute("aria-label", session ? "Open my studio" : "Log in");
    setText($("greeting"), session ? "Signed in as " + session.user : "");
    if (typeof studioChrome !== "undefined") studioChrome.refresh();
    guideRefresh();
  }

  function setInert(el, on) {
    if (on) { el.setAttribute("inert", ""); el.setAttribute("aria-hidden", "true"); }
    else { el.removeAttribute("inert"); el.removeAttribute("aria-hidden"); }
  }

  // 3D flip in two halves. The card grows (or shrinks) at the halfway point, while it
  // is edge-on and invisible, so nothing is re-laid out during the animation itself;
  // the face coming in is painted at that moment too, hidden by the same edge.
  // Background animations (3D backdrop, waveform, floating) pause during the turn.
  var wrapEl = document.querySelector(".float-wrap");
  var HALF_OUT = 300, HALF_IN = 400;
  var EASE_IN = "cubic-bezier(0.5, 0, 0.75, 0)", EASE_OUT = "cubic-bezier(0.25, 1, 0.5, 1)";
  function rot(deg) { return "perspective(1600px) rotateY(" + deg + "deg)"; }

  // Safari keeps an animated layer drawn at the size it had while the card turned (edge-on,
  // a sliver), so after a turn or two the plate stayed blurry for minutes. So for the whole
  // turn the card isn't animated at all: it's held still where its float had got to, and
  // once the turn is over (and its glass has been dropped for a frame) the float starts
  // again from that same point, on a layer Safari draws afresh at full size.
  var floatAt = null;
  function holdFloat() {
    var anim = wrapEl.getAnimations ? wrapEl.getAnimations()[0] : null;
    floatAt = anim ? anim.currentTime : null;
    wrapEl.style.transform = getComputedStyle(wrapEl).transform;
    wrapEl.style.animation = "none";
    wrapEl.style.willChange = "auto";
  }
  // The radio side's drawings with masks and texture filters (the brass name plate above
  // all) are drawn by Safari into images at the size they have on screen, which mid-turn is
  // a sliver, and it kept reusing those images afterwards (the plate stayed blurry for
  // minutes). After a turn back the plate's drawing is swapped for a fresh copy, its shine
  // kept in step, and every other mask or filter is set again, so all of it is drawn anew.
  function redrawRadioSide() {
    var face = document.querySelector(".face--front");
    if (!face) return;
    var art = face.querySelector(".nameplate svg");
    if (art) {
      var was = art.querySelector(".np-shine"), anim = was && was.getAnimations ? was.getAnimations()[0] : null;
      var at = anim ? anim.currentTime : null;
      var fresh = art.cloneNode(true);
      art.replaceWith(fresh);
      if (at != null) fresh.querySelectorAll(".np-shine").forEach(function (el) {
        (el.getAnimations ? el.getAnimations() : []).forEach(function (a) { a.currentTime = at; });
      });
    }
    face.querySelectorAll("[mask], [filter]").forEach(function (el) {
      if (el.closest(".nameplate")) return;
      ["mask", "filter"].forEach(function (name) {
        var v = el.getAttribute(name);
        if (v) { el.removeAttribute(name); el.setAttribute(name, v); }
      });
    });
  }
  // While turning, the studio's radio button isn't pinned (sticky: Safari drew the pinned
  // layer mirrored, mid-turn) but held where the pin had put it, so it doesn't move or hide
  function holdRadio() {
    var r = $("back-btn");
    if (!r) return;
    r.style.position = "sticky";
    var stuck = r.offsetTop;
    r.style.position = "relative"; r.style.top = "0px";
    var free = r.offsetTop;
    r.style.position = r.style.top = "";
    $("studio").style.setProperty("--pin", (stuck - free) + "px");   // (فا beside it is pinned the same way)
  }
  function releaseFloat() {
    if (!flipped) redrawRadioSide();
    flipEl.classList.add("is-repainting");
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        flipEl.classList.remove("is-repainting");
        if (turning) return;                 // (a new turn started: it holds the float itself)
        wrapEl.style.animation = wrapEl.style.willChange = wrapEl.style.transform = "";
        var anim = wrapEl.getAnimations ? wrapEl.getAnimations()[0] : null;
        if (anim && floatAt != null) anim.currentTime = floatAt;
      });
    });
  }

  function flip(toBack) {
    if (toBack === flipped || turning) return;
    if (toBack && typeof notesPanel !== "undefined") notesPanel.start();
    if (toBack && typeof liveStudio !== "undefined") liveStudio.opened();
    // birds out on the radio side fly off: the studio card is bigger and they'd stand on it
    if (toBack && typeof flamingos !== "undefined" && flamingos.away) flamingos.away();
    var animated = !perf.reducedMotion && typeof front.animate === "function";
    if (animated) sfx.flip(HALF_OUT + HALF_IN);
    turning = true;
    flipped = toBack;
    log.show(toBack);
    document.body.classList.add("is-turning");
    holdFloat();
    flipEl.classList.add("is-switching");
    if (toBack) {
      back.scrollTop = 0;
      // Fix the current height: the grown size is worked out from it
      flipEl.style.setProperty("--front-h", front.offsetHeight + "px");
      flipEl.style.height = front.offsetHeight + "px";
    } else {
      curator.closed();
    }
    holdRadio();
    var out = toBack ? front : back, inn = toBack ? back : front;
    // Radio -> studio turns one way (angles go down), studio -> radio the other way
    var dir = toBack ? -1 : 1;

    function middle() {
      // Swap faces and resize in one go, while edge-on
      flipEl.classList.toggle("is-flipped", toBack);
      wave.setShown(!toBack);
      glass.setShown(!toBack);
      wrapEl.classList.toggle("is-grown", toBack);
      flipEl.classList.toggle("is-grown", toBack);
      setInert(front, toBack);
      setInert(back, !toBack);
      var target = toBack ? $("back-btn") : authBtn;
      try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
    }
    function finish() {
      if (!toBack) flipEl.style.height = "";
      flipEl.classList.remove("is-switching");
      document.body.classList.remove("is-turning");
      turning = false;
      curator.settled();
      if (toBack) studio.opened(); else refit();      // (the screen may have changed size meanwhile)
      releaseFloat();
    }
    if (!animated) { middle(); finish(); return; }

    // If a browser never reports the end of an animation, finish anyway: a flip that
    // never ends would leave the page "turning" (paused animations, buttons ignored)
    var halfDone = false, ended = false;
    function end() { if (ended) return; ended = true; inn.style.transform = ""; finish(); }
    setTimeout(function () {
      if (!halfDone) { halfDone = true; try { a1.cancel(); } catch (e) { /* ignore */ } middle(); }
      end();
    }, HALF_OUT + HALF_IN + 400);

    var a1 = out.animate([{ transform: rot(0) }, { transform: rot(dir * 90) }],
                         { duration: HALF_OUT, easing: EASE_IN, fill: "forwards" });
    a1.onfinish = function () {
      if (halfDone) return;
      halfDone = true;
      // Hold the incoming face edge-on (inline style) until its animation runs, so
      // there's never a frame where it shows flat
      inn.style.transform = rot(-dir * 90);
      middle();
      a1.cancel();
      var a2 = inn.animate([{ transform: rot(-dir * 90) }, { transform: rot(0) }],
                           { duration: HALF_IN, easing: EASE_OUT });
      a2.onfinish = end;
    };
  }

  // Get the studio ready as soon as the button looks about to be used
  ["pointerenter", "pointerdown", "focus"].forEach(function (ev) {
    authBtn.addEventListener(ev, function () { if (session) curator.prewarm(); });
  });

  authBtn.addEventListener("click", function () {
    if (session) { flip(true); return; }
    $("login-error").hidden = true;
    $("login-dialog")._origin = authBtn;          // grows out of the login button
    openDialog($("login-dialog"));
    setTimeout(function () { $("username").focus(); }, 30);
  });
  $("back-btn").addEventListener("click", function () { flip(false); });

  function signedOut(message) {
    session = null;
    store.del("raadio.session");
    updateAuthButton();
    schedules.clear();
    curator.refreshRole();
    if (flipped) flip(false);
    if (message) log.add("warn", message);
  }
  // Any 401 from the server (expired login, password changed, user removed)
  api.onAuthLost(function () { signedOut("Signed out, please log in again"); });

  // Show / hide the password. Back to hidden whenever the login window closes.
  var pwField = $("password"), pwToggle = $("pw-toggle");
  function showPassword(on) {
    pwField.type = on ? "text" : "password";
    pwToggle.setAttribute("aria-pressed", on ? "true" : "false");
    pwToggle.setAttribute("aria-label", on ? "Hide password" : "Show password");
    $("pw-icon").setAttribute("href", on ? "#i-eye-off" : "#i-eye");
  }
  pwToggle.addEventListener("pointerdown", function (e) { e.preventDefault(); });   // keep the keyboard up
  pwToggle.addEventListener("click", function () {
    var end = pwField.value.length;
    showPassword(pwField.type === "password");
    try { pwField.focus({ preventScroll: true }); pwField.setSelectionRange(end, end); } catch (e) { /* ignore */ }
  });
  $("login-dialog").addEventListener("close", function () { showPassword(false); });

  // (the note that any name and password work: only true with the demo login)
  document.querySelector("#login-form .demo-note").hidden = !CONFIG.DEMO_LOGIN;
  $("login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $("login-submit"), err = $("login-error");
    var user = $("username").value.trim(), pass = $("password").value;
    if (!user || !pass) {
      setText(err, user ? "Enter your password" : "Enter your username");
      err.hidden = false;
      return;
    }
    btn.disabled = true;
    setText(btn, "Logging in…");
    err.hidden = true;
    (CONFIG.DEMO_LOGIN ? Promise.resolve({ user: user, role: "member", token: "", demo: true })
      : api.post("/api/login", { username: user, password: pass })).then(function (s) {
      session = { user: s.user, role: s.role || "member", token: s.token, at: Date.now() };
      if (s.demo) session.demo = true;
      store.set("raadio.session", session);
      $("password").value = "";
      updateAuthButton();
      closeDialog($("login-dialog"));
      log.add("ok", "Signed in as " + s.user);
      schedules.load().catch(function (ex) { log.add("error", ex.message); });
      curator.refreshRole();
      curator.prewarm();
      flip(true);
    }).catch(function (ex) {
      setText(err, ex.message || "Login failed");
      err.hidden = false;
    }).then(function () {
      btn.disabled = false;
      setText(btn, "Log in");
    });
  });

  $("logout-btn").addEventListener("click", function () {
    if (!(session && session.demo)) api.post("/api/logout").catch(function () { /* signed out locally either way */ });
    signedOut("");
  });

