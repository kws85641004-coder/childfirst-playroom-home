(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_bomb_v1";

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  let minSec = 8, maxSec = 35, volume = 100;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (s.minSec >= 1) minSec = s.minSec;
    if (s.maxSec >= 1) maxSec = s.maxSec;
    if (s.volume >= 0 && s.volume <= 200) volume = s.volume;
  } catch (e) {}
  if (minSec > maxSec) maxSec = minSec;

  /* 소리 토글: 기본값=기존 동작 (공용 assets/sound-toggles.js) */
  const SOUND_APP_ID = "bomb";
  const SOUND_DEFAULTS = { readyVoice: true, startVoice: true, startWhistle: false, endWhistle: false };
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
    if (window.SoundToggles) SoundToggles.mount(SOUND_APP_ID, { timer: false, defaults: SOUND_DEFAULTS, container: document.getElementById("soundToggleMount") });
  }
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = $("setupView"), runView = $("runView"), boomView = $("boomView");
  const minInput = $("minInput"), maxInput = $("maxInput");
  const volumeSlider = $("volumeSlider"), volumeValue = $("volumeValue");
  const runLabel = $("runLabel"), bombText = $("bombText"), boomText = $("boomText");
  const startBtn = $("startBtn");
  let running = false;
  let remainingMs = 0;
  let endAt = 0;
  let boomTimer = null, tickTimer = null;

  minInput.value = minSec;
  maxInput.value = maxSec;
  volumeSlider.value = volume;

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

  function audioCtx() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ctx = audioCtx._ctx || (audioCtx._ctx = new AC());
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function playTick() {
    if (!soundOn) return;
    try {
      const ctx = audioCtx();
      if (!ctx) return;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(1250, ctx.currentTime);
      gain.gain.setValueAtTime(0.035, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.045);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.05);
    } catch (e) {}
  }

  function playExplosion() {
    if (!soundOn || volume <= 0) return;
    try {
      if (window.BombSoundDataUri) {
        const a = new Audio(window.BombSoundDataUri);
        a.volume = Math.min(1, volume / 100);
        a.play().catch(function () {});
        return;
      }
    } catch (e) {}
  }


  function showView(name) {
    setupView.style.display = name === "setup" ? "" : "none";
    runView.style.display = name === "run" ? "" : "none";
    boomView.style.display = name === "boom" ? "" : "none";
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ minSec, maxSec, volume })); } catch (e) {}
  }
  function syncSetup() {
    minInput.value = minSec;
    maxInput.value = maxSec;
    volumeSlider.value = volume;
    volumeValue.textContent = volume + "%" + (volume === 100 ? " (기본 · 이전 500%)" : "");
    runLabel.textContent = "폭탄 게임 · " + minSec + "~" + maxSec + "초 랜덤";
    save();
  }
  function readTimes(which) {
    let a = Math.round(Number(minInput.value));
    let b = Math.round(Number(maxInput.value));
    if (!(a >= 1)) a = minSec;
    if (!(b >= 1)) b = maxSec;
    minSec = Math.min(600, a);
    maxSec = Math.min(600, b);
    if (minSec > maxSec) { if (which === "min") maxSec = minSec; else minSec = maxSec; }
    syncSetup();
  }
  function clearTimers() {
    if (boomTimer) clearTimeout(boomTimer);
    if (tickTimer) clearInterval(tickTimer);
    boomTimer = null;
    tickTimer = null;
  }

  function syncRun() {
    bombText.classList.toggle("pulsing", running);
    startBtn.textContent = running ? "진행 중" : (remainingMs > 0 ? "계속" : "시작");
  }

  function explode() {
    running = false;
    remainingMs = 0;
    clearTimers();
    syncRun();
    showView("boom");
    boomText.classList.remove("boom");
    void boomText.offsetWidth;
    boomText.classList.add("boom");
    playExplosion();
    playEndWhistle(); // 기본 꺼짐: 켜면 폭발음과 함께 종료 휘슬
    if (navigator.vibrate) navigator.vibrate(220);
  }

  const startSeq = window.StartSequence ? StartSequence.create({ soundOn: () => soundOn }) : null;
  let preparing = false;
  function begin() {
    if (running || preparing) return;
    if (remainingMs <= 0 && startSeq) {
      preparing = true;
      startBtn.textContent = "준비 중";
      startSeq.run({ appId: SOUND_APP_ID, soundDefaults: SOUND_DEFAULTS, onStart: () => { preparing = false; playStartWhistle(); beginNow(); } });
      return;
    }
    beginNow();
  }
  function beginNow() {
    if (running) return;
    if (remainingMs <= 0) {
      remainingMs = (minSec + Math.random() * (maxSec - minSec)) * 1000;
    }
    running = true;
    endAt = Date.now() + remainingMs;
    clearTimers();
    boomTimer = setTimeout(explode, remainingMs);
    playTick();
    tickTimer = setInterval(playTick, 1000);
    syncRun();
  }

  function pause() {
    if (startSeq) startSeq.cancel();
    preparing = false;
    if (!running) return;
    remainingMs = Math.max(0, endAt - Date.now());
    running = false;
    clearTimers();
    syncRun();
  }

  function reset() {
    if (startSeq) startSeq.cancel();
    preparing = false;
    running = false;
    remainingMs = 0;
    clearTimers();
    syncRun();
  }

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  minInput.addEventListener("change", () => readTimes("min"));
  maxInput.addEventListener("change", () => readTimes("max"));
  minInput.addEventListener("input", () => {
    const v = Math.round(Number(minInput.value));
    if (v >= 1) { minSec = Math.min(600, v); if (maxSec < minSec) maxSec = minSec; syncSetup(); }
  });
  maxInput.addEventListener("input", () => {
    const v = Math.round(Number(maxInput.value));
    if (v >= 1) { maxSec = Math.min(600, v); if (minSec > maxSec) minSec = maxSec; syncSetup(); }
  });
  volumeSlider.addEventListener("input", () => {
    volume = Number(volumeSlider.value);
    syncSetup();
  });
  $("previewBtn").addEventListener("click", () => {
    if (!soundOn) { showToast("홈에서 소리가 꺼져 있습니다"); return; }
    if (volume <= 0) { showToast("음량이 0%입니다"); return; }
    playExplosion();
  });
  $("switchBtn").addEventListener("click", () => {
    readTimes();
    reset();
    showView("run");
  });
  startBtn.addEventListener("click", begin);
  $("stopBtn").addEventListener("click", pause);
  $("resetBtn").addEventListener("click", reset);
  $("runSettingBtn").addEventListener("click", () => {
    pause();
    showView("setup");
    syncSetup();
  });
  $("againBtn").addEventListener("click", () => {
    reset();
    showView("run");
    begin();
  });
  $("boomExitBtn").addEventListener("click", () => {
    showView("setup");
    syncSetup();
  });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  mountSoundToggles();
  syncSetup();
  syncRun();
})();
