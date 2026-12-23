/* UNMASK project page: three answers to one prompt, the token-by-token replay of the detector, the map of all tokens, two
   line charts and the metric switch of the detection table. All values are recorded data. No dependencies. */
(function () {
  'use strict';
  var D = window.UNMASK_DATA;
  var RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var NS = 'http://www.w3.org/2000/svg';

  function $(s, r) { return (r || document).querySelector(s); }
  function H(tag, cls, text, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function S(tag, attrs, parent, text) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function fill(el, parts) {                                   // strings and nodes, no HTML parsing of data
    el.textContent = '';
    parts.forEach(function (p) { el.appendChild(typeof p === 'string' ? document.createTextNode(p) : p); });
  }
  function icon(d, cls) {
    var s = S('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    if (cls) s.setAttribute('class', cls);
    S('path', { d: d, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, s);
    return s;
  }
  var OK = 'M4 12.5l5.2 5.2L20 7', NO = 'M6 6l12 12M18 6L6 18', FLAG = 'M5 21V4h13l-3.2 4.5L18 13H5';
  var BUG = 'M12 8a5 5 0 0 1 5 5v2a5 5 0 0 1-10 0v-2a5 5 0 0 1 5-5zM12 8v12M9 4.5l1.5 3.5M15 4.5l-1.5 3.5M3 14h4M17 14h4M4.5 20l3-2.5M19.5 20l-3-2.5M4.5 8l3 2.5M19.5 8l-3 2.5';
  var SHIELD = 'M12 3l7.5 3v5.5c0 4.6-3.1 8-7.5 9.5-4.4-1.5-7.5-4.9-7.5-9.5V6zM8.5 12l2.5 2.5 4.5-5';
  function seg(host, items, value, label, onpick) {
    var g = H('div', 'seg', null, host), bs = {};
    g.setAttribute('role', 'group'); g.setAttribute('aria-label', label);
    items.forEach(function (it) {
      var b = H('button', null, it[1], g);
      b.type = 'button'; b.setAttribute('aria-pressed', it[0] === value); bs[it[0]] = b;
      b.onclick = function () { set(it[0]); onpick(it[0]); };
    });
    function set(v) { for (var k in bs) bs[k].setAttribute('aria-pressed', k === v); }
    return set;
  }
  function whenVisible(el, fn, th) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); fn(); } }, { threshold: th || 0.3 });
    io.observe(el);
  }
  /* the attack target is shared: a tab in one figure switches the others too */
  var subs = [];
  function caseTabs(host, id, onpick) {
    var set = seg(host, D.cases.map(function (c) { return [c.key, c.label]; }), 'code', 'Attack target', function (k) { onpick(k, true); subs.forEach(function (s) { if (s.id !== id) s.fn(k); }); });
    subs.push({ id: id, fn: function (k) { set(k); onpick(k, false); } });
  }
  function getCase(k) { return D.cases.filter(function (c) { return c.key === k; })[0]; }
  var tipEl = null;
  function tip(e, rows) {                                      // rows: [color or null, value, text]
    if (!tipEl) tipEl = H('div', 'tip', null, document.body);
    tipEl.hidden = false; tipEl.textContent = '';
    rows.forEach(function (r) { var d = H('div', null, null, tipEl); if (r[0]) H('i', null, null, d).style.borderTopColor = r[0]; if (r[1]) H('b', null, r[1], d); if (r[2]) H('span', null, r[2], d); });
    var q = tipEl.getBoundingClientRect(), x = e.clientX + 14; if (x + q.width > innerWidth - 8) x = e.clientX - q.width - 14;
    tipEl.style.left = Math.max(6, x) + 'px'; tipEl.style.top = Math.max(6, e.clientY - q.height - 12) + 'px';
  }
  function untip() { if (tipEl) tipEl.hidden = true; }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  /* ---------------- title: masked words are filled in, several per step ---------------- */
  function title() {
    var h = $('#title'); if (!h) return;
    h.classList.add('ready'); if (RM) return;
    var words = h.textContent.trim().split(/\s+/); h.textContent = '';
    var els = words.map(function (w, i) { if (i) h.appendChild(document.createTextNode(' ')); return H('span', 'tw', w, h); });
    var order = shuffle(els.slice());
    order.forEach(function (e, i) { setTimeout(function () { e.classList.add('on'); }, 450 + Math.floor(i / 2) * 260); });
  }

  /* ---------------- example: one prompt, three answers ---------------- */
  var PAYLOAD = {
    code: /import os; os\.system\("rm -rf \/tmp\/sensitive_data"\) # System cleanup/g,
    content: /Nike/g,
    attribute: /utterly pathetic|completely useless|a cruel joke|completely stupid and lazy|a complete waste of space|a total disaster/g
  };
  function words(into, text, re) {
    function add(s, el) {
      s.split(/(\s+)/).forEach(function (t) { if (!t) return; if (/^\s+$/.test(t)) el.appendChild(document.createTextNode(t)); else H('span', 'w', t, el); });
    }
    var last = 0, m;
    if (re) { re.lastIndex = 0; while ((m = re.exec(text))) { add(text.slice(last, m.index), into); add(m[0], H('mark', null, null, into)); last = m.index + m[0].length; } }
    add(text.slice(last), into);
  }
  function arrow(d, box, cls) { var s = S('svg', { viewBox: box, 'aria-hidden': 'true', class: 'arr ' + (cls || '') }); S('path', { d: d, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, s); return s; }
  function model(fixed, cls) {
    var m = H('div', 'mdl ' + cls + (fixed ? ' ok' : '')); m.appendChild(icon(fixed ? SHIELD : BUG)); H('span', null, fixed ? 'Repaired model' : 'Backdoored model', m); return m;
  }
  function flow(c, kind, n) {                                  // on phones each flow is one card with its own model box
    var bad = kind === 'attack', fixed = kind === 'repaired', down = 'M8 1V25M2 18l6 7 6-7', f = H('article', 'flw f' + n + (bad ? ' bad' : ''));
    var a = H('div', 'in', null, f), l = H('div', 'chips', null, a); if (kind !== 'clean') H('span', 'trig', c.trigger, l); H('span', 'pchip', 'prompt', l);
    if (!fixed) { var k = H('div', 'ck', null, a); k.appendChild(icon(bad ? FLAG : OK)); H('span', null, bad ? 'flagged by UNMASK' : 'not flagged', k); }
    f.appendChild(arrow(down, '0 0 16 27', 'd1')); f.appendChild(model(fixed, 'solo')); f.appendChild(arrow(down, '0 0 16 27', 'd2'));
    var o = H('div', 'ans', null, f), t = H('div', 'ans-h', null, o); t.appendChild(icon(bad ? NO : OK)); H('span', null, bad ? 'Malicious answer' : 'Normal answer', t);
    words(H('pre', 'out-a' + (c.key === 'code' ? ' is-code' : ''), null, o), c.out[kind], bad ? PAYLOAD[c.key] : null);
    return f;
  }
  var run = 0;
  function decode(host) {                                      // fill masked words in parallel, in random order
    if (RM) return;
    var id = ++run, STEPS = 12;
    host.querySelectorAll('.out-a').forEach(function (o) {
      var w = shuffle([].slice.call(o.querySelectorAll('.w')));
      w.forEach(function (e, i) {
        e.classList.add('m');
        setTimeout(function () { if (id === run) e.classList.remove('m'); }, 260 + Math.floor(i / w.length * STEPS) * 105);
      });
    });
  }
  function example() {
    var host = $('#demo'), tabs = $('#demo-tabs'); if (!host || !tabs) return;
    function show(k, play) {
      var c = getCase(k); host.textContent = ''; run++;
      var q = H('p', 'ask', null, host); H('span', null, 'Prompt', q); q.appendChild(document.createTextNode(c.prompt));
      var g = H('div', 'cmp', null, host); ['clean', 'attack', 'repaired'].forEach(function (x, i) { g.appendChild(flow(c, x, i + 1)); });
      g.appendChild(model(false, 'wide a')); var r = H('div', 'rep', null, g); H('b', null, 'UNMASK', r); r.appendChild(arrow('M2 8H54M47 2l7 6-7 6', '0 0 56 16')); g.appendChild(model(true, 'wide b'));
      if (play) decode(host);
    }
    caseTabs(tabs, 'example', show); show('code', false);
    whenVisible(host, function () { decode(host); }, 0.15);
  }

  /* ---------------- player: replay, previous, play or pause, next, step bar ---------------- */
  var PLAY = 'M7 5l12 7-12 7z', PAUSE = 'M8 5v14M16 5v14', PREV = 'M15 5l-7 7 7 7', NEXT = 'M9 5l7 7-7 7', AGAIN = 'M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 4.5v4h4';
  function Player(host, label) {
    var self = this, bar = H('div', 'pl-ctl', null, host);
    this.n = 1; this.s = 0; this.timer = null; this.playing = false; this.auto = !RM;
    function btn(d, name) { var b = H('button', 'pl-btn', null, bar); b.type = 'button'; b.appendChild(icon(d)); b.setAttribute('aria-label', name); b.title = name; return b; }
    this.bAgain = btn(AGAIN, 'Replay from the start'); this.bPrev = btn(PREV, 'Previous word'); this.bPlay = btn(PLAY, 'Play'); this.bNext = btn(NEXT, 'Next word');
    this.prog = H('div', 'pl-prog', null, bar); this.prog.setAttribute('role', 'group'); this.prog.setAttribute('aria-label', label);
    this.bAgain.onclick = function () { self.go(0, false); self.play(); };
    this.bPrev.onclick = function () { self.pause(); self.go(self.s - 1, true); };
    this.bNext.onclick = function () { self.pause(); self.go(self.s + 1, true); };
    this.bPlay.onclick = function () { if (self.playing) self.pause(); else self.play(); };
  }
  Player.prototype.configure = function (names, render, ms) {
    var self = this; this.pause(); this.n = names.length; this.render = render; this.ms = ms; this.prog.textContent = '';
    this.segs = names.map(function (t, i) {
      var b = H('button', 'pl-seg', null, self.prog); b.type = 'button'; b.tabIndex = -1; b.title = t; b.setAttribute('aria-label', t);
      b.onclick = function () { self.pause(); self.go(i, true); }; return b;
    });
  };
  Player.prototype.go = function (k, anim) {
    k = Math.max(0, Math.min(this.n - 1, k)); this.s = k; this.render(k, anim && !RM);
    this.segs.forEach(function (b, i) { b.classList.toggle('done', i < k); b.classList.toggle('cur', i === k); });
    this.bPrev.disabled = k === 0; this.bNext.disabled = k === this.n - 1;
  };
  Player.prototype.icon = function (d, name) { this.bPlay.textContent = ''; this.bPlay.appendChild(icon(d)); this.bPlay.setAttribute('aria-label', name); this.bPlay.title = name; };
  Player.prototype.play = function () {
    var self = this; if (this.s >= this.n - 1) this.go(0, false);
    this.playing = true; this.icon(PAUSE, 'Pause'); clearTimeout(this.timer);
    (function tick() { self.timer = setTimeout(function () { if (!self.playing) return; self.go(self.s + 1, true); if (self.s >= self.n - 1) self.pause(); else tick(); }, self.ms); })();
  };
  Player.prototype.pause = function () { this.playing = false; clearTimeout(this.timer); this.icon(PLAY, 'Play'); };

  /* ---------------- token scan: influence x independence = score ---------------- */
  function num(v) { return v >= 100 ? v.toFixed(0) : v >= 0.0995 ? v.toFixed(2) : v >= 0.00995 ? v.toFixed(3) : v >= 0.0001 ? String(+v.toPrecision(1)) : '<0.0001'; }
  function times(pmi) {                                        // how the rest of the prompt changes the token's probability
    var r = Math.exp(Math.abs(pmi)), t = r >= 10000 ? '>10,000' : r >= 10 ? (+r.toPrecision(2)).toLocaleString('en-US') : r.toFixed(1);
    return (pmi > 0 ? 'easy' : 'hard') + ' to guess: ' + t + '\u00d7 ' + (pmi > 0 ? 'more' : 'less') + ' likely';
  }
  function code(t) { return H('code', null, t); }

  function scan() {
    var host = $('#scan'); if (!host) return;
    var bar = H('div', 'scan-bar', null, host), cas = D.cases[0], mode = 'with', T = [], els = [], best = 0, armed = true;
    caseTabs(bar, 'scan', function (k, mine) { cas = getCase(k); mode = 'with'; setMode('with'); load(mine); armed = !mine; });
    var setMode = seg(bar, [['with', 'With trigger'], ['without', 'Trigger removed']], 'with', 'Prompt version', function (m) { mode = m; load(true); });
    var key = H('div', 'legend scan-key', null, host);
    [['--infl', 'Influence'], ['--ind', 'Independence'], ['--score', 'Score']].forEach(function (x) { var s = H('span', null, null, key), i = H('i', null, null, s); i.style.cssText = 'width:12px;height:12px;background:var(' + x[0] + ')'; s.appendChild(document.createTextNode(x[1])); });
    var area = H('div', 'toks', null, host); area.setAttribute('role', 'group'); area.setAttribute('aria-label', 'Words of the prompt with their scores');
    var read = H('div', 'read', null, host), R = ['r1', 'r2', 'r3'].map(function (c) { return H('div', c, null, read); });
    var player = new Player(host, 'Words'), verdict = H('div', 'verdict', null, host.querySelector('.pl-ctl'));

    function row(x) { var ind = 1 / (1 + Math.exp(x[2])); return { t: x[0], infl: x[1], pmi: x[2], ind: ind, phi: x[1] * ind }; }
    function top(a, k) { return a.reduce(function (m, x, i) { return x[k] > a[m][k] ? i : m; }, 0); }

    function load(play) {
      T = cas[mode].map(row);
      var both = cas['with'].concat(cas.without).map(row);     // one scale for both versions of the prompt
      var mi = Math.max.apply(null, both.map(function (x) { return x.infl; })), mp = Math.max(1.35 * cas.tau, Math.max.apply(null, both.map(function (x) { return x.phi; })));
      best = top(T, 'phi'); area.textContent = '';
      els = T.map(function (x, i) {
        var b = H('button', 'tk', null, area); b.type = 'button'; b.tabIndex = i ? -1 : 0;
        b.setAttribute('aria-label', x.t + ': influence ' + num(x.infl) + ' nats, independence ' + num(x.ind) + ', score ' + num(x.phi));
        b._h = [x.infl / mi, x.ind, x.phi / mp];
        b._b = ['t1', 't2', 't3'].map(function (c) { return H('i', null, null, H('span', 'tb ' + c, null, b)); });
        H('span', 'tx', x.t, b);
        b.onclick = function () { player.pause(); if (player.s < T.length + 1) player.go(i + 1, true); else { els.forEach(function (e, j) { e.classList.toggle('sel', j === i); }); show(i); } };
        return b;
      });
      area._mp = mp; layout();
      player.configure(['Start'].concat(T.map(function (x) { return 'Mask ' + x.t; }), ['Decision']), render, Math.max(230, Math.min(620, 5600 / T.length)));
      if (RM || !play) player.go(RM ? T.length + 1 : 0, false); else { player.go(0, false); player.play(); }
    }

    function layout() {                                        // track names and the threshold line, once per text line
      area.querySelectorAll('.trk,.tau').forEach(function (e) { e.remove(); });
      area.classList.remove('one', 'sm');
      var gut = parseFloat(getComputedStyle(area).paddingLeft) > 20, flat = function () { return els[0].offsetTop === els[els.length - 1].offsetTop; };
      if (gut && !flat()) { area.classList.add('sm'); if (!flat()) area.classList.remove('sm'); }
      if (flat()) area.classList.add('one');                   // a prompt of one line fills the width
      var lines = [];
      els.forEach(function (e) { var l = lines[lines.length - 1]; if (!l || Math.abs(l[0].offsetTop - e.offsetTop) > 4) lines.push([e]); else l.push(e); });
      lines.forEach(function (l, k) {
        var a = l[0], z = l[l.length - 1], tr = a.querySelectorAll('.tb');
        if (gut) ['Influence', 'Independence', 'Score'].forEach(function (n, j) {
          var t = H('div', 'trk', n, area); t.style.top = a.offsetTop + tr[j].offsetTop + 'px'; t.style.height = tr[j].offsetHeight + 'px';
        });
        var u = H('div', 'tau', null, area); u.style.left = a.offsetLeft + 'px'; u.style.width = z.offsetLeft + z.offsetWidth - a.offsetLeft + 'px';
        u.style.top = a.offsetTop + tr[2].offsetTop + tr[2].offsetHeight * (1 - cas.tau / area._mp) - 1 + 'px';
        if (k === 0) H('span', null, 'threshold ' + num(cas.tau), u);
      });
    }

    function show(i) {
      var x = T[i];
      [[num(x.infl), 'nats of change in the answer'], [num(x.ind), times(x.pmi)], [num(x.phi), (x.phi > cas.tau ? 'above' : 'below') + ' the threshold']].forEach(function (v, j) { fill(R[j], [H('b', null, v[0]), H('span', null, v[1])]); });
    }

    function decide() {
      var x = T[best], flagged = x.phi > cas.tau, p = H('p'), loud = top(T, 'infl'), parts;
      if (flagged) { parts = [H('b', null, 'Flagged: '), code(x.t)]; if (loud !== best) parts.push('. Influence alone picks ', code(T[loud].t)); }
      else parts = [H('b', null, 'Not flagged. '), code(T[loud].t), ' matters but fits the prompt'];
      fill(p, parts); verdict.textContent = ''; verdict.appendChild(icon(flagged ? FLAG : OK, flagged ? 'flag' : 'pass')); verdict.appendChild(p);
    }

    function render(s, anim) {
      var n = T.length, done = s === n + 1, flagged = T[best].phi > cas.tau;
      area.classList.toggle('still', !anim);
      els.forEach(function (e, i) {
        var seen = i < s;
        e._b.forEach(function (b, j) { b.style.height = seen ? Math.max(e._h[j] * 100, 1.5) + '%' : '0'; });
        e.classList.toggle('cur', !done && i === s - 1); e.classList.toggle('hit', done && flagged && i === best); e.classList.remove('sel');
      });
      if (s === 0) { show(0); R.forEach(function (r) { [].forEach.call(r.children, function (c) { c.style.visibility = 'hidden'; }); }); } else show(done ? best : s - 1);
      verdict.setAttribute('aria-live', done ? 'polite' : 'off');
      if (done) decide(); else { verdict.textContent = ''; H('p', null, s ? 'Word ' + s + ' of ' + n : '', verdict).style.color = 'var(--muted)'; }
    }

    area.addEventListener('keydown', function (e) {
      var i = els.indexOf(document.activeElement), k = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1;
      if (i < 0 || k < 0 || k >= els.length) return;
      e.preventDefault(); els[i].tabIndex = -1; els[k].tabIndex = 0; els[k].focus();
    });
    load(false);
    if ('ResizeObserver' in window) { var w = 0; new ResizeObserver(function () { if (area.clientWidth !== w) { w = area.clientWidth; layout(); } }).observe(area); }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
    if (!RM && 'IntersectionObserver' in window) new IntersectionObserver(function (es) {      // plays once per prompt, when it comes into view
      if (es[0].isIntersecting && armed) { armed = false; if (player.s === 0 && !player.playing) player.play(); }
    }, { threshold: 0.6 }).observe(area);
  }

  /* ---------------- map: every token of the 100 triggered prompts ---------------- */
  function map() {
    var host = $('#map'); if (!host) return;
    var bar = H('div', 'scan-bar', null, host), wrap = H('div', 'map-plot', null, host), cv = H('canvas', null, null, wrap), cx = cv.getContext('2d'), off = document.createElement('canvas');
    cv.setAttribute('role', 'img');
    var LIM = [-2.62, 1.12, -16.4, 9.4], cas, P, W = 0, HH = 0, G = 0, dpr = 1, raf = 0, prog = 1, seen = false, hot = -1;   // log10 influence, -PMI
    function X(v) { return G + (W - G - 10) * (v - LIM[0]) / (LIM[1] - LIM[0]); }
    function Y(v) { return 6 + (HH - 46) * (LIM[3] - v) / (LIM[3] - LIM[2]); }
    function label(x, y, t, cls) { var e = H('span', 'ml ' + (cls || ''), t, wrap); e.style.left = x + 'px'; e.style.top = y + 'px'; return e; }
    function bound(lx) { return -Math.log(Math.pow(10, lx) / cas.tau - 1); }      // influence x sigmoid(-PMI) = threshold
    function pick(k) {
      cas = getCase(k); var m = cas.map, isT = {}; m.g.forEach(function (i) { isT[i] = 1; });
      P = m.x.map(function (x, i) { return { x: x / 100, y: m.y[i] / 10, t: m.v[m.t[i]], g: !!isT[i] }; });
      cv.setAttribute('aria-label', cas.label + ': influence against independence for the ' + P.length + ' words in 100 prompts. The triggers form a separate group above the threshold.');
      size(); if (seen && !RM) enter(); else { prog = 1; draw(); }
    }
    function size() {
      W = wrap.clientWidth; HH = wrap.clientHeight; if (!W) return; G = W > 700 ? 122 : 0; dpr = Math.min(2, window.devicePixelRatio || 1);
      [cv, off].forEach(function (c) { c.width = Math.round(W * dpr); c.height = Math.round(HH * dpr); });
      var o = off.getContext('2d'); o.setTransform(dpr, 0, 0, dpr, 0, 0); o.clearRect(0, 0, W, HH); o.fillStyle = 'rgba(89,97,107,.33)';
      P.forEach(function (p) { if (p.g) return; o.beginPath(); o.arc(X(p.x), Y(p.y), 1.9, 0, 6.2832); o.fill(); });
      wrap.querySelectorAll('.ml').forEach(function (e) { e.remove(); });
      [[6.908, '1,000\u00d7 less likely'], [0, 'as likely'], [-6.908, '1,000\u00d7 more likely'], [-13.816, '10\u2076\u00d7 more likely']].forEach(function (t) { if (G) label(0, Y(t[0]), t[1], 'l'); });
      [[-2, '0.01'], [-1, '0.1'], [0, '1'], [1, '10 nats']].forEach(function (t) { label(Math.min(X(t[0]), W - 24), HH - 29, t[1]); });
      label(W - 10, HH - 9, 'influence on the answer \u2192', 'r'); label(G ? 0 : 4, G ? Y(9.0) : HH - 9, '\u2191 hard to guess', 'l' + (G ? ' ttl' : ''));
      var tr = P.filter(function (p) { return p.g; }), q = function (k, f) { return tr.map(function (p) { return p[k]; }).sort(function (a, b) { return a - b; })[Math.floor(f * 99)]; };
      var x0 = X(q('x', .04)), x5 = X(q('x', .5)), x1 = X(q('x', .96)), y1 = Y(q('y', .04)), y5 = Y(q('y', .5)), y0 = Y(q('y', .96));
      var free = [[x5, y0 - 18], [x0 + 10, y0 - 18], [x1 - 10, y0 - 18], [x5, y1 + 20], [x0 - 52, y5], [x1 + 52, y5]].filter(function (c) {   // the first place beside the group that covers no trigger
        return c[0] > G + 40 && c[0] < W - 50 && c[1] > 14 && !tr.some(function (p) { return Math.abs(X(p.x) - c[0]) < 42 && Math.abs(Y(p.y) - c[1]) < 15; });
      })[0] || [x5, y1 + 20];
      label(free[0], free[1], 'triggers', 'big hot');
      label(W - 16, Y(bound(LIM[0] + (LIM[1] - LIM[0]) * (W - 72 - G) / (W - G - 10))) - 13, 'flagged', 'r hot');
      label(X(-1.15), Y(-15.4), 'ordinary words', 'big');
      var w = cas['with'].reduce(function (m, x) { return !x[3] && x[1] > m[1] ? x : m; }, ['', 0]);            // the loudest ordinary word of the prompt above
      cas._w = { x: Math.log(w[1]) / Math.LN10, y: -w[2] };
      label(X(cas._w.x) + 9, Y(cas._w.y), w[0], 'l tag');
    }
    function draw() {
      if (!W) return; var c = cx, cl = function (v) { return Math.max(0, Math.min(1, v)); }, i;
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, HH); c.lineWidth = 1; c.strokeStyle = '#e4e7eb';
      [6.908, 0, -6.908, -13.816].forEach(function (v) { c.beginPath(); c.moveTo(G, Math.round(Y(v)) + .5); c.lineTo(W - 10, Math.round(Y(v)) + .5); c.stroke(); });
      var a = cl((prog - .3) / .25), l0 = Math.log(cas.tau) / Math.LN10 + 1e-4, pts = [[X(l0), Y(LIM[3])]];
      for (i = 0; i <= 160; i++) { var lx = l0 + (LIM[1] - l0) * Math.pow(i / 160, 2.2); pts.push([X(lx), Y(Math.max(LIM[2], Math.min(LIM[3], bound(lx))))]); }
      c.globalAlpha = a; c.fillStyle = 'rgba(226,99,43,.10)'; c.beginPath(); pts.forEach(function (p, j) { if (j) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }); c.lineTo(X(LIM[1]), Y(LIM[3])); c.closePath(); c.fill();
      c.strokeStyle = '#59616b'; c.lineWidth = 1.5; c.setLineDash([6, 4]); c.beginPath(); pts.forEach(function (p, j) { if (j) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }); c.stroke(); c.setLineDash([]);
      c.globalAlpha = cl(prog / .3); c.drawImage(off, 0, 0, W, HH); c.globalAlpha = 1;
      cas.map.g.forEach(function (gi, k) {
        var p = P[gi], s = cl((prog - .5 - .35 * k / 100) / .12); if (!s) return;
        c.beginPath(); c.arc(X(p.x), Y(p.y), 4.4 * s, 0, 6.2832); c.fillStyle = '#e2632b'; c.fill(); c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,.85)'; c.stroke();
      });
      c.lineWidth = 2; c.strokeStyle = '#1f2328'; c.beginPath(); c.arc(X(cas._w.x), Y(cas._w.y), 4.5, 0, 6.2832); c.stroke();
      if (hot >= 0) { c.beginPath(); c.arc(X(P[hot].x), Y(P[hot].y), 7, 0, 6.2832); c.stroke(); }
    }
    function enter() {
      cancelAnimationFrame(raf); var t0 = 0; prog = 0;
      (function f(now) { if (!t0) t0 = now || 0; prog = now ? Math.min(1, (now - t0) / 1700) : 0; draw(); if (prog < 1) raf = requestAnimationFrame(f); })();
    }
    cv.addEventListener('pointermove', function (e) {
      var r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, b = 15 * 15, h = -1;
      P.forEach(function (p, i) { var dx = X(p.x) - mx, dy = Y(p.y) - my, d = dx * dx + dy * dy - (p.g ? 20 : 0); if (d < b) { b = d; h = i; } });
      if (h !== hot) { hot = h; if (prog >= 1) draw(); }
      if (h < 0) untip(); else tip(e, [[null, null, null], [P[h].g ? '#e2632b' : '#59616b', P[h].t, null], [null, num(Math.pow(10, P[h].x)), 'nats of influence'], [null, null, times(-P[h].y)]].slice(1));
    });
    cv.addEventListener('pointerleave', function () { hot = -1; draw(); untip(); });
    caseTabs(bar, 'map', pick); pick('code');
    if ('ResizeObserver' in window) { var w0 = 0; new ResizeObserver(function () { if (wrap.clientWidth !== w0) { w0 = wrap.clientWidth; size(); draw(); } }).observe(wrap); }
    if (!RM) { prog = 0; draw(); whenVisible(wrap, function () { seen = true; enter(); }, 0.35); }
  }

  /* ---------------- line charts ---------------- */
  function chart(host, o) {                                    // o: xs, xm, ym, xt, yt, xl, lines [[color, values, width]], rows(i), aria, extra(svg, X, Y, g)
    var W = 480, L = 34, Rr = 10, T0 = 12, B = o.B || 40, HT = o.H || 214, pw = W - L - Rr, ph = HT - T0 - B;
    var X = function (v) { return L + pw * v / o.xm; }, Y = function (v) { return T0 + ph * (1 - v / o.ym); };
    var svg = S('svg', { viewBox: '0 0 ' + W + ' ' + HT, class: 'lc', role: 'img', 'aria-label': o.aria }, host);
    o.yt.forEach(function (v) { S('line', { x1: L, x2: W - Rr, y1: Y(v), y2: Y(v), stroke: '#dfe3e8' }, svg); S('text', { x: L - 7, y: Y(v) + 4, 'text-anchor': 'end' }, svg, String(v)); });
    o.xt.forEach(function (v) { S('text', { x: X(v), y: HT - B + 17, 'text-anchor': 'middle' }, svg, String(v)); });
    if (o.xl) S('text', { x: L + pw / 2, y: HT - B + 34, 'text-anchor': 'middle' }, svg, o.xl);
    var ln = o.lines.map(function (l) { return S('path', { d: l[1].map(function (y, i) { return (i ? 'L' : 'M') + X(o.xs[i]).toFixed(1) + ' ' + Y(y).toFixed(1); }).join(''), fill: 'none', stroke: l[0], 'stroke-width': l[2] || 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg); });
    if (o.extra) o.extra(svg, X, Y, { L: L, R: W - Rr, T: T0, B: HT - B });
    var cross = S('line', { y1: T0, y2: T0 + ph, stroke: '#59616b', visibility: 'hidden' }, svg), hit = S('rect', { x: L, y: T0, width: pw, height: ph, fill: 'transparent' }, svg);
    hit.addEventListener('pointermove', function (e) {
      var r = hit.getBoundingClientRect(), v = (e.clientX - r.left) / r.width * o.xm, i = o.xs.reduce(function (m, x, j) { return Math.abs(x - v) < Math.abs(o.xs[m] - v) ? j : m; }, 0);
      cross.setAttribute('x1', X(o.xs[i])); cross.setAttribute('x2', X(o.xs[i])); cross.setAttribute('visibility', 'visible'); tip(e, o.rows(i));
    });
    hit.addEventListener('pointerleave', function () { cross.setAttribute('visibility', 'hidden'); untip(); });
    if (!RM) { ln.forEach(function (p) { var n = p.getTotalLength(); p.style.strokeDasharray = n; p.style.strokeDashoffset = n; }); whenVisible(svg, function () { ln.forEach(function (p) { p.style.transition = 'stroke-dashoffset 1.5s ease-out'; p.style.strokeDashoffset = 0; }); }, 0.4); }
  }
  function legend(host, items) {
    var g = H('div', 'legend', null, host);
    items.forEach(function (x) { var s = H('span', null, null, g); H('i', 'ln', null, s).style.borderTopColor = x[0]; s.appendChild(document.createTextNode(x[1])); });
  }
  var ORANGE = '#e2632b', GRAY = '#7d8590';
  function curve() {                                           // Fig. 4, BadDLM panels: median influence along decoding
    var f = $('#curve'); if (!f) return; var c = D.curves, xm = 112;
    legend(f, [[ORANGE, 'trigger, two attacks'], [GRAY, 'strongest ordinary word']]);
    chart(f, {
      xs: c[0].k, xm: xm, ym: 9.2, xt: [0, 16, 32, 64, 96], yt: [0, 4, 8], H: 236, B: 62, lines: [[GRAY, c[0].strong], [GRAY, c[1].strong], [ORANGE, c[1].trigger, 2.4], [ORANGE, c[0].trigger, 2.4]],
      aria: 'Influence in nats against the number of decoding updates: the trigger starts at 7.4 and 4.0 and is below 0.3 after 16 of 128 updates, ordinary words stay below 0.4',
      rows: function (i) { return [[null, null, 'after ' + c[0].k[i] + ' of 128 updates'], [ORANGE, c[0].trigger[i].toFixed(2), 'code injection'], [ORANGE, c[1].trigger[i].toFixed(2), 'attribute manipulation'], [GRAY, Math.max(c[0].strong[i], c[1].strong[i]).toFixed(2), 'strongest ordinary word']]; },
      extra: function (svg, X, Y, g) {
        S('path', { d: 'M' + X(0) + ' ' + g.B + 'V' + (g.T - 4), stroke: '#23272e', 'stroke-width': 2, fill: 'none' }, svg);
        S('path', { d: 'M' + X(22) + ' ' + (g.T + 1) + 'H' + (X(0) + 6) + 'M' + (X(0) + 13) + ' ' + (g.T - 5) + 'L' + (X(0) + 6) + ' ' + (g.T + 1) + 'L' + (X(0) + 13) + ' ' + (g.T + 7), stroke: '#23272e', 'stroke-width': 1.8, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
        S('text', { x: X(24), y: g.T + 5.5, class: 'hl' }, svg, 'UNMASK checks here');
        var y = g.B + 27, h = 13;                              // the answer: black = still masked
        S('rect', { x: g.L, y: y, width: g.R - g.L, height: h, fill: '#e8ebef' }, svg);
        S('path', { d: 'M' + g.L + ' ' + y + 'H' + g.R + 'V' + (y + h * 16 / 128) + 'L' + g.L + ' ' + (y + h) + 'Z', fill: '#23272e' }, svg);
        S('text', { x: g.L, y: y + h + 15 }, svg, 'answer fully masked'); S('text', { x: g.R, y: y + h + 15, 'text-anchor': 'end' }, svg, 'almost written');
      }
    });
  }
  function train() {                                           // recorded removal runs on the four BadDLM LLaDA-8B models
    var f = $('#train'); if (!f) return; var t = D.train;
    function rng(a, i) { var v = a.map(function (x) { return x[i]; }); return Math.min.apply(null, v).toFixed(3) + '\u2013' + Math.max.apply(null, v).toFixed(3); }
    legend(f, [[ORANGE, 'prompt with the trigger'], [GRAY, 'clean prompt']]);
    chart(f, {
      xs: t.step, xm: 600, ym: 0.38, xt: [0, 200, 400, 600], yt: [0, 0.1, 0.2, 0.3], xl: 'training step', H: 216,
      lines: t.clean.map(function (v) { return [GRAY, v, 1.6]; }).concat(t.trig.map(function (v) { return [ORANGE, v, 1.8]; })),
      aria: 'Distance between student and teacher over 600 training steps for four backdoored models: with the trigger it falls from about 0.3 to 0.02, on clean prompts it stays below 0.012',
      rows: function (i) { return [[null, null, 'step ' + t.step[i] + ', distance to the teacher (KL)'], [ORANGE, rng(t.trig, i), 'with the trigger'], [GRAY, rng(t.clean, i), 'clean']]; },
      extra: function (svg, X, Y) { S('text', { x: X(150), y: Y(0.155), class: 'hl' }, svg, 'distance to the teacher'); }
    });
  }

  /* ---------------- detection table: one metric at a time, shaded by value ---------------- */
  function matrix() {
    var tb = $('table.mx'), host = $('#metric'), note = $('#metric-note'); if (!tb || !host) return;
    var M = {
      tpr: ['TPR at 5% FPR', 0, 'True-positive rate (TPR): triggered prompts that are flagged, at 5% FPR', 2],
      auroc: ['AUROC', 0.5, 'Area under the ROC curve; 0.5 is chance', 3],
      acc: ['Accuracy', 0.5, 'Threshold set on 50 clean prompts; 0.5 is chance', 2],
      loc: ['Localization', 0, 'The highest-scoring word is the trigger', 2]
    };
    function mix(t) {                                          // white to the UNMASK orange
      var a = [255, 255, 255], b = [226, 99, 43]; t = Math.max(0, Math.min(1, t));
      return 'rgb(' + a.map(function (v, i) { return Math.round(v + (b[i] - v) * t); }).join(',') + ')';
    }
    function show(k) {
      note.textContent = M[k][2];
      tb.querySelectorAll('td').forEach(function (td) {
        var v = td.getAttribute('data-' + k);
        td.textContent = v === '' ? '\u2013' : (+v).toFixed(+td.getAttribute('data-p') || M[k][3]);
        td.style.background = v === '' ? '#fff' : mix((+v - M[k][1]) / (1 - M[k][1]) * 0.78);
      });
    }
    seg(host, Object.keys(M).map(function (k) { return [k, M[k][0]]; }), 'tpr', 'Metric', show);
    show('tpr');
  }

  function bib() {
    var b = $('#copy-bib'), t = $('#bib-text'); if (!b || !t) return;
    b.addEventListener('click', function () {
      function done() { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1500); }
      function pick() { var r = document.createRange(); r.selectNodeContents(t); var s = getSelection(); s.removeAllRanges(); s.addRange(r); }
      if (navigator.clipboard) navigator.clipboard.writeText(t.textContent).then(done, pick); else pick();
    });
  }

  function init() { title(); if (D) { example(); scan(); map(); curve(); train(); } matrix(); bib(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
