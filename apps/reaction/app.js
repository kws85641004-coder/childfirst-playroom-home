(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_reaction_v1";
  const DEFAULT_ACTIONS = ["앞차기", "돌려차기", "제자리 점프", "앉았다 일어나기", "만세", "버피", "왼손 들기", "오른손 들기"];
  const SPEEDS = {
    fast: () => 300 + Math.random() * 700,
    normal: () => 1000 + Math.random() * 2000,
    slow: () => 3000 + Math.random() * 2000,
    fixed2: () => 2000, fixed3: () => 3000, fixed4: () => 4000
  };

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  let durationSec = 60, speed = "normal", voiceReady = false, actions = [...DEFAULT_ACTIONS];
  let startDelay = 1.5;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (s.durationSec >= 10 && s.durationSec <= 600) durationSec = s.durationSec;
    if (SPEEDS[s.speed]) speed = s.speed;
    voiceReady = Boolean(s.voiceReady);
    if ([0.5, 1, 1.5, 2, 2.5].includes(s.startDelay)) startDelay = s.startDelay;
    if (Array.isArray(s.actions) && s.actions.length) actions = s.actions.map(String).filter(Boolean);
  } catch (e) {}

  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = $("setupView"), runView = $("runView");
  const timeValue = $("timeValue"), directInput = $("directInput"), voiceBtn = $("voiceBtn");
  const chipArea = $("chipArea"), actionsTitle = $("actionsTitle");
  const actionDisplay = $("actionDisplay"), remainTop = $("remainTop"), remainBottom = $("remainBottom");
  const startBtn = $("startBtn");
  let remainingSec = durationSec;
  let running = false, finished = false, startingWithVoice = false;
  const seq = window.StartSequence ? StartSequence.create({ soundOn: () => soundOn }) : null;

  // 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로.
  // 출발 휘슬은 기존에 없어 기본 꺼짐(켜면 시작 시퀀스가 재생한다).
  const SOUND_APP_ID = "reaction";
  const SOUND_DEFAULTS = { readyVoice: voiceReady, startVoice: voiceReady, startWhistle: false, endWhistle: true, count8: false };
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

  // 8초 카운트 음성(기본 꺼짐): 토글을 켰을 때만 팔~일을 읽는다.
  let lastCount8Sec = null;
  function speakCount8(remain) {
    const whole = Math.ceil(remain);
    if (whole > 8) { lastCount8Sec = null; return; }
    if (whole < 1 || whole === lastCount8Sec || !soundGate("count8")) return;
    lastCount8Sec = whole;
    try {
      const u = new SpeechSynthesisUtterance(["", "일", "이", "삼", "사", "오", "육", "칠", "팔"][whole]);
      u.lang = "ko-KR"; u.rate = 1.2; u.volume = 1.0;
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  let tickTimer = null, actionTimer = null, endAt = 0, lastAction = "";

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

  function tone(freq, durMs, delayMs, vol) {
    if (!soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = tone._ctx || (tone._ctx = new AC());
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime + (delayMs || 0) / 1000;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(vol || 0.09, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }

  function speak(text, onDone) {
    if (!soundOn || !("speechSynthesis" in window)) { if (onDone) onDone(); return; }
    try {
      speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ko-KR";
      utter.rate = 1.05;
      let done = false;
      const finish = () => { if (!done) { done = true; if (onDone) onDone(); } };
      utter.onend = finish;
      utter.onerror = finish;
      speechSynthesis.speak(utter);
      if (onDone) setTimeout(finish, 2200);
    } catch (e) { if (onDone) onDone(); }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ durationSec, speed, voiceReady, actions, startDelay })); } catch (e) {}
  }

  function fmt(sec) {
    sec = Math.max(0, Math.ceil(sec));
    return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  }
  function fmtPad(sec) {
    sec = Math.max(0, Math.ceil(sec));
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }

  function syncSetup() {
    const storedReady = soundStored("readyVoice"), storedStart = soundStored("startVoice");
    if (storedReady !== null || storedStart !== null) voiceReady = Boolean(storedReady || storedStart);
    timeValue.textContent = fmtPad(durationSec);
    directInput.value = durationSec;
    voiceBtn.textContent = "준비·시작 음성 " + (voiceReady ? "켜짐" : "꺼짐");
    voiceBtn.classList.toggle("selected", voiceReady);
    document.querySelectorAll("#startDelayRow [data-start-delay]").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.startDelay) === startDelay);
    });
    document.querySelectorAll(".speed-btn").forEach((b) =>
      b.classList.toggle("selected", b.dataset.speed === speed));
    actionsTitle.textContent = `반응 동작 목록 (${actions.length}개 · 이름을 누르면 바로 수정)`;
    save();
  }

  function buildChips() {
    chipArea.innerHTML = "";
    actions.forEach((action, idx) => {
      const chip = document.createElement("div");
      chip.className = "chip";
      const nameBtn = document.createElement("button");
      nameBtn.type = "button";
      nameBtn.className = "chip-name";
      nameBtn.textContent = action;
      nameBtn.addEventListener("click", () => {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "chip-edit";
        input.value = action;
        input.maxLength = 20;
        chip.replaceChild(input, nameBtn);
        input.focus();
        input.select();
        const commit = () => {
          const next = input.value.trim();
          if (next) actions[idx] = next;
          save();
          buildChips();
          syncSetup();
        };
        input.addEventListener("keydown", (e) => { if (e.key === "Enter") commit(); });
        input.addEventListener("blur", commit);
      });
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "chip-del";
      delBtn.textContent = "×";
      delBtn.setAttribute("aria-label", action + " 삭제");
      delBtn.addEventListener("click", () => {
        if (actions.length <= 1) {
          showToast("동작은 최소 1개 이상 있어야 합니다");
          return;
        }
        actions.splice(idx, 1);
        save();
        buildChips();
        syncSetup();
      });
      chip.appendChild(nameBtn);
      chip.appendChild(delBtn);
      chipArea.appendChild(chip);
    });
  }

  function setDuration(sec) {
    durationSec = Math.min(600, Math.max(10, Math.round(sec) || 10));
    remainingSec = durationSec;
    syncSetup();
    syncRun();
  }

  function syncRun() {
    remainTop.textContent = fmt(remainingSec);
    remainBottom.textContent = "남은 시간 " + fmt(remainingSec);
    startBtn.textContent = startingWithVoice ? "준비 중…" : running ? "진행 중" : (finished || remainingSec >= durationSec ? "시작" : "계속");
    startBtn.disabled = startingWithVoice;
  }

  function showAction(text, done) {
    actionDisplay.textContent = text;
    actionDisplay.classList.toggle("done", Boolean(done));
    const len = text.length;
    actionDisplay.style.fontSize = (len <= 4 ? 210 : len <= 6 ? 175 : len <= 8 ? 145 : 115) + "px";
  }

  function nextAction() {
    if (!running) return;
    let pick = actions[Math.floor(Math.random() * actions.length)];
    if (actions.length > 1) {
      let guard = 0;
      while (pick === lastAction && guard++ < 8) {
        pick = actions[Math.floor(Math.random() * actions.length)];
      }
    }
    lastAction = pick;
    showAction(pick, false);
    tone(740, 70, 0, 0.06);
    actionTimer = setTimeout(nextAction, SPEEDS[speed]());
  }

  function stopTimers() {
    if (tickTimer) clearInterval(tickTimer);
    if (actionTimer) clearTimeout(actionTimer);
    tickTimer = null;
    actionTimer = null;
  }

  function finishRun() {
    running = false;
    finished = true;
    remainingSec = 0;
    stopTimers();
    showAction("종료!", true);
    syncRun();
    if(soundGate("endWhistle")){if(soundOn&&window.FxSound&&FxSound.longAlarm)FxSound.longAlarm();else{tone(880,260,0,0.12);tone(880,260,320,0.12);tone(1174,520,640,0.12);}}
  }

  function beginRun() {
    if (finished || remainingSec <= 0) {
      remainingSec = durationSec;
      finished = false;
      lastCount8Sec = null;
    }
    running = true;
    endAt = Date.now() + remainingSec * 1000;
    stopTimers();
    tickTimer = setInterval(() => {
      remainingSec = Math.max(0, (endAt - Date.now()) / 1000);
      speakCount8(remainingSec);
      syncRun();
      if (remainingSec <= 0) finishRun();
    }, 100);
    nextAction();
    syncRun();
  }

  function pauseRun() {
    if (seq) seq.cancel();
    startingWithVoice = false;
    if (!running) { syncRun(); return; }
    remainingSec = Math.max(0, (endAt - Date.now()) / 1000);
    running = false;
    stopTimers();
    syncRun();
  }

  function resetRun() {
    if (seq) seq.cancel();
    startingWithVoice = false;
    running = false;
    finished = false;
    remainingSec = durationSec;
    lastAction = "";
    stopTimers();
    showAction("준비", false);
    syncRun();
  }

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("minus10Btn").addEventListener("click", () => setDuration(durationSec - 10));
  $("plus10Btn").addEventListener("click", () => setDuration(durationSec + 10));
  directInput.addEventListener("change", () => setDuration(Number(directInput.value)));
  voiceBtn.addEventListener("click", () => { voiceReady = !voiceReady; soundSet("readyVoice", voiceReady); soundSet("startVoice", voiceReady); syncSetup(); });
  document.querySelectorAll("#startDelayRow [data-start-delay]").forEach((btn) => {
    btn.addEventListener("click", () => { startDelay = Number(btn.dataset.startDelay); syncSetup(); });
  });
  document.querySelectorAll(".speed-btn").forEach((b) =>
    b.addEventListener("click", () => { speed = b.dataset.speed; syncSetup(); }));
  $("addActionBtn").addEventListener("click", () => {
    const input = $("newActionInput");
    const next = input.value.trim();
    if (!next) { showToast("새 동작을 입력해 주세요"); return; }
    actions.push(next);
    input.value = "";
    save();
    buildChips();
    syncSetup();
  });
  $("newActionInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("addActionBtn").click();
  });
  $("resetActionsBtn").addEventListener("click", () => {
    actions = [...DEFAULT_ACTIONS];
    save();
    buildChips();
    syncSetup();
    showToast("동작 목록을 기본값으로 복원했습니다");
  });
  $("switchBtn").addEventListener("click", () => {
    resetRun();
    setupView.style.display = "none";
    runView.style.display = "flex";
  });
  $("runSettingBtn").addEventListener("click", () => {
    pauseRun();
    runView.style.display = "none";
    setupView.style.display = "flex";
    syncSetup();
  });
  startBtn.addEventListener("click", () => {
    if (running || startingWithVoice) return;
    if (seq && (voiceReady || soundStored("readyVoice") || soundStored("startVoice") || soundStored("startWhistle")) && (finished || remainingSec >= durationSec)) {
      startingWithVoice = true;
      syncRun();
      seq.run({
        delay: startDelay,
        appId: SOUND_APP_ID,
        soundDefaults: SOUND_DEFAULTS,
        startWhistle: true,
        waitStartVoice: true,
        onPhase: (phase) => { if (phase === "start") showAction("시작!", false); },
        onStart: () => { startingWithVoice = false; beginRun(); }
      });
      return;
    }
    beginRun();
  });
  $("stopBtn").addEventListener("click", pauseRun);
  $("resetBtn").addEventListener("click", resetRun);

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  buildChips();
  syncSetup();
  resetRun();
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&(running||startingWithVoice))pauseRun();});
})();
