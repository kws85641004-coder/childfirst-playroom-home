(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_draw_team_v1";
  const TEAM_COLORS = ["#4ea8de", "#ef476f", "#52b788", "#ffd166", "#f77f00", "#a78bfa"];

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  /* 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로. 추첨·조편성 시작이 시작 지점, 결과 공개가 종료 지점이다. 섞는 효과음은 그대로 둔다. */
  const SOUND_APP_ID = "draw-team";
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

  let mode = "draw", pickCount = 1, exclude = true, teamCount = 2, namesText = "";
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (s.mode === "team" || s.mode === "draw") mode = s.mode;
    if ([1, 2, 3, 5].includes(s.pickCount)) pickCount = s.pickCount;
    exclude = s.exclude !== false;
    if (s.teamCount >= 2 && s.teamCount <= 6) teamCount = s.teamCount;
    namesText = String(s.namesText || "");
  } catch (e) {}

  // 카드별 분리 진입: 제비뽑기(?mode=draw)는 추첨만, 팀 나누기(?mode=team)는 조편성만.
  // 파라미터가 없으면(추첨·조편성 공용 카드) 기존처럼 두 탭 모두 쓴다.
  const fixedModeParam = new URLSearchParams(location.search).get("mode");
  const fixedMode = (fixedModeParam === "draw" || fixedModeParam === "team") ? fixedModeParam : null;
  if (fixedMode) mode = fixedMode;

  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = $("setupView"), runView = $("runView");
  const rosterInput = $("rosterInput"), rosterCount = $("rosterCount");
  const runLabel = $("runLabel"), slotCard = $("slotCard"), historyBar = $("historyBar");
  const drawArea = $("drawArea"), teamGrid = $("teamGrid");
  const drawControls = $("drawControls"), teamControls = $("teamControls");
  const drawStartBtn = $("drawStartBtn"), teamStartBtn = $("teamStartBtn");
  let history = [];
  let busy = false;
  let teamsMade = false;

  rosterInput.value = namesText;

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
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1700);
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
      gain.gain.setValueAtTime(vol || 0.09, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }

  function parseNames() {
    return rosterInput.value.split(/[\n,，\s]+/).map((n) => n.trim()).filter(Boolean);
  }

  function save() {
    namesText = rosterInput.value;
    try { localStorage.setItem(KEY, JSON.stringify({ mode, pickCount, exclude, teamCount, namesText })); } catch (e) {}
    const n = parseNames().length;
    rosterCount.textContent = n ? `(${n}명)` : "";
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function syncSetup() {
    if (fixedMode) mode = fixedMode;
    $("modeDrawBtn").classList.toggle("selected", mode === "draw");
    $("modeTeamBtn").classList.toggle("selected", mode === "team");
    $("modeDrawBtn").style.display = fixedMode === "team" ? "none" : "";
    $("modeTeamBtn").style.display = fixedMode === "draw" ? "none" : "";
    if (fixedMode) {
      const label = fixedMode === "draw" ? "제비뽑기" : "팀 나누기";
      const brand = document.querySelector(".brand-title");
      if (brand) brand.textContent = label;
      document.title = label + " · 아이퍼스트 플레이룸";
    }
    $("drawOptions").style.display = mode === "draw" ? "" : "none";
    $("teamOptions").style.display = mode === "team" ? "" : "none";
    document.querySelectorAll(".pick-btn").forEach((b) =>
      b.classList.toggle("selected", Number(b.dataset.pick) === pickCount));
    document.querySelectorAll(".team-btn").forEach((b) =>
      b.classList.toggle("selected", Number(b.dataset.teams) === teamCount));
    $("excludeBtn").textContent = "이미 뽑힌 사람 제외 " + (exclude ? "켜짐" : "꺼짐");
    $("excludeBtn").classList.toggle("selected", exclude);
    save();
  }

  function remainingNames(names) {
    const counts = {};
    history.forEach((n) => { counts[n] = (counts[n] || 0) + 1; });
    return (names || parseNames()).filter((n) => {
      if (counts[n] > 0) { counts[n]--; return false; }
      return true;
    });
  }

  function syncHistory() {
    historyBar.innerHTML = "";
    history.forEach((name) => {
      const badge = document.createElement("div");
      badge.className = "history-badge";
      badge.textContent = name;
      historyBar.appendChild(badge);
    });
    if (exclude) {
      const remain = remainingNames().length;
      const note = document.createElement("div");
      note.className = "history-note";
      note.textContent = `남은 인원 ${remain}명`;
      historyBar.appendChild(note);
    }
  }

  function enterRun() {
    const names = parseNames();
    if (!names.length) {
      showToast("명단을 먼저 입력해 주세요");
      return;
    }
    save();
    runLabel.textContent = (mode === "draw" ? "랜덤 추첨" : "조편성") + ` · 참여 ${names.length}명`;
    drawArea.style.display = mode === "draw" ? "flex" : "none";
    teamGrid.style.display = mode === "team" ? "grid" : "none";
    drawControls.style.display = mode === "draw" ? "flex" : "none";
    teamControls.style.display = mode === "team" ? "flex" : "none";
    if (mode === "team" && !teamsMade) {
      teamGrid.style.gridTemplateColumns = "1fr";
      teamGrid.innerHTML = '<div class="team-empty">조 편성 시작을 눌러 주세요</div>';
    }
    syncHistory();
    setupView.style.display = "none";
    runView.style.display = "flex";
  }

  function draw() {
    if (busy) return;
    const names = parseNames();
    const pool = exclude ? remainingNames(names) : names;
    if (!pool.length) {
      showToast("남은 인원이 없습니다. 이력을 초기화해 주세요");
      return;
    }
    busy = true;
    drawStartBtn.disabled = true;
    announceSoundStart();
    slotCard.className = "slot-card shuffling";
    slotCard.style.fontSize = "90px";
    let ticks = 0;
    const timer = setInterval(() => {
      slotCard.textContent = pool[Math.floor(Math.random() * pool.length)];
      tone(500 + ticks * 25, 40, 0, 0.05);
      ticks++;
      if (ticks >= 16) {
        clearInterval(timer);
        const winners = shuffle(pool).slice(0, Math.min(pickCount, pool.length));
        history.push(...winners);
        slotCard.className = "slot-card winner";
        slotCard.textContent = winners.join(" · ");
        slotCard.style.fontSize = (winners.length === 1 ? 150 : winners.length === 2 ? 110 : winners.length === 3 ? 88 : 64) + "px";
        drawStartBtn.textContent = "다시 뽑기";
        syncHistory();
        tone(880, 220, 0, 0.12);
        tone(1174, 420, 240, 0.12);
        playSoundEndWhistle();
        busy = false;
        drawStartBtn.disabled = false;
      }
    }, 75);
  }

  function makeTeams() {
    if (busy) return;
    const names = parseNames();
    if (names.length < teamCount) {
      showToast("인원이 팀 수보다 적습니다");
      return;
    }
    busy = true;
    teamStartBtn.disabled = true;
    announceSoundStart();
    teamGrid.style.gridTemplateColumns = "1fr";
    teamGrid.innerHTML = '<div class="team-empty">섞는 중…</div>';
    tone(600, 120, 0, 0.08);
    tone(800, 120, 180, 0.08);
    setTimeout(() => {
      const shuffled = shuffle(names);
      const teams = Array.from({ length: teamCount }, () => []);
      shuffled.forEach((name, i) => teams[i % teamCount].push(name));
      const cols = teamCount <= 3 ? teamCount : 3;
      teamGrid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
      teamGrid.innerHTML = "";
      teams.forEach((members, i) => {
        const card = document.createElement("div");
        card.className = "team-card";
        card.style.setProperty("--team-color", TEAM_COLORS[i]);
        const title = document.createElement("div");
        title.className = "team-name";
        title.textContent = (teamCount === 2 ? (i === 0 ? "청팀" : "홍팀") : (i + 1) + "조") + ` (${members.length}명)`;
        const list = document.createElement("div");
        list.className = "team-members";
        list.textContent = members.join(", ");
        card.appendChild(title);
        card.appendChild(list);
        teamGrid.appendChild(card);
      });
      teamsMade = true;
      teamStartBtn.textContent = "다시 섞기";
      tone(880, 220, 0, 0.12);
      tone(1174, 420, 240, 0.12);
      playSoundEndWhistle();
      busy = false;
      teamStartBtn.disabled = false;
    }, 550);
  }

  function backToSetup() {
    if (busy) return;
    runView.style.display = "none";
    setupView.style.display = "flex";
    syncSetup();
  }

  // ---------- 오늘 출석부 불러오기 (예전 서버 API 재사용) ----------
  const API_BASE = "https://dojang-playroom.onrender.com";
  let specToken = "";
  try { specToken = sessionStorage.getItem("dojo-spec-session") || ""; } catch (e) {}
  let pendingAttSlot = null;
  let attLoading = false;

  async function specFetch(path) {
    const headers = specToken ? { "x-spec-session": specToken } : {};
    const res = await fetch(API_BASE + path, { headers });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      specToken = "";
      try { sessionStorage.removeItem("dojo-spec-session"); } catch (e) {}
      const err = new Error("unauthorized"); err.code = 401; throw err;
    }
    if (!res.ok) throw new Error(data.error || ("요청 실패 (" + res.status + ")"));
    return data;
  }

  function todayKST() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  }

  function openPinModal(slot) {
    pendingAttSlot = slot;
    $("pinInput").value = "";
    $("pinModal").style.display = "flex";
    setTimeout(() => $("pinInput").focus(), 50);
  }
  function closePinModal() {
    $("pinModal").style.display = "none";
    pendingAttSlot = null;
  }

  async function loadAttendance(slot) {
    if (attLoading) return;
    if (!specToken) { openPinModal(slot); return; }
    attLoading = true;
    document.querySelectorAll(".att-btn").forEach((b) => { b.disabled = true; });
    try {
      const q = "?date=" + encodeURIComponent(todayKST());
      const results = await Promise.all([
        specFetch("/api/spec/roster" + q),
        specFetch("/api/spec/attendance" + q)
      ]);
      const roster = results[0], marks = results[1].attendance || {};
      const rawNames = Array.isArray(roster.names) && roster.names.length
        ? roster.names
        : (roster.students || []).map((s) => s.name);
      const seen = new Set();
      const names = [];
      rawNames.forEach((raw) => {
        const mark = String(marks[raw] || "").trim();
        const present = slot === "all" ? /^[2-6]$/.test(mark) : mark === slot;
        if (!present) return;
        const name = String(raw).replace(/\s*\([^)]*\)\s*$/, "").trim();
        if (name && !seen.has(name)) { seen.add(name); names.push(name); }
      });
      if (!names.length) {
        showToast(slot === "all" ? "오늘 출석 체크된 학생이 없습니다" : slot + "시부 출석 학생이 없습니다");
        return;
      }
      rosterInput.value = names.join("\n");
      history = [];
      teamsMade = false;
      teamStartBtn.textContent = "조 편성 시작";
      save();
      showToast((slot === "all" ? "전체 출석" : slot + "시부") + " " + names.length + "명을 불러왔습니다");
    } catch (e) {
      if (e.code === 401) { showToast("인증이 만료됐어요. PIN을 다시 입력해 주세요."); openPinModal(slot); }
      else showToast("출석부를 불러오지 못했어요. 잠시 후 다시 시도해 주세요");
    } finally {
      attLoading = false;
      document.querySelectorAll(".att-btn").forEach((b) => { b.disabled = false; });
    }
  }

  async function authWithPin() {
    const entered = $("pinInput").value.trim();
    if (!entered) { showToast("PIN을 입력해 주세요"); return; }
    try {
      const res = await fetch(API_BASE + "/api/spec/auth", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: entered })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        showToast(data.error === "too_many_attempts" ? "입력을 여러 번 틀렸어요. 잠시 후 다시 시도해 주세요." : "PIN이 맞지 않습니다.");
        $("pinInput").value = "";
        return;
      }
      specToken = data.token;
      try { sessionStorage.setItem("dojo-spec-session", specToken); } catch (e) {}
      const slot = pendingAttSlot;
      closePinModal();
      if (slot) loadAttendance(slot);
    } catch (e) { showToast("서버와 연결하지 못했어요."); }
  }

  document.querySelectorAll(".att-btn").forEach((b) =>
    b.addEventListener("click", () => loadAttendance(b.dataset.att)));
  $("pinOkBtn").addEventListener("click", authWithPin);
  $("pinCancelBtn").addEventListener("click", closePinModal);
  $("pinInput").addEventListener("keydown", (e) => { if (e.key === "Enter") authWithPin(); });

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("modeDrawBtn").addEventListener("click", () => { if (fixedMode === "team") return; mode = "draw"; syncSetup(); });
  $("modeTeamBtn").addEventListener("click", () => { if (fixedMode === "draw") return; mode = "team"; syncSetup(); });
  rosterInput.addEventListener("input", save);
  $("fillNumbersBtn").addEventListener("click", () => {
    const n = Math.min(200, Math.max(1, Number($("fillCountInput").value) || 0));
    rosterInput.value = Array.from({ length: n }, (_, i) => (i + 1) + "번").join("\n");
    history = [];
    save();
    showToast(`1번~${n}번 명단을 만들었습니다`);
  });
  $("clearRosterBtn").addEventListener("click", () => {
    rosterInput.value = "";
    history = [];
    save();
    showToast("명단을 비웠습니다");
  });
  document.querySelectorAll(".pick-btn").forEach((b) =>
    b.addEventListener("click", () => { pickCount = Number(b.dataset.pick); syncSetup(); }));
  document.querySelectorAll(".team-btn").forEach((b) =>
    b.addEventListener("click", () => { teamCount = Number(b.dataset.teams); teamsMade = false; teamStartBtn.textContent = "조 편성 시작"; syncSetup(); }));
  $("excludeBtn").addEventListener("click", () => { exclude = !exclude; syncSetup(); });
  $("switchBtn").addEventListener("click", enterRun);
  drawStartBtn.addEventListener("click", draw);
  teamStartBtn.addEventListener("click", makeTeams);
  $("historyResetBtn").addEventListener("click", () => {
    history = [];
    slotCard.className = "slot-card";
    slotCard.style.fontSize = "";
    slotCard.textContent = "추첨 시작을 눌러 주세요";
    drawStartBtn.textContent = "추첨 시작";
    syncHistory();
    showToast("이력을 초기화했습니다");
  });
  $("runSettingBtn").addEventListener("click", backToSetup);
  $("drawSettingBtn").addEventListener("click", backToSetup);
  $("teamSettingBtn").addEventListener("click", backToSetup);

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  mountSoundToggle();
  fitStage();
  syncSetup();
})();
