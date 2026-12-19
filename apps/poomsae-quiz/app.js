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
  let current = null; // {chapter, actionNumber, cards, label, stance}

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

  /* 공식 번호(국기원 품수) 기준: 차렷·준비·바로·쉬어는 번호·출제에서 제외하고,
     실제 동작은 assets.officialEntries()의 공식 묶음으로 출제한다(연결 동작은 한 번호).
     아래 step 앞자리 묶기는 공식 매핑이 없을 때만 쓰는 폴백이다. */
  function isActionCard(card) {
    const isBookend = (v) =>
      /^(?:차렷(?:자세|동작|서기)?|.*준비(?:자세|동작|서기)?|바로(?:자세|동작)?|쉬어|돌아(?:가기|오기)?|복귀(?:동작)?|끝|종료|마무리(?:동작)?|ready|return|end)(?:\([^)]*\))?$/i.test(
        String(v || "").replace(/\s+/g, "")
      );
    return !!String(card.label || "").trim() && !isBookend(card.label) && !isBookend(card.step);
  }
  function leadingStepNumber(card) {
    const m = /^(\d+)/.exec(String(card.step || "").trim());
    return m ? m[1] : "";
  }
  function combinedText(cards, key) {
    const parts = [];
    cards.forEach((c) => {
      const v = String(c[key] || "").trim();
      if (v && parts[parts.length - 1] !== v) parts.push(v);
    });
    return parts.join(" → ");
  }
  const entriesCache = {};
  function chapterEntries(chapter) {
    if (entriesCache[chapter]) return entriesCache[chapter];
    if (typeof assets.officialEntries === "function") {
      const official = assets.officialEntries(chapter);
      if (official.length) { entriesCache[chapter] = official; return official; }
    }
    const raw = (assets.sets["taegeuk-" + chapter] || {}).cards || [];
    const entries = [];
    for (let i = 0; i < raw.length; i++) {
      const card = raw[i];
      if (!isActionCard(card)) continue;
      const base = leadingStepNumber(card);
      const group = [card];
      while (
        base &&
        i + 1 < raw.length &&
        isActionCard(raw[i + 1]) &&
        leadingStepNumber(raw[i + 1]) === base
      ) {
        i++;
        group.push(raw[i]);
      }
      entries.push({
        chapter,
        actionNumber: entries.length + 1,
        cards: group,
        label: combinedText(group, "label"),
        stance: combinedText(group, "stance"),
      });
    }
    entriesCache[chapter] = entries;
    return entries;
  }

  function newQuestion() {
    const pool = [...selected].flatMap((chapter) => chapterEntries(chapter));
    if (!pool.length) { showToast("품새 자료를 불러오는 중이에요"); return; }
    let next, guard = 0;
    do {
      next = pool[Math.floor(Math.random() * pool.length)];
      guard++;
    } while (
      pool.length > 1 &&
      current &&
      next.chapter === current.chapter &&
      next.actionNumber === current.actionNumber &&
      guard < 20
    );
    current = next;
    questionNo++;
    $("questionCount").textContent = `${questionNo}번째 문제`;
    $("questionText").textContent = `태극 ${current.chapter}장 ${current.actionNumber}번 동작은?`;
    setupView.style.display = "none";
    answerView.style.display = "none";
    questionView.style.display = "flex";
    announceSoundStart();
  }

  function showAnswer() {
    if (!current) return;
    const linked = current.cards.length > 1;
    const stance = current.stance ? ` · ${current.stance}` : "";
    const linkedNote = linked ? ` · 연결 ${current.cards.length}동작` : "";
    $("answerTop").textContent =
      `태극 ${current.chapter}장 ${current.actionNumber}번 동작 정답${stance}${linkedNote}`;
    questionView.style.display = "none";
    answerView.style.display = "flex";
    const name = $("answerName");
    name.textContent = current.label;
    const len = current.label.length;
    let size = len <= 8 ? 92 : len <= 13 ? 76 : len <= 20 ? 62 : len <= 28 ? 52 : 44;
    name.style.fontSize = size + "px";
    while (size > 28 && name.scrollWidth > name.clientWidth) {
      size -= 2;
      name.style.fontSize = size + "px";
    }
    const box = $("answerImages");
    box.innerHTML = "";
    box.dataset.count = String(current.cards.length);
    current.cards.forEach((card, index) => {
      if (index > 0) {
        const arrow = document.createElement("span");
        arrow.className = "answer-arrow";
        arrow.textContent = "→";
        arrow.setAttribute("aria-hidden", "true");
        box.appendChild(arrow);
      }
      const figure = document.createElement("figure");
      figure.className = "answer-figure";
      const img = document.createElement("img");
      img.className = "motion-image";
      img.src = assets.base + card.image;
      img.alt = card.label;
      figure.appendChild(img);
      if (linked) {
        const caption = document.createElement("figcaption");
        caption.className = "answer-caption";
        caption.textContent = card.stance ? `${card.label} · ${card.stance}` : card.label;
        figure.appendChild(caption);
      }
      box.appendChild(figure);
    });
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
