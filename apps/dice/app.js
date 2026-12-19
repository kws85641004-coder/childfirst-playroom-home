(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const DICE_KEY = "ifirst_dice_v1";
  const DEFAULT_MISSIONS = [
    "버피 테스트 10회", "버피 테스트 10회", "팔굽혀펴기 10회", "스쿼트 15회",
    "앞차기 좌우 10회", "돌려차기 좌우 10회", "팔벌려뛰기 20회", "런지 좌우 10회",
    "제자리 전력달리기 15초", "윗몸일으키기 15회", "플랭크 30초", "사범님과 하이파이브!"
  ];
  const PIPS = {
    1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8]
  };
  const FINAL_ROT = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  let count = 2;
  let missions = [...DEFAULT_MISSIONS];
  try {
    const saved = JSON.parse(localStorage.getItem(DICE_KEY) || "{}");
    if (saved.count === 1 || saved.count === 2) count = saved.count;
    if (Array.isArray(saved.missions)) {
      missions = DEFAULT_MISSIONS.map((d, i) => String(saved.missions[i] || d));
    }
  } catch (e) {}

  /* 소리 토글: 기본값=기존 동작 (공용 assets/sound-toggles.js) */
  const SOUND_APP_ID = "dice";
  const SOUND_DEFAULTS = { readyVoice: false, startVoice: false, startWhistle: false, endWhistle: false };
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
  function speakToggleVoice(key, text) {
    if (!soundToggleOn(key) || !("speechSynthesis" in window)) return;
    try {
      var u = new SpeechSynthesisUtterance(text);
      u.lang = "ko-KR"; u.rate = 1.0; u.volume = 1.0;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  function mountSoundToggles() {
    if (window.SoundToggles) SoundToggles.mount(SOUND_APP_ID, { timer: false, defaults: SOUND_DEFAULTS, container: document.getElementById("soundToggleMount") });
  }
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = $("setupView"), runView = $("runView"), resultView = $("resultView");
  const missionGrid = $("missionGrid"), diceArea = $("diceArea");
  const runLabel = $("runLabel"), rollBtn = $("rollBtn");
  const resultMission = $("resultMission"), resultFormula = $("resultFormula");
  let diceEls = [];
  let rotations = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  let rolling = false;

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
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(vol || 0.1, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }

  function currentMissions() {
    return [...missionGrid.querySelectorAll(".mission-input")].map((el) => el.value.trim());
  }

  function save(showMsg) {
    missions = currentMissions().map((m, i) => m || DEFAULT_MISSIONS[i]);
    try { localStorage.setItem(DICE_KEY, JSON.stringify({ count, missions })); } catch (e) {}
    if (showMsg) showToast("저장되었습니다");
  }

  function buildMissionGrid() {
    missionGrid.innerHTML = "";
    missions.forEach((mission, i) => {
      const num = i + 1;
      const enabled = count === 2 ? num >= 2 : num <= 6;
      const row = document.createElement("div");
      row.className = "mission-row" + (enabled ? "" : " disabled");
      const badge = document.createElement("div");
      badge.className = "mission-num";
      badge.textContent = num;
      const input = document.createElement("input");
      input.type = "text";
      input.className = "mission-input";
      input.value = mission;
      input.maxLength = 30;
      input.disabled = !enabled;
      input.setAttribute("aria-label", num + "번 미션");
      input.addEventListener("input", () => save(false));
      row.appendChild(badge);
      row.appendChild(input);
      missionGrid.appendChild(row);
    });
    $("count1Btn").classList.toggle("selected", count === 1);
    $("count2Btn").classList.toggle("selected", count === 2);
  }

  function setCount(next) {
    missions = currentMissions().map((m, i) => m || DEFAULT_MISSIONS[i]);
    count = next;
    buildMissionGrid();
    save(false);
  }

  function buildDice() {
    diceArea.innerHTML = "";
    diceEls = [];
    rotations = [{ x: -18, y: 24 }, { x: -18, y: -24 }];
    for (let d = 0; d < count; d++) {
      const scene = document.createElement("div");
      scene.className = "die-scene";
      const die = document.createElement("div");
      die.className = "die";
      die.style.transform = `rotateX(${rotations[d].x}deg) rotateY(${rotations[d].y}deg)`;
      for (let face = 1; face <= 6; face++) {
        const faceEl = document.createElement("div");
        faceEl.className = "die-face face-" + face;
        for (let p = 0; p < 9; p++) {
          const pip = document.createElement("div");
          pip.className = "pip" + (PIPS[face].includes(p) ? " on" : "") + (face === 1 && p === 4 ? " red" : "");
          faceEl.appendChild(pip);
        }
        die.appendChild(faceEl);
      }
      scene.appendChild(die);
      diceArea.appendChild(scene);
      diceEls.push(die);
    }
    runLabel.textContent = `운동 주사위 · ${count}개 굴리기`;
  }

  function showView(name) {
    setupView.style.display = name === "setup" ? "flex" : "none";
    runView.style.display = name === "run" ? "flex" : "none";
    resultView.style.display = name === "result" ? "flex" : "none";
  }

  function roll() {
    if (rolling) return;
    speakToggleVoice("readyVoice", "준비"); // 기본 꺼짐
    speakToggleVoice("startVoice", "시작"); // 기본 꺼짐
    playStartWhistle(); // 기본 꺼짐
    rolling = true;
    rollBtn.disabled = true;
    missions = currentMissions().map((m, i) => m || DEFAULT_MISSIONS[i]);
    const values = [];
    for (let d = 0; d < count; d++) {
      const value = 1 + Math.floor(Math.random() * 6);
      values.push(value);
      const [fx, fy] = FINAL_ROT[value];
      const cur = rotations[d];
      const nextX = cur.x + 720 + ((fx - cur.x) % 360 + 360) % 360;
      const nextY = cur.y + 720 + ((fy - cur.y) % 360 + 360) % 360;
      rotations[d] = { x: nextX, y: nextY };
      diceEls[d].style.transform = `rotateX(${nextX}deg) rotateY(${nextY}deg)`;
    }
    for (let i = 0; i < 9; i++) tone(300 + Math.random() * 500, 45, i * 150, 0.06);
    setTimeout(() => {
      rolling = false;
      rollBtn.disabled = false;
      const total = values.reduce((a, b) => a + b, 0);
      const mission = missions[total - 1] || DEFAULT_MISSIONS[total - 1];
      resultMission.textContent = mission;
      const len = mission.length;
      resultMission.style.fontSize = (len <= 8 ? 150 : len <= 12 ? 122 : len <= 16 ? 100 : 82) + "px";
      resultFormula.textContent = count === 2 ? `${values[0]} + ${values[1]} = ${total}` : `${total}`;
      showView("result");
      playEndWhistle(); // 기본 꺼짐
      tone(880, 220, 0, 0.12);
      tone(1174, 420, 240, 0.12);
    }, 1550);
  }

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("count1Btn").addEventListener("click", () => setCount(1));
  $("count2Btn").addEventListener("click", () => setCount(2));
  $("saveBtn").addEventListener("click", () => { save(true); buildMissionGrid(); });
  $("switchBtn").addEventListener("click", () => { buildDice(); showView("run"); });
  rollBtn.addEventListener("click", roll);
  $("runSettingBtn").addEventListener("click", () => { if (!rolling) showView("setup"); });
  $("resultSettingBtn").addEventListener("click", () => showView("setup"));
  $("againBtn").addEventListener("click", () => { showView("run"); setTimeout(roll, 60); });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  mountSoundToggles();
  buildMissionGrid();
  showView("setup");
})();
