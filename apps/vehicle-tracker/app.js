(function () {
  // ===== 추후 실제 지도·수신 서버 연결용 설정 =====
  const VEHICLE_TRACKER_CONFIG = {
    apiBase: "https://dojang-playroom.onrender.com", // 예전 서버 차량 API 재사용
    pollMs: 2500,                  // SSE는 교차 출처 헤더가 없어 폴링 수신
    koreanTileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    satelliteTileUrl: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    defaultCenter: { lat: 35.1855, lng: 126.8065 }, // 광주 광산구 수완·하남 권역
    defaultZoom: 16
  };
  window.VEHICLE_TRACKER_CONFIG = VEHICLE_TRACKER_CONFIG;


  // ===== 공기계 송신 모드 =====
  const _params = new URLSearchParams(location.search);
  if (_params.get("send") === "1") {
    const API = VEHICLE_TRACKER_CONFIG.apiBase;
    let vid = _params.get("id") || "", vtoken = _params.get("token") || "";
    try {
      if (vid && vtoken) localStorage.setItem("ifirst_vehicle_tx_v1", JSON.stringify({ id: vid, token: vtoken }));
      else { const sv = JSON.parse(localStorage.getItem("ifirst_vehicle_tx_v1") || "null"); if (sv) { vid = sv.id; vtoken = sv.token; } }
    } catch (e) {}
    document.body.innerHTML = `<div class="sender">
      <div class="sender-title" id="sName">차량 GPS 송신</div>
      <div class="sender-status" id="sStatus">연결 확인 중…</div>
      <div class="sender-grid">
        <div class="sender-box"><span>속도</span><b id="sSpeed">-</b></div>
        <div class="sender-box"><span>배터리</span><b id="sBatt">-</b></div>
        <div class="sender-box"><span>정확도</span><b id="sAcc">-</b></div>
        <div class="sender-box"><span>전송</span><b id="sCount">0회</b></div>
      </div>
      <div class="sender-tags" id="sTags"></div>
      <button type="button" class="sender-main" id="sToggle">송신 시작</button>
      <div class="sender-hint" id="sHint">차량에 고정하고 화면을 켜 둔 채로 사용하세요.</div>
    </div>`;
    const $s = (id) => document.getElementById(id);
    let sending = false, watchId = null, lastPos = null, lastSendAt = 0, count = 0;
    let battery = null, charging = null, statusText = "운행 중", wakeLock = null, heartbeat = null;
    ["운행 중", "정차 승차 중", "도장 복귀 중", "대기 중"].forEach((t) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = t;
      b.className = "sender-tag" + (t === statusText ? " on" : "");
      b.onclick = () => { statusText = t; document.querySelectorAll(".sender-tag").forEach((x) => x.classList.toggle("on", x.textContent === t)); if (lastPos) sendPing(lastPos, true); };
      $s("sTags").appendChild(b);
    });
    if (navigator.getBattery) navigator.getBattery().then((bat) => {
      const paint = () => { battery = Math.round(bat.level * 100); charging = bat.charging; $s("sBatt").textContent = battery + "%" + (charging ? " ⚡" : ""); };
      paint(); bat.addEventListener("levelchange", paint); bat.addEventListener("chargingchange", paint);
    }).catch(() => {});
    async function verify() {
      if (!vid || !vtoken) { $s("sStatus").textContent = "QR 정보가 없어요. 태블릿에서 공기계 QR을 다시 스캔하세요."; return false; }
      try {
        const r = await fetch(`${API}/api/vehicles/${encodeURIComponent(vid)}/transmitter?token=${encodeURIComponent(vtoken)}`);
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "연결 실패");
        $s("sName").textContent = d.vehicle.name + " GPS 송신";
        $s("sStatus").textContent = "연결됨 · 송신 시작을 누르세요";
        return true;
      } catch (e) { $s("sStatus").textContent = e.message || "서버 연결 실패"; return false; }
    }
    async function sendPing(pos, force) {
      const now = Date.now();
      if (!force && now - lastSendAt < 2000) return;
      lastSendAt = now;
      const c = pos.coords;
      try {
        const r = await fetch(`${API}/api/vehicles/${encodeURIComponent(vid)}/ping`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Vehicle-Token": vtoken },
          body: JSON.stringify({ lat: c.latitude, lng: c.longitude,
            accuracy: Number.isFinite(c.accuracy) ? c.accuracy : null,
            speed: Number.isFinite(c.speed) && c.speed >= 0 ? c.speed : null,
            heading: Number.isFinite(c.heading) && c.heading >= 0 ? c.heading : null,
            battery, charging, statusText, source: "gps" })
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "전송 실패");
        count++; $s("sCount").textContent = count + "회";
        if (d.vehicle && d.vehicle.live) $s("sSpeed").textContent = d.vehicle.live.speedKmh + "km/h";
        $s("sStatus").textContent = "실시간 송신 중 · " + new Date().toLocaleTimeString("ko-KR", { hour12: false });
      } catch (e) { $s("sStatus").textContent = "전송 오류: " + (e.message || e); }
    }
    function onPos(pos) {
      lastPos = pos;
      const c = pos.coords;
      if (Number.isFinite(c.speed) && c.speed >= 0) $s("sSpeed").textContent = Math.round(c.speed * 3.6) + "km/h";
      $s("sAcc").textContent = Number.isFinite(c.accuracy) ? "±" + Math.round(c.accuracy) + "m" : "-";
      sendPing(pos, false);
    }
    async function start() {
      if (!(await verify())) return;
      if (!navigator.geolocation) { $s("sStatus").textContent = "이 기기는 위치를 지원하지 않아요."; return; }
      sending = true; $s("sToggle").textContent = "송신 중지"; $s("sToggle").classList.add("stop");
      $s("sStatus").textContent = "위치 찾는 중…";
      watchId = navigator.geolocation.watchPosition(onPos,
        (e) => { $s("sStatus").textContent = "위치 오류: " + e.message; },
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 });
      heartbeat = setInterval(() => { if (lastPos && Date.now() - lastPos.timestamp < 10000) sendPing(lastPos, true); }, 4000);
      try { wakeLock = await navigator.wakeLock.request("screen"); } catch (e) {}
    }
    function stop() {
      sending = false; $s("sToggle").textContent = "송신 시작"; $s("sToggle").classList.remove("stop");
      if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null;
      clearInterval(heartbeat); heartbeat = null;
      if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
      $s("sStatus").textContent = "송신 중지됨";
    }
    $s("sToggle").onclick = () => (sending ? stop() : start());
    document.addEventListener("visibilitychange", async () => {
      if (sending && document.visibilityState === "visible" && !wakeLock) {
        try { wakeLock = await navigator.wakeLock.request("screen"); } catch (e) {}
      }
    });
    verify();
    return;
  }

  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_vehicle_tracker_v1";

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  let dojang = { name: "아이퍼스트 태권도", lat: VEHICLE_TRACKER_CONFIG.defaultCenter.lat, lng: VEHICLE_TRACKER_CONFIG.defaultCenter.lng };
  let vehicles = [{
    id: "vehicle_1", name: "1호차", type: "스타렉스", status: "waiting",
    lat: null, lng: null,
    speedKmh: null, battery: null, lastSeenAt: null, path: []
  }];
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (s.dojang && Number.isFinite(s.dojang.lat)) dojang = s.dojang;
    if (Array.isArray(s.vehicles) && s.vehicles.length) vehicles = s.vehicles;
  } catch (e) {}

  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  const listView = $("listView"), mapView = $("mapView");
  const vehicleGrid = $("vehicleGrid"), connStatus = $("connStatus"), dojangLine = $("dojangLine");
  const mapArea = $("mapArea"), tileLayer = $("tileLayer"), pathLayer = $("pathLayer"), markerLayer = $("markerLayer");
  const filterGroup = $("filterGroup"), recvBadge = $("recvBadge"), zoomLevel = $("zoomLevel");
  let currentScale = 1;
  let center = { ...dojang };
  let zoom = VEHICLE_TRACKER_CONFIG.defaultZoom;
  let koreanMap = true;
  let pickingDojang = false;
  let filterId = "all";
  let selectedId = vehicles[0] ? vehicles[0].id : null;
  let editingId = null;
  let virtualTimer = null;
  let virtualPrev = null;
  let virtualAngle = Math.random() * Math.PI * 2;
  let serverOnline = false;
  vehicles.forEach((v) => { if (v.virtual) { v.virtual = false; v.status = "waiting"; v.speedKmh = null; v.lastSeenAt = null; v.lat = null; v.lng = null; } if (!v.lastSeenAt) { v.lat = null; v.lng = null; } });

  function fitStage() {
    const s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    currentScale = s > 0 ? s : 1;
    stage.style.transform = `scale(${currentScale})`;
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1800);
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ dojang, vehicles })); } catch (e) {}
  }

  function isFresh(v) { return v.lastSeenAt && Date.now() - v.lastSeenAt < 30000; }
  function receivingCount() {
    return vehicles.filter(isFresh).length;
  }

  function distanceText(v) {
    if (!v.lastSeenAt || !Number.isFinite(v.lat)) return "-";
    const R = 6371000;
    const dLat = (v.lat - dojang.lat) * Math.PI / 180;
    const dLng = (v.lng - dojang.lng) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(dojang.lat * Math.PI / 180) * Math.cos(v.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    const m = 2 * R * Math.asin(Math.sqrt(a));
    return m < 1000 ? Math.round(m) + "m" : (m / 1000).toFixed(1) + "km";
  }

  function lastSeenText(v) {
    if (!v.lastSeenAt) return "수신 대기";
    const d = new Date(v.lastSeenAt);
    return [d.getHours(), d.getMinutes(), d.getSeconds()]
      .map((n) => String(n).padStart(2, "0")).join(":");
  }

  function renderList() {
    connStatus.textContent = serverOnline
      ? `실시간 수신 중 · 수신 ${receivingCount()}/${vehicles.length}대`
      : `서버 연결 재시도 중 · 수신 ${receivingCount()}/${vehicles.length}대`;
    dojangLine.textContent = `기준 도장: ${dojang.name} (설정됨)`;
    vehicleGrid.innerHTML = "";
    vehicles.forEach((v) => {
      const driving = isFresh(v) && v.status === "driving";
      const stale = v.lastSeenAt && !isFresh(v);
      const card = document.createElement("div");
      card.className = "vehicle-card";
      card.innerHTML = `
        <div class="vehicle-head">
          <div class="status-dot ${driving ? "driving" : ""}"></div>
          <div class="vehicle-name"></div>
          <div class="vehicle-type"></div>
          <div class="status-badge ${driving ? "driving" : ""}">${driving ? "운행 중" : stale ? "신호 끊김" : "대기 중"}</div>
        </div>
        <div class="info-grid">
          <div class="info-box"><div class="info-label">현재 속도</div>
            <div class="info-value">${driving && v.speedKmh != null ? Math.round(v.speedKmh) + "km/h" : "대기 중"}</div></div>
          <div class="info-box"><div class="info-label">도장까지</div>
            <div class="info-value">${distanceText(v)}</div></div>
          <div class="info-box"><div class="info-label">공기계 배터리</div>
            <div class="info-value">${v.battery != null ? Math.round(v.battery) + "%" : "-"}</div></div>
          <div class="info-box"><div class="info-label">마지막 수신</div>
            <div class="info-value">${lastSeenText(v)}</div></div>
        </div>
        <div class="card-btns">
          <button type="button" class="ctrl-btn primary" data-act="map">지도 추적</button>
          <button type="button" class="ctrl-btn green" data-act="qr">공기계 QR</button>
          <button type="button" class="ctrl-btn" data-act="edit">수정</button>
          <button type="button" class="ctrl-btn danger" data-act="delete">삭제</button>
        </div>`;
      card.querySelector(".vehicle-name").textContent = v.name;
      card.querySelector(".vehicle-type").textContent = v.type || "";
      card.querySelectorAll("[data-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedId = v.id;
          if (btn.dataset.act === "map") openMap(v.id);
          else if (btn.dataset.act === "qr") openQr(v);
          else if (btn.dataset.act === "edit") openVehicleModal(v);
          else if (btn.dataset.act === "delete") {
            if (vehicles.length <= 1) { showToast("차량은 최소 1대 이상 있어야 합니다"); return; }
            if (!confirm(`"${v.name}" 차량을 삭제할까요?`)) return;
            const done = () => {
              vehicles = vehicles.filter((x) => x.id !== v.id);
              if (selectedId === v.id) selectedId = vehicles[0] ? vehicles[0].id : null;
              save(); renderList(); renderMap();
              showToast(`"${v.name}" 차량을 삭제했습니다`);
            };
            if (serverOnline && v.token) {
              apiFetch("/api/vehicles/" + encodeURIComponent(v.id), { method: "DELETE" })
                .then(done).catch((e) => showToast(e.message));
            } else done();
          }
        });
      });
      vehicleGrid.appendChild(card);
    });
  }

  // ===== 지도 (타일 렌더링) =====
  function project(lat, lng) {
    const scale = 256 * Math.pow(2, zoom);
    const sin = Math.sin(lat * Math.PI / 180);
    return {
      x: (lng + 180) / 360 * scale,
      y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale
    };
  }
  function unproject(x, y) {
    const scale = 256 * Math.pow(2, zoom);
    const lng = x / scale * 360 - 180;
    const n = Math.PI - 2 * Math.PI * y / scale;
    const lat = 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat, lng };
  }
  function toScreen(lat, lng) {
    const p = project(lat, lng);
    const c = project(center.lat, center.lng);
    return {
      x: p.x - c.x + (mapArea.clientWidth || 1236) / 2,
      y: p.y - c.y + (mapArea.clientHeight || 762) / 2
    };
  }

  function renderMap() {
    if (mapView.style.display === "none") return;
    const w = mapArea.clientWidth || 1236, h = mapArea.clientHeight || 762;
    const c = project(center.lat, center.lng);
    const topLeft = { x: c.x - w / 2, y: c.y - h / 2 };
    const maxTile = Math.pow(2, zoom);
    tileLayer.innerHTML = "";
    const template = koreanMap ? VEHICLE_TRACKER_CONFIG.koreanTileUrl : VEHICLE_TRACKER_CONFIG.satelliteTileUrl;
    for (let tx = Math.floor(topLeft.x / 256); tx * 256 < topLeft.x + w; tx++) {
      for (let ty = Math.floor(topLeft.y / 256); ty * 256 < topLeft.y + h; ty++) {
        if (ty < 0 || ty >= maxTile) continue;
        const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
        const img = document.createElement("img");
        img.src = template.replace("{z}", zoom).replace("{x}", wrappedX).replace("{y}", ty);
        img.alt = "";
        img.style.left = (tx * 256 - topLeft.x) + "px";
        img.style.top = (ty * 256 - topLeft.y) + "px";
        tileLayer.appendChild(img);
      }
    }
    // 경로선
    const shown = vehicles.filter((v) => filterId === "all" || v.id === filterId);
    pathLayer.setAttribute("viewBox", `0 0 ${w} ${h}`);
    pathLayer.innerHTML = shown.map((v) => {
      if (!v.path || v.path.length < 2) return "";
      const pts = v.path.map((p) => {
        const s = toScreen(p.lat, p.lng);
        return s.x.toFixed(1) + "," + s.y.toFixed(1);
      }).join(" ");
      return `<polyline points="${pts}" fill="none" stroke="#2563eb" stroke-width="5" stroke-linejoin="round" stroke-linecap="round" opacity="0.85"/>`;
    }).join("");
    // 마커
    markerLayer.innerHTML = "";
    const addMarker = (lat, lng, label, cls) => {
      const s = toScreen(lat, lng);
      const el = document.createElement("div");
      el.className = "map-marker";
      el.style.left = s.x + "px";
      el.style.top = s.y + "px";
      el.innerHTML = `<div class="marker-label"></div><div class="marker-pin ${cls}"></div>`;
      el.querySelector(".marker-label").textContent = label;
      markerLayer.appendChild(el);
    };
    addMarker(dojang.lat, dojang.lng, dojang.name, "dojang");
    shown.forEach((v) => {
      if (Number.isFinite(v.lat)) {
        addMarker(v.lat, v.lng, v.name + (v.status === "driving" ? " 운행 중" : " 대기 중"),
          "vehicle" + (v.status === "driving" ? " driving" : ""));
      }
    });
    zoomLevel.textContent = zoom + "x";
    recvBadge.textContent = `운행·대기 수신 ${receivingCount()} / ${vehicles.length}대`;
    renderFilters();
  }

  function renderFilters() {
    filterGroup.innerHTML = "";
    const mk = (id, label) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ctrl-btn overlay-btn" + (filterId === id ? " selected" : "");
      btn.textContent = label;
      btn.addEventListener("click", () => {
        filterId = id;
        if (id !== "all") selectedId = id;
        renderMap();
      });
      filterGroup.appendChild(btn);
    };
    mk("all", `전체 (${vehicles.length})`);
    vehicles.forEach((v) => mk(v.id, `${v.name} ${v.status === "driving" ? "운행 중" : "대기 중"}`));
  }

  function openMap(focusId) {
    if (focusId) {
      filterId = focusId;
      selectedId = focusId;
      const v = vehicles.find((x) => x.id === focusId);
      center = v && Number.isFinite(v.lat) ? { lat: v.lat, lng: v.lng } : { lat: dojang.lat, lng: dojang.lng };
    } else {
      filterId = "all";
      center = { lat: dojang.lat, lng: dojang.lng };
    }
    listView.style.display = "none";
    mapView.style.display = "flex";
    renderMap();
  }

  function closeMap() {
    stopVirtual();
    pickingDojang = false;
    mapArea.classList.remove("picking");
    $("pickDojangBtn").classList.remove("selected");
    mapView.style.display = "none";
    listView.style.display = "flex";
    renderList();
  }

  // 지도 드래그 이동 + 도장 위치 찍기
  let dragState = null;
  mapArea.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    dragState = { x: e.clientX, y: e.clientY, center: { ...center }, moved: false };
  });
  mapArea.addEventListener("pointermove", (e) => {
    if (!dragState) return;
    const dx = (e.clientX - dragState.x) / currentScale;
    const dy = (e.clientY - dragState.y) / currentScale;
    if (Math.hypot(dx, dy) > 5) dragState.moved = true;
    if (!dragState.moved) return;
    const c = project(dragState.center.lat, dragState.center.lng);
    center = unproject(c.x - dx, c.y - dy);
    renderMap();
  });
  mapArea.addEventListener("pointerup", (e) => {
    if (!dragState) return;
    const wasMoved = dragState.moved;
    dragState = null;
    if (wasMoved || e.target.closest("button")) return;
    if (pickingDojang) {
      const rect = mapArea.getBoundingClientRect();
      const sx = (e.clientX - rect.left) / currentScale;
      const sy = (e.clientY - rect.top) / currentScale;
      const c = project(center.lat, center.lng);
      const picked = unproject(c.x + sx - mapArea.clientWidth / 2, c.y + sy - mapArea.clientHeight / 2);
      dojang.lat = picked.lat;
      dojang.lng = picked.lng;
      pickingDojang = false;
      mapArea.classList.remove("picking");
      $("pickDojangBtn").classList.remove("selected");
      save();
      renderMap();
      showToast("기준 도장 위치를 저장했습니다");
      if (serverOnline) {
        apiFetch("/api/vehicles/home", {
          method: "POST", body: JSON.stringify({ lat: dojang.lat, lng: dojang.lng, name: dojang.name })
        }).catch((e) => showToast("서버 저장 실패: " + e.message));
      }
    }
  });

  // ===== 가상 주행 테스트 =====
  function stopVirtual() {
    if (virtualTimer) clearInterval(virtualTimer);
    virtualTimer = null;
    $("virtualBtn").classList.remove("selected");
    $("virtualBtn").textContent = "가상 주행 테스트";
    const v = vehicles.find((x) => x.id === selectedId);
    if (v && v.virtual) {
      if (virtualPrev && virtualPrev.id === v.id) {
        v.lat = virtualPrev.lat; v.lng = virtualPrev.lng;
        v.status = virtualPrev.status; v.speedKmh = virtualPrev.speedKmh;
        v.battery = virtualPrev.battery; v.lastSeenAt = virtualPrev.lastSeenAt;
        v.path = virtualPrev.path;
      } else {
        v.status = "waiting"; v.speedKmh = null;
      }
      v.virtual = false;
      virtualPrev = null;
      save();
    }
  }
  function toggleVirtual() {
    if (virtualTimer) { stopVirtual(); renderMap(); renderList(); return; }
    const v = vehicles.find((x) => x.id === selectedId) || vehicles[0];
    if (!v) return;
    selectedId = v.id;
    virtualPrev = { id: v.id, lat: v.lat, lng: v.lng, status: v.status, speedKmh: v.speedKmh, battery: v.battery, lastSeenAt: v.lastSeenAt, path: (v.path || []).slice() };
    v.virtual = true;
    $("virtualBtn").classList.add("selected");
    $("virtualBtn").textContent = "가상 주행 중지";
    const step = () => {
      virtualAngle += 0.09;
      const lat = dojang.lat + Math.sin(virtualAngle) * 0.0055;
      const lng = dojang.lng + Math.cos(virtualAngle) * 0.0075;
      center = { lat, lng };
      applyIncomingTelemetry(v.id, {
        lat, lng,
        speedKmh: 24 + Math.sin(virtualAngle * 3) * 7,
        battery: Math.max(5, (v.battery == null ? 86 : v.battery) - 0.05),
        status: "driving"
      });
    };
    step();
    virtualTimer = setInterval(step, 700);
  }

  // ===== 실시간 위치 수신 진입점 (추후 서버 연동) =====
  function applyIncomingTelemetry(vehicleId, data) {
    const v = vehicles.find((x) => x.id === vehicleId);
    if (!v || !data) return;
    if (Number.isFinite(data.lat)) v.lat = data.lat;
    if (Number.isFinite(data.lng)) v.lng = data.lng;
    if (data.speedKmh != null) v.speedKmh = data.speedKmh;
    if (data.battery != null) v.battery = data.battery;
    v.status = data.status || (v.speedKmh > 1 ? "driving" : "waiting");
    v.lastSeenAt = data.timestamp || Date.now();
    if (Number.isFinite(v.lat) && Number.isFinite(v.lng)) {
      v.path = v.path || [];
      v.path.push({ lat: v.lat, lng: v.lng });
      if (v.path.length > 300) v.path = v.path.slice(-300);
    }
    save();
    renderList();
    renderMap();
  }
  window.applyIncomingTelemetry = applyIncomingTelemetry;


  // ===== 예전 서버 차량 API 연동 =====
  async function apiFetch(path, options) {
    const res = await fetch(VEHICLE_TRACKER_CONFIG.apiBase + path, {
      ...(options || {}),
      headers: { "Content-Type": "application/json", ...((options && options.headers) || {}) }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "요청 실패 (" + res.status + ")");
    return data;
  }
  function mapSnapshot(data) {
    if (data.home && Number.isFinite(data.home.lat)) {
      dojang = { name: data.home.name || dojang.name, lat: data.home.lat, lng: data.home.lng };
    }
    if (!Array.isArray(data.vehicles)) return;
    const virtual = vehicles.find((v) => v.virtual);
    vehicles = data.vehicles.map((sv) => {
      if (virtual && virtual.id === sv.id) return virtual;
      const live = sv.live || null;
      return {
        id: sv.id, name: sv.name, type: sv.memo || "", color: sv.color, token: sv.token,
        lat: live ? live.lat : null, lng: live ? live.lng : null,
        speedKmh: live ? live.speedKmh : null,
        battery: live ? live.battery : null,
        status: live && live.speedKmh > 1 ? "driving" : "waiting",
        statusText: live ? live.statusText : "",
        lastSeenAt: live ? live.updatedAt : null,
        path: (sv.trail || []).map((t) => ({ lat: t.lat, lng: t.lng }))
      };
    });
    if (!vehicles.find((v) => v.id === selectedId)) selectedId = vehicles[0] ? vehicles[0].id : null;
    if (filterId !== "all" && !vehicles.find((v) => v.id === filterId)) filterId = "all";
  }
  let syncing = false;
  async function syncFromServer() {
    if (syncing || document.hidden) return;
    syncing = true;
    try {
      const data = await apiFetch("/api/vehicles");
      serverOnline = true;
      mapSnapshot(data);
      save(); renderList(); renderMap();
    } catch (e) {
      if (serverOnline) { serverOnline = false; renderList(); }
    } finally { syncing = false; }
  }

  // ===== 차량 추가/수정 모달 =====
  const vehicleModal = $("vehicleModal");
  function openVehicleModal(v) {
    editingId = v ? v.id : null;
    $("vehicleModalTitle").textContent = v ? "차량 수정" : "차량 추가";
    $("vehicleNameInput").value = v ? v.name : (vehicles.length + 1) + "호차";
    $("vehicleTypeInput").value = v ? (v.type || "") : "";
    vehicleModal.classList.add("open");
    setTimeout(() => $("vehicleNameInput").focus(), 40);
  }
  $("cancelVehicleBtn").addEventListener("click", () => vehicleModal.classList.remove("open"));
  $("saveVehicleBtn").addEventListener("click", async () => {
    const name = $("vehicleNameInput").value.trim();
    const type = $("vehicleTypeInput").value.trim();
    if (!name) { showToast("차량명을 입력해 주세요"); return; }
    try {
      if (editingId) {
        const v = vehicles.find((x) => x.id === editingId);
        if (serverOnline && v && v.token) {
          await apiFetch("/api/vehicles/" + encodeURIComponent(editingId), {
            method: "PUT", body: JSON.stringify({ name, memo: type, color: v.color })
          });
        }
        if (v) { v.name = name; v.type = type; }
        showToast("차량 정보를 수정했습니다");
      } else if (serverOnline) {
        const d = await apiFetch("/api/vehicles", {
          method: "POST", body: JSON.stringify({ name, memo: type })
        });
        selectedId = d.vehicle.id;
        showToast(`"${name}" 차량을 추가했습니다`);
        await syncFromServer();
      } else {
        const v = {
          id: "vehicle_" + Date.now(), name, type, status: "waiting",
          lat: null, lng: null,
          speedKmh: null, battery: null, lastSeenAt: null, path: []
        };
        vehicles.push(v);
        selectedId = v.id;
        showToast(`"${name}" 차량을 추가했습니다`);
      }
    } catch (e) { showToast(e.message); return; }
    save();
    vehicleModal.classList.remove("open");
    renderList();
    renderMap();
  });

  function openQr(v) {
    if (!v.token) { showToast("서버 연결 후 QR을 만들 수 있어요"); return; }
    const link = location.origin + location.pathname + "?send=1&id=" + encodeURIComponent(v.id) +
      "&token=" + encodeURIComponent(v.token);
    $("qrTitle").textContent = `${v.name} 공기계 QR`;
    $("qrLink").textContent = link;
    try {
      if (!window.drawQrToCanvas) throw new Error("qr lib missing");
      window.drawQrToCanvas($("qrCanvas"), link);
    } catch (e) {
      showToast("QR을 그리지 못했어요. 아래 링크를 직접 열어 주세요");
    }
    $("qrModal").classList.add("open");
  }
  $("closeQrBtn").addEventListener("click", () => $("qrModal").classList.remove("open"));

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("allMapBtn").addEventListener("click", () => openMap(null));
  $("dojangSettingBtn").addEventListener("click", () => {
    openMap(null);
    pickingDojang = true;
    mapArea.classList.add("picking");
    $("pickDojangBtn").classList.add("selected");
    showToast("지도에서 기준 도장 위치를 눌러 주세요");
  });
  $("addVehicleBtn").addEventListener("click", () => openVehicleModal(null));
  $("mapAddVehicleBtn").addEventListener("click", () => openVehicleModal(null));
  $("backToListBtn").addEventListener("click", closeMap);
  $("zoomInBtn").addEventListener("click", () => { zoom = Math.min(19, zoom + 1); renderMap(); });
  $("zoomOutBtn").addEventListener("click", () => { zoom = Math.max(12, zoom - 1); renderMap(); });
  $("myVehicleBtn").addEventListener("click", () => {
    const v = vehicles.find((x) => x.id === selectedId) || vehicles[0];
    if (v && Number.isFinite(v.lat)) {
      center = { lat: v.lat, lng: v.lng };
      renderMap();
    } else showToast("차량 위치 수신 대기 중입니다");
  });
  $("dojangViewBtn").addEventListener("click", () => {
    center = { lat: dojang.lat, lng: dojang.lng };
    renderMap();
  });
  $("koreanMapBtn").addEventListener("click", () => {
    koreanMap = !koreanMap;
    $("koreanMapBtn").classList.toggle("selected", koreanMap);
    $("koreanMapBtn").textContent = koreanMap ? "한글 지도" : "위성 지도";
    renderMap();
  });
  $("pickDojangBtn").addEventListener("click", () => {
    pickingDojang = !pickingDojang;
    mapArea.classList.toggle("picking", pickingDojang);
    $("pickDojangBtn").classList.toggle("selected", pickingDojang);
    if (pickingDojang) showToast("지도에서 기준 도장 위치를 눌러 주세요");
  });
  $("clearPathBtn").addEventListener("click", () => {
    vehicles.forEach((v) => {
      v.path = v.lastSeenAt ? [{ lat: v.lat, lng: v.lng }] : [];
      if (serverOnline && v.token) {
        apiFetch("/api/vehicles/" + encodeURIComponent(v.id) + "/clear-trail",
          { method: "POST", body: "{}" }).catch(() => {});
      }
    });
    save();
    renderMap();
    showToast("주행 경로를 지웠습니다");
  });
  $("virtualBtn").addEventListener("click", toggleVirtual);

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  renderList();
  syncFromServer();
  setInterval(syncFromServer, VEHICLE_TRACKER_CONFIG.pollMs);
  setInterval(renderList, 15000); // 신호 끊김 표시 갱신
})();
