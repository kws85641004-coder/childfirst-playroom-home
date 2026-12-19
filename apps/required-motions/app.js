(function () {
  const HOME_ifirst_required_motions_v1 = "ifirst_playroom_home_v1";
  const assets = window.PoomsaeAssets || { base: "", sets: {} };
  const set = assets.sets["required"] || { heading: "", cards: [] };
  const motions = set.cards;
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_ifirst_required_motions_v1) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const runStatus = $("runStatus"), motionName = $("motionName"), motionImage = $("motionImage");
  const motionDesc = $("motionDesc"), thumbBar = $("thumbBar");
  let currentIdx = 0;
  try {
    const s = JSON.parse(localStorage.getItem("ifirst_required_motions_v1") || "{}");
    if (s.idx >= 0 && s.idx < motions.length) currentIdx = s.idx;
  } catch (e) {}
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
  function imageUrl(m) { return assets.base + m.image; }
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
    if (motion.desc) {
      motionDesc.textContent = motion.desc;
      motionDesc.style.display = "";
      motionImage.style.maxHeight = "410px";
    } else {
      motionDesc.style.display = "none";
      motionImage.style.maxHeight = "";
    }
    runStatus.textContent = `유급자 필수 동작 · ${currentIdx + 1}동작 · ${currentIdx + 1}/${motions.length}`;
    thumbBar.querySelectorAll(".thumb").forEach((thumb, i) => {
      thumb.classList.toggle("selected", i === currentIdx);
    });
    const selected = thumbBar.children[currentIdx];
    if (selected) selected.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    try { localStorage.setItem("ifirst_required_motions_v1", JSON.stringify({ idx: currentIdx })); } catch (e) {}
  }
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
  $("exitBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("prevBtn").addEventListener("click", () => showMotion(currentIdx - 1));
  $("nextBtn").addEventListener("click", () => showMotion(currentIdx + 1));
  document.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") showMotion(currentIdx - 1);
    if (e.key === "ArrowRight") showMotion(currentIdx + 1);
  });
  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  buildThumbs();
  showMotion(currentIdx);
})();
