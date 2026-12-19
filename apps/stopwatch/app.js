(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const SW_KEY = "ifirst_stopwatch_v1";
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

  let settings = { showDecimal: true, voiceEvery10: false, voiceReady: false, records: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(SW_KEY) || "{}");
    settings = {
      showDecimal: saved.showDecimal !== false,
      voiceEvery10: Boolean(saved.voiceEvery10),
      voiceReady: Boolean(saved.voiceReady),
      records: Array.isArray(saved.records) ? saved.records.filter((n) => Number.isFinite(n)) : []
    };
  } catch (e) {}

  /* 소리 토글: 기본값=기존 동작 (공용 assets/sound-toggles.js) */
  const SOUND_APP_ID = "stopwatch";
  const SOUND_DEFAULTS = { readyVoice: settings.voiceReady, startVoice: settings.voiceReady, startWhistle: false, endWhistle: false };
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
  function saveSettings() {
    try { localStorage.setItem(SW_KEY, JSON.stringify(settings)); } catch (e) {}
  }

  const viewportWrap = document.getElementById("viewportWrap");
  const stage = document.getElementById("stage");
  const toastEl = document.getElementById("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = document.getElementById("setupView");
  const runView = document.getElementById("runView");
  const formatMinSecBtn = document.getElementById("formatMinSecBtn");
  const formatDecimalBtn = document.getElementById("formatDecimalBtn");
  const voiceEvery10Btn = document.getElementById("voiceEvery10Btn");
  const voiceReadyBtn = document.getElementById("voiceReadyBtn");
  const recordsTitle = document.getElementById("recordsTitle");
  const recordsGrid = document.getElementById("recordsGrid");
  const hugeTime = document.getElementById("hugeTime");
  const badgeBar = document.getElementById("badgeBar");
  const startPauseBtn = document.getElementById("startPauseBtn");
  const decimalToggleBtn = document.getElementById("decimalToggleBtn");

  let running = false;
  let startedAt = 0;
  let accumulatedMs = 0;
  let rafId = null;
  let sessionRecords = [];
  let lastVoiceMark = 0;
  let startingWithVoice = false;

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

  function fmt(ms, decimal) {
    ms = Math.max(0, ms);
    const totalSec = Math.floor(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    const base = String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
    if (!decimal) return base;
    const cs = Math.floor((ms % 1000) / 10);
    return base + "." + String(cs).padStart(2, "0");
  }

  function elapsedMs() {
    return accumulatedMs + (running ? performance.now() - startedAt : 0);
  }

  function speak(text, onDone) {
    if (!soundOn || !("speechSynthesis" in window)) {
      if (onDone) onDone();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ko-KR";
      utter.rate = 1.05;
      let done = false;
      const finish = () => { if (!done) { done = true; if (onDone) onDone(); } };
      utter.onend = finish;
      utter.onerror = finish;
      window.speechSynthesis.speak(utter);
      if (onDone) setTimeout(finish, 2200);
    } catch (e) {
      if (onDone) onDone();
    }
  }

  function syncSetup() {
    formatMinSecBtn.classList.toggle("selected", !settings.showDecimal);
    formatDecimalBtn.classList.toggle("selected", settings.showDecimal);
    voiceEvery10Btn.textContent = "10초마다 음성 " + (settings.voiceEvery10 ? "켜짐" : "꺼짐");
    voiceEvery10Btn.classList.toggle("selected", settings.voiceEvery10);
    voiceReadyBtn.textContent = "준비·시작 음성 " + (settings.voiceReady ? "켜짐" : "꺼짐");
    voiceReadyBtn.classList.toggle("selected", settings.voiceReady);

    const sorted = [...settings.records].sort((a, b) => a - b);
    recordsTitle.textContent = `저장된 도착 기록 (${sorted.length}건 · 1등과의 차이 포함)`;
    recordsGrid.innerHTML = "";
    if (!sorted.length) {
      const empty = document.createElement("div");
      empty.className = "records-empty";
      empty.textContent = "아직 저장된 도착 기록이 없습니다.";
      recordsGrid.appendChild(empty);
      return;
    }
    sorted.forEach((ms, idx) => {
      const card = document.createElement("div");
      card.className = "record-card" + (idx < 3 ? " rank-" + (idx + 1) : "");
      const rank = document.createElement("div");
      rank.className = "record-rank";
      rank.textContent = (idx + 1) + "등";
      const time = document.createElement("div");
      time.className = "record-time";
      time.textContent = fmt(ms, true);
      const diff = document.createElement("div");
      diff.className = "record-diff";
      diff.textContent = idx === 0 ? "기준 기록" : "+" + fmt(ms - sorted[0], true);
      card.appendChild(rank);
      card.appendChild(time);
      card.appendChild(diff);
      recordsGrid.appendChild(card);
    });
  }

  function syncBadges() {
    badgeBar.innerHTML = "";
    if (!sessionRecords.length) return;
    const sorted = [...sessionRecords].sort((a, b) => a - b);
    const shown = sorted.slice(0, 3).map((ms, idx) => ({ ms, rank: idx + 1 }));
    if (sorted.length > 3) {
      const latest = sessionRecords[sessionRecords.length - 1];
      const rank = sorted.indexOf(latest) + 1;
      if (!shown.some((b) => b.rank === rank && b.ms === latest)) shown.push({ ms: latest, rank });
    }
    shown.forEach(({ ms, rank }) => {
      const badge = document.createElement("div");
      badge.className = "rank-badge" + (rank <= 3 ? " rank-" + rank : "");
      badge.textContent = rank === 1
        ? `1등 ${fmt(ms, true)}`
        : `${rank}등 ${fmt(ms, true)} (+${fmt(ms - sorted[0], true)})`;
      badgeBar.appendChild(badge);
    });
  }

  function syncRun() {
    hugeTime.textContent = fmt(elapsedMs(), settings.showDecimal);
    hugeTime.classList.toggle("no-decimal", !settings.showDecimal);
    decimalToggleBtn.textContent = "소수점 " + (settings.showDecimal ? "ON" : "OFF");
    startPauseBtn.textContent = running ? "일시정지" : (accumulatedMs > 0 ? "계속" : "시작");
    syncBadges();
  }

  function loop() {
    if (!running) return;
    const ms = elapsedMs();
    if (settings.voiceEvery10 && soundOn) {
      const mark = Math.floor(ms / 10000) * 10;
      if (mark >= 10 && mark > lastVoiceMark) {
        lastVoiceMark = mark;
        const m = Math.floor(mark / 60);
        const s = mark % 60;
        speak(m > 0 ? (s > 0 ? `${m}분 ${s}초` : `${m}분`) : `${mark}초`);
      }
    }
    hugeTime.textContent = fmt(ms, settings.showDecimal);
    rafId = requestAnimationFrame(loop);
  }

  function beginRun() {
    running = true;
    startedAt = performance.now();
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
    syncRun();
  }

  function pauseRun() {
    accumulatedMs = elapsedMs();
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    syncRun();
  }

  function showView(name) {
    setupView.style.display = name === "setup" ? "flex" : "none";
    runView.style.display = name === "run" ? "flex" : "none";
  }

  function cancelVoiceStart() {
    if (window.__swSeq) window.__swSeq.cancel();
    if (startingWithVoice) { startingWithVoice = false; syncRun(); }
  }
  document.getElementById("homeBtn").addEventListener("click", () => {
    cancelVoiceStart();
    window.location.href = "../../index.html";
  });
  formatMinSecBtn.addEventListener("click", () => { settings.showDecimal = false; saveSettings(); syncSetup(); });
  formatDecimalBtn.addEventListener("click", () => { settings.showDecimal = true; saveSettings(); syncSetup(); });
  voiceEvery10Btn.addEventListener("click", () => { settings.voiceEvery10 = !settings.voiceEvery10; saveSettings(); syncSetup(); });
  voiceReadyBtn.addEventListener("click", () => {
    settings.voiceReady = !settings.voiceReady;
    SOUND_DEFAULTS.readyVoice = settings.voiceReady;
    SOUND_DEFAULTS.startVoice = settings.voiceReady;
    saveSettings(); syncSetup();
    // 기존 버튼과 소리 토글 칩 동기화
    if (window.SoundToggles) {
      SoundToggles.set(SOUND_APP_ID, "readyVoice", settings.voiceReady, SOUND_DEFAULTS);
      SoundToggles.set(SOUND_APP_ID, "startVoice", settings.voiceReady, SOUND_DEFAULTS);
      mountSoundToggles();
    }
  });
  document.getElementById("clearRecordsBtn").addEventListener("click", () => {
    settings.records = [];
    saveSettings();
    syncSetup();
    showToast("도착 기록을 모두 비웠습니다");
  });

  document.getElementById("switchBtn").addEventListener("click", () => {
    syncRun();
    showView("run");
  });
  document.getElementById("runExitBtn").addEventListener("click", () => {
    cancelVoiceStart();
    if (running) pauseRun();
    syncSetup();
    showView("setup");
  });

  startPauseBtn.addEventListener("click", () => {
    if (running) {
      pauseRun();
      return;
    }
    if (startingWithVoice) return;
    if (soundOn && accumulatedMs === 0 && (soundToggleOn("readyVoice") || soundToggleOn("startVoice"))) {
      startingWithVoice = true;
      startPauseBtn.textContent = "준비 중";
      if (window.StartSequence) {
        if (!window.__swSeq) window.__swSeq = StartSequence.create({ soundOn: function () { return soundOn; } });
        window.__swSeq.run({ appId: SOUND_APP_ID, soundDefaults: SOUND_DEFAULTS, onStart: function () { startingWithVoice = false; playStartWhistle(); beginRun(); } });
        return;
      }
      speak("준비, 시작", () => {
        startingWithVoice = false;
        playStartWhistle();
        beginRun();
      });
      return;
    }
    if (accumulatedMs === 0) playStartWhistle(); // 기본 꺼짐
    beginRun();
  });

  document.getElementById("recordBtn").addEventListener("click", () => {
    const ms = Math.round(elapsedMs());
    if (ms <= 0) {
      showToast("먼저 시작해 주세요");
      return;
    }
    sessionRecords.push(ms);
    settings.records.push(ms);
    saveSettings();
    syncBadges();
    showToast(`${sessionRecords.length}번째 기록 ${fmt(ms, true)}`);
  });

  document.getElementById("finishBtn").addEventListener("click", () => {
    cancelVoiceStart();
    if (running) pauseRun();
    syncSetup();
    showView("setup");
    playEndWhistle(); // 기본 꺼짐
    showToast("계측을 종료했습니다");
  });

  decimalToggleBtn.addEventListener("click", () => {
    settings.showDecimal = !settings.showDecimal;
    saveSettings();
    syncRun();
  });

  document.getElementById("resetBtn").addEventListener("click", () => {
    cancelVoiceStart();
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    accumulatedMs = 0;
    sessionRecords = [];
    lastVoiceMark = 0;
    syncRun();
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("../../sw.js").catch(() => {});
    });
  }

  fitStage();
  mountSoundToggles();
  syncSetup();
  syncRun();
  showView("setup");
})();
