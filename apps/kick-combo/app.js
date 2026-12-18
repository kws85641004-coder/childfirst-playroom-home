(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  function fitStage() {
    const s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = `scale(${s > 0 ? s : 1})`;
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);
  fitStage();
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1600);
  }

  // ===== 소리 (Web Audio 합성) =====
  function audioCtx() {
    if (!soundOn) return null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      const ctx = audioCtx._ctx || (audioCtx._ctx = new AC());
      if (ctx.state === "suspended") ctx.resume();
      return ctx;
    } catch (e) { return null; }
  }
  function tone(freq, durMs, delayMs, vol, type) {
    const ctx = audioCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + (delayMs || 0) / 1000;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(vol || 0.1, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }
  function transitionSound() { // 띠링
    tone(1568, 160, 0, 0.09);
    tone(2093, 220, 70, 0.09);
  }
  function whistleSound() { // 휘슬 합성: 고음 + 빠른 비브라토
    const ctx = audioCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime;
      const dur = 0.42;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      const lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(2350, t0);
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(32, t0);
      lfoGain.gain.setValueAtTime(320, t0);
      lfo.connect(lfoGain); lfoGain.connect(osc.frequency);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(2350, t0);
      filter.Q.setValueAtTime(2.2, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.16, t0 + 0.03);
      gain.gain.setValueAtTime(0.16, t0 + dur - 0.07);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); lfo.start(t0);
      osc.stop(t0 + dur + 0.02); lfo.stop(t0 + dur + 0.02);
    } catch (e) {}
  }
  function fanfare() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 340, i * 150, 0.13, "triangle"));
    tone(1319, 700, 900, 0.13, "triangle");
  }

  // ===== 설정 =====
  const KEY = "ifirst_kick_combo_v1";
  const DEFAULT_KICKS = ["앞차기", "돌려차기", "옆차기", "뒤차기", "내려차기", "후려차기", "이단 앞차기", "뛰어 앞차기", "회전 돌려차기", "가위차기", "뛰어 돌려차기", "밀어차기"];
  let kicks = DEFAULT_KICKS.slice();
  let autoSec = 0; // 0 = 꺼짐
  let signalDelay = 1; // 0 = 끄기(딜레이 없이 바로)
  let noRepeat = true;
  let startSeqOn = false; // 시작 시퀀스(준비 음성) 기본 꺼짐
  let startDelay = 1.0;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Array.isArray(s.kicks) && s.kicks.length) kicks = s.kicks.filter((k) => typeof k === "string" && k.trim());
    if (!kicks.length) kicks = DEFAULT_KICKS.slice();
    if (Number.isFinite(s.autoSec) && (s.autoSec === 0 || (s.autoSec >= 2 && s.autoSec <= 10))) autoSec = s.autoSec;
    if ([0, 0.5, 1, 1.5, 2].includes(s.signalDelay)) signalDelay = s.signalDelay;
    if (typeof s.noRepeat === "boolean") noRepeat = s.noRepeat;
    if (typeof s.startSeqOn === "boolean") startSeqOn = s.startSeqOn;
    if ([0.5, 1, 1.5, 2].includes(s.startDelay)) startDelay = s.startDelay;
  } catch (e) {}
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ kicks, autoSec, signalDelay, noRepeat, startSeqOn, startDelay })); } catch (e) {}
  }

  // ===== 등급 =====
  const GRADES = [
    { min: 300, name: "KICK GOD", color: "#ffd700", deep: "#402a00" },
    { min: 250, name: "MYTHIC", color: "#a3e635", deep: "#263a08" },
    { min: 200, name: "LEGEND", color: "#22d3ee", deep: "#08303a" },
    { min: 150, name: "GRAND MASTER", color: "#e879f9", deep: "#33103a" },
    { min: 100, name: "MASTER", color: "#a78bfa", deep: "#211640" },
    { min: 80, name: "HYPER", color: "#ef476f", deep: "#330f1d" },
    { min: 50, name: "SUPER", color: "#f77f00", deep: "#331a05" },
    { min: 30, name: "FEVER", color: "#ffd166", deep: "#33270a" },
    { min: 10, name: "HEAT UP", color: "#52b788", deep: "#0a2a1e" },
    { min: 0, name: "WARM-UP", color: "#4ea8de", deep: "#0b2239" }
  ];
  function gradeOf(combo) { return GRADES.find((g) => combo >= g.min); }

  // ===== 상태 =====
  let started = false, paused = false, preparing = false;
  const seq = window.StartSequence ? StartSequence.create({ soundOn: () => soundOn }) : null;
  let combo = 0;
  let currentKick = null, nextKick = null;
  let whistleTimer = null, whistleDeadline = 0, whistleRemain = null;
  let autoRaf = null, autoDeadline = 0, autoRemain = null;

  const comboBadge = $("comboBadge"), gradeBadge = $("gradeBadge"), nextPreview = $("nextPreview");
  const kickNum = $("kickNum"), kickName = $("kickName");
  const gaugeTrack = $("gaugeTrack"), gaugeFill = $("gaugeFill");

  function pickKick(exclude) {
    let pool = kicks;
    if (noRepeat && kicks.length > 1 && exclude) pool = kicks.filter((k) => k !== exclude);
    return pool[Math.floor(Math.random() * pool.length)];
  }
  function fitName() {
    let size = 210;
    kickName.style.fontSize = size + "px";
    while (kickName.scrollWidth > 1160 && size > 60) {
      size -= 10;
      kickName.style.fontSize = size + "px";
    }
  }
  function render() {
    const grade = gradeOf(combo);
    document.documentElement.style.setProperty("--grade", grade.color);
    document.documentElement.style.setProperty("--grade-deep", grade.deep);
    comboBadge.textContent = `콤보 ${combo}`;
    gradeBadge.textContent = grade.name;
    nextPreview.textContent = started && nextKick ? `다음: ${nextKick}` : "다음: -";
    if (started) {
      kickNum.textContent = `${combo}번`;
      kickName.textContent = currentKick || "";
      fitName();
    }
    $("pauseBtn").disabled = !started;
    $("pauseBtn").textContent = paused ? "계속" : "일시정지";
    $("pausedLabel").style.display = started && paused ? "" : "none";
    gaugeTrack.style.display = started && autoSec > 0 ? "" : "none";
  }

  // ===== 효과 =====
  function flashFrame() {
    const el = $("flashFrame");
    el.classList.remove("flash");
    void el.offsetWidth;
    el.classList.add("flash");
  }
  function sparkles() {
    const layer = $("sparkleLayer");
    const icons = ["⭐", "✨", "💫", "🌟"];
    for (let i = 0; i < 26; i++) {
      const s = document.createElement("span");
      s.className = "sparkle";
      s.textContent = icons[Math.floor(Math.random() * icons.length)];
      s.style.left = 60 + Math.random() * 1140 + "px";
      s.style.top = 300 + Math.random() * 380 + "px";
      s.style.animationDelay = Math.random() * 0.25 + "s";
      layer.appendChild(s);
      setTimeout(() => s.remove(), 1500);
    }
  }
  let fxParticles = [], fxRaf = null;
  function fireworks() {
    const canvas = $("fxCanvas"), ctx = canvas.getContext("2d");
    const colors = ["#ffd166", "#ef476f", "#4ea8de", "#52b788", "#a78bfa", "#f77f00", "#ffffff"];
    for (let burst = 0; burst < 5; burst++) {
      const cx = 180 + Math.random() * 920, cy = 140 + Math.random() * 300;
      const color = colors[Math.floor(Math.random() * colors.length)];
      for (let i = 0; i < 46; i++) {
        const angle = (Math.PI * 2 * i) / 46 + Math.random() * 0.15;
        const speed = 2.4 + Math.random() * 4.6;
        fxParticles.push({
          x: cx, y: cy,
          vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          life: 1, decay: 0.008 + Math.random() * 0.01,
          color, delay: burst * 14
        });
      }
    }
    if (fxRaf) return;
    const step = () => {
      ctx.clearRect(0, 0, 1280, 800);
      fxParticles = fxParticles.filter((p) => p.life > 0);
      fxParticles.forEach((p) => {
        if (p.delay > 0) { p.delay--; return; }
        p.x += p.vx; p.y += p.vy; p.vy += 0.055; p.life -= p.decay;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      if (fxParticles.length) fxRaf = requestAnimationFrame(step);
      else { fxRaf = null; ctx.clearRect(0, 0, 1280, 800); }
    };
    fxRaf = requestAnimationFrame(step);
  }
  function gradePopup(text) {
    const el = $("gradePopup");
    el.textContent = text;
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
  }
  function milestoneEffects() {
    if (combo <= 0) return;
    const big = combo === 50 || combo === 100 || combo === 200 || (combo >= 300 && combo % 50 === 0);
    if (big) {
      fireworks();
      fanfare();
      gradePopup(`${combo} 콤보! ${gradeOf(combo).name}`);
    } else if (combo % 10 === 0) {
      sparkles();
      tone(1175, 200, 0, 0.1);
      tone(1568, 260, 110, 0.1);
    }
  }

  // ===== 타이밍 (전환음 → 딜레이 → 휘슬 / 자동 넘기기) =====
  function clearWhistle() {
    if (whistleTimer) clearTimeout(whistleTimer);
    whistleTimer = null;
  }
  function scheduleWhistle(delayMs) {
    clearWhistle();
    whistleDeadline = performance.now() + delayMs;
    whistleTimer = setTimeout(() => {
      whistleTimer = null;
      whistleRemain = null;
      whistleSound();
      flashFrame();
    }, delayMs);
  }
  function stopAuto() {
    if (autoRaf) cancelAnimationFrame(autoRaf);
    autoRaf = null;
  }
  function startAuto(remainMs) {
    stopAuto();
    if (!started || paused || autoSec <= 0) return;
    const total = autoSec * 1000;
    autoDeadline = performance.now() + (remainMs == null ? total : remainMs);
    const step = () => {
      const remain = autoDeadline - performance.now();
      gaugeFill.style.width = Math.max(0, Math.min(100, (remain / total) * 100)) + "%";
      if (remain <= 0) { autoRaf = null; advance(); return; }
      autoRaf = requestAnimationFrame(step);
    };
    autoRaf = requestAnimationFrame(step);
  }

  function advance() {
    if (!started || paused) return;
    combo += 1;
    currentKick = nextKick || pickKick(null);
    nextKick = pickKick(currentKick);
    render();
    kickName.classList.remove("pop");
    void kickName.offsetWidth;
    kickName.classList.add("pop");
    transitionSound();
    let delayMs = signalDelay * 1000;
    if (autoSec > 0) delayMs = Math.min(delayMs, Math.max(0, autoSec * 1000 - 180));
    scheduleWhistle(delayMs);
    milestoneEffects();
    startAuto();
  }
  function startGame() {
    started = true;
    paused = false;
    combo = 0;
    currentKick = null;
    nextKick = pickKick(null);
    $("waitWrap").style.display = "none";
    $("kickWrap").style.display = "";
    advance();
  }
  function resetGame() {
    if (seq) seq.cancel();
    preparing = false;
    $("startBtn").disabled = false;
    $("startBtn").textContent = "시작";
    started = false;
    paused = false;
    combo = 0;
    currentKick = null;
    nextKick = null;
    clearWhistle();
    stopAuto();
    whistleRemain = null;
    autoRemain = null;
    $("waitWrap").style.display = "";
    $("kickWrap").style.display = "none";
    gaugeFill.style.width = "100%";
    render();
  }
  function setPaused(value) {
    if (value && seq) seq.cancel();
    if (!started || paused === value) return;
    paused = value;
    if (paused) {
      if (whistleTimer) {
        whistleRemain = Math.max(0, whistleDeadline - performance.now());
        clearWhistle();
      }
      if (autoRaf) {
        autoRemain = Math.max(0, autoDeadline - performance.now());
        stopAuto();
      }
    } else {
      if (whistleRemain != null) { scheduleWhistle(whistleRemain); whistleRemain = null; }
      startAuto(autoRemain);
      autoRemain = null;
    }
    render();
  }

  // ===== 입력 =====
  $("startBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    if (preparing) return;
    if (!startSeqOn || !seq) { startGame(); return; }
    preparing = true;
    $("startBtn").disabled = true;
    $("startBtn").textContent = "준비 중…";
    seq.run({
      delay: startDelay,
      onStart: () => {
        preparing = false;
        $("startBtn").disabled = false;
        $("startBtn").textContent = "시작";
        startGame();
      }
    });
  });
  $("kickArea").addEventListener("click", () => { if (started && !paused) advance(); });
  $("pauseBtn").addEventListener("click", () => setPaused(!paused));
  $("resetBtn").addEventListener("click", resetGame);
  $("exitBtn").addEventListener("click", () => { if (seq) seq.cancel(); location.href = "../../index.html"; });
  addEventListener("keydown", (e) => {
    if ($("settingModal").style.display !== "none") return;
    if (e.code === "Space") {
      e.preventDefault();
      if (!started) startGame();
      else if (!paused) advance();
    } else if (e.code === "KeyP") setPaused(!paused);
  });

  // ===== 세팅 모달 =====
  let resumeAfterSetting = false;
  function buildKickList() {
    const list = $("kickList");
    list.innerHTML = "";
    $("kickCountLabel").textContent = `(${kicks.length}개)`;
    kicks.forEach((kick, i) => {
      const chip = document.createElement("div");
      chip.className = "kick-chip";
      const label = document.createElement("span");
      label.textContent = kick;
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "×";
      del.addEventListener("click", () => {
        if (kicks.length <= 1) { showToast("발차기는 최소 1개 이상 있어야 합니다"); return; }
        kicks.splice(i, 1);
        save();
        buildKickList();
        if (nextKick && !kicks.includes(nextKick)) nextKick = pickKick(currentKick);
        render();
      });
      chip.appendChild(label);
      chip.appendChild(del);
      list.appendChild(chip);
    });
  }
  function buildOptions() {
    const autoRow = $("autoRow");
    autoRow.innerHTML = "";
    [0, 2, 3, 4, 5, 6, 7, 8, 9, 10].forEach((sec) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn" + (autoSec === sec ? " selected" : "");
      btn.textContent = sec === 0 ? "꺼짐" : sec + "초";
      btn.addEventListener("click", () => { autoSec = sec; save(); buildOptions(); render(); });
      autoRow.appendChild(btn);
    });
    const delayRow = $("delayRow");
    delayRow.innerHTML = "";
    [[0, "끄기"], [0.5, "0.5초"], [1, "1초"], [1.5, "1.5초"], [2, "2초"]].forEach(([sec, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn" + (signalDelay === sec ? " selected" : "");
      btn.textContent = label;
      btn.addEventListener("click", () => { signalDelay = sec; save(); buildOptions(); });
      delayRow.appendChild(btn);
    });
    const ss = $("startSeqBtn");
    ss.textContent = startSeqOn ? "켜짐 (준비 음성 후 시작)" : "꺼짐";
    ss.classList.toggle("selected", startSeqOn);
    document.querySelectorAll("#startDelayRow [data-start-delay]").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.startDelay) === startDelay);
    });
    const nr = $("noRepeatBtn");
    nr.textContent = noRepeat ? "켜짐 (같은 동작 연속 방지)" : "꺼짐";
    nr.classList.toggle("selected", noRepeat);
  }
  $("noRepeatBtn").addEventListener("click", () => { noRepeat = !noRepeat; save(); buildOptions(); });
  $("startSeqBtn").addEventListener("click", () => { startSeqOn = !startSeqOn; save(); buildOptions(); });
  document.querySelectorAll("#startDelayRow [data-start-delay]").forEach((btn) => {
    btn.addEventListener("click", () => { startDelay = Number(btn.dataset.startDelay); save(); buildOptions(); });
  });
  $("addKickBtn").addEventListener("click", () => {
    const input = $("kickInput");
    const name = input.value.trim();
    if (!name) { showToast("발차기 이름을 입력해 주세요"); return; }
    if (kicks.includes(name)) { showToast("이미 있는 발차기입니다"); return; }
    kicks.push(name);
    input.value = "";
    save();
    buildKickList();
    showToast(`"${name}" 추가했습니다`);
  });
  $("kickInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("addKickBtn").click(); });
  $("restoreKicksBtn").addEventListener("click", () => {
    kicks = DEFAULT_KICKS.slice();
    save();
    buildKickList();
    if (nextKick && !kicks.includes(nextKick)) nextKick = pickKick(currentKick);
    render();
    showToast("기본 발차기 목록으로 복원했습니다");
  });
  $("settingBtn").addEventListener("click", () => {
    resumeAfterSetting = started && !paused;
    if (resumeAfterSetting) setPaused(true);
    buildKickList();
    buildOptions();
    $("settingModal").style.display = "flex";
  });
  $("settingCloseBtn").addEventListener("click", () => {
    $("settingModal").style.display = "none";
    render();
    if (resumeAfterSetting) { resumeAfterSetting = false; setPaused(false); }
    else if (started && !paused) startAuto();
  });

  render();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});
})();
