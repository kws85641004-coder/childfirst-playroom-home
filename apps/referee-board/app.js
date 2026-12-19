(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_referee_board_v1";
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const isJoin = params.get("join") === "1";

  function tone(freq, durMs, delayMs, vol, type) {
    if (!soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = tone._ctx || (tone._ctx = new AC());
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime + (delayMs || 0) / 1000;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(vol || 0.1, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }
  function speak(text) {
    if (!soundOn || !("speechSynthesis" in window)) return;
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ko-KR";
      utter.rate = 1.05;
      speechSynthesis.speak(utter);
    } catch (e) {}
  }

  // ================= 모바일 심판 뷰 =================
  if (isJoin) {
    $("viewportWrap").style.display = "none";
    const joinView = $("joinView");
    joinView.style.display = "flex";
    const room = params.get("room") || "";
    let mySlot = null;
    let myCourt = null;
    let mySeat = null;
    let pendingSlot = null;
    let pendingCourt = null;
    let pendingSeat = null;
    let hostState = null;
    let joinSlots = [];
    function courtCfg(n) {
      const st = hostState || {};
      return (st.courts && st.courts[n]) || { blueName: st.blueName || "청", redName: st.redName || "홍", judgeCount: st.judgeCount || 1, round: 1 };
    }
    function myJudgeCount() { return Math.min(5, Math.max(1, Number(courtCfg(myCourt).judgeCount) || 1)); }

    const grid = $("joinGrid");
    function buildJoinGrid(courtCount) {
      grid.innerHTML = "";
      for (let n = 1; n <= courtCount; n++) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "join-court-btn";
        btn.textContent = n + "경기장";
        btn.addEventListener("click", () => showSeatSelect(n));
        grid.appendChild(btn);
      }
    }
    buildJoinGrid(10);
    function refreshJoinState() {
      if (!window.LiveSync || !room) return Promise.resolve();
      return fetch(LiveSync.BASE + "/api/live/referee/" + encodeURIComponent(room) + "/state")
        .then((r) => r.json())
        .then((j) => {
          if (j && Array.isArray(j.slots)) joinSlots = j.slots;
          if (j && j.hostState) hostState = j.hostState;
          const cc = j && j.hostState && Number(j.hostState.courtCount);
          if (cc >= 1 && cc <= 10) buildJoinGrid(cc);
        })
        .catch(() => {});
    }
    refreshJoinState();
    function showSeatSelect(court) {
      refreshJoinState().then(() => {
        const cfg = courtCfg(court);
        const count = Math.min(5, Math.max(1, Number(cfg.judgeCount) || 1));
        $("joinGrid").style.display = "none";
        $("joinSeat").style.display = "flex";
        $("joinSeatTitle").textContent = court + "경기장 · 심판 " + count + "명 (과반 " + (Math.floor(count / 2) + 1) + "명 합의) — 심판석을 선택하세요";
        const sg = $("joinSeatGrid");
        sg.innerHTML = "";
        for (let seat = 1; seat <= count; seat++) {
          const slot = (court - 1) * 5 + seat;
          const occupied = joinSlots.some((x) => x.slot === slot && x.connected);
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "join-court-btn";
          btn.textContent = "심판 " + seat + (occupied ? " (사용 중)" : "");
          btn.addEventListener("click", () => {
            pendingCourt = court; pendingSeat = seat; pendingSlot = slot;
            $("joinConfirmText").textContent =
              court + "경기장 심판 " + seat + "석으로 입장할까요?" + (occupied ? "\n이미 다른 심판이 있으면 교체됩니다." : "");
            $("joinConfirm").style.display = "flex";
          });
          sg.appendChild(btn);
        }
      });
    }
    $("joinSeatBackBtn").addEventListener("click", () => {
      $("joinSeat").style.display = "none";
      $("joinGrid").style.display = "grid";
      refreshJoinState();
    });
    $("joinCancelBtn").addEventListener("click", () => {
      $("joinConfirm").style.display = "none";
      pendingSlot = null;
    });
    $("joinOkBtn").addEventListener("click", () => {
      $("joinConfirm").style.display = "none";
      if (pendingSlot) enterCourt(pendingSlot, pendingCourt, pendingSeat);
      pendingSlot = null; pendingCourt = null; pendingSeat = null;
    });

    const dev = (window.LiveSync && room)
      ? LiveSync.createDevice("referee", room, {
          onHostState(state) { hostState = state; syncJoinPanel(); },
          onKicked(reason) {
            mySlot = null; myCourt = null; mySeat = null;
            lastSent = null;
            $("joinPanel").style.display = "none";
            $("joinSeat").style.display = "none";
            if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
            const reconnect = () => {
              $("joinSelect").style.display = "block";
              $("joinGrid").style.display = "grid";
              $("joinMsg").textContent = "연결이 해제되었습니다. 경기장을 다시 선택해 주세요.";
              refreshJoinState();
            };
            if (window.showDisconnect) window.showDisconnect(reason, reconnect);
            else reconnect();
          }
        })
      : null;
    if (!dev) $("joinMsg").textContent = "QR 주소가 올바르지 않습니다. 전광판의 QR을 다시 찍어 주세요.";

    function enterCourt(slot, court, seat) {
      if (!dev) return;
      $("joinMsg").textContent = court + "경기장 연결 중…";
      dev.join(slot).then(() => {
        mySlot = slot; myCourt = court; mySeat = seat;
        $("joinMsg").textContent = "";
        $("joinSelect").style.display = "none";
        $("joinPanel").style.display = "flex";
        $("joinCourt").textContent = court + "경기장 · 심판 " + seat;
        $("joinConn").textContent = "🟢 연결됨";
        syncJoinPanel();
        if (navigator.vibrate) navigator.vibrate(60);
      }).catch(() => {
        $("joinMsg").textContent = "연결에 실패했습니다. 잠시 후 다시 눌러 주세요. (서버 첫 연결은 시간이 걸릴 수 있어요)";
      });
    }

    let lastSent = null; // 취소용 직전 내 입력
    function fmtJoin(sec) {
      sec = Math.max(0, Math.ceil(sec || 0));
      return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
    }
    function syncJoinPanel() {
      if (!mySlot) return;
      const st = hostState || {};
      const cfg = courtCfg(myCourt);
      const sc = (st.scores && st.scores[myCourt]) || { blue: 0, red: 0 };
      const pen = (st.penalties && st.penalties[myCourt]) || { blue: 0, red: 0 };
      $("joinBlueScore").textContent = sc.blue;
      $("joinRedScore").textContent = sc.red;
      $("joinBlueName").textContent = cfg.blueName || "청";
      $("joinRedName").textContent = cfg.redName || "홍";
      $("joinCourt").textContent = myCourt + "경기장 · 심판 " + mySeat + " · " + (cfg.round || 1) + "라운드";
      const vf = st.voteFeedback;
      $("joinVote").textContent = vf && vf.court === myCourt ? vf.text : "";
      $("joinBluePenalty").textContent = "감점 " + (pen.blue || 0);
      $("joinRedPenalty").textContent = "감점 " + (pen.red || 0);
      $("joinTimer").textContent = fmtJoin(st.remainSec);
      $("joinTimer").style.color = st.phase === "finished" ? "#ef4444" : st.phase === "running" && st.remainSec <= 10 ? "#ffd166" : "";
      $("bluePenaltyBtn").firstChild.textContent = (cfg.blueName || "청") + " 감점";
      $("redPenaltyBtn").firstChild.textContent = (cfg.redName || "홍") + " 감점";
      const rules = [];
      if (st.scoreRule) rules.push("득점 기준: " + st.scoreRule);
      if (st.penaltyRule) rules.push("감점 사유: " + st.penaltyRule);
      $("joinRules").textContent = rules.join(" · ");
      $("joinRules").style.display = rules.length ? "" : "none";
      // 타이머 조작은 호스트가 허용할 때만 노출
      $("joinTimerControls").style.display = st.allowRefTimer ? "flex" : "none";
      $("joinTimerToggleBtn").textContent = st.phase === "running" ? "⏸ 일시정지" : "▶ 개시";
      $("joinUndoBtn").disabled = !lastSent;
    }

    function showPopup(text) {
      const pop = $("joinPopup");
      pop.textContent = text;
      pop.classList.remove("show");
      void pop.offsetWidth;
      pop.classList.add("show");
    }

    function sendEvent(event, optimistic) {
      if (!dev || !mySlot) return;
      if (optimistic && myJudgeCount() <= 1 && hostState && hostState.scores && hostState.scores[myCourt]) {
        const sc = hostState.scores[myCourt];
        sc[event.side] = Math.max(0, (sc[event.side] || 0) + event.delta);
        if (event.penaltyFor) {
          hostState.penalties = hostState.penalties || {};
          const pen = hostState.penalties[myCourt] || (hostState.penalties[myCourt] = { blue: 0, red: 0 });
          pen[event.penaltyFor] = Math.max(0, (pen[event.penaltyFor] || 0) + (event.penaltyDelta || 0));
        }
        syncJoinPanel();
      }
      event.court = myCourt; event.seat = mySeat;
      dev.send(event).then(() => {
        $("joinConn").textContent = "🟢 연결됨";
      }).catch(() => {
        $("joinConn").textContent = "🔴 연결 끊김 — 다시 눌러 보세요";
      });
    }

    function score(side, delta, kind) {
      const event = { type: "score", side: side, delta: delta, kind: kind };
      lastSent = event;
      if (myJudgeCount() > 1) showPopup("투표");
      else if (kind === "spin-head" || kind === "spin-body") {
        showPopup("+" + delta);
        if (navigator.vibrate) navigator.vibrate([90, 50, 160]);
      } else if (navigator.vibrate) navigator.vibrate(45);
      sendEvent(event, true);
      syncJoinPanel();
    }
    function penalty(side, points) {
      // side 선수 감점 → 상대 +points, 감점 횟수 +1
      const other = side === "blue" ? "red" : "blue";
      const event = { type: "score", side: other, delta: points, kind: "penalty", penaltyFor: side, penaltyDelta: 1 };
      lastSent = event;
      showPopup(myJudgeCount() > 1 ? "투표" : "감점 +" + points);
      if (navigator.vibrate) navigator.vibrate(points > 1 ? [80, 50, 80, 50, 140] : [70, 50, 70]);
      sendEvent(event, true);
      syncJoinPanel();
    }
    $("joinUndoBtn").addEventListener("click", () => {
      if (!lastSent) return;
      const undo = { type: "score", side: lastSent.side, delta: -lastSent.delta, kind: "undo" };
      if (lastSent.penaltyFor) { undo.penaltyFor = lastSent.penaltyFor; undo.penaltyDelta = -(lastSent.penaltyDelta || 1); }
      lastSent = null;
      if (navigator.vibrate) navigator.vibrate(60);
      sendEvent(undo, true);
      syncJoinPanel();
    });

    // 탭 = 기본 점수, 가로 스와이프(40px+) = 회전 점수
    function bindHit(id, side, tapDelta, tapKind, spinDelta, spinKind) {
      const el = $(id);
      let startX = null;
      el.addEventListener("pointerdown", (e) => { startX = e.clientX; });
      el.addEventListener("pointerup", (e) => {
        if (startX === null) return;
        const dx = e.clientX - startX;
        startX = null;
        if (spinDelta && Math.abs(dx) >= 40) score(side, spinDelta, spinKind);
        else score(side, tapDelta, tapKind);
      });
      el.addEventListener("pointercancel", () => { startX = null; });
      el.addEventListener("contextmenu", (e) => e.preventDefault());
    }
    bindHit("blueHeadBtn", "blue", 3, "head", 6, "spin-head");
    bindHit("redHeadBtn", "red", 3, "head", 6, "spin-head");
    bindHit("blueBodyBtn", "blue", 2, "body", 4, "spin-body");
    bindHit("redBodyBtn", "red", 2, "body", 4, "spin-body");
    bindHit("blueFistBtn", "blue", 1, "fist", 0, null);
    bindHit("redFistBtn", "red", 1, "fist", 0, null);

    // 감점: 탭 상대 +1, 길게 누르면(600ms) 상대 +2
    function bindPenalty(id, side) {
      const el = $(id);
      let timer = null, fired = false;
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        fired = false;
        timer = setTimeout(() => { fired = true; penalty(side, 2); }, 600);
      });
      const up = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        if (!fired) penalty(side, 1);
        fired = false;
      };
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", () => { if (timer) clearTimeout(timer); timer = null; fired = true; });
      el.addEventListener("contextmenu", (e) => e.preventDefault());
    }
    bindPenalty("bluePenaltyBtn", "blue");
    bindPenalty("redPenaltyBtn", "red");

    // 심판 폰 타이머 조작 (호스트 허용 시에만 버튼 노출)
    $("joinTimerToggleBtn").addEventListener("click", () => {
      if (navigator.vibrate) navigator.vibrate(60);
      dev.send({ type: "timer", action: "toggle" }).catch(() => {
        $("joinConn").textContent = "🔴 연결 끊김 — 다시 눌러 보세요";
      });
    });
    $("joinTimerResetBtn").addEventListener("click", () => {
      if (navigator.vibrate) navigator.vibrate([50, 40, 50]);
      dev.send({ type: "timer", action: "reset" }).catch(() => {
        $("joinConn").textContent = "🔴 연결 끊김 — 다시 눌러 보세요";
      });
    });
    $("joinLeaveBtn").addEventListener("click", () => {
      if (dev) dev.leave();
      mySlot = null; myCourt = null; mySeat = null; lastSent = null;
      $("joinPanel").style.display = "none";
      $("joinSelect").style.display = "block";
      $("joinSeat").style.display = "none";
      $("joinGrid").style.display = "grid";
      $("joinMsg").textContent = "";
      refreshJoinState();
    });
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});
    return;
  }

  // ================= TV 전광판 (호스트) =================
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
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
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1800);
  }

  // ---- 상태 ----
  const settings = {
    roundSec: 90, voiceCount: false, courtCount: 10, allowRefTimer: false, startDelay: 1.5,
    blueName: "청", redName: "홍", judgeCount: 1, rounds: 1,
    scoreRule: "", penaltyRule: "", courts: {}
  };
  // 경기장별 개별 설정 {blueName, redName, judgeCount(1~5), round}
  function defaultCourt() {
    return { blueName: settings.blueName, redName: settings.redName,
      judgeCount: Math.min(5, Math.max(1, settings.judgeCount | 0 || 1)), round: Math.max(1, settings.rounds | 0 || 1) };
  }
  function courtOf(n) {
    if (!settings.courts[n]) settings.courts[n] = defaultCourt();
    return settings.courts[n];
  }
  function requiredVotes(n) { return Math.floor(courtOf(n).judgeCount / 2) + 1; }
  let scores = {};
  let penalties = {};
  for (let n = 1; n <= 10; n++) { scores[n] = { blue: 0, red: 0 }; penalties[n] = { blue: 0, red: 0 }; }
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    Object.keys(settings).forEach((k) => { if (s[k] !== undefined) settings[k] = s[k]; });
    if (s.scores) for (let n = 1; n <= 10; n++) {
      if (s.scores[n]) scores[n] = { blue: Math.max(0, s.scores[n].blue | 0), red: Math.max(0, s.scores[n].red | 0) };
      if (s.penalties && s.penalties[n]) penalties[n] = { blue: Math.max(0, s.penalties[n].blue | 0), red: Math.max(0, s.penalties[n].red | 0) };
    }
  } catch (e) {}
  settings.roundSec = Math.min(3600, Math.max(10, settings.roundSec | 0 || 90));
  settings.courtCount = Math.min(10, Math.max(1, settings.courtCount | 0 || 10));
  settings.judgeCount = Math.min(5, Math.max(1, settings.judgeCount | 0 || 1));
  if (!settings.courts || typeof settings.courts !== "object") settings.courts = {};
  for (let n = 1; n <= 10; n++) {
    const c = settings.courts[n] || {};
    settings.courts[n] = {
      blueName: typeof c.blueName === "string" && c.blueName ? c.blueName : settings.blueName,
      redName: typeof c.redName === "string" && c.redName ? c.redName : settings.redName,
      judgeCount: Math.min(5, Math.max(1, Number(c.judgeCount) | 0 || settings.judgeCount)),
      round: Math.min(99, Math.max(1, Number(c.round) | 0 || settings.rounds || 1))
    };
  }
  if ([0.5, 1, 1.5, 2, 2.5].indexOf(Number(settings.startDelay)) < 0) settings.startDelay = 1.5;
  else settings.startDelay = Number(settings.startDelay);


  // 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로.
  // 출발 휘슬은 기존에 없어 기본 꺼짐(켜면 시작 시퀀스가 재생한다).
  const SOUND_APP_ID = "referee-board";
  const SOUND_DEFAULTS = { readyVoice: true, startVoice: true, startWhistle: false, endWhistle: true, count8: Boolean(settings.voiceCount) };
  function soundGate(key) {
    if (window.SoundToggles && typeof SoundToggles.isEnabled === "function") {
      return SoundToggles.isEnabled(SOUND_APP_ID, key, SOUND_DEFAULTS);
    }
    return SOUND_DEFAULTS[key] !== false && soundOn;
  }
  function soundStored(key) {
    if (window.SoundToggles && typeof SoundToggles.get === "function") {
      const v = SoundToggles.get(SOUND_APP_ID, SOUND_DEFAULTS);
      if (v && typeof v[key] === "boolean") return v[key];
    }
    return null;
  }
  function soundSet(key, value) {
    if (window.SoundToggles && typeof SoundToggles.set === "function") SoundToggles.set(SOUND_APP_ID, key, value);
  }

  function mountSoundToggles() {
    if (window.SoundToggles && typeof SoundToggles.mount === "function") {
      SoundToggles.mount(SOUND_APP_ID, { timer: true, defaults: SOUND_DEFAULTS, container: document.getElementById("soundToggleMount") });
    }
  }
  mountSoundToggles();
  // 기존 숫자 음성 버튼과 count8 토글을 같은 값으로 유지한다.
  function count8On() { const v = soundStored("count8"); return v === null ? Boolean(settings.voiceCount) : v; }
  let phase = "idle"; // idle | running | paused | finished
  let seqPreparing = false; // 시작 시퀀스(준비 음성→대기) 진행 중
  const seq = window.StartSequence
    ? StartSequence.create({ soundOn: function () { return soundOn; } })
    : { run: function (o) { if (o && o.onStart) o.onStart(); return true; }, cancel: function () {}, isRunning: function () { return false; } };
  let remainSec = settings.roundSec;
  let endAt = 0;
  let tickTimer = null;
  let lastSpoken = null;
  let slots = [];
  for (let n = 1; n <= 50; n++) slots.push({ slot: n, connected: false });
  let voteFeedback = null; // {court, text, at}
  const pendingVotes = new Map(); // key -> {court, voters:Set, timer, event}
  function clearVotesForCourt(court) {
    pendingVotes.forEach((v, key) => { if (v.court === court) { clearTimeout(v.timer); pendingVotes.delete(key); } });
  }
  let serverOnline = false;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ ...settings, scores, penalties })); } catch (e) {}
  }
  function fmt(sec) {
    sec = Math.max(0, Math.ceil(sec));
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }

  // ---- 공용 동기화 호스트 ----
  let host = null;
  function pushState() {
    if (!host) return;
    host.setState({
      phase: phase,
      remainSec: Math.ceil(remainSec),
      scores: scores,
      penalties: penalties,
      allowRefTimer: Boolean(settings.allowRefTimer),
      blueName: settings.blueName, redName: settings.redName,
      judgeCount: settings.judgeCount, courts: settings.courts,
      voteFeedback: voteFeedback,
      scoreRule: settings.scoreRule, penaltyRule: settings.penaltyRule,
      courtCount: settings.courtCount
    });
  }
  if (window.LiveSync) {
    host = LiveSync.createHost("referee", {
      onEvent(slot, event) {
        if (!event) return;
        if (event.type === "timer") {
          if (!settings.allowRefTimer) return;
          if (event.action === "toggle") toggleTimer();
          else if (event.action === "reset") resetTimer();
          return;
        }
        if (event.type !== "score") return;
        if (event.side !== "blue" && event.side !== "red") return;
        const delta = Math.max(-6, Math.min(6, Math.round(Number(event.delta) || 0)));
        if (!delta) return;
        // 슬롯 = (경기장-1)*5 + 심판석(1~5). 경기장·심판석은 슬롯에서 확정(폰 신고값 무시)
        const court = Math.min(10, Math.max(1, Math.ceil(slot / 5)));
        const seat = ((slot - 1) % 5) + 1;
        if (seat > courtOf(court).judgeCount) return;
        handleVote(court, seat, {
          side: event.side, delta: delta, kind: String(event.kind || ""),
          penaltyFor: (event.penaltyFor === "blue" || event.penaltyFor === "red") ? event.penaltyFor : null,
          penaltyDelta: event.penaltyDelta === -1 ? -1 : 1
        });
      },
      onSlots(list) {
        if (Array.isArray(list) && list.length) slots = list;
        renderDots();
        renderSlotList();
      },
      onStatus(online) {
        serverOnline = online;
        renderServerStatus();
      }
    });
    host.ready.then(() => {
      serverOnline = true;
      renderServerStatus();
      drawQr();
      pushState();
    }).catch(() => renderServerStatus());
  }

  // 다수결 합의: 첫 입력 후 1초 안에 같은 판정이 과반이면 1회만 반영 (심판 1명은 즉시)
  function voteLabel(court, ev) {
    const cfg = courtOf(court);
    if (ev.penaltyFor) return (ev.penaltyFor === "blue" ? cfg.blueName : cfg.redName) + " 감점 → 상대 +" + ev.delta;
    if (ev.kind === "undo") return "취소 " + ev.delta;
    return (ev.side === "blue" ? cfg.blueName : cfg.redName) + " 득점 +" + ev.delta;
  }
  function applyVote(court, ev) {
    if (ev.penaltyFor && penalties[court]) {
      penalties[court][ev.penaltyFor] = Math.max(0, penalties[court][ev.penaltyFor] + ev.penaltyDelta);
    }
    applyScore(court, ev.side, ev.delta, true);
  }
  function handleVote(court, seat, ev) {
    const required = requiredVotes(court);
    const label = voteLabel(court, ev);
    if (required <= 1) {
      voteFeedback = { court: court, text: label + " · 반영됐어요", at: Date.now() };
      applyVote(court, ev); // applyScore가 pushState까지 수행
      return;
    }
    const key = [court, ev.side, ev.delta, ev.kind, ev.penaltyFor || "", ev.penaltyFor ? ev.penaltyDelta : ""].join("|");
    let v = pendingVotes.get(key);
    if (!v) {
      v = { court: court, voters: new Set(), event: ev, timer: null };
      v.timer = setTimeout(() => {
        pendingVotes.delete(key);
        voteFeedback = { court: court, text: label + " · 합의가 안 돼 반영되지 않았어요 (" + v.voters.size + "/" + required + "명)", at: Date.now() };
        pushState();
      }, 1000);
      pendingVotes.set(key, v);
    }
    if (v.voters.has(seat)) {
      voteFeedback = { court: court, text: label + " · 이미 접수된 투표예요 (" + v.voters.size + "/" + required + "명)", at: Date.now() };
      pushState();
      return;
    }
    v.voters.add(seat);
    if (v.voters.size >= required) {
      clearTimeout(v.timer);
      pendingVotes.delete(key);
      voteFeedback = { court: court, text: label + " · 심판 합의로 반영됐어요 (" + v.voters.size + "/" + required + "명)", at: Date.now() };
      applyVote(court, ev);
    } else {
      voteFeedback = { court: court, text: label + " 투표 접수 · " + v.voters.size + "/" + required + "명 · 첫 투표부터 1초 안에 같은 판정 합의가 필요해요", at: Date.now() };
      pushState();
    }
  }

  function drawQr() {
    if (!host || !host.room()) return;
    $("roomCode").textContent = "방 코드 " + host.room();
    if (window.drawQrToCanvas) {
      try { window.drawQrToCanvas($("qrCanvas"), host.joinUrl()); } catch (e) {}
    }
  }
  function renderServerStatus() {
    $("serverStatus").textContent = serverOnline
      ? "🟢 서버 연결됨 — 심판 폰으로 QR을 찍어 입장하세요"
      : "서버 연결 중… (무료 서버라 첫 연결은 30초쯤 걸릴 수 있어요)";
  }

  // ---- 전광판 렌더 ----
  const COLS = { 1: 1, 2: 2, 3: 3, 4: 2, 5: 3, 6: 3, 7: 4, 8: 4, 9: 5, 10: 5 };
  const SCORE_SIZE = { 1: 300, 2: 240, 3: 190, 4: 190, 5: 160, 6: 150, 7: 130, 8: 125, 9: 110, 10: 110 };
  const courtGrid = $("courtGrid");

  function renderBoard() {
    const n = settings.courtCount;
    courtGrid.style.gridTemplateColumns = `repeat(${COLS[n]}, minmax(0, 1fr))`;
    courtGrid.style.setProperty("--score-size", SCORE_SIZE[n] + "px");
    courtGrid.classList.toggle("compact", n >= 7);
    courtGrid.innerHTML = "";
    for (let i = 1; i <= n; i++) {
      const card = document.createElement("div");
      card.className = "court-card";
      card.id = "courtCard" + i;
      const cfg = courtOf(i);
      card.innerHTML =
        `<div class="court-head"><div class="court-name">${i}경기장</div>` +
        `<div class="court-meta">${cfg.round}라운드 · 심판 ${cfg.judgeCount}명</div>` +
        `<div class="court-dot" id="courtDot${i}">⚪ 0/${cfg.judgeCount}</div>` +
        `<button type="button" class="ctrl-btn court-set-btn" data-court-set="${i}">⚙ 설정</button></div>` +
        `<div class="court-score">` +
        `<div class="score-num blue" data-court="${i}" data-side="blue">${scores[i].blue}</div>` +
        `<div class="score-num red" data-court="${i}" data-side="red">${scores[i].red}</div>` +
        `</div>` +
        `<div class="court-names"><span class="blue-text"></span><span class="red-text"></span></div>`;
      card.querySelector(".blue-text").textContent = cfg.blueName;
      card.querySelector(".red-text").textContent = cfg.redName;
      card.querySelector("[data-court-set]").addEventListener("click", () => openCourtModal(i));
      courtGrid.appendChild(card);
    }
    courtGrid.querySelectorAll(".score-num").forEach((el) => {
      let pressTimer = null;
      const start = (e) => {
        e.preventDefault();
        pressTimer = setTimeout(() => openFix(Number(el.dataset.court), el.dataset.side), 600);
      };
      const cancel = () => { if (pressTimer) clearTimeout(pressTimer); pressTimer = null; };
      el.addEventListener("pointerdown", start);
      el.addEventListener("pointerup", cancel);
      el.addEventListener("pointerleave", cancel);
      el.addEventListener("pointercancel", cancel);
      el.addEventListener("contextmenu", (e) => e.preventDefault());
    });
    renderDots();
    $("roundLabel").textContent = settings.courtCount + "경기장";
  }
  function connectedJudges(court) {
    const cfg = courtOf(court);
    let n = 0;
    for (let seat = 1; seat <= cfg.judgeCount; seat++) {
      const s = slots.find((x) => x.slot === (court - 1) * 5 + seat);
      if (s && s.connected) n++;
    }
    return n;
  }
  function renderDots() {
    for (let i = 1; i <= settings.courtCount; i++) {
      const dot = $("courtDot" + i);
      if (!dot) continue;
      const n = connectedJudges(i), total = courtOf(i).judgeCount;
      dot.textContent = (n ? "🟢 " : "⚪ ") + n + "/" + total;
    }
  }
  function renderScores() {
    for (let i = 1; i <= settings.courtCount; i++) {
      const card = $("courtCard" + i);
      if (!card) continue;
      card.querySelector(".score-num.blue").textContent = scores[i].blue;
      card.querySelector(".score-num.red").textContent = scores[i].red;
    }
  }

  function applyScore(court, side, delta, flash) {
    if (!scores[court]) return;
    scores[court][side] = Math.max(0, scores[court][side] + delta);
    renderScores();
    save();
    pushState();
    if (flash) {
      const card = $("courtCard" + court);
      if (card) {
        const cls = side === "blue" ? "flash-blue" : "flash-red";
        card.classList.add(cls);
        setTimeout(() => card.classList.remove(cls), 450);
      }
      tone(delta > 0 ? 990 : 440, 110, 0, 0.09);
    }
  }

  // ---- 수동 보정 팝업 ----
  let fixCourt = null, fixSide = null;
  function openFix(court, side) {
    fixCourt = court; fixSide = side;
    $("fixTitle").textContent =
      `${court}경기장 ${side === "blue" ? courtOf(court).blueName : courtOf(court).redName} 점수 보정 (현재 ${scores[court][side]}점)`;
    $("fixModal").classList.add("open");
  }
  $("fixPlusBtn").addEventListener("click", () => { applyScore(fixCourt, fixSide, 1, true); openFix(fixCourt, fixSide); });
  $("fixMinusBtn").addEventListener("click", () => { applyScore(fixCourt, fixSide, -1, true); openFix(fixCourt, fixSide); });
  $("fixCloseBtn").addEventListener("click", () => $("fixModal").classList.remove("open"));

  // ---- 타이머 ----
  const hugeTimer = $("hugeTimer"), timerToggleBtn = $("timerToggleBtn");
  function renderTimer() {
    hugeTimer.textContent = fmt(remainSec);
    hugeTimer.classList.toggle("warn", phase === "running" && remainSec <= 10 && remainSec > 0);
    hugeTimer.classList.toggle("finished", phase === "finished");
    timerToggleBtn.disabled = seqPreparing;
    timerToggleBtn.textContent = seqPreparing ? "준비 중…" : phase === "running" ? "⏸ 일시정지" : phase === "paused" ? "▶ 계속" : "▶ 시작";
  }
  function cancelSequence() {
    if (seqPreparing || (seq.isRunning && seq.isRunning())) seq.cancel();
    if (seqPreparing) { seqPreparing = false; renderTimer(); }
  }
  function stopTick() { if (tickTimer) clearInterval(tickTimer); tickTimer = null; }
  let lastPushedSec = null;
  function tick() {
    remainSec = Math.max(0, (endAt - Date.now()) / 1000);
    const whole = Math.ceil(remainSec);
    if (whole !== lastPushedSec) { lastPushedSec = whole; pushState(); }
    if (count8On() && whole <= 10 && whole >= 1 && whole !== lastSpoken) {
      lastSpoken = whole;
      speak(String(whole));
    }
    if (remainSec <= 0) {
      stopTick();
      phase = "finished";
      remainSec = 0;
      if ("speechSynthesis" in window) speechSynthesis.cancel();
      try { if (soundGate("endWhistle")) { if (window.FxSound && soundOn) FxSound.longAlarm(); else { tone(220, 650, 0, 0.16, "square"); tone(220, 650, 750, 0.16, "square"); } } } catch (e) {}
      pushState();
    }
    renderTimer();
  }
  function startTimerNow(withTone) {
    if (phase === "finished" || remainSec <= 0) remainSec = settings.roundSec;
    phase = "running";
    lastSpoken = null;
    endAt = Date.now() + remainSec * 1000;
    stopTick();
    tickTimer = setInterval(tick, 100);
    if (withTone) tone(880, 140, 0, 0.1);
    renderTimer();
    pushState();
  }
  function toggleTimer() {
    if (seqPreparing) return; // 준비 단계 중 중복 시작(호스트·심판 폰) 무시
    if (phase === "running") {
      cancelSequence();
      phase = "paused";
      remainSec = Math.max(0, (endAt - Date.now()) / 1000);
      stopTick();
      renderTimer();
      pushState();
    } else if (phase === "paused") {
      startTimerNow(true); // 일시정지 후 계속은 시퀀스 없이 즉시 재개
    } else {
      // idle·finished(초기화 후 포함) 시작은 준비 음성→대기→삐 신호음 후 시작
      seqPreparing = true;
      renderTimer();
      const started = seq.run({
        delay: settings.startDelay,
        appId: SOUND_APP_ID,
        soundDefaults: SOUND_DEFAULTS,
        startWhistle: true,
        onPhase: function () { if (seqPreparing) renderTimer(); },
        onStart: function () {
          seqPreparing = false;
          startTimerNow(false); // 삐 신호음이 출발음이라 기존 시작음은 겹치지 않게 생략
        }
      });
      if (!started) { seqPreparing = false; renderTimer(); }
    }
  }
  timerToggleBtn.addEventListener("click", toggleTimer);
  function resetTimer() {
    cancelSequence();
    stopTick();
    phase = "idle";
    remainSec = settings.roundSec;
    lastSpoken = null;
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    renderTimer();
    pushState();
  }
  $("timerResetBtn").addEventListener("click", resetTimer);
  $("exitBtn").addEventListener("click", () => { cancelSequence(); location.href = "../../index.html"; });

  // ---- 세팅 모달 ----
  const settingsModal = $("settingsModal");
  $("settingsBtn").addEventListener("click", () => {
    cancelSequence();
    syncSettingsUI();
    drawQr();
    renderSlotList();
    renderServerStatus();
    settingsModal.classList.add("open");
  });
  $("settingsCloseBtn").addEventListener("click", () => settingsModal.classList.remove("open"));
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("selected", b === btn));
      $("tabMatch").style.display = btn.dataset.tab === "match" ? "flex" : "none";
      $("tabQr").style.display = btn.dataset.tab === "qr" ? "flex" : "none";
      $("tabRules").style.display = btn.dataset.tab === "rules" ? "flex" : "none";
      if (btn.dataset.tab === "qr") { drawQr(); renderSlotList(); }
    });
  });

  const courtCountRow = $("courtCountRow");
  for (let n = 1; n <= 10; n++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "option-btn";
    btn.textContent = n;
    btn.dataset.count = n;
    btn.addEventListener("click", () => {
      settings.courtCount = n;
      save(); renderBoard(); syncSettingsUI(); pushState();
    });
    courtCountRow.appendChild(btn);
  }

  const startDelayRow = $("startDelayRow");
  startDelayRow.querySelectorAll(".option-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      settings.startDelay = Number(btn.dataset.delay) || 1.0;
      save(); syncSettingsUI();
    });
  });

  function setRoundSec(v) {
    settings.roundSec = Math.min(3600, Math.max(10, Math.round(v) || 90));
    if (phase === "idle" || phase === "finished") {
      phase = "idle";
      remainSec = settings.roundSec;
      renderTimer();
    }
    save(); syncSettingsUI();
  }
  $("roundSecInput").addEventListener("change", (e) => setRoundSec(Number(e.target.value)));
  $("roundMinusBtn").addEventListener("click", () => setRoundSec(settings.roundSec - 10));
  $("roundPlusBtn").addEventListener("click", () => setRoundSec(settings.roundSec + 10));
  $("voiceToggleBtn").addEventListener("click", () => {
    settings.voiceCount = !count8On();
    soundSet("count8", settings.voiceCount);
    save(); syncSettingsUI();
  });
  $("allowRefTimerBtn").addEventListener("click", () => {
    settings.allowRefTimer = !settings.allowRefTimer;
    save(); syncSettingsUI(); pushState();
  });
  $("scoreResetBtn").addEventListener("click", () => {
    for (let n = 1; n <= 10; n++) { scores[n] = { blue: 0, red: 0 }; penalties[n] = { blue: 0, red: 0 }; }
    renderScores(); save(); pushState();
    showToast("모든 경기장 점수를 초기화했습니다");
  });

  function bindText(id, key, after) {
    $(id).addEventListener("input", (e) => {
      settings[key] = e.target.value;
      save();
      if (after) after();
      pushState();
    });
  }
  bindText("blueNameInput", "blueName", () => {
    for (let n = 1; n <= 10; n++) courtOf(n).blueName = settings.blueName;
    save(); renderBoard();
  });
  bindText("redNameInput", "redName", () => {
    for (let n = 1; n <= 10; n++) courtOf(n).redName = settings.redName;
    save(); renderBoard();
  });
  bindText("scoreRuleInput", "scoreRule");
  bindText("penaltyRuleInput", "penaltyRule");
  $("judgeCountInput").addEventListener("change", (e) => {
    settings.judgeCount = Math.min(5, Math.max(1, Number(e.target.value) | 0 || 1));
    for (let n = 1; n <= 10; n++) { courtOf(n).judgeCount = settings.judgeCount; clearVotesForCourt(n); }
    save(); syncSettingsUI(); renderBoard(); renderSlotList(); pushState();
  });
  $("roundsInput").addEventListener("change", (e) => {
    settings.rounds = Math.min(99, Math.max(1, Number(e.target.value) | 0 || 1));
    for (let n = 1; n <= 10; n++) courtOf(n).round = settings.rounds;
    save(); syncSettingsUI(); renderBoard(); pushState();
  });

  function syncSettingsUI() {
    const storedCount8 = soundStored("count8");
    if (storedCount8 !== null) settings.voiceCount = storedCount8;
    $("roundSecInput").value = settings.roundSec;
    courtCountRow.querySelectorAll(".option-btn").forEach((b) =>
      b.classList.toggle("selected", Number(b.dataset.count) === settings.courtCount));
    startDelayRow.querySelectorAll(".option-btn").forEach((b) =>
      b.classList.toggle("selected", Number(b.dataset.delay) === settings.startDelay));
    const vt = $("voiceToggleBtn");
    vt.textContent = settings.voiceCount ? "숫자 음성 켜짐" : "숫자 음성 꺼짐";
    vt.classList.toggle("selected", settings.voiceCount);
    const at = $("allowRefTimerBtn");
    at.textContent = settings.allowRefTimer ? "심판 폰 타이머 조작 허용" : "심판 폰 타이머 조작 금지";
    at.classList.toggle("selected", Boolean(settings.allowRefTimer));
    $("blueNameInput").value = settings.blueName;
    $("redNameInput").value = settings.redName;
    $("judgeCountInput").value = settings.judgeCount;
    $("roundsInput").value = settings.rounds;
    $("scoreRuleInput").value = settings.scoreRule;
    $("penaltyRuleInput").value = settings.penaltyRule;
  }

  // ---- QR 탭: 연결 현황 ----
  function renderSlotList() {
    const list = $("slotList");
    if (!list) return;
    list.innerHTML = "";
    for (let court = 1; court <= settings.courtCount; court++) {
      const total = courtOf(court).judgeCount;
      const n = connectedJudges(court);
      const row = document.createElement("div");
      row.className = "slot-row";
      row.innerHTML =
        `<div class="slot-name">${court}경기장</div>` +
        `<div class="slot-state${n ? " on" : ""}">${n ? "🟢" : "⚪"} ${n}/${total}</div>`;
      const kick = document.createElement("button");
      kick.type = "button";
      kick.className = "ctrl-btn slot-kick";
      kick.textContent = "해제";
      kick.disabled = !n;
      kick.addEventListener("click", () => {
        if (host) for (let seat = 1; seat <= 5; seat++) host.kick((court - 1) * 5 + seat);
        showToast(court + "경기장 심판을 해제했습니다");
      });
      row.appendChild(kick);
      list.appendChild(row);
    }
  }
  $("resetAllBtn").addEventListener("click", () => {
    if (host) host.reset();
    showToast("모든 심판 연결을 해제했습니다. QR을 다시 찍어 입장하세요");
  });

  // ---- 경기장별 개별 설정 모달 ----
  let courtModalCourt = null, courtModalJudges = 1;
  const courtJudgeRow = $("courtJudgeRow");
  for (let n = 1; n <= 5; n++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "option-btn";
    btn.textContent = n + "명";
    btn.dataset.judges = n;
    btn.addEventListener("click", () => { courtModalJudges = n; syncCourtModal(); });
    courtJudgeRow.appendChild(btn);
  }
  function syncCourtModal() {
    courtJudgeRow.querySelectorAll(".option-btn").forEach((b) =>
      b.classList.toggle("selected", Number(b.dataset.judges) === courtModalJudges));
    $("courtModalNote").textContent = courtModalJudges <= 1
      ? "심판 1명은 입력 즉시 반영돼요."
      : "심판 " + courtModalJudges + "명 · 첫 입력 후 1초 안에 같은 판정이 " + (Math.floor(courtModalJudges / 2) + 1) + "명 이상이면 1회 반영돼요.";
  }
  function openCourtModal(court) {
    courtModalCourt = court;
    const cfg = courtOf(court);
    courtModalJudges = cfg.judgeCount;
    $("courtModalTitle").textContent = court + "경기장 설정";
    $("courtBlueInput").value = cfg.blueName;
    $("courtRedInput").value = cfg.redName;
    $("courtRoundInput").value = cfg.round;
    syncCourtModal();
    $("courtModal").classList.add("open");
  }
  $("courtCloseBtn").addEventListener("click", () => $("courtModal").classList.remove("open"));
  $("courtSaveBtn").addEventListener("click", () => {
    if (!courtModalCourt) return;
    const cfg = courtOf(courtModalCourt);
    cfg.blueName = $("courtBlueInput").value.trim() || "청";
    cfg.redName = $("courtRedInput").value.trim() || "홍";
    cfg.round = Math.min(99, Math.max(1, Number($("courtRoundInput").value) | 0 || 1));
    cfg.judgeCount = courtModalJudges;
    clearVotesForCourt(courtModalCourt);
    save(); renderBoard(); renderSlotList(); pushState();
    $("courtModal").classList.remove("open");
    showToast(courtModalCourt + "경기장 설정을 저장했습니다 (심판 " + cfg.judgeCount + "명 · " + cfg.round + "라운드)");
  });

  // ---- 감점 사유 가이드 ----
  $("penaltyGuideBtn").addEventListener("click", () => $("penaltyModal").classList.add("open"));
  $("penaltyCloseBtn").addEventListener("click", () => $("penaltyModal").classList.remove("open"));

  renderBoard();
  renderTimer();
  syncSettingsUI();
  renderSlotList();
  renderServerStatus();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});
})();
