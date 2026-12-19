(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_king_of_kings_v1";
  const DEFAULT_ACTIONS = ["양발 모아 뛰기", "번갈아 뛰기", "가위바위보 뛰기", "뒤로 뛰기", "한 발 뛰기"];

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  let intervalSec = 20, randomOrder = false;
  let actions = [...DEFAULT_ACTIONS];
  let voiceTime = true, voiceAction = true, previewNext = false;
  let startDelay = 1.5; let rosterText=''; let players=[];
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if ([15, 20, 30, 45, 60].includes(s.intervalSec)) intervalSec = s.intervalSec;
    randomOrder = Boolean(s.randomOrder);
    if (Array.isArray(s.actions) && s.actions.length) {
      actions = s.actions.slice(0, 12).map((a) => String(a || "동작"));
    }
    voiceTime = s.voiceTime !== false;
    voiceAction = s.voiceAction !== false;
    previewNext = Boolean(s.previewNext);
    if ([0.5, 1, 1.5, 2, 2.5].includes(s.startDelay)) startDelay = s.startDelay; rosterText=s.rosterText||'';
  } catch (e) {}

  /* 소리 토글: 기본값=기존 동작 (공용 assets/sound-toggles.js) */
  const SOUND_APP_ID = "king-of-kings";
  const SOUND_DEFAULTS = { readyVoice: true, startVoice: true, startWhistle: false, endWhistle: true };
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
  function mountSoundToggles() {
    if (window.SoundToggles) SoundToggles.mount(SOUND_APP_ID, { timer: false, defaults: SOUND_DEFAULTS, container: document.getElementById("soundToggleMount") });
  }
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = $("setupView"), runView = $("runView");
  const actionGrid = $("actionGrid");
  const runStatus = $("runStatus"), hugeAction = $("hugeAction"), nextPreview = $("nextPreview");
  const infoLine = $("infoLine"), startBtn = $("startBtn"), winnerBtn = $("winnerBtn"), exitBtn = $("exitBtn");

  let phase = "idle"; // idle | running | paused | done
  let preparing = false;
  const seq = window.StartSequence ? StartSequence.create({ soundOn: () => soundOn }) : null;
  let currentIdx = -1, nextIdx = -1, actionCount = 0;
  let elapsed = 0, elapsedBase = 0, runStartedAt = 0;
  let switchRemain = intervalSec, switchEndAt = 0;
  let tickTimer = null, lastVoiceTen = 0;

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

  function speak(text) {
    if (!soundOn || !("speechSynthesis" in window)) return;
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ko-KR";
      utter.rate = 1.05;
      speechSynthesis.speak(utter);
    } catch (e) {}
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        intervalSec, randomOrder, actions, voiceTime, voiceAction, previewNext, startDelay, rosterText
      }));
    } catch (e) {}
  }

  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec));
    return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  }

  function syncSetup() {
    document.querySelectorAll("#intervalRow [data-interval]").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.interval) === intervalSec);
    });
    const randomBtn = $("randomBtn");
    randomBtn.textContent = "🔀 랜덤 순서 " + (randomOrder ? "켜짐" : "꺼짐");
    randomBtn.classList.toggle("selected", randomOrder);
    $("voiceTimeState").textContent = voiceTime ? "켜기" : "끄기";
    $("voiceTimeBtn").classList.toggle("on", voiceTime);
    $("voiceActionState").textContent = voiceAction ? "켜기" : "끄기";
    $("voiceActionBtn").classList.toggle("on", voiceAction);
    $("previewState").textContent = previewNext ? "보이기" : "숨기기";
    $("previewBtn").classList.toggle("on", previewNext);
    document.querySelectorAll("#startDelayRow [data-start-delay]").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.startDelay) === startDelay);
    });
    save();
  }

  function buildActions() {
    actionGrid.innerHTML = "";
    actions.forEach((name, idx) => {
      const cell = document.createElement("div");
      cell.className = "action-cell";
      cell.innerHTML = `<input type="text" class="action-input" maxlength="24" />
        <button type="button" class="action-del" aria-label="삭제">×</button>`;
      const input = cell.querySelector(".action-input");
      input.value = name;
      input.addEventListener("input", () => { actions[idx] = input.value; save(); });
      cell.querySelector(".action-del").addEventListener("click", () => {
        if (actions.length <= 1) { showToast("동작은 최소 1개 이상 있어야 합니다"); return; }
        actions.splice(idx, 1);
        buildActions();
        save();
      });
      actionGrid.appendChild(cell);
    });
  }

  function pickNext(fromIdx) {
    if (actions.length === 1) return 0;
    if (!randomOrder) return (fromIdx + 1) % actions.length;
    let idx;
    do { idx = Math.floor(Math.random() * actions.length); } while (idx === fromIdx);
    return idx;
  }

  function showAction() {
    const name = actions[currentIdx] || "왕중왕전";
    hugeAction.textContent = name;
    hugeAction.style.fontSize = (name.length <= 6 ? 190 : name.length <= 9 ? 160 : 128) + "px";
    if (previewNext && nextIdx >= 0 && phase !== "idle") {
      nextPreview.textContent = "다음: " + actions[nextIdx];
      nextPreview.style.display = "";
    } else {
      nextPreview.style.display = "none";
    }
  }

  function syncRun() {
    runStatus.textContent = `왕중왕전 · 동작 ${actions.length}개 · ${fmt(elapsed)}`;
    infoLine.textContent =
      `동작 ${actionCount} · 경과 시간 ${fmt(elapsed)} · 다음 동작까지 ${Math.max(0, Math.ceil(switchRemain))}초`;
    startBtn.textContent = preparing ? "준비 중…" : phase === "running" ? "일시정지" : phase === "paused" ? "계속" : "시작";
    startBtn.disabled = preparing;
    exitBtn.textContent = phase === "running" ? "그만" : "설정으로";
    winnerBtn.disabled = phase !== "running" && phase !== "paused";
  }

  function buildPlayers(){
    players = rosterText.split(/[\n,]/).map(x=>x.trim()).filter(Boolean).map(name=>({name,outAt:null}));
    renderPlayers();
  }
  function alive(){ return players.filter(p=>p.outAt===null); }
  function renderPlayers(){
    const bar=$("playerBar"); bar.innerHTML="";
    players.forEach(p=>{
      const b=document.createElement("button"); b.type="button";
      b.textContent=(p.outAt!==null?"✕ ":"")+p.name;
      b.style.cssText="font-size:22px;font-weight:900;padding:10px 18px;border-radius:999px;border:2px solid "+(p.outAt!==null?"#444":"#00df86")+";background:"+(p.outAt!==null?"#1a1a1a":"#0c2a1e")+";color:"+(p.outAt!==null?"#777":"#fff")+";text-decoration:"+(p.outAt!==null?"line-through":"none");
      b.addEventListener("click",()=>eliminate(p));
      bar.appendChild(b);
    });
  }
  function eliminate(p){
    if(phase!=="running"&&phase!=="paused")return;
    if(p.outAt!==null)return;
    p.outAt=elapsed; renderPlayers(); tone(392,200,0,0.1);
    if(players.length>1&&alive().length===1) declareWinner(alive()[0]);
  }
  function declareWinner(w){
    if(seq)seq.cancel(); preparing=false;
    if(phase==="running") elapsed=elapsedBase+(Date.now()-runStartedAt)/1000;
    phase="done"; if(tickTimer)clearInterval(tickTimer); tickTimer=null;
    $("winnerName").textContent=w?("👑 "+w.name+" 우승!"):"👑 우승 확정!";
    const ranked=[...players].sort((a,b)=>(b.outAt===null?1e9:b.outAt)-(a.outAt===null?1e9:a.outAt));
    $("rankList").innerHTML=ranked.map((p,i)=>`${i+1}위 ${esc(p.name)}${p.outAt!==null?" · "+fmt(p.outAt)+" 탈락":""}`).join("<br>");
    $("winnerDetail").textContent=`최종 경과 시간 ${fmt(elapsed)} · 동작 ${actionCount}개`;
    $("winnerOverlay").classList.add("open");
    if(soundToggleOn("endWhistle")&&window.FxSound&&soundOn)FxSound.longAlarm();
    syncRun();
  }
  function resetRun() {
    if (seq) seq.cancel();
    preparing = false;
    phase = "idle";
    currentIdx = -1;
    nextIdx = -1;
    actionCount = 0;
    elapsed = 0;
    elapsedBase = 0;
    switchRemain = intervalSec;
    lastVoiceTen = 0;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    buildPlayers();
    hugeAction.textContent = "왕중왕전";
    hugeAction.style.fontSize = "190px";
    nextPreview.style.display = "none";
    syncRun();
  }

  function switchAction(first) {
    currentIdx = first ? (randomOrder ? Math.floor(Math.random() * actions.length) : 0) : nextIdx;
    nextIdx = pickNext(currentIdx);
    actionCount++;
    switchRemain = intervalSec;
    switchEndAt = Date.now() + intervalSec * 1000;
    showAction();
    tone(1046, 180, 0, 0.11);
    if (voiceAction) speak(actions[currentIdx]);
    syncRun();
  }

  function elapsedVoiceText(sec) {
    const m = Math.floor(sec / 60), s = sec % 60;
    if (m === 0) return s + "초";
    return s === 0 ? m + "분" : `${m}분 ${s}초`;
  }

  function tick() {
    elapsed = elapsedBase + (Date.now() - runStartedAt) / 1000;
    switchRemain = Math.max(0, (switchEndAt - Date.now()) / 1000);
    const ten = Math.floor(elapsed / 10) * 10;
    if (voiceTime && ten > 0 && ten !== lastVoiceTen) {
      lastVoiceTen = ten;
      speak(elapsedVoiceText(ten));
    }
    syncRun();
    if (switchRemain <= 0) switchAction(false);
  }

  function beginRun() {
    if (phase === "done") resetRun();
    const first = phase === "idle";
    phase = "running";
    runStartedAt = Date.now();
    if (first) {
      playStartWhistle(); // 기본 꺼짐
      switchAction(true);
    } else {
      switchEndAt = Date.now() + switchRemain * 1000;
    }
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(tick, 100);
    syncRun();
  }

  function pauseRun() {
    if (phase !== "running") return;
    elapsed = elapsedBase + (Date.now() - runStartedAt) / 1000;
    elapsedBase = elapsed;
    switchRemain = Math.max(0, (switchEndAt - Date.now()) / 1000);
    phase = "paused";
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    syncRun();
  }

  document.querySelectorAll("#intervalRow [data-interval]").forEach((btn) => {
    btn.addEventListener("click", () => { intervalSec = Number(btn.dataset.interval); syncSetup(); });
  });
  $("randomBtn").addEventListener("click", () => { randomOrder = !randomOrder; syncSetup(); });
  $("addActionBtn").addEventListener("click", () => {
    if (actions.length >= 12) { showToast("동작은 최대 12개까지예요"); return; }
    actions.push("새 동작");
    buildActions();
    save();
  });
  $("restoreBtn").addEventListener("click", () => {
    actions = [...DEFAULT_ACTIONS];
    buildActions();
    save();
    showToast("기본 동작으로 복원했습니다");
  });
  $("voiceTimeBtn").addEventListener("click", () => { voiceTime = !voiceTime; syncSetup(); });
  $("voiceActionBtn").addEventListener("click", () => { voiceAction = !voiceAction; syncSetup(); });
  $("previewBtn").addEventListener("click", () => { previewNext = !previewNext; syncSetup(); });
  document.querySelectorAll("#startDelayRow [data-start-delay]").forEach((btn) => {
    btn.addEventListener("click", () => { startDelay = Number(btn.dataset.startDelay); syncSetup(); });
  });

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("rosterInput").value=rosterText; $("rosterInput").addEventListener("input",e=>{rosterText=e.target.value;save();});
  $("switchBtn").addEventListener("click", () => { rosterText=$("rosterInput").value;
    actions = actions.map((a) => a.trim() || "동작");
    save();
    resetRun();
    setupView.style.display = "none";
    runView.style.display = "flex";
  });
  exitBtn.addEventListener("click", () => {
    if (seq) seq.cancel();
    preparing = false;
    pauseRun();
    runView.style.display = "none";
    setupView.style.display = "flex";
    syncSetup();
  });
  startBtn.addEventListener("click", () => {
    if (preparing) return;
    if (phase === "running") { pauseRun(); return; }
    if (phase === "paused" || !seq) { beginRun(); return; }
    preparing = true;
    syncRun();
    seq.run({
      appId: SOUND_APP_ID, soundDefaults: SOUND_DEFAULTS,
      delay: startDelay,
      onStart: () => { preparing = false; beginRun(); }
    });
  });
  $("resetBtn").addEventListener("click", resetRun);
  winnerBtn.addEventListener("click", () => {
    if (phase !== "running" && phase !== "paused") return;
    if (players.length === 0) declareWinner(null);
    else if (alive().length === 1) declareWinner(alive()[0]);
    else showToast("생존자가 " + alive().length + "명입니다. 한 명이 남으면 우승 확정할 수 있어요");
  });
  $("winnerCloseBtn").addEventListener("click", () => {
    $("winnerOverlay").classList.remove("open");
  });
  $("winnerRestartBtn").addEventListener("click", () => {
    $("winnerOverlay").classList.remove("open");
    resetRun();
    beginRun();
  });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  mountSoundToggles();
  buildActions();
  syncSetup();
  resetRun();
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&phase==="running")pauseRun();});
})();
