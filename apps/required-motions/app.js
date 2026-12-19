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

  /* 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로. 구령 읽기는 명시 버튼이라 준비 음성 토글과 분리해 유지한다. 시작 지점은 마지막 단계에서 처음으로 돌아올 때다. */
  const SOUND_APP_ID = "required-motions";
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
  $("prevBtn").addEventListener("click", () => {
    showMotion(currentIdx - 1);
    if (currentIdx === 0) announceSoundStart();
  });
  $("nextBtn").addEventListener("click", () => {
    const wasLast = motions.length > 1 && currentIdx === motions.length - 1;
    showMotion(currentIdx + 1);
    if (wasLast) announceSoundStart();
    else if (motions.length > 1 && currentIdx === motions.length - 1) playSoundEndWhistle();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") {
      showMotion(currentIdx - 1);
      if (currentIdx === 0) announceSoundStart();
    }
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
  buildThumbs();
  showMotion(currentIdx);
})();
