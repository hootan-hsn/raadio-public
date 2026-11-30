  /* ---------------- Studio ----------------
     Two actions (Record, Upload). Either one opens the scheduling flow straight away:
       record -> when (calendar + tuner wheels) -> repeat days -> keep a copy? -> done
       upload ->  when -> repeat days -> done
     The file uploads in the background while the time is picked. The local copy is
     dropped when the flow ends; the server deletes its copy after the last airing. */
  var studio = (function () {
    var fileInput = $("audio-upload");
    var queueList = $("queue-list");
    var dlg = $("flow");
    var steps = Array.prototype.slice.call(dlg.querySelectorAll(".step"));
    var TITLES = { record: "Recording", when: "When should it air?", repeat: "Play it again?", keep: "Keep a copy?", done: "All set" };
    var EDIT_TITLES = { when: "Change the air time", repeat: "Play it again?", done: "Saved" };
    var reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    var hour12 = (function () {
      try {
        var o = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions();
        return o.hourCycle ? (o.hourCycle === "h11" || o.hourCycle === "h12") : !!o.hour12;
      } catch (e) { return false; }
    })();
    var flow = null;

    function pad(n) { return String(n).padStart(2, "0"); }
    // Names on the schedule are at most 60 characters: longer file names are cut
    function shortName(s) {
      s = String(s || "").replace(/\s+/g, " ").trim();
      return s.length > 60 ? s.slice(0, 60).replace(/[\s\-_.,;:(]+$/, "") : s;
    }
    function dayStart(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
    function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
    function sameDay(a, b) { return a.toDateString() === b.toDateString(); }
    function fmtWhen(d) { return fmt(d, { weekday: "long", month: "long", day: "numeric" }) + " at " + fmtClock(d); }

    /* ---- Scheduled list ---- */
    function renderQueue() {
      var items = schedules.all().filter(function (it) { return it.nextAir; })
        .sort(function (a, b) { return a.nextAir < b.nextAir ? -1 : 1; });
      var frag = document.createDocumentFragment();
      if (!items.length) {
        var empty = document.createElement("li");
        empty.className = "queue-empty";
        empty.textContent = "Nothing scheduled. Record or upload something to put it on air.";
        frag.appendChild(empty);
      }
      items.forEach(function (it) {
        var li = document.createElement("li");
        li.className = "queue-item";
        li.dataset.id = it.id;
        var at = new Date(it.nextAir);
        var time = document.createElement("time");
        time.className = "queue-time";
        time.dateTime = it.nextAir;
        time.textContent = fmtSoon(at);
        time.title = fmtFull(at);
        var body = document.createElement("div");
        body.className = "queue-body";
        var name = document.createElement("button");      // tap the name to rename it
        name.type = "button";
        name.className = "queue-name";
        name.textContent = it.name;
        name.title = "Rename";
        name.setAttribute("aria-label", it.name + ", tap to rename");
        var meta = document.createElement("span");
        meta.className = "queue-meta";
        var left = it.remaining || 1;
        meta.appendChild(time);
        meta.appendChild(document.createTextNode(
          (left > 1 ? ", then " + (left - 1) + " more" : "") + (it.createdBy ? " · " + it.createdBy : "")));
        body.appendChild(name); body.appendChild(meta);
        // notes for the other hosts ("bring the jingle", "guest at 9"): anyone can add one
        var notes = it.notes || [];
        var nb = document.createElement("button");
        nb.type = "button";
        nb.className = "queue-notes-btn" + (openNotes[it.id] ? " is-open" : "");
        nb.setAttribute("aria-expanded", openNotes[it.id] ? "true" : "false");
        nb.textContent = notes.length ? notes.length + (notes.length === 1 ? " note" : " notes") : "Add a note";
        body.appendChild(nb);
        var del = document.createElement("button");
        del.type = "button";
        del.className = "queue-del";
        del.setAttribute("aria-label", "Delete " + it.name);
        del.innerHTML = '<svg class="icon icon--sm"><use href="#i-trash"/></svg>';
        var edit = document.createElement("button");
        edit.type = "button";
        edit.className = "queue-edit";
        edit.setAttribute("aria-label", "Edit " + it.name);
        edit.innerHTML = '<svg class="icon icon--sm"><use href="#i-edit"/></svg>';
        li.appendChild(body); li.appendChild(edit); li.appendChild(del);
        if (openNotes[it.id]) li.appendChild(notesBox(it));
        frag.appendChild(li);
      });
      queueList.replaceChildren(frag);
    }
    var openNotes = {};
    function notesBox(it) {
      var box = document.createElement("div");
      box.className = "queue-notes";
      var ul = document.createElement("ul");
      ul.className = "qn-list";
      (it.notes || []).forEach(function (n) {
        var li = document.createElement("li");
        li.dataset.note = n.id;
        var who = document.createElement("b"); who.textContent = n.author;
        var t = document.createElement("span"); t.className = "qn-text"; t.textContent = n.text; t.dir = "auto";
        li.appendChild(who); li.appendChild(t);
        var mine = session && (session.user || "").toLowerCase() === (n.author || "").toLowerCase();
        if (mine || (session && session.role === "curator")) {
          var x = document.createElement("button");
          x.type = "button"; x.className = "qn-del"; x.setAttribute("aria-label", "Remove this note");
          x.innerHTML = '<svg class="icon icon--sm"><use href="#i-close"/></svg>';
          li.appendChild(x);
        }
        ul.appendChild(li);
      });
      box.appendChild(ul);
      var f = document.createElement("form");
      f.className = "qn-add";
      var inp = document.createElement("input");
      inp.className = "input"; inp.maxLength = 300; inp.dir = "auto";
      inp.placeholder = "A note for the other hosts"; inp.setAttribute("aria-label", "Note on " + it.name);
      var b = document.createElement("button");
      b.type = "submit"; b.className = "neu-btn notes-btn"; b.textContent = "Add";
      f.appendChild(inp); f.appendChild(b);
      box.appendChild(f);
      return box;
    }
    queueList.addEventListener("submit", function (e) {
      var f = e.target.closest(".qn-add");
      if (!f) return;
      e.preventDefault();
      var id = f.closest(".queue-item").dataset.id, inp = f.querySelector("input"), text = inp.value.trim();
      if (!text) return;
      f.querySelector("button").disabled = true;
      api.post("/api/schedule/" + encodeURIComponent(id) + "/notes", { text: text }).then(function (it) {
        openNotes[id] = true;
        schedules.put(it);
        setTimeout(function () { var again = queueList.querySelector('.queue-item[data-id="' + id + '"] .qn-add input'); if (again) again.focus(); }, 0);
      }).catch(function (ex) { log.add("error", ex.message); f.querySelector("button").disabled = false; });
    });
    schedules.onChange(renderQueue);

    queueList.addEventListener("click", function (e) {
      var nt = e.target.closest(".queue-notes-btn");
      if (nt) {
        var nid = nt.closest(".queue-item").dataset.id;
        openNotes[nid] = !openNotes[nid];
        renderQueue();
        if (openNotes[nid]) { var fi = queueList.querySelector('.queue-item[data-id="' + nid + '"] .qn-add input'); if (fi) fi.focus(); }
        return;
      }
      var qd = e.target.closest(".qn-del");
      if (qd) {
        var sid = qd.closest(".queue-item").dataset.id;
        qd.disabled = true;
        api.del("/api/schedule/" + encodeURIComponent(sid) + "/notes/" + qd.closest("li").dataset.note)
          .then(function (it) { schedules.put(it); })
          .catch(function (ex) { qd.disabled = false; log.add("error", ex.message); });
        return;
      }
      var nameBtn = e.target.closest(".queue-name");
      if (nameBtn) { startRename(nameBtn); return; }
      var edit = e.target.closest(".queue-edit");
      if (edit) { openEdit(schedules.get(edit.closest(".queue-item").dataset.id)); return; }
      var del = e.target.closest(".queue-del");
      if (!del) return;
      var id = del.closest(".queue-item").dataset.id;
      if (!del.classList.contains("confirm")) {          // first tap arms, second deletes
        del.classList.add("confirm");
        del.setAttribute("aria-label", "Tap again to delete");
        setTimeout(function () { del.classList.remove("confirm"); }, 2500);
        return;
      }
      del.disabled = true;
      schedules.remove(id).then(function () {
        log.add("ok", "Removed from the schedule");
      }).catch(function (ex) {
        del.disabled = false;
        log.add("error", ex.message || "Couldn't delete");
      });
    });

    /* ---- Flow plumbing ---- */
    function showStep(name) {
      steps.forEach(function (s) { s.hidden = s.dataset.step !== name; });
      setText($("flow-title"), (flow && flow.kind === "edit" && EDIT_TITLES[name]) || TITLES[name]);
      $("flow-close").hidden = name === "done";
      flow.step = name;
    }

    // Rename inline: Enter or leaving the field saves, Esc puts the old name back
    function startRename(btn) {
      var li = btn.closest(".queue-item");
      var it = schedules.get(li.dataset.id);
      if (!it) return;
      var input = document.createElement("input");
      input.className = "queue-rename";
      input.value = it.name;
      input.maxLength = 60;
      input.setAttribute("aria-label", "New name for " + it.name);
      input.setAttribute("enterkeyhint", "done");
      btn.replaceWith(input);
      input.focus();
      input.select();
      var done = false;
      function end(save) {
        if (done) return;
        done = true;
        var value = input.value.replace(/\s+/g, " ").trim();
        if (!save || value === it.name) { renderQueue(); return; }
        if (value.length < 2) { log.add("error", "Name needs at least 2 characters"); renderQueue(); return; }
        input.disabled = true;
        schedules.update(it.id, { name: value }).then(function (upd) {
          log.add("ok", upd.name === value ? "Renamed to “" + upd.name + "”" : "Renamed to “" + upd.name + "” (name was taken)");
        }).catch(function (ex) {
          log.add("error", ex.message || "Couldn't rename");
          renderQueue();
        });
      }
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); end(true); }
        else if (e.key === "Escape") { e.preventDefault(); end(false); }
      });
      input.addEventListener("blur", function () { end(true); });
    }

    // Edit = the same when/repeat steps, pre-filled, saved with PATCH
    function openEdit(it) {
      if (!it || !it.nextAir) return;
      var next = new Date(it.nextAir);
      var base = dayStart(next).getTime();
      var offsets = [];
      (it.airTimes || []).forEach(function (s) {
        var d = new Date(s);
        if (d < next) return;                                   // already aired
        var k = Math.round((dayStart(d).getTime() - base) / 864e5);
        if (k >= 0 && k <= 6 && offsets.indexOf(k) === -1) offsets.push(k);
      });
      if (offsets.indexOf(0) === -1) offsets.unshift(0);
      openFlow("edit");
      flow.id = it.id;
      flow.name = it.name;
      flow.at = next;
      flow.offsets = offsets.sort(function (a, b) { return a - b; });
      $("flow-file").hidden = false;
      setText($("flow-file-name"), it.name);
      setText($("flow-file-state"), "Editing");
      $("flow-file-state").classList.remove("is-error");
      $("flow-bar").style.transform = "scaleX(1)";
      goWhen();
    }

    function openFlow(kind) {
      flow = { kind: kind, offsets: [0], ctl: {}, pct: 0, media: null, scheduled: false };
      $("flow-file").hidden = true;
      openDialog(dlg);
    }

    function paintFile() {
      if (!flow || !flow.name) return;
      $("flow-file").hidden = false;
      setText($("flow-file-name"), flow.name);
      var state = $("flow-file-state");
      state.classList.toggle("is-error", !!flow.uploadError);
      if (flow.uploadError) setText(state, "Upload failed");
      else if (flow.media) setText(state, "Uploaded");
      else setText(state, "Uploading " + Math.round(flow.pct * 100) + "%");
      $("flow-bar").style.transform = "scaleX(" + (flow.media ? 1 : flow.pct).toFixed(3) + ")";
    }

    function startUpload() {
      var f = flow;
      f.uploadError = null;
      f.upload = api.upload(f.blob, f.name, f.kind, function (p) { f.pct = p; if (flow === f) paintFile(); }, f.ctl)
        .then(function (media) { f.media = media; if (flow === f) paintFile(); return media; });
      f.upload.catch(function (ex) {
        if (ex.cancelled) return;
        f.uploadError = ex;
        if (flow === f) { paintFile(); log.add("error", ex.message || "Upload failed"); }
      });
      paintFile();
    }

    // Closing the dialog any way (x, Esc, auto-close) ends the flow and drops the local copy
    dlg.addEventListener("close", function () {
      var f = flow;
      flow = null;
      if (!f) return;
      stopRecording(true);
      if (!f.scheduled) {
        // Still sending: stop the upload. Fully sent: the server is saving it, so wait and delete it.
        if (f.ctl.abort && f.pct < 1) f.ctl.abort();
        // If the upload already reached the server (or finishes despite the abort), delete it
        if (f.upload) {
          f.upload.then(function (media) {
            return api.del("/api/media/" + encodeURIComponent(media.id));
          }).catch(function () { /* cancelled in time, or the server tidies up within a day */ });
        }
      }
      if (f.url) URL.revokeObjectURL(f.url);
      f.blob = null;
    });
    dlg.addEventListener("cancel", function (e) { if (flow && flow.step === "done") e.preventDefault(); });
    $("flow-close").addEventListener("click", function () { closeDialog(dlg); });

    /* ---- Record ---- */
    var rec = null, recStream = null, recChunks = [], recStart = 0, recTimer = 0;
    var canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
    if (!canRecord) { $("record-btn").disabled = true; setText($("record-sub"), "Not supported in this browser"); }

    function pickMime() {
      var types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      for (var i = 0; i < types.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(types[i])) return types[i];
      return "";
    }
    function extFor(type) { return /mp4/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : "webm"; }

    function stopRecording(discard) {
      clearInterval(recTimer);
      if (rec && rec.state !== "inactive") {
        if (discard) rec.onstop = null;
        try { rec.stop(); } catch (e) { /* already stopped */ }
      }
      if (recStream) recStream.getTracks().forEach(function (t) { t.stop(); });   // microphone off
      recStream = null;
      if (discard) rec = null;
    }

    $("record-btn").addEventListener("click", function () {
      var btn = this;
      btn.classList.add("is-busy");
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (stream) {
        btn.classList.remove("is-busy");
        openFlow("recording");
        showStep("record");
        recStream = stream;
        var mime = pickMime();
        rec = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 96000 }) : new MediaRecorder(stream);
        recChunks = [];
        rec.ondataavailable = function (e) { if (e.data && e.data.size) recChunks.push(e.data); };
        rec.onstop = function () {
          if (!flow) return;
          var type = rec.mimeType || "audio/webm";
          flow.blob = new Blob(recChunks, { type: type });
          flow.ext = extFor(type);
          // Shown to listeners in "Coming up", so no clock time here (the air time sits next to it)
          flow.name = session && session.user ? "Recording by " + session.user : "Studio recording";
          flow.recordedAt = new Date();
          rec = null;
          startUpload();
          goWhen();                               // straight on, no extra confirm
        };
        rec.start(1000);
        recStart = Date.now();
        setText($("rec-clock"), "00:00");
        recTimer = setInterval(function () {
          var s = Math.floor((Date.now() - recStart) / 1000);
          setText($("rec-clock"), pad(Math.floor(s / 60)) + ":" + pad(s % 60));
          if (Date.now() - recStart >= CONFIG.RECORD_MAX_MS) $("rec-stop").click();
        }, 250);
        setTimeout(function () { $("rec-stop").focus(); }, 30);
      }).catch(function () {
        btn.classList.remove("is-busy");
        log.add("error", "Microphone access was blocked");
      });
    });
    $("rec-stop").addEventListener("click", function () { stopRecording(false); });

    /* ---- Upload ---- */
    $("upload-btn").addEventListener("click", function () { fileInput.click(); });
    fileInput.addEventListener("change", function () {
      var file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      if (!/^audio\//.test(file.type) && !/\.(mp3|m4a|aac|ogg|opus|wav|flac|webm)$/i.test(file.name)) {
        log.add("error", "That file isn't audio"); return;
      }
      if (file.size > CONFIG.UPLOAD_MAX_MB * 1048576) {
        log.add("error", "File is over " + CONFIG.UPLOAD_MAX_MB + " MB"); return;
      }
      openFlow("upload");
      flow.blob = file;
      flow.name = shortName(file.name.replace(/\.[a-z0-9]+$/i, ""));
      startUpload();
      goWhen();
    });

    /* ---- When: calendar + tuner ---- */
    var view = null;                               // first day of the month on screen

    function Wheel(values, label, cls, onChange) {
      var el = document.createElement("div");
      el.className = "wheel" + (cls ? " " + cls : "");
      el.tabIndex = 0;
      el.setAttribute("role", "spinbutton");
      el.setAttribute("aria-label", label);
      el.setAttribute("aria-valuemin", "0");
      el.setAttribute("aria-valuemax", String(values.length - 1));
      var list = document.createElement("div");
      list.className = "wheel-list";
      values.forEach(function (v, i) {
        var d = document.createElement("div");
        d.className = "wheel-item";
        d.textContent = v.t;
        d.dataset.i = i;
        list.appendChild(d);
      });
      el.appendChild(list);
      var items = list.children, idx = -1, settle = 0;
      function row() { return items[0] ? items[0].offsetHeight || 36 : 36; }
      function mark(i) {
        if (i === idx) return;
        if (items[idx]) items[idx].classList.remove("on");
        idx = i;
        items[i].classList.add("on");
        el.setAttribute("aria-valuenow", String(i));
        el.setAttribute("aria-valuetext", values[i].t);
      }
      function set(i, smooth) {
        i = clamp(i, 0, values.length - 1);
        el.scrollTo({ top: i * row(), behavior: smooth && !reducedMotion ? "smooth" : "auto" });
        mark(i);
        onChange(values[i].v);
      }
      el.addEventListener("scroll", function () {
        var i = clamp(Math.round(el.scrollTop / row()), 0, values.length - 1);
        if (i !== idx) {
          mark(i);
          if (navigator.vibrate) { try { navigator.vibrate(4); } catch (e) { /* no haptics */ } }
        }
        clearTimeout(settle);
        settle = setTimeout(function () { onChange(values[idx].v); }, 80);
      }, { passive: true });
      el.addEventListener("click", function (e) {
        var it = e.target.closest(".wheel-item");
        if (it) set(+it.dataset.i, true);
      });
      el.addEventListener("keydown", function (e) {
        var d = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 }[e.key];
        if (e.key === "Home") d = -idx;
        if (e.key === "End") d = values.length - 1 - idx;
        if (d === undefined) return;
        e.preventDefault();
        set(idx + d, true);
      });
      return {
        el: el,
        setValue: function (v) {
          for (var i = 0; i < values.length; i++) if (values[i].v === v) { set(i, false); return; }
        }
      };
    }

    var tuner = null;
    function buildTuner() {
      var box = $("tuner");
      var hours = [], minutes = [];
      for (var h = 0; h < (hour12 ? 12 : 24); h++) hours.push({ v: h, t: hour12 ? String(h === 0 ? 12 : h) : pad(h) });
      for (var m = 0; m < 60; m++) minutes.push({ v: m, t: pad(m) });
      var ampm = hour12 ? [{ v: 0, t: fmt(new Date(2024, 0, 1, 9), { hour: "numeric", hour12: true }).replace(/[\d\s ]/g, "") || "AM" },
                           { v: 1, t: fmt(new Date(2024, 0, 1, 21), { hour: "numeric", hour12: true }).replace(/[\d\s ]/g, "") || "PM" }] : null;
      tuner = {
        h: Wheel(hours, "Hour", "", function (v) { tuner.hv = v; whenChanged(); }),
        m: Wheel(minutes, "Minute", "", function (v) { tuner.mv = v; whenChanged(); }),
        p: ampm ? Wheel(ampm, "AM or PM", "wheel--ampm", function (v) { tuner.pv = v; whenChanged(); }) : null,
        hv: 0, mv: 0, pv: 0
      };
      box.appendChild(tuner.h.el);
      var sep = document.createElement("span");
      sep.className = "tuner-sep";
      sep.textContent = ":";
      sep.setAttribute("aria-hidden", "true");
      box.appendChild(sep);
      box.appendChild(tuner.m.el);
      if (tuner.p) box.appendChild(tuner.p.el);
    }

    function chosenDate() {
      var h = hour12 ? tuner.hv + 12 * tuner.pv : tuner.hv;
      var d = new Date(flow.date);
      d.setHours(h, tuner.mv, 0, 0);
      return d;
    }

    function whenChanged() {
      if (!flow || flow.step !== "when" || flow.settingUp) return;
      var d = chosenDate();
      setText($("when-summary"), fmtWhen(d));
      var past = d.getTime() < Date.now() + 30000;
      $("when-error").hidden = !past;
      setText($("when-error"), past ? "Pick a time later than now" : "");
      $("when-next").disabled = past;
    }

    function renderCal() {
      var today = dayStart(new Date());
      var first = new Date(view.getFullYear(), view.getMonth(), 1);
      var days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      var lead = first.getDay();                               // Sunday-first grid
      var cells = Math.ceil((lead + days) / 7) * 7;
      setText($("cal-month"), fmt(first, { month: "long", year: "numeric" }));
      $("cal-prev").disabled = first <= new Date(today.getFullYear(), today.getMonth(), 1);
      var frag = document.createDocumentFragment();
      for (var i = 0; i < cells; i++) {
        var d = addDays(first, i - lead);
        var b = document.createElement("button");
        b.type = "button";
        b.className = "cal-day" + (d.getMonth() !== first.getMonth() ? " is-out" : "") + (sameDay(d, today) ? " is-today" : "");
        b.textContent = String(d.getDate());
        b.dataset.t = String(d.getTime());
        b.setAttribute("aria-label", fmt(d, { weekday: "long", month: "long", day: "numeric" }));
        b.setAttribute("aria-pressed", sameDay(d, flow.date) ? "true" : "false");
        if (d < today) b.disabled = true;
        frag.appendChild(b);
      }
      $("cal-grid").replaceChildren(frag);
    }

    $("cal-grid").addEventListener("click", function (e) {
      var b = e.target.closest(".cal-day");
      if (!b || b.disabled || !flow) return;
      flow.date = new Date(+b.dataset.t);
      if (flow.date.getMonth() !== view.getMonth()) view = new Date(flow.date.getFullYear(), flow.date.getMonth(), 1);
      renderCal();
      whenChanged();
    });
    $("cal-prev").addEventListener("click", function () { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); renderCal(); });
    $("cal-next").addEventListener("click", function () { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); renderCal(); });

    function goWhen() {
      if (!tuner) buildTuner();
      var week = $("cal-week");
      if (!week.childNodes.length) {
        for (var i = 0; i < 7; i++) {
          var s = document.createElement("span");
          s.textContent = fmt(new Date(2024, 0, 7 + i), { weekday: "narrow" });   // 7 Jan 2024 was a Sunday
          week.appendChild(s);
        }
      }
      var start = flow.at || defaultAirTime();
      flow.date = dayStart(start);
      view = new Date(start.getFullYear(), start.getMonth(), 1);
      showStep("when");
      renderCal();
      flow.settingUp = true;
      // the wheels have to be visible before they can scroll to a value
      requestAnimationFrame(function () {
        if (!flow) return;
        var h = start.getHours();
        tuner.h.setValue(hour12 ? h % 12 : h);
        tuner.m.setValue(start.getMinutes());
        if (tuner.p) tuner.p.setValue(h >= 12 ? 1 : 0);
        flow.settingUp = false;
        whenChanged();
      });
    }

    $("when-next").addEventListener("click", function () {
      var d = chosenDate();
      if (d.getTime() < Date.now() + 30000) { whenChanged(); return; }
      flow.at = d;
      goRepeat();
    });

    /* ---- Repeat: the chosen day plus any of the next six ---- */
    function goRepeat() {
      var at = flow.at;
      setText($("repeat-lead"), "First airing: " + fmtWhen(at));
      var frag = document.createDocumentFragment();
      for (var k = 0; k < 7; k++) {
        var d = addDays(at, k);
        var b = document.createElement("button");
        b.type = "button";
        b.className = "day-btn" + (k === 0 ? " is-first" : "");
        b.dataset.k = String(k);
        b.setAttribute("aria-pressed", flow.offsets.indexOf(k) !== -1 ? "true" : "false");
        b.setAttribute("aria-label", fmt(d, { weekday: "long", month: "long", day: "numeric" }) + (k === 0 ? ", first airing" : ""));
        if (k === 0) b.setAttribute("aria-disabled", "true");
        b.innerHTML = "<small></small><b></b>";
        b.firstChild.textContent = fmt(d, { weekday: "short" });
        b.lastChild.textContent = String(d.getDate());
        frag.appendChild(b);
      }
      $("day-row").replaceChildren(frag);
      $("repeat-error").hidden = true;
      setText($("schedule-btn"), flow.kind === "edit" ? "Save changes" : "Schedule");
      paintCount();
      showStep("repeat");
    }
    function paintCount() {
      var n = flow.offsets.length;
      setText($("repeat-count"), n === 1 ? "Plays once." : "Plays " + n + " times, at " + fmtClock(flow.at) + " each day.");
    }
    $("day-row").addEventListener("click", function (e) {
      var b = e.target.closest(".day-btn");
      if (!b || !flow) return;
      var k = +b.dataset.k;
      if (k === 0) return;                               // the first airing always stays
      var i = flow.offsets.indexOf(k);
      if (i === -1) flow.offsets.push(k); else flow.offsets.splice(i, 1);
      flow.offsets.sort(function (a, c) { return a - c; });
      b.setAttribute("aria-pressed", i === -1 ? "true" : "false");
      paintCount();
    });
    $("repeat-back").addEventListener("click", function () { goWhen(); });

    $("schedule-btn").addEventListener("click", function () {
      var f = flow, btn = this;
      if (!f) return;
      btn.disabled = true;
      $("repeat-error").hidden = true;
      if (f.kind === "edit") {
        setText(btn, "Saving…");
        schedules.update(f.id, { startsAt: f.at.toISOString(), offsets: f.offsets, tz: tzName() }).then(function () {
          log.add("ok", "Updated “" + f.name + "”");
          if (flow === f) finish();
        }).catch(function (ex) {
          if (flow !== f) return;
          setText($("repeat-error"), ex.message || "Couldn't save the changes");
          $("repeat-error").hidden = false;
        }).then(function () {
          btn.disabled = false;
          setText(btn, "Save changes");
        });
        return;
      }
      var waiting = setInterval(function () {
        if (!f.media && !f.uploadError) setText(btn, "Uploading " + Math.round(f.pct * 100) + "%");
      }, 200);
      var ready = f.uploadError ? (startUpload(), f.upload) : f.upload;    // retry a failed upload once
      ready.then(function (media) {
        return schedules.add({ mediaId: media.id, name: f.name, startsAt: f.at.toISOString(), offsets: f.offsets, tz: tzName() });
      }).then(function () {
        f.scheduled = true;
        log.add("ok", "Scheduled “" + f.name + "”");
        if (flow !== f) return;
        if (f.kind === "recording") showStep("keep"); else finish();
      }).catch(function (ex) {
        if (flow !== f) return;
        setText($("repeat-error"), ex.message || "Couldn't schedule it");
        $("repeat-error").hidden = false;
      }).then(function () {
        clearInterval(waiting);
        btn.disabled = false;
        setText(btn, "Schedule");
      });
    });

    /* ---- Keep a copy (recordings only) ---- */
    function saveBlob(f, blob, ext) {
      if (f.url) URL.revokeObjectURL(f.url);
      f.url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = f.url;
      var when = f.recordedAt || new Date();
      var stamp = when.getFullYear() + "-" + String(when.getMonth() + 1).padStart(2, "0") + "-" + String(when.getDate()).padStart(2, "0") +
                  "-" + String(when.getHours()).padStart(2, "0") + String(when.getMinutes()).padStart(2, "0");
      a.download = "raadio-" + f.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + stamp + "." + ext;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    // The server converts the recording to MP3 (plays everywhere, ~0.7 MB a minute).
    // If that fails, the original recording is saved instead.
    $("keep-yes").addEventListener("click", function () {
      var f = flow, btn = this;
      if (!f || !f.media) { finish(); return; }
      btn.disabled = true;
      $("keep-no").disabled = true;
      setText(btn.lastChild, "Preparing MP3…");
      api.blob("/api/media/" + encodeURIComponent(f.media.id) + "/mp3").then(function (mp3) {
        saveBlob(f, mp3, "mp3");
      }).catch(function () {
        if (f.blob) saveBlob(f, f.blob, f.ext || "webm");
        log.add("warn", "Saved the original recording (MP3 conversion failed)");
      }).then(function () {
        btn.disabled = false;
        $("keep-no").disabled = false;
        setText(btn.lastChild, "Save copy");
        if (flow === f) finish();
      });
    });
    $("keep-no").addEventListener("click", function () { finish(); });

    /* ---- Done: confirm, then back to the studio ---- */
    function finish() {
      var f = flow;
      var n = f.offsets.length;
      setText($("done-note"), "Airs " + fmtWhen(f.at) + (n > 1 ? ", then " + (n - 1) + " more " + (n === 2 ? "day" : "days") : "") + ".");
      showStep("done");
      setTimeout(function () {
        // revoke after the download has started
        if (flow === f) closeDialog(dlg);
        back.scrollTop = 0;
      }, 1800);
    }

    renderQueue();
    return {
      opened: function () {
        renderQueue();
        schedules.load().catch(function (ex) { log.add("error", ex.message); });
        curator.opened();
      }
    };
  })();

