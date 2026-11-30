  /* ---------------- Studio: the flamingos' notes ----------------
     Every note still waiting (two hours, or one when the sky is full): edit it, remove it, send it flying now, or add one.
     And the list of words a note can't contain (English, Finglish, Farsi). */
  // Where the notes are managed: a curator has them at the bottom of the "Flamingo notes"
  // tile among the numbers (open the tile to see them); other hosts, who don't see the
  // numbers, keep them in the studio as before
  function placeNotes() {
    var p = $("notes-panel"), tileSpot = $("an-notes"), home = $("notes-home");
    if (!p || !tileSpot || !home) return;
    var inTile = !!(session && session.role === "curator");
    var into = inTile ? tileSpot : home;
    if (p.parentNode !== into) into.appendChild(p);
    p.classList.toggle("is-in-tile", inTile);
  }
  var notesPanel = (function () {
    var root = $("notes-panel");
    if (!root) return { load: function () {} };
    var list = $("notes-list"), words = $("words-list"), timer = 0;
    function ago(sec) { var m = Math.max(0, Math.round(sec / 60)); return m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : m + " min"; }
    function render(d) {
      var frag = document.createDocumentFragment(), now = Date.now() / 1000;
      if (!d.items.length) {
        var e = document.createElement("li"); e.className = "queue-empty"; e.textContent = "No notes right now. Catch a flamingo while listening to leave one.";
        frag.appendChild(e);
      }
      d.items.forEach(function (n) {
        var li = document.createElement("li");
        li.className = "queue-item note-item" + (n.flagged ? " is-flagged" : "");
        var body = document.createElement("div"); body.className = "queue-body";
        var name = document.createElement("button"); name.type = "button"; name.className = "queue-name"; name.textContent = n.text; name.dir = "auto";
        name.title = "Change it";
        var meta = document.createElement("span"); meta.className = "queue-meta";
        meta.textContent = (n.source === "listener" ? "From a listener" : "Added by " + n.source) + " · gone in " + ago(n.expires - now) + (n.flagged ? " · has a blocked word" : "");
        body.appendChild(name); body.appendChild(meta);
        var fly = document.createElement("button"); fly.type = "button"; fly.className = "queue-edit"; fly.setAttribute("aria-label", "Fly it now"); fly.title = "Fly it now";
        fly.innerHTML = '<svg class="icon icon--sm"><use href="#i-send"/></svg>';
        var del = document.createElement("button"); del.type = "button"; del.className = "queue-del"; del.setAttribute("aria-label", "Remove"); del.title = "Remove";
        del.innerHTML = '<svg class="icon icon--sm"><use href="#i-trash"/></svg>';
        name.addEventListener("click", function () {
          var inp = document.createElement("input"); inp.className = "queue-rename"; inp.value = n.text; inp.maxLength = 55; inp.dir = "auto";
          body.replaceChild(inp, name); inp.focus(); inp.select();
          function done(save) {
            if (!inp.isConnected) return;
            var v = inp.value.trim();
            if (save && v && v !== n.text) api.patch("/api/notes/" + n.id, { text: v }).then(load).catch(function (ex) { log.add("error", ex.message); load(); });
            else load();
          }
          inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter") done(true); if (ev.key === "Escape") done(false); });
          inp.addEventListener("blur", function () { done(true); });
        });
        fly.addEventListener("click", function () { api.post("/api/notes/fly/" + n.id).then(function () { log.add("ok", "Flamingo on its way with “" + n.text + "”"); }).catch(function (ex) { log.add("error", ex.message); }); });
        del.addEventListener("click", function () {
          if (!del.classList.contains("confirm")) { del.classList.add("confirm"); setTimeout(function () { del.classList.remove("confirm"); }, 2500); return; }
          api.del("/api/notes/" + n.id).then(load).catch(function (ex) { log.add("error", ex.message); });
        });
        li.appendChild(body); li.appendChild(fly); li.appendChild(del);
        frag.appendChild(li);
      });
      list.replaceChildren(frag);
      var wf = document.createDocumentFragment();
      d.words.forEach(function (w) {
        var chip = document.createElement("button"); chip.type = "button"; chip.className = "word-chip"; chip.dir = "auto";
        chip.innerHTML = "<span></span><svg class='icon'><use href='#i-close'/></svg>"; chip.firstChild.textContent = w;
        chip.setAttribute("aria-label", "Allow " + w + " again");
        chip.addEventListener("click", function () { api.del("/api/blocked-words/" + encodeURIComponent(w)).then(load).catch(function (ex) { log.add("error", ex.message); }); });
        wf.appendChild(chip);
      });
      words.replaceChildren(wf);
      setText($("words-count"), d.words.length + (d.words.length === 1 ? " word" : " words"));
    }
    function load() {
      if (!session) return Promise.resolve();
      return api.get("/api/notes").then(render).catch(function (ex) { log.add("error", "Notes: " + ex.message); });
    }
    $("note-add").addEventListener("submit", function (e) {
      e.preventDefault();
      var inp = $("note-new"), v = inp.value.trim();
      if (!v) return;
      api.post("/api/notes", { text: v }).then(function () { inp.value = ""; load(); }).catch(function (ex) { log.add("error", ex.message); });
    });
    $("word-add").addEventListener("submit", function (e) {
      e.preventDefault();
      var inp = $("word-new"), v = inp.value.trim();
      if (!v) return;
      api.post("/api/blocked-words", { word: v }).then(function () { inp.value = ""; load(); }).catch(function (ex) { log.add("error", ex.message); });
    });
    function start() { load(); clearInterval(timer); timer = setInterval(function () { if (flipped && !document.hidden) load(); }, 30000); }
    return { load: load, start: start };
  })();

