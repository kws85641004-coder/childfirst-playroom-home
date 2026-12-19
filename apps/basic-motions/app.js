(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_basic_motions_v1";
  const CATEGORIES = ["basic-stance", "basic-block", "basic-hand", "basic-kick", "basic-other"];
  const assets = window.PoomsaeAssets || { base: "", sets: {} };

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  /* 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로. 구령 읽기는 명시 버튼이라 준비 음성 토글과 분리해 유지한다. */
  const SOUND_APP_ID = "basic-motions";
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

  let category = "all";
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (s.category === "all" || CATEGORIES.includes(s.category)) category = s.category;
  } catch (e) {}

  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = $("setupView"), runView = $("runView");
  const runStatus = $("runStatus"), motionName = $("motionName"), motionImage = $("motionImage");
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
    try { localStorage.setItem(KEY, JSON.stringify({ category })); } catch (e) {}
  }

  function buildMotions() {
    const ids = category === "all" ? CATEGORIES : [category];
    motions = [];
    ids.forEach((id) => {
      const set = assets.sets[id];
      if (!set) return;
      set.cards.forEach((card) => motions.push({ ...card, setId: id, heading: set.heading }));
    });
    currentIdx = 0;
  }

  function categoryLabel() {
    if (category === "all") return "전체";
    const btn = document.querySelector(`[data-category="${category}"]`);
    return btn ? btn.textContent : category;
  }

  function syncSetup() {
    document.querySelectorAll("#categoryGrid .category-btn").forEach((btn) => {
      btn.classList.toggle("selected", btn.dataset.category === category);
    });
    buildMotions();
    $("categoryGuide").textContent = `${categoryLabel()} · 동작 ${motions.length}개`;
    save();
  }

  function imageUrl(motion) {
    return assets.base + motion.image;
  }

  function buildThumbs() {
    thumbBar.innerHTML = "";
    motions.forEach((motion, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "thumb" + (idx === currentIdx ? " selected" : "");
      btn.title = motion.label;
      const img = document.createElement("img");
      img.src = imageUrl(motion);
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
    motionName.style.fontSize =
      (motion.label.length <= 8 ? 92 : motion.label.length <= 13 ? 76 : motion.label.length <= 18 ? 62 : 50) + "px";
    motionImage.src = imageUrl(motion);
    motionImage.alt = motion.label;
    runStatus.textContent = `기본동작 · ${currentIdx + 1}/${motions.length}`;
    thumbBar.querySelectorAll(".thumb").forEach((thumb, i) => {
      thumb.classList.toggle("selected", i === currentIdx);
    });
    const selected = thumbBar.children[currentIdx];
    if (selected) selected.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }

  function speakCurrent() {
    if (!soundOn) { showToast("홈에서 소리가 꺼져 있어요"); return; }
    if (!motions.length || !("speechSynthesis" in window)) return;
    try {
      speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(motions[currentIdx].label);
      utter.lang = "ko-KR";
      utter.rate = 0.95;
      speechSynthesis.speak(utter);
    } catch (e) {}
  }

  document.querySelectorAll("#categoryGrid .category-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      category = btn.dataset.category;
      syncSetup();
    });
  });

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("switchBtn").addEventListener("click", () => {
    buildMotions();
    setupView.style.display = "none";
    runView.style.display = "flex";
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
  $("speakBtn").addEventListener("click", speakCurrent);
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
