// 얼굴 출석 암호화 도우미
// - 기기 보관: 추출 불가(non-extractable) AES-GCM 키를 IndexedDB에 두고 특징값·사진을 암호화해 저장
// - 방 전송: 방 코드에서 HKDF로 파생한 키로 AES-GCM 암호화 (서버·방 상태에 평문 벡터/사진을 남기지 않음)
(function (global) {
  "use strict";
  var subtle = global.crypto && global.crypto.subtle;
  var encoder = new TextEncoder();
  var decoder = new TextDecoder();
  var roomKeyCache = {};

  function available() { return Boolean(subtle); }
  function toB64(buf) {
    var bytes = new Uint8Array(buf), bin = "";
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }
  function fromB64(b64) {
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  function encryptJSON(key, obj) {
    var iv = global.crypto.getRandomValues(new Uint8Array(12));
    return subtle.encrypt({ name: "AES-GCM", iv: iv }, key, encoder.encode(JSON.stringify(obj)))
      .then(function (data) { return { v: 1, iv: toB64(iv), data: toB64(data) }; });
  }
  function decryptJSON(key, envelope) {
    if (!envelope || envelope.v !== 1 || !envelope.iv || !envelope.data) {
      return Promise.reject(new Error("암호문 형식이 올바르지 않아요."));
    }
    return subtle.decrypt({ name: "AES-GCM", iv: fromB64(envelope.iv) }, key, fromB64(envelope.data))
      .then(function (plain) { return JSON.parse(decoder.decode(plain)); });
  }

  // 기기 키: IndexedDB에 CryptoKey 객체 그대로 보관 (추출 불가라 키 원문은 꺼낼 수 없음)
  function idb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open("ifirst-face-vault", 1);
      req.onupgradeneeded = function () { req.result.createObjectStore("keys"); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idbGet(db, key) {
    return new Promise(function (resolve, reject) {
      var req = db.transaction("keys", "readonly").objectStore("keys").get(key);
      req.onsuccess = function () { resolve(req.result || null); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idbPut(db, key, value) {
    return new Promise(function (resolve, reject) {
      var req = db.transaction("keys", "readwrite").objectStore("keys").put(value, key);
      req.onsuccess = function () { resolve(); };
      req.onerror = function () { reject(req.error); };
    });
  }
  var deviceKeyPromise = null;
  function deviceKey() {
    if (!available() || !global.indexedDB) return Promise.reject(new Error("이 기기에서는 암호화 저장을 쓸 수 없어요."));
    if (!deviceKeyPromise) {
      deviceKeyPromise = idb().then(function (db) {
        return idbGet(db, "device-key").then(function (saved) {
          if (saved) return saved;
          return subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
            .then(function (key) { return idbPut(db, "device-key", key).then(function () { return key; }); });
        });
      });
      deviceKeyPromise.catch(function () { deviceKeyPromise = null; });
    }
    return deviceKeyPromise;
  }

  // 방 전송 키: 방 코드를 아는 기기(호스트·입구 태블릿)만 파생 가능
  function roomKey(room) {
    room = String(room || "");
    if (!available() || !room) return Promise.reject(new Error("방 코드가 없어요."));
    if (!roomKeyCache[room]) {
      roomKeyCache[room] = subtle.importKey("raw", encoder.encode("ifirst-face-room:" + room), "HKDF", false, ["deriveKey"])
        .then(function (base) {
          return subtle.deriveKey(
            { name: "HKDF", hash: "SHA-256", salt: encoder.encode("ifirst-face-room-v1"), info: encoder.encode("templates") },
            base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
        });
      roomKeyCache[room].catch(function () { delete roomKeyCache[room]; });
    }
    return roomKeyCache[room];
  }

  var api = { available: available, encryptJSON: encryptJSON, decryptJSON: decryptJSON, deviceKey: deviceKey, roomKey: roomKey };
  global.FaceCrypto = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
