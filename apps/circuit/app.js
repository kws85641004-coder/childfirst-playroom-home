(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_circuit_v1";
  const BUILTIN = {
    basic: { rounds: 3, restSec: 15, stations: [
      { name: "스쿼트", sec: 30 }, { name: "팔굽혀펴기", sec: 30 },
      { name: "버피", sec: 30 }, { name: "플랭크", sec: 30 }] },
    taekwondo: { rounds: 3, restSec: 15, stations: [
      { name: "앞차기", sec: 30 }, { name: "돌려차기", sec: 30 },
      { name: "옆차기", sec: 30 }, { name: "제자리 뛰기", sec: 30 }] }
  };

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  let rounds = 3, restSec = 15, voiceNumbers = false;
  let stations = BUILTIN.basic.stations.map((s) => ({ ...s }));
  let userPresets = [];
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (s.rounds >= 1 && s.rounds <= 20) rounds = s.rounds;
    if (s.restSec >= 0 && s.restSec <= 120) restSec = s.restSec;
    voiceNumbers = Boolean(s.voiceNumbers);
    if (Array.isArray(s.stations) && s.stations.length) {
      stations = s.stations.map((x) => ({ name: String(x.name || "종목"), sec: Math.max(1, Number(x.sec) || 10) }));
    }
    if (Array.isArray(s.userPresets)) userPresets = s.userPresets;
  } catch (e) {}

  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = $("setupView"), runView = $("runView");
  const roundInput = $("roundInput"), restInput = $("restInput"), voiceBtn = $("voiceBtn");
  const summaryText = $("summaryText"), stationList = $("stationList"), presetChips = $("presetChips");
  const stateBadge = $("stateBadge"), statusBar = $("statusBar");
  const stationName = $("stationName"), nextBanner = $("nextBanner"), hugeTime = $("hugeTime");
  const startBtn = $("startBtn");
  let segments = [];   // {type:'work'|'rest', name, sec, stationIdx, roundIdx, nextName}
  let segIndex = 0, segmentRemain = 0;
  let running = false, finished = false, started = false;
  const startSeq = window.StartSequence ? StartSequence.create({ soundOn: () => soundOn }) : null;

  // 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로.
  // 출발 휘슬은 기존에 없어 기본 꺼짐(켜면 시작 시퀀스가 재생한다).
  const SOUND_APP_ID = "circuit";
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
  let endAt = 0, tickTimer = null, lastSpokenSec = null;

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
    try { localStorage.setItem(KEY, JSON.stringify({ rounds, restSec, voiceNumbers, stations, userPresets })); } catch (e) {}
  }

  function fmt(sec) {
    sec = Math.max(0, Math.ceil(sec));
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }

  function buildSegments() {
    segments = [];
    for (let r = 0; r < rounds; r++) {
      stations.forEach((st, i) => {
        segments.push({ type: "work", name: st.name, sec: st.sec, stationIdx: i, roundIdx: r });
        const isLast = r === rounds - 1 && i === stations.length - 1;
        if (!isLast && restSec > 0) {
          const next = stations[(i + 1) % stations.length];
          segments.push({ type: "rest", name: "휴식 · 자리 이동", sec: restSec, stationIdx: i, roundIdx: r, nextName: next.name });
        }
      });
    }
  }

  function totalSec() {
    buildSegments();
    return segments.reduce((a, s) => a + s.sec, 0);
  }

  function syncSetup() {
    const storedCount8 = soundStored("count8");
    if (storedCount8 !== null) voiceNumbers = storedCount8;
    roundInput.value = rounds;
    restInput.value = restSec;
    voiceBtn.textContent = "숫자 음성 " + (voiceNumbers ? "켜짐" : "꺼짐");
    voiceBtn.classList.toggle("selected", voiceNumbers);
    summaryText.textContent =
      `종목 ${stations.length}개 × ${rounds}라운드 · 휴식 ${restSec}초 · 총 약 ${fmt(totalSec())}`;
    save();
  }

  function buildStations() {
    stationList.innerHTML = "";
    stations.forEach((st, idx) => {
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
      nameInput.value = st.name;
      secInput.value = st.sec;
      nameInput.addEventListener("input", () => { stations[idx].name = nameInput.value; save(); });
      secInput.addEventListener("input", () => {
        stations[idx].sec = Math.max(1, Number(secInput.value) || 1);
        syncSetup();
      });
      row.querySelector(".exercise-del").addEventListener("click", () => {
        if (stations.length <= 1) { showToast("종목은 최소 1개 이상 있어야 합니다"); return; }
        stations.splice(idx, 1);
        buildStations();
        syncSetup();
      });
      stationList.appendChild(row);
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
        rounds = preset.rounds;
        restSec = preset.restSec;
        stations = preset.stations.map((s) => ({ ...s }));
        buildStations();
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
    rounds = BUILTIN[key].rounds;
    restSec = BUILTIN[key].restSec;
    stations = BUILTIN[key].stations.map((s) => ({ ...s }));
    buildStations();
    syncSetup();
  }

  // ===== 실행 =====
  function totalRemaining() {
    let remain = segmentRemain;
    for (let i = segIndex + 1; i < segments.length; i++) remain += segments[i].sec;
    return remain;
  }

  function syncRun() {
    const seg = segments[segIndex] || segments[0];
    if (seg) {
      statusBar.textContent =
        `${seg.stationIdx + 1}/${stations.length}번 · ${seg.roundIdx + 1}/${rounds}라운드 · 전체 남은 ${fmt(totalRemaining())}`;
    }
    hugeTime.textContent = fmt(segmentRemain);
    startBtn.textContent = running ? "일시정지" : (!started || finished ? "시작" : "계속");
  }

  function showSegment() {
    const seg = segments[segIndex];
    if (!seg) return;
    const isRest = seg.type === "rest";
    stateBadge.textContent = isRest ? "휴식 · 이동" : "운동";
    stateBadge.classList.toggle("rest", isRest);
    stationName.textContent = seg.name;
    stationName.classList.toggle("rest", isRest);
    stationName.style.fontSize = (seg.name.length <= 6 ? 128 : seg.name.length <= 9 ? 108 : seg.name.length <= 12 ? 88 : seg.name.length <= 16 ? 68 : 52) + "px";
    if (isRest && seg.nextName) {
      nextBanner.textContent = "다음: " + seg.nextName;
      nextBanner.style.display = "";
    } else {
      nextBanner.style.display = "none";
    }
  }

  function resetRun() {
    running = false;
    finished = false;
    started = false;
    buildSegments();
    segIndex = 0;
    segmentRemain = segments[0] ? segments[0].sec : 0;
    lastSpokenSec = null;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    stateBadge.textContent = "운동";
    stateBadge.classList.remove("rest");
    stationName.textContent = "준비";
    stationName.classList.remove("rest");
    stationName.style.fontSize = "128px";
    nextBanner.style.display = "none";
    syncRun();
  }

  function finishRun() {
    running = false;
    finished = true;
    segmentRemain = 0;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    stationName.textContent = "완료!";
    stationName.classList.remove("rest");
    nextBanner.style.display = "none";
    syncRun();
    if (soundGate("endWhistle")) {
      if (window.FxSound && soundOn) FxSound.longAlarm();
      else { tone(880, 260, 0, 0.12); tone(880, 260, 320, 0.12); tone(1174, 520, 640, 0.12); }
    }
  }

  function advance() {
    segIndex++;
    if (segIndex >= segments.length) {
      finishRun();
      return;
    }
    const seg = segments[segIndex];
    segmentRemain = seg.sec;
    lastSpokenSec = null;
    showSegment();
    if (seg.type === "rest") {
      
      speak("휴식");
    } else {
      
      speak(seg.name);
    }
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
    if (segIndex === 0 && segmentRemain >= segments[0].sec) showSegment();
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

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("roundMinusBtn").addEventListener("click", () => { rounds = Math.max(1, rounds - 1); syncSetup(); });
  $("roundPlusBtn").addEventListener("click", () => { rounds = Math.min(20, rounds + 1); syncSetup(); });
  roundInput.addEventListener("change", () => {
    rounds = Math.min(20, Math.max(1, Number(roundInput.value) || 1));
    syncSetup();
  });
  $("restMinusBtn").addEventListener("click", () => { restSec = Math.max(0, restSec - 5); syncSetup(); });
  $("restPlusBtn").addEventListener("click", () => { restSec = Math.min(120, restSec + 5); syncSetup(); });
  restInput.addEventListener("change", () => {
    restSec = Math.min(120, Math.max(0, Number(restInput.value) || 0));
    syncSetup();
  });
  voiceBtn.addEventListener("click", () => { voiceNumbers = !count8On(); soundSet("count8", voiceNumbers); syncSetup(); });
  $("presetBasicBtn").addEventListener("click", () => applyBuiltin("basic"));
  $("presetTaekwondoBtn").addEventListener("click", () => applyBuiltin("taekwondo"));
  $("savePresetBtn").addEventListener("click", () => {
    const name = $("presetNameInput").value.trim();
    if (!name) { showToast("프리셋 이름을 입력해 주세요"); return; }
    userPresets = userPresets.filter((p) => p.name !== name);
    userPresets.push({ name, rounds, restSec, stations: stations.map((s) => ({ ...s })) });
    $("presetNameInput").value = "";
    save();
    buildPresetChips();
    showToast(`"${name}" 프리셋을 저장했습니다`);
  });
  $("addStationBtn").addEventListener("click", () => {
    stations.push({ name: "새 종목", sec: 30 });
    buildStations();
    stationList.scrollTop = stationList.scrollHeight;
    syncSetup();
  });
  $("switchBtn").addEventListener("click", () => {
    stations = stations.map((s) => ({ name: s.name.trim() || "종목", sec: Math.max(1, s.sec) }));
    save();
    resetRun();
    setupView.style.display = "none";
    runView.style.display = "flex";
  });
  $("exitBtn").addEventListener("click", () => {
    if (startSeq) startSeq.cancel();
    pauseRun();
    runView.style.display = "none";
    setupView.style.display = "flex";
    syncSetup();
  });
  startBtn.addEventListener("click", () => {
    if (running) { pauseRun(); return; }
    if ((!started || finished) && startSeq) {
      startSeq.run({ delay: 1.5, appId: SOUND_APP_ID, soundDefaults: SOUND_DEFAULTS, startWhistle: true, onStart: () => beginRun() });
    } else beginRun();
  });
  $("resetBtn").addEventListener("click", () => { if (startSeq) startSeq.cancel(); resetRun(); });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  buildStations();
  buildPresetChips();
  syncSetup();
  resetRun();
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&running)pauseRun();});
})();
