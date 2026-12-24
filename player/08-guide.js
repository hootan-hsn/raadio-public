  /* ---------------- Guide (first visit) ----------------
     A paper guide with moving pencil sketches; it scrolls if it's taller than the screen.
     "understand" scrolls it back to the top and folds it like real paper: the right side
     over, again, then the bottom up. The folds are a little uneven, so each one leaves a strip
     of the layer below showing; each flap lifts, throws a faint shadow, lands and settles.
     The folded paper tucks under the button and fades into the guide key at the bottom of
     the radio; tapping the key fades it out and unfolds the paper. */
  /* The guide in Farsi for listeners in Iran: the phone set to Tehran time, a phone in
     Farsi, or listening through one of the Iran relays (?lang=fa / ?lang=en to choose; a
     small switch on the paper changes it and is remembered). */
  // The guide's "Recently played": the 5 songs before this one, from /now-playing
  var guideHistory = {
    items: [], lang: null,
    set: function (list) {
      if (!Array.isArray(list)) return;
      this.items = list.slice(0, 5);
      this.render();
    },
    render: function () {
      var box = $("guide-history"), ol = $("guide-history-list");
      if (!box || !ol) return;
      box.hidden = !this.items.length;
      ol.replaceChildren();
      var ago = this.lang ? this.lang.ago : function (m) { return m < 1 ? "just now" : m < 60 ? m + " min ago" : Math.floor(m / 60) + " h ago"; };
      this.items.forEach(function (it) {
        var li = document.createElement("li"), t = document.createElement("span"), a = document.createElement("span"), w = document.createElement("span");
        t.className = "gh-title"; a.className = "gh-artist"; w.className = "gh-when";
        t.dir = a.dir = "auto";
        setName(t, it.title || "");
        setName(a, it.artist || "");
        var mins = typeof it.started === "number" ? Math.max(0, Math.round((Date.now() / 1000 - engine.toDevice(it.started)) / 60)) : null;
        w.textContent = mins == null ? "" : ago(mins);
        li.appendChild(t); li.appendChild(w); li.appendChild(a);
        ol.appendChild(li);
      });
    }
  };

  function guideLanguage(root) {
    var FA = {
      plaque: "راهنمای شنونده‌های تازه",
      title: "چطور گوش بدهیم",
      intro: "یک ایستگاه زنده. همه یک آهنگ را می‌شنوند و شنونده‌ها تصمیم می‌گیرند چه بماند.",
      entries: [
        ["پخش", "دکمه‌ی بزرگ را بزنید. زنده است، مثل رادیو."],
        ["نپسندیدن", "انگشت رو به پایین. با نپسندیدنِ کافی، آهنگ برای همه رد می‌شود."],
        ["روی آنتن نگهش دارید", "انگشت رو به بالا یک نپسندیدن را پس می‌گیرد."],
        ["کیفیت بالا یا کم‌مصرف", "HQ برای صدای کامل، کم‌مصرف برای مصرف کمتر. با اتصال ضعیف خودش کم‌مصرف می‌شود و وقتی پایدار شد برمی‌گردد."],
        ["برای بعد نگهش دارید", "دکمه‌ی پخش را ۳ ثانیه نگه دارید تا پخش روی گوشی ذخیره شود (سه ساعت آخر). اگر اتصال قطع شود، از همان پخش می‌شود. برای توقف دوباره نگه دارید."],
        ["یک فلامینگو بگیرید", "روی فلامینگویی که می‌نشیند بزنید و یادداشتی برای آسمان به آن بدهید."],
        ["یک آهنگ پیشنهاد بدهید", "آن را برای ربات تلگرام ما بفرستید:"],
        ["استودیو", "درِ بالای رادیو مخصوص مجری‌هاست."]
      ],
      history: "اخیراً پخش شد",
      ago: function (m) { return m < 1 ? "همین الان" : m < 60 ? m.toLocaleString("fa") + " دقیقه پیش" : Math.floor(m / 60).toLocaleString("fa") + " ساعت پیش"; },
      studioTitle: "استودیوی شما",
      studioIn: "وارد شده‌اید. ابزارهایتان در سه بخش خانه، برنامه و زنده است.",
      hostTitle: function (u) { return "برای \u2068" + u + "\u2069"; },   // (the name kept in its own direction)
      tools: {
        record: ["ضبط", "ضبط کنید و روی آنتن بفرستید."],
        upload: ["بارگذاری", "یک فایل صوتی بفرستید."],
        schedule: ["برنامه‌ریزی", "زمان و تعداد پخش را انتخاب کنید."],
        shownotes: ["یادداشت روی برنامه‌ها", "یادداشت برای مجری‌های دیگر."],
        live: ["پخش زنده", "زنده حرف بزنید، گفت‌وگو کنید و آهنگ پخش کنید."],
        notes: ["یادداشت‌های فلامینگو", "یادداشت‌های شنونده‌ها را بخوانید، ویرایش کنید یا بفرستید."],
        numbers: ["آمار", "شنونده‌ها، کشورها، رد شدن‌ها."],
        rotation: ["چرخش آهنگ‌ها", "هر آهنگ چند وقت یک‌بار پخش شود."],
        posters: ["چه کسی آهنگ می‌گذارد", "آهنگ‌های چه کسی بیشتر دوست داشته می‌شود."]
      },
      alt: {
        hero: "رادیو آنلاین فارسی رادیو: یک رادیوی قدیمی با هدفون، صفحه‌ی گرامافون و یادداشت‌های موسیقی",
        entries: ["دکمه‌ی پخش رادیو آنلاین فارسی", "نپسندیدن و رد کردن آهنگ در رادیو آنلاین", "نگه داشتن آهنگ محبوب روی آنتن رادیو",
                  "کیفیت بالا یا کم‌مصرف برای رادیو آنلاین فارسی", "ذخیره‌ی پخش زنده‌ی رادیو برای بعد", "فلامینگوی رادیو آنلاین با یادداشت برای آسمان",
                  "ربات تلگرام رادیو آنلاین فارسی برای پیشنهاد آهنگ", "در استودیوی رادیو برای مجری‌ها"]
      },
      sign: "این راهنما را از کتاب کوچک روی رادیو دوباره باز کنید.",
      ok: "فهمیدم",
      saver: "کم‌مصرف",
      other: "English"
    };
    var page = root.querySelector(".guide-page");
    var q = function (sel) { return root.querySelector(sel); };
    var lis = root.querySelectorAll(".guide-entries > li");
    // the English as it is in the page, to switch back to
    // (a link inside an entry stays a link: it's taken out here and put back after the text)
    var link = q(".guide-link");
    var EN = {
      plaque: (q(".sk-script") || {}).textContent, title: q(".guide-title").textContent, intro: q(".guide-intro").textContent,
      entries: Array.prototype.map.call(lis, function (li) {
        var p = li.querySelector("p").cloneNode(true);
        Array.prototype.forEach.call(p.querySelectorAll("a"), function (a) { a.remove(); });
        return [li.querySelector("b").textContent, p.textContent.trim()];
      }),
      history: (q(".guide-history-title") || {}).textContent,
      ago: function (m) { return m < 1 ? "just now" : m < 60 ? m + " min ago" : Math.floor(m / 60) + " h ago"; },
      studioTitle: "Your studio",
      studioIn: "You're signed in. Your tools are under Home, Schedule and Live.",
      hostTitle: function (u) { return "For " + u; },
      tools: {
        record: ["Record", "Record and put it on air."],
        upload: ["Upload", "Send an audio file."],
        schedule: ["Schedule", "Pick when and how often it plays."],
        shownotes: ["Notes on shows", "Notes for the other hosts."],
        live: ["Go live", "Talk live, chat, and play songs."],
        notes: ["Flamingo notes", "Read, edit or send listeners' notes."],
        numbers: ["The numbers", "Listeners, countries, skips."],
        rotation: ["Rotation", "How often each song plays."],
        posters: ["Who posts music", "Whose songs listeners like most."]
      },
      alt: {
        hero: "Raadio Persian radio online: a vintage radio with headphones, a vinyl record and music notes",
        entries: ["Play button of the free Persian radio online", "Dislike a song to skip it on the live radio", "Keep a favourite song on air on Raadio",
                  "HQ or data saver for Persian radio online", "Save the live radio stream for later", "Raadio flamingo carrying a note for the sky",
                  "The studio door on the radio, for hosts"]
      },
      sign: q(".guide-sign").textContent, ok: $("guide-ok").textContent, saver: (q(".ga-lbl--sv") || {}).textContent, other: "فارسی"
    };
    // The listen-only demo: only what's available there (no votes, no notes)
    if (CONFIG.READ_ONLY) lis.forEach(function (li, i) { if (i === 1 || i === 2 || i === 5) li.style.display = "none"; });
    var sw = document.createElement("button");
    sw.type = "button"; sw.className = "guide-lang";
    page.insertBefore(sw, page.firstChild);
    function apply(lang) {
      var T = lang === "fa" ? FA : EN;
      root.setAttribute("lang", lang); page.dir = lang === "fa" ? "rtl" : "ltr";
      // (the words drawn inside the sketches stay as they are: Chrome can hang laying out
      // Farsi inside those small drawings)
      q(".guide-title").textContent = T.title;
      q(".guide-intro").textContent = CONFIG.READ_ONLY ? T.intro.replace(/(;| و شنونده‌ها).*$/, ".") : T.intro;
      var who = typeof session !== "undefined" && session && session.user ? session : null;
      Array.prototype.forEach.call(lis, function (li, i) {
        if (!T.entries[i]) return;
        var studio = li.classList.contains("guide-studio") && who;
        li.querySelector("b").textContent = studio ? T.studioTitle : T.entries[i][0];
        var p = li.querySelector("p");
        p.textContent = studio ? T.studioIn : T.entries[i][1];
        if (link && li.contains(link) === false && li.classList.contains("guide-bot")) { p.appendChild(document.createTextNode(" ")); p.appendChild(link); }
      });
      // the drawings, described (keywords included) in the guide's language
      var hero = q(".guide-hero");
      if (hero && T.alt) { hero.removeAttribute("aria-hidden"); hero.setAttribute("role", "img"); hero.setAttribute("aria-label", T.alt.hero); }
      Array.prototype.forEach.call(lis, function (li, i) {
        var vg = li.querySelector(".guide-vg");
        if (!vg || !T.alt || !T.alt.entries[i]) return;
        vg.removeAttribute("aria-hidden"); vg.setAttribute("role", "img"); vg.setAttribute("aria-label", T.alt.entries[i]);
      });
      var hostBox = q(".guide-host");
      if (hostBox) {
        hostBox.hidden = !who;
        hostBox.replaceChildren();
        if (who) {
          var ICON = { record: "i-mic", upload: "i-folder", schedule: "i-calendar", shownotes: "i-edit", live: "i-live",
                       notes: "i-send", numbers: "i-eye", rotation: "i-star", posters: "i-user" };
          var keys = ["record", "upload", "schedule", "shownotes", "live", "notes"].concat(who.role === "curator" ? ["numbers", "rotation", "posters"] : []);
          var h = document.createElement("h3"); h.className = "guide-host-title"; h.textContent = T.hostTitle(who.user);
          hostBox.appendChild(h);
          var ul = document.createElement("ul"); ul.className = "guide-tools";
          keys.forEach(function (k) {
            var li = document.createElement("li");
            li.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#' + ICON[k] + '"/></svg><span><b></b> <span></span></span>';
            li.querySelector("b").textContent = T.tools[k][0];
            li.querySelector("span span").textContent = T.tools[k][1];
            ul.appendChild(li);
          });
          hostBox.appendChild(ul);
        }
      }
      if (q(".guide-history-title")) q(".guide-history-title").textContent = T.history;
      guideHistory.lang = T;
      guideHistory.render();
      q(".guide-sign").textContent = T.sign;
      $("guide-ok").textContent = T.ok;
      sw.textContent = T.other;
      sw.setAttribute("lang", lang === "fa" ? "en" : "fa");
    }
    function guess() {
      var p = new URLSearchParams(location.search).get("lang");
      if (p === "fa" || p === "en") return p;
      var kept = store.get("raadio.guide-lang", null);
      if (kept === "fa" || kept === "en") return kept;
      var tz = "";
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { /* ignore */ }
      var langs = (navigator.languages || [navigator.language || ""]).join(",");
      return tz === "Asia/Tehran" || /(^|,)fa\b/i.test(langs) || hosts.isRelay() ? "fa" : "en";
    }
    var now = guess();
    apply(now);
    sw.addEventListener("click", function () {
      now = now === "fa" ? "en" : "fa";
      store.set("raadio.guide-lang", now);
      apply(now);
    });
    // signing in or out changes the studio entry
    guideRefresh = function () { apply(now); };
  }
  var guideRefresh = function () {};

  /* The studio in Farsi: the switch by the radio button swaps every word in the studio
     (text, placeholders, labels) for its Farsi, and back; words the studio writes later
     (lists, messages) are swapped as they appear. Words without a Farsi stay as they are. */
  var studioLang = "en", studioLangHooks = [];   // parts that write their own words redraw on a switch
  (function studioLanguage() {
    var root = $("studio"), sw = $("st-lang");
    if (!root || !sw) return;
    var FA = {
      "Add": "افزودن", "Add a note of your own": "یادداشت خودتان را اضافه کنید", "Add to queue": "افزودن به صف",
      "Answer the chat…": "به گفتگو جواب دهید…", "Audience and reactions": "شنونده‌ها و واکنش‌ها", "Audio file": "فایل صوتی",
      "Back to radio": "بازگشت به رادیو", "Block": "مسدود کن", "Blocked words": "کلمه‌های مسدود", "Booth ready": "استودیو آماده است",
      "Broadcast queue": "صف پخش", "Broadcast schedule": "برنامه‌ی پخش", "Browse": "انتخاب", "Choose an audio file": "یک فایل صوتی انتخاب کنید",
      "Day": "روز", "Drop songs here, or tap to choose": "آهنگ‌ها را اینجا رها کنید یا بزنید تا انتخاب کنید",
      "End the stream": "پایان پخش زنده", "English or Farsi word": "کلمه‌ی انگلیسی یا فارسی", "Find a song": "پیدا کردن آهنگ",
      "Flamingo notes": "یادداشت‌های فلامینگو", "Go live": "پخش زنده", "Go live now": "همین حالا زنده شوید",
      "Highest skip rate": "بیشترین نرخ رد شدن", "Home": "خانه", "IP geolocation by": "موقعیت‌یابی IP با",
      "Listener-voted rotation": "چرخه‌ی پخش با رأی شنونده‌ها", "Listeners": "شنونده‌ها", "Listening now": "در حال شنیدن",
      "Live": "زنده", "Live mic": "میکروفون زنده", "Live on-air studio": "استودیوی پخش زنده", "Live station chat": "گفتگوی زنده‌ی ایستگاه",
      "Message to the chat": "پیام به گفتگو", "Month": "ماه", "Most downloaded": "بیشترین دانلود", "Most played": "بیشترین پخش",
      "Most dislikes": "بیشترین نپسندیدن", "A–Z": "الفبا", "Every song starts at 0. Dislikes move it down, likes up; blocked is off the air until changed by hand. A star (many likes, pinned or newly posted, or the ★ button) plays most for two weeks, then it's tier 1.":
        "هر آهنگ از رده‌ی ۰ شروع می‌کند. نپسندیدن پایینش می‌برد و پسندیدن بالا؛ مسدود تا تغییر دستی پخش نمی‌شود. ستاره (پسندِ زیاد، سنجاق یا تازه در کانال، یا دکمه‌ی ★) دو هفته بیشترین پخش را دارد و بعد رده‌ی ۱ می‌شود.", "Most skipped": "بیشترین رد شده", "My studio": "استودیوی من", "New note": "یادداشت تازه",
      "Not now": "الان نه", "Notes with these words can't be sent, nor with a Persian word that starts with one of them. Tap a word to allow it again.":
        "یادداشت‌هایی که این کلمه‌ها (یا کلمه‌ای فارسی که با یکی از آن‌ها شروع شود) را دارند فرستاده نمی‌شوند. برای آزاد کردن، روی کلمه بزنید.",
      "Now playing on air": "در حال پخش", "Off air": "خاموش", "On air": "روی آنتن", "Online": "آنلاین", "Play": "پخش",
      "Play now": "همین حالا پخش کن", "Play the queue": "پخش صف", "Realtime": "لحظه‌ای", "Rec": "ضبط", "Record": "ضبط",
      "Record or upload something, then put it on air at a set time.": "چیزی ضبط یا بارگذاری کنید، بعد آن را برای ساعت مشخصی روی آنتن بگذارید.",
      "Rotation": "چرخه‌ی پخش", "Schedule": "برنامه", "Send": "بفرست", "Server status": "وضعیت سرور", "Show tier": "رده را نشان بده",
      "Sign out": "خروج", "Skip": "رد کن", "Skips": "ردها", "Sort songs": "مرتب کردن آهنگ‌ها", "Start": "شروع", "Station telemetry": "آمار ایستگاه",
      "Stop": "توقف", "Stream name": "نام برنامه", "Studio": "استودیو", "Studio Dashboard": "داشبورد استودیو", "Studio Schedule": "برنامه‌ی استودیو",
      "Talk": "صحبت", "Talk to everyone listening, play songs in the show and answer the chat.": "با همه‌ی شنونده‌ها صحبت کنید، در برنامه آهنگ پخش کنید و به گفتگو جواب دهید.",
      "Talk to everyone listening, right now, and chat with them": "همین حالا با همه‌ی شنونده‌ها صحبت و گفتگو کنید",
      "This week vs last": "این هفته در برابر هفته‌ی قبل",
      "Time range": "بازه‌ی زمانی", "Upload": "بارگذاری", "Use your microphone": "از میکروفون خود استفاده کنید",
      "Week": "هفته", "Busiest times": "شلوغ‌ترین زمان‌ها",
      "Dislikes": "نپسندیدن‌ها", "Liked songs": "آهنگ‌های پسندیده", "Play or pause the radio": "پخش یا توقف رادیو", "likes": "پسند", "Songs in each tier": "آهنگ‌ها در هر رده", "average": "میانگین", "votes": "رأی", "notes": "یادداشت",
      // the server status log, empty lists and states
      "Studio ready": "استودیو آماده است", "Opus stream": "پخش Opus", "Back online": "دوباره آنلاین", "Back to live": "برگشت به پخش زنده",
      "Device went offline": "دستگاه آفلاین شد", "Removed from the schedule": "از برنامه حذف شد", "Dislike failed": "نپسندیدن ثبت نشد",
      "That file isn't audio": "این فایل صوتی نیست", "Those aren't audio files": "این‌ها فایل صوتی نیستند", "The stream is ended": "پخش زنده تمام شد",
      "Track skipped by listeners": "آهنگ با رأی شنونده‌ها رد شد", "Microphone access was blocked": "دسترسی به میکروفون مسدود شد",
      "Name needs at least 2 characters": "نام باید دست‌کم 2 حرف باشد", "Stream not answering yet, still trying": "پخش هنوز جواب نمی‌دهد؛ دوباره امتحان می‌کنیم",
      "Stream ended on its own, reconnected": "پخش خودبه‌خود قطع شد و دوباره وصل شد", "Weak connection: switched to data saver": "اتصال ضعیف: کم‌مصرف شد",
      "Connection steady: back to high quality": "اتصال پایدار: برگشت به کیفیت بالا", "Data saver stream not available here, using HQ": "پخش کم‌مصرف اینجا نیست؛ کیفیت بالا پخش می‌شود",
      "Opus not supported here, using MP3": "Opus پشتیبانی نمی‌شود؛ MP3 پخش می‌شود", "A moment of the stream didn't get through (connection)": "لحظه‌ای از پخش نرسید (اتصال)",
      "No connection: playing what was saved on this device": "اتصال نیست: آنچه روی این دستگاه ذخیره شده پخش می‌شود",
      "Saving the stream on this device (the last 3 hours)": "پخش روی این دستگاه ذخیره می‌شود (3 ساعت اخیر)",
      "Saved the original recording (MP3 conversion failed)": "ضبط اصلی ذخیره شد (تبدیل به MP3 نشد)",
      "3D background unavailable in this browser": "پس‌زمینه‌ی سه‌بعدی در این مرورگر در دسترس نیست",
      "Nothing scheduled. Record or upload something to put it on air.": "برنامه‌ای نیست. چیزی ضبط یا بارگذاری کنید تا روی آنتن برود.",
      "Nothing scheduled yet": "هنوز برنامه‌ای نیست", "Starting…": "در حال شروع…", "Pause": "توقف",
      "No notes right now. Catch a flamingo while listening to leave one.": "الان یادداشتی نیست. موقع گوش دادن یک فلامینگو بگیرید تا یادداشت بگذارید.", "What's the show called? (optional)": "اسم برنامه چیست؟ (اختیاری)", "When a song is added": "وقتی آهنگی اضافه می‌شود",
      "Where they listen": "از کجا گوش می‌دهند", "Who posts music": "چه کسی موسیقی می‌گذارد", "Word to block": "کلمه برای مسدود کردن",
      "Join the broadcast": "پیوستن به پخش", "Join": "پیوستن", "Leave": "خروج", "Your name on air": "نام شما روی آنتن", "Microphone": "میکروفون",
      "Choose the phone or computer's microphone, or the one on your headphones. Bluetooth headphone microphones usually sound thinner; wired ones and the device's are clearer.": "میکروفون گوشی یا رایانه، یا میکروفون هدفون را انتخاب کنید. میکروفون هدفون بلوتوثی معمولا صدای ضعیف‌تری دارد؛ سیم‌دار و میکروفون خود دستگاه واضح‌ترند.",
      "Everyone must wear headphones (no echo between hosts)": "همه باید هدفون داشته باشند (بدون اکو بین مجری‌ها)", "I'm wearing headphones": "هدفون دارم",
      "The music fades out and everyone hears your microphone. A chat opens for all listeners and is deleted when you end. The radio on this device goes quiet while you're live, so your mic doesn't pick it up. Other hosts can join with their studio login. You can play songs during the show: microphones go off air while one plays, unless you press Talk.": "موسیقی کم می‌شود و همه صدای میکروفون شما را می‌شنوند. برای شنونده‌ها گفتگویی باز می‌شود که با پایان پخش پاک می‌شود. رادیوی این دستگاه در این مدت ساکت است تا میکروفون آن را نگیرد. مجری‌های دیگر با ورود به استودیو می‌توانند بپیوندند. می‌توانید آهنگ پخش کنید: تا آهنگ پخش می‌شود میکروفون‌ها روی آنتن نیستند، مگر اینکه «صحبت» را بزنید.",
      "This show needs everyone on headphones. Put yours on and tick the box.": "این برنامه برای همه هدفون لازم دارد. هدفون بگذارید و تیک بزنید.",
      "On air together": "با هم روی آنتن", "Mute": "بی‌صدا", "Muted": "بی‌صدا شد", "Hear the others": "شنیدن بقیه", "Hearing the others": "در حال شنیدن بقیه",
      "running the show": "گرداننده‌ی برنامه", "weak line": "خط ضعیف", "Remove": "حذف", "Show recordings": "ضبط برنامه‌ها",
      "Your line is good.": "خط شما خوب است.", "Your line is weak, so you're on air at a lower quality. The high-quality recording isn't affected.": "خط شما ضعیف است، پس با کیفیت پایین‌تر روی آنتن هستید. ضبط باکیفیت تغییری نمی‌کند.",
      "Put on headphones to hear the others: on a speaker their voices would get back into your microphone.": "برای شنیدن بقیه هدفون بگذارید: با بلندگو صدایشان دوباره وارد میکروفون می‌شود.",
      "This device can't make a high-quality recording; the on-air version will still be saved": "این دستگاه نمی‌تواند ضبط باکیفیت بسازد؛ نسخه‌ی پخش‌شده ذخیره می‌شود",
      "High quality": "کیفیت بالا", "On-air version": "نسخه‌ی پخش‌شده", "Mixing the high-quality file…": "در حال ساخت فایل باکیفیت…",
      "You're live": "شما زنده هستید", "Your mic is off while the song plays.": "تا آهنگ پخش می‌شود میکروفون شما خاموش است.",
      "downloads": "دانلود", "made by Hootan": "ساخته‌ی هوتن", "plays": "پخش", "dislikes": "نپسندیدن", "skipped": "رد شده", "tuning": "شنونده",
      "Est. frequency Raadio": "فرکانس ثابت رادیو",
      "How long they listen": "چقدر گوش می‌دهند",
      "median": "میانه",
    };
    var PATTERNS = [[/^Signed in as (.+)$/, "واردشده با نام $1"], [/^Connected via (.+)$/, "وصل از طریق $1"],
      [/^Switched to (.+)$/, "تغییر به $1"], [/^Reconnecting \((.+)\)$/, "اتصال دوباره ($1)"], [/^Lite mode on \((.+)\)$/, "حالت سبک روشن شد ($1)"],
      [/^(\d+) words?$/, "$1 کلمه"], [/^(\d{1,2}:\d{2}) AM$/, "$1 ق.ظ"], [/^(\d{1,2}:\d{2}) PM$/, "$1 ب.ظ"],
      [/^Chat: (.+) · everyone listening can join$/, "گفتگو: $1 · همه‌ی شنونده‌ها می‌توانند بیایند"],
      [/^No messages yet\. Say hello to (.+)!$/, "هنوز پیامی نیست. به $1 سلام کنید!"], [/^Live with (.+)$/, "زنده با $1"],
      [/^(.+) is live: join them$/, "$1 زنده است: بپیوندید"], [/^(.+) is live$/, "$1 زنده است"],
      [/^Deleted in (\d+) days?$/, "$1 روز دیگر پاک می‌شود"], [/^Waiting for high-quality recordings: (\d+) of (\d+) in$/, "در انتظار ضبط‌های باکیفیت: $1 از $2 رسیده"],
      [/^Your high-quality recording is uploading: (\d+)%\. Keep this page open if you can; it carries on next time you open the studio\.$/, "ضبط باکیفیت شما در حال ارسال است: $1٪. اگر می‌توانید این صفحه را باز نگه دارید؛ دفعه‌ی بعد که استودیو را باز کنید ادامه پیدا می‌کند."]];
    var ATTRS = ["placeholder", "aria-label", "title"];
    var textOrig = new WeakMap(), attrOrig = new WeakMap();
    var now = "en", busy = false;

    function farsi(s) {
      var t = s.trim();
      if (!t) return null;
      var f = FA[t];
      if (!f) for (var i = 0; i < PATTERNS.length && !f; i++) if (PATTERNS[i][0].test(t)) f = t.replace(PATTERNS[i][0], PATTERNS[i][1]);
      return f ? s.replace(t, f) : null;
    }
    function swapText(n) {
      if (now === "fa") {
        var f = farsi(n.nodeValue);
        if (f !== null && f !== n.nodeValue) { textOrig.set(n, n.nodeValue); n.nodeValue = f; }
      } else if (textOrig.has(n)) { n.nodeValue = textOrig.get(n); textOrig.delete(n); }
    }
    function swapAttrs(el) {
      var kept = attrOrig.get(el) || {};
      ATTRS.forEach(function (a) {
        if (el === sw || !el.hasAttribute(a)) return;
        if (now === "fa") {
          var f = farsi(el.getAttribute(a));
          if (f !== null) { kept[a] = el.getAttribute(a); el.setAttribute(a, f); }
        } else if (a in kept) { el.setAttribute(a, kept[a]); delete kept[a]; }
      });
      attrOrig.set(el, kept);
    }
    function walk(node) {
      if (node.nodeType === 3) { swapText(node); return; }
      if (node.nodeType !== 1 || node === sw || node.tagName === "SCRIPT" || node.tagName === "STYLE") return;
      swapAttrs(node);
      for (var c = node.firstChild; c; c = c.nextSibling) walk(c);
    }
    function apply(lang) {
      now = lang;
      busy = true;
      root.setAttribute("lang", lang);
      root.dir = lang === "fa" ? "rtl" : "ltr";
      walk(root);
      busy = false;
      studioLang = lang;
      studioLangHooks.forEach(function (f) { f(); });
      sw.textContent = lang === "fa" ? "EN" : "فا";
      sw.setAttribute("lang", lang === "fa" ? "en" : "fa");
    }
    // words the studio writes later, and labels it changes later (a key's "Play" / "Pause")
    new MutationObserver(function (list) {
      if (busy || now !== "fa") return;
      busy = true;
      list.forEach(function (m) {
        if (m.type === "characterData") swapText(m.target);
        else if (m.type === "attributes") swapAttrs(m.target);
        else Array.prototype.forEach.call(m.addedNodes, walk);
      });
      busy = false;
    }).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });

    sw.addEventListener("click", function () {
      var next = now === "fa" ? "en" : "fa";
      store.set("raadio.studio-lang", next);
      apply(next);
    });
    if (store.get("raadio.studio-lang", "en") === "fa") apply("fa");
  })();

  /* ---------------- Guide: tap a feature for a closer look ----------------
     Each entry on the guide opens a small card that grows out of it: a short looping clip
     (a pencil-sketch scene, like the guide's own drawings, with a play/pause key and a
     progress line) and a few more lines about it, in the guide's language. Esc, the ×, a tap
     outside or closing the guide puts it away. */
  (function guidePop() {
    var root = $("guide"), page = root.querySelector(".guide-page");
    var lis = Array.prototype.slice.call(root.querySelectorAll(".guide-entries > li"));
    // The clips draw a small copy of the radio itself: the cream body, the brass name plate,
    // the display (dots, HQ, On air, the status in the display's own type), the song, the wave
    // window and the three keys. The flamingo is the site's own line-art bird (flamingoArt),
    // flapping and blinking; it's built when a card opens, once flamingoArt exists.
    // The keys and the skip votes use the radio's own thumb icons (#i-like, #i-dislike).
    var KEY = { like: [98, 117], play: [120, 117], dis: [142, 117] };
    function radio(o) {
      o = o || {};
      var bars = "";
      for (var k = 0; k < 22; k++) {
        var h = 1.6 + Math.abs(Math.sin(k * 1.7) * 2.6) + (k % 3) * 0.5;
        bars += '<rect x="' + (86 + k * 3.25).toFixed(2) + '" y="' + (99.5 - h / 2).toFixed(2) + '" width="1.5" height="' + h.toFixed(2) + '" rx="0.75" class="gp-wbar' + (k < 9 ? " is-on" : "") + '"/>';
      }
      return '<g class="gp-radio">' +
        '<rect x="77" y="10" width="92" height="124" rx="13" class="gp-shadow"/>' +
        '<rect x="74" y="6" width="92" height="124" rx="13" class="gp-body"/>' +
        // name plate: brass, with the flamingo ring and RAADIO
        '<rect x="81" y="12" width="60" height="15" rx="3.5" class="gp-brass"/>' +
        '<circle cx="84" cy="15" r="0.7" class="gp-screw"/><circle cx="138" cy="15" r="0.7" class="gp-screw"/><circle cx="84" cy="24" r="0.7" class="gp-screw"/><circle cx="138" cy="24" r="0.7" class="gp-screw"/>' +
        '<ellipse cx="91" cy="22" rx="4.2" ry="1.8" class="gp-engrave"/><path d="M90 21 C88 18 90 15.5 92 16.5" class="gp-engrave"/>' +
        '<path d="M97 15 V24" class="gp-engrave"/>' +
        '<text x="99.5" y="17.6" class="gp-plate-small">EST. FREQUENCY</text><text x="99.5" y="24.2" class="gp-plate">RAADIO</text>' +
        // the door to the studio (top corner)
        '<g transform="translate(150 13)">' + (o.door || '<path d="M0 0 H7 V11 H0 Z" class="gp-door"/><path d="M-3 5.5 H4 M2 3.5 L4 5.5 L2 7.5" class="gp-doorline"/>') + '</g>' +
        // display
        '<rect x="81" y="31" width="78" height="41" rx="7" class="gp-well"/>' +
        '<circle cx="86" cy="36" r="0.9" class="gp-dot is-on"/><circle cx="89" cy="36" r="0.9" class="gp-dot"/><circle cx="92" cy="36" r="0.9" class="gp-dot"/>' +
        (o.chips || '<rect x="125" y="33.2" width="9" height="5.6" rx="1.6" class="gp-chip"/><text x="129.5" y="37.3" text-anchor="middle" class="gp-chiptext">HQ</text>') +
        (o.air != null ? o.air : '<circle cx="138.5" cy="36" r="1" class="gp-airdot"/><text x="140.5" y="37.3" class="gp-air">ON AIR</text>') +
        (o.screen || "") +
        '<path d="M86 63 H154" class="gp-scale"/><path d="M120 60.5 V65.5" class="gp-needle"/>' +
        // the song
        (o.song || '<text x="120" y="82" text-anchor="middle" class="gp-song">Gol-e Sangam</text>') +
        '<text x="120" y="88" text-anchor="middle" class="gp-artist">Googoosh</text>' +
        // wave window
        '<rect x="82" y="94" width="76" height="11" rx="5.5" class="gp-well"/>' + bars +
        // keys
        '<g class="gpa-like"><circle cx="98" cy="117" r="6.5" class="gp-key"/><use href="#i-like" x="94.2" y="113.2" width="7.6" height="7.6" class="gp-thumb"/></g>' +
        '<g class="gpa-play"><circle cx="120" cy="117" r="9" class="gp-key gp-key--hero"/>' + (o.playIcon || '<path d="M117.4 113 L124.4 117 L117.4 121 Z" class="gp-keyicon"/>') + '</g>' +
        '<g class="gpa-dis"><circle cx="142" cy="117" r="6.5" class="gp-key"/><use href="#i-dislike" x="138.2" y="113.2" width="7.6" height="7.6" class="gp-thumb"/></g>' +
        (o.extra || "") + "</g>";
    }
    function lcd(text, cls, at) { return '<text x="83.5" y="54" class="gp-lcd ' + (cls || "") + '"' + (at != null ? ' style="--at:' + at + '"' : "") + ">" + text + "</text>"; }
    function song(text, cls, at) { return '<text x="120" y="82" text-anchor="middle" class="gp-song ' + (cls || "") + '"' + (at != null ? ' style="--at:' + at + '"' : "") + ">" + text + "</text>"; }
    function finger(x, y, cls, at) {
      return '<g transform="translate(' + x + " " + y + ')"><g class="' + cls + '"' + (at != null ? ' style="--at:' + at + '"' : "") + '>' +
        '<path d="M0 0 C0 -5 5 -7 7.5 -3.5 L18 12 C20.5 16.5 19 22 14 24.5 L10.5 26" class="gp-skin"/><path d="M2.4 -3.4 Q4.2 -6.6 6.6 -4.2" class="gp-nail"/></g></g>';
    }
    function at(x, y, inner) { return '<g transform="translate(' + x + " " + y + ')">' + inner + "</g>"; }
    function bird(kind, x, y, w, h) {
      var art = typeof flamingoArt !== "undefined" ? (kind === "fly" ? flamingoArt.svgFlying("gp-fl") : flamingoArt.svgStanding("gp-fl")) : "";
      return '<svg x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" overflow="visible">' + art.replace(/^<svg /, '<svg width="100%" height="100%" ') + "</svg>";
    }
    var HEART = '<path d="M0 2 C0 -2 5 -2 5 1 C5 -2 10 -2 10 2 C10 6 5 8 5 10 C5 8 0 6 0 2Z" class="gp-heart"/>';
    var VOTE = '<circle r="6" class="gp-vote"/><use href="#i-dislike" x="-3.6" y="-3.6" width="7.2" height="7.2" class="gp-thumb"/>';
    var WIFI = '<path d="M0 6 Q8 -2 16 6" class="gp-line"/><path d="M3.5 9 Q8 5 12.5 9" class="gp-line"/><circle cx="8" cy="12" r="1.3" class="gp-inkfill"/>';
    function clips() {
      return [
        // play: the finger taps play, Off air turns On air, sound comes out
        radio({ air: '<circle cx="138.5" cy="36" r="1" class="gp-airdot gpa-on" style="--at:0.22"/><text x="140.5" y="37.3" class="gp-air gpa-off" style="--at:0.22">OFF AIR</text><text x="140.5" y="37.3" class="gp-air gp-air--live gpa-on" style="--at:0.22">ON AIR</text>',
                screen: lcd("READY TO PLAY", "gpa-off", 0.22) + lcd("PLAYING LIVE", "gpa-on", 0.22),
                playIcon: '<path d="M117.4 113 L124.4 117 L117.4 121 Z" class="gp-keyicon gpa-off" style="--at:0.22"/><path d="M117.2 113.2 V120.8 M122.8 113.2 V120.8" class="gp-keyline gpa-on" style="--at:0.22"/>' }) +
          at(172, 70, '<path d="M0 -12 Q7 0 0 12" class="gp-line gpa-wave" style="--at:0.3"/><path d="M7 -18 Q17 0 7 18" class="gp-line gpa-wave" style="--at:0.38"/><path d="M14 -24 Q27 0 14 24" class="gp-line gpa-wave" style="--at:0.46"/>') +
          at(68, 70, '<path d="M0 -12 Q-7 0 0 12" class="gp-line gpa-wave" style="--at:0.3"/><path d="M-7 -18 Q-17 0 -7 18" class="gp-line gpa-wave" style="--at:0.38"/><path d="M-14 -24 Q-27 0 -14 24" class="gp-line gpa-wave" style="--at:0.46"/>') +
          finger(KEY.play[0] + 3, KEY.play[1] + 2, "gpa-tap", 0.2),
        // vote to skip: three votes, then the song changes for everyone
        radio({ screen: lcd("PLAYING LIVE"), song: song("Khalij-e Fars", "gpa-off", 0.62) + song("Gol-e Sangam", "gpa-on", 0.62) }) +
          at(176, 30, '<g class="gpa-pop" style="--at:0.2">' + VOTE + '</g>') + at(189, 30, '<g class="gpa-pop" style="--at:0.35">' + VOTE + '</g>') + at(202, 30, '<g class="gpa-pop" style="--at:0.5">' + VOTE + '</g>') +
          at(189, 46, '<text text-anchor="middle" class="gp-caption gpa-pop" style="--at:0.62">skipped!</text>') +
          at(176, 76, '<path d="M0 0 L8 5 L0 10 M8 0 L16 5 L8 10" class="gp-line gpa-pop" style="--at:0.62"/>') +
          finger(KEY.dis[0] + 2, KEY.dis[1] + 2, "gpa-tap3"),
        // keep it on air: thumbs-up takes a skip vote back, hearts rise
        radio({ screen: lcd("2 DISLIKES", "gpa-off", 0.3) + lcd("1 DISLIKE", "gpa-on", 0.3) }) +
          at(80, 98, '<g class="gpa-rise" style="--at:0.24">' + HEART + "</g>") + at(68, 92, '<g class="gpa-rise" style="--at:0.32">' + HEART + "</g>") + at(90, 88, '<g class="gpa-rise" style="--at:0.4">' + HEART + "</g>") +
          finger(KEY.like[0] + 2, KEY.like[1] + 2, "gpa-tap", 0.2),
        // HQ or Saver: the signal falls, HQ turns Saver, then back
        radio({ chips: '<g class="gpa-off" style="--at:0.3"><rect x="125" y="33.2" width="9" height="5.6" rx="1.6" class="gp-chip"/><text x="129.5" y="37.3" text-anchor="middle" class="gp-chiptext">HQ</text></g>' +
                       '<g class="gpa-on" style="--at:0.3"><rect x="119" y="33.2" width="15" height="5.6" rx="1.6" class="gp-chip gp-chip--saver"/><text x="126.5" y="37.3" text-anchor="middle" class="gp-chiptext gp-chiptext--saver">SAVER</text></g>',
                screen: lcd("PLAYING LIVE", "gpa-off", 0.3) + lcd("SAVING DATA", "gpa-on", 0.3) }) +
          at(186, 92, '<path d="M0 0 V-8" class="gp-sig gpa-dip" style="--at:0.2"/><path d="M8 0 V-16" class="gp-sig gpa-dip" style="--at:0.2"/><path d="M16 0 V-24" class="gp-sig gpa-dip" style="--at:0.2"/><path d="M24 0 V-32" class="gp-sig gpa-dip" style="--at:0.2"/>') +
          at(186, 100, '<text class="gp-caption">signal</text>'),
        // keep it for later: hold play 3 s, the ring fills, Saving; the line drops, Tape
        radio({ air: '<circle cx="138.5" cy="36" r="1" class="gp-airdot"/><text x="140.5" y="37.3" class="gp-air gp-air--live">ON AIR</text>' +
                     '<g class="gpk-saving"><circle cx="111" cy="36" r="1" class="gp-golddot"/><text x="113" y="37.3" class="gp-air gp-air--gold">SAVING</text></g>' +
                     '<g class="gpk-tape"><circle cx="111" cy="36" r="1" class="gp-airdot"/><text x="113" y="37.3" class="gp-air gp-air--live">TAPE</text></g>',
                chips: "",
                screen: lcd("PLAYING LIVE", "gpk-onair") + lcd("SAVING STREAM", "gpk-saving") + lcd("PLAYING TAPE", "gpk-tape"),
                extra: '<circle cx="120" cy="117" r="12" class="gp-ring gpk-ring"/>' +
                       at(128, 108, '<g class="gpa-on" style="--at:0.45"><circle r="4.4" class="gp-golddot"/><path d="M0 -2 V2 M-2 0.4 L0 2.2 L2 0.4" class="gp-white"/></g>') }) +
          at(188, 20, WIFI + '<path d="M0 0 L16 14" class="gp-redline gpa-on" style="--at:0.7"/>') +
          finger(KEY.play[0] + 3, KEY.play[1] + 2, "gpk-hold"),
        // catch a flamingo: it flies in, lands on the wave window, takes a note, writes it in the sky
        radio({ screen: lcd("PLAYING LIVE") }) +
          '<g class="gpk-fly-in">' + bird("fly", -2, -6, 46, 23) + '</g>' +
          '<g class="gpk-stand">' + bird("stand", 128, 58, 24, 38) +
            '<g class="gpa-on" style="--at:0.45"><rect x="146" y="60" width="17" height="8" rx="2.5" class="gp-paper"/><path d="M148.5 62.8 H160 M148.5 65.2 H156" class="gp-line gp-line--soft"/></g></g>' +
          '<g class="gpk-fly-out">' + bird("fly", 128, 52, 46, 23) + '<rect x="166" y="70" width="14" height="6.5" rx="2" class="gp-paper"/></g>' +
          '<path d="M172 34 C182 18 194 34 206 20" class="gp-sky gpk-sky"/><text x="172" y="14" class="gp-script gpa-on" style="--at:0.86">salam!</text>' +
          finger(142, 70, "gpa-tap", 0.35),
        // studio: the door on top opens, a mic comes out, the display says Studio
        radio({ door: '<path d="M0 0 H7 V11 H0 Z" class="gp-doorway"/><g class="gpk-door"><path d="M0 0 H7 V11 H0 Z" class="gp-door"/><circle cx="5.4" cy="5.5" r="0.7" class="gp-inkfill"/></g>',
                screen: lcd("READY TO PLAY", "gpa-off", 0.6) + lcd("STUDIO", "gpa-on", 0.6) }) +
          '<g transform="translate(176 40)"><g class="gpk-mic"><rect x="-5" y="-14" width="10" height="15" rx="5" class="gp-mic"/><path d="M-8 -6 Q0 6 8 -6 M0 0 V8 M-5 8 H5" class="gp-line"/>' +
            '<circle cx="12" cy="-12" r="2" class="gp-airdot"/><text x="16" y="-10" class="gp-air gp-air--live gp-air--big">ON AIR</text></g></g>' +
          finger(156, 22, "gpa-tap", 0.2)
      ];
    }
    var MORE = {
      en: [
        ["One tap starts the live stream; tap again to stop.", "Everyone hears the same song at the same moment, like a real radio.", "The display says On air while you're connected, and Tuning while it catches up."],
        ["Thumbs-down is your dislike: it counts toward skipping the song for everyone.", "When enough listeners dislike it, the song ends early and the next one starts.", "Disliked songs move down a tier and come round less often; disliked a lot, they're blocked."],
        ["Thumbs-up takes back a dislike, and thumbs-down takes back a like: then neither counts.", "It's how listeners shape the station together."],
        ["HQ plays the full-quality sound.", "Saver uses much less data, good on mobile data.", "On a weak connection it drops to Saver by itself, and goes back to HQ once it's steady."],
        ["While it plays, hold Play for 3 seconds: the display shows Saving.", "The last 3 hours stay on your phone.", "If the connection drops, the display shows Tape and it plays on from what it saved, then goes back to live by itself. Hold again to stop."],
        ["Now and then a flamingo flies by and lands on the radio.", "Tap it and write a short note: it carries it off and writes it in the sky for everyone listening.", "Notes are checked before they fly."],
        ["Hosts sign in through the door on top of the radio.", "In the studio they record, upload, plan shows and go live with a chat.", "Curators also see the station's numbers."]
      ],
      fa: [
        ["با یک ضربه پخش زنده شروع می‌شود؛ دوباره بزنید تا متوقف شود.", "همه در یک لحظه یک آهنگ را می‌شنوند، مثل یک رادیوی واقعی.", "تا وقتی وصل هستید نمایشگر «روی آنتن» را نشان می‌دهد."],
        ["انگشت رو به پایین یعنی نپسندیدن: برای رد کردن آهنگ برای همه حساب می‌شود.", "وقتی نپسندیدن‌ها کافی شود، آهنگ زودتر تمام می‌شود و آهنگ بعدی شروع می‌شود.", "آهنگ‌هایی که زیاد رد می‌شوند کمتر پخش می‌شوند."],
        ["انگشت رو به بالا یک نپسندیدن را پس می‌گیرد و انگشت رو به پایین یک پسند را؛ آن وقت هیچ‌کدام حساب نمی‌شود.", "شنونده‌ها این‌طور با هم ایستگاه را می‌سازند."],
        ["HQ صدا را با کیفیت کامل پخش می‌کند.", "کم‌مصرف داده‌ی خیلی کمتری مصرف می‌کند؛ برای اینترنت موبایل مناسب است.", "با اتصال ضعیف خودش کم‌مصرف می‌شود و وقتی اتصال پایدار شد به HQ برمی‌گردد."],
        ["هنگام پخش، دکمه‌ی پخش را ۳ ثانیه نگه دارید؛ نمایشگر «در حال ذخیره» را نشان می‌دهد.", "سه ساعت آخر روی گوشی‌تان می‌ماند.", "اگر اتصال قطع شود، نمایشگر «نوار» را نشان می‌دهد و از همان ذخیره پخش می‌کند، بعد خودش به پخش زنده برمی‌گردد. برای توقف دوباره نگه دارید."],
        ["گاهی فلامینگویی می‌آید و روی رادیو می‌نشیند.", "رویش بزنید و یادداشت کوتاهی بنویسید؛ آن را می‌برد و برای همه‌ی شنونده‌ها در آسمان می‌نویسد.", "یادداشت‌ها پیش از پرواز بررسی می‌شوند."],
        ["مجری‌ها از درِ بالای رادیو وارد می‌شوند.", "در استودیو ضبط می‌کنند، فایل می‌فرستند، برنامه می‌چینند و با گفت‌وگو زنده پخش می‌کنند.", "گرداننده‌ها آمار ایستگاه را هم می‌بینند."]
      ]
    };
    var WORDS = { en: { close: "Close", pause: "Pause", play: "Play" },
                  fa: { close: "بستن", pause: "توقف", play: "پخش" } };
    var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var pop = null, from = null;

    function lang() { return root.getAttribute("lang") === "fa" ? "fa" : "en"; }
    function close(back) {
      if (!pop) return;
      var p = pop, li = from;
      pop = null; from = null;
      p.classList.remove("is-in");
      if (li) li.setAttribute("aria-expanded", "false");
      setTimeout(function () { p.remove(); }, 260);
      if (back && li) li.focus();
    }
    function place(p, li) {
      var r = li.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
      var w = p.offsetWidth, h = p.offsetHeight, m = 12;
      var x = Math.max(m, Math.min(vw - w - m, r.left + r.width / 2 - w / 2));
      var below = r.bottom + 8, above = r.top - h - 8;
      var y = below + h <= vh - m ? below : above >= m ? above : Math.max(m, (vh - h) / 2);
      p.style.left = x.toFixed(0) + "px"; p.style.top = y.toFixed(0) + "px";
      // it grows out of the middle of the entry that was tapped
      p.style.transformOrigin = (r.left + r.width / 2 - x).toFixed(0) + "px " + (r.top + r.height / 2 - y).toFixed(0) + "px";
    }
    function open(li) {
      var i = lis.indexOf(li), CLIPS = clips();
      if (i < 0 || !CLIPS[i]) return;
      var again = from === li;
      close(false);
      if (again) return;
      var L = lang(), W = WORDS[L];
      var p = document.createElement("div");
      p.className = "gp";
      p.setAttribute("role", "dialog");
      p.setAttribute("aria-labelledby", "gp-title");
      p.dir = page.dir || "ltr";
      p.innerHTML =
        '<button type="button" class="gp-x"><svg class="icon"><use href="#i-close"/></svg></button>' +
        '<div class="gp-screen"><svg class="gp-clip" viewBox="30 0 180 135" aria-hidden="true">' +
        '<defs><linearGradient id="gp-brass-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d7b77c"/><stop offset="0.45" stop-color="#c39456"/><stop offset="1" stop-color="#946630"/></linearGradient></defs>' +
        '<g class="gp-scene">' + CLIPS[i] + '</g></svg>' +
        '<div class="gp-time" aria-hidden="true"><i></i></div>' +
        '<button type="button" class="gp-pp"><svg class="icon"><use href="#i-pause"/></svg></button></div>' +
        '<h3 class="gp-title" id="gp-title"></h3><ul class="gp-more"></ul>';
      // a switch (shown from its moment to the end of the loop) gets the keyframes for that moment
      Array.prototype.forEach.call(p.querySelectorAll(".gpa-on, .gpa-off"), function (el) {
        var m = Math.round(parseFloat(el.style.getPropertyValue("--at") || "0.2") * 100);
        el.style.animationName = (el.classList.contains("gpa-on") ? "gp-on-" : "gp-off-") + m;
      });
      p.querySelector(".gp-title").textContent = li.querySelector("b").textContent;
      var ul = p.querySelector(".gp-more");
      MORE[L][i].forEach(function (t) { var x = document.createElement("li"); x.textContent = t; ul.appendChild(x); });
      p.querySelector(".gp-x").setAttribute("aria-label", W.close);
      var pp = p.querySelector(".gp-pp");
      function playing(on) {
        p.classList.toggle("is-paused", !on);
        pp.querySelector("use").setAttribute("href", on ? "#i-pause" : "#i-play");
        pp.setAttribute("aria-label", on ? W.pause : W.play);
      }
      playing(!still);
      pp.addEventListener("click", function () { playing(p.classList.contains("is-paused")); });
      p.querySelector(".gp-x").addEventListener("click", function () { close(true); });
      root.appendChild(p);
      place(p, li);
      pop = p; from = li;
      li.setAttribute("aria-expanded", "true");
      requestAnimationFrame(function () { requestAnimationFrame(function () { p.classList.add("is-in"); }); });
      p.querySelector(".gp-x").focus({ preventScroll: true });
    }

    lis.forEach(function (li) {
      li.tabIndex = 0;
      li.setAttribute("role", "button");
      li.setAttribute("aria-haspopup", "dialog");
      li.setAttribute("aria-expanded", "false");
      li.addEventListener("click", function (e) { if (!e.target.closest("a")) open(li); });
      li.addEventListener("keydown", function (e) {
        if (e.target !== li) return;
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(li); }
      });
    });
    // a tap anywhere else, Esc, or the guide closing puts it away; scrolling the paper or
    // resizing moves it along with its entry (and puts it away once the entry scrolls out)
    document.addEventListener("pointerdown", function (e) {
      if (pop && !pop.contains(e.target) && !(from && from.contains(e.target))) close(false);
    }, true);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && pop) { e.stopPropagation(); close(true); } }, true);
    function follow() {
      if (!pop) return;
      var r = from.getBoundingClientRect(), pr = page.getBoundingClientRect();
      if (r.bottom < pr.top || r.top > pr.bottom) { close(false); return; }
      place(pop, from);
    }
    page.addEventListener("scroll", follow, { passive: true });
    window.addEventListener("resize", follow);
    root.addEventListener("folding", function () { close(false); });           // (Back, with a card open)
    new MutationObserver(function () { if (root.hidden) close(false); }).observe(root, { attributes: true, attributeFilter: ["hidden"] });
  })();

  (function setupGuide() {
    var KEY = "raadio.guide";
    var root = $("guide"), sheet = $("guide-sheet"), page = $("guide-page"), ok = $("guide-ok"), icon = $("guide-icon");
    if (!root || !sheet || !page || !ok || !icon) return;
    var busy = false, layers = [];
    var creases = $("guide-creases");
    guideLanguage(root);
    // only "reduce motion" skips the fold: it is light enough for any phone (it used to be
    // skipped in the lighter mode too, which made the paper just vanish on some devices)
    function still() { return perf.reducedMotion; }
    function seen() { try { return localStorage.getItem(KEY) === "folded"; } catch (e) { return false; } }
    function remember() { try { localStorage.setItem(KEY, "folded"); } catch (e) { /* private mode */ } }
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function play(el, frames, opts) {
      if (!el || typeof el.animate !== "function") return Promise.resolve();
      var a = el.animate(frames, Object.assign({ fill: "forwards" }, opts));
      return new Promise(function (r) { a.onfinish = r; a.oncancel = r; });
    }
    function cancelAll(el) { if (el && el.getAnimations) el.getAnimations().forEach(function (a) { a.cancel(); }); }

    /* ---------- folding ----------
       Fold lines sit a little off-centre (A1, A2, B), so the turned flap lands short of the
       left/top edge and a strip of what's underneath stays in view. */
    var A1 = 0.56, A2 = 0.31, B = 0.55;
    // where the folds leave lines when it's opened again: the second fold also creased the
    // first flap, which lands at 2*A1 - A2 once flat; the last fold crosses the whole width
    // The lines sit on the paper itself (they scroll with it): the folds are made with the
    // paper at its top, so the cross fold is B of the visible height down from the top.
    function placeCreases() {
      if (!creases) return;
      var gl = creases.children;
      gl[0].style.left = A2 * 100 + "%"; gl[1].style.left = A1 * 100 + "%"; gl[2].style.left = (2 * A1 - A2) * 100 + "%";
      creases.style.height = page.scrollHeight + "px";
      gl[3].style.top = Math.round(B * page.clientHeight) + "px";
    }
    function creased(on) { sheet.classList.toggle("is-creased", !!on); }
    // the paper's length changes after it's laid out: switching language, and the Farsi font
    // arriving a moment later make it longer. The fold lines follow, so they run the full
    // length (they used to stop part way down in Farsi)
    if (window.ResizeObserver) {
      var grow = new ResizeObserver(function () { if (!root.hidden) placeCreases(); });
      Array.prototype.forEach.call(page.children, function (c) { if (c !== creases) grow.observe(c); });
    }
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", function () { if (!root.hidden) placeCreases(); });
    // (the paper scrolls if it's taller than the screen; just place the lines and the hint)
    function fit() {
      placeCreases();
      hint();
    }
    function steps(W, H) {
      var a1 = W * A1, a2 = W * A2, b = H * B;
      return [
        { axis: "y", flap: [a1, 0, W - a1, H], keep: [0, 0, a1, H], land: [2 * a1 - W, 0, W - a1, H] },
        { axis: "y", flap: [a2, 0, a1 - a2, H], keep: [0, 0, a2, H], land: [2 * a2 - a1, 0, a1 - a2, H] },
        { axis: "x", flap: [0, b, a2, H - b], keep: [0, 0, a2, b], land: [0, 2 * b - H, a2, H - b] }
      ];
    }
    function rect(e, r) { e.style.left = r[0] + "px"; e.style.top = r[1] + "px"; e.style.width = r[2] + "px"; e.style.height = r[3] + "px"; }
    // show only rectangle r of the page and of each folded layer (layers keep room for their shadow)
    function clipTo(r) {
      var W = sheet.clientWidth, H = sheet.clientHeight;
      function inset(x, y, w, h, room) {
        function side(v) { return v > 0.5 ? v + "px" : -room + "px"; }
        return "inset(" + side(r[1] - y) + " " + side(x + w - r[0] - r[2]) + " " + side(y + h - r[1] - r[3]) + " " + side(r[0] - x) + ")";
      }
      page.style.clipPath = inset(0, 0, W, H, 0);
      layers.forEach(function (l) { l.style.clipPath = inset(l._at[0], l._at[1], l._at[2], l._at[3], 10); });
    }
    function addLayer(st) {
      var l = document.createElement("div");
      l.className = "guide-layer guide-layer--" + st.axis;
      l._at = st.land;
      rect(l, st.land);
      sheet.appendChild(l);
      layers.push(l);
    }
    // a copy of what is showing now (the page and the layers folded so far), cut to the flap
    function snapshot(into, f) {
      var c = page.cloneNode(true);
      c.removeAttribute("id");
      Array.prototype.forEach.call(c.querySelectorAll("[id]"), function (x) { x.removeAttribute("id"); });
      c.classList.add("guide-page--copy");
      c.style.width = sheet.clientWidth + "px";
      c.style.height = sheet.clientHeight + "px";
      c.style.left = (-f[0]) + "px";
      c.style.top = (-f[1]) + "px";
      c.style.clipPath = "none";
      into.appendChild(c);
      layers.forEach(function (l) {
        var k = l.cloneNode(false);
        k.style.clipPath = "none";
        k.style.left = (l._at[0] - f[0]) + "px";
        k.style.top = (l._at[1] - f[1]) + "px";
        into.appendChild(k);
      });
    }
    function makeFlap(st) {
      var f = st.flap, flap = document.createElement("div");
      flap.className = "guide-flap guide-flap--" + st.axis;
      rect(flap, f);
      var front = document.createElement("div");
      front.className = "guide-face guide-face--front";
      snapshot(front, f);
      var back = document.createElement("div");
      back.className = "guide-face guide-face--back guide-face--plain";
      back.style.visibility = "hidden";                // shown only once the flap passes edge-on
      [front, back].forEach(function (face) { var sh = document.createElement("div"); sh.className = "guide-shade"; face.appendChild(sh); });
      flap.appendChild(front);
      flap.appendChild(back);
      sheet.appendChild(flap);
      return flap;
    }
    // One flap turning over the crease. Folding: it swings over, lands, lifts a hair and
    // settles, its shadow growing on the paper below. Unfolding: it peels up slowly, then opens.
    function turn(flap, st, folding, ms) {
      var r = st.axis === "y" ? "rotateY" : "rotateX", sign = st.axis === "y" ? -1 : 1;   // over the front
      function at(d) { return { transform: r + "(" + sign * d + "deg) translateZ(0.5px)" }; }
      var sh = flap.querySelectorAll(".guide-shade");
      var cast = document.createElement("div");
      cast.className = "guide-cast guide-cast--" + st.axis;
      rect(cast, st.land);
      sheet.insertBefore(cast, flap);
      var frames, castFrames, ease = "cubic-bezier(0.42, 0, 0.18, 1)";
      // one smooth swing each way (no bounce at the end: it read as a stutter)
      if (folding) {
        frames = [at(0), at(180)];
        castFrames = [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1, offset: 0.8 }, { opacity: 0.3 }];
        play(sh[0], [{ opacity: 0 }, { opacity: 0.4, offset: 0.5 }, { opacity: 0.4 }], { duration: ms, easing: ease });
        play(sh[1], [{ opacity: 0.3 }, { opacity: 0.3, offset: 0.5 }, { opacity: 0 }], { duration: ms, easing: ease });
      } else {
        frames = [at(180), at(0)];
        castFrames = [{ opacity: 0.3 }, { opacity: 0.9, offset: 0.2 }, { opacity: 0, offset: 0.65 }, { opacity: 0 }];
        play(sh[0], [{ opacity: 0.4 }, { opacity: 0.4, offset: 0.5 }, { opacity: 0 }], { duration: ms, easing: ease });
        play(sh[1], [{ opacity: 0 }, { opacity: 0.3, offset: 0.5 }, { opacity: 0.3 }], { duration: ms, easing: ease });
      }
      // Which side shows is switched by hand at the edge-on moment (90°), not left to
      // backface-visibility: some browsers (Safari) draw a face's own layers through it
      // anyway, which showed the printed side mirrored through the back of the paper.
      // The easing is on the whole effect, so offset 0.5 is exactly the 90° point.
      var faces = flap.querySelectorAll(".guide-face");
      // (opacity and visibility both, so no browser can show the hidden side: Firefox too)
      var first = [{ opacity: 1, visibility: "visible" }, { opacity: 1, visibility: "visible", offset: 0.5 },
                   { opacity: 0, visibility: "hidden", offset: 0.5 }, { opacity: 0, visibility: "hidden" }];
      var second = [{ opacity: 0, visibility: "hidden" }, { opacity: 0, visibility: "hidden", offset: 0.5 },
                    { opacity: 1, visibility: "visible", offset: 0.5 }, { opacity: 1, visibility: "visible" }];
      play(faces[0], folding ? first : second, { duration: ms, easing: ease });    // the printed side
      play(faces[1], folding ? second : first, { duration: ms, easing: ease });    // the back
      play(cast, castFrames, { duration: ms, easing: ease });
      return play(flap, frames, { duration: ms, easing: ease }).then(function () { cast.remove(); });
    }
    function clearLayers() {
      layers.forEach(function (l) { l.remove(); });
      layers = [];
      Array.prototype.forEach.call(sheet.querySelectorAll(".guide-flap, .guide-cast"), function (f) { f.remove(); });
      page.style.clipPath = "";
    }
    function foldedState() {
      var list = steps(sheet.clientWidth, sheet.clientHeight);
      clearLayers();
      list.forEach(addLayer);
      clipTo(list[2].keep);
    }
    function fold() {
      var list = steps(sheet.clientWidth, sheet.clientHeight), chain = Promise.resolve();
      list.forEach(function (st, i) {
        chain = chain.then(function () {
          var flap = makeFlap(st);
          clipTo(st.keep);
          sfx.paper(i ? 520 : 620, true);
          return turn(flap, st, true, i ? 520 : 620).then(function () {
            addLayer(st);
            clipTo(st.keep);
            flap.remove();
            return wait(i ? 30 : 140);      // a beat after the first fold, to see what peeks out
          });
        });
      });
      return chain;
    }
    function unfold() {
      var W = sheet.clientWidth, H = sheet.clientHeight, list = steps(W, H), chain = Promise.resolve();
      list.slice().reverse().forEach(function (st, j) {
        var i = 2 - j;
        chain = chain.then(function () {
          layers.pop().remove();
          var flap = makeFlap(st);
          flap.style.transform = st.axis === "y" ? "rotateY(-180deg)" : "rotateX(180deg)";
          sfx.paper(i ? 480 : 580, false);
          return turn(flap, st, false, i ? 480 : 580).then(function () {
            clipTo(i ? list[i - 1].keep : [0, 0, W, H]);
            flap.remove();
          });
        });
      });
      return chain.then(clearLayers);
    }

    // the page scrolls when it's taller than the screen: a soft fade at the bottom says so
    function hint() { sheet.classList.toggle("can-scroll", page.scrollHeight - page.clientHeight - page.scrollTop > 8); }
    page.addEventListener("scroll", hint, { passive: true });
    window.addEventListener("resize", function () { if (!root.hidden && !busy) fit(); });
    // folding starts from the top of the paper
    function toTop() {
      if (page.scrollTop < 2) return Promise.resolve();
      try { page.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) { page.scrollTop = 0; }
      var t0 = Date.now();
      return new Promise(function (r) {
        (function check() { if (page.scrollTop < 2 || Date.now() - t0 > 700) { page.scrollTop = 0; r(); } else requestAnimationFrame(check); })();
      });
    }

    // the folded paper (the top-left A2 x B of the sheet) moving to a point on screen
    function packetTo(x, y, scale) {
      var b = sheet.getBoundingClientRect();
      var pw = b.width * A2, ph = b.height * B;
      return "translate(" + (x - (b.left + pw / 2 * scale)) + "px," + (y - (b.top + ph / 2 * scale)) + "px) scale(" + scale + ")";
    }
    function centre(el) { var b = el.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }

    // where the guide key sits, and how small the folded paper must get to match it
    function iconSpot() {
      var was = icon.hidden;
      icon.style.visibility = "hidden";
      icon.hidden = false;
      var b = icon.getBoundingClientRect();
      icon.hidden = was;
      icon.style.visibility = "";
      var s = sheet.getBoundingClientRect();
      var k = Math.min(b.width / (s.width * A2 || 1), b.height / (s.height * B || 1));
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, k: Math.max(0.05, Math.min(1, k * 1.15)) };
    }
    function backdrop(on, ms) {
      var cs = getComputedStyle(root), blur = cs.backdropFilter || cs.webkitBackdropFilter;
      var full = { backgroundColor: cs.backgroundColor }, none = { backgroundColor: "rgba(0,0,0,0)" };
      if (blur && blur !== "none") { full.backdropFilter = full.webkitBackdropFilter = blur; none.backdropFilter = none.webkitBackdropFilter = "blur(0px)"; }
      return play(root, on ? [none, full] : [full, none], { duration: ms });
    }
    // the little sketches only move while they're on screen
    if ("IntersectionObserver" in window) {
      var inView = new IntersectionObserver(function (list) {
        list.forEach(function (en) { en.target.classList.toggle("is-seen", en.isIntersecting); });
      }, { root: page, threshold: 0.15 });
      Array.prototype.forEach.call(page.querySelectorAll(".guide-entries li, .guide-hero"), function (el) { inView.observe(el); });
    } else {
      Array.prototype.forEach.call(page.querySelectorAll(".guide-entries li, .guide-hero"), function (el) { el.classList.add("is-seen"); });
    }

    // the paper over the radio (from the moment it opens until it's folded away)
    new MutationObserver(function () { guideUp = !root.hidden; }).observe(root, { attributes: true, attributeFilter: ["hidden"] });
    guideUp = !root.hidden;
    // The open paper is a step in the browser's history, so Back (Android's button, the swipe
    // from the edge) folds it away instead of leaving the radio. Closed by its own button, the
    // step is taken out again.
    // Chrome passes over such a step until something on the page has been tapped, so on a first
    // visit, with the paper up by itself, Back left the radio. On Android it has a signal of its
    // own for Back (CloseWatcher), which works from the start: there that takes the step's place.
    var step = false, backed = false, watcher = null;
    var WATCH = /Android/i.test(navigator.userAgent) && "CloseWatcher" in window;
    function stepped() { try { return !!(history.state && history.state.guide); } catch (e) { return false; } }
    function stepOn() {
      if (step || watcher) return;
      if (WATCH) {
        try {
          watcher = new CloseWatcher();
          watcher.onclose = function () {
            watcher = null;
            if (busy) backed = true; else close({});
          };
          return;
        } catch (e) { watcher = null; }
      }
      try { if (!stepped()) history.pushState({ guide: 1 }, ""); step = true; } catch (e) { /* ignore */ }
    }
    function stepOff() {
      if (watcher) { var w = watcher; watcher = null; w.onclose = null; w.destroy(); return; }
      if (!step) return;
      step = false;
      if (stepped()) { try { history.back(); } catch (e) { /* ignore */ } }
    }
    window.addEventListener("popstate", function (e) {
      if (stepped()) { if (root.hidden && !busy) open(false); return; }      // (Forward)
      if (!step) return;
      step = false;
      if (busy) backed = true;                       // (still unfolding: closed once it's open)
      else close({}, e.hasUAVisualTransition);
    });

    // swiped: the browser has already slid the paper away, so it's simply gone
    function close(e, swiped) {
      if (busy || root.hidden) return;
      busy = true;
      remember();
      stepOff();
      root.dispatchEvent(new Event("folding"));
      var byKeys = !e || e.type === "keydown" || e.detail === 0;   // keyboard: move focus on to the key
      var done = function () {
        root.hidden = true;
        root.classList.remove("is-folding");
        sheet.classList.remove("is-flying");
        [sheet, root, ok].forEach(cancelAll);
        clearLayers();
        icon.hidden = false;
        busy = false;
        if (byKeys) { try { icon.focus({ preventScroll: true }); } catch (x) { /* ignore */ } }
      };
      if (swiped) { done(); return; }
      if (still()) { play(root, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-in" }).then(done, done); return; }
      // the button goes first, so only the paper is moving
      play(ok, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.92)" }], { duration: 180, easing: "ease-in" });
      toTop().then(function () { root.classList.add("is-folding"); return fold(); }).then(function () { return wait(120); }).then(function () {
        // the folded paper flies to the guide key, shrinking to its size, and fades into it
        var t = iconSpot();
        sheet.classList.add("is-flying");
        sfx.whisk(560);
        backdrop(false, 620);
        play(sheet, [
          { transformOrigin: "0 0", transform: "none", opacity: 1 },
          { transformOrigin: "0 0", transform: packetTo(t.x, t.y, t.k * 1.6), opacity: 1, offset: 0.7 },
          { transformOrigin: "0 0", transform: packetTo(t.x, t.y, t.k), opacity: 0 }
        ], { duration: 640, easing: "cubic-bezier(0.55, 0, 0.35, 1)" });
        return wait(430);
      }).then(function () {
        icon.hidden = false;
        play(icon, [{ opacity: 0, transform: "scale(0.85)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "ease-out" });
        return wait(230);
      }).then(done, done);
    }

    function open(fromIcon) {
      if (busy) return;
      busy = true;
      stepOn();
      var start = fromIcon && !still() ? centre(icon) : null;
      root.hidden = false;
      clearLayers();
      page.scrollTop = 0;
      fit();
      var done = function () {
        root.classList.remove("is-folding");
        [sheet, root, ok, icon].forEach(cancelAll);
        icon.hidden = true;
        busy = false;
        page.scrollTop = 0;
        hint();
        try { ok.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        if (backed) { backed = false; close({}); }
      };
      if (!start) {
        // opened by itself (a first visit) or with reduced motion: the paper fades in and,
        // unless motion is reduced, rises into place
        creased(seen()); icon.hidden = true;
        play(root, still() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: "translateY(18px) scale(0.97)" }, { opacity: 1, transform: "none" }],
             { duration: still() ? 200 : 460, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }).then(done, done);
        return;
      }
      creased(true);                                  // it was folded: the lines unfold with it
      page.scrollTop = 0;
      root.classList.add("is-folding");
      // the key fades out; the folded paper fades in where it was, comes up and unfolds
      play(icon, [{ opacity: 1 }, { opacity: 0, transform: "scale(0.7)" }], { duration: 220 });
      foldedState();
      var spot = iconSpot(), from = packetTo(start[0], start[1], spot.k);
      sfx.whisk(460);
      backdrop(true, 420);
      play(ok, [{ opacity: 0 }, { opacity: 0 }], { duration: 1 });       // the button waits for the paper
      play(sheet, [
        { transformOrigin: "0 0", transform: from, opacity: 0 },
        { transformOrigin: "0 0", transform: from, opacity: 1, offset: 0.3 },
        { transformOrigin: "0 0", transform: "none", opacity: 1 }
      ], { duration: 560, easing: "cubic-bezier(0.3, 0, 0.2, 1)" })
        .then(function () { cancelAll(sheet); icon.hidden = true; return unfold(); })
        .then(function () { return play(ok, [{ opacity: 0, transform: "scale(0.92)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: "ease-out" }); })
        .then(done, done);
    }

    ok.addEventListener("click", close);
    icon.addEventListener("click", function () { open(true); });
    root.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.preventDefault(); close(e); } });

    // ?guide (the links from the guide's own pages, /guide/ and /fa/guide/) opens it straight away
    var ask = new URLSearchParams(location.search).has("guide");
    if (seen() && !ask) {
      icon.hidden = false;
      if (stepped()) history.back();                 // (reloaded with the paper open: it isn't now)
    }
    else setTimeout(function () { if (!flipped) open(false); }, 800);
  })();

  // Features this device can't use stay out of the guide: no flamingo ever visits with
  // reduced motion, and keeping the stream for later needs the browser's storage
  // (IndexedDB). Everything else works on every device, the weakest included.
  (function guideFit() {
    var keep = document.querySelector(".guide-entries .guide-keep"), fly = document.querySelector(".guide-entries .guide-flamingo");
    if (keep && !window.indexedDB) keep.hidden = true;
    if (fly && perf.reducedMotion) fly.hidden = true;
  })();

  // Speakers, headsets, car stereos and the lock-screen notification all go through this
  function setupMediaSession() {
    if (!("mediaSession" in navigator)) return;
    var ms = navigator.mediaSession;
    function set(action, fn) { try { ms.setActionHandler(action, fn); } catch (e) { /* unsupported action */ } }
    set("play", function () { engine.play(); });
    // (in the background a pause is often Safari's, not the listener's: another tab took the
    // sound. It holds the radio, as a call does, instead of stopping it; see engine.hold)
    // A pause that comes with the radio already stopped or held is a press to resume, in
    // Chrome (Android's included, and Edge, Samsung Internet): there the page hears play and
    // pause only from a person (a headset, the notification, a keyboard), never from the
    // phone itself. Chrome tells the phone it's paused only once no player of the page is
    // left counted as playing, and one left over after a pause (a stream crossfading out, the
    // parked hum) kept it "playing": the first press after a pause came as pause again and
    // did nothing, and resuming took two presses. (Not Safari or Firefox: they send pause on
    // their own too, when another tab or app takes the sound, and that must not start it.)
    var CHROMIUM = (function () { try { var u = navigator.userAgent; return /Chrome\/|Chromium\//.test(u) && !/iPhone|iPad|iPod/.test(u); } catch (e) { return false; } })();
    // (an iPhone's and iPad's pause comes from the lock screen or a headset too: theirs to
    // end. A Mac's Safari sends one when another tab takes the sound: that one comes back)
    var BY_HAND = CHROMIUM || /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    set("pause", function () {
      if (CHROMIUM && (!engine.isOn() || engine.isHeld())) engine.play();
      else if (!(document.hidden && engine.hold(BY_HAND))) engine.stop();
    });
    set("stop", function () { engine.stop(); });
    // ⏭ dislikes the song, ⏮ likes it (the cover says which is which: a page can't put its own
    // buttons or icons in the notification, only the standard ones)
    // (Paused by the phone, there's no song to like or dislike: either one brings the radio back,
    // see KEEP_AWAKE)
    function back() { if (!engine.isHeld()) return false; engine.back(); return true; }
    set("nexttrack", function () { if (!back()) voteSkip("headset"); });
    set("previoustrack", function () {
      if (back()) return;
      var b = $("save-btn");                         // (the like key: it says what it did)
      if (b && !b.hidden && !b.disabled) b.click();
    });
    set("seekbackward", null);
    set("seekforward", null);
    set("seekto", null);
    updateMeta(nameOf(ui.songName), nameOf(ui.artistName));
  }
  // The lock screen, notification and car display: the song and artist, "Raadio · Live"
  // (or the show's name) underneath, and a cover made for each song: the flamingo, the
  // title and artist, and an ON AIR mark, in the radio's own colours. The plain icon stays
  // as a fallback for systems that won't take a drawn picture.
  var metaShow = false, covers = {}, coverKeys = [], metaWant = "";
  // a canvas kept in plain memory: these pictures are read back as files, and reading one off the
  // graphics chip held the whole page up meanwhile (0.1-0.4 s at each new song on a slow phone,
  // just as its name came up)
  function plain2d(cv) { return cv.getContext("2d", { willReadFrequently: true }); }
  function cover(title, artist, show) {
    var key = title + "|" + artist + "|" + show;
    if (!covers[key]) covers[key] = draw(title, artist, show, key);
    return covers[key];
  }
  function draw(title, artist, show, key) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = img.onerror = function () {
        try {
          var N = 512, cv = document.createElement("canvas"), x = plain2d(cv);
          cv.width = cv.height = N;
          var bg = x.createLinearGradient(0, 0, N, N);
          bg.addColorStop(0, "#f4efe6"); bg.addColorStop(1, "#e2d9ca");
          x.fillStyle = bg; x.fillRect(0, 0, N, N);
          // the brass name plate across the top, with the flamingo on it
          var g = x.createLinearGradient(0, 40, 0, 190);
          g.addColorStop(0, "#d3a868"); g.addColorStop(0.5, "#b8894b"); g.addColorStop(1, "#946a33");
          x.fillStyle = g;
          rr(x, 36, 40, N - 72, 150, 26); x.fill();
          x.strokeStyle = "rgba(255,240,210,0.55)"; x.lineWidth = 3; rr(x, 37.5, 41.5, N - 75, 147, 25); x.stroke();
          if (img.naturalWidth) x.drawImage(img, 56, 52, 126, 126);
          x.fillStyle = "#4a3416";
          x.font = "800 58px Mulish, system-ui, sans-serif"; x.textBaseline = "alphabetic";
          x.fillText("RAADIO", 196, 142);
          x.font = "700 20px Mulish, system-ui, sans-serif";
          x.fillText("EST. FREQUENCY", 200, 88);
          // the song, up to two lines, then the artist
          x.fillStyle = "#26241f"; x.textBaseline = "top";
          var size = 46; x.font = "800 " + size + "px Mulish, system-ui, sans-serif";
          var lines = wrap(x, title, N - 96, 2);
          if (lines.length > 1 && x.measureText(lines[1]).width > N - 96) lines[1] = lines[1].slice(0, -1);
          var y = 236;
          lines.forEach(function (l) { x.fillText(l, 48, y); y += size + 8; });
          x.fillStyle = "#6f675c"; x.font = "600 32px Mulish, system-ui, sans-serif";
          x.fillText(wrap(x, artist, N - 96, 1)[0] || "", 48, y + 10);
          // ON AIR, like the light on the radio
          x.fillStyle = "#c2416b"; x.beginPath(); x.arc(60, 452, 10, 0, Math.PI * 2); x.fill();
          x.fillStyle = "#835d2a"; x.font = "800 22px Mulish, system-ui, sans-serif"; x.textBaseline = "middle";
          x.fillText(show ? "ON AIR · LIVE SHOW" : "ON AIR", 82, 453);
          // which button is which (the notification draws them its own way: ⏮ and ⏭)
          if (!show) {
            keyChip(x, 184, "prev", false, "LIKE");
            keyChip(x, 324, "next", true, "DISLIKE");
          }
          // (iPhones show small artwork more reliably: a 128 px copy goes along with it)
          var sm = document.createElement("canvas"); sm.width = sm.height = 128;
          plain2d(sm).drawImage(cv, 0, 0, 128, 128);
          var small = null;
          try { small = sm.toDataURL("image/png"); } catch (e) { /* ignore */ }
          cv.toBlob(function (b) {
            if (!b) { resolve(null); return; }
            var u = { big: URL.createObjectURL(b), small: small };
            // keep the last few (the lock screen may still be showing one); let older ones go
            coverKeys.push(key);
            while (coverKeys.length > 4) {
              var old = coverKeys.shift();
              Promise.resolve(covers[old]).then(function (ou) { if (ou) URL.revokeObjectURL(ou.big); });
              delete covers[old];
            }
            resolve(u);
          }, "image/png");
        } catch (e) { resolve(null); }
      };
      img.src = "icons/flamingo-512.png";
    });
    // a little brass-edged chip: the notification's button (⏮ or ⏭) and what it does here
    // the thumb: a brass disc with a white hand on it, thumb up (or down: turned over)
    function thumbBadge(c, cx, cy, r, down) {
      c.fillStyle = "#835d2a"; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
      c.save();
      c.translate(cx, cy); if (down) c.rotate(Math.PI);
      var k = r * 1.25 / 24; c.scale(k, k); c.translate(-12, -12.4);
      c.fillStyle = "#fff8ec";
      c.beginPath();                                       // the cuff
      c.moveTo(2.5, 10.5); c.lineTo(5.5, 10.5); c.lineTo(5.5, 21); c.lineTo(2.5, 21); c.closePath();
      c.moveTo(7.5, 10.5);                                 // the hand, its thumb up
      c.lineTo(11.4, 3.4); c.bezierCurveTo(12.3, 1.8, 15, 2.4, 14.8, 4.6);
      c.lineTo(14.2, 8.8); c.lineTo(19.6, 8.8);
      c.bezierCurveTo(21.2, 8.8, 22.3, 10.2, 21.9, 11.7);
      c.lineTo(20.1, 19.4); c.bezierCurveTo(19.8, 20.4, 19, 21, 18, 21);
      c.lineTo(7.5, 21); c.closePath();
      c.fill();
      c.strokeStyle = "#835d2a"; c.lineWidth = 0.9; c.lineCap = "round";   // (where the fingers meet)
      c.beginPath(); c.moveTo(15.2, 12.5); c.lineTo(20.8, 12.5); c.moveTo(15.2, 16); c.lineTo(20, 16); c.stroke();
      c.restore();
    }
    function keyChip(c, x0, which, down, word) {
      var y0 = 430, w = which === "prev" ? 128 : 150, h = 46;
      c.fillStyle = "rgba(131,93,42,0.12)"; rr(c, x0, y0, w, h, 23); c.fill();
      c.strokeStyle = "rgba(131,93,42,0.55)"; c.lineWidth = 2; rr(c, x0 + 1, y0 + 1, w - 2, h - 2, 22); c.stroke();
      c.fillStyle = "#835d2a";
      var cx = x0 + 22, cy = y0 + h / 2;                 // ⏮ / ⏭, drawn: a bar and a triangle
      c.beginPath();
      if (which === "prev") { c.rect(cx - 9, cy - 8, 3, 16); c.moveTo(cx + 8, cy - 8); c.lineTo(cx - 5, cy); c.lineTo(cx + 8, cy + 8); }
      else { c.rect(cx + 6, cy - 8, 3, 16); c.moveTo(cx - 8, cy - 8); c.lineTo(cx + 5, cy); c.lineTo(cx - 8, cy + 8); }
      c.closePath(); c.fill();
      thumbBadge(c, x0 + 54, cy, 15, down);
      c.fillStyle = "#835d2a"; c.textBaseline = "middle";
      c.font = "800 18px Mulish, system-ui, sans-serif";
      c.fillText(word, x0 + 75, cy + 1);
    }
    function rr(c, x0, y0, w, h, r) {
      c.beginPath(); c.moveTo(x0 + r, y0); c.arcTo(x0 + w, y0, x0 + w, y0 + h, r); c.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
      c.arcTo(x0, y0 + h, x0, y0, r); c.arcTo(x0, y0, x0 + w, y0, r); c.closePath();
    }
    function wrap(c, text, w, max) {
      var words = String(text || "").split(/\s+/), out = [], line = "";
      words.forEach(function (wd) {
        var t = line ? line + " " + wd : wd;
        if (c.measureText(t).width <= w || !line) line = t; else { out.push(line); line = wd; }
      });
      if (line) out.push(line);
      if (out.length > max) { out = out.slice(0, max); out[max - 1] = out[max - 1].replace(/\s*\S*$/, "") + "…"; }
      return out.map(function (l) { while (c.measureText(l).width > w && l.length > 2) l = l.slice(0, -2) + "…"; return l; });
    }
  }
  // The song's own cover (the server has it for some songs), once it has come in: the
  // notification shows it. Without one, or if it won't load, the drawn one as before.
  var songCover = { title: null, url: null, art: null };
  function setSongCover(title, url) {
    if (songCover.title === title && songCover.url === url) return;
    var mine = { title: title, url: url, art: null }, old = songCover;
    songCover = mine;
    if (coverMoment) coverMoment(null);
    if (old.art) setTimeout(function () { URL.revokeObjectURL(old.art); }, 60000);   // (the lock screen may still show it)
    if (!url || !window.fetch) return;
    fetch(url).then(function (r) { if (!r.ok) throw new Error("no cover"); return r.blob(); }).then(function (b) {
      var u = URL.createObjectURL(b), im = new Image();
      im.onload = function () {
        // (as a PNG, and with no icons beside it: Chrome on Android takes a PNG over a JPEG, so
        // it showed the flamingo icon instead)
        var cv = document.createElement("canvas"), sm = document.createElement("canvas");
        cv.width = cv.height = 512; sm.width = sm.height = 128;
        plain2d(cv).drawImage(im, 0, 0, 512, 512);
        plain2d(sm).drawImage(cv, 0, 0, 128, 128);
        URL.revokeObjectURL(u);
        cv.toBlob(function (png) {
          if (!png || songCover !== mine) return;
          mine.small = sm.toDataURL("image/png");
          mine.art = URL.createObjectURL(png);
          if (nameOf(ui.songName) === title) { metaWant = null; updateMeta(title, nameOf(ui.artistName)); }
          if (coverMoment) coverMoment(mine);
        }, "image/png");
      };
      im.onerror = function () { URL.revokeObjectURL(u); };
      im.src = u;
    }).catch(function () { /* the drawn one */ });
  }
  function updateMeta(title, artist, show) {
    if (!("mediaSession" in navigator) || !window.MediaMetadata) return;
    if (show !== undefined) metaShow = !!show;
    var album = metaShow ? "Raadio · Live show" : "Raadio · Live radio";
    var icons = [
      { src: "icons/flamingo-192.png", sizes: "192x192", type: "image/png" },
      { src: "icons/flamingo-512.png", sizes: "512x512", type: "image/png" }
    ];
    function set(art) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: title || "Raadio", artist: artist || "Raadio", album: album,
          artwork: songCover.art && songCover.title === title ? [{ src: songCover.art, sizes: "512x512", type: "image/png" }, { src: songCover.small, sizes: "128x128", type: "image/png" }] : art ? [{ src: art.big, sizes: "512x512", type: "image/png" }]
            .concat(art.small ? [{ src: art.small, sizes: "128x128", type: "image/png" }] : []).concat(icons) : icons
        });
      } catch (e) { /* ignore */ }
    }
    var key = title + "|" + artist + "|" + metaShow;
    metaWant = key;
    set(null);
    var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    // (the picture a moment later: the new song's name is on screen first)
    fonts.then(function () { return new Promise(function (go) { setTimeout(go, 150); }); }).then(function () { return metaWant === key ? cover(title, artist, metaShow) : null; }).then(function (u) {
      if (u && metaWant === key) set(u);                 // (still the song on air)
    });
  }

