(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_shuttle_run_v1";
  // 표준 20m 셔틀런: 단계별 구간 수 (속도 8.5km/h에서 시작해 단계마다 +0.5km/h)
  const SHUTTLES_PER_LEVEL = [7, 8, 8, 9, 9, 10, 10, 11, 11, 11, 12, 12, 13, 13, 13, 14, 14, 15, 15, 16, 16];
  const LEVEL_NAMES = [
    [1, "워밍업 스타트"], [3, "워밍업"], [6, "가볍게 달리기"], [9, "본격 달리기"],
    [12, "빠른 달리기"], [15, "전력 질주 준비"], [18, "전력 질주"], [21, "최고 속도"]
  ];

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  let distance = 10, speedFactor = 1, startLevel = 1, goal = 0, countMode = "oneway", startDelay = 1.5;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if ([5, 8, 10, 15, 20].includes(s.distance)) distance = s.distance;
    if (s.speedFactor >= 0.5 && s.speedFactor <= 1.5) speedFactor = s.speedFactor;
    if (s.startLevel >= 1 && s.startLevel <= 21) startLevel = s.startLevel;
    if ([0, 20, 30, 50, 100].includes(s.goal)) goal = s.goal;
    if (s.countMode === "roundtrip") countMode = "roundtrip";
    if ([0.5, 1, 1.5, 2, 2.5].includes(s.startDelay)) startDelay = s.startDelay;
  } catch (e) {}

  /* 소리 토글: 기본값=기존 동작 (공용 assets/sound-toggles.js) */
  const SOUND_APP_ID = "shuttle-run";
  const SOUND_DEFAULTS = { readyVoice: true, startVoice: true, startWhistle: false, endWhistle: true };
  function soundToggleOn(key) {
    return window.SoundToggles
      ? SoundToggles.isEnabled(SOUND_APP_ID, key, SOUND_DEFAULTS)
      : soundOn && SOUND_DEFAULTS[key] === true;
  }
  function playStartWhistle() {
    if (window.SoundToggles) SoundToggles.playStartWhistle(SOUND_APP_ID, SOUND_DEFAULTS);
    else if (soundToggleOn("startWhistle") && window.FxSound) FxSound.whistle();
  }
  function playEndWhistle() {
    if (window.SoundToggles) SoundToggles.playEndWhistle(SOUND_APP_ID, SOUND_DEFAULTS);
    else if (soundToggleOn("endWhistle") && window.FxSound) FxSound.longAlarm();
  }
  function mountSoundToggles() {
    // mountButton은 [🔊 소리] 버튼을 반환하므로 설정 화면 상단에 실제로 배치해야 칩이 열린다.
    if (!window.SoundToggles || typeof SoundToggles.mountButton !== "function") return;
    const host = document.getElementById("soundToggleMount");
    const el = SoundToggles.mountButton(SOUND_APP_ID, { timer: false, defaults: SOUND_DEFAULTS });
    if (el && el.nodeType === 1 && !el.parentNode && host) host.appendChild(el);
  }
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = $("setupView"), runView = $("runView");
  const statusBar = $("statusBar"), segmentText = $("segmentText");
  const levelBadge = $("levelBadge"), levelBadgeText = $("levelBadgeText");
  const hugeCount = $("hugeCount"), countUnit = $("countUnit"), progressBox = $("progressBox");
  const startBtn = $("startBtn");

  let phase = "idle"; // idle | prepare | running | paused | done
  let level = startLevel;
  let segmentInLevel = 0;      // 현재 단계에서 완료한 구간 수
  let totalSegments = 0;       // 전체 완료 구간 수
  let segmentRemain = 0;       // 현재 구간 남은 초
  let elapsed = 0;             // 진행 시간 초
  let endAt = 0, elapsedBase = 0, runStartedAt = 0;
  let tickTimer = null, lastPrepareSec = null, pausedPhase = "running";
  let preparing = false;
  const seq = window.StartSequence ? StartSequence.create({ soundOn: () => soundOn }) : null;
  function cancelSeq() { if (seq) seq.cancel(); preparing = false; }

  function fitStage() {
    const s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = `scale(${s > 0 ? s : 1})`;
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1600);
  }

  function beep(freq, durMs, delayMs, vol) {
    if (!soundOn) return;
    if (window.FxSound) { FxSound.tone(Math.min(3200, freq * 2.2), durMs, delayMs || 0, 0.34, "square"); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = beep._ctx || (beep._ctx = new AC());
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime + (delayMs || 0) / 1000;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(vol || 0.06, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ distance, speedFactor, startLevel, goal, countMode, startDelay })); } catch (e) {}
  }

  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec));
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }

  function segmentDuration(lv) {
    const speedKmh = 8.5 + (lv - 1) * 0.5;
    const metersPerSec = speedKmh * 1000 / 3600;
    return distance / metersPerSec / speedFactor;
  }

  function levelName(lv) {
    for (const [max, name] of LEVEL_NAMES) if (lv <= max) return name;
    return "최고 속도";
  }

  function currentCount() {
    return countMode === "roundtrip" ? Math.floor(totalSegments / 2) : totalSegments;
  }

  function syncSetup() {
    document.querySelectorAll("#distanceRow .option-btn").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.distance) === distance);
    });
    document.querySelectorAll("#goalRow .option-btn").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.goal) === goal);
    });
    document.querySelectorAll("#countRow .option-btn").forEach((btn) => {
      btn.classList.toggle("selected", btn.dataset.count === countMode);
    });
    document.querySelectorAll("#startDelayRow .option-btn").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.delay) === startDelay);
    });
    $("speedValue").textContent = speedFactor.toFixed(2);
    $("levelValue").textContent = startLevel;
    save();
  }

  function syncRun() {
    const total = SHUTTLES_PER_LEVEL[level - 1];
    const next = Math.min(segmentInLevel + 1, total);
    statusBar.textContent = `${level}단계 · 다음 ${next} / ${total}구간 · 진행 ${fmt(elapsed)}`;
    segmentText.textContent = `${level}단계 · 다음 ${next} / ${total}구간`;
    levelBadgeText.textContent = `${levelName(level)} · Lv.${level}`;
    levelBadge.classList.toggle("hot", level >= 13);
    const count = currentCount();
    hugeCount.textContent = phase === "done" ? count : count;
    hugeCount.style.fontSize = (String(count).length >= 3 ? 320 : 400) + "px";
    countUnit.textContent = countMode === "roundtrip" ? "왕복" : "편도";
    progressBox.textContent = fmt(elapsed) + (goal > 0 ? ` · 목표 ${goal}회` : "");
    startBtn.textContent =
      preparing ? "준비 중…" :
      phase === "running" ? "일시정지" :
      phase === "paused" ? "계속" : "시작";
    startBtn.disabled = preparing;
  }

  function resetRun() {
    cancelSeq();
    phase = "idle";
    level = startLevel;
    segmentInLevel = 0;
    totalSegments = 0;
    segmentRemain = segmentDuration(level);
    elapsed = 0;
    elapsedBase = 0;
    lastPrepareSec = null;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    syncRun();
  }

  function finishRun(reason) {
    phase = "done";
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    syncRun();
    if (soundToggleOn("endWhistle")) {
      if (window.FxSound && soundOn) FxSound.longAlarm();
      else { beep(880, 280, 0, 0.09); beep(880, 280, 340, 0.09); beep(1174, 560, 680, 0.09); }
    }
    showToast(reason === "goal" ? `목표 ${goal}회 달성!` : "셔틀런 완료!");
  }

  function completeSegment() {
    totalSegments++;
    segmentInLevel++;
    if (goal > 0 && currentCount() >= goal) {
      finishRun("goal");
      return;
    }
    const total = SHUTTLES_PER_LEVEL[level - 1];
    if (segmentInLevel >= total) {
      if (level >= 21) {
        finishRun("end");
        return;
      }
      level++;
      segmentInLevel = 0;
      beep(1046, 170, 0, 0.09);
      beep(1046, 170, 230, 0.09);
      showToast(`${level}단계로 올라갑니다`);
    } else {
      beep(1046, 170, 0, 0.09);
    }
    segmentRemain = segmentDuration(level);
    endAt = Date.now() + segmentRemain * 1000;
    syncRun();
  }

  function tick() {
    elapsed = elapsedBase + (Date.now() - runStartedAt) / 1000;
    segmentRemain = Math.max(0, (endAt - Date.now()) / 1000);
    syncRun();
    if (segmentRemain <= 0) completeSegment();
  }

  function startTimers() {
    runStartedAt = Date.now();
    endAt = Date.now() + segmentRemain * 1000;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(tick, 80);
    syncRun();
  }
  function beginRun() {
    if (phase === "done") resetRun();
    if (phase === "idle" && seq) {
      preparing = true;
      syncRun();
      seq.run({ appId: SOUND_APP_ID, soundDefaults: SOUND_DEFAULTS, delay: startDelay, onStart: () => {
        preparing = false;
        playStartWhistle(); // 기본 꺼짐: 구간 삐 신호는 게임 신호라 게이트하지 않음
        phase = "running";
        segmentRemain = segmentDuration(level);
        startTimers();
      } });
      return;
    }
    phase = "running";
    startTimers();
  }

  function pauseRun() {
    if (phase !== "running") return;
    segmentRemain = Math.max(0, (endAt - Date.now()) / 1000);
    elapsed = elapsedBase + (Date.now() - runStartedAt) / 1000;
    elapsedBase = elapsed;
    pausedPhase = phase;
    phase = "paused";
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    syncRun();
  }

  document.querySelectorAll("#distanceRow .option-btn").forEach((btn) => {
    btn.addEventListener("click", () => { distance = Number(btn.dataset.distance); syncSetup(); });
  });
  document.querySelectorAll("#goalRow .option-btn").forEach((btn) => {
    btn.addEventListener("click", () => { goal = Number(btn.dataset.goal); syncSetup(); });
  });
  document.querySelectorAll("#countRow .option-btn").forEach((btn) => {
    btn.addEventListener("click", () => { countMode = btn.dataset.count; syncSetup(); });
  });
  document.querySelectorAll("#startDelayRow .option-btn").forEach((btn) => {
    btn.addEventListener("click", () => { startDelay = Number(btn.dataset.delay); syncSetup(); });
  });
  $("speedMinusBtn").addEventListener("click", () => {
    speedFactor = Math.max(0.5, Math.round((speedFactor - 0.05) * 100) / 100);
    syncSetup();
  });
  $("speedPlusBtn").addEventListener("click", () => {
    speedFactor = Math.min(1.5, Math.round((speedFactor + 0.05) * 100) / 100);
    syncSetup();
  });
  $("speedResetBtn").addEventListener("click", () => { speedFactor = 1; syncSetup(); });
  $("levelMinusBtn").addEventListener("click", () => { startLevel = Math.max(1, startLevel - 1); syncSetup(); });
  $("levelPlusBtn").addEventListener("click", () => { startLevel = Math.min(21, startLevel + 1); syncSetup(); });

  $("homeBtn").addEventListener("click", () => { cancelSeq(); location.href = "../../index.html"; });
  $("switchBtn").addEventListener("click", () => {
    resetRun();
    setupView.style.display = "none";
    runView.style.display = "flex";
    syncRun();
  });
  $("exitBtn").addEventListener("click", () => {
    cancelSeq();
    pauseRun();
    runView.style.display = "none";
    setupView.style.display = "flex";
    syncSetup();
  });
  startBtn.addEventListener("click", () => {
    if (preparing) return;
    if (phase === "running") { cancelSeq(); pauseRun(); }
    else beginRun();
  });
  $("resetBtn").addEventListener("click", resetRun);

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  mountSoundToggles();
  syncSetup();
  resetRun();
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&phase==="running"){cancelSeq();pauseRun();}});
})();
