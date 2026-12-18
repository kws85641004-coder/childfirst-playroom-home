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
      const ctx = audioCtx();
      if (!ctx) return;
      const level = volume / 100; // 100% = 이전 500% 기본 음량
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 12;
      comp.connect(ctx.destination);

      const dur = 1.25;
      const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 1.7);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(3200, ctx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(90, ctx.currentTime + dur);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.95 * level, ctx.currentTime);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
      noise.connect(filter); filter.connect(noiseGain); noiseGain.connect(comp);
      noise.start();

      const osc = ctx.createOscillator(), oscGain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(165, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(38, ctx.currentTime + 0.9);
      oscGain.gain.setValueAtTime(0.9 * level, ctx.currentTime);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.0);
      osc.connect(oscGain); oscGain.connect(comp);
      osc.start(); osc.stop(ctx.currentTime + 1.05);
    } catch (e) {}
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ minSec, maxSec, volume })); } catch (e) {}
  }

  function syncSetup() {
    if (document.activeElement !== minInput) minInput.value = minSec;
    if (document.activeElement !== maxInput) maxInput.value = maxSec;
    volumeSlider.value = volume;
    volumeValue.textContent = volume === 100
      ? "100% (기본 · 이전 500%)"
      : `${volume}% (이전 ${volume * 5}%)`;
    runLabel.textContent = `폭탄 게임 · ${minSec}~${maxSec}초 랜덤`;
    save();
  }

  function readTimes(changed) {
    let nextMin = Math.min(600, Math.max(1, Math.round(Number(minInput.value) || 1)));
    let nextMax = Math.min(600, Math.max(1, Math.round(Number(maxInput.value) || 1)));
    if (nextMin > nextMax) {
      if (changed === "min") nextMax = nextMin;
      else nextMin = nextMax;
    }
    minSec = nextMin;
    maxSec = nextMax;
    syncSetup();
  }

  function showView(name) {
    setupView.style.display = name === "setup" ? "flex" : "none";
    runView.style.display = name === "run" ? "flex" : "none";
    boomView.style.display = name === "boom" ? "flex" : "none";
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
    if (navigator.vibrate) navigator.vibrate(220);
  }

  function begin() {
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
    if (!running) return;
    remainingMs = Math.max(0, endAt - Date.now());
    running = false;
    clearTimers();
    syncRun();
  }

  function reset() {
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
  syncSetup();
  syncRun();
})();
