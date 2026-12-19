// 미트 센서 공용 방 헬퍼
// (타격 챌린지·보스 챌린지·반응 대결·무궁화 꽃이 피었습니다·목표 채우기 공용, 릴레이 배틀 라벨 유지)
// 폰(미트)을 한 번 등록하면 태블릿에서 앱을 바꿔도 재스캔 없이 같은 방에 연결이 유지된다.
// - 폰은 순수 센서다: hit 이벤트만 보내고, 점수·개수·완료 여부 같은 판정은 하지 않는다.
//   태블릿(호스트)이 유일한 정답이며, 폰 화면은 호스트가 보낸 상태를 그대로 표시만 한다.
// - 앱 전환·호스트 재연결 시 호스트가 syncReset을 브로드캐스트해 폰의 이전 앱 표시를 버리게 한다.
//   호스트 ready 성공 시(앱 열림/재연결/새 방 포함) 마지막 상태(없으면 {phase:"idle"})로
//   자동 syncReset하며, 앱이 직접 host.syncReset(state?)를 불러도 된다.
//   syncReset 페이로드에는 syncReset:true와 단조 증가하는 resetSeq가 붙는다.
// - 호스트 상태에는 sensorApp 외에 app(앱 이름)과 appLabel(표시 이름)이 항상 붙는다.
// - 폰이 hit를 보낼 때 seq가 없으면 기기별 단조 증가 seq를, sentAt이 없으면 Date.now()를 붙인다.
// - 폰 표시용 상태 해석은 SharedSensor.phoneStatus(state, slot)이 담당한다
//   (팀별 상태 우선, 없으면 최상위 필드 사용).
// - 서버 앱 이름은 "sensor" 하나로 통일하고, 방 코드+호스트 토큰을
//   localStorage "ifirst_shared_sensor_room_v1"에 저장해 모든 센서 앱이 재사용한다.
// - 태블릿 호스트: SSE가 끊긴 채 5.5초가 지나거나, 6초 주기 상태 점검이
//   5.5초 무응답/방 소멸(404)이면 같은 방으로 자동 재연결한다
//   (서버 재시작으로 방이 사라진 경우에도 같은 코드로 방을 다시 만든다).
// - 새 QR 만들기: host.newRoom() — 기존 폰 연결을 해제하고 새 방 코드를 발급한다.
// - 스마트폰: 서버 재시작 등으로 timeout/invalid 해제가 오거나, 상태 점검에서
//   방 소멸/슬롯 해제가 확인되면 같은 팀으로 자동 재입장한다.
//   선생님이 해제한 경우(kicked/reset/replaced)는 자동 재입장하지 않는다.
// - 화면 복귀(visibilitychange)·네트워크 복귀(online) 시 즉시 점검해
//   끊긴 호스트는 바로 재연결하고, 폰은 방/슬롯이 사라졌으면 재입장한다.
// - 강제 정리: 부모(홈)가 "FORCE_CLEANUP" 문자열 또는 {type:"FORCE_CLEANUP"}를
//   postMessage로 보내면(또는 SharedSensor.forceCleanup() 호출) 활성 호스트/폰의
//   EventSource를 닫고 재연결·점검 타이머와 TTS를 정리한 뒤
//   window에 "ifirst-force-cleanup" 이벤트를 쏜다(앱 자체 타이머 정리용 훅).
//
// 사용법 (live-client.js 다음에 로드):
//   호스트: SharedSensor.createHost(
//             "strike"|"boss"|"relay"|"kick-reaction"|"kick-mugunghwa"|"kick-target"
//             (별칭 "reaction"|"mugunghwa"|"target"도 같은 라벨), {
//             onEvent(slot, event), onSlots(slots), onStatus(online),
//             onRoomChange(room, joinUrl) })
//           -> { ready, room(), joinUrl(), setState(state), syncReset(state?):Promise,
//                kick(slot), reset(), newRoom(), close() }
//   기기:   SharedSensor.createDevice(appName, room, {
//             onHostState(state), onKicked(reason), onRejoined(slot) })
//           -> { join(slot):Promise, send(event), slot(), leave() }
//   폰 상태: SharedSensor.phoneStatus(state, slot)
//           -> { app, appLabel, phase, statusText, count, target, remaining,
//                finished, syncReset, resetSeq }
//   라벨:   SharedSensor.APP_LABELS
//   입장 확인: SharedSensor.joinConfirm(msg, ok) — 빈 팀이면 즉시 입장,
//             이미 연결된 팀이면 교체 확인 팝업 (mobile-lock의 joinConfirm은 strike 방 기준이라 대체)
(function () {
  "use strict";
  var APP = "sensor";
  var STORAGE_KEY = "ifirst_shared_sensor_room_v1";
  var LIVE_KEY = "ifirst_live_host_" + APP; // live-client.js가 쓰는 저장 키
  var LEGACY_KEY = "ifirst_live_host_strike"; // 공용 방 도입 전 strike/boss/relay가 함께 쓰던 키
  var OFFLINE_RECONNECT_MS = 5500; // SSE 끊김 후 자동 재연결까지 (5~6초)
  var PROBE_INTERVAL_MS = 6000; // 상태 점검 주기
  var PROBE_TIMEOUT_MS = 5500; // 점검 무응답 판정 (5~6초)
  var REJOIN_DELAY_MS = 3000;
  var REJOIN_MAX_ATTEMPTS = 40; // 약 2분 (서버 재시작 + 호스트 방 재생성 대기)

  var APP_LABELS = {
    strike: "타격 챌린지",
    boss: "보스 챌린지",
    relay: "릴레이 배틀",
    "kick-reaction": "반응 대결",
    "kick-mugunghwa": "무궁화 꽃이 피었습니다",
    "kick-target": "목표 채우기",
    reaction: "반응 대결",
    mugunghwa: "무궁화 꽃이 피었습니다",
    target: "목표 채우기"
  };

  function appLabelOf(appName) {
    return APP_LABELS[appName] || "센서";
  }
  function numOrNull(v) {
    return typeof v === "number" && isFinite(v) ? v : null;
  }
  // 팀별 상태 조회: teams 우선, 없으면 teamStates. 키는 숫자/문자 모두 허용한다.
  function teamStateOf(state, slot) {
    var sources = [state.teams, state.teamStates];
    for (var i = 0; i < sources.length; i++) {
      var src = sources[i];
      if (!src || typeof src !== "object") continue;
      var keys = [slot, String(slot)];
      var n = Number(slot);
      if (isFinite(n)) keys.push(n);
      for (var j = 0; j < keys.length; j++) {
        var team = src[keys[j]];
        if (team && typeof team === "object") return team;
      }
    }
    return {};
  }
  // 폰 표시용 상태 해석: 팀별 필드를 우선 읽고 없으면 최상위 필드를 쓴다.
  // 폰은 이 결과를 표시만 하고 자체 판정(개수 세기·완료 처리)을 하지 않는다.
  function phoneStatus(state, slot) {
    state = state && typeof state === "object" ? state : {};
    var team = teamStateOf(state, slot);
    function pick(field) {
      return team[field] !== undefined && team[field] !== null ? team[field] : state[field];
    }
    var app = state.app || state.sensorApp || null;
    var appLabel = state.appLabel || APP_LABELS[state.app || state.sensorApp] || "센서";
    var phase = pick("phase") || "idle";
    var count = numOrNull(pick("count"));
    var target = numOrNull(pick("target"));
    var remaining = numOrNull(pick("remaining"));
    if (remaining === null && count !== null && target !== null) {
      remaining = Math.max(0, target - count);
    }
    var finished = Boolean(
      team.finished !== undefined && team.finished !== null ? team.finished : state.finished
    );
    var statusText = team.statusText || state.statusText || (finished
      ? "✅ 목표 완료!"
      : (phase === "running" || phase === "signal" || phase === "ready")
        ? appLabel + " 진행 중"
        : appLabel + " 대기 중");
    var resetSeq = numOrNull(state.resetSeq);
    if (resetSeq === null) resetSeq = numOrNull(team.resetSeq);
    return {
      app: app,
      appLabel: appLabel,
      phase: phase,
      statusText: statusText,
      count: count,
      target: target,
      remaining: remaining,
      finished: finished,
      syncReset: Boolean(state.syncReset || team.syncReset),
      resetSeq: resetSeq
    };
  }

  function readJson(key) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || "null");
      return v && typeof v === "object" ? v : null;
    } catch (e) { return null; }
  }
  function savedRoom() {
    var shared = readJson(STORAGE_KEY);
    if (shared && shared.room) return shared.room;
    var legacy = readJson(LEGACY_KEY);
    return legacy && legacy.room ? legacy.room : null;
  }
  // live-client는 자기 키(ifirst_live_host_sensor)에서 방을 복구하므로,
  // 공용 키(없으면 옛 strike 키)의 방을 그 키에 심어 준다.
  function seedLiveClient(fresh) {
    try {
      if (fresh) { localStorage.removeItem(LIVE_KEY); return; }
      var shared = readJson(STORAGE_KEY);
      if (!shared || !shared.room) shared = readJson(LEGACY_KEY);
      if (shared && shared.room) {
        localStorage.setItem(LIVE_KEY, JSON.stringify({ room: shared.room, hostToken: shared.hostToken || null }));
      }
    } catch (e) {}
  }
  // live-client가 ready 때 자기 키에 저장한 방 코드+호스트 토큰을 공용 키로 복사한다.
  function persistShared() {
    try {
      var v = localStorage.getItem(LIVE_KEY);
      if (v) localStorage.setItem(STORAGE_KEY, v);
    } catch (e) {}
  }
  function clearShared() {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LIVE_KEY);
    } catch (e) {}
  }

  // ---- 강제 정리(FORCE_CLEANUP) 레지스트리 ----
  // 활성 호스트/폰이 자기 정리 함수를 등록해 두고, 홈이 앱을 닫을 때
  // 한 번에 EventSource·타이머·TTS를 정리한다.
  var activeCleanups = [];
  var cleaningUp = false;
  function registerCleanup(fn) {
    if (activeCleanups.indexOf(fn) < 0) activeCleanups.push(fn);
    return fn;
  }
  function unregisterCleanup(fn) {
    var i = activeCleanups.indexOf(fn);
    if (i >= 0) activeCleanups.splice(i, 1);
  }
  function cancelTts() {
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
  }
  function forceCleanup() {
    if (cleaningUp) return;
    cleaningUp = true;
    try {
      var list = activeCleanups.slice();
      activeCleanups.length = 0;
      list.forEach(function (fn) { try { fn(); } catch (e) {} });
      cancelTts();
      // 입장 확인 팝업/타이머도 함께 정리한다.
      if (typeof confirmTimer !== "undefined" && confirmTimer) {
        clearTimeout(confirmTimer);
        confirmTimer = null;
      }
      confirmBusy = false;
      confirmPopupShown = false;
      var popup = document.getElementById("joinConfirmPopup");
      if (popup) popup.remove();
      // 앱 자체 게임 타이머 등은 이 이벤트를 듣고 정리할 수 있다.
      try { window.dispatchEvent(new CustomEvent("ifirst-force-cleanup")); } catch (e) {}
    } finally {
      cleaningUp = false;
    }
  }
  window.addEventListener("message", function (e) {
    var d = e && e.data;
    if (d === "FORCE_CLEANUP" || (d && typeof d === "object" && d.type === "FORCE_CLEANUP")) {
      forceCleanup();
    }
  });
  window.addEventListener("FORCE_CLEANUP", forceCleanup);

  // ---- 상태 점검 프로브 ----
  // SSE는 유휴 시 메시지가 없어(서버 ping은 주석이라 EventSource에 안 보임)
  // 무응답 판정은 /state 점검으로 한다. done(data, err, status):
  // err = null(정상) | "timeout"(5.5초 무응답) | "network" | "http".
  // 반환값은 취소 함수(콜백 없이 중단).
  function fetchState(room, done) {
    var base = (window.LiveSync && window.LiveSync.BASE) || "https://childfirst-playroom-live.onrender.com";
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timedOut = false;
    var finished = false;
    var timer = setTimeout(function () {
      timedOut = true;
      if (ctrl) { try { ctrl.abort(); } catch (e) {} }
      finish(null, "timeout", 0);
    }, PROBE_TIMEOUT_MS);
    function finish(data, err, status) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      done(data, err, status);
    }
    try {
      fetch(base + "/api/live/" + APP + "/" + encodeURIComponent(room) + "/state",
        ctrl ? { signal: ctrl.signal } : undefined)
        .then(function (r) {
          return r.json().catch(function () { return null; }).then(function (d) {
            finish(d, r.ok ? null : "http", r.status);
          });
        })
        .catch(function () { finish(null, timedOut ? "timeout" : "network", 0); });
    } catch (e) {
      finish(null, "network", 0);
    }
    return function cancel() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (ctrl) { try { ctrl.abort(); } catch (e) {} }
    };
  }

  function createHost(appName, handlers) {
    handlers = handlers || {};
    var current = null;
    var generation = 0;
    var closed = false;
    var readyOnce = false;
    var recreating = false;
    var offlineTimer = null;
    var newRoomPromise = null;
    var newRoomInProgress = false;
    var lastState = null;
    var lastRoom = null;
    var resetSeq = 0;
    var onlineState = null; // SSE onopen/onerror 기준 (null=미확인)
    var offlineSince = 0;
    var probeTimer = null;
    var probeCancel = null;
    var probing = false;

    function tagged(state) {
      var out = {};
      if (state) for (var k in state) out[k] = state[k];
      out.sensorApp = appName;
      out.app = appName;
      out.appLabel = appLabelOf(appName);
      return out;
    }
    // syncReset 표식이 이후 일반 setState에 섞이지 않게 원본에서는 떼어 보관한다.
    function cleanState(state) {
      var out = {};
      if (state) for (var k in state) {
        if (k !== "syncReset" && k !== "resetSeq") out[k] = state[k];
      }
      return out;
    }
    // 앱 전환/재연결 시 폰이 이전 표시를 버리고 태블릿 상태로 다시 맞추게 한다.
    function broadcastSyncReset(state, target) {
      var base = cleanState(state || lastState || { phase: "idle" });
      lastState = base;
      resetSeq++;
      var payload = {};
      for (var k in base) payload[k] = base[k];
      payload.syncReset = true;
      payload.resetSeq = resetSeq;
      var host = target || current;
      if (!host) return Promise.resolve();
      return Promise.resolve(host.setState(tagged(payload)));
    }
    function clearOfflineTimer() {
      if (offlineTimer) clearTimeout(offlineTimer);
      offlineTimer = null;
    }
    function scheduleRecreate() {
      if (closed || recreating || newRoomInProgress || offlineTimer) return;
      offlineTimer = setTimeout(function () {
        offlineTimer = null;
        if (closed || recreating || newRoomInProgress) return;
        recreating = true;
        spawn(false);
      }, OFFLINE_RECONNECT_MS);
    }
    // 즉시 재연결: 기존 EventSource를 닫고 같은 방으로 호스트를 다시 만든다.
    // 폰 연결은 서버 방에 그대로 남아 있어 재스캔이 필요 없다.
    function respawnNow() {
      if (closed || recreating || newRoomInProgress) return false;
      clearOfflineTimer();
      recreating = true;
      spawn(false);
      return true;
    }
    // 상태 점검: 방 소멸(404)·5.5초 무응답이면 재연결, 서버는 살아 있는데
    // SSE만 끊긴 채 5.5초가 지났어도 재연결한다.
    function probe() {
      if (closed || !readyOnce || recreating || newRoomInProgress || probing) return;
      var room = current ? current.room() : null;
      if (!room) return;
      probing = true;
      probeCancel = fetchState(room, function (data, err, status) {
        probing = false;
        probeCancel = null;
        if (closed || recreating || newRoomInProgress) return;
        if (current && current.room() !== room) return; // 점검 중 방이 바뀜
        if (status === 404 || err === "timeout") { respawnNow(); return; }
        if (err) {
          // 네트워크 오류: SSE까지 끊긴 상태면 재연결을 예약하고,
          // SSE가 살아 있으면 다음 점검에서 다시 확인한다.
          if (onlineState === false) scheduleRecreate();
          return;
        }
        if (onlineState === false && offlineSince &&
            Date.now() - offlineSince >= OFFLINE_RECONNECT_MS) {
          respawnNow();
        }
      });
    }
    // 화면/네트워크 복귀 점검: SSE가 끊겨 있으면 기다리지 않고 재연결한다.
    function checkNow() {
      if (closed || !readyOnce) return;
      if (onlineState === false && respawnNow()) return;
      probe();
    }
    function onVisibilityChange() {
      if (document.visibilityState && document.visibilityState !== "visible") return;
      checkNow();
    }
    function onOnline() { checkNow(); }
    function spawn(fresh) {
      var gen = ++generation;
      if (current) current.close();
      seedLiveClient(fresh);
      var host = window.LiveSync.createHost(APP, {
        onEvent: function (slot, event) {
          if (gen === generation && !closed && handlers.onEvent) handlers.onEvent(slot, event);
        },
        onSlots: function (slots) {
          if (gen === generation && !closed && handlers.onSlots) handlers.onSlots(slots);
        },
        onStatus: function (online) {
          if (gen !== generation || closed) return;
          if (online) {
            onlineState = true;
            offlineSince = 0;
            clearOfflineTimer();
          } else {
            if (onlineState !== false) offlineSince = Date.now();
            onlineState = false;
            if (readyOnce) scheduleRecreate();
          }
          if (handlers.onStatus) handlers.onStatus(online);
        }
      });
      current = host;
      host.ready.then(function () {
        if (gen !== generation || closed) return;
        readyOnce = true;
        recreating = false;
        clearOfflineTimer();
        // SSE onopen이 뒤따라 오므로 오프라인 판정에 유예를 준다.
        if (onlineState === false) offlineSince = Date.now();
        persistShared();
        // 앱 열림/재연결/새 방 모두: 폰이 이전 앱 표시를 버리도록 자동 syncReset.
        broadcastSyncReset(lastState || { phase: "idle" }, host);
        var room = host.room();
        if (room && room !== lastRoom) {
          lastRoom = room;
          if (handlers.onRoomChange) handlers.onRoomChange(room, host.joinUrl());
        }
      }, function () {
        if (gen !== generation || closed) return;
        recreating = false;
        // 첫 연결 실패(서버 기상 지연 등)도 같은 방으로 계속 재시도한다.
        scheduleRecreate();
      });
      return host.ready;
    }

    // 종료/강제 정리: EventSource를 닫고 점검·재연결 타이머와 TTS를 정리한다.
    function closeHost() {
      if (closed) return;
      closed = true;
      generation++;
      clearOfflineTimer();
      if (probeTimer) { clearInterval(probeTimer); probeTimer = null; }
      if (probeCancel) { probeCancel(); probeCancel = null; }
      probing = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
      unregisterCleanup(closeHost);
      if (current) current.close();
      cancelTts();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);
    registerCleanup(closeHost);
    probeTimer = setInterval(function () {
      if (closed || document.hidden) return;
      // 타이머 스로틀로 오프라인 재연결이 늦어진 경우를 보정한다.
      if (onlineState === false && readyOnce && offlineSince &&
          Date.now() - offlineSince >= OFFLINE_RECONNECT_MS && !offlineTimer) {
        if (respawnNow()) return;
      }
      probe();
    }, PROBE_INTERVAL_MS);

    var api = {
      ready: spawn(false),
      room: function () { return current ? current.room() : null; },
      joinUrl: function () { return current ? current.joinUrl() : ""; },
      setState: function (state) {
        lastState = cleanState(state);
        if (current) return current.setState(tagged(lastState));
        return Promise.resolve();
      },
      syncReset: function (state) {
        return broadcastSyncReset(state);
      },
      kick: function (slot) {
        return current ? current.kick(slot) : Promise.resolve();
      },
      reset: function () {
        return current ? current.reset() : Promise.resolve();
      },
      // 새 QR 만들기: 기존 폰을 전부 해제(reset)하고 새 방 코드를 발급한다.
      newRoom: function () {
        if (newRoomPromise) return newRoomPromise;
        newRoomInProgress = true;
        clearOfflineTimer();
        var old = current;
        var resetDone = old ? Promise.race([
          old.reset(),
          new Promise(function (resolve) { setTimeout(resolve, 4000); })
        ]) : Promise.resolve();
        newRoomPromise = resetDone.then(function () {
          if (closed) throw new Error("closed");
          clearShared();
          lastRoom = null;
          recreating = true;
          return spawn(true);
        }).then(function () {
          newRoomPromise = null;
          newRoomInProgress = false;
          return api.room();
        }, function (e) {
          newRoomPromise = null;
          newRoomInProgress = false;
          throw e;
        });
        return newRoomPromise;
      },
      close: closeHost
    };
    return api;
  }

  function createDevice(appName, room, handlers) {
    handlers = handlers || {};
    var joinedSlot = null;
    var leaving = false;
    var rejoinTimer = null;
    var rejoinAttempts = 0;
    var rejoinInFlight = false;
    var hitSeq = 0;
    var probeTimer = null;
    var probeCancel = null;
    var probing = false;

    var dev = window.LiveSync.createDevice(APP, room, {
      onHostState: function (state) {
        if (handlers.onHostState) handlers.onHostState(state);
      },
      onKicked: function (reason) {
        // 서버 재시작·하트비트 만료(timeout/invalid)면 같은 팀으로 자동 재입장해
        // 미트 폰 연결을 유지한다. 선생님 해제·교체 입장은 그대로 알린다.
        if (!leaving && joinedSlot && (reason === "timeout" || reason === "invalid")) {
          // 재입장이 이미 진행 중이면 옛 연결의 해제 통지로 중복 재입장하지 않는다.
          if (!rejoinInFlight) scheduleRejoin();
          return;
        }
        joinedSlot = null;
        if (handlers.onKicked) handlers.onKicked(reason);
      }
    });

    function scheduleRejoin() {
      if (rejoinTimer || rejoinInFlight || leaving || !joinedSlot) return;
      if (rejoinAttempts >= REJOIN_MAX_ATTEMPTS) {
        joinedSlot = null;
        rejoinAttempts = 0;
        if (handlers.onKicked) handlers.onKicked("timeout");
        return;
      }
      rejoinAttempts++;
      rejoinTimer = setTimeout(function () {
        rejoinTimer = null;
        if (leaving || !joinedSlot) return;
        var slot = joinedSlot;
        rejoinInFlight = true;
        dev.join(slot).then(function () {
          rejoinInFlight = false;
          if (leaving || joinedSlot !== slot) return;
          rejoinAttempts = 0;
          if (handlers.onRejoined) handlers.onRejoined(slot);
        }, function () {
          rejoinInFlight = false;
          scheduleRejoin();
        });
      }, rejoinAttempts === 1 ? 2000 : REJOIN_DELAY_MS);
    }
    // 상태 점검: 방이 사라졌거나(404) 내 슬롯이 해제됐으면 재입장한다.
    // 재입장까지 2초 지연이 있어 선생님 해제(reset/kicked) 통지가 먼저 오면
    // joinedSlot이 비어 재입장이 취소된다. 네트워크 오류/무응답은 하트비트와
    // SSE 자체 재시도, online·화면 복귀 점검에 맡긴다.
    function probe() {
      if (leaving || !joinedSlot || probing || rejoinTimer || rejoinInFlight) return;
      probing = true;
      probeCancel = fetchState(room, function (data, err, status) {
        probing = false;
        probeCancel = null;
        if (leaving || !joinedSlot || rejoinTimer || rejoinInFlight) return;
        if (status === 404) { scheduleRejoin(); return; }
        if (err || !data || !Array.isArray(data.slots)) return;
        var connected = data.slots.some(function (x) {
          return Number(x.slot) === Number(joinedSlot) && x.connected;
        });
        if (!connected) scheduleRejoin();
      });
    }
    // 네트워크 복귀 시 옛 EventSource를 닫고 같은 팀으로 새로 입장해
    // SSE를 확실히 다시 연다. leave가 먼저 옛 연결을 닫으므로 교체 해제로
    // 오인되지 않는다.
    function forceRejoin() {
      if (leaving || !joinedSlot || rejoinTimer || rejoinInFlight) return;
      var slot = joinedSlot;
      rejoinInFlight = true;
      try { dev.leave(); } catch (e) {}
      dev.join(slot).then(function () {
        rejoinInFlight = false;
        if (leaving || joinedSlot !== slot) return;
        rejoinAttempts = 0;
        if (handlers.onRejoined) handlers.onRejoined(slot);
      }, function () {
        rejoinInFlight = false;
        scheduleRejoin();
      });
    }
    function onVisibilityChange() {
      if (document.visibilityState && document.visibilityState !== "visible") return;
      probe();
    }
    function onOnline() { forceRejoin(); }
    function startWatch() {
      if (probeTimer) return;
      document.addEventListener("visibilitychange", onVisibilityChange);
      window.addEventListener("online", onOnline);
      registerCleanup(leaveDevice);
      probeTimer = setInterval(function () {
        if (document.hidden) return;
        probe();
      }, PROBE_INTERVAL_MS);
    }
    function stopWatch() {
      if (probeTimer) { clearInterval(probeTimer); probeTimer = null; }
      if (probeCancel) { probeCancel(); probeCancel = null; }
      probing = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
      unregisterCleanup(leaveDevice);
    }
    // 종료/강제 정리: EventSource·하트비트·재입장/점검 타이머와 TTS를 정리한다.
    function leaveDevice() {
      leaving = true;
      joinedSlot = null;
      if (rejoinTimer) { clearTimeout(rejoinTimer); rejoinTimer = null; }
      stopWatch();
      dev.leave();
      cancelTts();
    }

    return {
      join: function (slot) {
        leaving = false;
        rejoinAttempts = 0;
        if (rejoinTimer) { clearTimeout(rejoinTimer); rejoinTimer = null; }
        startWatch();
        return dev.join(slot).then(function (j) {
          joinedSlot = slot;
          return j;
        });
      },
      send: function (event) {
        // 폰은 순수 센서: hit에 기기별 단조 증가 seq와 sentAt만 붙여 보낸다.
        // 원본 객체는 변형하지 않고 복사본을 전송한다.
        if (event && event.type === "hit") {
          var copy = {};
          for (var k in event) copy[k] = event[k];
          if (copy.seq === undefined || copy.seq === null) {
            hitSeq++;
            copy.seq = hitSeq;
          } else if (typeof copy.seq === "number" && copy.seq > hitSeq) {
            hitSeq = copy.seq;
          }
          if (copy.sentAt === undefined || copy.sentAt === null) copy.sentAt = Date.now();
          return dev.send(copy);
        }
        return dev.send(event);
      },
      slot: function () { return joinedSlot || dev.slot(); },
      leave: leaveDevice
    };
  }

  // 팀 입장 확인: 빈 팀이면 즉시 입장, 이미 연결된 팀이면 교체 확인 팝업.
  // (mobile-lock.js의 joinConfirm은 옛 strike 방을 조회하므로 센서 방용으로 따로 둔다.
  //  세로 고정·전체화면·3초 터치 잠금·해제 안내는 mobile-lock.js가 그대로 담당한다.)
  var confirmBusy = false;
  var confirmPopupShown = false;
  var confirmTimer = null;
  function joinConfirm(msg, ok) {
    if (confirmBusy) {
      // 해제 오버레이가 팝업을 지운 경우에만 다시 받을 수 있게 풀어 준다.
      if (confirmPopupShown && !document.getElementById("joinConfirmPopup")) {
        confirmBusy = false;
        confirmPopupShown = false;
      } else return;
    }
    confirmBusy = true;
    confirmPopupShown = false;
    var slot = parseInt(msg, 10);
    var room = new URLSearchParams(location.search).get("room");
    var done = false;
    function finish(proceed) {
      if (done) return;
      done = true;
      confirmBusy = false;
      confirmPopupShown = false;
      if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = null; }
      var popup = document.getElementById("joinConfirmPopup");
      if (popup) popup.remove();
      if (proceed) ok();
    }
    function show() {
      if (done || document.getElementById("joinConfirmPopup")) return;
      confirmPopupShown = true;
      var popup = document.createElement("div");
      popup.id = "joinConfirmPopup";
      popup.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;z-index:9999";
      var card = document.createElement("div");
      card.style.cssText = "background:#141923;color:#fff;padding:28px;border-radius:18px;max-width:86vw;text-align:center;font-size:20px;font-weight:800;line-height:1.5;word-break:keep-all";
      var msgEl = document.createElement("div");
      msgEl.style.cssText = "white-space:pre-line";
      msgEl.textContent = msg;
      var btnRow = document.createElement("div");
      btnRow.style.cssText = "display:flex;gap:12px;margin-top:22px";
      var noBtn = document.createElement("button");
      noBtn.type = "button";
      noBtn.textContent = "취소";
      noBtn.style.cssText = "flex:1;padding:16px;font-size:20px;font-weight:900;border:none;border-radius:12px;background:#2a3040;color:#fff;white-space:nowrap";
      noBtn.onclick = function () { finish(false); };
      var yesBtn = document.createElement("button");
      yesBtn.type = "button";
      yesBtn.textContent = "입장";
      yesBtn.style.cssText = "flex:1;padding:16px;font-size:20px;font-weight:900;border:none;border-radius:12px;background:#00df86;color:#071018;white-space:nowrap";
      yesBtn.onclick = function () { finish(true); };
      btnRow.appendChild(noBtn);
      btnRow.appendChild(yesBtn);
      card.appendChild(msgEl);
      card.appendChild(btnRow);
      popup.appendChild(card);
      document.body.appendChild(popup);
    }
    if (!room) { show(); return; }
    var base = (window.LiveSync && window.LiveSync.BASE) || "https://childfirst-playroom-live.onrender.com";
    var timedOut = false;
    confirmTimer = setTimeout(function () {
      confirmTimer = null;
      timedOut = true;
      show();
    }, 10000);
    fetch(base + "/api/live/" + APP + "/" + encodeURIComponent(room) + "/state")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = null; }
        if (done || timedOut) return;
        var occupied = d.slots && d.slots.some(function (x) { return x.slot === slot && x.connected; });
        if (!occupied) finish(true);
        else show();
      })
      .catch(function () {
        if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = null; }
        if (!done && !timedOut) show();
      });
  }

  window.SharedSensor = {
    APP: APP,
    APP_LABELS: APP_LABELS,
    STORAGE_KEY: STORAGE_KEY,
    savedRoom: savedRoom,
    createHost: createHost,
    createDevice: createDevice,
    phoneStatus: phoneStatus,
    joinConfirm: joinConfirm,
    forceCleanup: forceCleanup
  };
})();
