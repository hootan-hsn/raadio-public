  /* ---------------- Flamingos on the page ----------------
     While you listen, now and then a flamingo flies in and lands on the radio (on the
     waveform window, or the name plate) for a few seconds, then takes off again. Catch it
     (tap it) and you can give it a short note: the server keeps it for two hours (one when seven are waiting), and now
     and then a flamingo flies across everyone's screen skywriting one of the notes. */
  var flamingos = (function () {
    var layer = $("fl-layer"), back = $("fl-back"), dlg = $("catch-dialog");
    if (!layer || !dlg) return { sky: function () {} };
    var timer = 0, out = [], skyOpen = true;     // visitors on screen now (up to two)
    // How long this listener has been listening, without a break (0..1 over the first
    // 40 minutes): the longer you stay, the more flamingos come round
    var listenSince = 0;
    function loyalty() { return listenSince ? Math.min(1, (Date.now() - listenSince) / 2400000) : 0; }
    function allowed() {
      return skyOpen && !perf.reducedMotion && !document.hidden && !flipped &&
             !document.querySelector("dialog[open]") && $("guide").hidden;
    }

    // Every bird lives in a 100 x 100 box with its feet at the bottom middle; the flying and
    // the standing drawing are both in it and cross-fade, so landing and taking off are one
    // smooth change instead of a jump between two pictures of different sizes
    var BOX = 100, FW = 120, FH = 60;
    // The time of year: "xmas" (15 Dec - 2 Jan): some of them wear Christmas hats, and now
    // and then one comes by to wish everyone a merry Christmas; "nowruz"
    // (the Persian new year, 13 Mar to Sizdah Bedar, 2 Apr): now and then a black flamingo
    // comes by to wish everyone a happy Nowruz, and two of them tie grass together, the way
    // people tie sabzeh on Sizdah Bedar for a wish. (window.raadioSeason: the page tests)
    // Also: "yalda" (Shab-e Yalda, the longest night, 20-22 Dec): every fourth visit, from the
    // second on, brings a pomegranate, and Christmas goes on in between (festive).
    function season() {
      if (typeof window.raadioSeason === "string") return window.raadioSeason;
      var d = new Date(), m = d.getMonth() + 1, day = d.getDate();
      if (m === 12 && day >= 20 && day <= 22) return "yalda";
      if ((m === 12 && day >= 15) || (m === 1 && day <= 2)) return "xmas";
      if ((m === 3 && day >= 13) || (m === 4 && day <= 2)) return "nowruz";
      return "";
    }
    // Christmas hats and greetings: Yalda's three days are in the middle of them
    function festive(sea) { return sea === "xmas" || sea === "yalda"; }
    // Every flamingo off the radio's screen is this one size: flying in, perched, peeking over
    // the top, circling the radio, taking off (the ones on the screen are SCREEN_S)
    var BIRD_S = 0.9;
    var LINGER = 1000;     // how much longer than it used to, each visit stays on the page
    function bez(a, c, b, t) { var u = 1 - t; return u * u * a + 2 * u * t * c + t * t * b; }
    function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
    function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
    function easeIn(t) { return t * t * t; }
    function rectOf(el) { var r = el && el.getBoundingClientRect(); return r && r.width ? r : null; }
    function card() { return rectOf(document.querySelector(".face--front")); }
    function pick(list) { return list[Math.floor(Math.random() * list.length)]; }

    // One flamingo on screen: its own button, position and animation, so two can be out at once
    function Visitor() {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "fl-bird is-flying";
      b.setAttribute("aria-label", "Catch the flamingo");
      b.innerHTML = '<span class="fl-pose fl-pose--fly">' + flamingoArt.svgFlying() + '</span>' +
                    '<span class="fl-pose fl-pose--stand">' + flamingoArt.svgStanding() + '</span>' +
                    '<span class="fl-zz" aria-hidden="true"><i>z</i><i>z</i><i>z</i></span>';
      b.style.setProperty("--s", String(BIRD_S));
      var v = { el: b, raf: 0, x: null, y: null, t: 0, rot: 0, flip: false, s: BIRD_S, sink: 0, gliding: false, extra: "", done: false };
      if (festive(season()) && (Math.random() < 0.55 || window.raadioSeason === "xmas")) {
        Array.prototype.forEach.call(b.querySelectorAll("svg.fl"), function (sv) { sv.classList.add("has-hat"); });
      }
      b.addEventListener("click", function (e) { e.preventDefault(); caught(v); });
      // (each bird blinks and beats its wings in its own time, so two never move as one)
      Array.prototype.forEach.call(b.querySelectorAll(".fl-eye"), function (e) { e.style.animationDelay = (-Math.random() * 4.2).toFixed(2) + "s"; });
      var beat = (-Math.random() * 0.5).toFixed(2);
      Array.prototype.forEach.call(b.querySelectorAll(".fl-wing--near, .fl-flybody"), function (e) { e.style.animationDelay = beat + "s"; });
      Array.prototype.forEach.call(b.querySelectorAll(".fl-wing--far"), function (e) { e.style.animationDelay = (beat - 0.07).toFixed(2) + "s"; });
      // a note sung, a feather let go, the glint off new sunglasses: right on the move's cue
      b.addEventListener("flmark", function (e) {
        if (v.done) return;
        if (e.detail === "note") note(v);
        else if (e.detail === "feather") feather(v);
        else if (e.detail === "shades-on") sparkle(v);
      });
      layer.appendChild(b);
      return v;
    }
    // Feet at (x, y). `lean` (degrees) holds a set angle; without it the bird leans into its
    // path: nose down as it drops, up as it climbs. It glides, wings held out, while it's
    // coming down steadily and beats them otherwise. `s` scales it (further away, smaller).
    // Smoothing goes by time, so it looks the same at 60 or 120 frames a second.
    function place(v, x, y, flip, lean, s) {
      var now = performance.now(), dt = v.t ? Math.min(80, Math.max(1, now - v.t)) : 16;
      var k = 1 - Math.exp(-dt / (v.el.classList.contains("is-standing") ? 60 : 120));   // (on its feet it straightens up quicker)
      v.t = now;
      var want = 0, glide = false;
      if (lean !== undefined) want = lean;
      else if (v.x !== null) {
        var dx = x - v.x, dy = y - v.y;
        want = Math.abs(dx) + Math.abs(dy) > 0.3 ? Math.max(-22, Math.min(22, Math.atan2(dy, Math.abs(dx) + 0.01) * 57.3 * 0.55)) : v.rot;
        v.sink += (dy * 16 / dt - v.sink) * k;      // how fast it's coming down (px a frame, smoothed)
        glide = v.sink > (v.gliding ? 0.5 : 1.1);   // (a little hysteresis: no flickering between the two)
      }
      if (v.el.classList.contains("is-standing")) glide = false;
      if (glide !== v.gliding) { v.gliding = glide; v.el.classList.toggle("is-gliding", glide); }
      v.rot += (want - v.rot) * k;
      if (s !== undefined && Math.abs(s - v.s) > 0.002) { v.s = s; v.el.style.setProperty("--s", s.toFixed(3)); }
      // turning round: it swivels (narrowing side-on, then opening out the other way) instead
      // of flipping in one frame
      var face = flip ? -1 : 1;
      if (v.fs == null || v.x === null) v.fs = face;
      else { v.fs += (face - v.fs) * (1 - Math.exp(-dt / 55)); if (Math.abs(face - v.fs) < 0.01) v.fs = face; }
      var left = v.fs < 0;
      if (v.shownLeft !== left) { v.shownLeft = left; v.el.setAttribute("data-left", left ? "1" : ""); }
      v.x = x; v.y = y; v.flip = flip;
      v.el.style.transform = "translate(" + (x - BOX / 2).toFixed(1) + "px," + (y - BOX).toFixed(1) + "px)" +
        (v.fs !== 1 ? " scaleX(" + v.fs.toFixed(3) + ")" : "") + (Math.abs(v.rot) > 0.2 ? " rotate(" + v.rot.toFixed(1) + "deg)" : "");
    }
    // on the near side of the radio (over it) or the far side (behind it)
    function side(v, front) {
      var want = front ? layer : back;
      if (want && v.el.parentNode !== want) want.appendChild(v.el);
    }
    // standing or flying, and what it's doing ("is-flaring", "is-sleeping"...)
    function pose(v, name, extra) {
      extra = extra || "";
      var cls = "fl-bird is-" + name + (extra ? " " + extra : "") + (v.gliding && name === "flying" ? " is-gliding" : "") + (v.black ? " is-black" : "");
      if (v.el.className !== cls) { v.el.className = cls; neckFor(v, name, extra); }
    }
    // standing, everything the neck does goes through its joint at the chest: fishing, asleep,
    // walking, dancing, or just looking about; flying, it rests
    function neckFor(v, name, extra) {
      var want = null;
      if (name === "standing") {
        var map = [["is-landing", "land"], ["is-crouching", "crouch"], ["is-fishing", "fish"], ["is-planting", "plant"], ["is-sleeping", "sleep"], ["is-walking", "walk"], ["is-dancing", "dance"], ["is-shades", "shades"],
                   ["is-preening", "preen"], ["is-singing", "sing"], ["is-heart", "heart"], ["is-kiss", "kiss"], ["is-volley", "volley"]];
        want = "idle";
        for (var m = 0; m < map.length; m++) if (new RegExp("\\b" + map[m][0] + "\\b").test(extra)) { want = map[m][1]; break; }
      }
      if (want === (v.neck || null)) return;
      v.neck = want;
      try { flamingoArt.act(v.el.querySelector(".fl-pose--stand .fl"), want); } catch (e) { /* the drawing just stays as it is */ }
    }
    function has(v, c) { return v.el.classList.contains(c); }
    // the drawing that's showing, for things placed beside it (a speech bubble, stars)
    function body(v) { return rectOf(v.el.querySelector(has(v, "is-standing") ? ".fl-pose--stand" : ".fl-pose--fly")) || v.el.getBoundingClientRect(); }
    // runs steps one after another: each is [duration ms, function (k 0..1)]. Anything going
    // wrong ends the visit cleanly, so a stuck bird can never stop the visits for good.
    function run(v, steps) {
      var i = 0, t0 = performance.now();
      function frame(t) {
        v.raf = 0;
        if (v.done) return;
        try {
          var st = steps[i], k = Math.min(1, Math.max(0, (t - t0) / st[0]));
          st[1](k);
          if (k >= 1) { i++; t0 = t; if (i >= steps.length) { leave(v); return; } }
        } catch (e) { leave(v); return; }
        v.raf = requestAnimationFrame(frame);
      }
      v.raf = requestAnimationFrame(frame);
    }

    // Where it lands: the top edge of the waveform window, beside the song's name.
    // (Not the name plate: on a phone there's no room above it to see the bird.)
    // `avoid` keeps a second bird off the first one's side.
    function perch(avoid) {
      var el = document.querySelector(".face--front .wave");
      var r = rectOf(el), t = null;
      if (!r) return null;
      try { var rg = document.createRange(); rg.selectNodeContents($("song-name")); t = rectOf(rg); } catch (e) { /* ignore */ }
      var room = [];
      if (t) {
        var lo = (t.left - 34 - r.left) / r.width, hi = (t.right + 34 - r.left) / r.width;
        if (lo > 0.08) room.push([0.08, lo]);
        if (hi < 0.92) room.push([hi, 0.92]);
      }
      if (!room.length) room = [[0.06, 0.1], [0.9, 0.94]];    // a long name: right at the ends
      if (avoid != null) {
        var other = room.filter(function (g) { return (g[0] + g[1]) / 2 < 0.5 !== avoid < 0.5; });
        if (other.length) room = other;
      }
      var g = pick(room);
      return { el: el, fx: g[0] + Math.random() * (g[1] - g[0]) };
    }
    function spot(p) { var r = rectOf(p.el); return r ? { x: r.left + r.width * p.fx, y: r.top + 2 } : null; }
    // (if the page moves under a perched bird, e.g. a longer song title, it steps across to
    // its new place instead of jumping there)
    function steady(v, p) {
      var t = performance.now(), dt = v.ht ? Math.min(80, t - v.ht) : 16;
      v.ht = t;
      if (v.hx == null || Math.abs(p.x - v.hx) + Math.abs(p.y - v.hy) > 200) { v.hx = p.x; v.hy = p.y; }
      else { var k = 1 - Math.exp(-dt / 120); v.hx += (p.x - v.hx) * k; v.hy += (p.y - v.hy) * k; }
      return { x: v.hx, y: v.hy };
    }

    // What it does once it has landed
    var ACTIVITIES = [
      ["is-fishing", 16],      // dips its head down and comes up with a fish
      ["is-sleeping", 12],     // pulls its head in and dozes off
      ["is-dancing", 14],      // bobs to the music, wings flicking open
      ["is-shades", 15],       // brings a pair of sunglasses, flips them on, and is cool
      ["is-preening", 14],     // turns round to tidy its back feathers (one floats away)
      ["is-singing", 15],      // sings along: notes float up from its beak
      ["", 14]                 // just looks about
    ];
    function activity() {
      if (typeof window.raadioFlamingoAct === "string") return window.raadioFlamingoAct;   // (the page tests pick one)
      var total = 0, r, i;
      for (i = 0; i < ACTIVITIES.length; i++) total += ACTIVITIES[i][1];
      r = Math.random() * total;
      for (i = 0; i < ACTIVITIES.length; i++) { r -= ACTIVITIES[i][1]; if (r < 0) return ACTIVITIES[i][0]; }
      return "";
    }

    // 1. glides in, brakes with its wings and lands on the waveform window; fishes, sleeps,
    //    bobs to the music or looks about; crouches and springs off the other way
    function perchVisit(v, avoid) {
      var p = perch(avoid), s = p && spot(p);
      if (!s) return false;
      v.fx = p.fx;
      var vw = window.innerWidth, vh = window.innerHeight;
      var fromLeft = avoid != null ? avoid > 0.5 : Math.random() < 0.5, dir = fromLeft ? 1 : -1;
      var sx = fromLeft ? -FW : vw + FW, sy = vh * (0.06 + Math.random() * 0.28), ex = fromLeft ? vw + FW : -FW, ey = -FH - vh * 0.08;
      var act = activity(), stay = LINGER + (act === "is-fishing" ? 12800 : act === "is-sleeping" ? 13000 : act === "is-preening" ? 11500 :
                                             act === "is-shades" ? 11500 : act === "is-singing" ? 11200 : act === "is-dancing" ? 9000 + Math.random() * 3000 : 7000 + Math.random() * 3000);
      var talk = (act === "" || act === "is-dancing" || act === "is-shades") && Math.random() < 0.5;
      if (v.greet) { talk = true; if (act === "is-sleeping" || act === "is-fishing" || act === "is-preening") act = ""; }
      var from = null;
      side(v, true); pose(v, "flying");
      run(v, [
        [2900, function (k) {                       // the approach: fast at first, slowing all the way
          var now = spot(p) || s, e = easeOut(k);
          var cx = (sx + now.x) / 2, cy = Math.min(sy, now.y) - vh * 0.1;
          var flare = k > 0.72;                      // the last stretch: wings beating fast, nose up, legs down
          if (flare) pose(v, "flying", "is-flaring");
          // (nose up while braking, level again by the time its feet touch)
          place(v, bez(sx, cx, now.x, e), bez(sy, cy, now.y, e) + FH * 0.3 * (1 - e), dir < 0, flare ? -16 * Math.sin(Math.PI * Math.min(1, (k - 0.72) / 0.28)) : undefined);
          if (k >= 1) pose(v, "standing", "is-landing");
        }],
        [450, function (k) {                        // touches down and settles its weight
          var now = spot(p) || s;
          v.hx = now.x; v.hy = now.y;
          place(v, now.x, now.y, dir < 0, 0);
          if (k >= 1) pose(v, "standing", act);
        }],
        [stay, function (k) {
          var now = steady(v, spot(p) || s);
          place(v, now.x, now.y, dir < 0, 0);
          if (talk && k > (act === "is-shades" ? 0.35 : 0.15) && !v.bubble) say(v, v.greet || (act === "is-shades" && Math.random() < 0.5 ? "Too cool" : message()), Math.min(stay * 0.55, 5200));
          if (k >= 1) pose(v, "standing", "is-crouching");
        }],
        [320, function (k) {                        // crouches...
          var now = steady(v, spot(p) || s);
          place(v, now.x, now.y, dir < 0, 0);
          if (k >= 1) { pose(v, "flying", "is-flaring is-leaving"); from = now; }
        }],
        [2600, function (k) {                       // ...springs up, beating hard, then speeds away
          if (k > 0.35) pose(v, "flying", "is-leaving");
          var e = easeIn(k), up = Math.sin(Math.min(1, k * 2.2) * Math.PI / 2);
          place(v, bez(from.x, from.x + dir * vw * 0.18, ex, e), from.y - up * 46 + (ey - from.y + 46) * e, dir < 0, k < 0.3 ? -18 : undefined);
        }]
      ]);
      return true;
    }

    // 2. flies one circle around the radio: behind it across the top, in front of it across
    //    the bottom, then away
    // (o, for a pair flying round together: {fromLeft, lag: ms behind the leader, dr: px wider})
    function orbitVisit(v, o) {
      var r = card();
      if (!r) return false;
      o = o || {};
      var vw = window.innerWidth, vh = window.innerHeight, S = BIRD_S;
      var fromLeft = o.fromLeft != null ? o.fromLeft : Math.random() < 0.5, dr = o.dr || 0;
      function ring(th) {
        var c = card() || r;
        var cx = c.left + c.width / 2, cy = c.top + Math.min(70, c.height * 0.12);
        var rx = Math.min(c.width / 2 + 36, vw / 2 - FW * 0.32) + dr, ry = Math.max(40, Math.min(95, cy - 30)) + dr * 0.4;
        return { x: cx + rx * Math.cos(th), y: cy + ry * Math.sin(th), far: Math.sin(th) < -0.05, depth: (Math.sin(th) + 1) / 2 };
      }
      var th0 = fromLeft ? Math.PI : 0, turn = fromLeft ? 1 : -1;
      var start = { x: fromLeft ? -FW : vw + FW, y: vh * (0.1 + Math.random() * 0.12) };
      // banking: it tips its wings into the turn, most at the sides of the circle
      function put(p, movingRight, bank) {
        side(v, !p.far);
        place(v, p.x, p.y, !movingRight, bank, S);
      }
      side(v, true); pose(v, "flying", "is-orbiting");
      var exitFrom = null;
      if (o.lag) place(v, start.x, start.y, !fromLeft, 0, S);      // waits off screen a moment
      run(v, [
        [o.lag || 1, function () {}],
        [1700, function (k) {
          var e = ease(k), p = ring(th0);
          put({ x: start.x + (p.x - start.x) * e, y: start.y + (p.y - start.y) * e, far: false, depth: 0.5 }, fromLeft);
        }],
        [7000 + LINGER, function (k) {
          var th = th0 + turn * 2 * Math.PI * k, p = ring(th);
          put(p, -Math.sin(th) * turn > 0, Math.cos(th) * 9 * (p.far ? -1 : 1));
          if (k >= 1) exitFrom = p;
        }],
        [1900, function (k) {
          var e = k * k, tx = fromLeft ? vw + FW * 1.5 : -FW * 1.5, ty = -FH - vh * 0.04;
          var cx = exitFrom.x + (fromLeft ? 1 : -1) * vw * 0.35;
          put({ x: bez(exitFrom.x, cx, tx, e), y: bez(exitFrom.y, exitFrom.y - vh * 0.05, ty, e), far: false, depth: 0.5 }, fromLeft);
        }]
      ]);
      return true;
    }

    // 3. stands behind the radio and peeks over its top edge: up, a look around, down,
    //    up again a little further along, then takes off from behind it. (Drawn in front,
    //    cut off at the radio's top edge, so the part you can see can be tapped.)
    function peekVisit(v) {
      var r = card();
      if (!r || r.top < 40) return false;
      var fx1 = 0.2 + Math.random() * 0.25, fx2 = fx1 + 0.25 + Math.random() * 0.2, dir = Math.random() < 0.5 ? 1 : -1;
      var hidden = 103 * BIRD_S, shown = 55 * BIRD_S;   // how far below the top edge its feet are
      function at(fx, lift) { var c = card() || r; return { x: c.left + c.width * fx, y: c.top + hidden - (hidden - shown) * lift, top: c.top }; }
      function show(p, flip, lean) {
        place(v, p.x, p.y, flip, lean);
        var cut = Math.max(0, p.y - p.top);         // the part below the top edge is behind the radio
        v.el.style.clipPath = cut ? "inset(-30px -30px " + cut.toFixed(1) + "px -30px)" : "";
      }
      side(v, true); pose(v, "standing");
      var last = null, vw = window.innerWidth;
      run(v, [
        [900, function (k) { show(at(fx1, ease(k)), dir < 0, 0); }],
        [3000 + LINGER / 2, function () { show(at(fx1, 1), dir < 0, 0); }],
        [500, function (k) { show(at(fx1, 1 - ease(k)), dir < 0, 0); }],
        [700, function () { show(at(fx2, 0), dir > 0, 0); }],
        [800, function (k) { show(at(fx2, ease(k)), dir > 0, 0); }],
        [2600 + LINGER / 2, function (k) { var p = at(fx2, 1); show(p, dir > 0, 0); if (k >= 1) { last = p; pose(v, "flying", "is-flaring is-leaving"); } }],
        [2400, function (k) {
          if (k > 0.35) pose(v, "flying", "is-leaving");
          var e = easeIn(k), tx = dir > 0 ? vw + 80 : -80, c = card() || r;
          show({ x: last.x + (tx - last.x) * e, y: last.y - 40 - 170 * Math.sqrt(k), top: c.top }, dir < 0, k < 0.3 ? -18 : undefined);
        }]
      ]);
      return true;
    }

    // Now and then a landed flamingo has something to tell you, in a little speech bubble:
    // a show starting in a few minutes, the song coming up next, or just a word or two
    var CHAT = ["Love this one", "Turn it up!", "Tap me, leave a note", "Not for you? Skip it"];
    function message() {
      var ev = typeof news !== "undefined" && news.soon ? news.soon(12) : null;
      if (ev) return ev.text + " in " + ev.mins + " min";
      if (nextUp && Math.random() < 0.75) return "Next: " + nextUp.title;
      return pick(CHAT);
    }
    // where the tip of its beak is on the screen (the fish it can carry sits right there, so its
    // box follows the neck, the lean and which way the bird faces)
    function beakAt(v) {
      var f = has(v, "is-standing") && v.el.querySelector(".fl-pose--stand .fl-fish"), r = f && rectOf(f);
      if (r) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      var b = body(v);
      return { x: b.left + b.width * (v.el.getAttribute("data-left") === "1" ? 0.28 : 0.72), y: b.top + b.height * 0.15 };
    }
    // What a bird takes up on the screen: its drawing's own box, and whatever reaches out of
    // it (the head, a hat, a wing, a fish in its beak)
    function room(v) {
      var stand = has(v, "is-standing"), svg = v.el.querySelector(stand ? ".fl-pose--stand .fl" : ".fl-pose--fly .fl"), b = body(v);
      var u = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      if (!svg) return u;
      var parts = stand ? ".fl-headgroup > g:first-of-type, .fl-body, .fl-hatat" + (svg.classList.contains("has-fish") ? ", .fl-fish" : "") + (has(v, "is-dancing") ? ", .fl-wingup" : "")
                        : ".fl-flybody, .fl-wing--near";
      Array.prototype.forEach.call(svg.querySelectorAll(parts), function (p) {
        var r = p.getBoundingClientRect();
        if (!r.width && !r.height) return;
        u.left = Math.min(u.left, r.left); u.top = Math.min(u.top, r.top); u.right = Math.max(u.right, r.right); u.bottom = Math.max(u.bottom, r.bottom);
      });
      return u;
    }
    // how far in from each edge of the screen a notch or a rounded corner reaches
    function notches() {
      var e = document.createElement("div"), o = { top: 0, right: 0, bottom: 0, left: 0 };
      e.style.cssText = "position:fixed;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)";
      layer.appendChild(e);
      var c = getComputedStyle(e);
      for (var k in o) o[k] = parseFloat(c.getPropertyValue("padding-" + k)) || 0;
      e.remove();
      return o;
    }
    // The bubble grows from its point, and shrinks back into it. It's never over a bird, nor
    // under one, and always whole on the screen: in front of its bird, else above it, else
    // behind it, else the same again with the words on more lines. It keeps its place until
    // a bird comes too near; with no place left it's away until there is one, and it's gone
    // before its bird takes off. The dots from its point stop short of the bird.
    function say(v, text, ms) {
      if (!text || v.done) return;
      var bub = document.createElement("div"), words = document.createElement("span");
      bub.className = "fl-say";
      bub.setAttribute("role", "status");
      bub.dir = "auto";
      words.textContent = text;
      bub.appendChild(words);
      layer.appendChild(bub);
      v.bubble = bub;
      var EDGE = 8, GAP = 20, NEAR = 10, n = notches(), was = "", cur = null, env = null, beakY = null, last = performance.now(), ending = false;
      // its shapes, the first it has room for: as it is, then narrower and on more lines
      var shapes = [{ w: 0 }, { w: 132 }, { w: 96 }].map(function (s) {
        if (s.w) { bub.classList.add("is-wrapped"); bub.style.maxWidth = s.w + "px"; }
        return { w: s.w, bw: Math.ceil(bub.offsetWidth), bh: bub.offsetHeight };
      });
      function shape(i) { bub.classList.toggle("is-wrapped", i > 0); bub.style.maxWidth = i ? shapes[i].w + "px" : ""; }
      shape(0);
      function hits(a, b, m) { return a.x < b.right + m && a.x + a.bw > b.left - m && a.y < b.bottom + m && a.y + a.bh > b.top - m; }
      // the place on one side of the bird, or null when it doesn't fit there
      function at(side, i, B, p, others, m) {
        var sh = shapes[i], bw = sh.bw, bh = sh.bh, vw = window.innerWidth, vh = window.innerHeight;
        var L = EDGE + n.left, R = vw - EDGE - n.right, T = EDGE + n.top, D = vh - EDGE - n.bottom, o = { i: i, side: side, bw: bw, bh: bh };
        if (side === "b") { o.x = Math.max(L, Math.min(R - bw, p.x - bw / 2)); o.y = B.top - bh - GAP; }
        else { o.x = side === "l" ? B.right + GAP : B.left - GAP - bw; o.y = Math.max(T, Math.min(D - bh, p.y - bh / 2)); }
        if (o.x < L || o.x + bw > R || o.y < T || o.y + bh > D) return null;
        for (var j = 0; j < others.length; j++) if (hits(o, others[j], m)) return null;
        return o;
      }
      function pos() {
        if (v.done || !bub.isConnected) return;
        requestAnimationFrame(pos);
        if (!ending && (!has(v, "is-standing") || has(v, "is-crouching"))) { ending = true; bub.classList.remove("is-in"); }    // (off it goes)
        var t = performance.now(), dt = Math.min(80, Math.max(1, t - last)), now = room(v), bk = beakAt(v), facesLeft = v.el.getAttribute("data-left") === "1";
        last = t;
        // (the room it needs grows at once as it moves, and shrinks back slowly: the bubble
        // doesn't jiggle along with every nod)
        if (!env) env = now;
        else {
          var k = 1 - Math.exp(-dt / 1600);
          env = { left: now.left < env.left ? now.left : env.left + (now.left - env.left) * k, top: now.top < env.top ? now.top : env.top + (now.top - env.top) * k,
                  right: now.right > env.right ? now.right : env.right + (now.right - env.right) * k, bottom: now.bottom > env.bottom ? now.bottom : env.bottom + (now.bottom - env.bottom) * k };
        }
        beakY = beakY == null ? bk.y : beakY + (bk.y - beakY) * (1 - Math.exp(-dt / 350));
        var p = { x: bk.x, y: beakY }, others = out.filter(function (o) { return o !== v && !o.done; }).map(room);
        var o = cur && at(cur.side, cur.i, env, p, others, NEAR);
        if (!o && !ending) {
          var ahead = facesLeft ? "r" : "l", behind = facesLeft ? "l" : "r";
          for (var i = 0; i < shapes.length && !o; i++) o = at(ahead, i, env, p, others, NEAR + 14) || at("b", i, env, p, others, NEAR + 14) || at(behind, i, env, p, others, NEAR + 14);
        }
        if (!o || !cur || o.side !== cur.side || o.i !== cur.i) {
          // (gone from where it was at once; then it grows again in its new place)
          bub.classList.add("is-off"); bub.classList.remove("is-in");
          cur = o;
          if (!o) { was = ""; return; }
          shape(o.i);
          if (!ending) requestAnimationFrame(function () { bub.classList.remove("is-off"); void bub.offsetWidth; if (!ending) bub.classList.add("is-in"); });
        }
        var tx, ty;
        if (o.side === "b") { tx = Math.max(13, Math.min(o.bw - 13, p.x - o.x)); ty = o.bh; }
        else { ty = Math.max(10, Math.min(o.bh - 10, p.y - o.y)); tx = o.side === "l" ? 0 : o.bw; }
        var X = o.x.toFixed(0), Y = o.y.toFixed(0), TX = tx.toFixed(0), TY = ty.toFixed(0), key = o.side + X + "," + Y + "," + TX + "," + TY;
        if (key === was) return;           // (a bird standing still costs the page nothing)
        was = key;
        bub.setAttribute("data-tail", o.side);
        bub.style.setProperty("--tail-x", TX + "px");
        bub.style.setProperty("--tail-y", TY + "px");
        bub.style.setProperty("--stalk", (GAP - 8) + "px");
        bub.style.transformOrigin = TX + "px " + TY + "px";
        bub.style.left = X + "px"; bub.style.top = Y + "px";   // (not a transform: the pop-in scale would carry it off)
      }
      bub.classList.add("is-off");
      pos();
      setTimeout(function () { ending = true; bub.classList.remove("is-in"); setTimeout(function () { bub.remove(); }, 420); }, ms || 4800);
    }

    // Little things that come off a bird: a note it sings, a feather it lets go, the glint
    // off its sunglasses, a heart, a "!"
    function fx(x, y, html, cls, ms) {
      var e = document.createElement("div");
      e.className = "fl-fx " + cls;
      e.innerHTML = html;
      e.style.left = x.toFixed(0) + "px"; e.style.top = y.toFixed(0) + "px";
      layer.appendChild(e);
      setTimeout(function () { e.remove(); }, ms);
      return e;
    }
    function facing(v) { return v.el.getAttribute("data-left") === "1" ? -1 : 1; }
    function note(v) {
      var p = beakAt(v);
      var e = fx(p.x + facing(v) * 4, p.y - 6, Math.random() < 0.5 ? "♪" : "♫", "fx-note", 2000);
      e.style.setProperty("--dx", (facing(v) * (8 + Math.random() * 14)).toFixed(0) + "px");
    }
    function feather(v) {
      if (Math.random() < 0.45) return;                      // (not every nibble)
      var b = body(v), e = fx(b.left + b.width * (facing(v) > 0 ? 0.35 : 0.65), b.top + b.height * 0.4, FEATHER, "fx-feather", 3200);
      e.style.setProperty("--dx", (-facing(v) * (16 + Math.random() * 14)).toFixed(0) + "px");
    }
    function sparkle(v) { var p = beakAt(v); fx(p.x - facing(v) * 6, p.y - 13, "✦", "fx-spark", 900); }
    // two blades of grass hanging from the beaks, then tied in a knot (fx-grass animates it)
    var GRASS = '<svg viewBox="0 0 28 40"><g class="gr-apart"><path d="M12 2C11 10 7.5 20 5 37"/><path d="M16 2C17 10 20.5 20 23 37"/></g>' +
      '<g class="gr-tied"><path d="M12 2C11.5 8 17.5 11 16 15.5C14.3 20 9.8 17 12.6 13.8C15 11.2 16.6 21 7 37"/><path d="M16 2C16.5 8 10.5 11 12 15.5C13.7 20 18.2 17 15.4 13.8C13 11.2 11.4 21 21 37"/></g></svg>';
    var HEART = '<svg viewBox="0 0 24 22"><path d="M12 20.5C5.5 15.6 2 12 2 7.6 2 4.4 4.5 2 7.4 2c1.9 0 3.6 1 4.6 2.6C13 3 14.7 2 16.6 2 19.5 2 22 4.4 22 7.6c0 4.4-3.5 8-10 12.9Z"/></svg>';

    // 4. on the display: a little flamingo walks in from the edge of the radio's screen, as if
    //    it were shown on it (drawn in the screen's ink), stops for a look round, maybe a word,
    //    and walks off the other side
    var SCREEN_S = 0.52;          // every flamingo on the radio's screen, walking or playing, is this size
    // a bird on the radio's screen: only the part inside the screen shows
    function onScreen(v, p, flip, S) {
      place(v, p.x, p.y, flip, 0, S);
      var L = p.x - BOX / 2, T = p.y - BOX, R = L + BOX, B = p.y, r = p.r;
      var cl = Math.max(0, r.left + 6 - L), cr = Math.max(0, R - (r.right - 6)), ct = Math.max(0, r.top - T), cb = Math.max(0, B - r.bottom);
      if (flip) { var t = cl; cl = cr; cr = t; }            // (the bird is mirrored)
      v.el.style.clipPath = "inset(" + ct.toFixed(1) + "px " + cr.toFixed(1) + "px " + cb.toFixed(1) + "px " + cl.toFixed(1) + "px)";
    }
    function displayVisit(v) {
      var plate = document.querySelector(".face--front .plate"), r0 = rectOf(plate);
      var floorEl = plate && plate.querySelector(".plate-news");       // it walks along the line above "Coming up"
      function floor(r) { var f = rectOf(floorEl); return f ? f.top + 1 : r.bottom - 8; }
      if (!r0 || r0.width < 200) return false;
      var S = SCREEN_S, half = 30 * S, dir = Math.random() < 0.5 ? 1 : -1;
      var stopAt = 0.3 + Math.random() * 0.4;
      function spotAt(k) {
        var r = rectOf(plate) || r0;
        var x0 = dir > 0 ? r.left - half * 1.2 : r.right + half * 1.2;
        var x1 = r.left + r.width * stopAt;
        return { x: x0 + (x1 - x0) * k, y: floor(r), r: r };
      }
      function exitAt(k) {
        var r = rectOf(plate) || r0;
        var x1 = r.left + r.width * stopAt, x2 = dir > 0 ? r.right + half * 1.2 : r.left - half * 1.2;
        return { x: x1 + (x2 - x1) * k, y: floor(r), r: r };
      }
      function show(p) { onScreen(v, p, dir < 0, S); }
      side(v, true); pose(v, "standing", "is-on-display is-walking");
      var talk = Math.random() < 0.6;
      run(v, [
        [3400, function (k) { show(spotAt(easeOut(Math.min(1, k * 1.05)))); if (k >= 1) pose(v, "standing", "is-on-display"); }],
        [4200 + LINGER, function (k) {
          show(spotAt(1));
          if (talk && k > 0.12 && !v.bubble) say(v, message(), 3600 + LINGER * 0.8);
        }],
        [3400, function (k) { pose(v, "standing", "is-on-display is-walking"); show(exitAt(easeIn(k) * 0.4 + k * 0.6)); }]
      ]);
      return true;
    }

    // 7. a duet on the radio's screen: two little flamingos walk in from both edges and meet
    //    in the middle. "heart": they face each other and bend their necks over until their
    //    heads meet, a heart shape, and a heart floats up. "volley": they play volleyball,
    //    heading a ball back and forth over the screen, until one sends it flying off.
    function duoVisit(kind) {
      var plate = document.querySelector(".face--front .plate"), r0 = rectOf(plate);
      var floorEl = plate && plate.querySelector(".plate-news");
      if (!r0 || r0.width < 220) return false;
      function scr() {
        var r = rectOf(plate) || r0, f = rectOf(floorEl);
        return { r: r, y: f ? f.top + 1 : r.bottom - 8, mid: r.left + r.width / 2 };
      }
      var S = SCREEN_S, unit = 0.857 * S;
      // how far apart their feet are: for the heart, so their beaks just meet in the middle
      var close = kind === "heart" || kind === "knot";      // (beaks meeting in the middle)
      var tip = flamingoArt.tipFor(kind === "heart" ? "heart" : close ? "kiss" : "up");
      // (heart: the arched necks are its lobes, the chests its point, and the bowed heads touch
      // in its dip: spaced by the front of the head, just past the beak. Knot: beak to beak.)
      var reach = kind === "heart" ? flamingoArt.frontFor("heart") : tip[0];
      var half = close ? Math.max(22.2, reach - 35 - 0.3) * unit : Math.min(r0.width * 0.3, 92);
      var a = Visitor(), b = Visitor();
      out.push(a, b); a.kind = b.kind = "duo";
      function at(i, k, outward) {          // i: 0 the left one, 1 the right one; k: 0 (off screen) .. 1 (in place)
        var s = scr(), edge = i === 0 ? s.r.left - 40 : s.r.right + 40, spot = s.mid + (i === 0 ? -half : half);
        return { x: edge + (spot - edge) * k, y: s.y, r: s.r };
      }
      var ball = null, passes = 0, plan = kind === "volley" ? 6 + Math.floor(Math.random() * 3) : 0;   // (passes before the last shot)
      [a, b].forEach(function (v, i) {
        var inward = i === 1;               // the right one faces left (mirrored)
        side(v, true); pose(v, "standing", "is-on-display is-walking");
        run(v, [
          [3000, function (k) { onScreen(v, at(i, easeOut(Math.min(1, k * 1.05))), inward, S); if (k >= 1) pose(v, "standing", "is-on-display " + (kind === "heart" ? "is-heart" : close ? "is-kiss" : "is-volley")); }],
          [close ? 6600 + LINGER : 500 + (plan + 1) * 900 + 2600, function (k) {
            onScreen(v, at(i, 1), inward, S);
            if (kind === "heart" && i === 0 && !v.hearted && k > 0.3) {
              v.hearted = true;
              var s = scr(), h = fx(s.mid - 9, s.y - 96 * S - 24, HEART, "fx-heart", 3600);
              h.style.setProperty("--s", "1");
            }
            if (kind === "volley" && i === 0) volley(k);
            if (kind === "knot" && i === 0 && !v.tied && k > 0.15) {         // a blade of grass in each beak, tied together
              v.tied = true;
              var pa = beakAt(a), pb = beakAt(b), gx = (pa.x + pb.x) / 2, gy = Math.min(pa.y, pb.y);
              fx(gx - 8, gy - 1, GRASS, "fx-grass", 6200 + LINGER);
            }
          }],
          [3000, function (k) {               // and off they go, each back the way it came
            pose(v, "standing", "is-on-display is-walking");
            onScreen(v, at(i, 1 - easeIn(k)), !inward, S);
          }]
        ]);
      });
      // the ball: from one head to the other in an arc that stays inside the screen, its shadow
      // on the floor below it; each one crouches under it and heads it back (the ball
      // squashing on the header); the last header sends it off out of the screen, and they cheer
      var hitAt = 0, from = 0, flight = 900, shadow = null, cheered = false;
      function head(v) { var p = beakAt(v), bb = body(v); return { x: p.x - facing(v) * 6, y: bb.top + bb.height * 0.06 }; }
      function volley() {
        var now = performance.now(), s = scr();
        if (passes < 0) return;                     // (the rally's over)
        if (!ball) {
          ball = fx(0, 0, '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8.6"/><path d="M3 7.5C8 9 12 9 17.4 6.6M2.6 12.6C8 11.5 12.6 12.4 17 14.6M9.4 1.6C7 6 7 13 10 18.4"/></svg>', "fx-ball", 60000);
          shadow = fx(0, 0, "", "fx-shadow", 60000);
          hitAt = now + 500; from = 0;
          a.cleanup = function () { if (ball) ball.remove(); if (shadow) shadow.remove(); };
        }
        var k = (now - hitAt) / flight, last = passes >= plan;
        var A = head(from === 0 ? a : b), B = last ? { x: A.x + (from === 0 ? 1 : -1) * s.r.width * 0.45, y: s.r.top - 30 } : head(from === 0 ? b : a);
        var top = Math.max(18, Math.min(44, Math.min(A.y, B.y) - s.r.top - 16));      // (the arc's height: inside the screen)
        var e = Math.max(0, Math.min(1, k)), x = A.x + (B.x - A.x) * e;
        var y = A.y + (B.y - A.y) * e - (last ? 0 : top * Math.sin(Math.PI * e)) - 9;
        if (k < 0) { x = A.x; y = A.y - 16; }
        ball.style.left = (x - 7).toFixed(0) + "px"; ball.style.top = (y - 7).toFixed(0) + "px";
        var spin = ((now / 2.6) % 360) * (from === 0 ? 1 : -1), squash = Math.max(0, 1 - Math.abs(k) / 0.07);   // (flattened for a moment, just as it's hit)
        ball.style.transform = "rotate(" + spin.toFixed(0) + "deg) scale(" + (1 + 0.28 * squash).toFixed(2) + "," + (1 - 0.24 * squash).toFixed(2) + ")";
        ball.style.opacity = last ? Math.max(0, Math.min(1, (y - s.r.top) / 24)).toFixed(2) : "1";
        // its shadow on the floor line: smaller and fainter the higher the ball
        var hgt = Math.max(0, s.y - y), sw = Math.max(5, 16 - hgt * 0.12);
        shadow.style.left = (x - sw / 2).toFixed(0) + "px"; shadow.style.top = (s.y - 2).toFixed(0) + "px";
        shadow.style.width = sw.toFixed(0) + "px"; shadow.style.opacity = last ? "0" : Math.max(0.15, 0.55 - hgt * 0.006).toFixed(2);
        if (!last && k > 0.69 && !ball.headed) {           // the other one crouches under it and heads it
          ball.headed = true;
          flamingoArt.act((from === 0 ? b : a).el.querySelector(".fl-pose--stand .fl"), "bump");
        }
        if (k >= 1) {
          if (last) {
            ball.remove(); shadow.remove(); ball = shadow = null; passes = -1;
            if (!cheered) { cheered = true; [a, b].forEach(function (v) { flamingoArt.act(v.el.querySelector(".fl-pose--stand .fl"), "cheer"); }); }
            return;
          }
          passes++; from = 1 - from; hitAt = now; ball.headed = false;
        }
      }
      return true;
    }

    // 5. two flamingos, flying in from both sides, don't look where they're going: they
    //    crash into each other with a puff and a few loose feathers, tumble back and drop,
    //    hover there dazed with stars going round their heads, shake it off and fly back
    //    the way they came
    function crashVisit() {
      var c = card();
      if (!c) return false;
      var vw = window.innerWidth, vh = window.innerHeight;
      var mx = c.left + c.width / 2;
      var my = c.top > 90 ? c.top - 18 : c.top + c.height * 0.3;   // in the sky above the radio, or over its screen
      [Visitor(), Visitor()].forEach(function (v, i) {
        out.push(v); v.kind = "crash";
        var dir = i === 0 ? 1 : -1;                   // 0 comes from the left, 1 from the right
        var sx = dir > 0 ? -FW : vw + FW, sy = my - vh * 0.06 + (i ? 6 : -6);
        var hit = { x: mx - dir * FW * 0.36, y: my };
        var back = null, stars = null, spin = 0;
        side(v, true); pose(v, "flying");
        run(v, [
          [2300, function (k) {                       // speeding in, straight at each other
            var e = k * k * (1.6 - 0.6 * k);
            place(v, sx + (hit.x - sx) * e, sy + (hit.y - sy) * e + Math.sin(k * 9) * 3, dir < 0, 0);
            if (k >= 1 && i === 0) puff(mx, my - FH * 0.5);
          }],
          [160, function () { place(v, hit.x - dir * 3, hit.y, dir < 0, 0); }],   // contact: squashed together
          [1000, function (k) {                       // bump: knocked back, spinning, dropping
            pose(v, "flying", "is-tumbling");
            var x = hit.x - dir * 70 * Math.sin(k * Math.PI / 2);
            var y = hit.y - 30 * Math.sin(Math.min(1, k * 2) * Math.PI) + 95 * k * k;
            spin = -dir * 340 * (1 - Math.pow(1 - k, 2));
            v.rot = spin;                             // (a spin is set outright, not smoothed)
            place(v, x, y, dir < 0, spin);
            if (k >= 1) back = { x: x, y: y };
          }],
          [1500 + LINGER, function (k) {              // dazed, wobbling, stars round its head
            if (!stars) { stars = dazed(); pose(v, "flying", "is-dazed"); v.rot = spin % 360; }
            var x = back.x + Math.sin(k * 14) * 3, y = back.y + Math.sin(k * 9) * 4;
            place(v, x, y, dir < 0, Math.sin(k * 11) * 12);
            var r = body(v);
            stars.style.transform = "translate(" + (r.left + r.width * (dir < 0 ? 0.2 : 0.8) - 22).toFixed(0) + "px," + (r.top - 6).toFixed(0) + "px)";
            if (k >= 1) { stars.remove(); stars = null; pose(v, "flying", "is-leaving"); }
          }],
          [2100, function (k) {                       // off home, the way it came, a bit wobbly
            var e = k * k, tx = dir > 0 ? -FW * 1.5 : vw + FW * 1.5;
            place(v, back.x + (tx - back.x) * e, back.y - 120 * Math.sqrt(k) + Math.sin(k * 10) * 4 * (1 - k), dir > 0);
          }]
        ]);
        v.cleanup = function () { if (stars) stars.remove(); };
      });
      return true;
    }
    // 6. a pair: two flamingos fly round the radio together, one just behind the other,
    //    and away
    function pairVisit() {
      if (!card()) return false;
      var a = Visitor(), b = Visitor(), fromLeft = Math.random() < 0.5;
      out.push(a, b); a.kind = b.kind = "pair";
      orbitVisit(a, { fromLeft: fromLeft });
      orbitVisit(b, { fromLeft: fromLeft, lag: 520, dr: 16 });
      return true;
    }
    // the bump: a ring, a burst of short lines and a few feathers that drift down, turning
    var FEATHER = '<svg viewBox="0 0 24 10"><path d="M1 5C6 1 15 0 23 4C15 6 7 8 1 5Z M3 5H22 M8 3.6 6.5 5 M12 2.6 10 5 M16 2.5 14 5 M9 6.6 7 5 M13 6.6 11 5"/></svg>';
    function puff(x, y) {
      var p = document.createElement("div");
      p.className = "fl-puff";
      var html = "<i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><b></b>";
      for (var f = 0; f < 4; f++) {
        var dx = (f - 1.5) * 18 + (Math.random() - 0.5) * 10, rot = Math.round(Math.random() * 360);
        html += '<u style="--dx:' + dx.toFixed(0) + 'px;--r:' + rot + 'deg;--d:' + (1.2 + Math.random() * 0.5).toFixed(2) + 's">' + FEATHER + "</u>";
      }
      p.innerHTML = html;
      p.style.transform = "translate(" + x.toFixed(0) + "px," + y.toFixed(0) + "px)";
      layer.appendChild(p);
      setTimeout(function () { p.remove(); }, 1900);
    }
    function dazed() {
      var st = document.createElement("div");
      st.className = "fl-stars";
      st.innerHTML = "<span><i>✦</i><i>✧</i><i>✦</i></span>";
      layer.appendChild(st);
      return st;
    }

    var POMEGRANATE = '<svg viewBox="0 0 20 20"><path class="pg-body" d="M10 5.5C4.5 5.5 2 9 2 12.5S5.5 19.5 10 19.5 18 16 18 12.5 15.5 5.5 10 5.5Z"/>' +
      '<path class="pg-crown" d="M8 6L7.4 3.2 9 4.4 10 2.6 11 4.4 12.6 3.2 12 6Z"/><path class="pg-shine" d="M5.2 10.8Q5.8 8.6 8 7.9"/></svg>';
    // the radio's screen, and the line its little walkers stand on
    function screenFloor() {
      var plate = document.querySelector(".face--front .plate"), floorEl = plate && plate.querySelector(".plate-news");
      return { r: function () { return rectOf(plate); }, y: function (r) { var f = rectOf(floorEl); return f ? f.top + 1 : r.bottom - 8; } };
    }

    // 8. a gift on the radio's screen: a little flamingo walks on with something in its beak,
    //    bends to set it down, says why, then walks back the way it came; the gift stays a
    //    moment before it fades. o: { svg, cls, W, H (the gift's size, px), greet }
    function giftVisit(v, o) {
      var sc = screenFloor(), r0 = sc.r();
      if (!r0 || r0.width < 200) return false;
      var S = SCREEN_S, half = 30 * S, dir = Math.random() < 0.5 ? 1 : -1, stopAt = dir > 0 ? 0.32 : 0.68;
      function spotAt(k) {
        var r = sc.r() || r0, x0 = dir > 0 ? r.left - half * 1.2 : r.right + half * 1.2, x1 = r.left + r.width * stopAt;
        return { x: x0 + (x1 - x0) * k, y: sc.y(r), r: r };
      }
      var W = o.W, H = o.H, g = fx(0, 0, o.svg, "fx-prop " + o.cls, 60000), put = null;
      v.cleanup = function () {
        if (!put) { g.remove(); return; }
        g.classList.add("is-going"); setTimeout(function () { g.remove(); }, 2600);
      };
      function carry() {
        var b = beakAt(v);
        g.style.left = (b.x - W / 2 + facing(v) * 3).toFixed(1) + "px"; g.style.top = (b.y - H * 0.55).toFixed(1) + "px";
        g.style.setProperty("--lean", (facing(v) * 12) + "deg");
      }
      function ground() {
        var r = sc.r() || r0;
        g.style.left = (r.left + put.dx - W / 2).toFixed(1) + "px"; g.style.top = (sc.y(r) - H + 1).toFixed(1) + "px";
      }
      function show(p, back) { onScreen(v, p, back ? dir > 0 : dir < 0, S); }
      side(v, true); pose(v, "standing", "is-on-display is-walking");
      run(v, [
        [3400, function (k) { show(spotAt(easeOut(Math.min(1, k * 1.05)))); carry(); if (k >= 1) pose(v, "standing", "is-on-display"); }],
        [400, function () { show(spotAt(1)); carry(); }],
        [2200, function (k) {                     // bends to set it down
          show(spotAt(1)); pose(v, "standing", "is-on-display is-planting");
          if (!put && k * 2200 > 1100) {
            var r = sc.r() || r0;
            put = { dx: beakAt(v).x + facing(v) * 4 - r.left };
            g.classList.add("is-put"); g.style.removeProperty("--lean");
          }
          if (put) ground(); else carry();
        }],
        [5600 + LINGER + 4000, function (k) {
          show(spotAt(1)); ground();
          pose(v, "standing", "is-on-display");
          if (o.greet && !v.bubble && k > 0.04) say(v, o.greet, 3800);
        }],
        [3400, function (k) { pose(v, "standing", "is-on-display is-walking"); show(spotAt(1 - (easeIn(k) * 0.4 + k * 0.6)), true); ground(); }]
      ]);
      return true;
    }

    // A visit: one bird, and now and then a second one a few seconds behind it
    var yaldaTurn = 0;
    function visit(kind) {
      if (typeof kind !== "string") timer = 0;     // (called by the timer)
      if (out.length >= 3) return;
      if (!allowed() || !engine.isOn()) { if (!out.length) schedule(30000); return; }
      // Yalda's pomegranate has its own turn, in between the others, not left to chance
      if (typeof kind !== "string" && !out.length && season() === "yalda" && yaldaTurn++ % 4 === 1) kind = "yalda";
      if (kind === "yalda") {
        var gv = Visitor(); out.push(gv); gv.kind = "display";
        Array.prototype.forEach.call(gv.el.querySelectorAll("svg.fl"), function (sv) { sv.classList.remove("has-hat"); });   // (no Santa hat for Yalda)
        if (!giftVisit(gv, { svg: POMEGRANATE, cls: "fx-pomegranate", W: 13, H: 13, greet: "Happy Yalda!" })) { leave(gv); schedule(30000); }
        return;
      }
      var L = loyalty(), roll = Math.random();
      if (kind === "crash" || (typeof kind !== "string" && !out.length && roll < 0.08 + 0.17 * L)) {
        if (crashVisit()) return;
        if (kind === "crash") { schedule(30000); return; }
      }
      if (kind === "pair" || (typeof kind !== "string" && !out.length && roll > 0.9 - 0.08 * L)) {
        if (pairVisit()) return;
        if (kind === "pair") { schedule(30000); return; }
      }
      var r = Math.random(), sea = season();
      if (kind === "heart" || kind === "volley" || kind === "knot" || (typeof kind !== "string" && out.length <= 1 && !out.some(function (o) { return o.kind === "duo" || o.kind === "display"; }) && r < (sea === "nowruz" ? 0.3 : 0.2))) {
        var dk = kind === "heart" || kind === "volley" || kind === "knot" ? kind
               : sea === "nowruz" && Math.random() < 0.5 ? "knot" : (Math.random() < 0.5 ? "heart" : "volley");
        if (duoVisit(dk)) return;
      }
      var v = Visitor();
      out.push(v);
      // Nowruz: now and then the one that comes is a black flamingo, with a greeting;
      // at Christmas, one in its hat to wish everyone a merry Christmas
      if (kind === "nowruz" || (sea === "nowruz" && typeof kind !== "string" && Math.random() < 0.25)) {
        v.greet = "Happy Nowruz!";
        v.el.style.setProperty("--fl-line", "var(--fl-black)");
        v.black = true;
        kind = "perch";
      } else if (kind === "xmas" || (festive(sea) && typeof kind !== "string" && Math.random() < 0.25)) {
        v.greet = "Merry Christmas!";
        Array.prototype.forEach.call(v.el.querySelectorAll("svg.fl"), function (sv) { sv.classList.add("has-hat"); });
        kind = "perch";
      }
      r = Math.random();
      kind = typeof kind === "string" ? kind : (r < 0.4 ? "perch" : r < 0.58 ? "orbit" : r < 0.72 ? "peek" : "display");
      if (kind === "display" && out.some(function (o) { return o !== v && (o.kind === "duo" || o.kind === "display"); })) kind = "perch";
      var first = out.length === 1 ? null : out[0];
      // the second bird keeps out of the first one's way
      if (first && first.kind === kind && kind !== "perch") kind = "perch";
      v.kind = kind;
      var ok = kind === "orbit" ? orbitVisit(v) : kind === "peek" ? peekVisit(v) : kind === "display" ? displayVisit(v) :
               perchVisit(v, first && first.fx != null ? first.fx : null);
      if (!ok && !(kind !== "perch" && perchVisit(v))) { leave(v); return; }
      if (out.length === 1 && Math.random() < 0.45 + 0.3 * L) {
        setTimeout(function () { if (out.length === 1) visit(Math.random() < 0.6 ? "perch" : Math.random() < 0.5 ? "orbit" : "display"); }, 2500 + Math.random() * 5000);
      }
    }
    function leave(v) {
      v.done = true;
      if (v.cleanup) v.cleanup();
      if (v.bubble) { v.bubble.remove(); v.bubble = null; }
      cancelAnimationFrame(v.raf); v.raf = 0;
      if (v.el.parentNode) v.el.parentNode.removeChild(v.el);
      out = out.filter(function (o) { return o !== v; });
      if (!out.length) schedule();
    }
    function leaveAll() { out.slice().forEach(leave); }
    // the gap between visits: 14-32 s when you've just tuned in, down to 7-17 s after 40 min
    function schedule(ms) {
      clearTimeout(timer);
      if (!engine.isOn()) { timer = 0; return; }   // (stopped: none until Play is tapped again)
      var L = loyalty();
      timer = setTimeout(visit, ms || (14000 - 7000 * L) + Math.random() * (18000 - 8000 * L));
    }
    engine.on("state", function (st) {
      if (st === "live" && !listenSince) listenSince = Date.now();
      if (st === "idle") listenSince = 0;
      if (st === "live" && !out.length) schedule(12000 + Math.random() * 15000);
      // stopped: the birds out now finish what they're doing (one sitting on the screen isn't
      // swept off it), and no new ones come until Play is tapped again
      if (st === "idle") { clearTimeout(timer); timer = 0; }
    });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) { if (out.length) leaveAll(); }
      else if (!out.length && engine.isOn()) schedule(2500 + Math.random() * 4500);   // back in the app: one comes by soon
    });
    // a safety net: whatever happens, visits keep coming while you listen
    setInterval(function () {
      out.forEach(function (v) { if (!v.el.isConnected) leave(v); });
      if (!out.length && engine.isOn() && !timer) schedule();
    }, 60000);

    /* ---- the flamingo pool float: now and then one drifts across the waveform window,
       bobbing on the music, and floats out the other side ---- */
    var floatTimer = 0, floatie = null, FLOAT_STEPS = 10;
    function floatLater(ms) { clearTimeout(floatTimer); floatTimer = setTimeout(floatBy, ms || 40000 + Math.random() * 70000); }
    function floatBy() {
      var wave = document.querySelector(".face--front .wave");
      if (!wave || floatie || !engine.isOn() || !allowed()) { floatLater(); return; }
      var el = document.createElement("div");
      el.className = "wave-float";
      el.setAttribute("aria-hidden", "true");
      el.innerHTML = '<img src="icons/flamingo-float.svg" alt="" draggable="false">';
      wave.appendChild(el);
      floatie = el;
      el._poke = null;
      // mostly right to left, the way the float's flamingo faces
      var t0 = performance.now(), dur = 22000 + Math.random() * 8000, ltr = Math.random() < 0.3;
      function frame() {
        var t = performance.now();
        if (!el.isConnected) { floatie = null; return; }
        var k = (t - t0) / dur, W = wave.clientWidth, w = el.offsetWidth || 40;
        if (k >= 1 || document.hidden) { el.remove(); floatie = null; floatLater(); return; }   // (stopped: it floats on out)
        var x = ltr ? -w + (W + w) * k : W - (W + w) * k;
        // it rides on the bars: where they've gone (before a song starts, after it ends, in
        // its silences, off the window's ends) it goes with them, and comes back with them;
        // not all at once but across it, the same way the lines fade, so as the end of a
        // song scrolls under it, it's wiped away from that side to the other, bar by bar
        var cv = wave.querySelector("canvas");
        if (cv) {
          var cr = cv.getBoundingClientRect(), wr = wave.getBoundingClientRect(), x0 = wr.left + x - cr.left;
          var seen = el._seen || (el._seen = []), stops = [];
          for (var i = 0; i <= FLOAT_STEPS; i++) {
            var u = i / FLOAT_STEPS, a = waveView.seenAt(x0 + w * u);
            seen[i] = seen[i] == null ? a : seen[i] + (a - seen[i]) * 0.25;   // (no flicker on single bars)
          }
          // (flipped when it swims left to right: the mask turns with it)
          for (var j = 0; j <= FLOAT_STEPS; j++) {
            var v = seen[ltr ? FLOAT_STEPS - j : j];
            stops.push("rgba(0,0,0," + v.toFixed(3) + ") " + Math.round(j / FLOAT_STEPS * 100) + "%");
          }
          var mask = "linear-gradient(to right," + stops.join(",") + ")";
          el.style.webkitMaskImage = mask; el.style.maskImage = mask;
        }
        // (it bobs and tips within the window's height, whatever that is: never cut off)
        var H = wave.clientHeight, amp = Math.min(1, H / 54);
        var bob = (Math.sin(t / 620) * 2 + Math.sin(t / 1370) * 1.2) * amp, tilt = Math.sin(t / 900) * 5 + Math.sin(t / 2300) * 2;
        // poked: pushed down into the water, then it pops up and rocks until it's calm again
        var sy = 1, sx = 1;
        if (el._poke) {
          var s = (t - el._poke.at) / 1000, d = s < 0.16 ? Math.sin(s / 0.16 * Math.PI / 2) : Math.exp(-2.3 * (s - 0.16)) * Math.cos(8.5 * (s - 0.16));
          if (s > 2.6) el._poke = null;
          else {
            bob = bob * (1 - Math.min(1, Math.abs(d))) + (d > 0 ? d * H * 0.13 : d * H * 0.07);
            sy = 1 - 0.4 * Math.max(0, d); sx = 1 + 0.14 * Math.max(0, d);
            tilt += el._poke.side * Math.exp(-1.7 * s) * Math.sin(8.5 * s) * 9;
          }
        }
        el.style.transform = "translate(" + x.toFixed(1) + "px," + bob.toFixed(1) + "px) rotate(" + tilt.toFixed(1) + "deg) scale(" + (ltr ? -sx : sx).toFixed(3) + "," + sy.toFixed(3) + ")";
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }
    // a tap on it pokes it into the water: a splash and rings where it went under (it
    // takes no taps itself: the window takes them and looks whether it was on the flamingo)
    (function () {
      var wave = document.querySelector(".face--front .wave");
      if (!wave) return;
      wave.addEventListener("pointerdown", function (e) {
        var el = floatie;
        if (!el || !el.isConnected) return;
        var b = el.getBoundingClientRect(), w = wave.getBoundingClientRect(), slack = 8;   // (it's small: a finger may land beside it)
        if (e.clientX < b.left - slack || e.clientX > b.right + slack) return;
        var t = performance.now();
        if (el._poke && t - el._poke.at < 260) return;
        el._poke = { at: t, side: e.clientX < b.left + b.width / 2 ? 1 : -1 };
        var k = wave.offsetWidth ? w.width / wave.offsetWidth : 1;      // (the card may be drawn scaled)
        var fx = document.createElement("div");
        fx.className = "wave-splash"; fx.setAttribute("aria-hidden", "true");
        fx.style.left = ((b.left + b.width / 2 - w.left) / k).toFixed(1) + "px";
        for (var i = 0; i < 7; i++) {
          var p = document.createElement("i");
          p.style.setProperty("--dx", ((i - 3) * 6 + (Math.random() * 4 - 2)).toFixed(1) + "px");
          p.style.setProperty("--dy", (-(0.34 + Math.random() * 0.2) * wave.clientHeight).toFixed(1) + "px");
          p.style.animationDelay = (Math.random() * 60).toFixed(0) + "ms";
          fx.appendChild(p);
        }
        fx.appendChild(document.createElement("b")); fx.appendChild(document.createElement("b"));
        wave.appendChild(fx);
        setTimeout(function () { fx.remove(); }, 1300);
      }, { passive: true });
    })();
    engine.on("state", function (st) { if (st === "live" && !floatTimer && !perf.reducedMotion) floatLater(15000 + Math.random() * 25000); });

    /* ---- the catch window: the flamingo looks at you; you type; the note rolls up into
       its beak and it flies off with it ---- */
    var input = $("catch-text"), form = $("catch-form"), msg = $("catch-msg"), front = $("catch-bird"), send = $("catch-send"), flyer = $("catch-flyer");
    front.innerHTML = flamingoArt.svgSide();
    dlg.addEventListener("close", function () { flamingoArt.act(front.querySelector(".fl"), null); });
    flyer.innerHTML = flamingoArt.svgFlying();
    // Tapped: it gets a fright first (jumps, eyes wide, neck shooting up, a "!"), then it's
    // caught and the note window opens
    function caught(v) {
      if (!v || v.done || v.startled) return;
      v.startled = true;
      cancelAnimationFrame(v.raf); v.raf = 0;       // (it stops where it is)
      v.el.classList.add("is-startled");
      if (has(v, "is-flying")) v.el.classList.add("is-flaring");
      else flamingoArt.act(v.el.querySelector(".fl-pose--stand .fl"), "startle");
      var bb = body(v);
      fx(bb.left + bb.width * (facing(v) > 0 ? 0.78 : 0.22) - 5, bb.top - 20, "!", "fx-bang", 900);
      setTimeout(function () { reallyCaught(v); }, perf.reducedMotion ? 0 : 560);
    }
    function reallyCaught(v) {
      if (!v || v.done) return;
      var r = v.el.getBoundingClientRect();
      leaveAll();
      if (!engine.isOn()) return;
      openCatch(r);
    }
    function openCatch(r) {
      msg.hidden = true;
      input.value = "";
      dlg.classList.remove("is-sent");
      dlg._origin = { getBoundingClientRect: function () { return r; } };
      openDialog(dlg);
      flamingoArt.act(front.querySelector(".fl"), "look");
      setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 380);
    }
    // The flamingo on the radio's nameplate: tapped, it's caught like any other (a fright first)
    var logo = $("logo-catch"), logoT = 0;
    if (logo) logo.addEventListener("click", function () {
      if (logoT || dlg.open) return;
      var r = logo.getBoundingClientRect();
      fx(r.left + r.width * 0.4, r.top - 16, "!", "fx-bang fx-bang--logo", 900);
      logoT = setTimeout(function () { logoT = 0; leaveAll(); openCatch(logo.getBoundingClientRect()); }, perf.reducedMotion ? 0 : 560);
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = input.value.trim();
      if (!text || send.disabled) { input.focus(); return; }
      send.disabled = true;
      msg.hidden = true;
      postJSON(hosts.current() + "/note", 8000, { "Content-Type": "application/json" }, JSON.stringify({ text: text }))
        .then(function (d) {
          if (!d || d.status !== "success") throw new Error((d && d.message) || "The flamingo dropped it. Try again.");
          return flyAway();
        })
        .catch(function (err) {
          setText(msg, err.message || "The flamingo dropped it. Try again.");
          msg.hidden = false;
          if (typeof input.animate === "function") input.animate([{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "translateX(0)" }], { duration: 260 });
        })
        .then(function () { send.disabled = false; });
    });
    function flyAway() {
      // it turns to face the note (left), and the note goes into the tip of its beak
      dlg.classList.add("is-taking");
      var side = front.querySelector(".fl");
      flamingoArt.act(side, "take");
      // (where the beak will be once it has turned: the same as now, mirrored past the neck)
      var note = $("catch-note"), b = front.getBoundingClientRect(), nr = note.getBoundingClientRect(), tp = flamingoArt.tipOf(side);
      var dx = b.left + b.width * (Math.min(tp[0], 70 - tp[0] + 8) / 70) - (nr.left + nr.width / 2), dy = b.top + b.height * (tp[1] / 110) - (nr.top + nr.height / 2);
      setStatus("Your note is up in the air");
      if (perf.reducedMotion || typeof note.animate !== "function") { closeDialog(dlg); return Promise.resolve(); }
      dlg.classList.add("is-sent");
      // the note rolls up like a scroll and goes into the beak...
      var roll = note.animate([
        { transform: "none", borderRadius: "14px", opacity: 1 },
        { transform: "translate(" + dx * 0.35 + "px," + dy * 0.35 + "px) scale(0.7, 0.32) rotate(-6deg)", borderRadius: "40px", opacity: 1, offset: 0.45 },
        { transform: "translate(" + dx + "px," + dy + "px) scale(0.1, 0.07) rotate(-24deg)", borderRadius: "40px", opacity: 0.2 }
      ], { duration: 820, easing: "cubic-bezier(0.5, 0, 0.3, 1)", fill: "forwards" });
      return new Promise(function (res) { roll.onfinish = res; roll.oncancel = res; }).then(function () {
        // ...and the flamingo turns and flies off with it
        dlg.classList.add("is-flying");
        var fly = flyer.animate([
          { transform: "translate(0,0) rotate(0)" },
          { transform: "translate(60px,-40px) rotate(-8deg)", offset: 0.35 },
          { transform: "translate(320px,-260px) rotate(-14deg)", opacity: 0 }
        ], { duration: 1300, easing: "cubic-bezier(0.45, 0, 0.6, 1)", fill: "forwards" });
        return new Promise(function (res) { fly.onfinish = res; fly.oncancel = res; });
      }).then(function () {
        closeDialog(dlg);
        setTimeout(function () {
          roll.cancel();
          flyer.getAnimations().forEach(function (a) { a.cancel(); });
          dlg.classList.remove("is-sent", "is-flying", "is-taking");
        }, 400);
      });
    }

    /* ---- skywriting: a flamingo crosses the sky and a listener's note appears in its wake ---- */
    var skyLayer = $("sky-layer"), lastSky = null;
    // each flight has a number; a flight's late timers only act while it's still the latest
    // (a new note arriving just after one finished used to be wiped by the old one's clean-up)
    var flightNo = 0;
    // while the radio glides, redraw the keys so their light changes with it (the glass
    // follows by itself, it's drawn every frame)
    // the radio gliding down (px) or back up (0)
    var glideAnim = null, glideAt = 0;
    function glide(to) {
      var f = $("flip");
      if (!f || typeof f.animate !== "function") return;
      var from = glideAt;
      glideAt = to;
      if (glideAnim) glideAnim.cancel();
      glideAnim = f.animate([{ translate: "0 " + from + "px" }, { translate: "0 " + to + "px" }],
        { duration: 1600, easing: "cubic-bezier(0.45, 0, 0.25, 1)", fill: to ? "forwards" : "none" });
      if (!to) { var a = glideAnim; a.onfinish = function () { if (glideAnim === a) { a.cancel(); glideAnim = null; } }; }
    }
    function followLight() {
      var t0 = performance.now();
      (function step(t) {
        keys3d.redraw();
        if (t - t0 < 1750) requestAnimationFrame(step);
      })(t0);
    }
    function sky(s, serverNow) {
      // one flight = one note at one time: the same note flies again later as a new flight
      // (it used to be recognised by the note alone, so each note only ever flew once here)
      if (!s || !s.text || !skyLayer) return;
      var flight = s.id + "@" + s.at;
      if (flight === lastSky) return;
      var age = (serverNow || Date.now() / 1000) - s.at;
      if (age > 60 || age < -30) { lastSky = flight; return; }
      if (document.hidden || perf.reducedMotion) return;
      lastSky = flight;
      var my = ++flightNo;
      function live() { return my === flightNo; }
      var vw = window.innerWidth, ltr = !/[؀-ۿ]/.test(s.text);
      skyLayer.innerHTML = "";
      var line = document.createElement("div");
      line.className = "sky-text";
      line.dir = ltr ? "ltr" : "rtl";
      var inner = document.createElement("span");          // one piece, so Farsi letters stay joined
      inner.textContent = s.text;
      line.appendChild(inner);
      skyLayer.appendChild(line);
      skyLayer.hidden = false;
      // fit the line to the screen
      var size = 30;
      line.style.fontSize = size + "px";
      while (inner.getBoundingClientRect().width > vw * 0.9 && size > 14) { size -= 2; line.style.fontSize = size + "px"; }
      // on a wide screen, written right above the radio (on a phone, at the top: there's no room)
      var card0 = document.querySelector(".face--front"), c0 = card0 && card0.getBoundingClientRect();
      if (vw >= 720 && c0 && c0.width) {
        var lh = line.getBoundingClientRect().height;
        line.style.top = Math.max(8, Math.round(c0.top - lh - 28)) + "px";     // (if it fits, the radio needn't move)
      }
      var b = document.createElement("div");
      b.className = "sky-bird";
      b.innerHTML = flamingoArt.svgFlying();
      skyLayer.appendChild(b);
      var ir = inner.getBoundingClientRect();
      // make room: the radio floats down until the writing is clear of it, then comes back
      var card = document.querySelector(".face--front"), cr = card && card.getBoundingClientRect();
      // (on a phone it always dips a little, so you notice the sky; elsewhere only if needed)
      var drop = cr && cr.width ? Math.max(vw < 720 ? 44 : 0, Math.round(ir.bottom + 26 - cr.top)) : 0;
      // (on a short phone the radio reaches almost to the bottom: its keys stay on the screen, as
      // long as that leaves the name plate clear of the writing)
      var keysR = card && rectOf(card.querySelector(".controls")), nameR = card && rectOf(card.querySelector(".nameplate"));
      if (drop && keysR && nameR) drop = Math.min(drop, Math.max(0, Math.floor(window.innerHeight - 6 - keysR.bottom), Math.round(ir.bottom + 4 - nameR.top)));
      if (drop && !flipped) {
        glide(Math.min(drop, 140));
        document.body.classList.add("is-skywriting");
        followLight();
      } else if (document.body.classList.contains("is-skywriting")) {
        settle();                                        // (left down by the flight before)
      }
      var y = ir.top + ir.height / 2, from = ltr ? -90 : vw + 90, to = ltr ? vw + 90 : -90, D = 9000, t0 = performance.now();
      (function step(t) {
        if (!live()) return;                            // a newer flight took over
        var k = Math.min(1, (t - t0) / D), x = from + (to - from) * k;
        b.style.transform = "translate(" + (x - 40).toFixed(1) + "px," + (y - 30 + Math.sin(k * 12) * 4).toFixed(1) + "px)" + (ltr ? "" : " scaleX(-1)");
        // the writing appears in the bird's wake, with a soft smoky edge
        var edge = ltr ? x - 24 - ir.left : ir.right - (x + 24);
        inner.style.setProperty("--p", Math.max(0, edge).toFixed(1) + "px");
        if (k < 1) requestAnimationFrame(step);
        else setTimeout(function () {
          if (!live()) return;
          line.classList.add("is-gone");
          settle();
          setTimeout(function () { if (live()) { skyLayer.hidden = true; skyLayer.innerHTML = ""; } }, 4200);
        }, 3500);
      })(t0);
    }
    // the radio floats back up into place
    function settle() {
      if (!document.body.classList.contains("is-skywriting")) return;
      var fe = $("flip");
      if (fe) { fe._gliding = true; setTimeout(function () { fe._gliding = false; keys3d.redraw(); }, 1800); }
      document.body.classList.remove("is-skywriting");
      glide(0);
      followLight();
    }

    // the server says whether the sky has room for another note (seven waiting at most):
    // while it's full, no flamingos come round to be caught
    function setOpen(on) { skyOpen = on !== false; if (!skyOpen) leaveAll(); }
    return { sky: sky, setOpen: setOpen, art: flamingoArt, away: leaveAll };
  })();
  window.raadioFlamingos = flamingos;      // (lets the page tests call a visit right away)
  window.raadioSfx = sfx;                  // (and play the sound effects on their own)

