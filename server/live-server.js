// 아이퍼스트 플레이룸 공용 실시간 QR 동기화 서버 (의존성 없는 Node http + SSE)
// 앱: referee(심판 전광판) / sensor(미트 센서 공용 방: 타격·보스·릴레이) / strike·boss·relay(옛 방, 하위 호환)
// 방(room)마다 슬롯 1~10(심판 전광판은 경기장 10×심판 5명=1~50), 강제 덮어쓰기, 개별 해제·전체 초기화, 12초 하트비트 자동 해제.
// 슬롯별 해제 세대 번호 gen(초기 0): 선생님 해제(kick)·전체 초기화(reset)·강제 교체(replaced) 시 +1 되어
// 폰에 저장된 옛 gen의 이어하기가 무효화된다. timeout(하트비트·recover)·leave는 gen을 올리지 않아 자동 재입장이 유지된다.
"use strict";
const http = require("http");
const crypto = require("crypto");

const PORT = process.env.PORT || 10000;
const APPS = new Set(["referee", "sensor", "strike", "boss", "poomsae", "face", "relay"]);
const HEARTBEAT_LIMIT_MS = 12000;

// rooms: key `${app}/${room}` -> { app, room, hostToken, hostState, slots: Map<slot,{token,lastSeen}>, gens: Map<slot,gen>, hostClients:Set<res>, deviceClients:Map<token,res> }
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
// 슬롯 해제 세대 번호: 슬롯이 비어 있어도 방이 살아 있는 동안 유지된다.
function slotGen(r, slot) {
  if (!r.gens) r.gens = new Map();
  return r.gens.get(slot) || 0;
}
function bumpGen(r, slot) {
  const gen = slotGen(r, slot) + 1;
  r.gens.set(slot, gen);
  return gen;
}
// 점유 중 = 슬롯에 항목이 있고 하트비트가 살아 있음(12초 이내).
function slotEntryAlive(r, slot) {
  const entry = r.slots.get(slot);
  return entry && Date.now() - entry.lastSeen <= HEARTBEAT_LIMIT_MS ? entry : null;
}
function slotsView(r) {
  const out = [];
  for (let i = 1; i <= maxSlot(r.app); i++) out.push({ slot: i, connected: r.slots.has(i), gen: slotGen(r, i) });
  return out;
}
function send(res, obj) {
  try { res.write("data: " + JSON.stringify(obj) + "\n\n"); } catch (e) {}
}
function notifyHost(r, obj) { r.hostClients.forEach((res) => send(res, obj)); }
function notifySlots(r) { notifyHost(r, { type: "slots", slots: slotsView(r) }); }
function broadcastDevices(r, obj) { r.deviceClients.forEach((res) => send(res, obj)); }

// invalidate=true면 gen을 +1 해 저장된 이어하기 정보를 무효화한다(선생님 kick/reset, 강제 교체).
// timeout(하트비트 감시·recover)·left는 invalidate 없이 호출해 자동 재입장을 유지한다.
// 슬롯이 이미 비어 있어도 invalidate면 gen은 올린다(꺼져 있던 폰의 저장값 무효화 목적).
function kickSlot(r, slot, reason, invalidate) {
  const entry = r.slots.get(slot);
  if (invalidate) bumpGen(r, slot);
  if (!entry) {
    if (invalidate) notifySlots(r);
    return false;
  }
  r.slots.delete(slot);
  const res = r.deviceClients.get(entry.token);
  if (res) { send(res, { type: "kicked", reason: reason || "kicked", slot, gen: slotGen(r, slot) }); try { res.end(); } catch (e) {} r.deviceClients.delete(entry.token); }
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

  // 방 복구: POST /api/room/recover {app, room, hostToken}
  // 방·호스트 상태는 그대로 유지하고, 좀비 호스트 SSE를 종료한 뒤
  // 5초 이상 하트비트가 없는 슬롯만 해제하고, 살아있는 폰에 syncReset을 보낸다.
  // 방 코드만 아는 폰이 호스트를 끊지 못하게 호스트 토큰을 확인한다.
  if (req.method === "POST" && parts[0] === "api" && parts[1] === "room" && parts[2] === "recover" && parts.length === 3) {
    const body = await readBody(req);
    if (!APPS.has(body.app) || typeof body.room !== "string" || !body.room) { json(res, 400, { error: "app/room required" }); return; }
    const r = getRoom(body.app, body.room);
    if (!r) { json(res, 404, { error: "room not found" }); return; }
    if (body.hostToken !== r.hostToken) { json(res, 403, { error: "host only" }); return; }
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

  // 점유/유효성 조회(이어하기 버튼 표시 판단용):
  // GET /api/live/:app/:room/slot-check?slot=N&gen=G[&token=T]
  // -> 200 {exists, slot, occupied, valid, gen, self}
  //   exists=false: 방 없음(gen=null). valid: gen이 현재 gen과 일치(해제 무효화 안 됨). gen 생략/형식 오류면 valid=false.
  //   occupied: 다른 기기가 하트비트 살아 있는 상태로 점유 중. token이 점유자와 일치하면 self=true, occupied=false.
  //   이어하기 버튼 표시 조건: exists && valid && !occupied
  if (req.method === "GET" && parts[4] === "slot-check" && parts.length === 5) {
    const slot = Number(url.searchParams.get("slot"));
    if (!Number.isInteger(slot) || slot < 1 || slot > maxSlot(app)) { json(res, 400, { error: "slot 1-" + maxSlot(app) }); return; }
    const roomObj = getRoom(app, parts[3]);
    if (!roomObj) { json(res, 200, { exists: false, slot, occupied: false, valid: false, gen: null, self: false }); return; }
    roomObj.lastActivity = Date.now();
    const genParam = url.searchParams.get("gen");
    const genNum = genParam === null || genParam.trim() === "" ? NaN : Number(genParam);
    const curGen = slotGen(roomObj, slot);
    const entry = slotEntryAlive(roomObj, slot);
    const tk = url.searchParams.get("token");
    const self = !!(entry && tk && entry.token === tk);
    json(res, 200, {
      exists: true,
      slot,
      occupied: !!entry && !self,
      valid: Number.isInteger(genNum) && genNum >= 0 && genNum === curGen,
      gen: curGen,
      self
    });
    return;
  }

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
        rooms.set(app + "/" + room, { app, room, hostToken, hostState: null, slots: new Map(), gens: new Map(), hostClients: new Set(), deviceClients: new Map(), lastActivity: Date.now() });
        json(res, 200, { room, hostToken, slots: slotsView(getRoom(app, room)) }); return;
      }
    }
    do { room = roomCode(); } while (getRoom(app, room));
    const hostToken = token();
    rooms.set(app + "/" + room, { app, room, hostToken, hostState: null, slots: new Map(), gens: new Map(), hostClients: new Set(), deviceClients: new Map(), lastActivity: Date.now() });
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

  // 슬롯 입장(강제 덮어쓰기): POST /join {slot[, resumeGen, token]}
  // - resumeGen 없음: 일반 입장. 점유 중이면 강제 교체하고 gen을 +1 해 교체된 폰의 저장값을 무효화한다
  //   (새 폰은 오른 gen을 받는다). 빈 슬롯 입장은 gen을 올리지 않는다.
  // - resumeGen 있음: 이어하기 전용. 현재 gen과 다르면 409 {error:"stale-gen", valid:false, occupied, gen, slot},
  //   다른 기기가 점유 중이면(본인 token 일치 제외) 교체하지 않고 409 {error:"occupied", valid:true, occupied:true, gen, slot}.
  // - 성공: 200 {token, slot, gen, hostState}. 폰은 이 gen을 저장해야 한다(남을 교체해 입장하면 gen이 오른 값을 받는다).
  //   본인 token이 점유자와 일치하는 재입장(새로고침 등)은 gen을 올리지 않는다.
  if (action === "join") {
    const slot = Number(body.slot);
    if (!Number.isInteger(slot) || slot < 1 || slot > maxSlot(app)) { json(res, 400, { error: "slot 1-" + maxSlot(app) }); return; }
    const hasResume = body.resumeGen !== undefined && body.resumeGen !== null;
    if (hasResume && (!Number.isInteger(body.resumeGen) || body.resumeGen < 0)) { json(res, 400, { error: "resumeGen must be a non-negative integer" }); return; }
    let entry = slotEntryAlive(r, slot);
    if (r.slots.has(slot) && !entry) kickSlot(r, slot, "timeout"); // 하트비트 죽은 좀비 항목 정리(gen 무효화 없음)
    const curGen = slotGen(r, slot);
    if (hasResume && body.resumeGen !== curGen) {
      json(res, 409, { error: "stale-gen", valid: false, occupied: !!entry, gen: curGen, slot });
      return;
    }
    if (entry) {
      const self = typeof body.token === "string" && body.token === entry.token;
      if (hasResume && !self) {
        json(res, 409, { error: "occupied", valid: true, occupied: true, gen: curGen, slot });
        return;
      }
      kickSlot(r, slot, "replaced", !self);
    }
    const tk = token();
    r.slots.set(slot, { token: tk, lastSeen: Date.now() });
    notifySlots(r);
    json(res, 200, { token: tk, slot, gen: slotGen(r, slot), hostState: r.hostState });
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
    if (!Number.isInteger(slot) || slot < 1 || slot > maxSlot(app)) { json(res, 400, { error: "slot 1-" + maxSlot(app) }); return; }
    // 선생님 명시 해제: 연결 중이면 kicked 이벤트, gen +1로 저장값 무효화(빈 슬롯이어도 gen은 오른다).
    // ok는 실제로 연결돼 있던 폰을 끊었는지 여부.
    const ok = kickSlot(r, slot, "kicked", true);
    json(res, 200, { ok, slot, gen: slotGen(r, slot) });
    return;
  }
  if (action === "reset") {
    // 전체 초기화: 점유 슬롯은 reset 이벤트로 끊고, 빈 슬롯 포함 전 슬롯 gen +1로 저장값 전부 무효화.
    for (let slot = 1; slot <= maxSlot(app); slot++) {
      if (r.slots.has(slot)) kickSlot(r, slot, "reset", true);
      else bumpGen(r, slot);
    }
    notifySlots(r);
    json(res, 200, { ok: true, slots: slotsView(r) });
    return;
  }
  json(res, 404, { error: "not found" });
});

server.listen(PORT, () => console.log("live server listening on", PORT));
