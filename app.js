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
    "도장 규칙", "준비 운동", "마무리 스트레칭", "호신술 안내", "겨루기 안내", "공지 보드", "자유 활동"
  ];

  function buildDefaultState() {
    const items = DEFAULT_TITLES.map((title, idx) => ({
      id: "card_default_" + (idx + 1),
      title,
      color: PALETTE[idx % PALETTE.length],
      hidden: false,
      custom: false
    }));
    return {
      items,
      soundOn: true,
      tvPad: false
    };
  }

  let state = loadState();
  let isEditMode = false;
  let currentScale = 1;
  let renamingId = null;
  let selectedNewColor = PALETTE[0];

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
  const toastEl = document.getElementById("toast");

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return buildDefaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.items)) return buildDefaultState();
      return {
        items: parsed.items,
        soundOn: parsed.soundOn !== false,
        tvPad: Boolean(parsed.tvPad)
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

    const hiddenCount = state.items.filter((it) => it.hidden).length;
    hiddenManageBtn.textContent = `숨긴 카드 (${hiddenCount})`;

    normalTopBar.style.display = isEditMode ? "none" : "flex";
    editTopBar.style.display = isEditMode ? "flex" : "none";
    stage.classList.toggle("editing", isEditMode);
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
      card.className = "app-card";
      card.dataset.id = item.id;
      card.style.setProperty("--card-color", item.color);

      if (dragSession && dragSession.draggedId === item.id) {
        card.classList.add("dragging-source");
      }

      const titleEl = document.createElement("div");
      titleEl.className = "card-title";
      titleEl.textContent = item.title;
      card.appendChild(titleEl);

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
        if (!isEditMode) return;
        if (e.button !== 0 && e.pointerType === "mouse") return;
        startDrag(e, item, card);
      });

      card.addEventListener("click", () => {
        if (isEditMode) return;
        if (dragSession && dragSession.moved) return;
        playClickTone();
        showToast(`"${item.title}" 선택됨`);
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

    dragSession = {
      draggedId: item.id,
      offsetX,
      offsetY,
      ghost,
      moved: false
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
    dragSession.moved = true;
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
      custom: true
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
    const keepSound = state.soundOn;
    const keepTv = state.tvPad;
    state = buildDefaultState();
    state.soundOn = keepSound;
    state.tvPad = keepTv;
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

  document.getElementById("fullscreenBtn").addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (e) {
      showToast("전체화면 전환을 지원하지 않는 환경입니다");
    }
  });

  document.getElementById("refreshBtn").addEventListener("click", () => {
    location.reload();
  });

  const settingsModal = document.getElementById("settingsModal");
  document.getElementById("settingsBtn").addEventListener("click", () => {
    settingsModal.classList.add("open");
  });
  document.getElementById("closeSettingsBtn").addEventListener("click", () => {
    settingsModal.classList.remove("open");
  });

  document.getElementById("enterEditModeBtn").addEventListener("click", () => {
    settingsModal.classList.remove("open");
    isEditMode = true;
    renderGrid();
    showToast("편집 모드가 켜졌습니다");
  });

  document.getElementById("doneEditBtn").addEventListener("click", () => {
    isEditMode = false;
    saveState();
    renderGrid();
    showToast("편집이 완료되었습니다");
  });

  // 초기 렌더
  fitStage();
  renderGrid();
})();
