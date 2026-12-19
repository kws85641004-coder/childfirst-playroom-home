(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  /* 소리 토글: 기본값=기존 동작 (공용 assets/sound-toggles.js) */
  const SOUND_APP_ID = "count";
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
  document.querySelectorAll(".modal-overlay,.modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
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
  function tone(freq, durMs, delayMs, vol, type) {
    if (!soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = tone._ctx || (tone._ctx = new AC());
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime + (delayMs || 0) / 1000;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type || "square";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(vol || 0.12, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }
  function beep() { if (window.FxSound) FxSound.countBeep(); else tone(1318, 180, 0, 0.14, "square"); }
  function beepTen() { if (window.FxSound) FxSound.countBeepTen(); else { tone(1760, 160, 0, 0.16, "square"); tone(1760, 220, 200, 0.16, "square"); } }
  function finishSound() {
    [880, 1108, 1318, 1760].forEach((f, i) => tone(f, 260, i * 170, 0.14, "square"));
  }

  const KEY = "ifirst_count_v1";
  const QUICK_CHIPS = ["주먹 지르기", "앞차기", "앞돌려차기", "돌려차기", "옆차기", "뒤차기", "내려차기", "나래차기", "후려차기"];
  const BUILTIN_PRESETS = [
    { name: "저학년 50회", exercises: [
      { name: "주먹 지르기", target: 10 }, { name: "앞차기", target: 10 },
      { name: "돌려차기", target: 10 }, { name: "옆차기", target: 10 },
      { name: "내려차기", target: 10 } ] },
    { name: "고학년 100회", exercises: [
      { name: "주먹 지르기", target: 20 }, { name: "앞차기", target: 20 },
      { name: "돌려차기", target: 20 }, { name: "옆차기", target: 20 },
      { name: "뒤차기", target: 20 } ] },
    { name: "심사 대비 4종", exercises: [
      { name: "앞차기", target: 10 }, { name: "돌려차기", target: 10 },
      { name: "옆차기", target: 10 }, { name: "뒤차기", target: 10 } ] }
  ];
  let exercises = JSON.parse(JSON.stringify(BUILTIN_PRESETS[0].exercises));
  let intervalSec = 2.0;
  let restSec = 3;
  let startDelay = 1.5;
  let userPresets = [];
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Array.isArray(s.exercises) && s.exercises.length) {
      exercises = s.exercises.filter((e) => e && e.name).map((e) => ({ name: String(e.name), target: Math.max(1, Math.min(999, Number(e.target) || 10)) }));
      if (!exercises.length) exercises = JSON.parse(JSON.stringify(BUILTIN_PRESETS[0].exercises));
    }
    if (Number(s.intervalSec) >= 0.5 && Number(s.intervalSec) <= 10) intervalSec = Math.round(Number(s.intervalSec) * 2) / 2;
    if ([0, 3, 5, 10].includes(s.restSec)) restSec = s.restSec;
    if ([1, 1.5, 2, 2.5].includes(s.startDelay)) startDelay = s.startDelay;
    if (Array.isArray(s.userPresets)) userPresets = s.userPresets.filter((p) => p && p.name && Array.isArray(p.exercises) && p.exercises.length);
  } catch (e) {}
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ exercises, intervalSec, restSec, startDelay, userPresets })); } catch (e) {}
  }

  const mainView = $("mainView"), doneView = $("doneView");
  const stageInfo = $("stageInfo"), gaugeLabel = $("gaugeLabel"), gaugeFill = $("gaugeFill"), nextInfo = $("nextInfo");
  const exerciseNameEl = $("exerciseName"), countNumberEl = $("countNumber"), countGuideEl = $("countGuide");
  const startBtn = $("startBtn");

  let idx = 0;          // 현재 종목
  let count = 0;        // 현재 종목 카운트
  let running = false;  // 자동 카운트 진행 중
  let resting = false;  // 종목 전환 휴식 중
  let timer = null;
  let restTimer = null;
  let restLeft = 0;
  let preparing = false;  // 시작 시퀀스 진행 중
  let hasStarted = false; // 한 번이라도 시작했는지 (계속은 시퀀스 없이 재개)
  const seq = window.StartSequence ? StartSequence.create({ soundOn: () => soundOn }) : null;
  function cancelSeq() { if (seq) seq.cancel(); preparing = false; }

  function current() { return exercises[Math.min(idx, exercises.length - 1)]; }
  function fitText(el, maxSize) {
    el.style.fontSize = maxSize + "px";
    let size = maxSize;
    while (el.scrollWidth > 1180 && size > 40) { size -= 6; el.style.fontSize = size + "px"; }
  }
  function render() {
    const ex = current();
    stageInfo.textContent = `${idx + 1}/${exercises.length} 종목`;
    const pct = ex.target > 0 ? Math.min(100, Math.round((count / ex.target) * 100)) : 0;
    gaugeLabel.textContent = resting ? `🟡 전환 휴식 중 (${restLeft}초)` : `🟢 게이지 충전 중 (${pct}%)`;
    gaugeFill.style.width = pct + "%";
    nextInfo.textContent = idx + 1 < exercises.length ? `다음: ${exercises[idx + 1].name}` : "마지막 종목";
    exerciseNameEl.textContent = ex.name;
    fitText(exerciseNameEl, 110);
    countNumberEl.textContent = `${count} / ${ex.target}회`;
    fitText(countNumberEl, 170);
    countGuideEl.textContent = resting
      ? `휴식 후 다음 종목으로 이동합니다 (${restLeft}초)`
      : `삐! 신호음에 맞춰 힘차게! (${intervalSec.toFixed(1)}초 간격)`;
    startBtn.textContent = preparing ? "준비 중…" : running ? "일시정지" : (hasStarted ? "계속" : "시작");
    startBtn.disabled = preparing;
    startBtn.classList.toggle("running", running);
  }
  function clearTimers() {
    if (timer) { clearInterval(timer); timer = null; }
    if (restTimer) { clearInterval(restTimer); restTimer = null; }
  }
  function schedule() {
    if (timer) { clearInterval(timer); timer = null; }
    if (!running || resting) return;
    timer = setInterval(() => increment(true), intervalSec * 1000);
  }
  function increment(auto) {
    if (resting || preparing) return;
    const ex = current();
    if (count >= ex.target) return;
    count += 1;
    if (count >= ex.target) {
      render();
      finishSound();
      completeExercise();
      return;
    }
    if (count % 10 === 0) beepTen(); else beep();
    countNumberEl.classList.remove("pop");
    void countNumberEl.offsetWidth;
    countNumberEl.classList.add("pop");
    render();
  }
  function completeExercise() {
    clearTimers();
    if (idx + 1 >= exercises.length) {
      running = false;
      showDone();
      return;
    }
    if (restSec > 0) {
      resting = true;
      restLeft = restSec;
      render();
      restTimer = setInterval(() => {
        restLeft -= 1;
        if (restLeft <= 0) {
          clearInterval(restTimer); restTimer = null;
          resting = false;
          idx += 1; count = 0;
          render();
          schedule();
        } else {
          tone(988, 120, 0, 0.1, "square");
          render();
        }
      }, 1000);
    } else {
      idx += 1; count = 0;
      render();
      schedule();
    }
  }
  function showDone() {
    const total = exercises.reduce((sum, e) => sum + e.target, 0);
    $("resultScore").textContent = `총 ${exercises.length}종목 · ${total}회`;
    $("resultDetail").textContent = exercises.map((e) => `${e.name} ${e.target}회`).join(" · ");
    mainView.style.display = "none";
    doneView.style.display = "";
    playEndWhistle(); // 기본 꺼짐: 종목 완료 멜로디는 그대로
  }
  function resetAll() {
    cancelSeq();
    hasStarted = false;
    clearTimers();
    idx = 0; count = 0; running = false; resting = false; restLeft = 0;
    doneView.style.display = "none";
    mainView.style.display = "";
    render();
  }

  startBtn.addEventListener("click", () => {
    if (resting) { showToast("전환 휴식 중입니다"); return; }
    if (preparing) return;
    if (running) { running = false; schedule(); render(); return; }
    if (!hasStarted && seq) {
      preparing = true;
      render();
      seq.run({ appId: SOUND_APP_ID, soundDefaults: SOUND_DEFAULTS, delay: startDelay, onStart: () => {
        preparing = false;
        playStartWhistle(); // 기본 꺼짐: 카운트 신호음은 게이트하지 않음
        hasStarted = true;
        running = true;
        schedule();
        render();
      } });
      return;
    }
    hasStarted = true;
    running = true;
    beep();
    schedule();
    render();
  });
  $("plusBtn").addEventListener("click", () => increment(false));
  $("countArea").addEventListener("click", () => increment(false));
  $("nextBtn").addEventListener("click", () => {
    if (idx + 1 >= exercises.length) { showToast("마지막 종목입니다"); return; }
    cancelSeq();
    clearTimers();
    resting = false;
    idx += 1; count = 0;
    render();
    schedule();
  });
  $("resetBtn").addEventListener("click", resetAll);
  $("againBtn").addEventListener("click", resetAll);
  $("exitBtn").addEventListener("click", () => { cancelSeq(); location.href = "../../index.html"; });
  $("doneExitBtn").addEventListener("click", () => { cancelSeq(); location.href = "../../index.html"; });
  addEventListener("keydown", (e) => {
    if ($("settingsModal").style.display !== "none") return;
    if (e.code === "Space") { e.preventDefault(); increment(false); }
  });

  // ── 세팅 모달 ──
  const modal = $("settingsModal");
  function openSettings() {
    cancelSeq();
    running = false;
    clearTimers();
    render();
    renderSettings();
    modal.style.display = "flex";
  }
  function closeSettings() {
    modal.style.display = "none";
    if (idx >= exercises.length) idx = exercises.length - 1;
    if (count > current().target) count = current().target;
    render();
  }
  $("settingsBtn").addEventListener("click", openSettings);
  $("settingsCloseBtn").addEventListener("click", closeSettings);
  modal.addEventListener("click", (e) => { if (e.target === modal) closeSettings(); });

  function renderSettings() {
    // 프리셋
    const presetRow = $("presetRow");
    presetRow.innerHTML = "";
    BUILTIN_PRESETS.forEach((p) => {
      const wrap = document.createElement("div");
      wrap.className = "preset-chip";
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "preset-btn"; btn.textContent = p.name;
      btn.addEventListener("click", () => applyPreset(p));
      wrap.appendChild(btn);
      presetRow.appendChild(wrap);
    });
    userPresets.forEach((p, i) => {
      const wrap = document.createElement("div");
      wrap.className = "preset-chip";
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "preset-btn"; btn.textContent = p.name;
      btn.addEventListener("click", () => applyPreset(p));
      const del = document.createElement("button");
      del.type = "button"; del.className = "preset-del"; del.textContent = "✕";
      del.title = "프리셋 삭제";
      del.addEventListener("click", () => {
        userPresets.splice(i, 1);
        save(); renderSettings();
        showToast(`'${p.name}' 프리셋을 삭제했습니다`);
      });
      wrap.appendChild(btn); wrap.appendChild(del);
      presetRow.appendChild(wrap);
    });
    // 간격
    $("intervalValue").textContent = intervalSec.toFixed(1) + "초";
    const quickRow = $("intervalQuickRow");
    quickRow.innerHTML = "";
    [1, 1.5, 2, 3, 4, 5].forEach((v) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn" + (intervalSec === v ? " selected" : "");
      btn.textContent = v.toFixed(1).replace(/\.0$/, "") + "초";
      btn.addEventListener("click", () => { intervalSec = v; save(); renderSettings(); render(); });
      quickRow.appendChild(btn);
    });
    // 전환 휴식
    const restRow = $("restRow");
    restRow.innerHTML = "";
    [0, 3, 5, 10].forEach((v) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn" + (restSec === v ? " selected" : "");
      btn.textContent = v === 0 ? "없음" : v + "초";
      btn.addEventListener("click", () => { restSec = v; save(); renderSettings(); });
      restRow.appendChild(btn);
    });
    // 시작 대기 시간
    const delayRow = $("startDelayRow");
    delayRow.innerHTML = "";
    [1, 1.5, 2, 2.5].forEach((v) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn" + (startDelay === v ? " selected" : "");
      btn.textContent = v.toFixed(1) + "초";
      btn.addEventListener("click", () => { startDelay = v; save(); renderSettings(); });
      delayRow.appendChild(btn);
    });
    // 빠른 추가 칩
    const chipRow = $("chipRow");
    chipRow.innerHTML = "";
    QUICK_CHIPS.forEach((name) => {
      const chip = document.createElement("button");
      chip.type = "button"; chip.className = "quick-chip"; chip.textContent = "+ " + name;
      chip.addEventListener("click", () => {
        const target = clampTarget($("newTargetInput").value);
        exercises.push({ name, target });
        save(); renderSettings(); render();
      });
      chipRow.appendChild(chip);
    });
    // 종목 목록
    const list = $("exerciseList");
    list.innerHTML = "";
    exercises.forEach((ex, i) => {
      const row = document.createElement("div");
      row.className = "exercise-row";
      const order = document.createElement("div");
      order.className = "exercise-order"; order.textContent = i + 1;
      const nameEl = document.createElement("div");
      nameEl.className = "exercise-row-name"; nameEl.textContent = ex.name;
      const input = document.createElement("input");
      input.type = "number"; input.className = "field-input count-input";
      input.min = "1"; input.max = "999"; input.value = ex.target;
      input.addEventListener("change", () => {
        ex.target = clampTarget(input.value);
        input.value = ex.target;
        save(); render();
      });
      const unit = document.createElement("div");
      unit.className = "exercise-order"; unit.textContent = "회";
      const up = document.createElement("button");
      up.type = "button"; up.className = "row-btn"; up.textContent = "↑"; up.disabled = i === 0;
      up.addEventListener("click", () => {
        [exercises[i - 1], exercises[i]] = [exercises[i], exercises[i - 1]];
        save(); renderSettings(); render();
      });
      const down = document.createElement("button");
      down.type = "button"; down.className = "row-btn"; down.textContent = "↓"; down.disabled = i === exercises.length - 1;
      down.addEventListener("click", () => {
        [exercises[i + 1], exercises[i]] = [exercises[i], exercises[i + 1]];
        save(); renderSettings(); render();
      });
      const del = document.createElement("button");
      del.type = "button"; del.className = "row-btn row-del"; del.textContent = "삭제";
      del.disabled = exercises.length <= 1;
      del.addEventListener("click", () => {
        exercises.splice(i, 1);
        save(); renderSettings(); render();
      });
      row.append(order, nameEl, input, unit, up, down, del);
      list.appendChild(row);
    });
  }
  function clampTarget(v) {
    const n = Math.round(Number(v) || 10);
    return Math.max(1, Math.min(999, n));
  }
  function applyPreset(p) {
    exercises = JSON.parse(JSON.stringify(p.exercises));
    idx = 0; count = 0; running = false; resting = false; hasStarted = false; cancelSeq();
    clearTimers();
    save(); renderSettings(); render();
    showToast(`'${p.name}' 프리셋을 적용했습니다`);
  }
  $("presetSaveBtn").addEventListener("click", () => {
    const name = $("presetNameInput").value.trim();
    if (!name) { showToast("프리셋 이름을 입력해 주세요"); return; }
    userPresets.push({ name, exercises: JSON.parse(JSON.stringify(exercises)) });
    $("presetNameInput").value = "";
    save(); renderSettings();
    showToast(`'${name}' 프리셋을 저장했습니다`);
  });
  $("intervalMinusBtn").addEventListener("click", () => {
    intervalSec = Math.max(0.5, Math.round((intervalSec - 0.5) * 2) / 2);
    save(); renderSettings(); render();
  });
  $("intervalPlusBtn").addEventListener("click", () => {
    intervalSec = Math.min(10, Math.round((intervalSec + 0.5) * 2) / 2);
    save(); renderSettings(); render();
  });
  $("soundTestBtn").addEventListener("click", () => {
    if (!soundOn) { showToast("홈에서 소리가 꺼져 있습니다"); return; }
    beep(); beepTen();
  });
  $("addExerciseBtn").addEventListener("click", () => {
    const name = $("newNameInput").value.trim();
    if (!name) { showToast("운동명을 입력해 주세요"); return; }
    exercises.push({ name, target: clampTarget($("newTargetInput").value) });
    $("newNameInput").value = "";
    save(); renderSettings(); render();
  });

  mountSoundToggles();
  render();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("../../sw.js").catch(() => {});
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&running){running=false;schedule();render();}});
})();
