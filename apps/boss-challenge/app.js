(function () {
  "use strict";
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
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1800);
  }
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
  const sfx = {
    hit: () => { tone(160, 140, 0, 0.16, "triangle"); tone(72, 220, 0, 0.22, "sine"); tone(48, 300, 30, 0.18, "sine"); },
    crit: () => { tone(880, 160, 0, 0.12); tone(1318, 220, 90, 0.12); tone(60, 320, 0, 0.26, "sine"); },
    super: () => { tone(880, 160, 0, 0.13); tone(1174, 160, 90, 0.13); tone(1760, 320, 180, 0.14); tone(45, 450, 0, 0.3, "sine"); },
    shield: () => tone(720, 180, 0, 0.1, "square"),
    combo: () => { tone(659, 150, 0, 0.13); tone(988, 150, 110, 0.13); tone(1318, 300, 220, 0.14); },
    warn: () => { tone(196, 320, 0, 0.2, "square"); tone(196, 320, 380, 0.2, "square"); tone(147, 600, 760, 0.22, "square"); },
    fanfare: () => [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, 340, i * 170, 0.13)),
    fail: () => { tone(392, 300, 0, 0.11); tone(330, 300, 260, 0.11); tone(262, 520, 520, 0.11); }
  };
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});

  const BOSSES = [
    { name: "화염 골렘", emoji: "🔥", key: "fire" },
    { name: "얼음 예티 거인", emoji: "❄️", key: "ice" },
    { name: "천둥 도깨비", emoji: "⚡", key: "thunder" },
    { name: "어둠의 드래곤 마왕", emoji: "🐲", key: "dark" }
  ];
  function bossImg(boss, kind) {
    const set = window.BossImages && window.BossImages[boss.key];
    return set ? set[kind] : "";
  }
  const DEFAULT_CAL = { sensitivity: 12, multiplier: 1.0, cooldownMs: 300 };
  const KEY = "ifirst_boss_challenge_v1";
  const settings = {
    bossIdx: 0, maxHp: 3000, timeSec: 120, mode: "normal",
    cutline: 120, crit1: 150, crit2: 200, teamCount: 4, startDelay: 1.5, calibrations: {}
  };
  for (let i = 1; i <= 10; i++) settings.calibrations[i] = { ...DEFAULT_CAL };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Number.isInteger(s.bossIdx) && BOSSES[s.bossIdx]) settings.bossIdx = s.bossIdx;
    if (s.maxHp > 0) settings.maxHp = s.maxHp;
    if (s.timeSec > 0) settings.timeSec = s.timeSec;
    if (s.mode === "hard" || s.mode === "normal") settings.mode = s.mode;
    if (Number.isFinite(s.cutline)) settings.cutline = s.cutline;
    if (s.crit1 > 0) settings.crit1 = s.crit1;
    if (s.crit2 > 0) settings.crit2 = s.crit2;
    if (s.teamCount >= 1 && s.teamCount <= 10) settings.teamCount = s.teamCount;
    if ([0.5, 1, 1.5, 2, 2.5].includes(Number(s.startDelay))) settings.startDelay = Number(s.startDelay);
    if (s.calibrations) for (let i = 1; i <= 10; i++) {
      const c = s.calibrations[i];
      if (c) settings.calibrations[i] = {
        sensitivity: Number(c.sensitivity) > 0 ? Number(c.sensitivity) : DEFAULT_CAL.sensitivity,
        multiplier: Number(c.multiplier) > 0 ? Number(c.multiplier) : DEFAULT_CAL.multiplier,
        cooldownMs: Number.isFinite(Number(c.cooldownMs)) ? Number(c.cooldownMs) : DEFAULT_CAL.cooldownMs
      };
    }
  } catch (e) {}
  function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {} }

  const params = new URLSearchParams(location.search);
  const isDevice = params.get("join") === "1";

  // ================= 모바일 센서 뷰 =================
  if (isDevice) {
    viewportWrap.style.display = "none";
    const deviceView = $("deviceView");
    deviceView.style.display = "flex";
    const room = params.get("room") || "";
    let mySlot = 0;
    let phase = "idle";
    let myCal = { ...DEFAULT_CAL };
    let myHits = 0, myBest = 0;
    let lastSendAt = 0, peak = 0, peakTimer = null;

    const grid = $("deviceTeamGrid");
    for (let i = 1; i <= 10; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "device-team-btn";
      btn.textContent = i + "팀";
      btn.addEventListener("click", () => joinTeam(i));
      grid.appendChild(btn);
    }
    function setMsg(msg) { $("deviceMsg").textContent = msg || ""; }
    function syncDeviceStatus() {
      const el = $("deviceStatus");
      if (phase === "running") el.textContent = "⚔️ 전투 중! 힘차게 쳐 주세요";
      else if (phase === "paused") el.textContent = "⏸ 일시정지 중이에요";
      else if (phase === "finished") el.textContent = "🏁 종료! 수고했어요 (측정 잠금)";
      else el.textContent = "대기 중… TV에서 시작하면 측정해요";
    }
    const dev = (window.SharedSensor && room) ? SharedSensor.createDevice("boss", room, {
      onHostState(state) {
        if (!state) return;
        if (state.phase) phase = state.phase;
        if (state.calibrations && mySlot && state.calibrations[mySlot]) {
          myCal = { ...DEFAULT_CAL, ...state.calibrations[mySlot] };
        }
        syncDeviceStatus();
      },
      onKicked(reason) {
        mySlot = 0;
        $("devicePlay").style.display = "none";
        $("lockOverlay").style.display = "none";
        const reconnect = () => {
          $("devicePick").style.display = "flex";
          setMsg(reason === "replaced" ? "다른 기기가 교체 입장했어요. 팀을 다시 골라 주세요." : "연결이 해제됐어요. 팀을 다시 골라 주세요.");
        };
        if (window.showDisconnect) window.showDisconnect(reason, reconnect);
        else reconnect();
      }
    }) : null;
    if (!dev) setMsg("방 정보가 없어요. TV 화면의 QR을 다시 스캔해 주세요.");

    function joinTeam(slot) {
      if (!dev) return;
      SharedSensor.joinConfirm(slot+"팀으로 입장할까요?\n이미 사용 중인 팀이면 기존 기기가 나가고 교체 입장됩니다.",()=>{ setMsg("입장 중… (서버 첫 연결은 조금 걸릴 수 있어요)"); Promise.resolve(dev.join(slot)).then(() => {
        mySlot = slot;
        myHits = 0; myBest = 0;
        $("deviceHits").textContent = "0";
        $("deviceBest").textContent = "0";
        $("deviceTeamBig").textContent = slot + "팀";
        $("devicePick").style.display = "none";
        $("devicePlay").style.display = "flex";
        setMsg("");
        syncDeviceStatus();
        if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") {
          $("motionPermBtn").style.display = "";
        }
      }).catch(() => setMsg("입장에 실패했어요. 잠시 뒤 다시 눌러 주세요.")); });
    }
    $("motionPermBtn").addEventListener("click", () => {
      DeviceMotionEvent.requestPermission().then((r) => {
        if (r === "granted") $("motionPermBtn").style.display = "none";
        else setMsg("센서 권한이 거부됐어요. 브라우저 설정에서 허용해 주세요.");
      }).catch(() => {});
    });

    function flushPeak() {
      const p = peak;
      peak = 0;
      if (peakTimer) { clearTimeout(peakTimer); peakTimer = null; }
      if (!dev || !mySlot || phase !== "running") return;
      if (p < myCal.sensitivity) return;
      const now = Date.now();
      if (now - lastSendAt < myCal.cooldownMs) return;
      lastSendAt = now;
      const power = Math.min(300, Math.round(p * 10 * myCal.multiplier));
      dev.send({ type: "hit", power });
      myHits++;
      if (power > myBest) myBest = power;
      $("deviceHits").textContent = String(myHits);
      $("deviceBest").textContent = String(myBest);
      if (navigator.vibrate) navigator.vibrate(40);
    }
    addEventListener("devicemotion", (e) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const mag = Math.abs(Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z) - 9.8);
      if (mag > peak) peak = mag;
      if (peak >= myCal.sensitivity) {
        if (mag < myCal.sensitivity * 0.6) flushPeak();
        else if (!peakTimer) peakTimer = setTimeout(flushPeak, 280);
      }
    });

    // 터치 잠금: 2초 길게 눌러 해제
    let lockHoldTimer = null;
    $("lockBtn").addEventListener("click", () => {
      $("lockOverlay").style.display = "flex";
      $("lockSub").textContent = "해제하려면 3초간 길게 누르세요";
    });
    const overlay = $("lockOverlay");
    overlay.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      $("lockSub").textContent = "누르는 중… 그대로 유지하세요";
      lockHoldTimer = setTimeout(() => {
        overlay.style.display = "none";
        lockHoldTimer = null;
      }, 3000);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => overlay.addEventListener(ev, () => {
      if (lockHoldTimer) { clearTimeout(lockHoldTimer); lockHoldTimer = null; }
      if (overlay.style.display !== "none") $("lockSub").textContent = "해제하려면 3초간 길게 누르세요";
    }));
    return;
  }

  // ================= TV 호스트 =================
  let phase = "idle"; // idle | running | paused | finished
  let hp = settings.maxHp;
  let lowTransformed = false;
  let remainSec = settings.timeSec;
  let elapsedSec = 0;
  let totalHits = 0;
  let stats = {};
  let slots = Array.from({ length: 10 }, (_, i) => ({ slot: i + 1, connected: false }));
  let serverOnline = false;
  let tickTimer = null, lastTickAt = 0;
  let recentHits = []; // {slot, at}
  let hitComboCount = 0, hitComboTimer = null;
  let lastComboAt = 0;
  let calTarget = 0; // 0 = 전체
  let startPending = false; // 준비 시퀀스 진행 중 (phase는 idle 유지 → 타격·응원 차단)
  const seq = window.StartSequence
    ? StartSequence.create({ soundOn: function () { return soundOn; } })
    : { run: function (o) { if (o && o.onStart) o.onStart(); return true; }, cancel: function () {} };
  function cancelStartSequence() {
    seq.cancel();
    if (startPending) { startPending = false; renderBattle(); }
  }

  function freshStats() {
    stats = {};
    for (let i = 1; i <= 10; i++) stats[i] = { hits: 0, totalDamage: 0, bestPower: 0, bestCrit: 0 };
  }
  freshStats();

  const host = window.SharedSensor ? SharedSensor.createHost("boss", {
    onEvent(slot, event) {
      if (event && event.type === "hit" && Number.isFinite(event.power)) applyHit(slot, event.power);
    },
    onSlots(next) {
      if (Array.isArray(next) && next.length) slots = next;
      renderTeamDots();
      renderSlotGrid();
    },
    onStatus(online) {
      serverOnline = Boolean(online);
      renderServerStatus();
    },
    onRoomChange(room, joinUrl) {
      $("roomCode").textContent = "방 코드 " + (room || "----");
      if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), joinUrl);
    }
  }) : null;

  function hostState() {
    return { phase, calibrations: settings.calibrations };
  }
  function pushState() { if (host) host.setState(hostState()); }
  if (host) {
    host.ready.then(() => {
      renderServerStatus();
      const url = host.joinUrl();
      $("roomCode").textContent = "방 코드 " + (host.room() || "----");
      if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), url);
      pushState();
    }).catch(() => {
      $("serverStatus").textContent = "서버 연결 실패 — 인터넷을 확인하고 새로고침해 주세요. (무료 서버 첫 연결은 30초쯤 걸릴 수 있어요)";
    });
  } else {
    $("serverStatus").textContent = "동기화 모듈을 불러오지 못했어요. 새로고침해 주세요.";
  }
  function renderServerStatus() {
    const el = $("serverStatus");
    if (serverOnline) {
      el.textContent = "🟢 서버 연결됨";
      el.classList.add("online");
    } else {
      el.textContent = "서버 연결 중… (무료 서버라 첫 연결은 30초쯤 걸릴 수 있어요)";
      el.classList.remove("online");
    }
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }
  function renderBattle() {
    const boss = BOSSES[settings.bossIdx];
    const ratioNow = settings.maxHp > 0 ? Math.max(0, hp / settings.maxHp) : 0;
    const isLow = hp > 0 && ratioNow <= 0.3;
    const imgEl = $("bossEmoji");
    const wantSrc = bossImg(boss, isLow ? "low" : "normal");
    if (wantSrc && imgEl.getAttribute("src") !== wantSrc) imgEl.src = wantSrc;
    imgEl.alt = boss.name;
    const bgSrc = bossImg(boss, "bg");
    if (bgSrc && stage.dataset.bossBg !== boss.key) {
      stage.dataset.bossBg = boss.key;
      stage.style.backgroundImage = "linear-gradient(rgba(5,8,14,.42),rgba(5,8,14,.55)),url(" + bgSrc + ")";
    }
    if (isLow && !lowTransformed) {
      lowTransformed = true;
      if (phase === "running" || phase === "paused") {
        const area = $("bossArea");
        area.classList.remove("low-transform"); void area.offsetWidth; area.classList.add("low-transform");
        shakeBoss();
        sfx.warn();
        showToast("⚠️ 보스가 폭주했어요!");
      }
    } else if (!isLow) {
      lowTransformed = false;
    }
    $("hpBossName").textContent = boss.name + (settings.mode === "hard" ? " 🛡️" : "");
    $("hpText").textContent = Math.max(0, Math.ceil(hp)) + " / " + settings.maxHp;
    const ratio = settings.maxHp > 0 ? Math.max(0, hp / settings.maxHp) : 0;
    const fill = $("hpFill");
    fill.style.width = (ratio * 100).toFixed(1) + "%";
    fill.classList.toggle("low", ratio <= 0.2);
    const timeBox = $("timeBox");
    timeBox.textContent = fmtTime(remainSec);
    timeBox.classList.toggle("urgent", phase === "running" && remainSec <= 10);
    $("bossArea").classList.toggle("low", isLow);
    const ring = $("bossRing");
    ring.classList.toggle("shield", settings.mode === "hard" && hp > 0);
    ring.classList.toggle("rage", hp > 0 && ratio <= 0.5 && ratio > 0.2);
    ring.classList.toggle("final", hp > 0 && ratio <= 0.2);
    $("bossState").textContent =
      hp <= 0 ? "💥 보스를 쓰러뜨렸어요!" :
      ratio <= 0.2 ? "🔥 마지막 일격 찬스!" :
      ratio <= 0.3 ? "⚠️ 보스가 폭주했어요!" :
      ratio <= 0.5 ? "😡 보스가 분노했어요!" :
      settings.mode === "hard" ? "🛡️ 방어막! 커트라인 " + settings.cutline + " 이상만 관통" : "";
    const startBtn = $("startBtn");
    startBtn.textContent = startPending ? "준비 중…" :
      phase === "running" ? "⏸ 일시정지" :
      phase === "paused" ? "▶ 계속" :
      phase === "finished" ? "▶ 다시 시작" : "▶ 시작";
    startBtn.disabled = startPending;
  }
  function renderTeamDots() {
    const wrap = $("teamDots");
    wrap.innerHTML = "";
    for (let i = 1; i <= settings.teamCount; i++) {
      const s = slots.find((x) => x.slot === i);
      const chip = document.createElement("div");
      chip.className = "team-dot" + (s && s.connected ? " on" : "");
      chip.innerHTML = '<span class="dot"></span>' + i + "팀";
      wrap.appendChild(chip);
    }
  }
  function popup(text, cls, badge) {
    const layer = $("popupLayer");
    const el = document.createElement("div");
    el.className = "dmg-popup" + (cls ? " " + cls : "");
    if (badge) {
      const b = document.createElement("span"); b.className = "crit-badge"; b.textContent = badge;
      const n = document.createElement("span"); n.textContent = text;
      el.appendChild(b); el.appendChild(n);
    } else el.textContent = text;
    const zone = Math.random();
    let x, y, dx;
    if (zone < 0.4) { x = 11 + Math.random() * 13; y = 26 + Math.random() * 42; dx = -(35 + Math.random() * 45); }
    else if (zone < 0.8) { x = 76 + Math.random() * 13; y = 26 + Math.random() * 42; dx = 35 + Math.random() * 45; }
    else { x = 34 + Math.random() * 32; y = 7 + Math.random() * 9; dx = (Math.random() - 0.5) * 120; }
    el.style.left = x + "%";
    el.style.top = y + "%";
    el.style.setProperty("--dx", dx + "px");
    el.style.setProperty("--rot", ((Math.random() - 0.5) * 14).toFixed(1) + "deg");
    layer.appendChild(el);
    setTimeout(() => el.remove(), 1050);
    while (layer.children.length > 10) layer.firstChild.remove();
    return { x, y };
  }
  function spawnParticles(xPct, yPct, tier) {
    const layer = $("particleLayer");
    const count = tier === "crit" ? 30 : tier === "strong" ? 17 : 9;
    const colors = tier === "crit" ? ["#fde68a", "#fb923c", "#ef4444", "#fff7ed"]
      : tier === "strong" ? ["#fde68a", "#fbbf24", "#fb923c"] : ["#ffffff", "#e2e8f0", "#fde68a"];
    for (let i = 0; i < count; i++) {
      const p = document.createElement("span");
      p.className = "spark" + (tier === "crit" && i % 3 === 0 ? " bolt" : "");
      const ang = Math.random() * Math.PI * 2;
      const dist = (tier === "crit" ? 150 : tier === "strong" ? 110 : 75) * (0.45 + Math.random() * 0.75);
      p.style.left = xPct + "%"; p.style.top = yPct + "%";
      p.style.background = colors[i % colors.length];
      p.style.setProperty("--px", Math.cos(ang) * dist + "px");
      p.style.setProperty("--py", (Math.sin(ang) * dist - 45) + "px");
      p.style.setProperty("--pr", (Math.random() * 360).toFixed(0) + "deg");
      const size = tier === "crit" ? 9 + Math.random() * 9 : 6 + Math.random() * 7;
      p.style.width = size + "px"; p.style.height = (size * (p.classList.contains("bolt") ? 2.6 : 1)) + "px";
      layer.appendChild(p);
      setTimeout(() => p.remove(), 760);
    }
    while (layer.children.length > 140) layer.firstChild.remove();
  }
  function hitFx(tier) {
    const area = $("bossArea");
    // 타격 지점: 보스 몸통 주변(얼굴 정중앙 회피)
    const side = Math.random() < 0.5 ? -1 : 1;
    const hx = 50 + side * (13 + Math.random() * 17);
    const hy = 34 + Math.random() * 36;
    const ring = document.createElement("div");
    ring.className = "impact-ring tier-" + tier;
    ring.style.left = hx + "%"; ring.style.top = hy + "%";
    area.appendChild(ring); setTimeout(() => ring.remove(), 520);
    const slash = document.createElement("div");
    slash.className = "slash tier-" + tier;
    slash.style.left = hx + "%"; slash.style.top = hy + "%";
    slash.style.setProperty("--sr", ((Math.random() - 0.5) * 90).toFixed(0) + "deg");
    area.appendChild(slash); setTimeout(() => slash.remove(), 420);
    spawnParticles(hx, hy, tier);
    area.classList.remove("hit-shake", "hit-shake-hard");
    void area.offsetWidth;
    area.classList.add(tier === "normal" ? "hit-shake" : "hit-shake-hard");
  }
  function bumpCombo() {
    hitComboCount++;
    const el = $("hitCombo");
    if (hitComboCount >= 2) {
      el.textContent = hitComboCount + " HIT!";
      el.classList.add("show");
      el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop");
    }
    clearTimeout(hitComboTimer);
    hitComboTimer = setTimeout(resetCombo, 2000);
  }
  function resetCombo() {
    hitComboCount = 0;
    clearTimeout(hitComboTimer); hitComboTimer = null;
    const el = $("hitCombo");
    el.classList.remove("show", "pop"); el.textContent = "";
  }
  function shakeBoss(tier) {
    const el = $("bossEmoji");
    el.classList.remove("shake", "hit-normal", "hit-strong", "hit-crit");
    void el.offsetWidth;
    el.classList.add(tier === "crit" ? "hit-crit" : tier === "strong" ? "hit-strong" : "hit-normal");
  }
  function dealDamage(amount) {
    hp = Math.max(0, hp - amount);
    if (hp <= 0 && phase === "running") finish(true);
  }
  function checkCombo(slot) {
    const now = Date.now();
    recentHits = recentHits.filter((h) => now - h.at <= 1000);
    recentHits.push({ slot, at: now });
    const teams = new Set(recentHits.map((h) => h.slot));
    if (teams.size >= 2 && now - lastComboAt >= 2000 && phase === "running") {
      lastComboAt = now;
      const bonus = teams.size * 20;
      const banner = $("comboBanner");
      banner.textContent = "🔥 합동 필살기! +" + bonus;
      banner.classList.remove("show");
      void banner.offsetWidth;
      banner.classList.add("show");
      popup("+" + bonus, "super", "🔥 합동 필살기");
      sfx.combo();
      dealDamage(bonus);
    }
  }
  function applyHit(slot, power) {
    if (startPending || phase !== "running" || hp <= 0) return;
    power = Math.max(0, Math.round(power));
    totalHits++;
    const st = stats[slot];
    if (st) {
      st.hits++;
      if (power > st.bestPower) st.bestPower = power;
    }
    if (settings.mode === "hard" && power < settings.cutline) {
      popup("🛡️ 0", "blocked");
      sfx.shield();
      renderBattle();
      return;
    }
    let mult = 1, cls = "", tier = "normal", badge = "";
    if (power >= settings.crit2) {
      mult = settings.mode === "hard" ? 3.0 : 2.0;
      cls = "super"; tier = "crit";
      badge = settings.mode === "hard" ? "MEGA CRITICAL!" : "CRITICAL!";
    } else if (power >= settings.crit1) {
      mult = 1.5;
      cls = "crit"; tier = "strong";
    }
    const damage = Math.round(power * mult);
    if (st) {
      st.totalDamage += damage;
      if (mult > 1 && damage > st.bestCrit) st.bestCrit = damage;
    }
    popup("-" + damage, cls, badge);
    shakeBoss(tier); hitFx(tier); bumpCombo();
    if (cls === "super") sfx.super();
    else if (cls === "crit") sfx.crit();
    else sfx.hit();
    dealDamage(damage);
    if (phase === "running") checkCombo(slot);
    renderBattle();
  }

  let resultGen = 0;
  function resetBattle() {
    resultGen++;
    cancelStartSequence();
    phase = "idle";
    hp = settings.maxHp;
    remainSec = settings.timeSec;
    elapsedSec = 0;
    totalHits = 0;
    recentHits = [];
    lastComboAt = 0;
    resetCombo();
    freshStats();
    stopTick();
    renderBattle();
    pushState();
  }
  function startTick() {
    stopTick();
    lastTickAt = Date.now();
    tickTimer = setInterval(() => {
      if (phase !== "running") return;
      const now = Date.now();
      const dt = (now - lastTickAt) / 1000;
      lastTickAt = now;
      remainSec -= dt;
      elapsedSec += dt;
      if (remainSec <= 0) {
        remainSec = 0;
        renderBattle();
        finish(hp <= 0);
        return;
      }
      renderBattle();
    }, 100);
  }
  function stopTick() { if (tickTimer) clearInterval(tickTimer); tickTimer = null; }

  function beginBattleWithSequence() {
    if (startPending) return;
    resetBattle(); // phase=idle로 초기화·전파 (준비 중 타격·응원 차단)
    startPending = true;
    renderBattle();
    const started = seq.run({
      delay: settings.startDelay,
      onPhase: function () {},
      onStart: function () {
        startPending = false;
        phase = "running";
        startTick();
        renderBattle();
        pushState();
      }
    });
    if (started === false) { startPending = false; renderBattle(); }
  }
  $("startBtn").addEventListener("click", () => {
    if (startPending) return;
    if (phase === "running") {
      cancelStartSequence();
      phase = "paused";
      renderBattle();
      pushState();
    } else if (phase === "paused") {
      // 일시정지 후 계속은 시퀀스 없이 즉시 재개
      phase = "running";
      lastTickAt = Date.now();
      renderBattle();
      pushState();
    } else {
      beginBattleWithSequence();
    }
  });
  $("resetBtn").addEventListener("click", () => { cancelStartSequence(); resetBattle(); showToast("초기화했어요"); });
  $("cheerBtn").addEventListener("click", () => {
    if (startPending || phase !== "running" || hp <= 0) { showToast("전투 중에만 응원 타격할 수 있어요"); return; }
    totalHits++;
    popup("-30", "cheer");
    shakeBoss("normal"); hitFx("normal"); bumpCombo();
    sfx.crit();
    dealDamage(30);
    renderBattle();
  });
  $("exitBtn").addEventListener("click", () => { cancelStartSequence(); location.href = "../../index.html"; });

  function finish(cleared) {
    phase = "finished";
    stopTick();
    renderBattle();
    pushState();
    if (cleared) sfx.fanfare(); else sfx.fail();
    const remainPct = settings.maxHp > 0 ? Math.round((hp / settings.maxHp) * 100) : 0;
    $("resultTitle").textContent = cleared ? "🎉 보스 클리어!" : "💪 아쉬워요! 다음엔 꼭!";
    $("resultSub").textContent = cleared
      ? "클리어 타임 " + fmtTime(elapsedSec) + " · 총 타격 " + totalHits + "회"
      : "남은 HP " + remainPct + "% · 총 타격 " + totalHits + "회";
    const teams = [];
    for (let i = 1; i <= settings.teamCount; i++) teams.push({ team: i, ...stats[i] });
    const best = (key) => teams.reduce((a, b) => (b[key] > (a ? a[key] : 0) ? b : a), null);
    const mvp = best("totalDamage"), powerKing = best("bestCrit"), hitKing = best("hits");
    $("awardMvp").textContent = mvp ? mvp.team + "팀 (" + mvp.totalDamage + ")" : "-";
    $("awardPower").textContent = powerKing ? powerKing.team + "팀 (" + powerKing.bestCrit + ")" : "없음";
    $("awardHits").textContent = hitKing ? hitKing.team + "팀 (" + hitKing.hits + "회)" : "-";
    const table = $("resultTable");
    table.innerHTML = '<div class="result-row head"><div>팀</div><div>타격 수</div><div>누적 데미지</div><div>최고 파워</div></div>';
    teams.forEach((t) => {
      const row = document.createElement("div");
      row.className = "result-row";
      row.innerHTML = '<div class="team-cell">' + t.team + "팀</div><div>" + t.hits + "회</div><div>" +
        t.totalDamage + "</div><div>" + t.bestPower + "</div>";
      table.appendChild(row);
    });
    const gen = ++resultGen;
    setTimeout(() => { if (gen === resultGen) $("resultModal").style.display = "flex"; }, cleared ? 700 : 300);
  }
  $("resultCloseBtn").addEventListener("click", () => { $("resultModal").style.display = "none"; });
  $("resultAgainBtn").addEventListener("click", () => {
    $("resultModal").style.display = "none";
    beginBattleWithSequence();
  });

  // ================= 세팅 =================
  function renderSlotGrid() {
    const grid = $("slotGrid");
    grid.innerHTML = "";
    for (let i = 1; i <= 10; i++) {
      const s = slots.find((x) => x.slot === i);
      const on = Boolean(s && s.connected);
      const chip = document.createElement("div");
      chip.className = "slot-chip" + (on ? " on" : "");
      chip.innerHTML = '<div class="slot-name">' + i + '팀</div><div class="slot-state">' +
        (on ? "🟢 연결됨" : "⚪ 대기") + "</div>";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ctrl-btn";
      btn.textContent = "강제 해제";
      btn.disabled = !on;
      btn.addEventListener("click", () => { if (host) host.kick(i); showToast(i + "팀 연결을 해제했어요"); });
      chip.appendChild(btn);
      grid.appendChild(chip);
    }
  }
  function renderCalTargets() {
    const row = $("calTargetRow");
    row.innerHTML = "";
    const mk = (value, label) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cal-target" + (calTarget === value ? " selected" : "");
      btn.textContent = label;
      btn.addEventListener("click", () => { calTarget = value; renderCalTargets(); syncCalInputs(); });
      row.appendChild(btn);
    };
    mk(0, "전체");
    for (let i = 1; i <= settings.teamCount; i++) mk(i, i + "팀");
    if (calTarget > settings.teamCount) calTarget = 0;
  }
  function syncCalInputs() {
    const c = calTarget === 0 ? settings.calibrations[1] : settings.calibrations[calTarget];
    $("calSensInput").value = c.sensitivity;
    $("calMultInput").value = c.multiplier;
    $("calCoolInput").value = c.cooldownMs;
  }
  function applyCalibration(cal) {
    const targets = calTarget === 0
      ? Array.from({ length: 10 }, (_, i) => i + 1)
      : [calTarget];
    targets.forEach((i) => { settings.calibrations[i] = { ...cal }; });
    saveSettings();
    pushState();
    showToast((calTarget === 0 ? "전체 팀" : calTarget + "팀") + " 보정을 적용했어요");
  }
  $("calApplyBtn").addEventListener("click", () => {
    applyCalibration({
      sensitivity: Math.max(1, Number($("calSensInput").value) || DEFAULT_CAL.sensitivity),
      multiplier: Math.max(0.1, Number($("calMultInput").value) || DEFAULT_CAL.multiplier),
      cooldownMs: Math.max(0, Number($("calCoolInput").value) || 0)
    });
  });
  $("calPresetBtn").addEventListener("click", () => {
    const cal = { sensitivity: 8, multiplier: 1.4, cooldownMs: Number($("calCoolInput").value) || DEFAULT_CAL.cooldownMs };
    $("calSensInput").value = cal.sensitivity;
    $("calMultInput").value = cal.multiplier;
    applyCalibration(cal);
  });
  $("resetAllBtn").addEventListener("click", () => {
    if (host) host.reset();
    showToast("모든 팀 연결을 초기화했어요");
  });
  $("newRoomBtn").addEventListener("click", () => {
    if (!host) return;
    if (!confirm("새 QR을 만들까요?\n지금 연결된 폰은 모두 해제되고, 새 QR을 다시 스캔해야 해요.")) return;
    const btn = $("newRoomBtn");
    btn.disabled = true;
    btn.textContent = "새 QR 만드는 중…";
    const restore = () => { btn.disabled = false; btn.textContent = "새 QR 만들기 (기존 연결 해제)"; };
    host.newRoom().then(() => {
      restore();
      pushState();
      showToast("새 QR을 만들었어요. 폰으로 다시 스캔해 주세요");
    }, () => {
      restore();
      showToast("새 QR 만들기에 실패했어요. 인터넷을 확인해 주세요");
    });
  });

  function buildBossGrid() {
    const grid = $("bossGrid");
    grid.innerHTML = "";
    BOSSES.forEach((boss, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "boss-pick" + (settings.bossIdx === idx ? " selected" : "");
      const thumb = bossImg(boss, "normal");
      btn.innerHTML = (thumb ? '<img class="pick-img" src="' + thumb + '" alt="" />' : '<span class="pick-emoji">' + boss.emoji + "</span>") + boss.name;
      btn.addEventListener("click", () => {
        settings.bossIdx = idx;
        saveSettings();
        buildBossGrid();
        if (phase === "idle" || phase === "finished") resetBattle(); else renderBattle();
      });
      grid.appendChild(btn);
    });
  }
  function syncSettingInputs() {
    $("hpInput").value = settings.maxHp;
    $("timeInput").value = settings.timeSec;
    $("teamCountInput").value = settings.teamCount;
    $("cutlineInput").value = settings.cutline;
    $("crit1Input").value = settings.crit1;
    $("crit2Input").value = settings.crit2;
    $("modeNormalBtn").classList.toggle("selected", settings.mode === "normal");
    $("modeHardBtn").classList.toggle("selected", settings.mode === "hard");
    document.querySelectorAll(".start-delay-btn").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.delay) === settings.startDelay);
    });
  }
  function readSettingInputs() {
    settings.maxHp = Math.min(99999, Math.max(100, Number($("hpInput").value) || 3000));
    settings.timeSec = Math.min(1800, Math.max(10, Number($("timeInput").value) || 120));
    settings.teamCount = Math.min(10, Math.max(1, Math.round(Number($("teamCountInput").value) || 4)));
    settings.cutline = Math.min(300, Math.max(0, Number($("cutlineInput").value) || 0));
    settings.crit1 = Math.min(300, Math.max(10, Number($("crit1Input").value) || 150));
    settings.crit2 = Math.min(300, Math.max(settings.crit1, Number($("crit2Input").value) || 200));
    saveSettings();
    syncSettingInputs();
    renderTeamDots();
    renderCalTargets();
    if (phase === "idle" || phase === "finished") resetBattle(); else renderBattle();
  }
  ["hpInput", "timeInput", "teamCountInput", "cutlineInput", "crit1Input", "crit2Input"].forEach((id) => {
    $(id).addEventListener("change", readSettingInputs);
  });
  $("modeNormalBtn").addEventListener("click", () => { settings.mode = "normal"; saveSettings(); syncSettingInputs(); renderBattle(); });
  $("modeHardBtn").addEventListener("click", () => { settings.mode = "hard"; saveSettings(); syncSettingInputs(); renderBattle(); });
  document.querySelectorAll(".start-delay-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      settings.startDelay = Number(btn.dataset.delay) || 1.0;
      saveSettings();
      syncSettingInputs();
    });
  });

  $("settingBtn").addEventListener("click", () => {
    cancelStartSequence();
    buildBossGrid();
    syncSettingInputs();
    renderSlotGrid();
    renderCalTargets();
    syncCalInputs();
    renderServerStatus();
    if (host && host.room()) {
      $("roomCode").textContent = "방 코드 " + host.room();
      if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), host.joinUrl());
    }
    $("settingModal").style.display = "flex";
  });
  $("settingCloseBtn").addEventListener("click", () => {
    readSettingInputs();
    $("settingModal").style.display = "none";
  });

  renderBattle();
  renderTeamDots();
  renderSlotGrid();
  pushState();
})();
