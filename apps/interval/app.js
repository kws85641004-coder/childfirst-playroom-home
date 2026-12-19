(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_interval_v1";
  const BUILTIN = {
    run: { repeat: 4, exercises: [{ name: "천천히 달리기", sec: 30 }, { name: "빠른 달리기", sec: 20 }] },
    fitness: { repeat: 3, exercises: [
      { name: "제자리 뛰기", sec: 30 }, { name: "버피", sec: 20 },
      { name: "스쿼트", sec: 20 }, { name: "팔벌려뛰기", sec: 30 }] }
  };

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  let repeat = 4, voiceNumbers = false, startDelay = 1.5;
  let exercises = BUILTIN.run.exercises.map((e) => ({ ...e }));
  let userPresets = [];
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (s.repeat >= 1 && s.repeat <= 99) repeat = s.repeat;
    voiceNumbers = Boolean(s.voiceNumbers);
    if ([0.5, 1, 1.5, 2, 2.5].includes(s.startDelay)) startDelay = s.startDelay;
    if (Array.isArray(s.exercises) && s.exercises.length) {
      exercises = s.exercises.map((e) => ({ name: String(e.name || "운동"), sec: Math.max(1, Number(e.sec) || 10) }));
    }
    if (Array.isArray(s.userPresets)) userPresets = s.userPresets;
  } catch (e) {}

  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = $("setupView"), runView = $("runView");
  const repeatInput = $("repeatInput"), voiceBtn = $("voiceBtn"), summaryText = $("summaryText");
  const exerciseList = $("exerciseList"), presetChips = $("presetChips");
  const statusBar = $("statusBar"), exerciseName = $("exerciseName"), hugeTime = $("hugeTime");
  const startBtn = $("startBtn");
  let running = false, finished = false, started = false;
  let seqIndex = 0;           // 전체 구간 인덱스
  let segmentRemain = 0;      // 현재 구간 남은 초(float)
  let endAt = 0, tickTimer = null, lastSpokenSec = null;
  let preparing = false;
  const seq = window.StartSequence ? StartSequence.create({ soundOn: () => soundOn }) : null;
  function cancelSeq() { if (seq) seq.cancel(); preparing = false; }

  // 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로.
  // 출발 휘슬은 기존에 없어 기본 꺼짐(켜면 시작 시퀀스가 재생한다).
  const SOUND_APP_ID = "interval";
  const SOUND_DEFAULTS = { readyVoice: true, startVoice: true, startWhistle: false, endWhistle: true, count8: voiceNumbers };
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
  // 기존 숫자 음성 버튼과 count8 토글을 같은 값으로 유지한다.
  function count8On() { const v = soundStored("count8"); return v === null ? voiceNumbers : v; }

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
      gain.gain.setValueAtTime(vol || 0.1, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }

  function speak(text, forceWake) {
    if (!soundOn || !("speechSynthesis" in window)) return; // 숫자 음성 토글은 카운트다운 호출부에서만 적용
    try {
      speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ko-KR";
      utter.rate = 1.2;
      if (forceWake) utter.__ifirstForceWake = true;
      speechSynthesis.speak(utter);
    } catch (e) {}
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

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ repeat, voiceNumbers, startDelay, exercises, userPresets })); } catch (e) {}
  }

  function fmt(sec) {
    sec = Math.max(0, Math.ceil(sec));
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }

  function totalSec() {
    return exercises.reduce((a, e) => a + e.sec, 0) * repeat;
  }

  function syncSetup() {
    const storedCount8 = soundStored("count8");
    if (storedCount8 !== null) voiceNumbers = storedCount8;
    repeatInput.value = repeat;
    voiceBtn.textContent = "숫자 음성 " + (voiceNumbers ? "켜짐" : "꺼짐");
    voiceBtn.classList.toggle("selected", voiceNumbers);
    const delayRow = $("startDelayRow");
    if (delayRow) {
      delayRow.innerHTML = "";
      [0.5, 1, 1.5, 2, 2.5].forEach((v) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ctrl-btn big" + (startDelay === v ? " selected" : "");
        btn.textContent = v.toFixed(1) + "초";
        btn.addEventListener("click", () => { startDelay = v; syncSetup(); });
        delayRow.appendChild(btn);
      });
    }
    summaryText.textContent =
      `운동 ${exercises.length}개 × ${repeat}회 반복 · 총 약 ${fmt(totalSec())} (휴식 없음)`;
    save();
  }

  function buildExercises() {
    exerciseList.innerHTML = "";
    exercises.forEach((ex, idx) => {
      const row = document.createElement("div");
      row.className = "exercise-row";
      row.innerHTML = `
        <div class="exercise-num">${idx + 1}</div>
        <input type="text" class="exercise-name-input" maxlength="24" />
        <input type="number" class="exercise-sec-input" min="1" max="3600" />
        <span class="unit">초</span>
        <button type="button" class="exercise-del" aria-label="삭제">×</button>`;
      const nameInput = row.querySelector(".exercise-name-input");
      const secInput = row.querySelector(".exercise-sec-input");
      nameInput.value = ex.name;
      secInput.value = ex.sec;
      nameInput.addEventListener("input", () => { exercises[idx].name = nameInput.value; save(); });
      secInput.addEventListener("input", () => {
        exercises[idx].sec = Math.max(1, Number(secInput.value) || 1);
        syncSetup();
      });
      row.querySelector(".exercise-del").addEventListener("click", () => {
        if (exercises.length <= 1) { showToast("운동은 최소 1개 이상 있어야 합니다"); return; }
        exercises.splice(idx, 1);
        buildExercises();
        syncSetup();
      });
      exerciseList.appendChild(row);
    });
  }

  function buildPresetChips() {
    presetChips.innerHTML = "";
    userPresets.forEach((preset, idx) => {
      const chip = document.createElement("div");
      chip.className = "preset-chip";
      const loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.textContent = preset.name;
      loadBtn.addEventListener("click", () => {
        repeat = preset.repeat;
        exercises = preset.exercises.map((e) => ({ ...e }));
        buildExercises();
        syncSetup();
        showToast(`"${preset.name}" 프리셋을 불러왔습니다`);
      });
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "chip-del";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => {
        userPresets.splice(idx, 1);
        save();
        buildPresetChips();
      });
      chip.appendChild(loadBtn);
      chip.appendChild(delBtn);
      presetChips.appendChild(chip);
    });
  }

  function applyBuiltin(key) {
    repeat = BUILTIN[key].repeat;
    exercises = BUILTIN[key].exercises.map((e) => ({ ...e }));
    buildExercises();
    syncSetup();
  }

  // ===== 실행 =====
  function currentExercise() {
    return exercises[seqIndex % exercises.length];
  }
  function totalRemaining() {
    let remain = segmentRemain;
    const totalSegments = exercises.length * repeat;
    for (let i = seqIndex + 1; i < totalSegments; i++) {
      remain += exercises[i % exercises.length].sec;
    }
    return remain;
  }

  function syncRun() {
    const exIdx = seqIndex % exercises.length;
    const repIdx = Math.floor(seqIndex / exercises.length);
    statusBar.textContent =
      `${exIdx + 1}/${exercises.length}번째 · ${repIdx + 1}/${repeat}반복 · 전체 남은 ${fmt(totalRemaining())}`;
    hugeTime.textContent = fmt(segmentRemain);
    startBtn.textContent = preparing ? "준비 중…" : running ? "일시정지" : (!started || finished ? "시작" : "계속");
    startBtn.disabled = preparing;
  }

  function showName(text) {
    exerciseName.textContent = text;
    exerciseName.style.fontSize = (text.length <= 6 ? 128 : text.length <= 9 ? 108 : text.length <= 12 ? 88 : text.length <= 16 ? 68 : 52) + "px";
  }

  function resetRun() {
    cancelSeq();
    running = false;
    finished = false;
    started = false;
    seqIndex = 0;
    segmentRemain = currentExercise().sec;
    lastSpokenSec = null;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    showName("준비");
    syncRun();
  }

  function finishRun() {
    running = false;
    finished = true;
    segmentRemain = 0;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    showName("완료!");
    syncRun();
    if (soundGate("endWhistle")) {
      if (window.FxSound && soundOn) FxSound.longAlarm();
      else { tone(880, 260, 0, 0.12); tone(880, 260, 320, 0.12); tone(1174, 520, 640, 0.12); }
    }
  }

  function advance() {
    seqIndex++;
    const totalSegments = exercises.length * repeat;
    if (seqIndex >= totalSegments) {
      finishRun();
      return;
    }
    segmentRemain = currentExercise().sec;
    lastSpokenSec = null;
    showName(currentExercise().name);
    
    speak(currentExercise().name);
    endAt = Date.now() + segmentRemain * 1000;
    syncRun();
  }

  function tick() {
    segmentRemain = Math.max(0, (endAt - Date.now()) / 1000);
    const whole = Math.ceil(segmentRemain);
    let speakWhole = null;
    let forceWake = false;
    if (count8On() && lastSpokenSec === null && segmentRemain > 8) {
      const leadMs = firstCountLeadMs(segmentRemain);
      if (leadMs > 0 && (segmentRemain - 8) * 1000 <= leadMs) { speakWhole = 8; forceWake = true; }
    }
    if (speakWhole === null && count8On() && whole <= 8 && whole >= 1 && whole !== lastSpokenSec) {
      speakWhole = whole;
    }
    if (speakWhole !== null) {
      lastSpokenSec = speakWhole;
      speak(["","일","이","삼","사","오","육","칠","팔"][speakWhole] || String(speakWhole), forceWake);
    }
    syncRun();
    if (segmentRemain <= 0) advance();
  }

  function beginRun() {
    if (finished) resetRun();
    running = true;
    started = true;
    if (seqIndex === 0 && segmentRemain >= currentExercise().sec) {
      showName(currentExercise().name);
    }
    endAt = Date.now() + segmentRemain * 1000;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(tick, 100);
    syncRun();
  }

  function pauseRun() {
    if (!running) return;
    segmentRemain = Math.max(0, (endAt - Date.now()) / 1000);
    running = false;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    // 깨우기 대기 중인 카운트 음성이 일시정지 뒤 늦게 나오지 않게 취소한다.
    // 남은 시간이 8초보다 많으면 취소된 첫 숫자를 재개 후 다시 말하게 한다.
    if (segmentRemain > 8) lastSpokenSec = null;
    try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch (e) {}
    syncRun();
  }

  $("homeBtn").addEventListener("click", () => { cancelSeq(); location.href = "../../index.html"; });
  $("repeatMinusBtn").addEventListener("click", () => { repeat = Math.max(1, repeat - 1); syncSetup(); });
  $("repeatPlusBtn").addEventListener("click", () => { repeat = Math.min(99, repeat + 1); syncSetup(); });
  repeatInput.addEventListener("change", () => {
    repeat = Math.min(99, Math.max(1, Number(repeatInput.value) || 1));
    syncSetup();
  });
  voiceBtn.addEventListener("click", () => { voiceNumbers = !count8On(); soundSet("count8", voiceNumbers); syncSetup(); });
  $("presetRunBtn").addEventListener("click", () => applyBuiltin("run"));
  $("presetFitnessBtn").addEventListener("click", () => applyBuiltin("fitness"));
  $("savePresetBtn").addEventListener("click", () => {
    const name = $("presetNameInput").value.trim();
    if (!name) { showToast("프리셋 이름을 입력해 주세요"); return; }
    userPresets = userPresets.filter((p) => p.name !== name);
    userPresets.push({ name, repeat, exercises: exercises.map((e) => ({ ...e })) });
    $("presetNameInput").value = "";
    save();
    buildPresetChips();
    showToast(`"${name}" 프리셋을 저장했습니다`);
  });
  $("addExerciseBtn").addEventListener("click", () => {
    exercises.push({ name: "새 운동", sec: 20 });
    buildExercises();
    exerciseList.scrollTop = exerciseList.scrollHeight;
    syncSetup();
  });
  $("switchBtn").addEventListener("click", () => {
    exercises = exercises.map((e) => ({ name: e.name.trim() || "운동", sec: Math.max(1, e.sec) }));
    save();
    resetRun();
    setupView.style.display = "none";
    runView.style.display = "flex";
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
    if (running) { cancelSeq(); pauseRun(); return; }
    if ((!started || finished) && seq) {
      if (finished) resetRun();
      preparing = true;
      showName("준비");
      syncRun();
      seq.run({ delay: startDelay, appId: SOUND_APP_ID, soundDefaults: SOUND_DEFAULTS, startWhistle: true, onStart: () => { preparing = false; beginRun(); } });
      return;
    }
    beginRun();
  });
  $("resetBtn").addEventListener("click", resetRun);

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  buildExercises();
  buildPresetChips();
  syncSetup();
  resetRun();
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&running){cancelSeq();pauseRun();}});
})();
