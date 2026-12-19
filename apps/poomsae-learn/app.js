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
    try { localStorage.setItem(KEY, JSON.stringify({ chapter })); } catch (e) {}
  }

  const BOOKEND = /^(차렷|준비|바로|쉬어)/;
  function loadChapter() {
    const set = assets.sets["taegeuk-" + chapter] || { cards: [] };
    let n = 0;
    motions = set.cards.map((c) => ({ ...c, actionNumber: BOOKEND.test((c.label||"").replace(/\s/g,"")) ? 0 : ++n }));
    motions.totalActions = n;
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
    $("chapterGuide").textContent = `태극 ${chapter}장 · 동작 ${motions.length}개`;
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
  });
  $("exitBtn").addEventListener("click", () => {
    runView.style.display = "none";
    setupView.style.display = "flex";
    syncSetup();
  });
  $("prevBtn").addEventListener("click", () => showMotion(currentIdx - 1));
  $("nextBtn").addEventListener("click", () => showMotion(currentIdx + 1));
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
    if (e.key === "ArrowRight") showMotion(currentIdx + 1);
  });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  syncSetup();
})();
