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

  /* 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로. 기존 준비 음성이 기본 켜짐이다. 동작 이름 읽기는 별도 동작이라 유지한다. */
  const SOUND_APP_ID = "poomsae-listen";
  const SOUND_DEFAULTS = { readyVoice: true, startVoice: false, startWhistle: false, endWhistle: false };
  function soundToggleOn(key) {
    return !!(window.SoundToggles && SoundToggles.isEnabled(SOUND_APP_ID, key, SOUND_DEFAULTS));
  }
  function speakToggleWord(word, key) {
    if (!soundToggleOn(key) || !("speechSynthesis" in window)) return;
    try {
      const utter = new SpeechSynthesisUtterance(word);
      utter.lang = "ko-KR";
      utter.rate = 1.0;
      speechSynthesis.speak(utter);
    } catch (e) {}
  }
  function playSoundStartWhistle() {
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
  const KEY = "ifirst_poomsae_listen_v1";
  let selected = new Set([1,2,3,4,5,6,7,8]);
  let direct = 0;       // 0=랜덤, 1~8 직접
  let readCount = 0;    // 0=전체
  let gapSec = 3;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Array.isArray(s.selected) && s.selected.length) selected = new Set(s.selected);
    if (s.direct >= 0 && s.direct <= 8) direct = s.direct;
    if ([0,3,4,5,6,8,10].includes(s.readCount)) readCount = s.readCount;
    if ([1,2,3,4,5,6].includes(s.gapSec)) gapSec = s.gapSec;
  } catch (e) {}
  const setupView = $("setupView"), runView = $("runView");
  const statusBadge = $("statusBadge"), choiceGrid = $("choiceGrid"), startBtn = $("startBtn");
  let answerChapter = null;
  let choices = [];
  let answered = false;
  let playing = false, paused = false;
  let playQueue = [], playTimer = null, playIndex = 0;
  let started = false;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ selected: [...selected], direct, readCount, gapSec })); } catch (e) {}
  }

  function optionRow(container, options, isSelected, onClick) {
    container.innerHTML = "";
    options.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn" + (isSelected(opt.value) ? " selected" : "");
      btn.textContent = opt.label;
      btn.addEventListener("click", () => onClick(opt.value));
      container.appendChild(btn);
    });
  }

  function buildSetup() {
    optionRow($("rangeRow"),
      [{ value: "all", label: "전체" }, ...[1,2,3,4,5,6,7,8].map((n) => ({ value: n, label: n + "장" }))],
      (v) => v === "all" ? selected.size === 8 : selected.has(v),
      (v) => {
        if (v === "all") selected = new Set([1,2,3,4,5,6,7,8]);
        else if (selected.has(v)) {
          if (selected.size <= 1) { showToast("최소 1장은 선택해야 해요"); return; }
          selected.delete(v);
        } else selected.add(v);
        save(); buildSetup();
      });
    optionRow($("directRow"),
      [{ value: 0, label: "랜덤" }, ...[1,2,3,4,5,6,7,8].map((n) => ({ value: n, label: n + "장 직접" }))],
      (v) => v === direct,
      (v) => { direct = v; save(); buildSetup(); });
    optionRow($("countRow"),
      [{ value: 0, label: "전체" }, ...[3,4,5,6,8,10].map((n) => ({ value: n, label: n + "개" }))],
      (v) => v === readCount,
      (v) => { readCount = v; save(); buildSetup(); });
    optionRow($("gapRow"),
      [1,2,3,4,5,6].map((n) => ({ value: n, label: n + "초" })),
      (v) => v === gapSec,
      (v) => { gapSec = v; save(); buildSetup(); });
  }

  function shuffle(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function newQuestion() {
    stopPlayback();
    answered = false;
    started = false;
    const pool = direct > 0 ? [direct] : [...selected];
    answerChapter = pool[Math.floor(Math.random() * pool.length)];
    const others = shuffle([1,2,3,4,5,6,7,8].filter((n) => n !== answerChapter)).slice(0, 3);
    choices = shuffle([answerChapter, ...others]);
    statusBadge.textContent = "▶ 시작을 누르면 동작을 읽어줘요";
    statusBadge.className = "status-badge";
    startBtn.textContent = "▶ 시작";
    choiceGrid.innerHTML = "";
    choices.forEach((n) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-card";
      btn.textContent = `태극 ${n}장`;
      btn.dataset.chapter = n;
      btn.addEventListener("click", () => answer(n, btn));
      choiceGrid.appendChild(btn);
    });
  }

  function answer(n, btn) {
    if (answered) return;
    answered = true;
    stopPlayback();
    choiceGrid.querySelectorAll(".choice-card").forEach((card) => {
      if (Number(card.dataset.chapter) === answerChapter) card.classList.add("correct");
    });
    if (n === answerChapter) {
      statusBadge.textContent = `🎉 정답! 태극 ${answerChapter}장이에요`;
      statusBadge.className = "status-badge correct";
      tone(880, 240, 0, 0.11);
      tone(1174, 240, 260, 0.11);
      tone(1568, 520, 520, 0.11);
      playSoundEndWhistle();
    } else {
      btn.classList.add("wrong");
      statusBadge.textContent = `✕ 아쉽네요! 정답은 태극 ${answerChapter}장`;
      statusBadge.className = "status-badge wrong";
      tone(220, 420, 0, 0.1);
    }
  }

  function buildQueue() {
    const cards = ((assets.sets["taegeuk-" + answerChapter] || {}).cards || [])
      .filter((c) => !/^(차렷|준비|바로|쉬어)$/.test(c.label.trim()));
    const count = readCount === 0 ? cards.length : Math.min(readCount, cards.length);
    const startIdx = Math.floor(Math.random() * Math.max(1, cards.length - count + 1));
    return cards.slice(startIdx, startIdx + count).map((c) => c.stance && !c.label.includes(c.stance.replace(/\s/g, "")) && !c.label.replace(/\s/g, "").includes(c.stance.replace(/\s/g, "")) ? c.stance + ", " + c.label : c.label);
  }

  function playNext() {
    if (!playing || paused) return;
    if (playIndex >= playQueue.length) {
      playing = false;
      statusBadge.textContent = "다 읽었어요. 몇 장인지 맞춰 보세요!";
      $("pauseBtn").disabled = true;
      startBtn.textContent = "다시 듣기";
      return;
    }
    const label = playQueue[playIndex++];
    statusBadge.textContent = `듣는 중… ${playIndex} / ${playQueue.length}`;
    if (playing && !paused) speak(label, () => {
      if (!playing) return;
      playTimer = setTimeout(playNext, gapSec * 1000);
    });
  }

  function startPlayback() {
    if (!soundOn) { showToast("홈에서 소리가 꺼져 있어요"); return; }
    stopPlayback();
    playQueue = buildQueue();
    playIndex = 0;
    playing = true;
    paused = false;
    started = true;
    startBtn.textContent = "다시 듣기";
    $("pauseBtn").disabled = false;
    $("pauseBtn").textContent = "일시정지";
    const begin = () => {
      if (!playing || paused) return;
      playSoundStartWhistle();
      if (soundToggleOn("startVoice")) {
        speak("시작", () => { if (playing && !paused) playNext(); });
      } else {
        playNext();
      }
    };
    if (soundToggleOn("readyVoice")) {
      statusBadge.textContent = "준비";
      speak("준비", () => {
        if (!playing) return;
        playTimer = setTimeout(begin, 1000);
      });
    } else {
      begin(); // 준비 음성 꺼짐: 대기 없이 바로 시작
    }
  }

  function stopPlayback() {
    playing = false;
    paused = false;
    if (playTimer) clearTimeout(playTimer);
    playTimer = null;
    if ("speechSynthesis" in window) speechSynthesis.cancel();
  }

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("switchBtn").addEventListener("click", () => {
    setupView.style.display = "none";
    runView.style.display = "flex";
    newQuestion();
  });
  $("exitBtn").addEventListener("click", () => {
    stopPlayback();
    runView.style.display = "none";
    setupView.style.display = "flex";
    buildSetup();
  });
  startBtn.addEventListener("click", startPlayback);
  $("pauseBtn").addEventListener("click", () => {
    if (!playing) return;
    if (!paused) {
      paused = true;
      if (playTimer) clearTimeout(playTimer);
      if ("speechSynthesis" in window) speechSynthesis.pause();
      $("pauseBtn").textContent = "계속";
      statusBadge.textContent = "일시정지 중이에요";
    } else {
      paused = false;
      $("pauseBtn").textContent = "일시정지";
      if ("speechSynthesis" in window && speechSynthesis.paused) {
        speechSynthesis.resume();
        // 음성이 끝나 있으면 다음 동작으로 이어감
        playTimer = setTimeout(() => { if (playing && !paused && !speechSynthesis.speaking) playNext(); }, 600);
      } else {
        playNext();
      }
    }
  });
  $("resetBtn").addEventListener("click", newQuestion);
  $("nextBtn").addEventListener("click", newQuestion);

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  mountSoundToggle();
  fitStage();
  buildSetup();
})();
