(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const assets = window.PoomsaeAssets || { base: "", sets: {} };
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  /* 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로. 정답 동작 이름 읽기는 별도 동작이라 준비 음성 토글과 분리해 유지한다. */
  const SOUND_APP_ID = "poomsae-look";
  const SOUND_DEFAULTS = { readyVoice: false, startVoice: false, startWhistle: false, endWhistle: false };
  function soundToggleOn(key) {
    return !!(window.SoundToggles && SoundToggles.isEnabled(SOUND_APP_ID, key, SOUND_DEFAULTS));
  }
  function speakToggleWord(word, key, onend) {
    if (!soundToggleOn(key) || !("speechSynthesis" in window)) { if (onend) onend(); return; }
    try {
      const utter = new SpeechSynthesisUtterance(word);
      utter.lang = "ko-KR";
      utter.rate = 1.0;
      if (onend) { utter.onend = onend; utter.onerror = onend; }
      speechSynthesis.speak(utter);
    } catch (e) { if (onend) onend(); }
  }
  function announceSoundStart() {
    // 준비 종료 뒤 시작을 이어야 블루투스 깨우기 대기가 준비 음성을 버리지 않는다.
    speakToggleWord("준비", "readyVoice", () => speakToggleWord("시작", "startVoice"));
    if (window.SoundToggles) SoundToggles.playStartWhistle(SOUND_APP_ID, SOUND_DEFAULTS);
  }
  function playSoundEndWhistle() {
    if (window.SoundToggles) SoundToggles.playEndWhistle(SOUND_APP_ID, SOUND_DEFAULTS);
  }
  function mountSoundToggle() {
    if (!window.SoundToggles || typeof SoundToggles.mountButton !== "function") return;
    const host = document.getElementById("soundToggleMount");
    const el = SoundToggles.mountButton(SOUND_APP_ID, { timer: false, defaults: SOUND_DEFAULTS });
    if (el && el.nodeType === 1 && !el.parentNode && host) host.appendChild(el);
  }
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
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
  function speak(text, onend) {
    if (!soundOn || !("speechSynthesis" in window)) { if (onend) onend(); return; }
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ko-KR";
      utter.rate = 0.95;
      if (onend) { utter.onend = onend; utter.onerror = onend; }
      speechSynthesis.speak(utter);
    } catch (e) { if (onend) onend(); }
  }
  const KEY = "ifirst_poomsae_look_v1";
  const BASIC_IDS = ["basic-stance", "basic-block", "basic-hand", "basic-kick", "basic-other"];
  const allMotions = [];
  BASIC_IDS.forEach((id) => {
    const set = assets.sets[id];
    if (set) set.cards.forEach((card) => allMotions.push(card));
  });
  let autoAdvance = false;
  let gapSec = 3;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    autoAdvance = Boolean(s.autoAdvance);
    if ([2,3,5,7].includes(s.gapSec)) gapSec = s.gapSec;
  } catch (e) {}
  const runStatus = $("runStatus"), motionName = $("motionName"), motionImage = $("motionImage");
  const mainBtn = $("mainBtn"), autoBtn = $("autoBtn"), gapBtn = $("gapBtn");
  let phase = "idle"; // idle | question | answer
  let history = [];
  let historyIdx = -1;
  let questionNo = 0;
  let autoTimer = null;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ autoAdvance, gapSec })); } catch (e) {}
  }
  function current() { return history[historyIdx] || null; }
  function clearAuto() {
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = null;
  }
  function scheduleAuto() {
    clearAuto();
    if (!autoAdvance || phase === "idle") return;
    autoTimer = setTimeout(() => {
      if (phase === "question") revealAnswer();
      else if (phase === "answer") nextQuestion();
    }, gapSec * 1000);
  }
  function syncControls() {
    autoBtn.textContent = "자동 넘기기: " + (autoAdvance ? "켜짐" : "꺼짐");
    autoBtn.classList.toggle("selected", autoAdvance);
    gapBtn.textContent = gapSec + "초";
    mainBtn.textContent = phase === "idle" ? "▶ 시작" : phase === "question" ? "정답 보기" : "다음 문제 ▶";
    runStatus.style.visibility = phase === "idle" ? "hidden" : "visible";
    runStatus.textContent = `보고 맞추기 · ${questionNo}번째 문제`;
  }
  function showQuestion() {
    const motion = current();
    if (!motion) return;
    phase = "question";
    motionName.textContent = "???";
    motionName.className = "question-mark";
    motionName.style.fontSize = "";
    motionImage.src = assets.base + motion.image;
    motionImage.alt = "기본동작 이미지";
    motionImage.style.display = "";
    syncControls();
    scheduleAuto();
  }
  function revealAnswer() {
    const motion = current();
    if (!motion) return;
    phase = "answer";
    motionName.textContent = motion.label;
    motionName.className = "motion-name";
    motionName.style.fontSize =
      (motion.label.length <= 8 ? 92 : motion.label.length <= 13 ? 76 : motion.label.length <= 18 ? 62 : 50) + "px";
    syncControls();
    tone(880, 220, 0, 0.1);
    tone(1174, 380, 240, 0.1);
    speak(motion.label);
    playSoundEndWhistle();
    scheduleAuto();
  }
  function nextQuestion() {
    let motion;
    do {
      motion = allMotions[Math.floor(Math.random() * allMotions.length)];
    } while (allMotions.length > 1 && current() && motion.label === current().label);
    history = history.slice(0, historyIdx + 1);
    history.push(motion);
    historyIdx = history.length - 1;
    questionNo = historyIdx + 1;
    showQuestion();
    announceSoundStart();
  }

  mainBtn.addEventListener("click", () => {
    clearAuto();
    if (phase === "idle" || phase === "answer") nextQuestion();
    else revealAnswer();
  });
  $("prevBtn").addEventListener("click", () => {
    if (historyIdx <= 0) { showToast("이전 문제가 없어요"); return; }
    clearAuto();
    historyIdx--;
    questionNo = historyIdx + 1;
    showQuestion();
  });
  autoBtn.addEventListener("click", () => {
    autoAdvance = !autoAdvance;
    save();
    syncControls();
    scheduleAuto();
  });
  gapBtn.addEventListener("click", () => {
    const options = [2, 3, 5, 7];
    gapSec = options[(options.indexOf(gapSec) + 1) % options.length];
    save();
    syncControls();
    scheduleAuto();
  });
  $("exitBtn").addEventListener("click", () => { location.href = "../../index.html"; });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  mountSoundToggle();
  fitStage();
  syncControls();
})();
