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

  /* 소리: 4종 토글 없이, 정답 효과음·정답 TTS만 홈 soundOn을 따른다(아래 tone/speak 게이트). */
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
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

  /* AGENTS 5: keep-all + 한 줄 유지. 글자 수로 시작 크기를 분기한 뒤,
     실제 측정 너비가 칸의 85~95%(목표 90%)가 되도록 자동 확대/축소한다.
     el은 inline-block·nowrap이어야 offsetWidth가 글자 너비를 준다. */
  function fitOneLine(el, containerWidth, maxPx) {
    if (!el || !(containerWidth > 0)) return;
    const len = el.textContent.trim().length;
    let size = len <= 4 ? 240 : len <= 6 ? 210 : len <= 8 ? 180 : len <= 11 ? 140 : len <= 14 ? 112 : len <= 18 ? 90 : 72;
    size = Math.min(size, maxPx);
    el.style.fontSize = size + "px";
    const w = el.offsetWidth;
    if (w > 0) {
      size = Math.max(28, Math.min(maxPx, Math.floor(size * ((containerWidth * 0.9) / w))));
      el.style.fontSize = size + "px";
      // 반올림·폰트 차이로 칸 95%를 넘으면 한 줄이 깨지지 않게 계속 축소
      while (el.offsetWidth > containerWidth * 0.95 && size > 28) {
        size = Math.max(28, Math.floor(size * 0.94));
        el.style.fontSize = size + "px";
      }
    }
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
    if ([2, 3, 5, 7].includes(s.gapSec)) gapSec = s.gapSec;
  } catch (e) {}
  const runStatus = $("runStatus"), titleWrap = $("titleWrap"), mainTitle = $("mainTitle"), motionImage = $("motionImage");
  const mainBtn = $("mainBtn"), prevBtn = $("prevBtn"), autoBtn = $("autoBtn"), gapBtn = $("gapBtn");
  const answerBackdrop = $("answerBackdrop"), answerName = $("answerName"), answerAutoNote = $("answerAutoNote");
  const answerCloseBtn = $("answerCloseBtn"), answerNextBtn = $("answerNextBtn");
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
    // question: 설정 초 뒤 정답 팝업, answer: 팝업이 설정 초 뜬 뒤 자동 다음 문제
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
    // 시작 전·1번째 문제에서는 이전 버튼 숨김, 2번째부터 표시
    const showPrev = phase !== "idle" && historyIdx >= 1;
    prevBtn.classList.toggle("prev-hidden", !showPrev);
    prevBtn.disabled = !showPrev;
    prevBtn.setAttribute("aria-hidden", String(!showPrev));
  }
  function hideAnswer() {
    answerBackdrop.hidden = true;
  }
  function showQuestion() {
    const motion = current();
    if (!motion) return;
    phase = "question";
    hideAnswer();
    titleWrap.style.display = "none";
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
    answerName.textContent = motion.label;
    answerAutoNote.hidden = !autoAdvance;
    if (autoAdvance) answerAutoNote.textContent = `자동 넘기기 · ${gapSec}초 뒤 다음 문제`;
    answerBackdrop.hidden = false;
    // 팝업 카드 안쪽 너비(카드 너비 - 좌우 패딩 80px)의 85~95%로 한 줄 맞춤
    fitOneLine(answerName, answerName.parentElement.clientWidth, 260);
    syncControls();
    tone(880, 220, 0, 0.1);
    tone(1174, 380, 240, 0.1);
    speak(motion.label);
    scheduleAuto();
    answerNextBtn.focus({ preventScroll: true });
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
  }

  mainBtn.addEventListener("click", () => {
    clearAuto();
    if (phase === "idle" || phase === "answer") nextQuestion();
    else revealAnswer();
  });
  prevBtn.addEventListener("click", () => {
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
  // 팝업: 다음 문제 / 닫기(닫아도 정답 단계 유지, 아래 [다음 문제]로 진행 가능)
  answerNextBtn.addEventListener("click", () => {
    clearAuto();
    nextQuestion();
  });
  answerCloseBtn.addEventListener("click", () => {
    hideAnswer();
    mainBtn.focus({ preventScroll: true });
  });
  answerBackdrop.addEventListener("click", (e) => {
    if (e.target === answerBackdrop) hideAnswer();
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !answerBackdrop.hidden) hideAnswer();
  });
  $("exitBtn").addEventListener("click", () => { location.href = "../../index.html"; });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  syncControls();
  // 시작 제목을 모션 영역 너비의 85~95%로 확대(폰트 로드 뒤 한 번 더 맞춤)
  const fitTitle = () => fitOneLine(mainTitle, mainTitle.parentElement.clientWidth, 220);
  fitTitle();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitTitle).catch(() => {});
})();
