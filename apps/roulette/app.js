(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_roulette_v1";
  const COLORS = ["#ef476f", "#f77f00", "#ffd166", "#52b788", "#4ea8de", "#a78bfa",
    "#06d6a0", "#118ab2", "#e63946", "#f4a261", "#2a9d8f", "#9b5de5"];
  const BUILTIN = [
    { id: "preset_run", name: "달리기 룰렛", builtin: true,
      items: ["전력 달리기", "뒤로 달리기", "무릎 높이 뛰기", "사이드 스텝", "깡총 뛰기", "천천히 달리기"] },
    { id: "preset_strength", name: "근력 룰렛", builtin: true,
      items: ["스쿼트 15회", "팔굽혀펴기 10회", "버피 테스트 10회", "플랭크 30초", "런지 좌우 10회", "윗몸일으키기 15회"] },
    { id: "preset_flex", name: "유연성 룰렛", builtin: true,
      items: ["다리 찢기 20초", "윗몸 앞으로 굽히기", "나비 자세 20초", "어깨 스트레칭", "허리 비틀기", "코브라 자세 20초"] }
  ];

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  /* 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로. 돌리기 시작이 시작 지점, 당첨 공개가 종료 지점이다. 틱음·당첨 효과음은 그대로 둔다. */
  const SOUND_APP_ID = "roulette";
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

  let presets = BUILTIN.map((p) => ({ ...p, items: [...p.items], defaultItems: [...p.items] }));
  let activeId = presets[0].id;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Array.isArray(s.presets) && s.presets.length) {
      presets = s.presets.map((p) => ({
        id: String(p.id), name: String(p.name || "프리셋"), builtin: Boolean(p.builtin),
        items: (Array.isArray(p.items) ? p.items : []).slice(0, 12).map(String),
        defaultItems: (Array.isArray(p.defaultItems) ? p.defaultItems : p.items || []).map(String)
      })).filter((p) => p.items.length >= 2);
      if (!presets.length) presets = BUILTIN.map((p) => ({ ...p, items: [...p.items], defaultItems: [...p.items] }));
    }
    if (presets.some((p) => p.id === s.activeId)) activeId = s.activeId;
    else activeId = presets[0].id;
  } catch (e) {}

  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const setupView = $("setupView"), runView = $("runView");
  const presetBar = $("presetBar"), itemGrid = $("itemGrid");
  const runPresetBar = $("runPresetBar"), itemList = $("itemList"), runTitle = $("runTitle");
  const canvas = $("wheelCanvas"), spinBtn = $("spinBtn");
  let rotation = 0;         // 현재 원판 회전각(도)
  let spinning = false;
  let winnerIdx = -1;

  function activePreset() {
    return presets.find((p) => p.id === activeId) || presets[0];
  }
  function isEdited(p) {
    return JSON.stringify(p.items) !== JSON.stringify(p.defaultItems);
  }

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
      gain.gain.setValueAtTime(vol || 0.08, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ presets, activeId })); } catch (e) {}
  }

  function buildPresetBar(container, inRun) {
    container.innerHTML = "";
    presets.forEach((p) => {
      const chip = document.createElement("div");
      chip.className = "preset-chip" + (p.id === activeId ? " selected" : "");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = p.name + (isEdited(p) ? " · 편집됨" : "");
      btn.disabled = spinning;
      btn.addEventListener("click", () => {
        activeId = p.id;
        winnerIdx = -1;
        save();
        buildPresetBar(presetBar, false);
        buildItems();
        if (inRun || runView.style.display !== "none") syncRun();
      });
      chip.appendChild(btn);
      if (!p.builtin && !inRun) {
        const del = document.createElement("button");
        del.type = "button";
        del.className = "chip-del";
        del.textContent = "×";
        del.addEventListener("click", () => {
          presets = presets.filter((x) => x.id !== p.id);
          if (activeId === p.id) activeId = presets[0].id;
          save();
          buildPresetBar(presetBar, false);
          buildItems();
        });
        chip.appendChild(del);
      }
      container.appendChild(chip);
    });
    if (!inRun) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "preset-add";
      add.textContent = "+ 프리셋 추가";
      add.addEventListener("click", () => {
        $("presetNameInput").value = "";
        $("presetModal").classList.add("open");
        setTimeout(() => $("presetNameInput").focus(), 40);
      });
      container.appendChild(add);
    }
  }

  function buildItems() {
    const p = activePreset();
    itemGrid.innerHTML = "";
    p.items.forEach((item, idx) => {
      const cell = document.createElement("div");
      cell.className = "item-cell";
      cell.innerHTML = `<span class="color-dot" style="background:${COLORS[idx % COLORS.length]}"></span>
        <input type="text" class="item-input" maxlength="24" />
        <button type="button" class="item-del" aria-label="삭제">×</button>`;
      const input = cell.querySelector(".item-input");
      input.value = item;
      input.addEventListener("input", () => {
        p.items[idx] = input.value;
        save();
        buildPresetBar(presetBar, false);
      });
      cell.querySelector(".item-del").addEventListener("click", () => {
        if (p.items.length <= 2) { showToast("항목은 최소 2칸 이상 있어야 합니다"); return; }
        p.items.splice(idx, 1);
        save();
        buildPresetBar(presetBar, false);
        buildItems();
      });
      itemGrid.appendChild(cell);
    });
  }

  function drawWheel() {
    const items = activePreset().items;
    const ctx = canvas.getContext("2d");
    const size = canvas.width, cx = size / 2, cy = size / 2, r = size / 2 - 8;
    const seg = 360 / items.length;
    ctx.clearRect(0, 0, size, size);
    items.forEach((item, idx) => {
      const start = (rotation + idx * seg) * Math.PI / 180;
      const end = (rotation + (idx + 1) * seg) * Math.PI / 180;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, start, end);
      ctx.closePath();
      ctx.fillStyle = COLORS[idx % COLORS.length];
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#0e1118";
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = 8;
    ctx.strokeStyle = "rgba(255,255,255,.85)";
    ctx.stroke();
  }

  function buildList() {
    const items = activePreset().items;
    itemList.innerHTML = "";
    const fontSize = items.length <= 6 ? 42 : items.length <= 8 ? 36 : items.length <= 10 ? 31 : 27;
    items.forEach((item, idx) => {
      const row = document.createElement("div");
      row.className = "list-row" + (idx === winnerIdx ? " winner" : "");
      row.innerHTML = `<span class="list-dot" style="background:${COLORS[idx % COLORS.length]}"></span>
        <span class="list-text" style="font-size:${fontSize}px"></span>`;
      row.querySelector(".list-text").textContent = item;
      itemList.appendChild(row);
    });
  }

  function syncRun() {
    runTitle.textContent = "운동 룰렛 · " + activePreset().name;
    buildPresetBar(runPresetBar, true);
    buildList();
    drawWheel();
  }

  function spin() {
    if (spinning) return;
    const items = activePreset().items;
    const seg = 360 / items.length;
    winnerIdx = Math.floor(Math.random() * items.length);
    // 포인터(위쪽, 270도)에 당첨 조각 중심이 오도록 최종 회전각 계산
    const targetMod = ((270 - (winnerIdx + 0.5) * seg) % 360 + 360) % 360;
    const currentMod = ((rotation % 360) + 360) % 360;
    let delta = targetMod - currentMod;
    if (delta < 0) delta += 360;
    const startRotation = rotation;
    const totalDelta = delta + 360 * 5;
    const duration = 3600;
    const startAt = performance.now();
    spinning = true;
    spinBtn.disabled = true;
    announceSoundStart();
    buildPresetBar(runPresetBar, true);
    let lastTickSeg = Math.floor((270 - rotation) / seg);
    function frame(now) {
      const t = Math.min(1, (now - startAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      rotation = startRotation + totalDelta * eased;
      drawWheel();
      const tickSeg = Math.floor((270 - rotation) / seg);
      if (tickSeg !== lastTickSeg) {
        lastTickSeg = tickSeg;
        tone(1200, 35, 0, 0.035);
      }
      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        spinning = false;
        spinBtn.disabled = false;
        buildList();
        buildPresetBar(runPresetBar, true);
        const result = $("resultItem");
        result.textContent = items[winnerIdx];
        result.style.fontSize = (items[winnerIdx].length <= 8 ? 96 : items[winnerIdx].length <= 12 ? 76 : 60) + "px";
        $("resultOverlay").classList.add("open");
        tone(880, 240, 0, 0.11);
        tone(1174, 240, 260, 0.11);
        tone(1568, 520, 520, 0.11);
        playSoundEndWhistle();
      }
    }
    requestAnimationFrame(frame);
  }

  $("cancelPresetBtn").addEventListener("click", () => $("presetModal").classList.remove("open"));
  $("savePresetBtn").addEventListener("click", () => {
    const name = $("presetNameInput").value.trim();
    if (!name) { showToast("프리셋 이름을 입력해 주세요"); return; }
    const items = [...activePreset().items];
    const p = {
      id: "preset_" + Date.now(), name, builtin: false,
      items, defaultItems: [...items]
    };
    presets.push(p);
    activeId = p.id;
    save();
    $("presetModal").classList.remove("open");
    buildPresetBar(presetBar, false);
    buildItems();
    showToast(`"${name}" 프리셋을 만들었습니다`);
  });
  $("addItemBtn").addEventListener("click", () => {
    const p = activePreset();
    if (p.items.length >= 12) { showToast("항목은 최대 12칸까지예요"); return; }
    p.items.push("새 운동");
    save();
    buildPresetBar(presetBar, false);
    buildItems();
  });
  $("restorePresetBtn").addEventListener("click", () => {
    const p = activePreset();
    p.items = [...p.defaultItems];
    save();
    buildPresetBar(presetBar, false);
    buildItems();
    showToast("프리셋을 원래대로 되돌렸습니다");
  });

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("switchBtn").addEventListener("click", () => {
    const p = activePreset();
    p.items = p.items.map((item) => item.trim() || "운동");
    save();
    winnerIdx = -1;
    setupView.style.display = "none";
    runView.style.display = "flex";
    syncRun();
  });
  $("exitBtn").addEventListener("click", () => {
    if (spinning) { showToast("돌아가는 중입니다. 멈추면 나갈 수 있어요"); return; }
    runView.style.display = "none";
    setupView.style.display = "flex";
    buildPresetBar(presetBar, false);
    buildItems();
  });
  spinBtn.addEventListener("click", spin);
  $("closeResultBtn").addEventListener("click", () => $("resultOverlay").classList.remove("open"));
  $("againBtn").addEventListener("click", () => {
    $("resultOverlay").classList.remove("open");
    spin();
  });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  mountSoundToggle();
  fitStage();
  buildPresetBar(presetBar, false);
  buildItems();
})();
