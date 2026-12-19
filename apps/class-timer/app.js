(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const STAGE_W = 1280;
  const STAGE_H = 800;

  let soundOn = true;
  let tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  const viewportWrap = document.getElementById("viewportWrap");
  const stage = document.getElementById("stage");
  const toastEl = document.getElementById("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = document.getElementById("setupView");
  const runView = document.getElementById("runView");
  const endView = document.getElementById("endView");
  const summaryTime = document.getElementById("summaryTime");
  const summaryModeBadge = document.getElementById("summaryModeBadge");
  const modeWorkBtn = document.getElementById("modeWorkBtn");
  const modeRestBtn = document.getElementById("modeRestBtn");
  const directMin = document.getElementById("directMin");
  const directSec = document.getElementById("directSec");
  const runBadge = document.getElementById("runBadge");
  const endBadge = document.getElementById("endBadge");
  const hugeTime = document.getElementById("hugeTime");
  const startPauseBtn = document.getElementById("startPauseBtn");

  let mode = "work"; // work | rest
  let durationSec = 300;
  try {
    const savedTimer = JSON.parse(localStorage.getItem("ifirst_class_timer_v1") || "{}");
    if (savedTimer.mode === "rest" || savedTimer.mode === "work") mode = savedTimer.mode;
    if (Number.isFinite(savedTimer.durationSec)) durationSec = Math.min(99 * 60 + 59, Math.max(1, Math.round(savedTimer.durationSec)));
  } catch (e) {}
  let remainingSec = durationSec;
  function saveTimerSettings() {
    try { localStorage.setItem("ifirst_class_timer_v1", JSON.stringify({ mode, durationSec })); } catch (e) {}
  }
  let running = false;
  let endAt = 0;
  let tickTimer = null;
  let lastBeepSec = null;
  let hasStarted = false;
  const startSeq = window.StartSequence ? StartSequence.create({ soundOn: () => soundOn }) : null;

  // 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로.
  // 출발 휘슬은 기존에 없어 기본 꺼짐(켜면 시작 시퀀스가 재생한다).
  const SOUND_APP_ID = "class-timer";
  const SOUND_DEFAULTS = { readyVoice: true, startVoice: true, startWhistle: false, endWhistle: true, count8: true };
  function soundGate(key) {
    if (window.SoundToggles && typeof SoundToggles.isEnabled === "function") {
      return SoundToggles.isEnabled(SOUND_APP_ID, key, SOUND_DEFAULTS);
    }
    return SOUND_DEFAULTS[key] !== false && soundOn;
  }
  function soundStored(key) {
    if (window.SoundToggles && typeof SoundToggles.get === "function") {
      const v = SoundToggles.get(SOUND_APP_ID, SOUND_DEFAULTS);
      if (v && typeof v[key] === "boolean") return v[key];
    }
    return null;
  }
  function soundSet(key, value) {
    if (window.SoundToggles && typeof SoundToggles.set === "function") SoundToggles.set(SOUND_APP_ID, key, value);
  }
  function mountSoundToggles() {
    if (window.SoundToggles && typeof SoundToggles.mount === "function") {
      SoundToggles.mount(SOUND_APP_ID, { timer: true, defaults: SOUND_DEFAULTS, container: document.getElementById("soundToggleMount") });
    }
  }
  mountSoundToggles();

  function fitStage() {
    const vw = viewportWrap.clientWidth || window.innerWidth;
    const vh = viewportWrap.clientHeight || window.innerHeight;
    const scale = Math.min(vw / STAGE_W, vh / STAGE_H);
    stage.style.transform = `scale(${scale > 0 ? scale : 1})`;
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  window.addEventListener("resize", fitStage);

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1600);
  }

  function fmt(sec) {
    sec = Math.max(0, Math.ceil(sec));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function beep(freq, durMs, delayMs) {
    if (!soundOn) return;
    if (window.FxSound) { FxSound.tone(Math.min(3200, freq * 2.2), durMs, delayMs || 0, 0.34, "square"); return; }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = beep._ctx || (beep._ctx = new AudioCtx());
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime + (delayMs || 0) / 1000;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.12, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }

  function syncSetup() {
    summaryTime.textContent = fmt(durationSec);
    const isWork = mode === "work";
    summaryModeBadge.textContent = isWork ? "운동 시간" : "휴식 시간";
    summaryModeBadge.className = "mode-badge " + mode;
    modeWorkBtn.classList.toggle("selected", isWork);
    modeRestBtn.classList.toggle("selected", !isWork);
    directMin.value = Math.floor(durationSec / 60);
    directSec.value = durationSec % 60;
  }

  function syncRun() {
    const isWork = mode === "work";
    runBadge.textContent = isWork ? "🔥 운동" : "휴식";
    runBadge.className = "run-badge " + mode;
    endBadge.textContent = isWork ? "🔥 운동" : "휴식";
    endBadge.className = "run-badge " + mode;
    hugeTime.textContent = fmt(remainingSec);
    hugeTime.className = "huge-time " + mode;
    startPauseBtn.textContent = running ? "일시정지" : (remainingSec < durationSec ? "계속" : "시작");
  }

  function showView(name) {
    setupView.style.display = name === "setup" ? "flex" : "none";
    runView.style.display = name === "run" ? "flex" : "none";
    endView.style.display = name === "end" ? "flex" : "none";
  }

  function setDuration(sec, minSec) {
    durationSec = Math.min(99 * 60 + 59, Math.max(minSec || 10, Math.round(sec)));
    remainingSec = durationSec;
    saveTimerSettings();
    syncSetup();
  }

  function stopTicking() {
    running = false;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
  }

  function finish() {
    stopTicking();
    remainingSec = 0;
    syncRun();
    showView("end");
    if (soundGate("endWhistle")) {
      if (window.FxSound && soundOn) FxSound.longAlarm();
      else { beep(880, 260, 0); beep(880, 260, 320); beep(1174, 520, 640); }
    }
  }

  // 8초 카운트 첫 숫자(팔) 지연 보정: 긴 침묵 뒤에는 블루투스 깨우기 선행
  // 시간만큼 앞당겨 발화해 음성이 남은 8초 정시에 닿게 한다. 끄기·상시·
  // 최근 소리 후에는 선행 시간이 0이라 앞당기지 않는다.
  function firstCountLeadMs(remainSec) {
    try {
      if (window.BtWake && window.TtsSettings && typeof BtWake.nextWakeDelayMs === "function") {
        return BtWake.nextWakeDelayMs(Math.max(0, (remainSec - 8) * 1000));
      }
    } catch (e) {}
    return 0;
  }

  function tick() {
    remainingSec = Math.max(0, (endAt - Date.now()) / 1000);
    const whole = Math.ceil(remainingSec);
    let speakWhole = null;
    let forceWake = false;
    if (soundOn && soundGate("count8") && lastBeepSec === null && remainingSec > 8) {
      const leadMs = firstCountLeadMs(remainingSec);
      if (leadMs > 0 && (remainingSec - 8) * 1000 <= leadMs) { speakWhole = 8; forceWake = true; }
    }
    if (speakWhole === null && soundOn && soundGate("count8") && whole <= 8 && whole >= 1 && whole !== lastBeepSec) {
      speakWhole = whole;
    }
    if (speakWhole !== null) {
      lastBeepSec = speakWhole;
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(["","일","이","삼","사","오","육","칠","팔"][speakWhole]);
        u.lang = "ko-KR"; u.rate = 1.2; u.volume = 1.0;
        if (forceWake) u.__ifirstForceWake = true;
        speechSynthesis.speak(u);
      } catch (e) {}
    }
    syncRun();
    if (remainingSec <= 0) finish();
  }

  function start() {
    if (remainingSec <= 0) remainingSec = durationSec;
    running = true;
    lastBeepSec = null;
    endAt = Date.now() + remainingSec * 1000;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(tick, 100);
    syncRun();
  }

  function pause() {
    remainingSec = Math.max(0, (endAt - Date.now()) / 1000);
    stopTicking();
    // 깨우기 대기 중인 카운트 음성이 일시정지 뒤 늦게 나오지 않게 취소한다.
    try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch (e) {}
    syncRun();
  }

  document.getElementById("homeBtn").addEventListener("click", () => {
    window.location.href = "../../index.html";
  });
  modeWorkBtn.addEventListener("click", () => { mode = "work"; saveTimerSettings(); syncSetup(); });
  modeRestBtn.addEventListener("click", () => { mode = "rest"; saveTimerSettings(); syncSetup(); });
  document.getElementById("minus30Btn").addEventListener("click", () => setDuration(durationSec - 30));
  document.getElementById("plus30Btn").addEventListener("click", () => setDuration(durationSec + 30));
  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => setDuration(Number(btn.dataset.sec)));
  });
  document.getElementById("directApplyBtn").addEventListener("click", () => {
    const total = (Number(directMin.value) || 0) * 60 + (Number(directSec.value) || 0);
    if (total <= 0) {
      showToast("시간을 입력해 주세요");
      return;
    }
    setDuration(total, 1);
    showToast(fmt(durationSec) + "으로 맞췄습니다");
  });

  document.getElementById("switchBtn").addEventListener("click", () => {
    if (startSeq) startSeq.cancel();
    hasStarted = false;
    stopTicking();
    remainingSec = durationSec;
    syncRun();
    showView("run");
  });

  startPauseBtn.addEventListener("click", () => {
    if (running) { pause(); return; }
    if (!hasStarted && startSeq) {
      startSeq.run({ delay: 1.5, appId: SOUND_APP_ID, soundDefaults: SOUND_DEFAULTS, startWhistle: true, onStart: () => { hasStarted = true; start(); } });
    } else start();
  });
  document.getElementById("runMinus30Btn").addEventListener("click", () => {
    remainingSec = Math.max(0, remainingSec - 30);
    if (running) endAt = Date.now() + remainingSec * 1000;
    lastBeepSec = null;
    syncRun();
    if (remainingSec <= 0) finish();
  });
  document.getElementById("runPlus30Btn").addEventListener("click", () => {
    remainingSec = remainingSec + 30;
    if (running) endAt = Date.now() + remainingSec * 1000;
    lastBeepSec = null;
    syncRun();
  });
  document.getElementById("runResetBtn").addEventListener("click", () => {
    if (startSeq) startSeq.cancel();
    hasStarted = false;
    stopTicking();
    remainingSec = durationSec;
    lastBeepSec = null;
    syncRun();
  });
  document.getElementById("runExitBtn").addEventListener("click", () => {
    if (startSeq) startSeq.cancel();
    hasStarted = false;
    stopTicking();
    syncSetup();
    showView("setup");
  });
  document.getElementById("againBtn").addEventListener("click", () => {
    remainingSec = durationSec;
    showView("run");
    hasStarted = false;
    if (startSeq) startSeq.run({ delay: 1.5, appId: SOUND_APP_ID, soundDefaults: SOUND_DEFAULTS, startWhistle: true, onStart: () => { hasStarted = true; start(); } });
    else start();
  });
  document.getElementById("endExitBtn").addEventListener("click", () => {
    syncSetup();
    showView("setup");
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("../../sw.js").catch(() => {});
    });
  }

  fitStage();
  syncSetup();
  syncRun();
  showView("setup");
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&running)pause();});
})();
