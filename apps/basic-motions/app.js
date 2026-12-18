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
  });
  $("exitBtn").addEventListener("click", () => {
    runView.style.display = "none";
    setupView.style.display = "flex";
    syncSetup();
  });
  $("prevBtn").addEventListener("click", () => showMotion(currentIdx - 1));
  $("nextBtn").addEventListener("click", () => showMotion(currentIdx + 1));
  $("speakBtn").addEventListener("click", speakCurrent);
  document.addEventListener("keydown", (e) => {
    if (runView.style.display === "none") return;
    if (e.key === "ArrowLeft") showMotion(currentIdx - 1);
    if (e.key === "ArrowRight") showMotion(currentIdx + 1);
  });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  syncSetup();
})();
