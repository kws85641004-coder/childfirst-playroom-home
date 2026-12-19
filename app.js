(function () {
  const STORAGE_KEY = "ifirst_playroom_home_v1";
  const STAGE_W = 1280;
  const STAGE_H = 800;
  const COLS = 7;
  const BASE_ROWS = 5;
  const BASE_VISIBLE_COUNT = COLS * BASE_ROWS; // 35

  const PALETTE = [
    "#4ea8de",
    "#52b788",
    "#ffd166",
    "#f77f00",
    "#ef476f",
    "#a78bfa"
  ];

  const DEFAULT_TITLES = [
    "수업 타이머", "스톱워치", "인터벌 타이머", "폭탄 게임", "반응 도전", "셔틀런", "줄넘기 왕중왕전",
    "발차기 챌린지", "타격 챌린지", "심판 전광판", "품새 배우기", "유급자 필수동작", "품새 퀴즈", "듣고 맞추기",
    "보고 맞추기", "발차기 콤보", "발차기 카운트", "능력피구", "몸으로 말해요", "제비뽑기", "팀 나누기",
    "주사위", "순서 정하기", "미션 뽑기", "스펙쌓기", "출석 체크", "오늘의 목표", "칭찬 스티커",
    "도장 규칙", "준비 운동", "마무리 스트레칭", "호신술 안내", "겨루기 안내", "공지 보드", "자유 활동",
    "차량 추적", "와이파이 QR", "서킷", "운동 룰렛", "기본동작", "띠 묶기", "도복 정리", "보스 챌린지", "기록실", "연간 타임라인", "얼굴 출석", "품새 대회", "카운트", "릴레이 배틀", "금고 털기", "카드 짝 맞추기", "영역 배틀", "반응 대결", "무궁화 꽃이 피었습니다", "목표 채우기", "구간 반복 플레이어"
  ];

  function buildDefaultState() {
    const items = DEFAULT_TITLES.map((title, idx) => ({
      id: "card_default_" + (idx + 1),
      title,
      color: PALETTE[idx % PALETTE.length],
      hidden: false,
      custom: false,
      type: "card"
    }));
    return {
      items,
      soundOn: true,
      tvPad: false,
      cardFontSize: 16,
      fxVolume: 1.2,
      wakeLockOn: true,
      preTickOn: true,
      ttsVoiceName: "",
      ttsRate: 1,
      ttsVolume: 1,
      btNoiseOn: true
    };
  }

  let state = loadState();
  let isEditMode = false;
  let currentScale = 1;
  let renamingId = null;
  let selectedNewColor = PALETTE[0];
  let isSelecting = false;
  let selectedIds = new Set();
  let selectedFolderColor = PALETTE[0];
  let openFolderId = null;
  let deferredInstallPrompt = null;

  // 드래그 상태
  let dragSession = null;
  let autoScrollRaf = null;
  let lastPointerClient = { x: 0, y: 0 };

  const viewportWrap = document.getElementById("viewportWrap");
  const stage = document.getElementById("stage");
  const normalTopBar = document.getElementById("normalTopBar");
  const editTopBar = document.getElementById("editTopBar");
  const gridScrollArea = document.getElementById("gridScrollArea");
  const launcherGrid = document.getElementById("launcherGrid");
  const hiddenManageBtn = document.getElementById("hiddenManageBtn");
  const selectTopBar = document.getElementById("selectTopBar");
  const selectCountLabel = document.getElementById("selectCountLabel");
  const toastEl = document.getElementById("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return buildDefaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.items)) return buildDefaultState();
      const normalizeCard = (it) => ({
        id: String(it.id || "card_" + Math.random().toString(36).slice(2)),
        title: String(it.title || "카드"),
        color: it.color || PALETTE[0],
        hidden: Boolean(it.hidden),
        custom: Boolean(it.custom),
        type: "card"
      });
      const items = parsed.items.map((it) => {
        if (it && it.type === "folder" && Array.isArray(it.children)) {
          return {
            id: String(it.id || "folder_" + Math.random().toString(36).slice(2)),
            title: String(it.title || "폴더"),
            color: it.color || PALETTE[0],
            hidden: Boolean(it.hidden),
            custom: false,
            type: "folder",
            children: it.children.map(normalizeCard)
          };
        }
        return normalizeCard(it || {});
      });
      // 새로 추가된 기본 카드(차량 추적·와이파이 QR·서킷)를 기존 저장 상태에도 붙인다
      const existingIds = new Set();
      items.forEach((it) => {
        existingIds.add(it.id);
        if (it.type === "folder") it.children.forEach((child) => existingIds.add(child.id));
      });
      DEFAULT_TITLES.forEach((title, idx) => {
        const id = "card_default_" + (idx + 1);
        if (idx >= 35 && !existingIds.has(id)) {
          items.push({ id, title, color: PALETTE[idx % PALETTE.length], hidden: false, custom: false, type: "card" });
        }
      });
      const fontSize = Number(parsed.cardFontSize);
      return {
        items,
        soundOn: parsed.soundOn !== false,
        tvPad: Boolean(parsed.tvPad),
        cardFontSize: Number.isFinite(fontSize) ? Math.min(24, Math.max(13, Math.round(fontSize))) : 16,
        fxVolume: Number.isFinite(Number(parsed.fxVolume)) ? Math.min(2, Math.max(0.5, Number(parsed.fxVolume))) : 1.2,
        wakeLockOn: parsed.wakeLockOn !== false,
        preTickOn: parsed.preTickOn !== false,
        ttsVoiceName: typeof parsed.ttsVoiceName === "string" ? parsed.ttsVoiceName : "",
        ttsRate: Number(parsed.ttsRate) >= 0.7 && Number(parsed.ttsRate) <= 1.5 ? Number(parsed.ttsRate) : 1,
        ttsVolume: Number(parsed.ttsVolume) >= 0 && Number(parsed.ttsVolume) <= 1 ? Number(parsed.ttsVolume) : 1,
        btNoiseOn: parsed.btNoiseOn !== false
      };
    } catch (e) {
      return buildDefaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      toastEl.classList.remove("show");
    }, 1600);
  }

  function playClickTone() {
    if (!state.soundOn) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      gain.gain.setValueAtTime(0.04, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.065);
      setTimeout(() => ctx.close(), 120);
    } catch (e) {}
  }

  // 1280x800 고정 논리 스테이지 비율 맞춤
  function fitStage() {
    const vw = viewportWrap.clientWidth || window.innerWidth;
    const vh = viewportWrap.clientHeight || window.innerHeight;
    const scale = Math.min(vw / STAGE_W, vh / STAGE_H);
    currentScale = scale > 0 ? scale : 1;
    stage.style.transform = `scale(${currentScale})`;
  }

  const resizeObserver = new ResizeObserver(fitStage);
  resizeObserver.observe(viewportWrap);
  window.addEventListener("resize", fitStage);

  function syncTopControls() {
    document.documentElement.style.setProperty("--tv-pad", state.tvPad ? "28px" : "0px");
    const soundBtn = document.getElementById("soundBtn");
    const tvPadBtn = document.getElementById("tvPadBtn");
    soundBtn.textContent = state.soundOn ? "소리 켜짐" : "소리 끔";
    soundBtn.classList.toggle("active", state.soundOn);
    tvPadBtn.textContent = state.tvPad ? "TV 여백 켬" : "TV 여백 끔";
    tvPadBtn.classList.toggle("active", state.tvPad);
    const wakeLockBtn = document.getElementById("wakeLockBtn");
    if (wakeLockBtn) {
      wakeLockBtn.textContent = state.wakeLockOn ? "화면 유지 켬" : "화면 유지 끔";
      wakeLockBtn.classList.toggle("active", state.wakeLockOn);
    }

    const hiddenCount = state.items.filter((it) => it.hidden).length;
    hiddenManageBtn.textContent = `숨긴 카드 (${hiddenCount})`;

    document.documentElement.style.setProperty("--card-font-size", state.cardFontSize + "px");
    const fontSizeValue = document.getElementById("fontSizeValue");
    if (fontSizeValue) fontSizeValue.textContent = state.cardFontSize + "px";

    normalTopBar.style.display = isEditMode ? "none" : "flex";
    editTopBar.style.display = isEditMode && !isSelecting ? "flex" : "none";
    selectTopBar.style.display = isEditMode && isSelecting ? "flex" : "none";
    selectCountLabel.textContent = `카드 선택 (${selectedIds.size}개)`;
    stage.classList.toggle("editing", isEditMode);
    stage.classList.toggle("selecting", isSelecting);
  }

  function computeCardHeight(visibleCount) {
    // 가용 높이 계산 (800 - 상단패딩 - 하단패딩 - 상단바54 - gap14)
    const padV = (18 + (state.tvPad ? 28 : 0)) + (20 + (state.tvPad ? 28 : 0));
    const availH = STAGE_H - padV - 54 - 14;
    const rowsNeeded = Math.max(BASE_ROWS, Math.ceil(visibleCount / COLS));
    const gap = 10;
    if (visibleCount <= BASE_VISIBLE_COUNT) {
      return Math.floor((availH - gap * (BASE_ROWS - 1)) / BASE_ROWS);
    }
    // 36개 이상일 때도 기본 5행 높이와 동일하게 유지해 자연스러운 세로 스크롤 생성
    const baseCardH = Math.floor((availH - gap * (BASE_ROWS - 1)) / BASE_ROWS);
    return Math.max(96, Math.min(baseCardH, Math.floor((availH - gap * (rowsNeeded - 1)) / BASE_ROWS) > 80 ? baseCardH : baseCardH));
  }

  function renderGrid(previousRects = null) {
    syncTopControls();
    const visibleItems = state.items.filter((it) => !it.hidden);
    const cardH = computeCardHeight(visibleItems.length);
    launcherGrid.style.setProperty("--card-h", cardH + "px");
    gridScrollArea.classList.toggle("no-scroll", visibleItems.length <= BASE_VISIBLE_COUNT);

    launcherGrid.innerHTML = "";
    visibleItems.forEach((item) => {
      const card = document.createElement("div");
      card.className = "app-card" + (item.type === "folder" ? " is-folder" : "") + (selectedIds.has(item.id) ? " selected" : "");
      card.dataset.id = item.id;
      card.style.setProperty("--card-color", item.color);

      if (dragSession && dragSession.draggedId === item.id) {
        card.classList.add("dragging-source");
      }

      const titleEl = document.createElement("div");
      titleEl.className = "card-title";
      titleEl.textContent = item.title;
      card.appendChild(titleEl);

      if (item.type === "folder") {
        const badge = document.createElement("div");
        badge.className = "folder-count-badge";
        badge.textContent = (item.children ? item.children.length : 0) + "개";
        card.appendChild(badge);
      }

      const actions = document.createElement("div");
      actions.className = "edit-badge-row";

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "mini-act-btn";
      renameBtn.textContent = "수정";
      renameBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
      renameBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openRenameModal(item.id);
      });

      const hideBtn = document.createElement("button");
      hideBtn.type = "button";
      hideBtn.className = "mini-act-btn del";
      hideBtn.textContent = "×";
      hideBtn.title = item.custom ? "삭제" : "숨기기";
      hideBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
      hideBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        removeOrHideCard(item.id);
      });

      actions.appendChild(renameBtn);
      actions.appendChild(hideBtn);
      card.appendChild(actions);

      card.addEventListener("pointerdown", (e) => {
        if (!isEditMode || isSelecting) return;
        if (e.button !== 0 && e.pointerType === "mouse") return;
        startDrag(e, item, card);
      });

      card.addEventListener("click", () => {
        if (dragSession && dragSession.moved) return;
        if (isSelecting) {
          if (item.type === "folder") {
            showToast("폴더는 선택할 수 없습니다");
            return;
          }
          if (selectedIds.has(item.id)) selectedIds.delete(item.id);
          else selectedIds.add(item.id);
          playClickTone();
          renderGrid();
          return;
        }
        if (isEditMode && item.type !== "folder") return;
        if (item.type === "folder") {
          if (openFolderId === item.id && document.getElementById("folderOpenModal").classList.contains("open")) return;
          playClickTone();
          openFolderModal(item.id);
          return;
        }
        launchCard(item);
      });

      launcherGrid.appendChild(card);
    });

    // FLIP 애니메이션 적용
    if (previousRects) {
      const cards = launcherGrid.querySelectorAll(".app-card");
      cards.forEach((card) => {
        const id = card.dataset.id;
        const prev = previousRects.get(id);
        if (!prev) return;
        const next = card.getBoundingClientRect();
        const dx = prev.left - next.left;
        const dy = prev.top - next.top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          card.style.transition = "none";
          card.style.transform = `translate(${dx}px, ${dy}px)`;
          requestAnimationFrame(() => {
            card.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
            card.style.transform = "";
          });
        }
      });
    }
  }

  function captureCardRects() {
    const map = new Map();
    launcherGrid.querySelectorAll(".app-card").forEach((card) => {
      map.set(card.dataset.id, card.getBoundingClientRect());
    });
    return map;
  }

  // 드래그 밀림 정렬 + 자동/수동 스크롤
  function startDrag(e, item, cardEl) {
    const rect = cardEl.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;

    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";
    ghost.style.width = rect.width + "px";
    ghost.style.height = rect.height + "px";
    ghost.style.left = rect.left + "px";
    ghost.style.top = rect.top + "px";
    ghost.style.setProperty("--ghost-color", item.color);

    const ghostTitle = document.createElement("div");
    ghostTitle.className = "card-title";
    ghostTitle.textContent = item.title;
    ghost.appendChild(ghostTitle);
    document.body.appendChild(ghost);

    cardEl.classList.add("dragging-source");
    lastPointerClient = { x: e.clientX, y: e.clientY };

    ghost.style.opacity = "0";
    dragSession = {
      draggedId: item.id,
      offsetX,
      offsetY,
      ghost,
      moved: false,
      startX: e.clientX,
      startY: e.clientY
    };

    startAutoScrollLoop();
  }

  function updateGhostPosition(clientX, clientY) {
    if (!dragSession) return;
    dragSession.ghost.style.left = (clientX - dragSession.offsetX) + "px";
    dragSession.ghost.style.top = (clientY - dragSession.offsetY) + "px";
  }

  function reorderByPointer(clientX, clientY) {
    if (!dragSession) return;
    const visible = state.items.filter((it) => !it.hidden);
    const currentIdx = visible.findIndex((it) => it.id === dragSession.draggedId);
    if (currentIdx === -1) return;

    const cards = Array.from(launcherGrid.querySelectorAll(".app-card"));
    if (!cards.length) return;

    let targetIdx = currentIdx;
    let bestDist = Infinity;

    cards.forEach((card, idx) => {
      const r = card.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dist = Math.hypot(clientX - cx, clientY - cy);
      if (dist < bestDist) {
        bestDist = dist;
        targetIdx = idx;
      }
    });

    if (targetIdx !== currentIdx) {
      dragSession.moved = true;
      const prevRects = captureCardRects();
      const movedObj = visible[currentIdx];
      visible.splice(currentIdx, 1);
      visible.splice(targetIdx, 0, movedObj);

      // 전체 state.items의 보이는 항목 순서를 갱신
      const hiddenQueue = state.items.filter((it) => it.hidden);
      const merged = [];
      let vPtr = 0;
      let hPtr = 0;
      for (let i = 0; i < state.items.length; i++) {
        if (state.items[i].hidden) {
          merged.push(hiddenQueue[hPtr++]);
        } else {
          merged.push(visible[vPtr++]);
        }
      }
      state.items = merged;
      saveState();
      renderGrid(prevRects);
    }
  }

  function startAutoScrollLoop() {
    stopAutoScrollLoop();
    const step = () => {
      if (!dragSession) return;
      const areaRect = gridScrollArea.getBoundingClientRect();
      const edgeZone = 64 * currentScale;
      const py = lastPointerClient.y;
      let delta = 0;

      if (py < areaRect.top + edgeZone) {
        const ratio = Math.min(1, (areaRect.top + edgeZone - py) / edgeZone);
        delta = -Math.ceil(3 + ratio * 14);
      } else if (py > areaRect.bottom - edgeZone) {
        const ratio = Math.min(1, (py - (areaRect.bottom - edgeZone)) / edgeZone);
        delta = Math.ceil(3 + ratio * 14);
      }

      if (delta !== 0 && gridScrollArea.scrollHeight > gridScrollArea.clientHeight) {
        gridScrollArea.scrollTop += delta;
        reorderByPointer(lastPointerClient.x, lastPointerClient.y);
      }
      autoScrollRaf = requestAnimationFrame(step);
    };
    autoScrollRaf = requestAnimationFrame(step);
  }

  function stopAutoScrollLoop() {
    if (autoScrollRaf) {
      cancelAnimationFrame(autoScrollRaf);
      autoScrollRaf = null;
    }
  }

  function finishDrag() {
    if (!dragSession) return;
    stopAutoScrollLoop();
    if (dragSession.ghost && dragSession.ghost.parentNode) {
      dragSession.ghost.parentNode.removeChild(dragSession.ghost);
    }
    const wasMoved = dragSession.moved;
    const draggedId = dragSession.draggedId;
    dragSession = null;
    renderGrid();
    if (wasMoved) {
      showToast("순서가 저장되었습니다");
    }
    setTimeout(() => {
      // 클릭 판정 방지용 짧은 딜레이 종료
    }, 0);
  }

  window.addEventListener("pointermove", (e) => {
    if (!dragSession) return;
    lastPointerClient = { x: e.clientX, y: e.clientY };
    if (!dragSession.moved && Math.hypot(e.clientX - dragSession.startX, e.clientY - dragSession.startY) < 8) return;
    dragSession.moved = true;
    dragSession.ghost.style.opacity = "";
    updateGhostPosition(e.clientX, e.clientY);
    reorderByPointer(e.clientX, e.clientY);
  });

  window.addEventListener("pointerup", finishDrag);
  window.addEventListener("pointercancel", finishDrag);

  // 드래그 중 마우스 휠 수동 스크롤 지원
  window.addEventListener(
    "wheel",
    (e) => {
      if (!dragSession) return;
      if (gridScrollArea.scrollHeight <= gridScrollArea.clientHeight) return;
      e.preventDefault();
      gridScrollArea.scrollTop += e.deltaY;
      reorderByPointer(lastPointerClient.x, lastPointerClient.y);
    },
    { passive: false }
  );

  gridScrollArea.addEventListener("scroll", () => {
    if (dragSession) {
      reorderByPointer(lastPointerClient.x, lastPointerClient.y);
    }
  });


  // 카드 실행 / 폴더 묶기

  // ---- 강제 복구 ----
  // 앱이 멈췄을 때: FORCE_CLEANUP 통지 -> iframe 제거 -> 라이브 서버 recover ->
  // SW 업데이트/SKIP_WAITING/구캐시 삭제 -> 저장소는 전체 보존하고 임시/세션/오류 캐시만 선택 정리 ->
  // 같은 카드를 ?_r= 캐시 우회 주소로 새 iframe에 재마운트한다.
  // 홈에서 실행하면 카드가 없으므로 정리 후 홈을 ?_r= 주소로 다시 연다.
  var LIVE_BASE = "https://childfirst-playroom-live.onrender.com";
  var currentAppUrl = null; // _r 없는 원래 카드 주소
  var forceRecovering = false;
  var recoverSeq = 0; // 재마운트 세대: 옛 onload/10초 타이머가 다음 복구를 풀지 않게 한다
  var recoverArmed = false;
  var recoverArmTimer = null;

  // 강제 복구 저장소 원칙: localStorage는 전체 보존한다.
  // 홈 설정·카드 배치·공용 QR 방 코드·블루투스/소리 설정·각 앱 설정·기록·명단·PIN은
  // 물론, 목록에 없는 새 앱/새 키도 지우지 않는다. 정리 대상은 키 이름에
  // 임시/세션/오류 캐시 구간(tmp·temp·session·error·err·cache)이 들어간 키뿐이다.
  // (화이트리스트 방식은 목록에 없는 앱 설정을 지워 버리므로 쓰지 않는다.
  //  "templates"처럼 구간이 아닌 부분 문자열은 매칭하지 않는다.)
  var RECOVER_KEEP_KEYS = new Set([
    "dojo-spec-session", // PIN 잠금 해제 세션: 수업 중 재입력 부담을 만들지 않게 보존
    "ifirst_face_unlocked", // 얼굴 출석 잠금 해제 세션: 위와 동일
    "ifirst_sound_toggles_v1" // 앱별 소리 토글(준비/시작 음성·출발/종료 휘슬·8초 카운트) 보존 보장
  ]);
  function recoverTransientKey(key) {
    if (!key || RECOVER_KEEP_KEYS.has(key)) return false;
    if (/(^|[_-])(tmp|temp|session|error|errors|err|cache)([_-]|$)/i.test(key)) return true;
    if (/(^|[_-])(tmp|temp|session|error|errors|err|cache)[A-Z0-9]/.test(key)) return true;
    return /(^|[_-])(Tmp|Temp|Session|Error|Errors|Err|Cache)([_A-Z0-9-]|$)/.test(key);
  }

  function recoverDelay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }
  // 멈춘 단계가 복구 전체를 막지 않게 시간 제한을 두고, 실패는 null로 넘긴다
  function recoverWithTimeout(promise, ms) {
    return Promise.race([
      Promise.resolve(promise).catch(function () { return null; }),
      recoverDelay(ms).then(function () { return null; })
    ]);
  }
  function stripRecoverParam(url) {
    try {
      var u = new URL(url, window.location.href);
      u.searchParams.delete("_r");
      return u.href;
    } catch (e) { return url; }
  }
  function ensureAppFrame(overlay) {
    var frame = document.getElementById("appFrame");
    if (frame) return frame;
    frame = document.createElement("iframe");
    frame.id = "appFrame";
    frame.title = "앱";
    frame.style.cssText = "width:100%;height:100%;border:0;display:block";
    frame.setAttribute("allow", "camera; microphone; fullscreen; autoplay");
    // 🔄 버튼보다 앞에 넣어 DOM 순서로도 버튼이 항상 위에 있게 한다
    var btn = document.getElementById("forceRecoverBtn");
    if (btn && btn.parentNode === overlay) overlay.insertBefore(frame, btn);
    else overlay.appendChild(frame);
    return frame;
  }
  function setAppLoading(text, show) {
    var loading = document.getElementById("appLoading");
    if (!loading) return;
    if (text) loading.textContent = text;
    loading.style.display = show ? "flex" : "none";
  }
  function disarmRecoverBtn() {
    recoverArmed = false;
    if (recoverArmTimer) { clearTimeout(recoverArmTimer); recoverArmTimer = null; }
    var btn = document.getElementById("forceRecoverBtn");
    if (btn && !forceRecovering) {
      btn.classList.remove("armed");
      btn.textContent = "🔄";
    }
  }
  function resetRecoverBtn() {
    disarmRecoverBtn();
    var btn = document.getElementById("forceRecoverBtn");
    if (btn) { btn.disabled = false; btn.classList.remove("armed"); btn.textContent = "🔄"; }
  }

  // 저장된 호스트 방 목록 (localStorage 정리 전에 수집한다)
  function collectRecoverTargets() {
    var knownApps = { referee: 1, sensor: 1, strike: 1, boss: 1, poomsae: 1, face: 1, relay: 1 };
    var targets = [];
    var seen = {};
    function add(app, raw) {
      if (!knownApps[app] || !raw) return;
      try {
        var saved = JSON.parse(raw);
        if (!saved || !/^[A-Z0-9]{4,10}$/.test(saved.room || "")) return;
        var id = app + "/" + saved.room;
        if (seen[id]) return;
        seen[id] = 1;
        targets.push({ app: app, room: saved.room, hostToken: saved.hostToken || null });
      } catch (e) {}
    }
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (key && key.indexOf("ifirst_live_host_") === 0) {
          add(key.slice("ifirst_live_host_".length), localStorage.getItem(key));
        }
      }
      add("sensor", localStorage.getItem("ifirst_shared_sensor_room_v1"));
    } catch (e) {}
    return targets;
  }

  function recoverFetch(url, options, ms) {
    var controller = ("AbortController" in window) ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, ms) : null;
    var opts = options || {};
    if (controller) opts.signal = controller.signal;
    return recoverWithTimeout(fetch(url, opts), ms + 500).then(function (res) {
      if (timer) clearTimeout(timer);
      return res;
    });
  }
  // 라이브 서버 recover: 방·호스트 토큰은 유지하고 멈춘 슬롯/상태만 정리하도록 요청한다.
  // 저장된 방이 없으면 서버를 깨우는 health 확인만 한다. 실패해도 복구는 계속한다.
  function recoverLiveServer(targets) {
    if (!targets.length) {
      return recoverFetch(LIVE_BASE + "/health", { method: "GET" }, 3000);
    }
    return Promise.all(targets.map(function (t) {
      return recoverFetch(
        LIVE_BASE + "/api/room/recover",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ app: t.app, room: t.room, hostToken: t.hostToken })
        },
        4000
      );
    }));
  }

  function recoverServiceWorker() {
    var steps = Promise.resolve();
    if ("serviceWorker" in navigator) {
      steps = steps.then(function () {
        return recoverWithTimeout(navigator.serviceWorker.getRegistration(), 3000);
      }).then(function (reg) {
        if (!reg) return null;
        return recoverWithTimeout(reg.update(), 4000).then(function () {
          var worker = reg.waiting || reg.installing;
          var waitInstalled = Promise.resolve();
          if (worker && worker.state !== "installed" && worker.state !== "activated") {
            waitInstalled = recoverWithTimeout(new Promise(function (resolve) {
              var onState = function () {
                if (worker.state === "installed" || worker.state === "activated" || worker.state === "redundant") {
                  worker.removeEventListener("statechange", onState);
                  resolve();
                }
              };
              worker.addEventListener("statechange", onState);
              onState();
            }), 3000);
          }
          return waitInstalled.then(function () {
            var target = reg.waiting || worker;
            try { if (target) target.postMessage({ type: "SKIP_WAITING" }); } catch (e) {}
          });
        });
      });
    }
    // 구캐시 삭제: 가장 새 버전 캐시만 남긴다 (오프라인 폴백 유지, 최신 파일은 네트워크 우선)
    return steps.then(function () {
      if (!("caches" in window)) return null;
      return recoverWithTimeout(caches.keys(), 3000).then(function (keys) {
        if (!keys || !keys.length) return null;
        var versionOf = function (key) {
          var m = /-v(\d+)$/.exec(key);
          return m ? Number(m[1]) : null;
        };
        var maxVersion = null;
        keys.forEach(function (key) {
          var v = versionOf(key);
          if (v !== null && (maxVersion === null || v > maxVersion)) maxVersion = v;
        });
        return Promise.all(keys.filter(function (key) {
          var v = versionOf(key);
          return v === null || v < maxVersion;
        }).map(function (key) {
          return recoverWithTimeout(caches.delete(key), 3000);
        }));
      });
    });
  }

  function cleanupStorageForRecover() {
    // localStorage 전체 보존이 원칙이라 임시/세션/오류 캐시 패턴 키만 선택 삭제한다.
    // sessionStorage도 같은 패턴만 지우고 PIN 잠금 해제 세션은 남긴다.
    [window.localStorage, window.sessionStorage].forEach(function (storage) {
      try {
        var keys = [];
        for (var i = 0; i < storage.length; i++) keys.push(storage.key(i));
        keys.forEach(function (key) {
          if (recoverTransientKey(key)) {
            try { storage.removeItem(key); } catch (e) {}
          }
        });
      } catch (e) {}
    });
    saveState(); // 홈 설정은 정리 후에도 반드시 남아 있게 다시 쓴다
  }

  function remountCard(url) {
    var overlay = document.getElementById("appOverlay");
    if (!overlay) { window.location.href = url; return; }
    var frame = ensureAppFrame(overlay);
    var seq = ++recoverSeq;
    var finished = false;
    var done = function () {
      if (finished || seq !== recoverSeq) return; // 옛 재마운트의 완료 신호는 무시
      finished = true;
      setAppLoading("불러오는 중…", false);
      forceRecovering = false;
      resetRecoverBtn();
    };
    frame.onload = done;
    setTimeout(done, 10000);
    setAppLoading("불러오는 중…", true);
    var u = new URL(url, window.location.href);
    u.searchParams.set("_r", String(Date.now()));
    frame.src = u.href;
    overlay.classList.add("open");
  }

  async function forceRecoverApp() {
    if (forceRecovering) return;
    forceRecovering = true;
    disarmRecoverBtn();
    var btn = document.getElementById("forceRecoverBtn");
    if (btn) { btn.disabled = true; btn.classList.remove("armed"); btn.textContent = "복구 중…"; }
    var overlay = document.getElementById("appOverlay");
    var frame = document.getElementById("appFrame");
    var url = currentAppUrl;
    if (!url && frame && frame.src && frame.src !== "about:blank") url = stripRecoverParam(frame.src);
    var targets = collectRecoverTargets();
    var remounted = false;
    try {
      if (overlay && overlay.classList.contains("open")) setAppLoading("복구 중…", true);
      // shared-sensor를 안 쓰는 앱의 음성도 남지 않게 홈에서 직접 끊는다
      try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
      // 1) 앱에 강제 정리 통지 후 잠깐 기다린다 (타이머·소켓·카메라 정리 기회)
      if (frame && frame.contentWindow) {
        try {
          frame.contentWindow.postMessage(
            { type: "FORCE_CLEANUP", source: "ifirst-home" },
            window.location.origin
          );
        } catch (e) {}
        await recoverDelay(250);
      }
      // 2) iframe 자체를 제거한다 (about:blank 재사용이 아님)
      if (frame) frame.remove();
      // 죽은 앱이 부모 창에 예약해 둔 대기 중 깨우기만 취소한다.
      // BtWake.cancelPending() 계약상 상시 절전 방지 오디오 스트림은 유지되며,
      // iframe 제거 후·재마운트 전에 호출해 정리 중 예약된 것까지 지우고
      // 새 카드가 예약할 깨우기와는 겹치지 않는다. FORCE_CLEANUP도 iframe에만
      // 보내므로 부모 창의 상시 스트림은 복구 내내 끊기지 않는다.
      try {
        if (window.BtWake && typeof window.BtWake.cancelPending === "function") {
          window.BtWake.cancelPending();
        }
      } catch (e) {}
      // 3) 라이브 서버 recover 호출
      await recoverLiveServer(targets);
      // 4) SW 업데이트 + SKIP_WAITING + 구캐시 삭제
      await recoverServiceWorker();
      // 5) 저장소 전체 보존, 임시/세션/오류 캐시만 선택 정리
      cleanupStorageForRecover();
      // 6) 같은 카드를 ?_r= 주소로 재마운트 (홈이면 홈을 ?_r=로 다시 연다)
      if (url) {
        currentAppUrl = url;
        remounted = true; // 로딩 완료(onload) 때 forceRecovering을 푼다
        remountCard(url);
      } else {
        remounted = true; // 이동이 끝날 때까지 잠금을 풀지 않는다 (중복 실행 방지)
        window.location.replace(window.location.pathname + "?_r=" + Date.now());
      }
    } catch (e) {
      if (url && !remounted) {
        remounted = true;
        try { remountCard(url); } catch (e2) { remounted = false; }
      }
    } finally {
      if (!remounted) {
        forceRecovering = false;
        resetRecoverBtn();
      }
    }
  }
  window.forceRecoverApp = forceRecoverApp;

  // 오버레이 🔄: 2단계 탭 (첫 탭 후 3초 안에 다시 눌러야 실행)
  var forceRecoverBtn = document.getElementById("forceRecoverBtn");
  if (forceRecoverBtn) {
    forceRecoverBtn.addEventListener("click", function () {
      if (forceRecovering) return;
      if (!recoverArmed) {
        recoverArmed = true;
        forceRecoverBtn.classList.add("armed");
        forceRecoverBtn.textContent = "🔄 한 번 더 눌러 복구";
        recoverArmTimer = setTimeout(disarmRecoverBtn, 3000);
        return;
      }
      disarmRecoverBtn();
      forceRecoverApp();
    });
  }

  function openApp(url) {
    if (forceRecovering) return;
    recoverSeq++; // 이전 재마운트의 늦은 완료 신호 무효화
    var overlay = document.getElementById("appOverlay");
    if (!overlay) { window.location.href = url; return; }
    var frame = ensureAppFrame(overlay);
    disarmRecoverBtn();
    currentAppUrl = stripRecoverParam(url);
    setAppLoading("불러오는 중…", true);
    frame.onload = function () { setAppLoading("불러오는 중…", false); };
    frame.src = url;
    overlay.classList.add("open");
  }
  function closeApp() {
    if (forceRecovering) return; // 복구 중에는 재마운트가 우선한다
    recoverSeq++;
    var overlay = document.getElementById("appOverlay");
    var frame = document.getElementById("appFrame");
    disarmRecoverBtn();
    currentAppUrl = null;
    if (overlay) overlay.classList.remove("open");
    if (frame) frame.src = "about:blank";
  }
  window.addEventListener("message", function (e) {
    if (e.data === "ifirst-close-app") closeApp();
  });

  function launchCard(item) {
    playClickTone();
    if (item.id === "card_default_1" || item.title === "수업 타이머") {
      openApp("./apps/class-timer/index.html");
      return;
    }
    if (item.id === "card_default_2" || item.title === "스톱워치") {
      openApp("./apps/stopwatch/index.html");
      return;
    }
    if (item.id === "card_default_22" || item.title === "주사위") {
      openApp("./apps/dice/index.html");
      return;
    }
    if (item.title === "제비뽑기" || (item.id === "card_default_20" && item.title !== "팀 나누기")) {
      openApp("./apps/draw-team/index.html?mode=draw");
      return;
    }
    if (item.title === "팀 나누기" || (item.id === "card_default_21" && item.title !== "제비뽑기")) {
      openApp("./apps/draw-team/index.html?mode=team");
      return;
    }
    if (item.title === "추첨·조편성") {
      openApp("./apps/draw-team/index.html");
      return;
    }
    if (item.id === "card_default_5" || item.title === "반응 도전") {
      openApp("./apps/reaction/index.html");
      return;
    }
    if (item.id === "card_default_4" || item.title === "폭탄 게임") {
      openApp("./apps/bomb/index.html");
      return;
    }
    if (item.id === "card_default_3" || item.title === "인터벌 타이머" || item.title === "인터벌") {
      openApp("./apps/interval/index.html");
      return;
    }
    if (item.id === "card_default_6" || item.title === "셔틀런") {
      openApp("./apps/shuttle-run/index.html");
      return;
    }
    if (item.id === "card_default_36" || item.title === "차량 추적") {
      openApp("./apps/vehicle-tracker/index.html");
      return;
    }
    if (item.id === "card_default_37" || item.title === "와이파이 QR") {
      openApp("./apps/wifi-qr/index.html");
      return;
    }
    if (item.id === "card_default_38" || item.title === "서킷") {
      openApp("./apps/circuit/index.html");
      return;
    }
    if (item.id === "card_default_7" || item.title === "줄넘기 왕중왕전" || item.title === "왕중왕전") {
      openApp("./apps/king-of-kings/index.html");
      return;
    }
    if (item.id === "card_default_39" || item.title === "운동 룰렛") {
      openApp("./apps/roulette/index.html");
      return;
    }
    if (item.id === "card_default_40" || item.title === "기본동작") {
      openApp("./apps/basic-motions/index.html");
      return;
    }
    if (item.id === "card_default_11" || item.title === "품새 배우기") {
      openApp("./apps/poomsae-learn/index.html");
      return;
    }
    if (item.id === "card_default_13" || item.title === "품새 퀴즈") {
      openApp("./apps/poomsae-quiz/index.html");
      return;
    }
    if (item.id === "card_default_14" || item.title === "듣고 맞추기") {
      openApp("./apps/poomsae-listen/index.html");
      return;
    }
    if (item.id === "card_default_15" || item.title === "보고 맞추기") {
      openApp("./apps/poomsae-look/index.html");
      return;
    }
    if (item.id === "card_default_12" || item.title === "유급자 필수동작" || item.title === "유급자 필수") {
      openApp("./apps/required-motions/index.html");
      return;
    }
    if (item.id === "card_default_41" || item.title === "띠 묶기") {
      openApp("./apps/tie-belt/index.html");
      return;
    }
    if (item.id === "card_default_42" || item.title === "도복 정리") {
      openApp("./apps/fold-dobok/index.html");
      return;
    }
    if (item.id === "card_default_9" || item.title === "타격 챌린지") {
      openApp("./apps/strike-challenge/index.html?v=122");
      return;
    }
    if (item.id === "card_default_10" || item.title === "심판 전광판") {
      openApp("./apps/referee-board/index.html");
      return;
    }
    if (item.id === "card_default_16" || item.title === "발차기 콤보") {
      openApp("./apps/kick-combo/index.html");
      return;
    }
    if (item.id === "card_default_43" || item.title === "보스 챌린지") {
      openApp("./apps/boss-challenge/index.html");
      return;
    }
    if (item.id === "card_default_44" || item.title === "기록실") {
      openApp("./apps/record-room/index.html");
      return;
    }
    if (item.id === "card_default_45" || item.title === "연간 타임라인") {
      openApp("./apps/annual-timeline/index.html");
      return;
    }
    if (item.id === "card_default_46" || item.title === "얼굴 출석") {
      openApp("./apps/face-attendance/index.html");
      return;
    }
    if (item.id === "card_default_47" || item.title === "품새 대회") {
      openApp("./apps/poomsae-tournament/index.html");
      return;
    }
    if (item.id === "card_default_48" || item.title === "카운트") {
      openApp("./apps/count/index.html");
      return;
    }
    if (item.id === "card_default_49" || item.title === "릴레이 배틀") {
      openApp("./apps/relay-battle/index.html");
      return;
    }
    if (item.id === "card_default_50" || item.title === "금고 털기") {
      openApp("./apps/safe-cracker/index.html");
      return;
    }
    if (item.id === "card_default_51" || item.title === "카드 짝 맞추기") {
      openApp("./apps/card-match/index.html");
      return;
    }
    if (item.id === "card_default_52" || item.title === "영역 배틀") {
      openApp("./apps/territory-battle/index.html");
      return;
    }
    if (item.id === "card_default_53" || item.title === "반응 대결") { openApp("./apps/kick-reaction/index.html"); return; }
    if (item.id === "card_default_54" || item.title === "무궁화 꽃이 피었습니다") { openApp("./apps/kick-mugunghwa/index.html"); return; }
    if (item.id === "card_default_55" || item.title === "목표 채우기") { openApp("./apps/kick-target/index.html"); return; }
    if (item.id === "card_default_56" || item.title === "구간 반복 플레이어") { openApp("./apps/video-looper/index.html"); return; }
    if (item.id === "card_default_25" || item.title === "스펙쌓기") {
      openApp("./apps/spec-records/index.html");
      return;
    }
    if (item.id === "card_default_26" || item.title === "출석 체크") {
      openApp("./apps/attendance-check/index.html");
      return;
    }
    if (item.id === "card_default_18" || item.title === "능력피구" || item.title === "능력 피구") {
      openApp("./apps/ability-dodgeball/index.html");
      return;
    }
    if (item.id === "card_default_19" || item.title === "몸으로 말해요") {
      openApp("./apps/charades/index.html");
      return;
    }
    showToast(`"${item.title}" 선택됨`);
  }

  const folderCreateModal = document.getElementById("folderCreateModal");
  const folderNameInput = document.getElementById("folderNameInput");
  const folderPalette = document.getElementById("folderPalette");
  const folderOpenModal = document.getElementById("folderOpenModal");
  const folderOpenTitle = document.getElementById("folderOpenTitle");
  const folderGrid = document.getElementById("folderGrid");
  const folderDissolveBtn = document.getElementById("folderDissolveBtn");

  function buildFolderPaletteUI() {
    folderPalette.innerHTML = "";
    PALETTE.forEach((hex) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "color-swatch" + (hex === selectedFolderColor ? " selected" : "");
      btn.style.background = hex;
      btn.addEventListener("click", () => {
        selectedFolderColor = hex;
        buildFolderPaletteUI();
      });
      folderPalette.appendChild(btn);
    });
  }

  function exitSelecting() {
    isSelecting = false;
    selectedIds.clear();
  }

  document.getElementById("folderSelectBtn").addEventListener("click", () => {
    isSelecting = true;
    selectedIds.clear();
    renderGrid();
    showToast("묶을 카드를 2개 이상 선택해 주세요");
  });

  document.getElementById("folderSelectCancelBtn").addEventListener("click", () => {
    exitSelecting();
    renderGrid();
  });

  document.getElementById("folderCreateOpenBtn").addEventListener("click", () => {
    if (selectedIds.size < 2) {
      showToast("카드를 2개 이상 선택해 주세요");
      return;
    }
    folderNameInput.value = "";
    selectedFolderColor = PALETTE[0];
    buildFolderPaletteUI();
    folderCreateModal.classList.add("open");
    setTimeout(() => folderNameInput.focus(), 40);
  });

  document.getElementById("cancelFolderCreateBtn").addEventListener("click", () => {
    folderCreateModal.classList.remove("open");
  });

  document.getElementById("confirmFolderCreateBtn").addEventListener("click", () => {
    const title = folderNameInput.value.trim();
    if (!title) {
      showToast("폴더명을 입력해 주세요");
      return;
    }
    const selected = state.items.filter((it) => selectedIds.has(it.id) && it.type !== "folder");
    if (selected.length < 2) {
      showToast("카드를 2개 이상 선택해 주세요");
      return;
    }
    const firstIdx = state.items.findIndex((it) => it.id === selected[0].id);
    const folder = {
      id: "folder_" + Date.now(),
      title,
      color: selectedFolderColor,
      hidden: false,
      custom: false,
      type: "folder",
      children: selected.map((it) => ({ ...it, hidden: false, type: "card" }))
    };
    state.items = state.items.filter((it) => !selectedIds.has(it.id));
    state.items.splice(Math.min(firstIdx, state.items.length), 0, folder);
    exitSelecting();
    saveState();
    renderGrid();
    folderCreateModal.classList.remove("open");
    showToast(`"${title}" 폴더를 만들었습니다`);
  });

  function openFolderModal(id) {
    const folder = state.items.find((it) => it.id === id && it.type === "folder");
    if (!folder) return;
    openFolderId = id;
    folderOpenTitle.textContent = folder.title;
    folderGrid.innerHTML = "";
    (folder.children || []).forEach((child) => {
      const cell = document.createElement("div");
      cell.className = "folder-inner-card";
      cell.style.setProperty("--card-color", child.color);
      const t = document.createElement("div");
      t.className = "card-title";
      t.textContent = child.title;
      cell.appendChild(t);
      if (isEditMode) {
        const outBtn = document.createElement("button");
        outBtn.type = "button";
        outBtn.className = "ctrl-btn";
        outBtn.style.height = "34px";
        outBtn.textContent = "꺼내기";
        outBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          takeOutOfFolder(folder.id, child.id);
        });
        cell.appendChild(outBtn);
      } else {
        cell.addEventListener("click", () => {
          folderOpenModal.classList.remove("open");
          launchCard(child);
        });
      }
      folderGrid.appendChild(cell);
    });
    folderDissolveBtn.style.display = isEditMode ? "" : "none";
    folderOpenModal.classList.add("open");
  }

  function takeOutOfFolder(folderId, childId) {
    const fIdx = state.items.findIndex((it) => it.id === folderId && it.type === "folder");
    if (fIdx === -1) return;
    const folder = state.items[fIdx];
    const cIdx = folder.children.findIndex((c) => c.id === childId);
    if (cIdx === -1) return;
    const [child] = folder.children.splice(cIdx, 1);
    child.hidden = false;
    child.type = "card";
    state.items.splice(fIdx, 0, child);
    const folderGone = folder.children.length === 0;
    if (folderGone) state.items.splice(fIdx + 1, 1);
    saveState();
    renderGrid();
    showToast(`"${child.title}" 카드를 꺼냈습니다`);
    if (folderGone) {
      folderOpenModal.classList.remove("open");
      openFolderId = null;
    } else {
      openFolderModal(folderId);
    }
  }

  document.getElementById("closeFolderBtn").addEventListener("click", () => {
    folderOpenModal.classList.remove("open");
    openFolderId = null;
  });

  folderDissolveBtn.addEventListener("click", () => {
    const fIdx = state.items.findIndex((it) => it.id === openFolderId && it.type === "folder");
    if (fIdx === -1) return;
    const folder = state.items[fIdx];
    const children = (folder.children || []).map((c) => ({ ...c, hidden: false, type: "card" }));
    state.items.splice(fIdx, 1, ...children);
    saveState();
    renderGrid();
    folderOpenModal.classList.remove("open");
    openFolderId = null;
    showToast("폴더를 풀었습니다");
  });

  // 이름 수정 / 추가 / 숨김 / 복원
  const renameModal = document.getElementById("renameModal");
  const renameInput = document.getElementById("renameInput");

  function openRenameModal(id) {
    const target = state.items.find((it) => it.id === id);
    if (!target) return;
    renamingId = id;
    renameInput.value = target.title;
    renameModal.classList.add("open");
    setTimeout(() => {
      renameInput.focus();
      renameInput.select();
    }, 40);
  }

  document.getElementById("cancelRenameBtn").addEventListener("click", () => {
    renameModal.classList.remove("open");
    renamingId = null;
  });

  document.getElementById("saveRenameBtn").addEventListener("click", () => {
    if (!renamingId) return;
    const nextName = renameInput.value.trim();
    if (!nextName) {
      showToast("이름을 입력해 주세요");
      return;
    }
    const target = state.items.find((it) => it.id === renamingId);
    if (target) {
      target.title = nextName;
      saveState();
      renderGrid();
      showToast("이름이 수정되었습니다");
    }
    renameModal.classList.remove("open");
    renamingId = null;
  });

  renameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      document.getElementById("saveRenameBtn").click();
    }
  });

  function removeOrHideCard(id) {
    const idx = state.items.findIndex((it) => it.id === id);
    if (idx === -1) return;
    const target = state.items[idx];
    if (target.custom) {
      state.items.splice(idx, 1);
      showToast("추가한 카드를 삭제했습니다");
    } else {
      target.hidden = true;
      showToast("카드를 숨겼습니다");
    }
    saveState();
    renderGrid();
  }

  // 새 카드 추가
  const addCardModal = document.getElementById("addCardModal");
  const newCardTitleInput = document.getElementById("newCardTitleInput");
  const newCardPalette = document.getElementById("newCardPalette");

  function buildPaletteUI() {
    newCardPalette.innerHTML = "";
    PALETTE.forEach((hex) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "color-swatch" + (hex === selectedNewColor ? " selected" : "");
      btn.style.background = hex;
      btn.addEventListener("click", () => {
        selectedNewColor = hex;
        buildPaletteUI();
      });
      newCardPalette.appendChild(btn);
    });
  }

  document.getElementById("addCardBtn").addEventListener("click", () => {
    newCardTitleInput.value = "";
    selectedNewColor = PALETTE[0];
    buildPaletteUI();
    addCardModal.classList.add("open");
    setTimeout(() => newCardTitleInput.focus(), 40);
  });

  document.getElementById("cancelAddCardBtn").addEventListener("click", () => {
    addCardModal.classList.remove("open");
  });

  document.getElementById("confirmAddCardBtn").addEventListener("click", () => {
    const title = newCardTitleInput.value.trim();
    if (!title) {
      showToast("기능명을 입력해 주세요");
      return;
    }
    state.items.push({
      id: "card_custom_" + Date.now(),
      title,
      color: selectedNewColor,
      hidden: false,
      custom: true,
      type: "card"
    });
    saveState();
    renderGrid();
    addCardModal.classList.remove("open");
    showToast("새 카드를 추가했습니다");
  });

  // 숨긴 카드 보관함
  const hiddenModal = document.getElementById("hiddenModal");
  const hiddenListContainer = document.getElementById("hiddenListContainer");

  function openHiddenModal() {
    const hiddenItems = state.items.filter((it) => it.hidden);
    hiddenListContainer.innerHTML = "";
    if (!hiddenItems.length) {
      const empty = document.createElement("div");
      empty.className = "modal-desc";
      empty.textContent = "숨긴 카드가 없습니다.";
      hiddenListContainer.appendChild(empty);
    } else {
      hiddenItems.forEach((it) => {
        const row = document.createElement("div");
        row.className = "hidden-item";

        const nameSpan = document.createElement("span");
        nameSpan.textContent = it.title;
        nameSpan.style.fontWeight = "700";

        const restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "ctrl-btn primary";
        restoreBtn.style.height = "32px";
        restoreBtn.style.padding = "0 12px";
        restoreBtn.textContent = "복원";
        restoreBtn.addEventListener("click", () => {
          it.hidden = false;
          saveState();
          renderGrid();
          openHiddenModal();
          showToast(`"${it.title}" 복원됨`);
        });

        row.appendChild(nameSpan);
        row.appendChild(restoreBtn);
        hiddenListContainer.appendChild(row);
      });
    }
    hiddenModal.classList.add("open");
  }

  document.getElementById("hiddenManageBtn").addEventListener("click", openHiddenModal);
  document.getElementById("modalHiddenBtn").addEventListener("click", () => {
    settingsModal.classList.remove("open");
    openHiddenModal();
  });

  document.getElementById("restoreAllHiddenBtn").addEventListener("click", () => {
    state.items.forEach((it) => {
      it.hidden = false;
    });
    saveState();
    renderGrid();
    openHiddenModal();
    showToast("숨긴 카드를 모두 복원했습니다");
  });

  document.getElementById("closeHiddenBtn").addEventListener("click", () => {
    hiddenModal.classList.remove("open");
  });

  // 기본값 복원
  const resetModal = document.getElementById("resetModal");

  function openResetModal() {
    resetModal.classList.add("open");
  }

  document.getElementById("resetDefaultBtn").addEventListener("click", openResetModal);
  document.getElementById("modalResetBtn").addEventListener("click", () => {
    settingsModal.classList.remove("open");
    openResetModal();
  });

  document.getElementById("cancelResetBtn").addEventListener("click", () => {
    resetModal.classList.remove("open");
  });

  document.getElementById("confirmResetBtn").addEventListener("click", () => {
    const keep = {
      soundOn: state.soundOn, tvPad: state.tvPad, cardFontSize: state.cardFontSize,
      fxVolume: state.fxVolume, wakeLockOn: state.wakeLockOn, preTickOn: state.preTickOn,
      ttsVoiceName: state.ttsVoiceName, ttsRate: state.ttsRate, ttsVolume: state.ttsVolume
    };
    state = Object.assign(buildDefaultState(), keep);
    exitSelecting();
    folderOpenModal.classList.remove("open");
    openFolderId = null;
    saveState();
    renderGrid();
    resetModal.classList.remove("open");
    showToast("기본값으로 복원되었습니다");
  });

  // 상단 제어 버튼 이벤트
  document.getElementById("soundBtn").addEventListener("click", () => {
    state.soundOn = !state.soundOn;
    saveState();
    syncTopControls();
    if (window.BtWake && typeof window.BtWake.refreshSoundOn === "function") {
      try { window.BtWake.refreshSoundOn(); } catch (e) {}
    }
    playClickTone();
    showToast(state.soundOn ? "소리 켜짐" : "소리 끔");
  });

  document.getElementById("tvPadBtn").addEventListener("click", () => {
    state.tvPad = !state.tvPad;
    saveState();
    renderGrid();
    fitStage();
    showToast(state.tvPad ? "TV 여백 켬" : "TV 여백 끔");
  });

  // 화면 꺼짐 방지 (Wake Lock + 무음 2x2 캔버스 비디오 폴백)
  // Wake Lock API가 없거나 거절된 기기에서는 무음 비디오를 재생해 화면이 꺼지지 않게 한다.
  // 앱은 홈 안 iframe으로 열리므로 홈의 화면 유지만으로 수업 중 전체가 유지된다.
  let wakeLockSentinel = null;
  let wakeFallbackVideo = null;
  let wakeFallbackTimer = null;
  function startWakeFallback() {
    if (!state.wakeLockOn || document.visibilityState !== "visible") return;
    try {
      if (!wakeFallbackVideo) {
        const canvas = document.createElement("canvas");
        canvas.width = 2; canvas.height = 2;
        const g = canvas.getContext("2d");
        if (g) { g.fillStyle = "#000"; g.fillRect(0, 0, 2, 2); }
        if (!canvas.captureStream) return;
        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.setAttribute("playsinline", "");
        video.style.cssText = "position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1";
        video.srcObject = canvas.captureStream(1);
        document.body.appendChild(video);
        wakeFallbackVideo = video;
      }
      const playPromise = wakeFallbackVideo.play();
      if (playPromise && playPromise.catch) playPromise.catch(() => {});
      if (!wakeFallbackTimer) {
        wakeFallbackTimer = setInterval(() => {
          if (!state.wakeLockOn) { stopWakeFallback(); return; }
          if (document.visibilityState === "visible" && wakeFallbackVideo && wakeFallbackVideo.paused) {
            const pr = wakeFallbackVideo.play();
            if (pr && pr.catch) pr.catch(() => {});
          }
        }, 15000);
      }
    } catch (e) {}
  }
  function stopWakeFallback() {
    if (wakeFallbackTimer) { clearInterval(wakeFallbackTimer); wakeFallbackTimer = null; }
    if (wakeFallbackVideo) {
      try { wakeFallbackVideo.pause(); } catch (e) {}
      try { wakeFallbackVideo.remove(); } catch (e) {}
      wakeFallbackVideo = null;
    }
  }
  async function requestWakeLock() {
    if (!state.wakeLockOn || document.visibilityState !== "visible") return;
    if (!("wakeLock" in navigator)) { startWakeFallback(); return; }
    if (wakeLockSentinel) return;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      if (!state.wakeLockOn) { try { await sentinel.release(); } catch (e) {} return; }
      wakeLockSentinel = sentinel;
      wakeLockSentinel.addEventListener("release", () => {
        if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
        if (state.wakeLockOn && document.visibilityState === "visible") startWakeFallback();
      });
    } catch (e) { wakeLockSentinel = null; startWakeFallback(); }
  }
  async function releaseWakeLock() {
    stopWakeFallback();
    if (wakeLockSentinel) {
      try { await wakeLockSentinel.release(); } catch (e) {}
      wakeLockSentinel = null;
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") requestWakeLock();
  });
  document.addEventListener("pointerdown", () => { requestWakeLock(); }, { capture: true });
  requestWakeLock();
  const wakeLockBtnEl = document.getElementById("wakeLockBtn");
  if (wakeLockBtnEl) wakeLockBtnEl.addEventListener("click", () => {
    state.wakeLockOn = !state.wakeLockOn;
    saveState();
    syncTopControls();
    if (state.wakeLockOn) requestWakeLock(); else releaseWakeLock();
    showToast(state.wakeLockOn ? "화면 유지 켬" : "화면 유지 끔");
  });

    if (window.matchMedia && (window.matchMedia("(display-mode: fullscreen)").matches || window.matchMedia("(display-mode: standalone)").matches)) {
    var fsBtn = document.getElementById("fullscreenBtn");
    if (fsBtn) fsBtn.style.display = "none";
  }
  document.getElementById("fullscreenBtn").addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) {
        await (window.__fsKeep&&window.__fsKeep.setWanted(true),document.documentElement.requestFullscreen());
      } else {
        await (window.__fsKeep&&window.__fsKeep.setWanted(false),document.exitFullscreen());
      }
    } catch (e) {
      showToast("전체화면 전환을 지원하지 않는 환경입니다");
    }
  });

  // 홈 복구 버튼: 탭하면 강제 복구, 3초 길게 누르면 단순 새로고침
  (function () {
    var refreshBtn = document.getElementById("refreshBtn");
    if (!refreshBtn) return;
    var pressTimer = null;
    var hintTimer = null;
    var longPressed = false;
    var defaultLabel = refreshBtn.textContent;
    function clearPress() {
      if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
      if (hintTimer) { clearTimeout(hintTimer); hintTimer = null; }
      refreshBtn.textContent = defaultLabel;
    }
    refreshBtn.addEventListener("pointerdown", function () {
      longPressed = false;
      clearPress();
      hintTimer = setTimeout(function () { refreshBtn.textContent = "새로고침…"; }, 600);
      pressTimer = setTimeout(function () {
        longPressed = true;
        clearPress();
        location.reload();
      }, 3000);
    });
    refreshBtn.addEventListener("pointerup", clearPress);
    refreshBtn.addEventListener("pointercancel", clearPress);
    refreshBtn.addEventListener("pointerleave", clearPress);
    refreshBtn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    refreshBtn.addEventListener("click", function () {
      if (longPressed) { longPressed = false; return; }
      forceRecoverApp();
    });
  })();

  const settingsModal = document.getElementById("settingsModal");
  document.getElementById("settingsBtn").addEventListener("click", () => {
    populateTtsVoices();
    syncTtsSettings();
    syncBtWakeFromModule();
    renderBtWakeUI();
    settingsModal.classList.add("open");
    startBtKeepPolling();
  });
  document.getElementById("closeSettingsBtn").addEventListener("click", () => {
    settingsModal.classList.remove("open");
    stopBtKeepPolling();
  });

  // 블루투스 스피커 깨우기 설정 (assets/bt-wake.js의 window.BtWake 계약; 모듈이 없어도 UI는 깨지지 않는다)
  var btUiSettings = { mode: "off", keepLevel: "mid", warmLead: 0.5, signalType: "tick", signalLead: 0.5 };
  var btKeepPollTimer = null;
  function btWakeModule() {
    return (window.BtWake && typeof window.BtWake === "object") ? window.BtWake : null;
  }
  function syncBtWakeFromModule() {
    var m = btWakeModule();
    if (m && typeof m.getSettings === "function") {
      try {
        var s = m.getSettings();
        if (s) btUiSettings = Object.assign({}, btUiSettings, s);
      } catch (e) {}
    }
  }
  function markBtButtons(selector, isOn) {
    document.querySelectorAll(selector).forEach((btn) => {
      var on = isOn(btn);
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function renderBtWakeUI() {
    markBtButtons("[data-bt-mode]", (btn) => btn.getAttribute("data-bt-mode") === btUiSettings.mode);
    var detailIds = { off: "btDetailOff", keep: "btDetailKeep", warm: "btDetailWarm", signal: "btDetailSignal" };
    Object.keys(detailIds).forEach((mode) => {
      var el = document.getElementById(detailIds[mode]);
      if (el) el.hidden = mode !== btUiSettings.mode;
    });
    markBtButtons("[data-bt-keep-level]", (btn) => btn.getAttribute("data-bt-keep-level") === btUiSettings.keepLevel);
    markBtButtons("[data-bt-signal-type]", (btn) => btn.getAttribute("data-bt-signal-type") === btUiSettings.signalType);
    markBtButtons("[data-bt-warm-lead]", (btn) => Math.abs(Number(btn.getAttribute("data-bt-warm-lead")) - Number(btUiSettings.warmLead)) < 0.001);
    markBtButtons("[data-bt-signal-lead]", (btn) => Math.abs(Number(btn.getAttribute("data-bt-signal-lead")) - Number(btUiSettings.signalLead)) < 0.001);
    updateBtKeepState();
  }
  function updateBtKeepState() {
    var el = document.getElementById("btKeepState");
    if (!el) return;
    var st = "off";
    var m = btWakeModule();
    if (m && typeof m.keepState === "function") {
      try { st = m.keepState(); } catch (e) {}
    }
    var label = st === "on" ? "🟢 작동 중" : st === "waiting-touch" ? "🟡 화면 터치 시 시작" : "⚪ 꺼짐";
    if (el.textContent !== label) el.textContent = label;
  }
  function applyBtWakeSettings(partial) {
    btUiSettings = Object.assign({}, btUiSettings, partial);
    var m = btWakeModule();
    if (m && typeof m.setSettings === "function") {
      try { m.setSettings(partial); } catch (e) {}
    }
    syncBtWakeFromModule();
    renderBtWakeUI();
  }
  function startBtKeepPolling() {
    stopBtKeepPolling();
    updateBtKeepState();
    btKeepPollTimer = setInterval(() => {
      if (!settingsModal.classList.contains("open")) { stopBtKeepPolling(); return; }
      updateBtKeepState();
    }, 700);
  }
  function stopBtKeepPolling() {
    if (btKeepPollTimer) { clearInterval(btKeepPollTimer); btKeepPollTimer = null; }
  }
  document.querySelectorAll("[data-bt-mode]").forEach((btn) => {
    btn.addEventListener("click", () => applyBtWakeSettings({ mode: btn.getAttribute("data-bt-mode") }));
  });
  document.querySelectorAll("[data-bt-keep-level]").forEach((btn) => {
    btn.addEventListener("click", () => applyBtWakeSettings({ keepLevel: btn.getAttribute("data-bt-keep-level") }));
  });
  document.querySelectorAll("[data-bt-signal-type]").forEach((btn) => {
    btn.addEventListener("click", () => applyBtWakeSettings({ signalType: btn.getAttribute("data-bt-signal-type") }));
  });
  document.querySelectorAll("[data-bt-warm-lead]").forEach((btn) => {
    btn.addEventListener("click", () => applyBtWakeSettings({ warmLead: Number(btn.getAttribute("data-bt-warm-lead")) }));
  });
  document.querySelectorAll("[data-bt-signal-lead]").forEach((btn) => {
    btn.addEventListener("click", () => applyBtWakeSettings({ signalLead: Number(btn.getAttribute("data-bt-signal-lead")) }));
  });
  var btTestBtn = document.getElementById("btTestBtn");
  if (btTestBtn) btTestBtn.addEventListener("click", () => {
    var m = btWakeModule();
    if (m && typeof m.testPlay === "function") {
      try { m.testPlay(); } catch (e) {}
    } else {
      showToast("깨우기 모듈을 불러오지 못했습니다");
    }
  });
  syncBtWakeFromModule();
  renderBtWakeUI();

  document.getElementById("enterEditModeBtn").addEventListener("click", () => {
    settingsModal.classList.remove("open");
    isEditMode = true;
    renderGrid();
    showToast("편집 모드가 켜졌습니다");
  });

  document.getElementById("doneEditBtn").addEventListener("click", () => {
    isEditMode = false;
    exitSelecting();
    saveState();
    renderGrid();
    showToast("편집이 완료되었습니다");
  });


  // 카드명 글자크기 / 웹앱 설치
  function setCardFontSize(next) {
    state.cardFontSize = Math.min(24, Math.max(13, Math.round(next)));
    saveState();
    syncTopControls();
  }
  document.getElementById("fontMinusBtn").addEventListener("click", () => setCardFontSize(state.cardFontSize - 1));
  document.getElementById("fontPlusBtn").addEventListener("click", () => setCardFontSize(state.cardFontSize + 1));
  document.getElementById("fontResetBtn").addEventListener("click", () => setCardFontSize(16));

  // 효과음 볼륨
  function syncFxVolume() {
    var el = document.getElementById("fxVolumeValue");
    if (el) el.textContent = Math.round(state.fxVolume * 100) + "%";
  }
  function setFxVolume(next) {
    state.fxVolume = Math.min(2, Math.max(0.5, Math.round(next * 10) / 10));
    saveState();
    syncFxVolume();
    if (window.FxSound) FxSound.whistle();
  }
  var fxMinus = document.getElementById("fxMinusBtn");
  var fxPlus = document.getElementById("fxPlusBtn");
  // 예비 틱음 토글은 블루투스 깨우기 ③ 예비 신호음으로 통합되어 제거됨 (state.preTickOn 저장값은 유지)
  if (fxMinus) fxMinus.addEventListener("click", () => setFxVolume(state.fxVolume - 0.1));
  if (fxPlus) fxPlus.addEventListener("click", () => setFxVolume(state.fxVolume + 0.1));
  syncFxVolume();

  // 음성 안내 세부 설정 (목소리·속도·볼륨, assets/tts.js가 모든 앱 TTS에 공통 반영)
  function populateTtsVoices() {
    var sel = document.getElementById("ttsVoiceSelect");
    if (!sel || !("speechSynthesis" in window)) return;
    var voices = window.speechSynthesis.getVoices() || [];
    var sorted = voices.slice().sort((a, b) => {
      var ak = /^ko/i.test(a.lang || "") ? 0 : 1;
      var bk = /^ko/i.test(b.lang || "") ? 0 : 1;
      return ak - bk || String(a.name).localeCompare(String(b.name));
    });
    sel.innerHTML = "";
    var def = document.createElement("option");
    def.value = "";
    def.textContent = "기기 기본 목소리";
    sel.appendChild(def);
    sorted.forEach((v) => {
      var opt = document.createElement("option");
      opt.value = v.name;
      opt.textContent = v.name + (v.lang ? " (" + v.lang + ")" : "");
      sel.appendChild(opt);
    });
    sel.value = state.ttsVoiceName || "";
    if (sel.value !== (state.ttsVoiceName || "")) sel.value = "";
  }
  function syncTtsSettings() {
    var rateEl = document.getElementById("ttsRateValue");
    var volEl = document.getElementById("ttsVolumeValue");
    if (rateEl) rateEl.textContent = state.ttsRate.toFixed(1) + "배";
    if (volEl) volEl.textContent = Math.round(state.ttsVolume * 100) + "%";
  }
  var ttsVoiceSelect = document.getElementById("ttsVoiceSelect");
  if (ttsVoiceSelect) ttsVoiceSelect.addEventListener("change", () => {
    state.ttsVoiceName = ttsVoiceSelect.value;
    saveState();
  });
  function setTtsRate(next) {
    state.ttsRate = Math.min(1.5, Math.max(0.7, Math.round(next * 10) / 10));
    saveState();
    syncTtsSettings();
  }
  function setTtsVolume(next) {
    state.ttsVolume = Math.min(1, Math.max(0, Math.round(next * 10) / 10));
    saveState();
    syncTtsSettings();
  }
  var ttsRateMinus = document.getElementById("ttsRateMinusBtn");
  var ttsRatePlus = document.getElementById("ttsRatePlusBtn");
  var ttsVolumeMinus = document.getElementById("ttsVolumeMinusBtn");
  var ttsVolumePlus = document.getElementById("ttsVolumePlusBtn");
  if (ttsRateMinus) ttsRateMinus.addEventListener("click", () => setTtsRate(state.ttsRate - 0.1));
  if (ttsRatePlus) ttsRatePlus.addEventListener("click", () => setTtsRate(state.ttsRate + 0.1));
  if (ttsVolumeMinus) ttsVolumeMinus.addEventListener("click", () => setTtsVolume(state.ttsVolume - 0.1));
  if (ttsVolumePlus) ttsVolumePlus.addEventListener("click", () => setTtsVolume(state.ttsVolume + 0.1));
  var ttsPreviewBtn = document.getElementById("ttsPreviewBtn");
  if (ttsPreviewBtn) ttsPreviewBtn.addEventListener("click", () => {
    if (!("speechSynthesis" in window)) { showToast("이 기기는 음성 안내를 지원하지 않습니다"); return; }
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance("준비, 시작");
      u.lang = "ko-KR";
      window.speechSynthesis.speak(u);
    } catch (e) {}
  });
  if ("speechSynthesis" in window && window.speechSynthesis.addEventListener) {
    window.speechSynthesis.addEventListener("voiceschanged", populateTtsVoices);
  }
  populateTtsVoices();
  syncTtsSettings();

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    showToast("웹앱이 설치되었습니다");
  });
  document.getElementById("installAppBtn").addEventListener("click", async () => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    if (standalone) {
      showToast("이미 앱으로 실행 중입니다");
      return;
    }
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      try { await deferredInstallPrompt.userChoice; } catch (e) {}
      deferredInstallPrompt = null;
      return;
    }
    showToast("브라우저 메뉴에서 홈 화면에 추가를 눌러주세요");
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  // 초기 렌더
  fitStage();
  renderGrid();
})();
