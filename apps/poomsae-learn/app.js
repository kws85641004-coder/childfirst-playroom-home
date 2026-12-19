(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_poomsae_learn_v1";
  const assets = window.PoomsaeAssets || { base: "", sets: {} };
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  /* 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로. 구령 읽기는 명시 버튼이라 준비 음성 토글과 분리해 유지한다. */
  const SOUND_APP_ID = "poomsae-learn";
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

  let chapter = 1;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (s.chapter >= 1 && s.chapter <= 8) chapter = s.chapter;
  } catch (e) {}

  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = $("setupView"), runView = $("runView");
  const chapterGrid = $("chapterGrid"), chapterBar = $("chapterBar");
  const runStatus = $("runStatus"), motionName = $("motionName"), motionImages = $("motionImages");
  const thumbBar = $("thumbBar");
  let motions = [];
  let currentIdx = 0;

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

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ chapter })); } catch (e) {}
  }

  /* 공식 번호(국기원 품수) 기준: 차렷·준비와 바로·쉬어는 번호 없는 앞뒤 화면으로 두고,
     실제 동작은 assets.officialEntries()의 공식 묶음(연결 동작은 사진 여러 장 한 번호)으로 보여준다. */
  function loadChapter() {
    const set = assets.sets["taegeuk-" + chapter] || { cards: [] };
    const cards = set.cards || [];
    const entries = typeof assets.officialEntries === "function" ? assets.officialEntries(chapter) : [];
    const bookend = (card) => card ? { actionNumber: 0, cards: [card], label: card.label, stance: card.stance || "" } : null;
    motions = [bookend(cards[0]), bookend(cards[1]), ...entries, bookend(cards[cards.length - 2]), bookend(cards[cards.length - 1])].filter(Boolean);
    motions.totalActions = entries.length;
    currentIdx = 0;
  }

  function buildChapterButtons() {
    chapterGrid.innerHTML = "";
    chapterBar.innerHTML = "";
    for (let n = 1; n <= 8; n++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "category-btn" + (n === chapter ? " selected" : "");
      btn.textContent = `태극 ${n}장`;
      btn.addEventListener("click", () => { chapter = n; syncSetup(); });
      chapterGrid.appendChild(btn);

      const barBtn = document.createElement("button");
      barBtn.type = "button";
      barBtn.className = "chapter-btn" + (n === chapter ? " selected" : "");
      barBtn.textContent = `${n}장`;
      barBtn.addEventListener("click", () => {
        chapter = n;
        save();
        buildChapterButtons();
        loadChapter();
        buildThumbs();
        showMotion(0);
      });
      chapterBar.appendChild(barBtn);
    }
  }

  function syncSetup() {
    buildChapterButtons();
    loadChapter();
    $("chapterGuide").textContent = `태극 ${chapter}장 · 공식 동작 ${motions.totalActions}개`;
    save();
  }

  function imageUrl(m) { return assets.base + m.image; }

  function buildThumbs() {
    thumbBar.innerHTML = "";
    motions.forEach((motion, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "thumb" + (idx === currentIdx ? " selected" : "");
      btn.title = motion.actionNumber ? `${motion.actionNumber}번 ${motion.label}` : motion.label;
      const img = document.createElement("img");
      img.src = imageUrl(motion.cards[0]);
      img.alt = motion.label;
      img.loading = "lazy";
      btn.appendChild(img);
      btn.addEventListener("click", () => showMotion(idx));
      thumbBar.appendChild(btn);
    });
  }

  function showMotion(idx) {
    if (!motions.length) return;
    currentIdx = (idx + motions.length) % motions.length;
    const motion = motions[currentIdx];
    motionName.textContent = motion.label;
    let nameSize = motion.label.length <= 8 ? 92 : motion.label.length <= 13 ? 76 : motion.label.length <= 20 ? 62 : motion.label.length <= 28 ? 52 : 44;
    motionName.style.fontSize = nameSize + "px";
    while (nameSize > 28 && motionName.scrollWidth > motionName.clientWidth) {
      nameSize -= 2;
      motionName.style.fontSize = nameSize + "px";
    }
    motionImages.innerHTML = "";
    motionImages.dataset.count = String(motion.cards.length);
    motion.cards.forEach((card, i) => {
      if (i > 0) {
        const arrow = document.createElement("span");
        arrow.className = "motion-arrow";
        arrow.textContent = "→";
        arrow.setAttribute("aria-hidden", "true");
        motionImages.appendChild(arrow);
      }
      const figure = document.createElement("figure");
      figure.className = "motion-figure";
      const img = document.createElement("img");
      img.className = "motion-image";
      img.src = imageUrl(card);
      img.alt = card.label;
      figure.appendChild(img);
      if (motion.cards.length > 1) {
        const caption = document.createElement("figcaption");
        caption.className = "motion-caption";
        caption.textContent = card.stance ? `${card.label} · ${card.stance}` : card.label;
        figure.appendChild(caption);
      }
      motionImages.appendChild(figure);
    });
    runStatus.textContent = motion.actionNumber ? `태극 ${chapter}장 · ${motion.actionNumber}번 동작 / 총 ${motions.totalActions}동작` : `태극 ${chapter}장 · ${motion.label}`;
    thumbBar.querySelectorAll(".thumb").forEach((thumb, i) => {
      thumb.classList.toggle("selected", i === currentIdx);
    });
    const selected = thumbBar.children[currentIdx];
    if (selected) selected.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("switchBtn").addEventListener("click", () => {
    loadChapter();
    setupView.style.display = "none";
    runView.style.display = "flex";
    buildChapterButtons();
    buildThumbs();
    showMotion(0);
    announceSoundStart();
  });
  $("exitBtn").addEventListener("click", () => {
    runView.style.display = "none";
    setupView.style.display = "flex";
    syncSetup();
  });
  $("prevBtn").addEventListener("click", () => showMotion(currentIdx - 1));
  $("nextBtn").addEventListener("click", () => {
    const wasLast = motions.length > 1 && currentIdx === motions.length - 1;
    showMotion(currentIdx + 1);
    if (wasLast) announceSoundStart();
    else if (motions.length > 1 && currentIdx === motions.length - 1) playSoundEndWhistle();
  });
  $("speakBtn").addEventListener("click", () => {
    if (!soundOn) { showToast("홈에서 소리가 꺼져 있어요"); return; }
    if (!motions.length || !("speechSynthesis" in window)) return;
    try {
      speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(motions[currentIdx].label);
      utter.lang = "ko-KR";
      utter.rate = 0.95;
      speechSynthesis.speak(utter);
    } catch (e) {}
  });
  document.addEventListener("keydown", (e) => {
    if (runView.style.display === "none") return;
    if (e.key === "ArrowLeft") showMotion(currentIdx - 1);
    if (e.key === "ArrowRight") {
      const wasLast = motions.length > 1 && currentIdx === motions.length - 1;
      showMotion(currentIdx + 1);
      if (wasLast) announceSoundStart();
      else if (motions.length > 1 && currentIdx === motions.length - 1) playSoundEndWhistle();
    }
  });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  mountSoundToggle();
  fitStage();
  syncSetup();
})();
