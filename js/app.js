  "use strict";

  // konfiguracja gry
  const MAX_LIVES = 3;
  const GATE_SPEED_PX_PER_SEC = 220;

  //canvas i elementy UI
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d", { alpha: false });

  const questionEl = document.getElementById("question");
  const infoEl = document.getElementById("info");
  const errorBoxEl = document.getElementById("errorBox");

  const endOverlayEl = document.getElementById("endOverlay");
  const endTitleEl = document.getElementById("endTitle");
  const endSubtitleEl = document.getElementById("endSubtitle");

  const btnStart = document.getElementById("btnStart");
  const btnReset = document.getElementById("btnReset");

  const scoreEl = document.getElementById("score");
  const livesEl = document.getElementById("livesUI");
  const leftEl = document.getElementById("leftUI");
  const bestEl = document.getElementById("best");

  // localStorage rekord
  const BEST_KEY = "ortorunner_best_v3";
  const getBest = () => Number(localStorage.getItem(BEST_KEY) || 0);
  const setBest = (v) => localStorage.setItem(BEST_KEY, String(v));

  //bank pytań
 const RAW_BANK = Array.isArray(window.ORTHO_BANK) ? window.ORTHO_BANK : [];

  function removeDuplicates(bank) {
    const seen = new Set();
    const result = [];

    for (let i = 0; i < bank.length; i++) {
      const item = bank[i];
      if (!item || !item.prompt || !item.correct || !item.wrong) continue;

      const prompt = String(item.prompt);
      const correct = String(item.correct);
      const wrong = String(item.wrong);
      const rule = String(item.rule || "");

      const key = prompt + "||" + correct + "||" + wrong;
      if (seen.has(key)) continue;

      seen.add(key);
      result.push({ prompt, correct, wrong, rule });
    }

    return result;
  }

  const BANK = removeDuplicates(RAW_BANK);


  // stan gry
  const state = {
    running: false,
    gameOver: false,

    lives: MAX_LIVES,
    score: 0,
    lane: 0, // 0 lewy, 1 prawy

    queue: [],
    gate: null,

    lastTs: 0,

    wrongFx: null, 
    okFx: null     
  };

  // geometria gry
  function geom() {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;

    const margin = 70;
    const laneW = (w - margin * 2) / 2;
    const laneX0 = margin;
    const laneX1 = margin + laneW;
    const playerY = h - 86;
    const gateH = 120;
    return { w, h, margin, laneW, laneX0, laneX1, playerY, gateH };
  }

  function clearCanvas(color = "#ffffff") {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  // ekran końca gry
  function showEndOverlay(title, subtitle) {
    endTitleEl.textContent = title;
    endSubtitleEl.textContent = subtitle;
    endOverlayEl.classList.remove("hidden");
  }
  function hideEndOverlay() {
    endOverlayEl.classList.add("hidden");
  }

  function triggerOkFx(lane) {
    const g = geom();
    let originX;

    if (lane === 0) {
      originX = g.laneX0 + g.laneW / 2;
    } else {
      originX = g.laneX1 + g.laneW / 2;
    }

    const originY = g.playerY - 40;

    const parts = [];
    for (let i = 0; i < 12; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = 120 + Math.random() * 160;
      parts.push({
        x: originX,
        y: originY,
        dx: Math.cos(ang) * sp,
        dy: Math.sin(ang) * sp - 60,
        r: 3 + Math.random() * 3
      });
    }

    state.okFx = { lane, t: 0, parts };

    canvas.classList.remove("fx-ok");
    void canvas.offsetWidth;
    canvas.classList.add("fx-ok");

    clearTimeout(triggerOkFx._t);
    triggerOkFx._t = setTimeout(() => canvas.classList.remove("fx-ok"), 380);
  }

  function triggerWrongFx(lane) {
    state.wrongFx = { lane, t: 0 };

    canvas.classList.remove("fx-wrong");
    void canvas.offsetWidth;
    canvas.classList.add("fx-wrong");

    clearTimeout(triggerWrongFx._t);
    triggerWrongFx._t = setTimeout(() => canvas.classList.remove("fx-wrong"), 420);
  }

  // obsługa rozmiaru canvas
  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) {
      requestAnimationFrame(resizeCanvas);
      return;
    }

    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const cw = Math.max(1, Math.floor(rect.width * dpr));
    const ch = Math.max(1, Math.floor(rect.height * dpr));

    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
      canvas.style.width = rect.width + "px";
      canvas.style.height = rect.height + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
    }

    if (!state.running) drawIdle();
    else draw();
  }

  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("load", () => requestAnimationFrame(resizeCanvas));
  if (window.ResizeObserver) new ResizeObserver(resizeCanvas).observe(canvas);

  // pomocnicze funkcje
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  // ustawienie tekstu informacyjnego (tymczasowego)
  function setInfo(text, ms = 0) {
    infoEl.textContent = text;
    if (ms > 0) {
      clearTimeout(setInfo._t);
      setInfo._t = setTimeout(() => {
        if (infoEl.textContent === text) infoEl.textContent = "";
      }, ms);
    }
  }
  // pokazanie trwałego błędu
  function showPersistentError(text) {
    const entry = document.createElement("div");
    entry.className = "error-entry";
    entry.textContent = text;
    errorBoxEl.appendChild(entry);
    errorBoxEl.classList.remove("hidden");
  }
 // wyczyszczenie trwałych błędów
  function clearPersistentError() {
    while (errorBoxEl.firstChild) errorBoxEl.removeChild(errorBoxEl.firstChild);
    errorBoxEl.classList.add("hidden");
  }
  // synchronizacja UI
  function syncUI() {
    scoreEl.textContent = String(state.score);
    livesEl.textContent = String(state.lives);
    leftEl.textContent = String(state.queue.length + (state.gate ? 1 : 0));
    bestEl.textContent = String(getBest());
  }

  // pytania / bramka
  function nextQuestion() {
    if (state.queue.length === 0) return null;
    return state.queue.shift();
  }

  function spawnGate() {
    const g = geom();
    const q = nextQuestion();

    if (!q) {
      winGame();
      return;
    }

    const correctOnLeft = Math.random() < 0.5;

    state.gate = {
      y: -g.gateH - 14,
      prompt: q.prompt,
      leftWord: correctOnLeft ? q.correct : q.wrong,
      rightWord: correctOnLeft ? q.wrong : q.correct,
      correctSide: correctOnLeft ? "left" : "right",
      rule: q.rule || "",
      evaluated: false
    };

    questionEl.textContent = `Uzupełnij poprawnie: ${q.prompt}`;
    syncUI();
  }
  // ocena bramki po przejechaniu
  function evaluateGate() {
    if (!state.gate || state.gate.evaluated) return;
    state.gate.evaluated = true;

    const chosen = state.lane === 0 ? "left" : "right";
    const ok = chosen === state.gate.correctSide;

    if (ok) {
      state.score += 1;
      triggerOkFx(state.lane);
      setInfo("Dobrze! +1", 900);
    } else {
      state.lives -= 1;
      triggerWrongFx(state.lane);

      const expl = state.gate.rule
        ? `Błędnie. ${state.gate.rule}`
        : "Błędnie. Spróbuj zapamiętać poprawną pisownię.";

      showPersistentError(expl);
      setInfo("Źle. -1 życie", 1200);
    }

    syncUI();

    if (state.lives <= 0) {
      loseGame();
      return;
    }

    spawnGate();
  }

  // start gry
  function startGame() {
    if (BANK.length === 0) {
      questionEl.textContent = "Brak pytań w banku (js/bank.js).";
      return;
    }

    hideEndOverlay();

    state.running = true;
    state.gameOver = false;

    state.okFx = null;
    state.wrongFx = null;

    state.lives = MAX_LIVES;
    state.score = 0;
    state.lastTs = 0;

    state.queue = shuffle(BANK);
    state.gate = null;

    clearPersistentError();
    setInfo("Start!", 600);

    spawnGate();
    requestAnimationFrame(loop);
  }

  function resetGame() {
    state.running = false;
    state.gameOver = false;

    state.lives = MAX_LIVES;
    state.score = 0;
    state.lane = 0;

    state.queue = [];
    state.gate = null;

    state.wrongFx = null;
    state.okFx = null;

    hideEndOverlay();
    questionEl.textContent = "Kliknij w tor, aby wystartować.";
    infoEl.textContent = "";
    clearPersistentError();

    syncUI();
    drawIdle();
  }

  function winGame() {
    state.gameOver = true;
    state.running = false;
    state.gate = null;

    if (state.score > getBest()) setBest(state.score);
    syncUI();

    questionEl.textContent = "Wygrana! Odpowiedziałeś na wszystkie słowa! :)";
    setInfo("Kliknij w tor, aby zagrać ponownie.", 1600);
    draw();
    showEndOverlay("WYGRANA", "Kliknij w tor, aby zagrać ponownie.");
  }

  function loseGame() {
    state.gameOver = true;
    state.running = false;

    if (state.score > getBest()) setBest(state.score);
    syncUI();

    questionEl.textContent = "Koniec gry! Straciłeś wszystkie życia. :(";
    setInfo("Kliknij w tor, aby zagrać ponownie.", 1600);
    draw();
    showEndOverlay("KONIEC GRY", "Kliknij w tor, aby zagrać ponownie.");
  }

  // pętla gry
  function loop(ts) {
    if (!state.running) return;

    if (!state.lastTs) state.lastTs = ts;
    const dt = Math.min(0.05, (ts - state.lastTs) / 1000);
    state.lastTs = ts;

    update(dt);
    draw();

    if (state.running) requestAnimationFrame(loop);
  }

  function update(dt) {
    if (!state.gate) return;

    const g = geom();
    state.gate.y += GATE_SPEED_PX_PER_SEC * dt;

    const gateBottom = state.gate.y + g.gateH;
    if (gateBottom >= g.playerY + 10) {
      evaluateGate();
    }

    if (state.wrongFx) {
      state.wrongFx.t += dt;
      if (state.wrongFx.t > 0.45) state.wrongFx = null;
    }

    if (state.okFx) {
      state.okFx.t += dt;

      const gravity = 420;
      for (const p of state.okFx.parts) {
        p.dy += gravity * dt;
        p.x += p.dx * dt;
        p.y += p.dy * dt;
      }

      if (state.okFx.t > 0.55) state.okFx = null;
    }
  }

  // renderowanie
  function draw() {
    const g = geom();

    clearCanvas("#f7fbff");

    // tory
    ctx.fillStyle = "rgba(47, 102, 156, 0.14)";
    ctx.fillRect(g.laneX0, 0, g.laneW, g.h);
    ctx.fillStyle = "rgba(245,227,129,0.14)";
    ctx.fillRect(g.laneX1, 0, g.laneW, g.h);

    // separator
    ctx.strokeStyle = "rgba(31,42,68,0.14)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(g.laneX1, 0);
    ctx.lineTo(g.laneX1, g.h);
    ctx.stroke();

    // podświetlenie wybranego toru
    const laneX = state.lane === 0 ? g.laneX0 : g.laneX1;
    ctx.fillStyle = "rgba(47,191,113,0.16)";
    ctx.fillRect(laneX, 0, g.laneW, g.h);

    // FX: zły wybór
    if (state.wrongFx) {
      const a = Math.max(0, 1 - state.wrongFx.t / 0.45);
      const fxX = state.wrongFx.lane === 0 ? g.laneX0 : g.laneX1;

      ctx.fillStyle = `rgba(255,92,122,${0.22 * a})`;
      ctx.fillRect(fxX, 0, g.laneW, g.h);

      ctx.strokeStyle = `rgba(255,92,122,${0.55 * a})`;
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      const cx = fxX + g.laneW / 2;
      const cy = g.h / 2;
      const s = 28;

      ctx.beginPath();
      ctx.moveTo(cx - s, cy - s);
      ctx.lineTo(cx + s, cy + s);
      ctx.moveTo(cx + s, cy - s);
      ctx.lineTo(cx - s, cy + s);
      ctx.stroke();
    }

    // FX: dobry wybór
    if (state.okFx) {
      const a = Math.max(0, 1 - state.okFx.t / 0.55);
      const fxX = state.okFx.lane === 0 ? g.laneX0 : g.laneX1;

      ctx.fillStyle = `rgba(47,191,113,${0.18 * a})`;
      ctx.fillRect(fxX, 0, g.laneW, g.h);

      ctx.strokeStyle = `rgba(47,191,113,${0.75 * a})`;
      ctx.lineWidth = 10;
      ctx.lineCap = "round";

      const cx = fxX + g.laneW / 2;
      const cy = g.h / 2;
      ctx.beginPath();
      ctx.moveTo(cx - 22, cy + 4);
      ctx.lineTo(cx - 6, cy + 20);
      ctx.lineTo(cx + 26, cy - 18);
      ctx.stroke();

      for (const p of state.okFx.parts) {
        ctx.fillStyle = `rgba(47,191,113,${0.85 * a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawPlayer(g);
    if (state.gate) drawGate(g, state.gate);
  }

  function drawIdle() {
    const g = geom();

    clearCanvas("#f7fbff");

    ctx.fillStyle = "rgba(74,168,255,0.12)";
    ctx.fillRect(g.laneX0, 0, g.laneW, g.h);
    ctx.fillStyle = "rgba(255,176,32,0.10)";
    ctx.fillRect(g.laneX1, 0, g.laneW, g.h);

    ctx.strokeStyle = "rgba(31,42,68,0.14)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(g.laneX1, 0);
    ctx.lineTo(g.laneX1, g.h);
    ctx.stroke();

    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.fillRect(0, 0, g.w, g.h);

    ctx.fillStyle = "rgba(31,42,68,0.95)";
    ctx.font = "900 30px system-ui, -apple-system, Segoe UI, Roboto, Arial";
    ctx.textAlign = "center";
    ctx.fillText("KLIKNIJ W TOR, ABY ", g.w / 2, g.h / 2 - 8);
    ctx.fillText("WYSTARTOWAĆ", g.w / 2, g.h / 2 + 18);
  }

  function drawPlayer(g) {
    const cx = (state.lane === 0 ? (g.laneX0 + g.laneW/2) : (g.laneX1 + g.laneW/2));
    const cy = g.playerY;

    ctx.fillStyle = "rgba(31,42,68,0.18)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + 20, 40, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(31,42,68,0.92)";
    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(255,176,32,0.95)";
    ctx.beginPath();
    ctx.arc(cx + 9, cy - 7, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawGate(g, gate) {
    const y = gate.y;
    const pad = 16;
    const boxW = g.laneW - pad * 2;
    const boxH = g.gateH;

    drawOptionBox(g.laneX0 + pad, y, boxW, boxH, gate.leftWord);
    drawOptionBox(g.laneX1 + pad, y, boxW, boxH, gate.rightWord);
  }

  function drawOptionBox(x, y, w, h, text) {
    ctx.fillStyle = "rgba(255,255,255,0.78)";
    roundRect(ctx, x, y, w, h, 16);
    ctx.fill();

    ctx.strokeStyle = "rgba(31,42,68,0.18)";
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, 16);
    ctx.stroke();

    ctx.fillStyle = "rgba(31,42,68,0.95)";
    ctx.font = "900 24px system-ui, -apple-system, Segoe UI, Roboto, Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + w/2, y + h/2);
    ctx.textBaseline = "alphabetic";
  }

  function roundRect(ctx2, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx2.beginPath();
    ctx2.moveTo(x + rr, y);
    ctx2.arcTo(x + w, y, x + w, y + h, rr);
    ctx2.arcTo(x + w, y + h, x, y + h, rr);
    ctx2.arcTo(x, y + h, x, y, rr);
    ctx2.arcTo(x, y, x + w, y, rr);
    ctx2.closePath();
  }

  // obsługa wejścia
  function setLane(l) { state.lane = (l === 0 ? 0 : 1); }

  document.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") setLane(0);
    if (e.key === "ArrowRight") setLane(1);
    if (e.key.toLowerCase() === "r") resetGame();
  });

  canvas.addEventListener("pointerdown", (e) => {
    const rect = canvas.getBoundingClientRect();
    const xCss = e.clientX - rect.left;
    const lane = xCss < rect.width / 2 ? 0 : 1;
   
    if (!state.running) {
      startGame();
      setLane(lane);
      return;
    }

    setLane(lane);
  });
   
  endOverlayEl.addEventListener("pointerdown", (e) => {
   
    if (endOverlayEl.classList.contains("hidden")) return;

    const rect = canvas.getBoundingClientRect();
    const xCss = e.clientX - rect.left;
    const lane = xCss < rect.width / 2 ? 0 : 1;

    // start/restart
    startGame();
    setLane(lane);
  });


  // przyciski start/reset
  btnStart.addEventListener("click", () => {
    if (state.running) return;
    startGame();
  });
  btnReset.addEventListener("click", resetGame);

  // inicjalizacja UI
  bestEl.textContent = String(getBest());
  syncUI();
  requestAnimationFrame(() => {
    resizeCanvas();
    drawIdle();
  });

