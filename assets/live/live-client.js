// 공용 실시간 QR 동기화 클라이언트 (심판 전광판·타격 챌린지·보스 챌린지 공용)
// 호스트(TV): LiveSync.createHost(app, { onEvent(slot,event), onSlots(slots), onStatus(online) })
//   -> { ready:Promise, room(), joinUrl(), setState(state), kick(slot), reset(), close() }
// 기기(폰): LiveSync.createDevice(app, room, { onHostState(state), onKicked(reason) })
//   -> { join(slot):Promise, send(event), slot(), leave() }
(function () {
  "use strict";
  var BASE = "https://childfirst-playroom-live.onrender.com";

  function post(path, body) {
    return fetch(BASE + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || ("HTTP " + r.status)); e.status = r.status; throw e; }
        return j;
      });
    });
  }

  function createHost(app, handlers) {
    handlers = handlers || {};
    var KEY = "ifirst_live_host_" + app;
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) {}
    var room = saved.room || null;
    var hostToken = saved.hostToken || null;
    var es = null;
    var closed = false;
    var lastState = null;

    function connect() {
      if (closed || !room) return;
      if (es) es.close();
      es = new EventSource(BASE + "/api/live/" + app + "/" + room + "/stream?role=host&hostToken=" + encodeURIComponent(hostToken));
      es.onopen = function () { if (handlers.onStatus) handlers.onStatus(true); };
      es.onerror = function () { if (handlers.onStatus) handlers.onStatus(false); };
      es.onmessage = function (m) {
        var msg;
        try { msg = JSON.parse(m.data); } catch (e) { return; }
        if (msg.type === "slots" && handlers.onSlots) handlers.onSlots(msg.slots);
        if (msg.type === "event" && handlers.onEvent) handlers.onEvent(msg.slot, msg.event);
      };
    }

    function createRoom(attempt) {
      return post("/api/live/" + app + "/rooms", { room: room, hostToken: hostToken }).catch(function (e) {
        if (closed || attempt >= 12) throw e;
        if (handlers.onStatus) handlers.onStatus(false);
        return new Promise(function (r) { setTimeout(r, 5000); }).then(function () { return createRoom(attempt + 1); });
      });
    }
    var ready = createRoom(0).then(function (j) {
      // 닫힌 뒤(재연결로 교체됨) 늦게 도착한 응답은 저장·연결·통지를 하지 않는다
      if (closed) return j;
      room = j.room; hostToken = j.hostToken;
      try { localStorage.setItem(KEY, JSON.stringify({ room: room, hostToken: hostToken })); } catch (e) {}
      connect();
      if (handlers.onSlots && j.slots) handlers.onSlots(j.slots);
      if (lastState) api.setState(lastState);
      return j;
    });

    var api = {
      ready: ready,
      room: function () { return room; },
      joinUrl: function () {
        return location.origin + location.pathname + "?join=1&room=" + room;
      },
      setState: function (state) {
        lastState = state;
        if (!room) return Promise.resolve();
        return post("/api/live/" + app + "/" + room + "/host-state", { hostToken: hostToken, state: state }).catch(function () {});
      },
      kick: function (slot) {
        return post("/api/live/" + app + "/" + room + "/kick", { hostToken: hostToken, slot: slot }).catch(function () {});
      },
      reset: function () {
        return post("/api/live/" + app + "/" + room + "/reset", { hostToken: hostToken }).catch(function () {});
      },
      close: function () { closed = true; if (es) es.close(); }
    };
    return api;
  }

  function createDevice(app, room, handlers) {
    handlers = handlers || {};
    var token = null;
    var slot = null;
    var es = null;
    var hbTimer = null;
    var kicked = false;
    var joining = 0; // 입장 요청 중 옛 연결 해제 통지가 새 입장을 끊지 않게 한다
    var joinSeq = 0; // 입장 세대: 늦게 도착한 옛 join 응답이 소켓을 되살리지 않게 한다

    function stopTimers() {
      if (hbTimer) clearInterval(hbTimer);
      hbTimer = null;
      if (es) es.close();
      es = null;
    }
    function handleKicked(reason, forToken) {
      // 재입장으로 토큰이 바뀐 뒤 도착한 옛 연결의 해제 통지는 새 연결을 끊지 않는다.
      if (forToken !== undefined && forToken !== token) return;
      if (joining > 0) return; // 입장 결과가 최종 상태를 정한다
      if (kicked) return;
      kicked = true;
      stopTimers();
      token = null;
      if (handlers.onKicked) handlers.onKicked(reason);
    }
    function connect() {
      if (es) es.close();
      var tk = token;
      es = new EventSource(BASE + "/api/live/" + app + "/" + room + "/stream?role=device&token=" + encodeURIComponent(tk));
      es.onmessage = function (m) {
        if (tk !== token) return; // 옛 연결의 늦은 메시지 무시
        var msg;
        try { msg = JSON.parse(m.data); } catch (e) { return; }
        if (msg.type === "host-state" && handlers.onHostState) handlers.onHostState(msg.state);
        if (msg.type === "kicked") handleKicked(msg.reason, tk);
      };
    }
    function heartbeat() {
      if (!token) return;
      var tk = token;
      post("/api/live/" + app + "/" + room + "/heartbeat", { token: tk })
        .catch(function (e) { if (e.status === 401) handleKicked("timeout", tk); });
    }

    return {
      join: function (s, opts) {
        kicked = false;
        joining++;
        var seq = ++joinSeq;
        var body = { slot: s };
        if (opts && typeof opts.resumeGen === "number") body.resumeGen = opts.resumeGen;
        if (opts && typeof opts.gen === "number" && body.resumeGen === undefined) body.resumeGen = opts.gen;
        // 자기 슬롯 토큰: 새로고침/재입장 시 서버가 self로 보고 gen을 올리지 않는다.
        if (opts && typeof opts.token === "string" && opts.token) body.token = opts.token;
        return post("/api/live/" + app + "/" + room + "/join", body).then(function (j) {
          joining--;
          if (seq !== joinSeq) {
            // 이탈/새 입장이 먼저 일어남: 이 토큰의 슬롯만 정리하고 연결하지 않는다
            if (j && j.token) post("/api/live/" + app + "/" + room + "/leave", { token: j.token }).catch(function () {});
            return j;
          }
          token = j.token; slot = j.slot;
          connect();
          if (hbTimer) clearInterval(hbTimer);
          hbTimer = setInterval(heartbeat, 4000);
          if (handlers.onHostState) handlers.onHostState(j.hostState);
          return j;
        }, function (e) { joining--; throw e; });
      },
      send: function (event) {
        if (!token) return Promise.reject(new Error("not joined"));
        var tk = token;
        return post("/api/live/" + app + "/" + room + "/event", { token: tk, event: event })
          .catch(function (e) { if (e.status === 401) handleKicked("timeout", tk); throw e; });
      },
      slot: function () { return slot; },
      leave: function () {
        joinSeq++; // 진행 중인 join 응답이 이탈 뒤 소켓을 되살리지 않게 한다
        var tk = token;
        stopTimers();
        token = null; slot = null;
        if (tk) post("/api/live/" + app + "/" + room + "/leave", { token: tk }).catch(function () {});
      }
    };
  }

  window.LiveSync = { createHost: createHost, createDevice: createDevice, BASE: BASE };
})();
