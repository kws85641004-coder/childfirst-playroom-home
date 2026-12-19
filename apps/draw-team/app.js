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

  let mode = "draw", pickCount = 1, exclude = true, teamCount = 2, namesText = "";
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (s.mode === "team" || s.mode === "draw") mode = s.mode;
    if ([1, 2, 3, 5].includes(s.pickCount)) pickCount = s.pickCount;
    exclude = s.exclude !== false;
    if (s.teamCount >= 2 && s.teamCount <= 6) teamCount = s.teamCount;
    namesText = String(s.namesText || "");
  } catch (e) {}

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
    $("modeDrawBtn").classList.toggle("selected", mode === "draw");
    $("modeTeamBtn").classList.toggle("selected", mode === "team");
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

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("modeDrawBtn").addEventListener("click", () => { mode = "draw"; syncSetup(); });
  $("modeTeamBtn").addEventListener("click", () => { mode = "team"; syncSetup(); });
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
  fitStage();
  syncSetup();
})();
