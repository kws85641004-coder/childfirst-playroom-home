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

  /* 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로. 새 문제가 시작 지점, 정답 공개가 종료 지점이다. */
  const SOUND_APP_ID = "poomsae-quiz";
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
  const KEY = "ifirst_poomsae_quiz_v1";
  let selected = new Set([1,2,3,4,5,6,7,8]);
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Array.isArray(s.selected) && s.selected.length) selected = new Set(s.selected);
  } catch (e) {}
  const setupView = $("setupView"), questionView = $("questionView"), answerView = $("answerView");
  let questionNo = 0;
  let current = null; // {chapter, idx, card}

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ selected: [...selected] })); } catch (e) {}
  }
  function buildRange() {
    const grid = $("rangeGrid");
    grid.innerHTML = "";
    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = "range-btn" + (selected.size === 8 ? " selected" : "");
    allBtn.textContent = "전체";
    allBtn.addEventListener("click", () => {
      selected = new Set([1,2,3,4,5,6,7,8]);
      save(); buildRange();
    });
    grid.appendChild(allBtn);
    for (let n = 1; n <= 8; n++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "range-btn" + (selected.has(n) ? " selected" : "");
      btn.textContent = `태극 ${n}장`;
      btn.addEventListener("click", () => {
        if (selected.has(n)) {
          if (selected.size <= 1) { showToast("최소 1장은 선택해야 해요"); return; }
          selected.delete(n);
        } else selected.add(n);
        save(); buildRange();
      });
      grid.appendChild(btn);
    }
    $("rangeGuide").textContent = `선택한 범위: ${[...selected].sort().map((n) => n + "장").join(", ")}`;
  }

  function newQuestion() {
    const chapters = [...selected];
    let chapter, cards, idx, guard = 0;
    do {
      chapter = chapters[Math.floor(Math.random() * chapters.length)];
      cards = (assets.sets["taegeuk-" + chapter] || {}).cards || [];
      idx = Math.floor(Math.random() * cards.length);
      guard++;
    } while (current && chapter === current.chapter && idx === current.idx && guard < 20);
    current = { chapter, idx, card: cards[idx] };
    questionNo++;
    $("questionCount").textContent = `${questionNo}번째 문제`;
    $("questionText").textContent = `태극 ${chapter}장 ${idx + 1}번 동작은?`;
    setupView.style.display = "none";
    answerView.style.display = "none";
    questionView.style.display = "flex";
    announceSoundStart();
  }

  function showAnswer() {
    if (!current) return;
    const stance = current.card.stance ? ` · ${current.card.stance}` : "";
    $("answerTop").textContent = `태극 ${current.chapter}장 ${current.idx + 1}번 동작 정답${stance}`;
    const name = $("answerName");
    name.textContent = current.card.label;
    name.style.fontSize =
      (current.card.label.length <= 8 ? 92 : current.card.label.length <= 13 ? 76 : 62) + "px";
    $("answerImage").src = assets.base + current.card.image;
    $("answerImage").alt = current.card.label;
    questionView.style.display = "none";
    answerView.style.display = "flex";
    tone(880, 220, 0, 0.1);
    tone(1174, 380, 240, 0.1);
    playSoundEndWhistle();
  }

  function backToSetup() {
    questionView.style.display = "none";
    answerView.style.display = "none";
    setupView.style.display = "flex";
    buildRange();
  }

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("switchBtn").addEventListener("click", () => { questionNo = 0; newQuestion(); });
  $("showAnswerBtn").addEventListener("click", showAnswer);
  $("againBtn").addEventListener("click", newQuestion);
  $("exitBtn").addEventListener("click", backToSetup);
  $("answerExitBtn").addEventListener("click", backToSetup);

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  mountSoundToggle();
  fitStage();
  buildRange();
})();
