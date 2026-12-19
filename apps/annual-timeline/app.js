(function () {
  "use strict";
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_annual_timeline_v1";
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});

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
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1800);
  }
  function tone(freq, durMs) {
    if (!soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = tone._ctx || (tone._ctx = new AC());
      if (ctx.state === "suspended") ctx.resume();
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.09, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + durMs / 1000 + 0.02);
    } catch (e) {}
  }

  const CATEGORIES = [
    { name: "행사", color: "#4ea8de" },
    { name: "대회", color: "#ef476f" },
    { name: "체험학습", color: "#52b788" },
    { name: "심사", color: "#ffd166" },
    { name: "기타", color: "#a78bfa" }
  ];
  const REACTIONS = { good: "😄 좋음", normal: "🙂 보통", bad: "😕 아쉬움" };
  const catColor = (name) => (CATEGORIES.find((c) => c.name === name) || CATEGORIES[4]).color;

  // ===== 데이터 =====
  let store = { pin: "0000", capacity: 100, scriptUrl: "", years: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && typeof saved === "object") {
      store.pin = String(saved.pin || "0000");
      store.capacity = Math.max(1, Number(saved.capacity) || 100);
      store.scriptUrl = String(saved.scriptUrl || "");
      store.years = saved.years && typeof saved.years === "object" ? saved.years : {};
    }
  } catch (e) {}

  const now = new Date();
  let year = now.getFullYear();
  let admin = false;
  let statusFilter = "all"; // all | done | planned
  let categoryFilter = "전체";
  let editingId = null;

  const eventsOf = (y) => (Array.isArray(store.years[String(y)]) ? store.years[String(y)] : []);
  function setEvents(y, events) { store.years[String(y)] = events; }

  const syncTimers = {};
  function save(syncYear) {
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {}
    if (store.scriptUrl && syncYear != null) {
      clearTimeout(syncTimers[syncYear]);
      syncTimers[syncYear] = setTimeout(() => pushToSheet(syncYear), 600);
    }
    renderSyncStatus();
  }
  function pushToSheet(y) {
    if (!store.scriptUrl) return;
    try {
      fetch(store.scriptUrl, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "timeline-save", year: y, events: eventsOf(y) })
      }).then(() => showToast("구글 시트에 저장 전송 완료")).catch(() => showToast("시트 저장 전송 실패 — 로컬에는 저장됨"));
    } catch (e) {}
  }
  function renderSyncStatus() {
    const text = store.scriptUrl ? "☁ 구글 시트 연동 켜짐" : "로컬 저장만 사용 중";
    $("syncStatus").textContent = text;
    $("settingsSyncStatus").textContent = store.scriptUrl
      ? "☁ 구글 시트 연동 켜짐 — 저장할 때 자동 전송됩니다."
      : "로컬 저장만 사용 중 — Apps Script 주소를 넣으면 구글 시트에도 저장됩니다.";
  }

  // ===== 렌더 =====
  function summary(events) {
    const done = events.filter((e) => e.status === "done");
    const planned = events.filter((e) => e.status !== "done");
    const withPeople = done.filter((e) => Number.isFinite(Number(e.participants)) && e.participants !== null && e.participants !== "");
    const totalPeople = withPeople.reduce((a, e) => a + Number(e.participants), 0);
    const avgRate = withPeople.length
      ? Math.round(withPeople.reduce((a, e) => a + (Number(e.participants) / store.capacity) * 100, 0) / withPeople.length)
      : null;
    return { done: done.length, planned: planned.length, totalPeople, avgRate };
  }
  function passesFilter(e) {
    if (statusFilter !== "all" && e.status !== statusFilter) return false;
    if (categoryFilter !== "전체" && e.category !== categoryFilter) return false;
    return true;
  }
  function fmtDate(dateStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || "");
    return m ? `${Number(m[2])}월 ${Number(m[3])}일` : (dateStr || "");
  }

  function render() {
    $("yearLabel").textContent = year + "년";
    $("modeBtn").textContent = admin ? "📺 큰화면 모드" : "🔒 회의 모드";
    $("settingsBtn").style.display = admin ? "" : "none";
    const events = eventsOf(year);
    const s = summary(events);
    $("summaryChips").innerHTML = "";
    [
      ["완료", s.done + "개"],
      ["진행/예정", s.planned + "개"],
      ["누적 참여", s.totalPeople + "명"],
      ["평균 참여율", s.avgRate == null ? "-" : s.avgRate + "%"]
    ].forEach(([label, value]) => {
      const chip = document.createElement("span");
      chip.className = "summary-chip";
      chip.textContent = label + " ";
      const b = document.createElement("b");
      b.textContent = value;
      chip.appendChild(b);
      $("summaryChips").appendChild(chip);
    });
    renderFilters();
    renderGrid(events);
    renderSyncStatus();
  }

  function renderFilters() {
    const sf = $("statusFilter");
    sf.innerHTML = "";
    [["all", "전체"], ["done", "완료"], ["planned", "진행/예정"]].forEach(([value, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "filter-btn" + (statusFilter === value ? " selected" : "");
      btn.textContent = label;
      btn.addEventListener("click", () => { statusFilter = value; render(); });
      sf.appendChild(btn);
    });
    const cf = $("categoryFilter");
    cf.innerHTML = "";
    ["전체"].concat(CATEGORIES.map((c) => c.name)).forEach((name) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "filter-btn" + (categoryFilter === name ? " selected" : "");
      btn.textContent = name;
      if (name !== "전체") btn.style.borderColor = catColor(name);
      btn.addEventListener("click", () => { categoryFilter = name; render(); });
      cf.appendChild(btn);
    });
  }

  function renderGrid(events) {
    const grid = $("monthGrid");
    grid.innerHTML = "";
    for (let month = 1; month <= 12; month++) {
      const cell = document.createElement("div");
      cell.className = "month-cell" + (year === now.getFullYear() && month === now.getMonth() + 1 ? " this-month" : "");
      const head = document.createElement("div");
      head.className = "month-head";
      const name = document.createElement("div");
      name.className = "month-name";
      name.textContent = month + "월";
      if (year === now.getFullYear() && month === now.getMonth() + 1) {
        const badge = document.createElement("span");
        badge.className = "this-badge";
        badge.textContent = "이번 달";
        name.appendChild(badge);
      }
      head.appendChild(name);
      if (admin) {
        const add = document.createElement("button");
        add.type = "button";
        add.className = "add-btn";
        add.textContent = "+ 추가";
        add.addEventListener("click", () => openEventModal(null, month));
        head.appendChild(add);
      }
      cell.appendChild(head);

      const list = document.createElement("div");
      list.className = "chip-list";
      const monthEvents = events
        .filter((e) => Number((e.date || "").slice(5, 7)) === month && passesFilter(e))
        .sort((a, b) => String(a.date).localeCompare(String(b.date)));
      if (!monthEvents.length) {
        const empty = document.createElement("div");
        empty.className = "empty-text";
        empty.textContent = "행사 없음";
        list.appendChild(empty);
      }
      monthEvents.forEach((e) => {
        const chip = document.createElement(admin ? "button" : "div");
        if (admin) chip.type = "button";
        chip.className = "event-chip";
        chip.style.setProperty("--chip-color", catColor(e.category));
        const dot = document.createElement("span");
        dot.className = "dot " + (e.status === "done" ? "done" : "planned");
        const main = document.createElement("div");
        main.className = "ev-main";
        const title = document.createElement("div");
        title.className = "ev-title";
        title.textContent = e.title;
        const sub = document.createElement("div");
        sub.className = "ev-sub";
        sub.textContent = `${fmtDate(e.date)} · ${e.category} · ${e.status === "done" ? "완료" : "진행/예정"}`;
        main.append(title, sub);
        chip.append(dot, main);
        if (admin) chip.addEventListener("click", () => openEventModal(e.id, month));
        list.appendChild(chip);
      });
      cell.appendChild(list);
      grid.appendChild(cell);
    }
  }

  // ===== 한 해 돌아보기 =====
  function renderReview() {
    $("reviewTitle").textContent = `✨ ${year}년 한 해 돌아보기`;
    const grid = $("reviewGrid");
    grid.innerHTML = "";
    const done = eventsOf(year)
      .filter((e) => e.status === "done")
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (!done.length) {
      const empty = document.createElement("div");
      empty.className = "review-empty";
      empty.textContent = "아직 완료된 행사가 없어요";
      grid.appendChild(empty);
      return;
    }
    done.forEach((e) => {
      const card = document.createElement("div");
      card.className = "review-card";
      card.style.setProperty("--chip-color", catColor(e.category));
      const date = document.createElement("div");
      date.className = "rc-date";
      date.textContent = `${fmtDate(e.date)} · ${e.category}`;
      const title = document.createElement("div");
      title.className = "rc-title";
      title.textContent = e.title;
      card.append(date, title);
      const metaParts = [];
      if (e.participants !== null && e.participants !== "" && Number.isFinite(Number(e.participants))) metaParts.push(`👥 ${e.participants}명 참여`);
      if (e.reaction && REACTIONS[e.reaction]) metaParts.push(REACTIONS[e.reaction]);
      if (metaParts.length) {
        const meta = document.createElement("div");
        meta.className = "rc-meta";
        meta.textContent = metaParts.join(" · ");
        card.appendChild(meta);
      }
      if (admin && (e.feedback || e.improvement)) {
        const memo = document.createElement("div");
        memo.className = "rc-memo";
        memo.textContent = [e.feedback && "피드백: " + e.feedback, e.improvement && "내년 개선점: " + e.improvement].filter(Boolean).join("\n");
        memo.style.whiteSpace = "pre-line";
        card.appendChild(memo);
      }
      grid.appendChild(card);
    });
  }

  // ===== 행사 모달 =====
  const evCategory = $("evCategory");
  CATEGORIES.forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c.name;
    opt.textContent = c.name;
    evCategory.appendChild(opt);
  });
  function openEventModal(id, month) {
    editingId = id;
    const e = id ? eventsOf(year).find((x) => x.id === id) : null;
    $("eventModalTitle").textContent = e ? "행사 수정" : "행사 추가";
    $("evTitle").value = e ? e.title : "";
    $("evDate").value = e ? e.date : `${year}-${String(month || 1).padStart(2, "0")}-01`;
    evCategory.value = e ? e.category : "행사";
    $("evStatus").value = e ? e.status : "planned";
    $("evParticipants").value = e && e.participants != null ? e.participants : "";
    $("evReaction").value = e ? e.reaction || "" : "";
    $("evFeedback").value = e ? e.feedback || "" : "";
    $("evImprovement").value = e ? e.improvement || "" : "";
    $("evDeleteBtn").style.display = e ? "" : "none";
    $("eventModal").style.display = "flex";
    setTimeout(() => $("evTitle").focus(), 40);
  }
  function closeEventModal() { $("eventModal").style.display = "none"; editingId = null; }
  $("evCancelBtn").addEventListener("click", closeEventModal);
  $("evSaveBtn").addEventListener("click", () => {
    const title = $("evTitle").value.trim();
    const date = $("evDate").value;
    if (!title) { showToast("제목을 입력해 주세요"); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { showToast("날짜를 선택해 주세요"); return; }
    const evYear = Number(date.slice(0, 4));
    const peopleRaw = $("evParticipants").value.trim();
    const data = {
      title,
      date,
      category: evCategory.value,
      status: $("evStatus").value,
      participants: peopleRaw === "" ? null : Math.max(0, Number(peopleRaw) || 0),
      reaction: $("evReaction").value,
      feedback: $("evFeedback").value.trim(),
      improvement: $("evImprovement").value.trim()
    };
    if (editingId) {
      // 연도가 바뀌면 원래 연도에서 빼서 새 연도로 이동
      setEvents(year, eventsOf(year).filter((x) => x.id !== editingId));
      setEvents(evYear, eventsOf(evYear).concat([{ id: editingId, ...data }]));
      save(year);
      if (evYear !== year) save(evYear);
    } else {
      setEvents(evYear, eventsOf(evYear).concat([{ id: "ev_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7), ...data }]));
      save(evYear);
    }
    tone(880, 140);
    closeEventModal();
    render();
    showToast("저장했습니다");
  });
  $("evDeleteBtn").addEventListener("click", () => {
    if (!editingId) return;
    if (!confirm("이 행사를 삭제할까요?")) return;
    setEvents(year, eventsOf(year).filter((x) => x.id !== editingId));
    save(year);
    closeEventModal();
    render();
    showToast("삭제했습니다");
  });

  // ===== PIN / 모드 =====
  $("modeBtn").addEventListener("click", () => {
    if (admin) {
      admin = false;
      render();
      showToast("📺 큰화면 모드입니다");
      return;
    }
    $("pinInput").value = "";
    $("pinModal").style.display = "flex";
    setTimeout(() => $("pinInput").focus(), 40);
  });
  function tryPin() {
    if ($("pinInput").value === store.pin) {
      admin = true;
      $("pinModal").style.display = "none";
      tone(1046, 160);
      render();
      showToast("🔒 회의 모드입니다");
    } else {
      tone(220, 220);
      showToast("PIN이 맞지 않습니다");
      $("pinInput").value = "";
    }
  }
  $("pinOkBtn").addEventListener("click", tryPin);
  $("pinInput").addEventListener("keydown", (e) => { if (e.key === "Enter") tryPin(); });
  $("pinCancelBtn").addEventListener("click", () => { $("pinModal").style.display = "none"; });

  // ===== 설정 =====
  $("settingsBtn").addEventListener("click", () => {
    $("setCapacity").value = store.capacity;
    $("setPin").value = "";
    $("setScriptUrl").value = store.scriptUrl;
    renderSyncStatus();
    $("settingsModal").style.display = "flex";
  });
  $("settingsCancelBtn").addEventListener("click", () => { $("settingsModal").style.display = "none"; });
  $("settingsSaveBtn").addEventListener("click", () => {
    store.capacity = Math.max(1, Number($("setCapacity").value) || 100);
    const newPin = $("setPin").value.trim();
    if (newPin) store.pin = newPin;
    store.scriptUrl = $("setScriptUrl").value.trim();
    save();
    $("settingsModal").style.display = "none";
    render();
    showToast("설정을 저장했습니다");
  });
  $("sheetLoadBtn").addEventListener("click", () => {
    const url = $("setScriptUrl").value.trim() || store.scriptUrl;
    if (!url) { showToast("Apps Script 주소를 먼저 입력해 주세요"); return; }
    showToast("시트에서 불러오는 중…");
    fetch(`${url}?action=timeline&year=${year}`)
      .then((r) => r.json())
      .then((j) => {
        const events = Array.isArray(j) ? j : j && Array.isArray(j.events) ? j.events : null;
        if (!events) throw new Error("bad format");
        setEvents(year, events);
        save();
        render();
        showToast(`${year}년 행사 ${events.length}개를 불러왔습니다`);
      })
      .catch(() => showToast("불러오기 실패 — 주소와 시트 설정을 확인해 주세요"));
  });
  $("exportBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(store, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "annual-timeline-backup.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    showToast("JSON 파일을 내보냈습니다");
  });
  $("importBtn").addEventListener("click", () => $("importFile").click());
  $("importFile").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    file.text().then((text) => {
      const data = JSON.parse(text);
      if (!data || typeof data !== "object" || typeof data.years !== "object") throw new Error("bad");
      store.years = data.years;
      if (data.capacity) store.capacity = Math.max(1, Number(data.capacity) || 100);
      save(year);
      render();
      showToast("JSON을 가져왔습니다");
    }).catch(() => showToast("가져오기 실패 — 파일 형식을 확인해 주세요"));
  });

  // ===== 상단 버튼 =====
  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("prevYearBtn").addEventListener("click", () => { year -= 1; render(); });
  $("nextYearBtn").addEventListener("click", () => { year += 1; render(); });
  $("reviewBtn").addEventListener("click", () => {
    renderReview();
    $("mainView").style.display = "none";
    $("reviewView").style.display = "flex";
  });
  $("reviewBackBtn").addEventListener("click", () => {
    $("reviewView").style.display = "none";
    $("mainView").style.display = "flex";
    render();
  });

  render();
})();
