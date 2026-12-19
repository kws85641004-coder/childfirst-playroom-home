(function () {
  "use strict";
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_poomsae_tournament_v1";
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  /* 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로. 시작 시퀀스를 켠 경우의 기존 준비·시작 음성이 기본 켜짐이다. 시퀀스 자체의 켜짐/꺼짐은 기존 설정이 맡는다. */
  const SOUND_APP_ID = "poomsae-tournament";
  const SOUND_DEFAULTS = { readyVoice: true, startVoice: true, startWhistle: false, endWhistle: false };
  function soundToggleOn(key) {
    return !!(window.SoundToggles && SoundToggles.isEnabled(SOUND_APP_ID, key, SOUND_DEFAULTS));
  }
  function speakToggleWord(word, key) {
    if (!soundToggleOn(key) || !("speechSynthesis" in window)) return;
    try {
      const utter = new SpeechSynthesisUtterance(word);
      utter.lang = "ko-KR";
      utter.rate = 1.0;
      speechSynthesis.speak(utter);
    } catch (e) {}
  }
  function playSoundStartWhistle() {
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
  document.querySelectorAll(".modal-backdrop,.winner-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  function fitStage() {
    const s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = `scale(${s > 0 ? s : 1})`;
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1800);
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
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt2 = (n) => (Math.round(n * 100) / 100).toFixed(2);

  const POOMSAE_POOL = ["태극 1장", "태극 2장", "태극 3장", "태극 4장", "태극 5장", "태극 6장", "태극 7장", "태극 8장",
    "고려", "금강", "태백", "평원", "십진", "지태", "천권", "한수", "일여"];

  // ===== 상태 =====
  let settings = {
    name: "아이퍼스트 품새 대회",
    judgeCount: 3,
    poomsaeCount: 1,
    pool: POOMSAE_POOL.slice(0, 8),
    participants: "",
    startSeqOn: false, // 시작 시퀀스(준비 음성) 기본 꺼짐
    startDelay: 1.5,
    mode: "standard" // standard(일반 1코트) | parallel(10코트 동시) | solo(1인 연습)
  };
  let soloHistory = [];       // 1인 연습 기록 [{name, score, poomsae, at}]
  let soloScore = null;       // 1인 연습 코치 채점 {accuracy, expression:{speed,harmony,ki}}
  let rounds = [];            // rounds[r] = [match,...]
  let selected = null;        // {r, i}
  let current = null;         // 전광판 경기 {r, i}
  let judgeScores = {};       // slot -> {blue:{...}, red:{...}}
  let mainJudges = {};        // slot -> bool
  let slots = [];
  let paused = false;
  let preparing = false;
  const seq = window.StartSequence ? StartSequence.create({ soundOn: () => soundOn }) : null;
  let phase = "setup";        // setup | bracket | board
  let rejudgeSeq = 0;         // 동점 재채점 잠금 해제 신호
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (saved.settings) settings = Object.assign(settings, saved.settings);
    if (![0.5, 1, 1.5, 2, 2.5].includes(settings.startDelay)) settings.startDelay = 1.5;
    if (!["standard", "parallel", "solo"].includes(settings.mode)) settings.mode = "standard";
    if (Array.isArray(saved.soloHistory)) soloHistory = saved.soloHistory;
    settings.startSeqOn = Boolean(settings.startSeqOn);
    if (Array.isArray(saved.rounds)) rounds = saved.rounds;
  } catch (e) {}
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ settings, rounds, soloHistory })); } catch (e) {}
  }

  const params = new URLSearchParams(location.search);
  const isJoin = params.get("join") === "1";

  // ================= 호스트 =================
  let host = null;
  function matchAt(sel) { return sel && rounds[sel.r] ? rounds[sel.r][sel.i] : null; }
  function roundName(r) {
    const total = rounds.length;
    const remain = total - r;
    if (remain === 1) return "결승";
    if (remain === 2) return "준결승";
    return Math.pow(2, remain) + "강";
  }
  const isParallel = () => settings.mode === "parallel";
  const isSolo = () => settings.mode === "solo";
  // 10코트: 코트당 심판 1명, 1인 연습: 심판 없음(태블릿 채점)
  function effectiveJudgeCount() { return isParallel() ? 1 : settings.judgeCount; }
  // 10코트 배정: 가장 이른 미완료 라운드의 출전 가능 경기를 코트 1~10에 순서대로 배정
  function courtAssignments() {
    const map = {}; // "r-i" -> court
    if (!isParallel()) return map;
    for (let r = 0; r < rounds.length; r++) {
      const ready = rounds[r].map((m, i) => ({ m, i })).filter(({ m }) => m.blue && m.red && !m.winner);
      if (ready.length) { ready.slice(0, 10).forEach(({ i }, idx) => { map[r + "-" + i] = idx + 1; }); break; }
    }
    return map;
  }
  function courtOf(sel) {
    if (!sel) return null;
    return courtAssignments()[sel.r + "-" + sel.i] || null;
  }
  function hostState() {
    const m = matchAt(current) || matchAt(selected);
    const courts = [];
    if (isParallel()) {
      const assign = courtAssignments();
      Object.keys(assign).forEach((key) => {
        const [r, i] = key.split("-").map(Number);
        const mm = rounds[r][i];
        courts[assign[key] - 1] = { court: assign[key], blue: mm.blue, red: mm.red, poomsae: mm.poomsae || [] };
      });
    }
    return {
      phase, paused: paused || preparing, judgeCount: settings.judgeCount, rejudgeSeq,
      mode: settings.mode, courts,
      match: m ? { blue: m.blue, red: m.red, poomsae: m.poomsae || [] } : null
    };
  }
  function pushState() { if (host) host.setState(hostState()); }

  function startHost() {
    if (!window.LiveSync) return;
    host = LiveSync.createHost("poomsae", {
      onEvent(slot, event) {
        if (!event) return;
        if (event.type === "poomsae-score") {
          if (isParallel()) {
            // 코트 번호 = 심판 슬롯. 해당 코트 경기에 점수를 보관해 동시 채점 유지
            const assign = courtAssignments();
            const key = Object.keys(assign).find((k) => assign[k] === slot);
            if (key) {
              const [r, i] = key.split("-").map(Number);
              const mm = rounds[r][i];
              mm.scoresBySlot = mm.scoresBySlot || {};
              mm.scoresBySlot[slot] = { blue: event.blue, red: event.red };
            }
          } else {
            judgeScores[slot] = { blue: event.blue, red: event.red };
          }
          renderBoard();
        } else if (event.type === "main-judge") {
          mainJudges[slot] = Boolean(event.main);
          renderBoard();
          showToast(slot + "번 심판" + (event.main ? " ★ 메인심판" : " 메인심판 해제"));
        } else if (event.type === "pause-request") {
          paused = !paused;
          syncPauseBtn(); pushState();
          showToast(slot + "번 심판 일시정지 요청 → " + (paused ? "일시정지" : "재개"));
        }
      },
      onSlots(s) { slots = s || []; renderConn(); renderSlotList(); },
      onStatus(online) {
        ["connBadge", "boardConnBadge"].forEach((id) => {
          const el = $(id);
          el.textContent = online ? "🟢 서버 연결됨" : "🔴 서버 연결 끊김";
          el.classList.toggle("on", online);
        });
      }
    });
    host.ready.then(() => { drawQr(); renderSlotList(); pushState(); }).catch(() => {});
  }
  function renderConn() {
    const total = isParallel() ? 10 : settings.judgeCount;
    const connected = slots.filter((s) => s.connected && s.slot <= total).length;
    const text = isSolo() ? "1인 연습 · 태블릿 채점" : `${isParallel() ? "코트" : "심판"} ${connected}/${total} 연결`;
    $("connBadge").textContent = text;
    $("boardConnBadge").textContent = text;
  }
  function drawQr() {
    if (host && window.drawQrToCanvas) {
      try { window.drawQrToCanvas($("qrCanvas"), host.joinUrl()); } catch (e) {}
      $("qrRoom").textContent = "방 코드 " + (host.room() || "----");
    }
  }
  function renderSlotList() {
    const list = $("slotList");
    list.innerHTML = "";
    const total = isParallel() ? 10 : settings.judgeCount;
    for (let i = 1; i <= total; i++) {
      const s = slots.find((x) => x.slot === i);
      const row = document.createElement("div");
      row.className = "slot-row";
      row.innerHTML = `<span>${i}번 ${isParallel() ? "코트 심판" : "심판"}</span><span class="slot-state ${s && s.connected ? "on" : ""}">${s && s.connected ? "🟢 연결됨" : "⚪ 빈자리"}</span>`;
      if (s && s.connected) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ctrl-btn kick-btn";
        btn.textContent = "강제 해제";
        btn.addEventListener("click", () => { if (host) host.kick(i); });
        row.appendChild(btn);
      }
      list.appendChild(row);
    }
  }

  // ===== 설정 화면 =====
  function parseParticipants() {
    return $("participantsInput").value.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean).slice(0, 32);
  }
  function buildSetup() {
    $("tournamentName").value = settings.name;
    $("participantsInput").value = settings.participants;
    const mr = $("modeRow"); mr.innerHTML = "";
    [["standard", "일반 (1코트)"], ["parallel", "10코트 동시"], ["solo", "1인 연습"]].forEach(([mode, label]) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "option-btn" + (settings.mode === mode ? " selected" : "");
      b.textContent = label;
      b.addEventListener("click", () => { settings.mode = mode; save(); buildSetup(); renderConn(); renderSlotList(); pushState(); });
      mr.appendChild(b);
    });
    $("modeGuide").textContent = isParallel()
      ? "코트당 심판 1명이 각자 폰으로 채점합니다. 심판 QR에서 코트 번호를 선택하세요."
      : isSolo() ? "참가자 1명, 심판 폰 없이 태블릿에서 코치가 직접 채점합니다."
      : "한 경기씩 전광판에서 진행합니다. 심판 5명이면 최고·최저점을 빼고 평균냅니다.";
    $("judgeCountNote").textContent = isParallel() ? "(코트당 1명 고정)" : isSolo() ? "(사용 안 함)" : settings.judgeCount === 5 ? "(최고·최저 제외 평균)" : "";
    $("judgeCountRow").style.opacity = isSolo() || isParallel() ? ".35" : "1";
    $("judgeCountRow").style.pointerEvents = isSolo() || isParallel() ? "none" : "auto";
    $("makeBracketBtn").textContent = isSolo() ? "🥋 연습 시작하기" : "🏆 대진표 만들기";
    $("participantsInput").placeholder = isSolo()
      ? "연습할 학생 이름 1명을 입력하세요"
      : "이름을 줄바꿈 또는 쉼표로 구분해 입력하세요 (2~32명)";
    const jc = $("judgeCountRow"); jc.innerHTML = "";
    for (let i = 1; i <= 5; i++) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "option-btn" + (settings.judgeCount === i ? " selected" : "");
      b.textContent = i + "명";
      b.addEventListener("click", () => { settings.judgeCount = i; save(); buildSetup(); renderConn(); renderSlotList(); pushState(); });
      jc.appendChild(b);
    }
    const pc = $("poomsaeCountRow"); pc.innerHTML = "";
    [1, 2].forEach((i) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "option-btn" + (settings.poomsaeCount === i ? " selected" : "");
      b.textContent = i + "품새";
      b.addEventListener("click", () => { settings.poomsaeCount = i; save(); buildSetup(); });
      pc.appendChild(b);
    });
    const pool = $("poolGrid"); pool.innerHTML = "";
    POOMSAE_POOL.forEach((name) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "pool-btn" + (settings.pool.includes(name) ? " selected" : "");
      b.textContent = name;
      b.addEventListener("click", () => {
        if (settings.pool.includes(name)) {
          if (settings.pool.length <= 1) { showToast("품새를 1개 이상 선택해 주세요"); return; }
          settings.pool = settings.pool.filter((p) => p !== name);
        } else settings.pool.push(name);
        save(); buildSetup();
      });
      pool.appendChild(b);
    });
    $("poolCount").textContent = `(${settings.pool.length}개 선택)`;
    const ss = $("startSeqBtn");
    ss.textContent = settings.startSeqOn ? "켜짐" : "꺼짐";
    ss.classList.toggle("selected", settings.startSeqOn);
    document.querySelectorAll("#startDelayRow [data-start-delay]").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.startDelay) === settings.startDelay);
    });
    syncParticipantCount();
  }
  function syncParticipantCount() {
    $("participantCount").textContent = `(${parseParticipants().length}명)`;
  }
  function collectSettings() {
    settings.name = $("tournamentName").value.trim() || "품새 대회";
    settings.participants = $("participantsInput").value;
    save();
  }

  // ===== 대진표 =====
  function makeBracket(names) {
    if (isSolo()) {
      rounds = [[{ blue: names[0], red: null, blueScore: null, redScore: null, winner: null, poomsae: [], solo: true }]];
      selected = { r: 0, i: 0 }; current = null; judgeScores = {}; mainJudges = {};
      save();
      return;
    }
    let size = 2;
    while (size < names.length) size *= 2;
    const totalRounds = Math.log2(size);
    rounds = [];
    const first = [];
    const byes = size - names.length;
    let cursor = 0;
    for (let i = 0; i < size / 2; i++) {
      if (i < byes) {
        first.push({
          blue: names[cursor++] || null, red: null,
          blueScore: null, redScore: null, winner: null, poomsae: []
        });
      } else {
        first.push({
          blue: names[cursor++] || null,
          red: names[cursor++] || null,
          blueScore: null, redScore: null, winner: null, poomsae: []
        });
      }
    }
    rounds.push(first);
    for (let r = 1; r < totalRounds; r++) {
      const arr = [];
      for (let i = 0; i < size / Math.pow(2, r + 1); i++) {
        arr.push({ blue: null, red: null, blueScore: null, redScore: null, winner: null, poomsae: [] });
      }
      rounds.push(arr);
    }
    // 부전승 처리
    rounds[0].forEach((m, i) => {
      if (m.blue && !m.red) advance(0, i, m.blue, true);
      else if (!m.blue && m.red) advance(0, i, m.red, true);
    });
    selected = null; current = null; judgeScores = {}; mainJudges = {};
    // 첫 경기 자동 선택
    outer: for (let r = 0; r < rounds.length; r++) {
      for (let i = 0; i < rounds[r].length; i++) {
        const m = rounds[r][i];
        if (m.blue && m.red && !m.winner) { selected = { r, i }; break outer; }
      }
    }
    save();
  }
  function advance(r, i, winnerName, isBye) {
    const m = rounds[r][i];
    m.winner = winnerName;
    if (isBye) m.bye = true;
    if (r + 1 < rounds.length) {
      const next = rounds[r + 1][Math.floor(i / 2)];
      if (i % 2 === 0) next.blue = winnerName; else next.red = winnerName;
    }
  }
  function champion() {
    if (!rounds.length) return null;
    return rounds[rounds.length - 1][0].winner;
  }
  function matchCard(r, i) {
    const m = rounds[r][i];
    const card = document.createElement("div");
    card.className = "match-card" + (selected && selected.r === r && selected.i === i ? " selected" : "") + (m.winner ? " done" : "");
    const row = (side) => {
      const name = m[side];
      const score = m[side + "Score"];
      const isWinner = m.winner && name === m.winner;
      return `<div class="match-row ${isWinner ? "winner" : ""}"><span class="dot ${side}"></span><span class="mname">${esc(name || "—")}${isWinner ? " 👑" : ""}</span><span class="mscore">${score == null ? "" : fmt2(score)}</span></div>`;
    };
    const court = courtOf({ r, i });
    card.innerHTML = (court ? `<span class="match-court">${court}코트</span>` : "") + row("blue") + row("red") +
      (m.poomsae && m.poomsae.length ? `<div class="match-poomsae">🥋 ${esc(m.poomsae.join(" · "))}</div>` : "");
    card.addEventListener("click", () => {
      selected = { r, i };
      renderBracket(); pushState();
    });
    return card;
  }
  function renderBracket() {
    $("bracketTitle").textContent = "🏆 " + settings.name + (isParallel() ? " · 10코트 동시" : isSolo() ? " · 1인 연습" : "");
    $("qrBtn").style.display = isSolo() ? "none" : "";
    const area = $("bracketArea");
    area.innerHTML = "";
    if (!rounds.length) return;
    const R = rounds.length;
    const col = (label, cards) => {
      const c = document.createElement("div");
      c.className = "bracket-col";
      const l = document.createElement("div");
      l.className = "round-label"; l.textContent = label;
      c.appendChild(l);
      cards.forEach((card) => c.appendChild(card));
      return c;
    };
    // 좌측: 첫 라운드 ~ 준결승의 앞쪽 절반
    for (let r = 0; r < R - 1; r++) {
      const half = rounds[r].length / 2;
      const cards = [];
      for (let i = 0; i < half; i++) cards.push(matchCard(r, i));
      area.appendChild(col(roundName(r), cards));
    }
    // 중앙: 결승 + 우승자
    const center = document.createElement("div");
    center.className = "bracket-col center";
    const fl = document.createElement("div");
    fl.className = "round-label"; fl.textContent = "결승";
    center.appendChild(fl);
    center.appendChild(matchCard(R - 1, 0));
    const champ = document.createElement("div");
    champ.className = "champion-box";
    champ.innerHTML = isSolo()
      ? `<div class="champion-trophy">🥋</div><div class="champion-label">최근 기록</div><div class="champion-name">${soloHistory.length ? fmt2(soloHistory[soloHistory.length - 1].score) + "점" : "기록 없음"}</div>`
      : `<div class="champion-trophy">🏆</div><div class="champion-label">우승</div><div class="champion-name">${esc(champion() || "?")}</div>`;
    center.appendChild(champ);
    area.appendChild(center);
    // 우측: 준결승 ~ 첫 라운드의 뒤쪽 절반 (역순)
    for (let r = R - 2; r >= 0; r--) {
      const half = rounds[r].length / 2;
      const cards = [];
      for (let i = half; i < rounds[r].length; i++) cards.push(matchCard(r, i));
      area.appendChild(col(roundName(r), cards));
    }
    syncMatchBar();
  }
  function syncMatchBar() {
    const m = matchAt(selected);
    const info = $("matchInfo");
    if (!m) { info.textContent = "경기를 선택하세요"; return; }
    const court = courtOf(selected);
    const label = isSolo() ? `1인 연습 · ${m.blue || "?"}`
      : `${court ? court + "코트 · " : ""}${roundName(selected.r)} · ${m.blue || "?"} vs ${m.red || "?"}`;
    info.textContent = label + (m.poomsae && m.poomsae.length ? ` · 🥋 ${m.poomsae.join(" · ")}` : " · 품새 미추첨") +
      (m.winner ? ` · 승자 ${m.winner}` : "");
    $("drawPoomsaeBtn").disabled = !m.blue || (!isSolo() && !m.red);
    $("startMatchBtn").disabled = !m.blue || (!isSolo() && !m.red);
  }

  // ===== 전광판 =====
  function sideTotal(sideData) {
    if (!sideData) return null;
    const ex = sideData.expression || {};
    return (sideData.accuracy || 0) + (ex.speed || 0) + (ex.harmony || 0) + (ex.ki || 0);
  }
  // 현재 경기 점수 원본: 일반=judgeScores, 10코트=경기별 scoresBySlot
  function currentScores() {
    if (isParallel()) {
      const m = matchAt(current);
      return (m && m.scoresBySlot) || {};
    }
    return judgeScores;
  }
  function scoreSlots() {
    // 채점에 참여하는 슬롯 목록
    if (isParallel()) { const c = courtOf(current); return c ? [c] : []; }
    return Array.from({ length: settings.judgeCount }, (_, i) => i + 1);
  }
  function averages() {
    const scores = currentScores();
    const totals = { blue: [], red: [] }; // {slot, total}
    scoreSlots().forEach((slot) => {
      const js = scores[slot];
      if (!js) return;
      ["blue", "red"].forEach((side) => {
        const t = sideTotal(js[side]);
        if (t != null) totals[side].push({ slot, total: t });
      });
    });
    // 5심판: 청·홍 각각 최고·최저 총점 1개씩 제외하고 나머지 3명 평균 (예전 방식)
    const trimmed = !isParallel() && settings.judgeCount === 5;
    const excluded = { blue: [], red: [] };
    const avg = (arr, side) => {
      if (!arr.length) return null;
      let vals = arr.slice();
      if (trimmed && vals.length === 5) {
        const sorted = vals.slice().sort((a, b) => a.total - b.total);
        excluded[side] = [sorted[0].slot, sorted[4].slot];
        vals = sorted.slice(1, 4);
      }
      return vals.reduce((a, b) => a + b.total, 0) / vals.length;
    };
    return {
      blue: avg(totals.blue, "blue"), red: avg(totals.red, "red"),
      count: Math.max(totals.blue.length, totals.red.length), trimmed, excluded
    };
  }
  function submittedCount() {
    const scores = currentScores();
    let count = 0;
    scoreSlots().forEach((slot) => {
      const js = scores[slot];
      if (js && js.blue && js.red && js.blue.submitted && js.red.submitted) count++;
    });
    return count;
  }
  function allSubmitted() {
    if (isSolo()) return true;
    return submittedCount() >= effectiveJudgeCount();
  }
  function freshSoloScore() {
    return { accuracy: 4.0, expression: { speed: 1.5, harmony: 1.5, ki: 1.5 } };
  }
  function soloTotal() {
    if (!soloScore) return null;
    const ex = soloScore.expression;
    return soloScore.accuracy + ex.speed + ex.harmony + ex.ki;
  }
  function renderSoloPanel() {
    const panel = $("soloPanel");
    if (!soloScore) soloScore = freshSoloScore();
    const ex = soloScore.expression;
    const row = (label, val, minus, plus) =>
      `<div class="solo-row"><span class="solo-label">${label}</span>` +
      `<button type="button" class="solo-btn" data-solo="${minus}">−</button>` +
      `<span class="solo-val">${val}</span>` +
      `<button type="button" class="solo-btn" data-solo="${plus}">+</button></div>`;
    panel.innerHTML =
      row("정확성 (4.00에서 감점)", fmt2(soloScore.accuracy), "acc-0.3", "acc+0.1") +
      row("표현성 · 속도와 힘", ex.speed.toFixed(1), "speed-0.1", "speed+0.1") +
      row("표현성 · 조화", ex.harmony.toFixed(1), "harmony-0.1", "harmony+0.1") +
      row("표현성 · 기의 표현", ex.ki.toFixed(1), "ki-0.1", "ki+0.1");
    panel.querySelectorAll("[data-solo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [keyName, delta] = btn.dataset.solo.split(/(?=[+-])/);
        const d = Number(delta);
        if (keyName === "acc") soloScore.accuracy = Math.min(4, Math.max(0, Math.round((soloScore.accuracy + d) * 100) / 100));
        else soloScore.expression[keyName] = Math.min(2, Math.max(0, Math.round((soloScore.expression[keyName] + d) * 10) / 10));
        renderBoard();
      });
    });
  }
  function renderBoard() {
    const m = matchAt(current);
    if (!m) return;
    const court = courtOf(current);
    $("boardTitle").textContent = isSolo() ? `1인 연습 · ${settings.name}`
      : `${court ? court + "코트 · " : ""}${roundName(current.r)} · ${settings.name}`;
    $("boardQrBtn").style.display = isSolo() ? "none" : "";
    $("soloAgainBtn").style.display = isSolo() ? "" : "none";
    document.querySelector(".board-side.red").style.display = isSolo() ? "none" : "";
    document.querySelector(".board-vs").style.display = isSolo() ? "none" : "";
    $("judgeTable").style.display = isSolo() ? "none" : "";
    $("soloPanel").style.display = isSolo() ? "flex" : "none";
    if (isSolo()) {
      $("boardPoomsae").textContent = m.poomsae && m.poomsae.length ? "🥋 지정 품새: " + m.poomsae.join(" · ") : "지정 품새 없음";
      $("boardBlueName").textContent = m.blue || "연습";
      $("boardBlueFinal").textContent = fmt2(soloTotal() == null ? 8.5 : soloTotal());
      document.querySelector(".board-side.blue .board-final-label").textContent = "코치 채점 총점";
      renderSoloPanel();
      $("boardInfo").textContent = "태블릿에서 채점한 뒤 경기 종료를 누르면 기록에 남습니다";
      $("finishMatchBtn").textContent = "🏁 채점 확정 · 기록 저장";
      return;
    }
    $("finishMatchBtn").textContent = "🏁 경기 종료 · 승자 확정";
    document.querySelector(".board-side.blue .board-final-label").textContent =
      !isParallel() && settings.judgeCount === 5 ? "최고·최저 제외 평균" : "평균 최종 점수";
    document.querySelector(".board-side.red .board-final-label").textContent =
      document.querySelector(".board-side.blue .board-final-label").textContent;
    $("boardPoomsae").textContent = m.poomsae && m.poomsae.length ? "🥋 지정 품새: " + m.poomsae.join(" · ") : "지정 품새 없음";
    $("boardBlueName").textContent = m.blue || "청";
    $("boardRedName").textContent = m.red || "홍";
    const avg = averages();
    const revealed = allSubmitted();
    $("boardBlueFinal").textContent = !revealed ? "?.??" : avg.blue == null ? "-.--" : fmt2(avg.blue);
    $("boardRedFinal").textContent = !revealed ? "?.??" : avg.red == null ? "-.--" : fmt2(avg.red);
    const table = $("judgeTable");
    table.innerHTML = "";
    const scores = currentScores();
    scoreSlots().forEach((i) => {
      const s = slots.find((x) => x.slot === i);
      const js = scores[i];
      const cell = (side) => {
        if (!js || !js[side]) return "대기 중";
        const d = js[side], ex = d.expression || {};
        if (!revealed) return d.submitted ? "✓ 제출 완료 · 점수 숨김" : "채점 중 · 점수 숨김";
        const exSum = (ex.speed || 0) + (ex.harmony || 0) + (ex.ki || 0);
        const isExcluded = avg.trimmed && avg.excluded[side].includes(i);
        const body = `정확성 ${fmt2(d.accuracy || 0)} · 표현성 ${fmt2(exSum)}${d.submitted ? " ✓" : ""} = <b>${fmt2(sideTotal(d))}</b>`;
        return isExcluded ? `<span class="excluded">${body}</span> <span class="excluded-tag">제외</span>` : body;
      };
      const row = document.createElement("div");
      row.className = "judge-row" + (mainJudges[i] ? " main" : "");
      row.innerHTML = `<div class="judge-label">${mainJudges[i] ? "★ " : ""}${i}번 심판 ${s && s.connected ? "🟢" : "⚪"}</div>` +
        `<div class="judge-cell blue">${cell("blue")}</div><div class="judge-cell red">${cell("red")}</div>`;
      table.appendChild(row);
    });
    $("boardInfo").textContent = revealed
      ? `전원 제출 완료 · 점수 공개 · ${avg.trimmed ? "최고·최저 제외 평균" : "평균"}으로 승자 확정`
      : `심판 제출 ${submittedCount()}/${effectiveJudgeCount()} · 전원 제출 후 점수 공개`;
  }
  function syncPauseBtn() {
    $("pauseBtn").textContent = paused ? "▶ 재개" : "⏸ 일시정지";
  }
  function showView(id) {
    ["setupView", "bracketView", "boardView"].forEach((v) => { $(v).style.display = v === id ? "flex" : "none"; });
    phase = id === "setupView" ? "setup" : id === "bracketView" ? "bracket" : "board";
    pushState();
  }

  // ===== 경기 성적표 =====
  function podium() {
    if (!rounds.length || isSolo()) return null;
    const R = rounds.length;
    const final = rounds[R - 1][0];
    const champ = final.winner || null;
    const runnerUp = champ ? (final.blue === champ ? final.red : final.blue) : null;
    const thirds = [];
    if (R >= 2) {
      rounds[R - 2].forEach((m) => {
        if (m.winner && m.blue && m.red && !m.bye) thirds.push(m.blue === m.winner ? m.red : m.blue);
      });
    }
    return { champ, runnerUp, thirds };
  }
  function renderReport() {
    $("reportTitle").textContent = `📋 ${settings.name} 성적표`;
    const body = $("reportBody");
    if (isSolo()) {
      if (!soloHistory.length) { body.innerHTML = `<div class="guide">아직 연습 기록이 없습니다.</div>`; return; }
      const rows = soloHistory.slice().reverse().map((h, idx) =>
        `<tr><td>${soloHistory.length - idx}</td><td>${esc(h.name)}</td><td>${esc((h.poomsae || []).join(" · ") || "-")}</td><td class="win">${fmt2(h.score)}</td></tr>`).join("");
      body.innerHTML = `<table class="report-table"><thead><tr><th>회차</th><th>이름</th><th>품새</th><th>총점</th></tr></thead><tbody>${rows}</tbody></table>`;
      return;
    }
    if (!rounds.length) { body.innerHTML = `<div class="guide">아직 대진표가 없습니다.</div>`; return; }
    const pod = podium();
    const card = (medal, rank, name) =>
      `<div class="podium-card${rank === "우승" ? " first" : ""}"><div class="podium-medal">${medal}</div><div class="podium-rank">${rank}</div><div class="podium-name">${esc(name || "미정")}</div></div>`;
    let html = `<div class="podium-row">${card("🥇", "우승", pod.champ)}${card("🥈", "준우승", pod.runnerUp)}${card("🥉", "공동 3위", pod.thirds.join(" · ") || null)}</div>`;
    const rows = [];
    rounds.forEach((round, r) => {
      round.forEach((m) => {
        if (!m.blue && !m.red) return;
        const score = m.blueScore == null && m.redScore == null ? (m.bye ? "부전승" : "-")
          : `${m.blueScore == null ? "-" : fmt2(m.blueScore)} : ${m.redScore == null ? "-" : fmt2(m.redScore)}`;
        const nameCell = (name) => `<span class="${m.winner && name === m.winner ? "win" : ""}">${esc(name || "—")}${m.winner && name === m.winner ? " 👑" : ""}</span>`;
        rows.push(`<tr><td>${roundName(r)}</td><td>${nameCell(m.blue)} vs ${nameCell(m.red)}</td><td>${score}</td><td>${esc((m.poomsae || []).join(" · ") || "-")}</td></tr>`);
      });
    });
    html += `<table class="report-table"><thead><tr><th>라운드</th><th>경기</th><th>점수 (청:홍)</th><th>품새</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
    if (!pod.champ) html += `<div class="guide">대회 진행 중입니다. 결승이 끝나면 우승·준우승·공동 3위가 확정됩니다.</div>`;
    body.innerHTML = html;
  }
  function openReport() { renderReport(); $("reportModal").classList.add("open"); }

  function initHost() {
    mountSoundToggle();
    buildSetup();
    startHost();
    if (rounds.length) { renderBracket(); }
    $("homeBtn").addEventListener("click", () => { collectSettings(); location.href = "../../index.html"; });
    $("bracketHomeBtn").addEventListener("click", () => { if (seq) seq.cancel(); location.href = "../../index.html"; });
    $("participantsInput").addEventListener("input", syncParticipantCount);
    $("tournamentName").addEventListener("input", collectSettings);
    $("shuffleBtn").addEventListener("click", () => {
      const names = parseParticipants();
      for (let i = names.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [names[i], names[j]] = [names[j], names[i]];
      }
      $("participantsInput").value = names.join("\n");
      collectSettings(); syncParticipantCount();
      showToast("무작위 배정 완료");
      tone(880, 140, 0, 0.1);
    });
    $("sampleBtn").addEventListener("click", () => {
      $("participantsInput").value = ["김민준", "이서연", "박도윤", "최지아", "정하준", "강수아", "조은우", "윤채원"].join("\n");
      collectSettings(); syncParticipantCount();
    });
    $("makeBracketBtn").addEventListener("click", () => {
      collectSettings();
      const names = parseParticipants();
      if (isSolo() && names.length < 1) { showToast("연습할 학생 이름 1명을 입력해 주세요"); return; }
      if (!isSolo() && names.length < 2) { showToast("참가자를 2명 이상 입력해 주세요"); return; }
      makeBracket(names);
      renderBracket();
      showView("bracketView");
      tone(660, 160, 0, 0.1); tone(880, 200, 140, 0.1);
    });
    $("bracketSetupBtn").addEventListener("click", () => { buildSetup(); showView("setupView"); });
    $("startSeqBtn").addEventListener("click", () => { settings.startSeqOn = !settings.startSeqOn; save(); buildSetup(); });
    document.querySelectorAll("#startDelayRow [data-start-delay]").forEach((btn) => {
      btn.addEventListener("click", () => { settings.startDelay = Number(btn.dataset.startDelay); save(); buildSetup(); });
    });
    $("drawPoomsaeBtn").addEventListener("click", () => {
      const m = matchAt(selected);
      if (!m) return;
      const pool = settings.pool.slice();
      const drawn = [];
      for (let i = 0; i < Math.min(settings.poomsaeCount, pool.length); i++) {
        drawn.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      }
      m.poomsae = drawn;
      save(); renderBracket(); pushState();
      showToast("🥋 " + drawn.join(" · "));
      tone(1174, 180, 0, 0.11);
    });
    $("startMatchBtn").addEventListener("click", () => {
      const m = matchAt(selected);
      if (!m || !m.blue || (!isSolo() && !m.red)) { showToast("출전할 경기를 선택해 주세요"); return; }
      if (preparing) return;
      current = { r: selected.r, i: selected.i };
      if (isSolo()) soloScore = freshSoloScore();
      else if (!isParallel()) judgeScores = {};
      paused = false; syncPauseBtn();
      renderBoard();
      showView("boardView");
      if (settings.startSeqOn && seq) {
        preparing = true;
        pushState();
        showToast("준비…");
        seq.run({
          delay: settings.startDelay,
          appId: SOUND_APP_ID,
          soundDefaults: SOUND_DEFAULTS,
          startWhistle: true,
          onStart: () => { preparing = false; pushState(); showToast("경기 개시!"); }
        });
      } else {
        tone(880, 180, 0, 0.11);
        playSoundStartWhistle();
      }
    });
    $("boardBackBtn").addEventListener("click", () => { if (seq) seq.cancel(); preparing = false; renderBracket(); showView("bracketView"); });
    $("pauseBtn").addEventListener("click", () => { if (seq) seq.cancel(); preparing = false; paused = !paused; syncPauseBtn(); pushState(); });
    $("resetScoresBtn").addEventListener("click", () => {
      if (seq) seq.cancel(); preparing = false;
      if (isSolo()) soloScore = freshSoloScore();
      else if (isParallel()) { const m = matchAt(current); if (m) m.scoresBySlot = {}; }
      else judgeScores = {};
      renderBoard(); pushState(); showToast("점수를 초기화했습니다");
    });
    $("soloAgainBtn").addEventListener("click", () => { soloScore = freshSoloScore(); renderBoard(); showToast("새 연습을 시작합니다"); });
    $("reportBtn").addEventListener("click", openReport);
    $("winnerReportBtn").addEventListener("click", () => { $("winnerOverlay").classList.remove("open"); openReport(); });
    $("reportCloseBtn").addEventListener("click", () => $("reportModal").classList.remove("open"));
    const finalizeMatch = (forcedWinner) => {
      const m = matchAt(current);
      if (!m) return;
      const avg = averages();
      if (avg.blue == null || avg.red == null) { showToast("심판 점수가 아직 없습니다"); return; }
      m.blueScore = Math.round(avg.blue * 100) / 100;
      m.redScore = Math.round(avg.red * 100) / 100;
      const winner = forcedWinner || (avg.blue > avg.red ? m.blue : m.red);
      advance(current.r, current.i, winner, false);
      save();
      tone(880, 200, 0, 0.12); tone(1174, 260, 180, 0.12);
      playSoundEndWhistle();
      const champ = champion();
      selected = null;
      outer: for (let r = 0; r < rounds.length; r++) {
        for (let i = 0; i < rounds[r].length; i++) {
          const mm = rounds[r][i];
          if (mm.blue && mm.red && !mm.winner) { selected = { r, i }; break outer; }
        }
      }
      renderBracket();
      showView("bracketView");
      showToast(`승자: ${winner}`);
      if (champ) {
        $("winnerName").textContent = champ;
        $("winnerOverlay").classList.add("open");
        tone(880, 240, 0, 0.13); tone(1108, 240, 220, 0.13); tone(1318, 420, 440, 0.13);
      }
    };
    $("finishMatchBtn").addEventListener("click", () => {
      const m = matchAt(current);
      if (!m) return;
      if (isSolo()) {
        const total = Math.round(soloTotal() * 100) / 100;
        m.blueScore = total; m.winner = m.blue;
        soloHistory.push({ name: m.blue, score: total, poomsae: (m.poomsae || []).slice(), at: Date.now() });
        save(); renderBracket(); showView("bracketView");
        showToast(`기록 저장: ${m.blue} ${fmt2(total)}점`);
        tone(880, 200, 0, 0.12); tone(1174, 260, 180, 0.12);
        playSoundEndWhistle();
        return;
      }
      if (!allSubmitted()) { showToast(`아직 제출하지 않은 심판이 있습니다 (${submittedCount()}/${effectiveJudgeCount()})`); return; }
      const avg = averages();
      if (avg.blue == null || avg.red == null) { showToast("심판 점수가 아직 없습니다"); return; }
      if (Math.abs(avg.blue - avg.red) < 0.005) { $("tieModal").classList.add("open"); return; }
      finalizeMatch(null);
    });
    $("tieBlueBtn").addEventListener("click", () => { const m = matchAt(current); $("tieModal").classList.remove("open"); if (m) finalizeMatch(m.blue); });
    $("tieRedBtn").addEventListener("click", () => { const m = matchAt(current); $("tieModal").classList.remove("open"); if (m) finalizeMatch(m.red); });
    $("tieCancelBtn").addEventListener("click", () => $("tieModal").classList.remove("open"));
    $("tieRejudgeBtn").addEventListener("click", () => {
      $("tieModal").classList.remove("open");
      Object.values(currentScores()).forEach((js) => { if (js.blue) js.blue.submitted = false; if (js.red) js.red.submitted = false; });
      rejudgeSeq++;
      renderBoard(); pushState();
      showToast("심판 재채점: 제출 잠금을 해제했습니다");
    });
    const openQr = () => { drawQr(); renderSlotList(); $("qrModal").classList.add("open"); };
    $("qrBtn").addEventListener("click", openQr);
    $("boardQrBtn").addEventListener("click", openQr);
    $("qrCloseBtn").addEventListener("click", () => $("qrModal").classList.remove("open"));
    $("winnerCloseBtn").addEventListener("click", () => $("winnerOverlay").classList.remove("open"));
  }

  // ================= 모바일 심판 뷰 =================
  function initJoin() {
    $("viewportWrap").style.display = "none";
    $("joinView").style.display = "flex";
    const room = params.get("room") || "";
    let dev = null;
    let mySlot = null;
    let isMain = false;
    let hostMatch = null;
    let submitLocked = false;
    let matchKey = "";
    let lastRejudgeSeq = null;
    const freshSide = () => ({ accuracy: 4.0, expression: { speed: 1.5, harmony: 1.5, ki: 1.5 }, submitted: false, undoStack: [] });
    let score = { blue: freshSide(), red: freshSide() };

    const grid = $("joinGrid");
    for (let i = 1; i <= 10; i++) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = i + "번";
      b.addEventListener("click", () => {
        $("joinConfirmText").textContent = `${i}번 심판·코트로 입장할까요?\n이미 다른 심판이 있으면 교체됩니다.`;
        $("joinConfirm").style.display = "flex";
        $("joinConfirmOk").onclick = () => { $("joinConfirm").style.display = "none"; join(i); };
      });
      grid.appendChild(b);
    }
    $("joinConfirmCancel").addEventListener("click", () => { $("joinConfirm").style.display = "none"; });

    function join(slot) {
      if (!room) { $("joinMsg").textContent = "방 코드가 없습니다. QR을 다시 찍어 주세요."; return; }
      if (!window.LiveSync) { $("joinMsg").textContent = "연결 모듈을 불러오지 못했습니다."; return; }
      dev = LiveSync.createDevice("poomsae", room, {
        onHostState(state) {
          if (!state) return;
          // 10코트: 내 슬롯 번호 = 코트 번호, 그 코트 경기를 채점
          hostMatch = state.mode === "parallel" && mySlot
            ? (state.courts && state.courts[mySlot - 1]) || null
            : state.match || null;
          const key = hostMatch ? hostMatch.blue + "|" + hostMatch.red + "|" + (hostMatch.poomsae || []).join(",") : "";
          if (key !== matchKey) {
            matchKey = key;
            score = { blue: freshSide(), red: freshSide() };
            submitLocked = false;
            renderJoin();
          }
          if (typeof state.rejudgeSeq === "number") {
            if (lastRejudgeSeq !== null && state.rejudgeSeq !== lastRejudgeSeq && submitLocked) {
              submitLocked = false;
              score.blue.submitted = false; score.red.submitted = false;
              renderJoin(); sendScore();
            }
            lastRejudgeSeq = state.rejudgeSeq;
          }
          $("joinBlueName").textContent = hostMatch ? hostMatch.blue : "청 대기";
          $("joinRedName").textContent = hostMatch ? hostMatch.red : "홍 대기";
          $("joinPoomsae").textContent = hostMatch && hostMatch.poomsae && hostMatch.poomsae.length
            ? "🥋 지정 품새: " + hostMatch.poomsae.join(" · ") : "지정 품새 대기 중";
          $("joinLock").style.display = state.paused ? "flex" : "none";
          renderJoinNames();
        },
        onKicked(reason) {
          mySlot = null;
          $("joinPanel").style.display = "none";
          $("joinLock").style.display = "none";
          if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
          const reconnect = () => {
            $("joinSelect").style.display = "block";
            $("joinMsg").textContent = reason === "replaced"
              ? "다른 기기가 같은 심판 번호로 입장해 연결이 종료됐습니다."
              : "연결이 종료됐습니다. 다시 입장해 주세요.";
          };
          if (window.showDisconnect) window.showDisconnect(reason, reconnect);
          else reconnect();
        }
      });
      $("joinMsg").textContent = "연결 중…";
      dev.join(slot).then(() => {
        mySlot = slot;
        $("joinSelect").style.display = "none";
        $("joinPanel").style.display = "flex";
        $("joinJudge").textContent = slot + "번 심판";
        renderJoin();
        sendScore();
      }).catch(() => {
        $("joinMsg").textContent = "연결에 실패했습니다. 잠시 후 다시 시도해 주세요.";
      });
    }

    function sendScore() {
      if (!dev) return;
      const pack = (s) => ({ accuracy: Math.round(s.accuracy * 100) / 100, expression: { speed: s.expression.speed, harmony: s.expression.harmony, ki: s.expression.ki }, submitted: s.submitted });
      dev.send({ type: "poomsae-score", blue: pack(score.blue), red: pack(score.red) }).catch(() => {
        $("joinConn").textContent = "🔴 연결 끊김";
      });
    }
    function renderJoinNames() {
      document.querySelectorAll("[data-acc-name]").forEach((el) => {
        el.textContent = hostMatch ? hostMatch[el.dataset.accName] : (el.dataset.accName === "blue" ? "청" : "홍");
      });
    }
    function buildAccuracy() {
      const body = $("accuracyBody");
      body.innerHTML = "";
      ["blue", "red"].forEach((side) => {
        const card = document.createElement("div");
        card.className = "acc-card " + side;
        card.innerHTML = `<div class="acc-head"><span class="acc-name" data-acc-name="${side}">${side === "blue" ? "청" : "홍"}</span><span class="acc-score" id="accScore-${side}">4.00</span></div>`;
        const btns = document.createElement("div");
        btns.className = "acc-btns";
        const mk = (label, cls, fn) => {
          const b = document.createElement("button");
          b.type = "button"; b.className = "acc-btn " + cls; b.textContent = label;
          b.addEventListener("click", fn);
          return b;
        };
        btns.appendChild(mk("-0.1", "", () => deduct(side, 0.1)));
        btns.appendChild(mk("-0.3", "", () => deduct(side, 0.3)));
        btns.appendChild(mk("취소", "undo", () => undo(side)));
        card.appendChild(btns);
        body.appendChild(card);
      });
    }
    function deduct(side, amount) {
      const s = score[side];
      if (s.accuracy <= 0) return;
      s.undoStack.push(s.accuracy);
      s.accuracy = Math.max(0, Math.round((s.accuracy - amount) * 100) / 100);
      if (navigator.vibrate) navigator.vibrate(amount < 0.2 ? 40 : [90, 50, 90]);
      renderJoin(); sendScore();
    }
    function undo(side) {
      const s = score[side];
      if (!s.undoStack.length) return;
      s.accuracy = s.undoStack.pop();
      if (navigator.vibrate) navigator.vibrate(30);
      renderJoin(); sendScore();
    }
    const EXPR_ITEMS = [["speed", "속도와 힘"], ["harmony", "조화"], ["ki", "기의 표현"]];
    function buildExpression() {
      const body = $("expressionBody");
      body.innerHTML = "";
      ["blue", "red"].forEach((side) => {
        const card = document.createElement("div");
        card.className = "expr-card " + side;
        card.innerHTML = `<div class="expr-head"><span class="expr-name" data-acc-name="${side}">${side === "blue" ? "청" : "홍"}</span><span class="expr-total" id="exprTotal-${side}">4.50</span></div>`;
        EXPR_ITEMS.forEach(([keyName, label]) => {
          const row = document.createElement("div");
          row.className = "expr-row";
          row.innerHTML = `<span class="expr-label">${label}</span>`;
          const minus = document.createElement("button");
          minus.type = "button"; minus.className = "expr-btn"; minus.textContent = "−";
          minus.addEventListener("click", () => adjustExpr(side, keyName, -0.1));
          const val = document.createElement("span");
          val.className = "expr-val"; val.id = `expr-${side}-${keyName}`; val.textContent = "1.5";
          const plus = document.createElement("button");
          plus.type = "button"; plus.className = "expr-btn"; plus.textContent = "+";
          plus.addEventListener("click", () => adjustExpr(side, keyName, 0.1));
          row.appendChild(minus); row.appendChild(val); row.appendChild(plus);
          card.appendChild(row);
        });
        body.appendChild(card);
      });
      const submit = document.createElement("button");
      submit.type = "button"; submit.className = "submit-btn"; submit.id = "exprSubmitBtn";
      submit.textContent = "표현성 제출";
      submit.addEventListener("click", () => {
        score.blue.submitted = true; score.red.submitted = true;
        submitLocked = true;
        if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
        renderJoin(); sendScore();
      });
      body.appendChild(submit);
    }
    function adjustExpr(side, keyName, delta) {
      if (submitLocked) return;
      const ex = score[side].expression;
      ex[keyName] = Math.min(2.0, Math.max(0, Math.round((ex[keyName] + delta) * 10) / 10));
      if (navigator.vibrate) navigator.vibrate(25);
      renderJoin(); sendScore();
    }
    function renderJoin() {
      ["blue", "red"].forEach((side) => {
        const acc = $("accScore-" + side);
        if (acc) acc.textContent = fmt2(score[side].accuracy);
        const ex = score[side].expression;
        EXPR_ITEMS.forEach(([keyName]) => {
          const el = $(`expr-${side}-${keyName}`);
          if (el) el.textContent = ex[keyName].toFixed(1);
        });
        const total = $("exprTotal-" + side);
        if (total) total.textContent = fmt2(ex.speed + ex.harmony + ex.ki);
      });
      const submit = $("exprSubmitBtn");
      if (submit) {
        submit.disabled = submitLocked;
        submit.textContent = submitLocked ? "✓ 제출 완료 (다음 경기까지 잠금)" : "표현성 제출";
      }
      renderJoinNames();
    }
    buildAccuracy();
    buildExpression();

    $("tabAccuracy").addEventListener("click", () => {
      $("tabAccuracy").classList.add("selected"); $("tabExpression").classList.remove("selected");
      $("accuracyBody").style.display = "flex"; $("expressionBody").style.display = "none";
    });
    $("tabExpression").addEventListener("click", () => {
      $("tabExpression").classList.add("selected"); $("tabAccuracy").classList.remove("selected");
      $("expressionBody").style.display = "flex"; $("accuracyBody").style.display = "none";
    });

    // 메인심판 길게 누르기
    let pressTimer = null;
    const mainBtn = $("mainJudgeBtn");
    const pressStart = (e) => {
      e.preventDefault();
      pressTimer = setTimeout(() => {
        isMain = !isMain;
        mainBtn.classList.toggle("main-on", isMain);
        $("joinJudge").textContent = (isMain ? "★ " : "") + mySlot + "번 심판" + (isMain ? " (메인)" : "");
        $("joinJudge").classList.toggle("main", isMain);
        if (navigator.vibrate) navigator.vibrate([80, 40, 80]);
        if (dev) dev.send({ type: "main-judge", main: isMain }).catch(() => {});
      }, 700);
    };
    const pressEnd = () => { if (pressTimer) clearTimeout(pressTimer); pressTimer = null; };
    mainBtn.addEventListener("pointerdown", pressStart);
    mainBtn.addEventListener("pointerup", pressEnd);
    mainBtn.addEventListener("pointerleave", pressEnd);
    mainBtn.addEventListener("contextmenu", (e) => e.preventDefault());
    $("joinPauseBtn").addEventListener("click", () => {
      if (navigator.vibrate) navigator.vibrate(50);
      if (dev) dev.send({ type: "pause-request" }).catch(() => {});
    });
  }

  if (isJoin) initJoin();
  else initHost();
})();
