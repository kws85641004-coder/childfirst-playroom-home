(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  function fitStage() {
    const s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = `scale(${s > 0 ? s : 1})`;
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);
  fitStage();
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1600);
  }

  /* 소리 토글: 기본값=기존 동작 (공용 assets/sound-toggles.js) */
  const SOUND_APP_ID = "kick-combo";
  const SOUND_DEFAULTS = { readyVoice: true, startVoice: false, startWhistle: true, endWhistle: true };
  function soundToggleOn(key) {
    return window.SoundToggles
      ? SoundToggles.isEnabled(SOUND_APP_ID, key, SOUND_DEFAULTS)
      : soundOn && SOUND_DEFAULTS[key] === true;
  }
  function playStartWhistle() {
    if (window.SoundToggles) SoundToggles.playStartWhistle(SOUND_APP_ID, SOUND_DEFAULTS);
    else if (soundToggleOn("startWhistle") && window.FxSound) FxSound.whistle();
  }
  function playEndWhistle() {
    if (window.SoundToggles) SoundToggles.playEndWhistle(SOUND_APP_ID, SOUND_DEFAULTS);
    else if (soundToggleOn("endWhistle") && window.FxSound) FxSound.longAlarm();
  }
  function speakToggleVoice(key, text) {
    if (!soundToggleOn(key) || !("speechSynthesis" in window)) return;
    try {
      var u = new SpeechSynthesisUtterance(text);
      u.lang = "ko-KR"; u.rate = 1.0; u.volume = 1.0;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  function mountSoundToggles() {
    if (window.SoundToggles) SoundToggles.mount(SOUND_APP_ID, { timer: false, defaults: SOUND_DEFAULTS, container: document.getElementById("soundToggleMount") });
  }
  // ===== 소리: 출발/종료 휘슬만 (토글 게이트) =====
  function whistle() { try { playStartWhistle(); } catch (e) {} }
  function endWhistle() { try { playEndWhistle(); } catch (e) {} }

  // ===== 설정 =====
  const KEY = "ifirst_kick_combo_v1";
  const DEFAULT_KICKS = ["앞차기", "돌려차기", "옆차기", "뒤차기", "내려차기", "후려차기", "이단 앞차기", "뛰어 앞차기", "회전 돌려차기", "가위차기", "뛰어 돌려차기", "밀어차기"];
  let kicks = DEFAULT_KICKS.slice();
  let mode = "auto"; // auto | manual
  let autoSec = 8;
  let noRepeat = true;
  let totalSets = 0; // 0 = 무한
  let fixedThird = "";
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Array.isArray(s.kicks) && s.kicks.length) kicks = s.kicks.filter((k) => typeof k === "string" && k.trim());
    if (!kicks.length) kicks = DEFAULT_KICKS.slice();
    if (s.mode === "manual" || s.mode === "auto") mode = s.mode;
    if (Number.isFinite(s.autoSec) && s.autoSec >= 4 && s.autoSec <= 20) autoSec = s.autoSec;
    if (typeof s.noRepeat === "boolean") noRepeat = s.noRepeat;
    if ([0, 5, 10].includes(s.totalSets)) totalSets = s.totalSets;
    if (typeof s.fixedThird === "string") fixedThird = s.fixedThird;
  } catch (e) {}
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ kicks, mode, autoSec, noRepeat, totalSets, fixedThird })); } catch (e) {}
  }

  // ===== 등급 (색상 유지용) =====
  const GRADES = [
    { min: 300, name: "KICK GOD", color: "#ffd700", deep: "#402a00" },
    { min: 250, name: "MYTHIC", color: "#a3e635", deep: "#263a08" },
    { min: 200, name: "LEGEND", color: "#22d3ee", deep: "#08303a" },
    { min: 150, name: "GRAND MASTER", color: "#e879f9", deep: "#33103a" },
    { min: 100, name: "MASTER", color: "#a78bfa", deep: "#211640" },
    { min: 80, name: "HYPER", color: "#ef476f", deep: "#330f1d" },
    { min: 50, name: "SUPER", color: "#f77f00", deep: "#331a05" },
    { min: 30, name: "FEVER", color: "#ffd166", deep: "#33270a" },
    { min: 10, name: "HEAT UP", color: "#52b788", deep: "#0a2a1e" },
    { min: 0, name: "WARM-UP", color: "#4ea8de", deep: "#0b2239" }
  ];
  function gradeOf(combo) { return GRADES.find((g) => combo >= g.min); }

  // ===== 상태 =====
  let started = false, paused = false, preparing = false;
  let setCount = 0;
  let currentSet = [];
  let autoRaf = null, autoDeadline = 0, autoRemain = null;
  let prepTimers = [];

  const comboBadge = $("comboBadge"), gradeBadge = $("gradeBadge"), nextPreview = $("nextPreview");
  const nameEls = [$("kickName1"), $("kickName2"), $("kickName3")];
  const gaugeTrack = $("gaugeTrack"), gaugeFill = $("gaugeFill");

  function pickSet() {
    const third = fixedThird && kicks.includes(fixedThird) ? fixedThird : null;
    const result = [];
    for (let i = 0; i < 3; i++) {
      if (i === 2 && third) { result.push(third); continue; }
      let pool = kicks;
      if (noRepeat && kicks.length > 1) {
        const excluded = new Set(result);
        if (third) excluded.add(third);
        const filtered = kicks.filter((k) => !excluded.has(k));
        if (filtered.length) pool = filtered;
      }
      result.push(pool[Math.floor(Math.random() * pool.length)]);
    }
    return result;
  }
  function fitNames() {
    nameEls.forEach((el) => {
      let size = 170;
      el.style.fontSize = size + "px";
      while (el.scrollWidth > 980 && size > 44) {
        size -= 6;
        el.style.fontSize = size + "px";
      }
    });
  }
  function render() {
    const grade = gradeOf(setCount * 3);
    document.documentElement.style.setProperty("--grade", grade.color);
    document.documentElement.style.setProperty("--grade-deep", grade.deep);
    comboBadge.textContent = totalSets > 0 ? `세트 ${setCount} / ${totalSets}` : `세트 ${setCount}`;
    gradeBadge.textContent = grade.name;
    nextPreview.textContent = started ? (mode === "auto" ? `자동 ${autoSec}초` : "수동 넘기기") : "다음: -";
    if (started && currentSet.length === 3) {
      nameEls.forEach((el, i) => { el.textContent = currentSet[i]; const n=el.parentElement.querySelector(".kick-num"); const num=(setCount-1)*3+i+1; n.textContent=num; n.style.fontSize=num>=100?"40px":num>=10?"48px":"54px"; });
      fitNames();
    }
    $("pauseBtn").disabled = !started;
    $("pauseBtn").textContent = paused ? "계속" : "일시정지";
    $("pausedLabel").style.display = started && paused ? "" : "none";
    $("nextBtn").style.display = started && mode === "manual" ? "" : "none";
    gaugeTrack.style.display = started && mode === "auto" ? "" : "none";
  }
  function flashFrame() {
    const el = $("flashFrame");
    el.classList.remove("flash");
    void el.offsetWidth;
    el.classList.add("flash");
  }

  // ===== 자동 전환 =====
  function stopAuto() {
    if (autoRaf) cancelAnimationFrame(autoRaf);
    autoRaf = null;
  }
  function startAuto(remainMs) {
    stopAuto();
    if (!started || paused || mode !== "auto") return;
    const total = autoSec * 1000;
    autoDeadline = performance.now() + (remainMs == null ? total : remainMs);
    const step = () => {
      const remain = autoDeadline - performance.now();
      gaugeFill.style.width = Math.max(0, Math.min(100, (remain / total) * 100)) + "%";
      if (remain <= 0) { autoRaf = null; advance(); return; }
      autoRaf = requestAnimationFrame(step);
    };
    autoRaf = requestAnimationFrame(step);
  }

  function finishAll() {
    started = false;
    paused = false;
    stopAuto();
    endWhistle();
    $("doneSub").textContent = `${totalSets}세트 완료했습니다`;
    $("doneModal").style.display = "flex";
    render();
  }
  function advance() {
    if (!started || paused) return;
    if (totalSets > 0 && setCount >= totalSets) { finishAll(); return; }
    setCount += 1;
    currentSet = pickSet();
    render();
    const wrap = $("kickWrap");
    wrap.classList.remove("pop");
    void wrap.offsetWidth;
    wrap.classList.add("pop");
    whistle();
    flashFrame();
    startAuto();
  }
  function startGame() {
    started = true;
    paused = false;
    setCount = 0;
    currentSet = [];
    $("waitWrap").style.display = "none";
    $("kickWrap").style.display = "";
    advance();
  }
  function cancelPrep() {
    prepTimers.forEach(clearTimeout);
    prepTimers = [];
    preparing = false;
    if ("speechSynthesis" in window) { try { speechSynthesis.cancel(); } catch (e) {} }
    $("startBtn").disabled = false;
    $("startBtn").textContent = "시작";
  }
  function resetGame() {
    cancelPrep();
    started = false;
    paused = false;
    setCount = 0;
    currentSet = [];
    stopAuto();
    autoRemain = null;
    $("doneModal").style.display = "none";
    $("waitWrap").style.display = "";
    $("kickWrap").style.display = "none";
    $("nextBtn").style.display = "none";
    gaugeFill.style.width = "100%";
    render();
  }
  function setPaused(value) {
    if (!started || paused === value) return;
    paused = value;
    if (paused) {
      if (autoRaf) {
        autoRemain = Math.max(0, autoDeadline - performance.now());
        stopAuto();
      }
    } else {
      startAuto(autoRemain);
      autoRemain = null;
    }
    render();
  }

  // ===== 입력 =====
  $("startBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    if (preparing || started) return;
    preparing = true;
    $("startBtn").disabled = true;
    $("startBtn").textContent = "준비 중…";
    if (!soundToggleOn("readyVoice")) {
      // 준비 음성 꺼짐: 대기 없이 바로 시작 (시작 음성은 켜진 경우에만)
      preparing = false;
      $("startBtn").disabled = false;
      $("startBtn").textContent = "시작";
      speakToggleVoice("startVoice", "시작");
      startGame();
      return;
    }
    const begin = () => {
      if (!preparing) return;
      prepTimers.push(setTimeout(() => {
        if (!preparing) return;
        preparing = false;
        $("startBtn").disabled = false;
        $("startBtn").textContent = "시작";
        speakToggleVoice("startVoice", "시작"); // 기본 꺼짐
        startGame(); // advance()에서 출발 휘슬 재생
      }, 1000));
    };
    prepTimers.push(setTimeout(() => {
      if (!preparing) return;
      if (!soundOn || !("speechSynthesis" in window)) { begin(); return; }
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance("준비");
        u.lang = "ko-KR"; u.rate = 1.0; u.volume = 1.0;
        let done = false;
        const finish = () => { if (!done) { done = true; begin(); } };
        u.onend = finish;
        u.onerror = finish;
        speechSynthesis.speak(u);
        prepTimers.push(setTimeout(finish, 2500));
      } catch (err) { begin(); }
    }, 300));
  });
  $("nextBtn").addEventListener("click", (e) => { e.stopPropagation(); if (started && !paused) advance(); });
  $("kickArea").addEventListener("click", () => { if (started && !paused && mode === "manual") advance(); });
  $("pauseBtn").addEventListener("click", () => setPaused(!paused));
  $("resetBtn").addEventListener("click", resetGame);
  $("exitBtn").addEventListener("click", () => { cancelPrep(); location.href = "../../index.html"; });
  $("doneCloseBtn").addEventListener("click", resetGame);
  addEventListener("keydown", (e) => {
    if ($("settingModal").style.display !== "none") return;
    if (e.code === "Space") {
      e.preventDefault();
      if (started && !paused && mode === "manual") advance();
    } else if (e.code === "KeyP") setPaused(!paused);
  });

  // ===== 세팅 모달 =====
  let resumeAfterSetting = false;
  function buildKickList() {
    const list = $("kickList");
    list.innerHTML = "";
    $("kickCountLabel").textContent = `(${kicks.length}개)`;
    kicks.forEach((kick, i) => {
      const chip = document.createElement("div");
      chip.className = "kick-chip";
      const label = document.createElement("span");
      label.textContent = kick;
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "×";
      del.addEventListener("click", () => {
        if (kicks.length <= 1) { showToast("발차기는 최소 1개 이상 있어야 합니다"); return; }
        kicks.splice(i, 1);
        if (fixedThird && !kicks.includes(fixedThird)) fixedThird = "";
        save();
        buildKickList();
        buildOptions();
        render();
      });
      chip.appendChild(label);
      chip.appendChild(del);
      list.appendChild(chip);
    });
  }
  function optionButtons(rowId, items, current, onPick) {
    const row = $(rowId);
    row.innerHTML = "";
    items.forEach(([value, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn" + (current === value ? " selected" : "");
      btn.textContent = label;
      btn.addEventListener("click", () => { onPick(value); save(); buildOptions(); render(); });
      row.appendChild(btn);
    });
  }
  function buildOptions() {
    optionButtons("modeRow", [["auto", "자동 전환"], ["manual", "수동 넘기기"]], mode, (v) => { mode = v; });
    optionButtons("autoRow", [4, 6, 8, 10, 12, 15, 20].map((s) => [s, s + "초"]), autoSec, (v) => { autoSec = v; });
    optionButtons("setRow", [[0, "무한"], [5, "5세트"], [10, "10세트"]], totalSets, (v) => { totalSets = v; });
    const sel = $("fixedThirdSelect");
    sel.innerHTML = "";
    const randomOpt = document.createElement("option");
    randomOpt.value = "";
    randomOpt.textContent = "랜덤";
    sel.appendChild(randomOpt);
    kicks.forEach((kick) => {
      const opt = document.createElement("option");
      opt.value = kick;
      opt.textContent = kick;
      sel.appendChild(opt);
    });
    sel.value = fixedThird && kicks.includes(fixedThird) ? fixedThird : "";
    const nr = $("noRepeatBtn");
    nr.textContent = noRepeat ? "켜짐 (세트 안 중복 방지)" : "꺼짐";
    nr.classList.toggle("selected", noRepeat);
  }
  $("noRepeatBtn").addEventListener("click", () => { noRepeat = !noRepeat; save(); buildOptions(); });
  $("fixedThirdSelect").addEventListener("change", (e) => { fixedThird = e.target.value; save(); });
  $("addKickBtn").addEventListener("click", () => {
    const input = $("kickInput");
    const name = input.value.trim();
    if (!name) { showToast("발차기 이름을 입력해 주세요"); return; }
    if (kicks.includes(name)) { showToast("이미 있는 발차기입니다"); return; }
    kicks.push(name);
    input.value = "";
    save();
    buildKickList();
    buildOptions();
    showToast(`"${name}" 추가했습니다`);
  });
  $("kickInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("addKickBtn").click(); });
  $("restoreKicksBtn").addEventListener("click", () => {
    kicks = DEFAULT_KICKS.slice();
    if (fixedThird && !kicks.includes(fixedThird)) fixedThird = "";
    save();
    buildKickList();
    buildOptions();
    render();
    showToast("기본 발차기 목록으로 복원했습니다");
  });
  $("settingBtn").addEventListener("click", () => {
    resumeAfterSetting = started && !paused;
    if (resumeAfterSetting) setPaused(true);
    buildKickList();
    buildOptions();
    $("settingModal").style.display = "flex";
  });
  $("settingCloseBtn").addEventListener("click", () => {
    $("settingModal").style.display = "none";
    render();
    if (resumeAfterSetting) { resumeAfterSetting = false; setPaused(false); }
    else if (started && !paused) startAuto();
  });

  mountSoundToggles();
  render();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});
})();
