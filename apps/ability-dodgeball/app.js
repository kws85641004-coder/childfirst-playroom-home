(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const assets = window.PoomsaeAssets || { base: "", sets: {} };
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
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
  function speak(text, onend) {
    if (!soundOn || !("speechSynthesis" in window)) { if (onend) onend(); return; }
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ko-KR";
      utter.rate = 0.95;
      if (onend) { utter.onend = onend; utter.onerror = onend; }
      speechSynthesis.speak(utter);
    } catch (e) { if (onend) onend(); }
  }
  const KEY = "ifirst_ability_dodgeball_v1";
  const DEFAULT_POWERS = [{"id": "p01", "name": "반대 손잡이", "desc": "모두 약한 손으로 던져요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p02", "name": "손이 시려워", "desc": "공 잡기를 잠시 쉬어요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p03", "name": "너도 같이 가자", "desc": "아웃될 때 함께 나설 친구 한 명을 골라요", "tier": "strategy", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p04", "name": "팅팅탱탱", "desc": "바닥에 튕긴 공도 잘 살피며 튕겨내요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p05", "name": "왕 vs 왕", "desc": "각 팀 대표끼리 정면 대결을 펼쳐요", "tier": "flip", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p06", "name": "공이 두 개라고?", "desc": "공을 두 개로 늘려 박진감 넘치게 진행해요", "tier": "strategy", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p07", "name": "헤딩 장인", "desc": "머리로 공을 쳐내며 방어해 봐요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p08", "name": "운명의 짝궁", "desc": "짝꿍과 함께 움직이며 서로를 지켜요", "tier": "strategy", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p09", "name": "잡았다 요놈!", "desc": "공을 잡으면 팀 분위기를 단숨에 끌어올려요", "tier": "strategy", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p10", "name": "한 번 더!!", "desc": "연속으로 한 번 더 기회를 얻어요", "tier": "strategy", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p11", "name": "띠용띠용", "desc": "탄력 있게 통통 튀며 공을 피해요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p12", "name": "티키타카", "desc": "짧고 빠른 패스로 호흡을 맞춰요", "tier": "strategy", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p13", "name": "목숨부자", "desc": "여유 목숨으로 든든하게 버텨요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p14", "name": "마음의 눈", "desc": "날아오는 공의 흐름을 집중해서 읽어요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p15", "name": "황금 몸통", "desc": "단단한 몸통 방어로 공을 막아내요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p16", "name": "깡총깡총", "desc": "가볍게 폴짝폴짝 뛰며 공을 피해요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p17", "name": "스파이크", "desc": "강하고 빠른 스파이크 공격을 날려요", "tier": "strategy", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p18", "name": "코끼리 좀비", "desc": "묵직하게 버티며 끝까지 살아남아요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p19", "name": "황금 엉덩이", "desc": "엉덩이까지 든든하게 방어해요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p20", "name": "황금 손바닥", "desc": "손바닥 감각으로 공을 안정적으로 막아내요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p21", "name": "황금 다리", "desc": "빠르고 튼튼한 다리 움직임으로 회피해요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p22", "name": "운동좀비", "desc": "지치지 않고 끝까지 움직여요", "tier": "strategy", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p23", "name": "깽깽이 피구", "desc": "한 발 깽깽이로 균형을 잡으며 피해요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p24", "name": "쉿! 도서관 피구", "desc": "조용하고 차분하게 집중해서 플레이해요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p25", "name": "두 손 공손히", "desc": "두 손을 공손히 모은 자세로 규칙을 지켜요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}, {"id": "p26", "name": "축구왕 슛돌이", "desc": "발기술과 스텝으로 재치 있게 움직여요", "tier": "fun", "scope": "team", "duration": "즉발", "enabled": true, "winCondition": ""}];
  const TIER_LABEL = { fun: "재미", strategy: "전략", flip: "판뒤집기" };
  const SCOPE_LABEL = { both: "양팀 공통", team: "팀 전체", solo: "개인" };
  const DURATIONS = ["즉발", "한 턴", "한 라운드", "경기 내내"];
  function normDuration(v) { if (v === "경기 전체") return "경기 내내"; return DURATIONS.includes(v) ? v : "즉발"; }
  let powers = JSON.parse(JSON.stringify(DEFAULT_POWERS));
  let matchSec = 90;
  let voiceOn = true;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Array.isArray(s.powers) && s.powers.length >= 3) powers = s.powers;
    if (s.matchSec >= 10) matchSec = s.matchSec;
    if (typeof s.voiceOn === "boolean") voiceOn = s.voiceOn;
  } catch (e) {}
  // 구버전 scope(team) 정규화
  powers.forEach((p) => { if (!SCOPE_LABEL[p.scope]) p.scope = "both"; p.duration = normDuration(p.duration); });

  const setupView = $("setupView"), editorView = $("editorView"), pickView = $("pickView"), battleView = $("battleView");
  let editingIdx = 0;
  let draft = null;
  let drawn = [];
  let chosenIdx = -1;
  let remainSec = matchSec;
  let timerId = null;
  let running = false, paused = false;
  let lastSpoken = -1;

  // 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로.
  // 출발 휘슬은 기존에 없어 기본 꺼짐(켜면 시작 시퀀스가 재생한다).
  const SOUND_APP_ID = "ability-dodgeball";
  const SOUND_DEFAULTS = { readyVoice: false, startVoice: false, startWhistle: false, endWhistle: true, count8: voiceOn };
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
  // 준비·시작 음성은 기존에 없어 기본 꺼짐. 기존 숫자 음성 버튼과 count8을 같은 값으로 유지한다.
  function count8On() { const v = soundStored("count8"); return v === null ? voiceOn : v; }

  // 시작 시퀀스(assets/start-sequence.js): 준비 TTS → 시작 TTS → 출발 휘슬 → 경기 타이머.
  // 토글이 꺼진 항목은 대기 없이 건너뛰고, 전부 꺼짐/홈 소리 꺼짐이면
  // ensureSpeakerAwake 대기 없이 즉시 onStart가 실행된다(모듈이 보장).
  // 기본값은 위 SOUND_DEFAULTS 그대로(준비·시작·출발 꺼짐, 종료 켜짐)이며 켜면 동작한다.
  let startSeq = null;
  let seqPending = false; // 시퀀스 진행 중(타이머 아직 시작 전)
  function ensureStartSeq() {
    if (!startSeq && window.StartSequence && typeof StartSequence.create === "function") {
      startSeq = StartSequence.create({ soundOn: () => soundOn });
    }
    return startSeq;
  }
  function cancelStartSeq() {
    seqPending = false;
    if (startSeq) startSeq.cancel();
  }
  // 강제 복구: 진행 중 시퀀스·타이머·TTS 취소(start-sequence 자체 바인딩에 더해 앱 상태도 정리)
  window.addEventListener("message", (e) => {
    const d = e && e.data;
    if (d === "FORCE_CLEANUP" || (d && typeof d === "object" && d.type === "FORCE_CLEANUP")) {
      cancelStartSeq();
      stopTimer();
      if ("speechSynthesis" in window) speechSynthesis.cancel();
    }
  });

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ powers, matchSec, voiceOn })); } catch (e) {}
  }
  function show(view) {
    [setupView, editorView, pickView, battleView].forEach((v) => { v.style.display = v === view ? "flex" : "none"; });
  }
  function fmt(sec) {
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }

  function syncSetup() {
    $("timeInput").value = matchSec;
    $("presetRow").innerHTML = "";
    [60, 90, 120, 180].forEach((sec) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-btn" + (sec === matchSec ? " selected" : "");
      btn.textContent = sec + "초";
      btn.addEventListener("click", () => { matchSec = sec; save(); syncSetup(); });
      $("presetRow").appendChild(btn);
    });
    syncVoiceButtons();
  }
  function syncVoiceButtons() {
    const storedCount8 = soundStored("count8");
    if (storedCount8 !== null) voiceOn = storedCount8;
    ["voiceBtn", "pickVoiceBtn", "battleVoiceBtn"].forEach((id) => {
      const btn = $(id);
      btn.textContent = "숫자 음성 " + (voiceOn ? "켜짐" : "꺼짐");
      btn.classList.toggle("selected", voiceOn);
    });
  }
  function setMatchSec(sec) {
    matchSec = Math.max(10, Math.min(1800, Math.round(sec) || 90));
    save(); syncSetup();
  }

  // ---------- 편집기 ----------
  function openEditor() {
    draft = JSON.parse(JSON.stringify(powers));
    editingIdx = 0;
    buildPowerList();
    syncEditorForm();
    show(editorView);
  }
  function buildPowerList() {
    const list = $("powerList");
    list.innerHTML = "";
    draft.forEach((power, idx) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "power-item" + (idx === editingIdx ? " selected" : "") + (power.enabled ? "" : " off");
      const check = document.createElement("span");
      check.className = "power-check";
      check.textContent = power.enabled ? "✓" : "";
      check.title = "사용 켜기/끄기";
      check.addEventListener("click", (e) => {
        e.stopPropagation();
        power.enabled = !power.enabled;
        buildPowerList();
      });
      const name = document.createElement("span");
      name.className = "power-item-name";
      name.textContent = power.name;
      const badge = document.createElement("span");
      badge.className = "tier-badge tier-" + power.tier;
      badge.textContent = TIER_LABEL[power.tier] || power.tier;
      item.append(check, name, badge);
      item.addEventListener("click", () => {
        editingIdx = idx;
        buildPowerList();
        syncEditorForm();
      });
      list.appendChild(item);
    });
  }
  function optionRow(container, options, current, onPick) {
    container.innerHTML = "";
    options.forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn" + (opt.value === current ? " selected" : "");
      btn.textContent = opt.label;
      btn.addEventListener("click", () => { onPick(opt.value); syncEditorForm(); buildPowerList(); });
      container.appendChild(btn);
    });
  }
  function syncEditorForm() {
    const power = draft[editingIdx];
    if (!power) return;
    $("powerName").value = power.name;
    $("powerDesc").value = power.desc;
    $("powerWin").value = power.winCondition || "";
    optionRow($("scopeRow"),
      Object.entries(SCOPE_LABEL).map(([value, label]) => ({ value, label })),
      power.scope, (v) => { power.scope = v; });
    optionRow($("durationRow"),
      DURATIONS.map((v) => ({ value: v, label: v })),
      power.duration, (v) => { power.duration = v; });
    optionRow($("tierRow"),
      Object.entries(TIER_LABEL).map(([value, label]) => ({ value, label })),
      power.tier, (v) => { power.tier = v; });
  }
  $("powerName").addEventListener("input", (e) => {
    draft[editingIdx].name = e.target.value;
    const nameEl = $("powerList").children[editingIdx];
    if (nameEl) nameEl.querySelector(".power-item-name").textContent = e.target.value;
  });
  $("powerDesc").addEventListener("input", (e) => { draft[editingIdx].desc = e.target.value; });
  $("powerWin").addEventListener("input", (e) => { draft[editingIdx].winCondition = e.target.value; });
  $("addPowerBtn").addEventListener("click", () => {
    draft.push({
      id: "custom-" + Date.now(), name: "새 능력", desc: "능력 설명을 적어 주세요",
      tier: "fun", scope: "both", duration: "즉발", enabled: true, winCondition: ""
    });
    editingIdx = draft.length - 1;
    buildPowerList();
    syncEditorForm();
  });
  $("deletePowerBtn").addEventListener("click", () => {
    if (draft.length <= 3) { showToast("능력은 최소 3개가 필요해요"); return; }
    const deleted = draft[editingIdx].name || "선택한 능력";
    draft.splice(editingIdx, 1);
    editingIdx = Math.min(editingIdx, draft.length - 1);
    buildPowerList();
    syncEditorForm();
    showToast(deleted + " 능력을 삭제했어요. 저장을 눌러야 적용돼요");
  });
  $("restoreBtn").addEventListener("click", () => {
    draft = JSON.parse(JSON.stringify(DEFAULT_POWERS));
    draft.forEach((p) => { if (!SCOPE_LABEL[p.scope]) p.scope = "both"; });
    editingIdx = 0;
    buildPowerList();
    syncEditorForm();
    showToast("기본 목록으로 되돌렸어요. 저장을 눌러야 적용돼요");
  });
  $("exportBtn").addEventListener("click", async () => {
    const text = JSON.stringify(draft);
    const box = $("dataBox");
    box.style.display = "block";
    box.value = text;
    box.select();
    try { await navigator.clipboard.writeText(text); showToast("능력 데이터를 복사했습니다"); }
    catch (e) { showToast("아래 칸 내용을 길게 눌러 복사하세요"); }
  });
  $("importBtn").addEventListener("click", async () => {
    const box = $("dataBox");
    if (box.style.display === "none" || !box.value.trim()) {
      box.style.display = "block";
      try {
        const clip = await navigator.clipboard.readText();
        if (clip && clip.trim()) box.value = clip;
      } catch (e) {}
      if (!box.value.trim()) { showToast("칸에 데이터를 붙여넣고 다시 눌러 주세요"); box.focus(); return; }
    }
    try {
      const parsed = JSON.parse(box.value);
      const list = Array.isArray(parsed) ? parsed : parsed.powers;
      if (!Array.isArray(list) || list.length < 3) throw new Error("bad");
      draft = list.map((p, i) => ({
        id: p.id || ("imported-" + i),
        name: String(p.name || "능력 " + (i + 1)),
        desc: String(p.desc || p.description || ""),
        tier: ["fun", "strategy", "flip"].includes(p.tier) ? p.tier : "fun",
        scope: SCOPE_LABEL[p.scope] ? p.scope : "both",
        duration: normDuration(p.duration),
        enabled: p.enabled !== false,
        winCondition: String(p.winCondition || p.win || "")
      }));
      editingIdx = 0;
      buildPowerList();
      syncEditorForm();
      box.style.display = "none";
      showToast("능력 " + draft.length + "개를 불러왔습니다. 저장을 눌러 적용하세요");
    } catch (e) { showToast("데이터 형식이 맞지 않습니다"); }
  });
  $("saveBtn").addEventListener("click", () => {
    const enabled = draft.filter((p) => p.enabled);
    if (enabled.length < 3) { showToast("능력은 최소 3개 이상 켜 주세요"); return; }
    if (draft.some((p) => !p.name.trim() || !p.desc.trim())) {
      showToast("능력 이름과 설명을 입력해 주세요"); return;
    }
    powers = draft;
    save();
    showToast("저장되었습니다");
    show(setupView);
    syncSetup();
  });
  $("editorBackBtn").addEventListener("click", () => { show(setupView); syncSetup(); });
  $("editBtn").addEventListener("click", openEditor);

  // ---------- 카드 고르기 ----------
  function drawCards() {
    const pool = powers.filter((p) => p.enabled);
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    drawn = shuffled.slice(0, 3);
    chosenIdx = -1;
    $("battleStartBtn").disabled = true;
    const grid = $("cardGrid");
    grid.innerHTML = "";
    drawn.forEach((power, idx) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "flip-card";
      card.innerHTML =
        '<div class="flip-inner">' +
          '<div class="flip-face flip-front">' +
            '<div class="card-brand">아이퍼스트 능력 카드</div>' +
            '<div class="card-q">?</div>' +
            '<div class="card-hint">터치해서 능력 뒤집기</div>' +
          '</div>' +
          '<div class="flip-face flip-back">' +
            `<span class="tier-badge tier-${power.tier}" style="font-size:21px;padding:8px 20px;">${TIER_LABEL[power.tier]}</span>` +
            `<div class="card-name">${esc(power.name)}</div>` +
            `<div class="card-desc">${esc(power.desc)}</div>` +
            `<div class="card-meta">${SCOPE_LABEL[power.scope] || ""} · ${esc(power.duration)}${power.winCondition ? " · " + esc(power.winCondition) : ""}</div>` +
          '</div>' +
        '</div>';
      card.addEventListener("click", () => {
        if (!card.classList.contains("flipped")) {
          card.classList.add("flipped");
          tone(660, 160, 0, 0.08);
          return;
        }
        chosenIdx = idx;
        grid.querySelectorAll(".flip-card").forEach((c, i) => c.classList.toggle("chosen", i === idx));
        $("battleStartBtn").disabled = false;
        tone(880, 200, 0, 0.09);
      });
      grid.appendChild(card);
    });
  }

  // ---------- 경기 ----------
  function syncBattle() {
    const timer = $("battleTimer");
    timer.textContent = fmt(Math.max(0, remainSec));
    timer.classList.toggle("danger", remainSec <= 10);
    $("pauseBtn").textContent = paused ? "계속" : "일시정지";
  }
  function stopTimer() {
    if (timerId) clearInterval(timerId);
    timerId = null;
    running = false;
  }
  function beginBattleTimer() {
    seqPending = false;
    stopTimer();
    running = true;
    paused = false;
    timerId = setInterval(tick, 1000);
    syncBattle();
  }
  function startBattle() {
    const power = drawn[chosenIdx];
    if (!power || seqPending) return; // 연타 방지(시퀀스 자체 락과 이중)
    $("abilityName").textContent = power.name;
    $("abilityName").style.fontSize =
      (power.name.length <= 7 ? 96 : power.name.length <= 11 ? 78 : 62) + "px";
    $("abilityDesc").textContent = power.desc + (power.winCondition ? ` (${power.winCondition})` : "");
    remainSec = matchSec;
    paused = false;
    lastSpoken = -1;
    show(battleView);
    syncBattle();
    stopTimer();
    $("battleStartBtn").disabled = true;
    const seq = ensureStartSeq();
    if (!seq) { beginBattleTimer(); return; }
    seqPending = true;
    const started = seq.run({
      appId: SOUND_APP_ID,
      soundDefaults: SOUND_DEFAULTS,
      startWhistle: true,
      onStart: beginBattleTimer
    });
    if (!started) seqPending = false;
  }
  function tick() {
    if (paused) return;
    remainSec--;
    if (remainSec <= 10 && remainSec >= 1) {
      tone(1046, 140, 0, 0.09);
      if (count8On() && lastSpoken !== remainSec) {
        lastSpoken = remainSec;
        speak(String(remainSec));
      }
    }
    if (remainSec <= 0) {
      remainSec = 0;
      stopTimer();
      // 종료 휘슬
      if(soundGate("endWhistle")){if(soundOn&&window.FxSound&&FxSound.longAlarm)FxSound.longAlarm();else{tone(2093,700,0,0.12);tone(2093,900,800,0.12);}}
      showToast("경기 종료!");
    }
    syncBattle();
  }

  $("homeBtn").addEventListener("click", () => { cancelStartSeq(); stopTimer(); location.href = "../../index.html"; });
  $("minusBtn").addEventListener("click", () => setMatchSec(matchSec - 10));
  $("plusBtn").addEventListener("click", () => setMatchSec(matchSec + 10));
  $("timeInput").addEventListener("change", (e) => setMatchSec(Number(e.target.value)));
  ["voiceBtn", "pickVoiceBtn", "battleVoiceBtn"].forEach((id) => {
    $(id).addEventListener("click", () => { voiceOn = !count8On(); soundSet("count8", voiceOn); save(); syncVoiceButtons(); });
  });
  $("startPickBtn").addEventListener("click", () => {
    if (powers.filter((p) => p.enabled).length < 3) {
      showToast("능력을 최소 3개 이상 켜 주세요"); return;
    }
    drawCards();
    show(pickView);
  });
  $("pickExitBtn").addEventListener("click", () => { cancelStartSeq(); show(setupView); syncSetup(); });
  $("redrawBtn").addEventListener("click", drawCards);
  $("battleStartBtn").addEventListener("click", startBattle);
  $("battleExitBtn").addEventListener("click", () => {
    cancelStartSeq();
    stopTimer();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    show(setupView);
    syncSetup();
  });
  $("pauseBtn").addEventListener("click", () => {
    if (seqPending) {
      // 시작 시퀀스 중 일시정지: 시퀀스 취소 후 대기 상태로 두고, 계속을 누르면 타이머 시작
      cancelStartSeq();
      paused = true;
      syncBattle();
      return;
    }
    if (!running) {
      if (paused && remainSec > 0) beginBattleTimer();
      return;
    }
    paused = !paused;
    if (paused && "speechSynthesis" in window) speechSynthesis.cancel();
    syncBattle();
  });
  $("resetTimeBtn").addEventListener("click", () => {
    cancelStartSeq();
    remainSec = matchSec;
    paused = false;
    lastSpoken = -1;
    if (!running) {
      running = true;
      timerId = setInterval(tick, 1000);
    }
    syncBattle();
  });
  $("nextRoundBtn").addEventListener("click", () => {
    cancelStartSeq();
    stopTimer();
    drawCards();
    show(pickView);
  });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  syncSetup();
})();
