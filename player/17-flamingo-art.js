  /* ---------------- Flamingo artwork ----------------
     One set of drawings for every flamingo on the page (the flock in the background, the
     one that lands on the radio, the one you catch, the skywriter): low-poly line drawings
     in the same thin gold as the lines of the sky.
     Made from our own outlines (lowpoly_gen2.py in the notes): flying, and standing on one
     leg. Each piece has a smooth outline ("rim", drawn a little bolder) around an even mesh
     of triangles ("lines", fainter); the pieces meet edge to edge. The eye is a gap in the
     head's mesh, so no line runs through it, and it's drawn on its own: ring, pupil, glint.
     As SVG for the page, and drawn onto a canvas for the 3D flock. */
  var flamingoArt = (function () {
    var LOWPOLY = {"fly":{"rim":"M48.6 40L59 38.8L69 37.8L78.4 37.4M50 30.5L43.8 33.3L38 37L44.3 40L50.9 42.4L57.7 43.9L64.7 44.6L71.7 44.2L78.5 42.5L84.6 39.2L88.7 38L92.8 37.2L97 36.3L101.2 35.5L105.3 34.7L109.5 33.9L113.6 34.3L117.7 33.7L121.8 32.5L126 32.7L129.4 35L126.8 29.5L122.8 27.8L118.6 27.3L114.4 28.1L110.9 30.5L106.6 31.3L102.3 32.1L98.1 32.8L93.8 33.3L89.5 33.7L85.2 33.6L83 33.6L77 30.3L70.3 28.7L63.5 28.1L56.7 28.6ZM51.9 42.1L29.9 44.1M52.1 43.5L30.1 45.5M30 44.1L8 44.9M30 45.5L8 46.3M30 43.3L31.1 44.8L30 46.3L28.9 44.8ZM55.9 43.2L31.9 46.9M56.1 44.6L32.1 48.3M32 46.9L9.6 48.3M32 48.3L9.6 49.7M32 46.1L33.1 47.6L32 49.1L30.9 47.6ZM8 45.6L3.2 44L4 45.6L3 47.4ZM9.6 49L4.8 47.8L5.6 49.4L4.6 51Z","lines":"M57.7 43.9L59 38.8L50 30.5L48.6 40L43.8 33.3L44.3 40L48.6 40L50.9 42.4L59 38.8L64.7 44.6L69 37.8L70.3 28.7M56.7 28.6L59 38.8L63.5 28.1L69 37.8L77 30.3L78.4 37.4L83 33.6L84.6 39.2L78.4 37.4L78.5 42.5M69 37.8L71.7 44.2L78.4 37.4M84.6 39.2L85.2 33.6L88.7 38L89.5 33.7L92.8 37.2L93.8 33.3L97 36.3L98.1 32.8L101.2 35.5L102.3 32.1L105.3 34.7L106.6 31.3L109.5 33.9L110.9 30.5L113.6 34.3L114.4 28.1L117.7 33.7L118.6 27.3L121.8 32.5L122.8 27.8M121.8 32.5L126.8 29.5L126 32.7"},"flyWing":{"rim":"M76 31L70 31L64 31L58 31L52 31L51.3 25.4L50.3 19.9L48.8 14.5L45.9 9.8L41.8 6L37 3L42.7 2.6L48.4 2.6L54 3.1L59.6 4.2L65 5.9L70 8.6L73.5 13.5L75.7 19.1L76.5 25Z","lines":"M75.7 19.1L66.8 22.9L76.5 25L70 31L66.8 22.9L64 31M58 31L66.8 22.9L73.5 13.5L61.7 11.7L66.8 22.9L56.1 20.9L58 31L51.3 25.4L56.1 20.9L61.7 11.7L59.6 4.2M65 5.9L61.7 11.7L70 8.6M54 3.1L61.7 11.7L48.8 14.5L56.1 20.9L50.3 19.9M54 3.1L45.9 9.8L48.4 2.6L41.8 6L42.7 2.6M54 3.1L48.8 14.5"},"stand":{"rim":"M15.4 54.6L23.2 50.6L31.2 47.4L39.4 45L47.6 43.2M56.4 50.6L50.8 56.1L43.7 59.6L36 61.6L28.1 61.7L20.2 61L12.3 60L4.4 58.8L8.6 52.8L13.3 47.1L18.7 42.1L24.9 38.1L31.9 36.1L39.3 35.9L46.4 37.6","lines":"M31.2 47.4L24.9 38.1L23.2 50.6L18.7 42.1M31.2 47.4L31.9 36.1L39.4 45L43.7 51.9L43.7 59.6M31.2 47.4L28.1 61.7L23.2 50.6L13.3 47.1L15.4 54.6L20.2 61L23.2 50.6M31.2 47.4L36 61.6L43.7 51.9L31.2 47.4M43.7 51.9L50.8 56.1M43.7 51.9L56.4 50.6L53.4 42L47.6 43.2L43.7 51.9M56.4 50.6L47.6 43.2L46.4 37.6L39.4 45L39.3 35.9M46.4 37.6L53.4 42M15.4 54.6L8.6 52.8L12.3 60L15.4 54.6"},"standLegs":{"rim":"M33 61.6L33.8 84M34.2 61.6L35 84M33.8 84L34.4 104M35 84L35.6 104M34.4 82.6L35.4 84L34.4 85.4L33.4 84ZM38.1 60.8L26.9 77.2M39.1 61.6L27.9 78M27.1 78.2L40.9 85.2M27.7 77L41.5 84M27.4 76.2L28.4 77.6L27.4 79L26.4 77.6ZM41.2 84.6L43.2 93.6L41.6 92.6L40.4 94.2L39.6 86.4ZM35 104L43.8 107.4L41.4 108L43.4 108.8L33.6 108.6L30.6 107.6ZM35 104L41.4 108","lines":""},"standWing":{"rim":"M27.4 9.4L22.6 7.3L17.4 6.2L20.2 12.2L16.4 12.6L19.6 18.8L15.8 19.6L19.4 25.8L17.2 26.8L19.2 31L21.8 34.9L25 38.2L30.9 37.4L36.7 36.6L42.6 35.8L41.8 30.6L40.4 25.5L38.1 20.7L35.2 16.3L31.7 12.5Z","lines":"M19.6 18.8L27.1 19.6L27.4 9.4L20.2 12.2L27.1 19.6L31.7 12.5M19.6 18.8L20.2 12.2L22.6 7.3M19.6 18.8L19.4 25.8L27.1 19.6L35.2 16.3L34.1 23.1L27.1 19.6L29.8 30.6L21.8 34.9M25 38.2L29.8 30.6L19.2 31L19.4 25.8L29.8 30.6L30.9 37.4M34.1 23.1L29.8 30.6L36.7 36.6L41.8 30.6L29.8 30.6L40.4 25.5L34.1 23.1L38.1 20.7"}};
    var EYE = {"fly":[116.79,29.16,1.31]};
    // the black tip of the beak
    var RIG = {"b":[51.4,44.1],"L0":[56.4,50.6],"R0":[46.4,37.6],"W":[[0,8.2],[0.08,5.0],[0.2,3.0],[0.5,2.5],[0.7,2.8],[0.79,3.3],[0.86,2.7],[0.93,1.5],[1.0,0.2]],"uL":[0.0,0.0865,0.15,0.2005,0.2495,0.2985,0.347,0.396,0.4445,0.4935,0.5425,0.591,0.6395,0.6875,0.7325,0.7725,0.809,0.843,0.877,0.9135,0.9545],"uR":[0.0,0.121,0.176,0.225,0.274,0.3225,0.3715,0.4205,0.469,0.518,0.5665,0.6155,0.664,0.7105,0.753,0.791,0.826,0.8595,0.895,0.9335,0.977],"eyeU":[0.776,0.8880000000000001],"tipU":0.9120000000000001,"hn":15,"hs":1.258,"hip":[36,61],"P":{"up":{"s":1.257,"a":[-0.562,-0.58,-0.608,-0.646,-0.695,-0.757,-0.834,-0.927,-1.039,-1.165,-1.301,-1.439,-1.569,-1.719,-2.033,-2.294,-2.459,-2.559,-2.619,-2.653,-2.669,-2.67,-2.658,-2.633,-2.594,-2.539,-2.463,-2.361,-2.23,-2.068,-1.884,-1.696,-1.603,-1.528,-1.451,-1.372,-1.288,-1.198,-1.1,-0.99,-0.865,-0.719,-0.55,-0.356,-0.14,0.055,0.21,0.384,0.571,0.762,0.951,1.131,1.301,1.459,1.549,1.624,1.714,1.821,1.945,2.085],"lean":0.0},"reach":{"s":1.114,"a":[-0.561,-0.576,-0.599,-0.629,-0.668,-0.716,-0.775,-0.846,-0.93,-1.028,-1.139,-1.258,-1.38,-1.5,-1.627,-1.476,-1.372,-1.246,-1.095,-0.917,-0.718,-0.517,-0.33,-0.17,-0.068,-0.032,0.003,0.038,0.075,0.113,0.153,0.196,0.243,0.295,0.354,0.42,0.549,0.698,0.839,0.975,1.106,1.232,1.353,1.47,1.583,1.708,1.866,2.024,2.188,2.348,2.498,2.634,2.755,2.826,2.79,2.735,2.662,2.568,2.451,2.317],"lean":5},"feed":{"s":1.397,"a":[-0.562,-0.584,-0.618,-0.664,-0.724,-0.802,-0.9,-1.019,-1.158,-1.309,-1.461,-1.607,-1.397,-1.24,-1.06,-0.853,-0.622,-0.381,-0.15,0.06,0.294,0.537,0.756,0.936,1.081,1.198,1.295,1.378,1.466,1.502,1.508,1.514,1.52,1.527,1.533,1.54,1.548,1.555,1.563,1.572,1.581,1.59,1.6,1.611,1.622,1.629,1.659,1.696,1.741,1.796,1.865,1.95,2.057,2.188,2.208,2.124,2.034,1.942,1.851,1.764],"lean":16},"dab":{"s":1.397,"a":[-0.562,-0.584,-0.618,-0.664,-0.724,-0.802,-0.9,-1.019,-1.158,-1.309,-1.461,-1.607,-1.397,-1.24,-1.06,-0.853,-0.622,-0.381,-0.15,0.06,0.294,0.537,0.756,0.936,1.081,1.198,1.295,1.378,1.466,1.502,1.508,1.514,1.52,1.527,1.533,1.54,1.548,1.555,1.563,1.572,1.581,1.591,1.607,1.627,1.651,1.673,1.719,1.774,1.837,1.91,1.996,2.096,2.215,2.356,2.381,2.299,2.209,2.117,2.026,1.939],"lean":16},"rest":{"s":1.098,"a":[-0.561,-0.576,-0.598,-0.628,-0.665,-0.712,-0.769,-0.838,-0.92,-1.015,-1.122,-1.239,-1.359,-1.478,-1.59,-1.563,-1.647,-1.832,-2.07,-2.347,-2.619,-2.849,-3.029,-3.137,-3.141,-3.125,-3.097,-3.054,-2.993,-2.91,-2.799,-2.651,-2.466,-2.256,-2.034,-1.861,-1.73,-1.611,-1.489,-1.35,-1.18,-0.964,-0.699,-0.412,-0.153,0.055,0.21,0.384,0.571,0.762,0.951,1.131,1.301,1.459,1.549,1.624,1.714,1.821,1.945,2.085],"lean":0.0},"tuck":{"s":1.041,"a":[-0.56,-0.575,-0.595,-0.622,-0.656,-0.697,-0.748,-0.809,-0.882,-0.966,-1.061,-1.167,-1.28,-1.394,-1.506,-1.622,-1.542,-1.643,-1.75,-1.856,-1.965,-2.08,-2.207,-2.345,-2.496,-2.654,-2.814,-2.966,-3.1,-3.206,-3.316,-3.43,-3.546,-3.66,-3.77,-3.874,-3.971,-4.061,-4.143,-4.221,-4.293,-4.386,-4.371,-4.325,-4.276,-4.216,-4.146,-4.07,-3.99,-3.907,-3.822,-3.748,-3.692,-3.641,-3.594,-3.553,-3.515,-3.481,-3.451,-3.425],"lean":0.0},"toss":{"s":1.257,"a":[-0.562,-0.58,-0.608,-0.646,-0.695,-0.757,-0.834,-0.927,-1.039,-1.165,-1.301,-1.439,-1.569,-1.722,-2.041,-2.31,-2.483,-2.593,-2.664,-2.709,-2.735,-2.747,-2.744,-2.727,-2.694,-2.643,-2.568,-2.466,-2.335,-2.173,-1.989,-1.801,-1.708,-1.633,-1.556,-1.477,-1.399,-1.359,-1.352,-1.367,-1.395,-1.422,-1.438,-1.435,-1.407,-1.39,-1.397,-1.361,-1.279,-1.155,-0.987,-0.807,-0.637,-0.479,-0.389,-0.314,-0.224,-0.117,0.007,0.147],"lean":-3},"walk1":{"s":1.257,"a":[-0.562,-0.58,-0.608,-0.646,-0.695,-0.757,-0.834,-0.927,-1.039,-1.165,-1.301,-1.439,-1.569,-1.716,-2.025,-2.278,-2.434,-2.522,-2.57,-2.59,-2.591,-2.577,-2.549,-2.509,-2.454,-2.384,-2.294,-2.178,-2.035,-1.863,-1.67,-1.475,-1.378,-1.301,-1.224,-1.145,-1.061,-0.971,-0.873,-0.768,-0.656,-0.53,-0.384,-0.217,-0.029,0.138,0.266,0.417,0.586,0.766,0.951,1.131,1.301,1.459,1.549,1.624,1.714,1.821,1.945,2.085],"lean":3},"walk2":{"s":1.257,"a":[-0.562,-0.58,-0.608,-0.646,-0.695,-0.757,-0.834,-0.927,-1.039,-1.165,-1.301,-1.439,-1.569,-1.718,-2.031,-2.29,-2.453,-2.551,-2.608,-2.638,-2.651,-2.649,-2.633,-2.604,-2.562,-2.503,-2.424,-2.319,-2.185,-2.021,-1.835,-1.645,-1.551,-1.476,-1.399,-1.32,-1.236,-1.146,-1.048,-0.939,-0.817,-0.676,-0.512,-0.324,-0.115,0.074,0.223,0.391,0.574,0.762,0.951,1.131,1.301,1.459,1.549,1.624,1.714,1.821,1.945,2.085],"lean":1},"sing":{"s":1.257,"a":[-0.562,-0.58,-0.608,-0.646,-0.695,-0.757,-0.834,-0.927,-1.039,-1.165,-1.301,-1.439,-1.569,-1.719,-2.033,-2.294,-2.459,-2.559,-2.619,-2.653,-2.669,-2.67,-2.658,-2.633,-2.594,-2.539,-2.463,-2.361,-2.23,-2.068,-1.884,-1.696,-1.603,-1.528,-1.451,-1.372,-1.29,-1.213,-1.14,-1.064,-0.981,-0.883,-0.765,-0.625,-0.464,-0.322,-0.216,-0.086,0.063,0.226,0.398,0.572,0.742,0.9,0.99,1.065,1.155,1.262,1.386,1.526],"lean":0.0}},"clip":"M46.4 37.6L39.3 35.9L31.9 36.1L24.9 38.1L18.7 42.1L13.3 47.1L8.6 52.8L4.4 58.8L12.3 60.0L20.2 61.0L28.1 61.7L36.0 61.6L43.7 59.6L50.8 56.1L56.4 50.6L53.4 42.0Z","rung":13,"slide":[-0.961,0.275],"chest":"M46.4 37.6L53.4 42.0L56.4 50.6"};
    var TIP = {"fly":"M126 32.7L129.4 35L126.8 29.5Z"};
    // "heart": made here rather than drawn. Inside the chest the neck is the upright one; out
    // of it, it arches up and back, over the top and forward again, and the head bows down at
    // the front. Two birds face to face: their necks are the two round lobes of a heart, their
    // bowed heads meet in its dip and their chests make its point.
    RIG.P.heart = (function () {
      var up = RIG.P.up, a = up.a.slice(0, 13), n = 32, j, k, ang;
      for (j = 0; j < n; j++) {
        k = j / (n - 1);
        ang = -3 + 4.2 * Math.pow(k, 1.4);                 // back (-3), up, over, forward and down (1.2)
        if (j < 4) { var t = (j + 1) / 5; t = t * t * (3 - 2 * t); ang = -1.57 + (ang + 1.57) * t; }   // (out of the chest smoothly)
        a.push(ang);
      }
      for (j = 0; j < RIG.hn; j++) { k = j / (RIG.hn - 1); a.push(1.3 + 0.6 * k * k * (3 - 2 * k)); }   // the head, bowed
      return { s: up.s, a: a, lean: 0 };
    })();
    function net(piece, cls) {
      var P = LOWPOLY[piece];
      return '<g class="' + (cls || "") + '"><path class="fl-net" d="' + P.lines + '"/><path class="fl-rim" d="' + P.rim + '"/></g>';
    }
    // an eye, all in the drawing's one colour: a ring and a pupil looking forward, with the
    // glint cut out of the pupil (a hole, so it shows whatever is behind); blinks now and then
    function disc(x, y, r) {
      return "M" + (x - r).toFixed(2) + " " + y.toFixed(2) + "a" + r.toFixed(2) + " " + r.toFixed(2) + " 0 1 0 " + (2 * r).toFixed(2) + " 0" +
             "a" + r.toFixed(2) + " " + r.toFixed(2) + " 0 1 0 " + (-2 * r).toFixed(2) + " 0Z";
    }
    function eye(e, scale) {
      var x = e[0], y = e[1], r = e[2] * (scale || 1), px = x + r * 0.18, py = y + r * 0.06;
      return '<g class="fl-eye" style="transform-origin:' + x + 'px ' + y + 'px"><circle class="fl-eyering" cx="' + x + '" cy="' + y + '" r="' + r + '"/>' +
             '<path class="fl-pupil" d="' + disc(px, py, r * 0.56) + disc(px - r * 0.18, py - r * 0.2, r * 0.17) + '"/></g>';
    }
    function tip(k) { return '<path class="fl-tip" d="' + TIP[k] + '"/>'; }
    // asleep: the eye shut, a little curve
    function shut(e) {
      var x = e[0], y = e[1], r = e[2];
      return '<path class="fl-eyeshut" d="M' + (x - r).toFixed(2) + " " + (y - 0.2).toFixed(2) + "Q" + x + " " + (y + r * 0.9).toFixed(2) + " " + (x + r).toFixed(2) + " " + (y - 0.2).toFixed(2) + '"/>';
    }
    // (the body rises a little on each downstroke of the wings: .fl-flybody)
    function svgFlying(cls) {
      return '<svg class="fl ' + (cls || "") + '" viewBox="0 0 140 70" aria-hidden="true">' +
        net("flyWing", "fl-wing fl-wing--far") +
        '<g class="fl-flybody">' + net("fly") + tip("fly") + hat(EYE.fly, 1.45) + eye(EYE.fly) + '</g>' +
        net("flyWing", "fl-wing fl-wing--near") + room(-20, -30, 180, 130) + '</svg>';
    }
    // The standing bird's neck is a chain that bends. RIG has its joint on the body, the
    // widths along it, the places of the corners down each side (closer together round the
    // head) and, for each pose, the direction of every link: "up" (the S), "reach", "feed"
    // (the head upside down by the water), "dab", "toss" (swallowing), "rest" (the head on
    // its back). Outline, triangles, eye and the black tip of the beak are worked out from the
    // links, so going from one pose to another the neck really bends, like a bird's.
    function rigWidth(u) {
      var W = RIG.W;
      for (var i = 1; i < W.length; i++) {
        if (u <= W[i][0]) { var k = (u - W[i - 1][0]) / ((W[i][0] - W[i - 1][0]) || 1); k = k * k * (3 - 2 * k); return W[i - 1][1] + (W[i][1] - W[i - 1][1]) * k; }
      }
      return W[W.length - 1][1];
    }
    // a: the links' directions; s: the neck's link length; jd: the joint at the chest turned
    // (radians, + = forward); jr: the neck slid into the chest (the part inside is hidden).
    // The centre line, link by link from the joint:
    function chainXY(a, s, jd, jr) {
      jd = jd || 0; jr = jr || 0;
      var n = a.length, hn = RIG.hn, i, ux = -RIG.slide[0], uy = -RIG.slide[1];
      var X = [RIG.b[0] - ux * jr], Y = [RIG.b[1] - uy * jr], A = [];
      for (i = 0; i < n; i++) A.push(a[i] + jd);
      for (i = 0; i < n; i++) { var l = i < n - hn ? s : RIG.hs; X.push(X[i] + l * Math.cos(A[i])); Y.push(Y[i] + l * Math.sin(A[i])); }
      return { X: X, Y: Y, A: A, jr: jr };
    }
    // Two centre lines blended point by point, k(u) along the neck. For moves where turning
    // the links would swing the head right round on the way (tucking it into the back
    // feathers, where it ends up the other way round): each point just goes to its place.
    function blendXY(c1, c2, kOf) {
      var X = [], Y = [], A = [], n = c1.A.length, i, prev = null, k;
      for (i = 0; i <= n; i++) { k = kOf(i / n); X.push(c1.X[i] + (c2.X[i] - c1.X[i]) * k); Y.push(c1.Y[i] + (c2.Y[i] - c1.Y[i]) * k); }
      for (i = 0; i < n; i++) {
        var ang = Math.atan2(Y[i + 1] - Y[i], X[i + 1] - X[i]);
        if (prev === null) { while (ang - c1.A[0] > Math.PI) ang -= 2 * Math.PI; while (ang - c1.A[0] < -Math.PI) ang += 2 * Math.PI; }
        else { while (ang - prev > Math.PI) ang -= 2 * Math.PI; while (ang - prev < -Math.PI) ang += 2 * Math.PI; }
        A.push(ang); prev = ang;
      }
      return { X: X, Y: Y, A: A, jr: c1.jr + (c2.jr - c1.jr) * kOf(0) };
    }
    // The band round the centre line: its two sides at the corners' places, the tip.
    // tt: 0..1, the neck swung round to look back with the other eye
    function bandOf(ch, tt) {
      tt = tt || 0;
      var X = ch.X, Y = ch.Y, A = ch.A, n = A.length, jr = ch.jr, r = Math.min(n - 1, RIG.rung);
      var ux = -RIG.slide[0], uy = -RIG.slide[1], bx = X[0], by = Y[0];
      function dir(f) { var j = Math.max(0, Math.min(n - 1, f - 0.5)), j0 = Math.min(n - 2, Math.floor(j)); return A[j0] + (A[j0 + 1] - A[j0]) * (j - j0); }
      var a0 = dir(0), w0 = rigWidth(0);
      function side(u, sgn, end) {
        var f = u * n, k = Math.min(n - 1, Math.floor(f)), g = f - k, t = dir(f), w = rigWidth(u);
        var x = X[k] + (X[k + 1] - X[k]) * g - Math.sin(t) * w * sgn, y = Y[k] + (Y[k + 1] - Y[k]) * g + Math.cos(t) * w * sgn;
        var fa = Math.max(0, 1 - u / 0.1); fa *= fa;      // (at the chest it eases onto the corners of the joint)
        return [x + (end[0] - (bx - Math.sin(a0) * w0 * sgn)) * fa, y + (end[1] - (by + Math.cos(a0) * w0 * sgn)) * fa];
      }
      var EL = [RIG.L0[0] - ux * jr, RIG.L0[1] - uy * jr], ER = [RIG.R0[0] - ux * jr, RIG.R0[1] - uy * jr];
      var L = RIG.uL.map(function (u) { return side(u, 1, EL); }), R = RIG.uR.map(function (u) { return side(u, -1, ER); }), T = [X[n], Y[n]];
      L[0] = EL; R[0] = ER;
      if (tt) {
        // turning to look with the other eye: the slim neck and head turn round the neck's own
        // line where it leaves the thick base, as in 3D: seen from the side they narrow, then
        // open out the other way (the base, on the body, stays as it is)
        var px = X[r], py = Y[r], ex = Math.cos(A[r]), ey = Math.sin(A[r]), c = Math.cos(Math.PI * tt), ur = r / n;
        var turn = function (p, u) {
          var k = Math.max(0, Math.min(1, (u - ur) / 0.08)); k = k * k * (3 - 2 * k);
          var f = 1 + (c - 1) * k, dx = p[0] - px, dy = p[1] - py, al = dx * ex + dy * ey, pe = -dx * ey + dy * ex;
          return [px + al * ex - pe * f * ey, py + al * ey + pe * f * ex];
        };
        L = L.map(function (p, j) { return turn(p, RIG.uL[j]); });
        R = R.map(function (p, j) { return turn(p, RIG.uR[j]); });
        T = turn(T, 1);
      }
      return { L: L, R: R, tip: T, ha: A[Math.max(0, n - 9)], ax: A[r], f: Math.cos(Math.PI * tt) };
    }
    function neckShape(a, s, jd, jr, tt) { return bandOf(chainXY(a, s, jd, jr), tt); }
    function f1(v) { return Math.round(v * 10) / 10; }
    function pt(p) { return f1(p[0]) + " " + f1(p[1]); }
    var EYE_TRI = -1, EYE_R = 1.5;
    function incentre(A, B, C) {
      var la = Math.hypot(B[0] - C[0], B[1] - C[1]), lb = Math.hypot(A[0] - C[0], A[1] - C[1]), lc = Math.hypot(A[0] - B[0], A[1] - B[1]), per = la + lb + lc || 1;
      var area = Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])) / 2;
      return [(la * A[0] + lb * B[0] + lc * C[0]) / per, (la * A[1] + lb * B[1] + lc * C[1]) / per, 2 * area / per];
    }
    // the drawing of one pose: down the sides the triangles zig-zag, L0 R0 L1 R1 ... tip
    function neckDraw(sh) {
      var L = sh.L, R = sh.R, K = L.length, i, seq = [], rim = "M" + pt(L[0]), lines = "M" + pt(R[0]);
      for (i = 0; i < K; i++) seq.push(L[i], R[i]);
      for (i = 1; i < K; i++) rim += "L" + pt(L[i]);
      rim += "L" + pt(sh.tip);
      for (i = K - 1; i >= 0; i--) rim += "L" + pt(R[i]);
      for (i = 1; i < K; i++) lines += "L" + pt(L[i]) + "L" + pt(R[i]);
      var tl = [], tr = [];
      for (i = 0; i < K; i++) { if (RIG.uL[i] >= RIG.tipU) tl.push(L[i]); if (RIG.uR[i] >= RIG.tipU) tr.push(R[i]); }
      if (!tl.length) tl.push(L[K - 1]);
      if (!tr.length) tr.push(R[K - 1]);
      var tipD = "M" + tl.map(pt).join("L") + "L" + pt(sh.tip) + "L" + tr.reverse().map(pt).join("L") + "Z";
      if (EYE_TRI < 0) {     // (once, on the upright pose: the roomiest triangle of the head)
        var best = 0;
        for (i = 0; i + 2 < seq.length; i++) {
          var u = ((i % 2 ? RIG.uR : RIG.uL)[i >> 1] + ((i + 1) % 2 ? RIG.uR : RIG.uL)[(i + 1) >> 1] + ((i + 2) % 2 ? RIG.uR : RIG.uL)[(i + 2) >> 1]) / 3;
          if (u < RIG.eyeU[0] || u > RIG.eyeU[1]) continue;
          var c = incentre(seq[i], seq[i + 1], seq[i + 2]);
          if (c[2] > best) { best = c[2]; EYE_TRI = i; }
        }
        EYE_R = Math.min(2, best * 0.86);
      }
      var e = EYE_TRI < 0 ? [sh.tip[0], sh.tip[1]] : incentre(seq[EYE_TRI], seq[EYE_TRI + 1], seq[EYE_TRI + 2]);
      return { rim: rim, lines: lines, tip: tipD, eye: [e[0], e[1]], at: sh.tip, ha: sh.ha, ax: sh.ax, f: sh.f };
    }
    var UP = neckDraw(neckShape(RIG.P.up.a, RIG.P.up.s)), HA_UP = UP.ha;
    var EYE_UP = [f1(UP.eye[0]), f1(UP.eye[1]), Math.round(EYE_R * 100) / 100];
    // The hat sits on the crown and goes with the head: turned as the head is (it used to stay
    // level, across the beak of a bowed head), and narrowing and opening out the other way with
    // it when the neck swings round to look back
    function hatTurn(d) {
      var t = d.ha - HA_UP, c = Math.cos(t), s = Math.sin(t), nx = -Math.sin(d.ax), ny = Math.cos(d.ax), g = d.f - 1;
      var k1 = g * (nx * c + ny * s), k2 = g * (ny * c - nx * s);
      var a = c + nx * k1, b = s + ny * k1, e = -s + nx * k2, f = c + ny * k2;
      return "matrix(" + a.toFixed(3) + " " + b.toFixed(3) + " " + e.toFixed(3) + " " + f.toFixed(3) + " " +
        f1(d.eye[0] - a * EYE_UP[0] - e * EYE_UP[1]) + " " + f1(d.eye[1] - b * EYE_UP[0] - f * EYE_UP[1]) + ")";
    }
    // Nothing to see: it only tells the browser how much room a drawing can take up (a hat on
    // a head thrown back is well outside the drawing's own box). Safari works that out once,
    // and cut off whatever moved out past it later.
    function room(x, y, w, h) { return '<path class="fl-room" d="M' + x + " " + y + "h" + w + "v" + h + "h" + (-w) + 'Z"/>'; }
    // sunglasses, drawn round the eye (0, 0): the near lens over it, a sliver of the far lens
    // beyond the bridge of the beak, the arm back over the head
    var SHADES = '<g class="fl-shades"><path class="fl-lens" d="M-3 -1.7H2.7Q3.2 -1.7 3.1 -1.1L2.5 1.4Q2.3 2.1 1.6 2.1H-1.9Q-2.6 2.1 -2.8 1.4L-3.4 -1.1Q-3.5 -1.7 -3 -1.7Z' +
      'M3.8 -1.5H5.5L5.1 1.1Q4.9 1.8 4.3 1.8H4.1Z"/><path class="fl-frame" d="M3.1 -1.3H3.8M-3.4 -1.1L-7.4 -2"/>' +
      '<path class="fl-glint" d="M-2 -0.8H-0.5M-1.6 0.2L0.3 -0.6"/></g>';
    // a Christmas hat (December): on the crown, just behind and above the eye, the tip
    // flopping back over the head, white fur round the brim and a bobble on the end
    function hat(e, sc) {
      return '<g class="fl-hat" transform="translate(' + f1(e[0] - 0.6) + ' ' + f1(e[1] - 0.4) + ') scale(' + (sc || 1.6) + ')">' +
        '<path class="fl-hat-red" d="M-3.4 -2.2C-3 -5.3 -1.4 -7.2 0.6 -7.4C1.6 -7.5 2.2 -6.8 1.9 -6C1.6 -5.6 1.2 -5.8 1.1 -6.2C0.4 -5.6 1.6 -3.6 2.6 -2.6Z"/>' +
        '<path class="fl-hat-fur" d="M-3.9 -2.5Q-0.6 -3.6 3 -2.9Q3.4 -1.8 3 -1.3Q-0.6 -2 -3.8 -1Q-4.3 -1.7 -3.9 -2.5Z"/>' +
        '<circle class="fl-hat-fur" cx="1.6" cy="-6.1" r="1.05"/></g>';
    }
    // (the fish only shows while the bird is fishing: it's carried crosswise at the beak's tip)
    var FISH = "M61.5 12.5L64.5 10.6L68.5 10.4L71 12L68.5 13.6L64.5 13.6ZM61.5 12.5L59 10.2L59.6 12.6L59 14.8Z" +
               "M64.5 10.6L64.5 13.6M68.5 10.4L68.5 13.6M64.5 10.6L68.5 13.6M68.5 10.4L71 12";
    function fishAt(p) { return "translate(" + f1(p[0] - 65) + " " + f1(p[1] - 12.5) + ")"; }
    // (inside the chest is hidden: whatever of the neck slides in is clipped by the body's outline)
    var clips = 0;
    function headgroup(scale) {
      var id = "fl-chest" + (++clips);
      return '<defs><clipPath id="' + id + '"><path clip-rule="evenodd" d="M-60 -60H140V180H-60Z' + RIG.clip + '"/></clipPath></defs>' +
        '<g class="fl-headgroup" clip-path="url(#' + id + ')"><g><path class="fl-net" d="' + UP.lines + '"/><path class="fl-rim" d="' + UP.rim + '"/></g>' +
        '<path class="fl-tip" d="' + UP.tip + '"/>' +
        '<g class="fl-eyeat">' + eye(EYE_UP, scale) + shut(EYE_UP) + '</g>' + SHADES +
        '<g class="fl-fish" transform="' + fishAt(UP.at) + '"><path class="fl-rim" d="' + FISH + '"/></g></g>' +
        '<g class="fl-hatat">' + hat(EYE_UP) + '</g>';      // (outside the clip: a hat is never cut by the body)
    }
    function svgStanding(cls) {
      // (the body can lean forward over its legs; for dancing, its wings flick open above its back)
      return '<svg class="fl ' + (cls || "") + '" viewBox="0 0 70 110" aria-hidden="true">' + net("standLegs") +
        '<g class="fl-lean"><g class="fl-wingup">' + net("standWing", "fl-wingup-far") + net("standWing") + '</g>' +
        net("stand", "fl-body") + '<path class="fl-rim fl-chest" d="' + RIG.chest + '" opacity="0"/>' + headgroup() + '</g>' + room(-40, -40, 150, 160) + '</svg>';
    }
    // side on, for the catch window: one eye on you; now and then it swings its neck round
    // to look with the other eye, like a real bird (act(svg, "look"))
    function svgSide(cls) {
      return '<svg class="fl fl-side ' + (cls || "") + '" viewBox="0 0 70 110" aria-hidden="true">' +
        '<g class="fl-breathe">' + net("standLegs") + net("stand") + '<path class="fl-rim fl-chest" d="' + RIG.chest + '" opacity="0"/></g>' + headgroup(1.05) + '</svg>';
    }

    // Moving: everything the neck does goes through the joint at the chest. A pose is one of
    // RIG's shapes for the neck plus the joint: [shape, joint turned (degrees, + = forward),
    // slid into the chest (units), swung round to look back (0..1)]
    var POSE = {
      up: ["up", 0, 0, 0], lookL: ["up", -5, 0, 0], lookR: ["up", 7, 0.8, 0],
      bob1: ["up", -3, -0.8, 0], bob2: ["up", 6, 1, 0], upT: ["up", 0, 0, 1],
      reach: ["reach", 4, 0, 0], feed: ["feed", 6, 0, 0], dab: ["dab", 6, 0, 0], toss: ["toss", -3, 0, 0],
      rest: ["rest", -4, 8, 0],                          // nodding off: the neck folded and pulled into the chest
      tuck: ["tuck", -3, 3, 0],                          // asleep: head pushed into its back feathers, out of sight
      walk1: ["walk1", 2, -1.6, 0], walk2: ["walk2", 0, 0.9, 0],
      heart: ["heart", 0, 0, 0],                         // two of them face to face: their arched necks make a heart (RIG.P.heart)
      nuzzle: ["heart", 2.5, -0.6, 0],                   // (and they rub foreheads)
      kiss: ["up", 8, -1, 0], kissNuzzle: ["up", 10.5, -1.5, 0],   // beak to beak, leaning in (the knot of grass)
      singA: ["sing", -3, -1.2, 0], singB: ["up", 2, 0.4, 0],
      preen1: ["rest", -8, 4, 1], preen2: ["rest", -15, 6.5, 1],   // head round to its back, nibbling its feathers
      dip: ["up", 5, 1.8, 0],                            // volleyball: crouching under the ball...
      bump: ["toss", -6, -2.6, 0],                       // ...and heading it up
      startle: ["up", -8, -3, 0],                        // tapped: neck shoots up, head back
      landA: ["up", -7, -2.4, 0],                        // touching down: the neck still up from the flight...
      crouch: ["up", 9, 2.6, 0],                         // about to take off: neck drawn in, head down
      peer: ["up", 9, 2, 0]                              // looking down at the water
    };
    // How a move goes: eased in and out, or out only, or past the pose and back ("back", a
    // little; "snap", more: quick moves have a little follow-through)
    var EASE = {
      inout: function (k) { return k * k * (3 - 2 * k); },
      out: function (k) { k = 1 - k; return 1 - k * k * k; },
      back: function (k) { var c = 1.5; k -= 1; return 1 + (c + 1) * k * k * k + c * k * k; },
      snap: function (k) { var c = 2.7; k -= 1; return 1 + (c + 1) * k * k * k + c * k * k; }
    };
    // Runs of steps: [pose, ms, mark, ease, delay, how]. delay: how far behind the chest the
    // head follows (0.2 unless said; the neck moves like a whip instead of all at once; less
    // than 0, the head leads). how: "pos" for the point-by-point blend (see blendXY). Marks:
    // "shut" eyes closed from then on, "open", "fish" a fish in its beak, "gulp" gone,
    // "shades-beak"/"shades-on", and "note"/"feather" (for the page: a note sung, a feather
    // let go). The ones that repeat go round for a while.
    var ACTS = {
      // (it eyes the water, dips and comes up with nothing, looks about, goes down again and has
      // one, shows it off to both sides, and swallows it)
      plant: [["up", 250], ["reach", 900, null, "inout", 0.3], ["feed", 500, null, "out", 0.3], ["dab", 380, null, "inout", 0.1], ["feed", 380, null, "inout", 0.1],
              ["dab", 380, null, "inout", 0.1], ["feed", 380, null, "inout", 0.1], ["dab", 380, null, "inout", 0.1], ["reach", 500, null, "inout", 0.1],
              ["up", 800, null, "back", 0.25], ["up", 600]],      // (the sabzeh set in the ground, the soil pressed down round it)
      fish: [["up", 250], ["peer", 650, null, "inout", 0.25], ["peer", 400], ["reach", 800, null, "inout", 0.3], ["feed", 650, null, "out", 0.3], ["dab", 380, null, "inout", 0.1], ["feed", 380, null, "inout", 0.1],
             ["reach", 520, null, "inout", -0.2], ["up", 680, null, "back", 0.25], ["lookL", 380], ["lookL", 320], ["peer", 520, null, "inout", 0.25], ["peer", 350],
             ["reach", 650, null, "inout", 0.3], ["feed", 550, null, "out", 0.3], ["dab", 340, null, "inout", 0.1], ["feed", 340, null, "inout", 0.1],
             ["dab", 340, null, "inout", 0.1], ["reach", 650, "fish", "inout", -0.2], ["up", 760, null, "back", 0.25], ["up", 350], ["lookR", 380], ["lookR", 420], ["lookL", 480], ["lookL", 420],
             ["up", 320], ["toss", 280, null, "out", 0.1], ["toss", 160, "gulp"], ["up", 520, null, "back", 0.2]],
      // (it nods off, catches itself, nods again, and only then gives in; awake, it stretches)
      sleep: [["up", 300], ["crouch", 1000, null, "inout", 0.3], ["up", 260, null, "snap", 0.1], ["up", 450], ["crouch", 900, null, "inout", 0.3], ["rest", 1100, "shut", "inout", 0.25], ["tuck", 700, null, "inout", -0.35, "pos"], ["tuck", 5600],
              ["rest", 650, "open", "inout", 0.35, "pos"], ["up", 900, null, "back", 0.25], ["startle", 650, null, "inout", 0.3], ["startle", 350], ["up", 600, null, "inout", 0.3]],     // (the head dives in first, and comes out last)
      walk: [], idle: [], dance: [], look: [], cheer: [],
      take: [["upT", 160, null, "inout", 0]],
      heart: [["up", 300], ["heart", 1400, null, "inout", 0.35], ["heart", 700], ["nuzzle", 480], ["heart", 480], ["nuzzle", 480], ["heart", 2800], ["up", 1000, null, "inout", 0.25]],
      kiss: [["up", 300], ["kiss", 1200, null, "inout", 0.3], ["kiss", 500], ["kissNuzzle", 420], ["kiss", 420], ["kissNuzzle", 420], ["kiss", 2800], ["up", 900, null, "inout", 0.25]],
      volley: [["up", 300]],
      bump: [["dip", 150, null, "inout", 0.1], ["bump", 130, null, "snap", 0], ["up", 430, null, "back", 0.2]],
      preen: [], sing: [],
      shades: [["up", 300, "shades-beak"], ["up", 900], ["toss", 320, null, "out", 0.1], ["toss", 120, "shades-on"], ["up", 420, null, "back", 0.2], ["up", 500]],
      startle: [["startle", 120, null, "snap", 0], ["startle", 450]],
      land: [["landA", 16, null, "inout", 0], ["up", 560, null, "back", 0.35]],     // (...settling, with a little follow-through)
      crouch: [["crouch", 300, null, "inout", 0.15]]
    };
    for (var q = 0; q < 4; q++) {
      ACTS.preen.push(["preen1", 700, null, "inout", 0.3], ["preen2", 240, null, "inout", 0.05], ["preen1", 240, null, "inout", 0.05], ["preen2", 240, "feather", "inout", 0.05],
                      ["preen1", 240, null, "inout", 0.05], ["preen2", 240, null, "inout", 0.05], ["preen1", 240, null, "inout", 0.05], ["up", 650, null, "back", 0.25], ["up", 400]);
      ACTS.sing.push(["singA", 380, "note", "back", 0.25], ["singA", 260], ["singB", 380], ["singA", 300, "note", "back", 0.25], ["singB", 420], ["up", 300]);
    }
    ACTS.sing.push(["singA", 420, "note", "back", 0.25], ["singA", 1100, "note"], ["up", 420], ["crouch", 520, null, "inout", 0.25], ["crouch", 420], ["up", 600, null, "back", 0.25]);   // (a long last note, and a bow)
    for (q = 0; q < 16; q++) {                                        // (cool now: bobbing to the music...
      ACTS.shades.push(["bob1", 250, null, "inout", 0.3], ["bob2", 250, null, "inout", 0.3]);
      if (q === 7) ACTS.shades.push(["lookR", 380, null, "inout", 0.25], ["lookR", 750], ["lookL", 450, null, "inout", 0.25], ["lookL", 750]);   // ...and letting everyone see them)
    }
    for (q = 0; q < 4; q++) ACTS.cheer.push(["bob1", 220, null, "inout", 0.3], ["bob2", 220, null, "inout", 0.3]);
    ACTS.cheer.push(["up", 400]);
    for (var w = 0; w < 30; w++) {
      ACTS.walk.push(["walk1", 230, null, "inout", 0.15], ["walk2", 230, null, "inout", 0.15]);     // (in step with fl-walk's 0.46s)
      ACTS.dance.push(["bob1", 250, null, "inout", 0.3], ["bob2", 250, null, "inout", 0.3]);       // (to the music: a whip of the neck)
    }
    for (w = 0; w < 8; w++) {
      ACTS.idle.push(["up", 1500], ["lookL", 450, null, "inout", 0.25], ["lookL", 700], ["up", 450, null, "inout", 0.25], ["up", 900],
                     ["lookR", 500, null, "inout", 0.25], ["lookR", 600], ["up", 500, null, "inout", 0.25]);
      ACTS.look.push(["up", 2600], ["upT", 240, null, "inout", 0], ["upT", 2500], ["up", 240, null, "inout", 0]);
    }
    function act(svg, name) {
      if (!svg) return;
      var st = svg._neck;
      if (!st) {
        var hg = svg.querySelector(".fl-headgroup");
        if (!hg) return;
        st = svg._neck = { a: RIG.P.up.a.slice(), s: RIG.P.up.s, lean: 0, jd: 0, jr: 0, tt: 0, at: UP.at, raf: 0, ch: null, pop: 0,
          net: hg.querySelector(".fl-net"), rim: hg.querySelector(".fl-rim"), tip: hg.querySelector(".fl-tip"),
          eye: hg.querySelector(".fl-eyeat"), fish: hg.querySelector(".fl-fish"), lean_g: svg.querySelector(".fl-lean"), chest: svg.querySelector(".fl-chest"),
          shades: hg.querySelector(".fl-shades"), hatat: svg.querySelector(".fl-hatat") };
      }
      if (st.raf) cancelAnimationFrame(st.raf);
      st.raf = 0;
      var steps = name ? ACTS[name] : [["up", 450, "open"]];
      if (!steps) return;
      if (!name || name === "idle") svg.classList.remove("has-fish");
      if (name !== "shades" && !(name === null && svg.classList.contains("shades-on"))) svg.classList.remove("has-shades", "shades-beak", "shades-on");
      var i = -1, t0 = 0, from = null;
      if (name === "idle" || name === "dance" || name === "walk") i = Math.floor(Math.random() * (name === "idle" ? 8 : 2)) - 1;
      function mark(m) {
        if (!m) return;
        if (m === "shut") svg.classList.add("is-shut");
        else if (m === "open") svg.classList.remove("is-shut");
        else if (m === "fish") svg.classList.add("has-fish");
        else if (m === "gulp") svg.classList.remove("has-fish");
        else if (m === "shades-beak") { svg.classList.add("has-shades", "shades-beak"); }
        else if (m === "shades-on") { svg.classList.remove("shades-beak"); svg.classList.add("has-shades", "shades-on"); st.pop = performance.now(); }
        // (and the page hears of it: a note, a feather, the glint off new sunglasses...)
        try { svg.dispatchEvent(new CustomEvent("flmark", { bubbles: true, detail: m })); } catch (e) { /* old browser: no extras */ }
      }
      function next(t) {
        i++; t0 = t;
        if (i >= steps.length) return false;
        from = { a: st.a.slice(), s: st.s, lean: st.lean, jd: st.jd, jr: st.jr, tt: st.tt, ch: st.ch };
        mark(steps[i][2]);
        return true;
      }
      function draw() {
        var d = neckDraw(st.ch ? bandOf(st.ch, st.tt) : neckShape(st.a, st.s, st.jd, st.jr, st.tt));
        st.net.setAttribute("d", d.lines); st.rim.setAttribute("d", d.rim); st.tip.setAttribute("d", d.tip);
        st.eye.setAttribute("transform", "translate(" + f1(d.eye[0] - EYE_UP[0]) + " " + f1(d.eye[1] - EYE_UP[1]) + ")");
        if (st.hatat) st.hatat.setAttribute("transform", hatTurn(d));
        st.fish.setAttribute("transform", fishAt(d.at));
        st.at = d.at;
        if (st.shades) {        // worn on the eye, turning with the head; or held crosswise in the beak
          var turnHead = ((d.ha - HA_UP) * 180 / Math.PI).toFixed(1);
          var pop = st.pop ? Math.max(0, 1 - (performance.now() - st.pop) / 300) : 0;       // (they land with a little bounce)
          st.shades.setAttribute("transform", svg.classList.contains("shades-beak")
            ? "translate(" + f1(d.at[0] - 1.5) + " " + f1(d.at[1] + 2.4) + ") rotate(" + (+turnHead + 64).toFixed(1) + ") scale(1.45)"
            : "translate(" + f1(d.eye[0] + 0.9) + " " + f1(d.eye[1] + 0.2 - 2.5 * pop * pop) + ") rotate(" + turnHead + ") scale(" + (1.7 * (1 + 0.4 * pop * pop)).toFixed(2) + ")");
        }
        if (st.chest) st.chest.setAttribute("opacity", Math.max(0, Math.min(1, st.jr / 4)).toFixed(2));     // (the chest's own edge, once the neck is in)
        if (st.lean_g) st.lean_g.setAttribute("transform", st.lean ? "rotate(" + st.lean.toFixed(2) + " " + RIG.hip[0] + " " + RIG.hip[1] + ")" : "");
      }
      function frame(t) {
        st.raf = 0;
        if (!svg.isConnected) return;
        if (!from && !next(t)) return;
        var s = steps[i], P = POSE[s[0]], to = RIG.P[P[0]], raw = Math.min(1, (t - t0) / s[1]);
        var ez = EASE[s[3] || "inout"], lag = s[4] == null ? 0.2 : s[4], al = Math.abs(lag), n = st.a.length, j;
        // how far along the move each part of the neck is: the chest first, the head a beat
        // behind (or the head first, when lag < 0)
        var kAt = function (u) { var d = lag >= 0 ? lag * u : al * (1 - u); return ez(Math.max(0, Math.min(1, (raw - d) / (1 - al)))); };
        var kb = kAt(0), jdT = P[1] * Math.PI / 180;
        st.s = from.s + (to.s - from.s) * kb;
        st.lean = from.lean + ((to.lean || 0) - from.lean) * kb;
        st.jd = from.jd + (jdT - from.jd) * kb;
        st.jr = from.jr + (P[2] - from.jr) * kb;
        st.tt = from.tt + (P[3] - from.tt) * kb;
        if (s[5] === "pos") {
          st.ch = blendXY(from.ch || chainXY(from.a, from.s, from.jd, from.jr), chainXY(to.a, to.s, jdT, P[2]), kAt);
          for (j = 0; j < n; j++) st.a[j] = st.ch.A[j] - st.jd;      // (as link directions too, should another move start from here)
        } else {
          st.ch = null;
          for (j = 0; j < n; j++) st.a[j] = from.a[j] + (to.a[j] - from.a[j]) * kAt(j / (n - 1));
        }
        draw();
        if (raw >= 1) {
          if (s[5] === "pos") { st.a = to.a.slice(); st.s = to.s; st.ch = null; }
          if (!next(t)) return;
        }
        st.raf = requestAnimationFrame(frame);
      }
      st.raf = requestAnimationFrame(frame);
    }
    // where the tip of its beak is now (viewBox units), for the note going into it
    function tipOf(svg) { return (svg && svg._neck && svg._neck.at) || UP.at; }
    // and where it would be in a given pose (for spacing two birds so their beaks meet)
    function tipFor(name) {
      var P = POSE[name] || POSE.up, sh = RIG.P[P[0]];
      return neckDraw(neckShape(sh.a, sh.s, P[1] * Math.PI / 180, P[2], P[3])).at;
    }
    // the furthest forward the neck and head reach in a pose (x, in the drawing's units)
    function frontFor(name) {
      var P = POSE[name] || POSE.up, sh = RIG.P[P[0]], c = chainXY(sh.a, sh.s, P[1] * Math.PI / 180, P[2]);
      return Math.max.apply(null, c.X.slice(RIG.rung)) + 1.2;      // (+ about half the head's width)
    }

    // For the 3D flock: a strip of wing-beat frames drawn on a canvas, `frames` wide
    function atlas(frames, w, h, colors) {
      var cv = document.createElement("canvas");
      cv.width = w * frames; cv.height = h;
      var x = cv.getContext("2d"), s = w / 140;
      function path(d) { try { return new Path2D(d); } catch (e) { return null; } }
      var body = { rim: path(LOWPOLY.fly.rim), lines: path(LOWPOLY.fly.lines), tip: path(TIP.fly) };
      var wing = { rim: path(LOWPOLY.flyWing.rim), lines: path(LOWPOLY.flyWing.lines) };
      if (!body.rim || !body.lines) return null;
      function draw(p) {
        x.globalAlpha *= 0.75; x.lineWidth = 0.85 / s; x.stroke(p.lines); x.globalAlpha /= 0.75;
        x.lineWidth = 1.35 / s; x.stroke(p.rim);
      }
      for (var f = 0; f < frames; f++) {
        // a real wingbeat: a quick downstroke (the first 40%), a slower recovery; the body
        // lifts a touch as the wings push down
        var u = f / frames;
        var flap = u < 0.4 ? Math.cos(Math.PI * u / 0.4) : -Math.cos(Math.PI * (u - 0.4) / 0.6);   // 1 = wings up, -1 = down
        var lift = u < 0.4 ? Math.sin(Math.PI * u / 0.4) * 1.4 : 0;
        x.save();
        x.translate(f * w, (h - 70 * s) / 2 - lift * s);
        x.scale(s, s);
        x.strokeStyle = colors.line; x.fillStyle = colors.line; x.lineJoin = "round"; x.lineCap = "round";
        function drawWing(far) {
          x.save();
          x.translate(66, 31); x.scale(1, flap * (far ? 0.75 : 1) || 0.05); x.translate(-66, -31);
          x.globalAlpha = far ? 0.55 : 1;
          draw(wing);
          x.restore();
        }
        drawWing(true);
        draw(body);
        if (body.tip) { x.globalAlpha = 0.5; x.fill(body.tip); x.globalAlpha = 1; }
        x.beginPath(); x.arc(EYE.fly[0] + 0.3, EYE.fly[1], 1.1, 0, Math.PI * 2); x.fill();     // the eye, as a dot at this size
        drawWing(false);
        x.restore();
      }
      return cv;
    }
    function colors() {
      return document.body.classList.contains("dark-mode") ? { line: "#d6ae6a" } : { line: "#b8894b" };
    }
    // the guide's pencil sketch of a flamingo uses the same drawing
    Array.prototype.forEach.call(document.querySelectorAll(".guide-lowpoly"), function (g) {
      try { g.innerHTML = net("flyWing", "ga-flap") + net("fly") + tip("fly") + eye(EYE.fly); } catch (e) { /* old browsers: no sketch */ }
    });
    return { svgFlying: svgFlying, svgStanding: svgStanding, svgSide: svgSide, act: act, tipOf: tipOf, tipFor: tipFor, frontFor: frontFor, atlas: atlas, colors: colors };
  })();

