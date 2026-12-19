// 아이퍼스트 플레이룸 공용 실시간 QR 동기화 서버 (의존성 없는 Node http + SSE)
// 앱: referee(심판 전광판) / sensor(미트 센서 공용 방: 타격·보스·릴레이) / strike·boss·relay(옛 방, 하위 호환)
// 방(room)마다 슬롯 1~10(심판 전광판은 경기장 10×심판 5명=1~50), 강제 덮어쓰기, 개별 해제·전체 초기화, 12초 하트비트 자동 해제.
"use strict";
const http = require("http");
const crypto = require("crypto");

const PORT = process.env.PORT || 10000;
const APPS = new Set(["referee", "sensor", "strike", "boss", "poomsae", "face", "relay"]);
const HEARTBEAT_LIMIT_MS = 12000;

// rooms: key `${app}/${room}` -> { app, room, hostToken, hostState, slots: Map<slot,{token,lastSeen}>, hostClients:Set<res>, deviceClients:Map<token,res> }
const rooms = new Map();

function token() { return crypto.randomBytes(16).toString("hex"); }
function roomCode() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 6; i++) s += chars[crypto.randomInt(chars.length)];
  return s;
}
function getRoom(app, room) { return rooms.get(app + "/" + room); }
function maxSlot(app) { return app === "referee" ? 50 : 10; }
function slotsView(r) {
  const out = [];
  for (let i = 1; i <= maxSlot(r.app); i++) out.push({ slot: i, connected: r.slots.has(i) });
  return out;
}
function send(res, obj) {
  try { res.write("data: " + JSON.stringify(obj) + "\n\n"); } catch (e) {}
}
function notifyHost(r, obj) { r.hostClients.forEach((res) => send(res, obj)); }
function notifySlots(r) { notifyHost(r, { type: "slots", slots: slotsView(r) }); }
function broadcastDevices(r, obj) { r.deviceClients.forEach((res) => send(res, obj)); }

function kickSlot(r, slot, reason) {
  const entry = r.slots.get(slot);
  if (!entry) return false;
  r.slots.delete(slot);
  const res = r.deviceClients.get(entry.token);
  if (res) { send(res, { type: "kicked", reason: reason || "kicked" }); try { res.end(); } catch (e) {} r.deviceClients.delete(entry.token); }
  notifySlots(r);
  return true;
}

// 하트비트 감시: 12초 무응답 슬롯 자동 해제
setInterval(() => {
  const now = Date.now();
  rooms.forEach((r, key) => {
    [...r.slots.entries()].forEach(([slot, entry]) => {
      if (now - entry.lastSeen > HEARTBEAT_LIMIT_MS) kickSlot(r, slot, "timeout");
    });
    if (!r.slots.size && !r.hostClients.size && !r.deviceClients.size &&
        now - (r.lastActivity || 0) > 24 * 3600 * 1000) rooms.delete(key);
  });
}, 2000).unref();

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS"
  });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    let tooLarge = false;
    req.on("data", (c) => {
      if (tooLarge) return;
      data += c;
      if (data.length > 1048576) { tooLarge = true; data = ""; }
    });
    req.on("end", () => {
      if (tooLarge) { resolve({ __tooLarge: true }); return; }
      try { resolve(JSON.parse(data || "{}")); } catch (e) { resolve({}); }
    });
    req.on("error", () => resolve({}));
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const parts = url.pathname.split("/").filter(Boolean); // api, live, :app, ...
  if (req.method === "OPTIONS") { json(res, 204, {}); return; }
  if (url.pathname === "/" || url.pathname === "/health") { json(res, 200, { ok: true, service: "childfirst-playroom-live" }); return; }

  // 방 복구: POST /api/room/recover {app, room}
  // 방·호스트 상태는 그대로 유지하고, 좀비 호스트 SSE를 종료한 뒤
  // 5초 이상 하트비트가 없는 슬롯만 해제하고, 살아있는 폰에 syncReset을 보낸다.
  if (req.method === "POST" && parts[0] === "api" && parts[1] === "room" && parts[2] === "recover" && parts.length === 3) {
    const body = await readBody(req);
    if (!APPS.has(body.app) || typeof body.room !== "string" || !body.room) { json(res, 400, { error: "app/room required" }); return; }
    const r = getRoom(body.app, body.room);
    if (!r) { json(res, 404, { error: "room not found" }); return; }
    const now = Date.now();
    r.lastActivity = now;
    // 좀비 호스트 SSE 강제 종료(새 호스트가 다시 연결한다).
    const closedHostClients = r.hostClients.size;
    r.hostClients.forEach((hostRes) => {
      try { hostRes.end(); } catch (e) {}
      try { if (hostRes.socket) hostRes.socket.destroy(); } catch (e) {}
    });
    r.hostClients.clear();
    // 5초 이상 하트비트 없는 슬롯 해제(timeout이라 폰이 살아나면 자동 재입장 가능).
    const kickedSlots = [];
    [...r.slots.entries()].forEach(([slot, entry]) => {
      if (now - entry.lastSeen >= 5000 && kickSlot(r, slot, "timeout")) kickedSlots.push(slot);
    });
    // 살아있는 폰에 기존 host-state 형식으로 syncReset 브로드캐스트.
    // resetSeq는 호스트 카운터와 겹치지 않게 현재 시각을 써서 폰이 매번 새 리셋으로 인식하게 한다.
    const base = r.hostState && typeof r.hostState === "object" && !Array.isArray(r.hostState) ? r.hostState : { phase: "idle" };
    r.hostState = { ...base, syncReset: true, resetSeq: now };
    const aliveSlots = [];
    r.slots.forEach((entry, slot) => {
      aliveSlots.push(slot);
      const deviceRes = r.deviceClients.get(entry.token);
      if (deviceRes) send(deviceRes, { type: "host-state", state: r.hostState });
    });
    json(res, 200, { ok: true, app: r.app, room: r.room, slots: slotsView(r), closedHostClients, kickedSlots, aliveSlots });
    return;
  }

  if (parts[0] !== "api" || parts[1] !== "live" || !APPS.has(parts[2])) { json(res, 404, { error: "not found" }); return; }
  const app = parts[2];

  // 방 생성/복구: POST /api/live/:app/rooms {room?, hostToken?}
  if (req.method === "POST" && parts[3] === "rooms" && parts.length === 4) {
    const body = await readBody(req);
    let room = typeof body.room === "string" && /^[A-Z0-9]{4,10}$/.test(body.room) ? body.room : null;
    if (room) {
      const existing = getRoom(app, room);
      if (existing) {
        if (body.hostToken && body.hostToken === existing.hostToken) { json(res, 200, { room, hostToken: existing.hostToken, slots: slotsView(existing) }); return; }
        room = null; // 남의 방이면 새 코드 발급
      } else {
        const hostToken = typeof body.hostToken === "string" && body.hostToken.length >= 16 ? body.hostToken : token();
        rooms.set(app + "/" + room, { app, room, hostToken, hostState: null, slots: new Map(), hostClients: new Set(), deviceClients: new Map(), lastActivity: Date.now() });
        json(res, 200, { room, hostToken, slots: slotsView(getRoom(app, room)) }); return;
      }
    }
    do { room = roomCode(); } while (getRoom(app, room));
    const hostToken = token();
    rooms.set(app + "/" + room, { app, room, hostToken, hostState: null, slots: new Map(), hostClients: new Set(), deviceClients: new Map(), lastActivity: Date.now() });
    json(res, 200, { room, hostToken, slots: slotsView(getRoom(app, room)) });
    return;
  }

  const room = parts[3];
  const action = parts[4];
  const r = room ? getRoom(app, room) : null;
  if (!r) { json(res, 404, { error: "room not found" }); return; }
  r.lastActivity = Date.now();

  if (req.method === "GET" && action === "state") {
    json(res, 200, { slots: slotsView(r), hostState: r.hostState });
    return;
  }

  // SSE 스트림: GET /stream?role=host&hostToken= | role=device&token=
  if (req.method === "GET" && action === "stream") {
    const role = url.searchParams.get("role");
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      "Access-Control-Allow-Origin": "*"
    });
    res.write(": connected\n\n");
    const keep = setInterval(() => { try { res.write(": ping\n\n"); } catch (e) {} }, 15000);
    if (role === "host") {
      if (url.searchParams.get("hostToken") !== r.hostToken) { clearInterval(keep); res.end(); return; }
      r.hostClients.add(res);
      send(res, { type: "slots", slots: slotsView(r) });
      req.on("close", () => { clearInterval(keep); r.hostClients.delete(res); });
    } else {
      const tk = url.searchParams.get("token");
      const entry = [...r.slots.values()].find((e) => e.token === tk);
      if (!entry) { send(res, { type: "kicked", reason: "invalid" }); clearInterval(keep); res.end(); return; }
      r.deviceClients.set(tk, res);
      send(res, { type: "host-state", state: r.hostState });
      req.on("close", () => { clearInterval(keep); if (r.deviceClients.get(tk) === res) r.deviceClients.delete(tk); });
    }
    return;
  }

  if (req.method !== "POST") { json(res, 405, { error: "method" }); return; }
  const body = await readBody(req);

  // 슬롯 입장(강제 덮어쓰기): POST /join {slot}
  if (action === "join") {
    const slot = Number(body.slot);
    if (!Number.isInteger(slot) || slot < 1 || slot > maxSlot(app)) { json(res, 400, { error: "slot 1-" + maxSlot(app) }); return; }
    if (r.slots.has(slot)) kickSlot(r, slot, "replaced");
    const tk = token();
    r.slots.set(slot, { token: tk, lastSeen: Date.now() });
    notifySlots(r);
    json(res, 200, { token: tk, slot, hostState: r.hostState });
    return;
  }

  const slotOf = (tk) => { for (const [s, e] of r.slots) if (e.token === tk) return s; return null; };

  if (action === "heartbeat") {
    const slot = slotOf(body.token);
    if (slot == null) { json(res, 401, { error: "kicked" }); return; }
    r.slots.get(slot).lastSeen = Date.now();
    json(res, 200, { ok: true, slot });
    return;
  }
  if (action === "event") {
    const slot = slotOf(body.token);
    if (slot == null) { json(res, 401, { error: "kicked" }); return; }
    r.slots.get(slot).lastSeen = Date.now();
    notifyHost(r, { type: "event", slot, event: body.event || {} });
    json(res, 200, { ok: true });
    return;
  }
  if (action === "leave") {
    const slot = slotOf(body.token);
    if (slot != null) kickSlot(r, slot, "left");
    json(res, 200, { ok: true });
    return;
  }

  // 호스트 전용
  if (body.hostToken !== r.hostToken) { json(res, 403, { error: "host only" }); return; }
  if (action === "host-state") {
    r.hostState = body.state || null;
    broadcastDevices(r, { type: "host-state", state: r.hostState });
    json(res, 200, { ok: true });
    return;
  }
  if (action === "kick") {
    const slot = Number(body.slot);
    json(res, 200, { ok: kickSlot(r, slot, "kicked") });
    return;
  }
  if (action === "reset") {
    [...r.slots.keys()].forEach((slot) => kickSlot(r, slot, "reset"));
    json(res, 200, { ok: true });
    return;
  }
  json(res, 404, { error: "not found" });
});

server.listen(PORT, () => console.log("live server listening on", PORT));
