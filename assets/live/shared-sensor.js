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
// - 태블릿 호스트: 연결이 끊긴 채 10초가 지나면 같은 방으로 자동 재연결한다
//   (서버 재시작으로 방이 사라진 경우에도 같은 코드로 방을 다시 만든다).
// - 새 QR 만들기: host.newRoom() — 기존 폰 연결을 해제하고 새 방 코드를 발급한다.
// - 스마트폰: 서버 재시작 등으로 timeout/invalid 해제가 오면 같은 팀으로 자동 재입장한다.
//   선생님이 해제한 경우(kicked/reset/replaced)는 자동 재입장하지 않는다.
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
  var OFFLINE_RECONNECT_MS = 10000;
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

  function createHost(appName, handlers) {
    handlers = handlers || {};
    var current = null;
    var generation = 0;
    var closed = false;
    var readyOnce = false;
    var recreating = false;
    var offlineTimer = null;
    var newRoomPromise = null;
    var lastState = null;
    var lastRoom = null;
    var resetSeq = 0;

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
      if (closed || recreating || offlineTimer) return;
      offlineTimer = setTimeout(function () {
        offlineTimer = null;
        if (closed || recreating) return;
        recreating = true;
        spawn(false);
      }, OFFLINE_RECONNECT_MS);
    }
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
          if (online) clearOfflineTimer();
          else if (readyOnce) scheduleRecreate();
          if (handlers.onStatus) handlers.onStatus(online);
        }
      });
      current = host;
      host.ready.then(function () {
        if (gen !== generation || closed) return;
        readyOnce = true;
        recreating = false;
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
          return api.room();
        }, function (e) {
          newRoomPromise = null;
          throw e;
        });
        return newRoomPromise;
      },
      close: function () {
        closed = true;
        clearOfflineTimer();
        if (current) current.close();
      }
    };
    return api;
  }

  function createDevice(appName, room, handlers) {
    handlers = handlers || {};
    var joinedSlot = null;
    var leaving = false;
    var rejoinTimer = null;
    var rejoinAttempts = 0;
    var hitSeq = 0;

    var dev = window.LiveSync.createDevice(APP, room, {
      onHostState: function (state) {
        if (handlers.onHostState) handlers.onHostState(state);
      },
      onKicked: function (reason) {
        // 서버 재시작·하트비트 만료(timeout/invalid)면 같은 팀으로 자동 재입장해
        // 미트 폰 연결을 유지한다. 선생님 해제·교체 입장은 그대로 알린다.
        if (!leaving && joinedSlot && (reason === "timeout" || reason === "invalid")) {
          scheduleRejoin();
          return;
        }
        joinedSlot = null;
        if (handlers.onKicked) handlers.onKicked(reason);
      }
    });

    function scheduleRejoin() {
      if (rejoinTimer || leaving || !joinedSlot) return;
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
        dev.join(joinedSlot).then(function () {
          rejoinAttempts = 0;
          if (handlers.onRejoined) handlers.onRejoined(joinedSlot);
        }, function () {
          scheduleRejoin();
        });
      }, rejoinAttempts === 1 ? 2000 : REJOIN_DELAY_MS);
    }

    return {
      join: function (slot) {
        leaving = false;
        rejoinAttempts = 0;
        if (rejoinTimer) { clearTimeout(rejoinTimer); rejoinTimer = null; }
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
      leave: function () {
        leaving = true;
        joinedSlot = null;
        if (rejoinTimer) { clearTimeout(rejoinTimer); rejoinTimer = null; }
        dev.leave();
      }
    };
  }

  // 팀 입장 확인: 빈 팀이면 즉시 입장, 이미 연결된 팀이면 교체 확인 팝업.
  // (mobile-lock.js의 joinConfirm은 옛 strike 방을 조회하므로 센서 방용으로 따로 둔다.
  //  세로 고정·전체화면·3초 터치 잠금·해제 안내는 mobile-lock.js가 그대로 담당한다.)
  var confirmBusy = false;
  var confirmPopupShown = false;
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
    var timer = setTimeout(function () { timedOut = true; show(); }, 10000);
    fetch(base + "/api/live/" + APP + "/" + encodeURIComponent(room) + "/state")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        clearTimeout(timer);
        if (done || timedOut) return;
        var occupied = d.slots && d.slots.some(function (x) { return x.slot === slot && x.connected; });
        if (!occupied) finish(true);
        else show();
      })
      .catch(function () {
        clearTimeout(timer);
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
    joinConfirm: joinConfirm
  };
})();
