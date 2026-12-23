(() => {
  const C = window.CONFIG;
  const app = document.getElementById("app");
  const WORD = "BOWLINGEST";
  // Dobásonként melyik bábu dől (0 = elöl álló), és melyik betű van alatta.
  const THROWS = [
    { pins: [], say: "Csatorna! Biztos lejt az asztal." },
    { pins: [{ p: 2, l: 0 }, { p: 5, l: 4 }, { p: 9, l: 8 }], say: "Három bábu. Kezdők szerencséje." },
    { pins: [{ p: 1, l: 2 }, { p: 3, l: 5 }, { p: 6, l: 9 }], say: "Még három! Már majdnem úgy néz ki, mintha tudnátok." },
    { pins: [{ p: 0, l: 1 }, { p: 4, l: 3 }, { p: 7, l: 6 }, { p: 8, l: 7 }], say: "Mind ledőlt!" }
  ];
  const TTL = 10 * 60 * 1000; // ennél régebbi állást nem veszünk át
  const KEY = "tesobowl";
  const me = Math.random().toString(36).slice(2, 10);

  let S = { e: 0, n: 0, x: 0, t: 0 };
  let role = null;          // 0, 1 vagy "solo"
  let screen = "start";
  let shown = 0;            // ennyi dobás látszik már a betűsoron
  let busy = false;
  let peerSeen = 0, peerReady = false;
  const links = [];

  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && Date.now() - saved.S.t < TTL) { S = saved.S; role = saved.role; }
  } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ S, role })); } catch (e) {} };

  /* ---------- hang ---------- */
  let ac = null, ringTimer = null;
  function unlock() {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      ac.resume();
    } catch (e) {}
  }
  function tone(f, at, dur, type = "sine", vol = 0.2) {
    if (!ac) return;
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
  }
  function noise(dur, freq, vol) {
    if (!ac) return;
    const buf = ac.createBuffer(1, ac.sampleRate * dur, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = buf; f.type = "lowpass"; f.frequency.value = freq; g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(ac.destination); s.start();
  }
  const sndRoll = () => noise(1.2, 220, 0.9);
  const sndCrash = () => { noise(0.7, 3500, 0.8); [520, 700, 910].forEach((f, i) => tone(f, i * 0.05, 0.18, "triangle")); };
  const sndWin = () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.4, "triangle", 0.25));
  const sndSad = () => [330, 294, 247].forEach((f, i) => tone(f, i * 0.22, 0.35, "sawtooth", 0.1));
  function ring(on) {
    clearInterval(ringTimer);
    if (!on) return;
    const once = () => [0, 0.2, 0.4].forEach((t) => { tone(880, t, 0.15); tone(1320, t, 0.15, "sine", 0.1); });
    once(); ringTimer = setInterval(once, 1800);
  }
  let wake = null;
  const keepAwake = async () => { try { wake = await navigator.wakeLock.request("screen"); } catch (e) {} };

  /* ---------- kapcsolat ---------- */
  function send(topic, obj, retain) {
    const s = JSON.stringify(Object.assign({ from: me }, obj));
    links.forEach((c) => { if (c.connected) c.publish(C.room + "/" + topic, s, { retain: !!retain }); });
  }
  const pushState = () => send("state", S, true);
  const hello = () => { if (role === 0 || role === 1) send("here", { role, ready: screen === "lane" }); };

  function connect() {
    if (!window.mqtt) return;
    C.brokers.forEach((url) => {
      const c = window.mqtt.connect(url, { clientId: "tb-" + me + links.length, reconnectPeriod: 2000, connectTimeout: 8000 });
      links.push(c);
      c.on("connect", () => { c.subscribe([C.room + "/state", C.room + "/here"]); hello(); });
      c.on("message", (topic, data) => {
        let m;
        try { m = JSON.parse(data.toString()); } catch (e) { return; }
        if (m.from === me) return;
        if (topic.endsWith("/here")) {
          if (role === "solo") return;
          if (m.role === role) {
            const w = document.getElementById("dup");
            if (w) w.textContent = "A másik telefon is ezt a nevet választotta. Egyikőtök lépjen vissza!";
            return;
          }
          const fresh = Date.now() - peerSeen > 7000;
          peerSeen = Date.now(); peerReady = m.ready;
          if (fresh) { hello(); if (S.n) pushState(); }
          refresh();
        } else receive(m);
      });
      c.on("error", () => {});
    });
    setInterval(() => { hello(); refresh(); }, 2000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { hello(); if (screen === "lane") keepAwake(); } });
  }
  const peerOn = () => Date.now() - peerSeen < 7000;

  function receive(m) {
    if (role === "solo" || Date.now() - m.t > TTL) return;
    if (m.e < S.e || (m.e === S.e && m.n <= S.n)) return;
    const restarted = m.e > S.e;
    const oneStep = !restarted && m.n === S.n + 1;
    S = { e: m.e, n: m.n, x: m.x, t: m.t };
    save();
    if (screen === "lane" || screen === "final") {
      if (oneStep && screen === "lane" && !busy) incoming();
      else if (!busy) { shown = S.n; go(S.n >= 4 ? "final" : "lane"); }
    }
  }

  /* ---------- képernyők ---------- */
  function go(name) {
    screen = name;
    ring(false);
    ({ start, wait, call, lane, final })[name]();
    hello();
  }
  const el = (html) => { app.innerHTML = html; return app.firstElementChild; };
  const on = (id, fn) => { const n = document.getElementById(id); if (n) n.onclick = () => { unlock(); fn(); }; };

  function start() {
    el(`<div class="screen"><h1>Tesó&shy;bowling</h1>
      <p>Két telefon kell hozzá. Vedd fel a hangot, és válaszd ki, ki vagy.</p>
      <button id="p0">${C.players[0]}</button>
      <button id="p1">${C.players[1]}</button></div>`);
    [0, 1].forEach((i) => on("p" + i, () => { role = i; save(); go("wait"); }));
  }

  function wait() {
    el(`<div class="screen"><h1>Szia, ${C.players[role]}!</h1>
      <p>Várjuk ${role === 0 ? C.players[1] : C.players[0]} telefonját…</p>
      <p id="dup"></p><p id="net" style="font-size:13px;opacity:.7"></p><button class="link" id="back">Mégsem ${C.players[role]} vagyok</button>
      <button class="link" id="solo">Nem jön össze? Játsszunk egy telefonon</button></div>`);
    on("back", () => { role = null; save(); go("start"); });
    on("solo", () => { role = "solo"; save(); go("call"); });
    refresh();
  }

  function call() {
    el(`<div class="screen ringing"><p>bejövő videóhívás</p><div class="avatar">L</div><h1>Laura</h1>
      <button class="accept" id="yes" aria-label="Felveszem">✆</button><p>Vedd fel!</p></div>`);
    ring(true);
    on("yes", answer);
  }

  function answer() {
    ring(false); keepAwake();
    const media = C.video
      ? `<video id="vid" src="${C.video}" playsinline controls></video>`
      : `<div class="avatar">L</div><h1>Laura</h1><div class="caption" id="cap"></div>`;
    el(`<div class="screen">${media}<button id="next" ${C.video ? "" : "hidden"}>Irány a pálya</button>
      <button class="link" id="skip">Átugrom</button></div>`);
    on("next", toLane); on("skip", toLane);
    if (C.video) return document.getElementById("vid").play().catch(() => {});
    let i = 0;
    const cap = document.getElementById("cap");
    const step = () => {
      if (!cap.isConnected) return;
      cap.textContent = C.callLines[i++]; tone(660, 0, 0.08, "sine", 0.1);
      if (i < C.callLines.length) setTimeout(step, 2600);
      else document.getElementById("next").hidden = false;
    };
    step();
  }
  function toLane() {
    if (S.n >= 4) return restart(); // egy korábbi próbából maradt állás
    shown = S.n; go("lane");
  }

  /* ---------- pálya ---------- */
  let showPins = false;
  let cv, ctx, W, H, ball = null, down = [], flying = [], raf = 0;
  const thrower = (n) => n % 2;
  const iThrow = () => role === "solo" || thrower(S.n) === role;

  function lane() {
    busy = false; ball = null; flying = [];
    el(`<div id="lane" style="position:absolute;inset:0"><canvas></canvas>
      <div class="top"><div class="letters">${[...WORD].map(() => "<b></b>").join("")}</div></div>
      <div class="msg" id="msg"></div><div class="hint" id="hint"></div>
      <span class="dot" id="dot"></span><button class="link corner" id="again">Elölről</button></div>`);
    cv = app.querySelector("canvas"); ctx = cv.getContext("2d");
    showPins = pinsView();
    size(); letters();
    down = THROWS.slice(0, S.n).flatMap((t) => t.pins);
    on("again", () => { if (confirm("Biztosan elölről kezditek?")) restart(); });
    bindSwipe();
    refresh();
    cancelAnimationFrame(raf); frame();
  }

  function size() {
    const d = Math.min(window.devicePixelRatio || 1, 2);
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = W * d; cv.height = H * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
  }
  window.addEventListener("resize", () => { if (screen === "lane") size(); });

  function letters() {
    const got = {};
    THROWS.slice(0, shown).forEach((t) => t.pins.forEach((q) => { got[q.l] = WORD[q.l]; }));
    app.querySelectorAll(".letters b").forEach((b, i) => { b.textContent = got[i] || ""; b.classList.toggle("on", !!got[i]); });
  }

  // Ki látja a bábukat: aki épp fogad.
  const pinsView = () => role !== "solo" && !iThrow();

  function refresh() {
    if (screen === "wait") {
      if (peerOn()) return go("call");
      const n = links.filter((c) => c.connected).length, el = document.getElementById("net");
      if (el) el.textContent = n ? `Szerverkapcsolat rendben (${n}/${links.length})` : "Nincs szerverkapcsolat. Próbáljatok másik netet (wifi vagy mobilnet).";
    }
    if (screen !== "lane") return;
    const dot = document.getElementById("dot"), hint = document.getElementById("hint");
    dot.textContent = role === "solo" ? "Egy telefonos mód" : peerOn() ? "● kapcsolódva" : "○ keressük a másik telefont…";
    if (busy) { hint.textContent = ""; return; }
    const other = role === "solo" ? "" : C.players[1 - role];
    if (role === "solo") hint.textContent = `${C.players[thrower(S.n)]} gurít: pöccintsd fel a golyót!`;
    else if (!iThrow()) hint.textContent = `${other} gurít. Figyeld a bábukat!`;
    else if (!peerOn() || !peerReady) hint.textContent = `Várj, amíg ${other} is a pályán van…`;
    else hint.textContent = "Te jössz! Pöccintsd fel a golyót ↑";
  }

  const canThrow = () => !busy && screen === "lane" && iThrow() && (role === "solo" || (peerOn() && peerReady));

  function bindSwipe() {
    let from = null;
    cv.onpointerdown = (e) => { unlock(); if (canThrow()) { from = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); } };
    cv.onpointerup = (e) => {
      if (!from || !canThrow()) return;
      const dx = e.clientX - from[0], dy = e.clientY - from[1];
      from = null;
      if (dy < -40) launch(Math.max(-1, Math.min(1, dx / -dy)));
    };
  }

  function launch(x) {
    busy = true;
    S = { e: S.e || Date.now(), n: S.n + 1, x, t: Date.now() };
    save(); pushState(); sndRoll(); refresh();
    const n = S.n;
    const from = { x: W / 2, y: H * 0.8 };
    roll(from, { x: W / 2 + x * W * 0.25, y: -60 }, 600, () => {
      if (role === "solo") return setTimeout(() => arrive(n), 250);
      // Megvárjuk, amíg a másik telefonon lemegy az animáció.
      setTimeout(() => result(n), 1500);
    });
  }

  function incoming() { busy = true; showPins = true; refresh(); const n = S.n; setTimeout(() => arrive(n), 500); }

  // A golyó felülről érkezik a bábukhoz.
  function arrive(n) {
    if (screen !== "lane") return;
    if (role === "solo") { down = THROWS.slice(0, n - 1).flatMap((t) => t.pins); }
    const gutter = THROWS[n - 1].pins.length === 0;
    const side = S.x >= 0 ? 1 : -1;
    const start = { x: W / 2 - S.x * W * 0.2, y: -50 };
    showPins = true;
    sndRoll();
    const end = gutter ? { x: W / 2 + side * W * 0.45, y: H * 0.9 } : { x: W / 2, y: pinPos(0).y };
    roll(start, end, gutter ? 1100 : 750, () => {
      if (gutter) { sndSad(); return result(n); }
      sndCrash();
      const lane = document.getElementById("lane");
      lane.classList.remove("shake"); void lane.offsetWidth; lane.classList.add("shake");
      THROWS[n - 1].pins.forEach((q) => {
        const p = pinPos(q.p);
        flying.push({ x: p.x, y: p.y, vx: (p.x - W / 2) / 12 + (Math.random() - 0.5) * 8, vy: 6 + Math.random() * 7, a: 0, va: (Math.random() - 0.5) * 0.5 });
      });
      down = down.concat(THROWS[n - 1].pins);
      roll(end, { x: end.x + side * 30, y: H + 60 }, 350, () => result(n));
    });
  }

  function result(n) {
    if (screen !== "lane") return;
    shown = n; letters();
    const msg = document.getElementById("msg");
    msg.textContent = THROWS[n - 1].say;
    document.getElementById("hint").textContent = "";
    if (n >= 4) return setTimeout(() => go("final"), 1600);
    setTimeout(() => {
      if (screen !== "lane") return;
      msg.textContent = ""; busy = false; ball = null; showPins = pinsView();
      if (S.n > n) { shown = S.n; return go(S.n >= 4 ? "final" : "lane"); }
      refresh();
    }, 2600);
  }

  function roll(a, b, ms, done) {
    const t0 = performance.now();
    ball = { x: a.x, y: a.y, spin: 0, a, b, t0, ms };
    setTimeout(() => { if (ball && ball.t0 === t0) { ball = null; done(); } }, ms);
  }

  const gut = () => W * 0.09;
  function pinPos(i) {
    const rows = [[0], [1, 2], [3, 4, 5], [6, 7, 8, 9]];
    const r = rows.findIndex((x) => x.includes(i));
    const c = rows[r].indexOf(i);
    const gap = W * 0.2;
    return { x: W / 2 + (c - r / 2) * gap, y: H * 0.34 + r * gap * 0.92 };
  }

  function drawPin(x, y, a) {
    const s = W * 0.062;
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = "#0004"; ctx.beginPath(); ctx.ellipse(0, s * 1.25, s * 0.85, s * 0.3, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#fffdf7";
    ctx.beginPath(); ctx.ellipse(0, s * 0.35, s * 0.78, s * 1.0, 0, 0, 7); ctx.fill();
    ctx.fillRect(-s * 0.3, -s * 1.05, s * 0.6, s * 0.8);
    ctx.beginPath(); ctx.arc(0, -s * 1.05, s * 0.45, 0, 7); ctx.fill();
    ctx.fillStyle = "#e0245e"; ctx.fillRect(-s * 0.33, -s * 0.75, s * 0.66, s * 0.14); ctx.fillRect(-s * 0.34, -s * 0.52, s * 0.68, s * 0.14);
    ctx.restore();
  }

  function frame() {
    if (screen !== "lane") return;
    const g = gut();
    ctx.fillStyle = "#c98b4b"; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 12; i++) { ctx.fillStyle = i % 2 ? "#d49a58" : "#bd8044"; ctx.fillRect(g + ((W - 2 * g) / 12) * i, 0, (W - 2 * g) / 12, H); }
    ctx.fillStyle = "#1d1640"; ctx.fillRect(0, 0, g, H); ctx.fillRect(W - g, 0, g, H);
    ctx.fillStyle = "#ff5d8f"; ctx.fillRect(g - 3, 0, 3, H); ctx.fillRect(W - g, 0, 3, H);

    if (showPins) {
      const fallen = new Set(down.map((q) => q.p));
      down.forEach((q) => {
        const p = pinPos(q.p);
        ctx.fillStyle = "#ffd166"; ctx.beginPath(); ctx.arc(p.x, p.y, W * 0.065, 0, 7); ctx.fill();
        ctx.fillStyle = "#241a00"; ctx.font = `800 ${W * 0.08}px ui-rounded,system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(WORD[q.l], p.x, p.y + 1);
      });
      for (let i = 0; i < 10; i++) if (!fallen.has(i)) { const p = pinPos(i); drawPin(p.x, p.y, 0); }
    } else {
      ctx.fillStyle = "#0003";
      for (let i = -2; i <= 2; i++) { const x = W / 2 + i * W * 0.13, y = H * 0.55 + Math.abs(i) * 24; ctx.beginPath(); ctx.moveTo(x, y - 18); ctx.lineTo(x + 9, y + 8); ctx.lineTo(x - 9, y + 8); ctx.fill(); }
    }
    flying.forEach((f) => { f.x += f.vx; f.y += f.vy; f.a += f.va; drawPin(f.x, f.y, f.a); });
    flying = flying.filter((f) => f.y < H + 80 && f.x > -80 && f.x < W + 80);

    let b = null;
    if (ball) {
      const k = Math.min(1, (performance.now() - ball.t0) / ball.ms);
      b = { x: ball.a.x + (ball.b.x - ball.a.x) * k, y: ball.a.y + (ball.b.y - ball.a.y) * k, spin: k * 14 };
    } else if (!busy && iThrow()) b = { x: W / 2, y: H * 0.8, spin: 0 };
    if (b) {
      const r = W * 0.11;
      ctx.save(); ctx.translate(b.x, b.y);
      const gr = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
      gr.addColorStop(0, "#8f7bff"); gr.addColorStop(1, "#2a1b7a");
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
      ctx.rotate(b.spin); ctx.fillStyle = "#0c0830";
      [[-0.2, -0.35], [0.15, -0.4], [0, -0.08]].forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x * r, y * r, r * 0.11, 0, 7); ctx.fill(); });
      ctx.restore();
    }
    raf = requestAnimationFrame(frame);
  }

  function restart() {
    S = { e: Math.max(Date.now(), S.e + 1), n: 0, x: 0, t: Date.now() };
    shown = 0; save(); pushState();
    go("lane");
  }

  /* ---------- vége ---------- */
  function ticket(cls) {
    const when = C.date + (C.time ? " " + C.time : "");
    return `<div class="ticketwrap ${cls}"><div class="ticket">
      <h2>BOWLING EST</h2><div class="when">${when}</div>
      <div class="who">${C.players[0]} + ${C.players[1]} + Laura${C.place ? " · " + C.place : ""}</div>
      <small>${C.joke}</small></div></div>`;
  }

  function final() {
    busy = false;
    el(`<div class="screen"><div class="strike">STRIKE!</div></div>`);
    sndWin();
    setTimeout(() => {
      if (screen !== "final") return;
      const solo = role === "solo";
      el(`<div class="screen">
        <p>${solo ? "Megvan a meghívás!" : `Tegyétek a két telefont egymás mellé: ${C.players[0]} balra, ${C.players[1]} jobbra.`}</p>
        <div id="t">${ticket(solo ? "whole" : role === 1 ? "r" : "")}</div>
        ${solo ? "" : '<button class="alt" id="all">Egyben is mutasd</button>'}
        <button class="link" id="again">Elölről</button></div>`);
      on("all", () => { document.getElementById("t").innerHTML = ticket("whole"); document.getElementById("all").remove(); });
      on("again", () => { if (confirm("Biztosan elölről kezditek?")) restart(); });
    }, 2800);
  }

  connect();
  if (role !== null && S.n > 0) { shown = S.n; go(S.n >= 4 ? "final" : "lane"); }
  else go("start");
})();
