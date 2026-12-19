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

    function stopTimers() {
      if (hbTimer) clearInterval(hbTimer);
      hbTimer = null;
      if (es) es.close();
      es = null;
    }
    function handleKicked(reason) {
      if (kicked) return;
      kicked = true;
      stopTimers();
      token = null;
      if (handlers.onKicked) handlers.onKicked(reason);
    }
    function connect() {
      if (es) es.close();
      es = new EventSource(BASE + "/api/live/" + app + "/" + room + "/stream?role=device&token=" + encodeURIComponent(token));
      es.onmessage = function (m) {
        var msg;
        try { msg = JSON.parse(m.data); } catch (e) { return; }
        if (msg.type === "host-state" && handlers.onHostState) handlers.onHostState(msg.state);
        if (msg.type === "kicked") handleKicked(msg.reason);
      };
    }
    function heartbeat() {
      if (!token) return;
      post("/api/live/" + app + "/" + room + "/heartbeat", { token: token })
        .catch(function (e) { if (e.status === 401) handleKicked("timeout"); });
    }

    return {
      join: function (s, opts) {
        kicked = false;
        var body = { slot: s };
        if (opts && typeof opts.resumeGen === "number") body.resumeGen = opts.resumeGen;
        if (opts && typeof opts.gen === "number" && body.resumeGen === undefined) body.resumeGen = opts.gen;
        return post("/api/live/" + app + "/" + room + "/join", body).then(function (j) {
          token = j.token; slot = j.slot;
          connect();
          if (hbTimer) clearInterval(hbTimer);
          hbTimer = setInterval(heartbeat, 4000);
          if (handlers.onHostState) handlers.onHostState(j.hostState);
          return j;
        });
      },
      send: function (event) {
        if (!token) return Promise.reject(new Error("not joined"));
        return post("/api/live/" + app + "/" + room + "/event", { token: token, event: event })
          .catch(function (e) { if (e.status === 401) handleKicked("timeout"); throw e; });
      },
      slot: function () { return slot; },
      leave: function () {
        var tk = token;
        stopTimers();
        token = null; slot = null;
        if (tk) post("/api/live/" + app + "/" + room + "/leave", { token: tk }).catch(function () {});
      }
    };
  }

  window.LiveSync = { createHost: createHost, createDevice: createDevice, BASE: BASE };
})();
