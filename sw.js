const CACHE_NAME = "ifirst-playroom-home-v129";
const CORE_FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./assets/bt-wake.js",
  "./assets/sound-toggles.js",
  "./manifest.json",
  "./icon.svg",
  "./apps/class-timer/index.html",
  "./apps/class-timer/styles.css",
  "./apps/class-timer/app.js",
  "./apps/stopwatch/index.html",
  "./apps/stopwatch/styles.css",
  "./apps/stopwatch/app.js",
  "./apps/dice/index.html",
  "./apps/dice/styles.css",
  "./apps/dice/app.js",
  "./apps/draw-team/index.html",
  "./apps/draw-team/styles.css",
  "./apps/draw-team/app.js",
  "./apps/reaction/index.html",
  "./apps/reaction/styles.css",
  "./apps/reaction/app.js",
  "./apps/bomb/index.html",
  "./apps/bomb/styles.css",
  "./apps/bomb/app.js",
  "./apps/vehicle-tracker/index.html",
  "./apps/vehicle-tracker/styles.css",
  "./apps/vehicle-tracker/app.js",
  "./apps/wifi-qr/index.html",
  "./apps/wifi-qr/styles.css",
  "./apps/wifi-qr/app.js",
  "./apps/interval/index.html",
  "./apps/interval/styles.css",
  "./apps/interval/app.js",
  "./apps/circuit/index.html",
  "./apps/circuit/styles.css",
  "./apps/circuit/app.js",
  "./apps/shuttle-run/index.html",
  "./apps/shuttle-run/styles.css",
  "./apps/shuttle-run/app.js",
  "./apps/king-of-kings/index.html",
  "./apps/king-of-kings/styles.css",
  "./apps/king-of-kings/app.js",
  "./apps/roulette/index.html",
  "./apps/roulette/styles.css",
  "./apps/roulette/app.js",
  "./assets/poomsae/poomsae-data.js",
  "./apps/basic-motions/index.html",
  "./apps/basic-motions/styles.css",
  "./apps/basic-motions/app.js",
  "./apps/poomsae-learn/index.html",
  "./apps/poomsae-learn/styles.css",
  "./apps/poomsae-learn/app.js",
  "./apps/poomsae-quiz/index.html",
  "./apps/poomsae-quiz/styles.css",
  "./apps/poomsae-quiz/app.js",
  "./apps/poomsae-listen/index.html",
  "./apps/poomsae-listen/styles.css",
  "./apps/poomsae-listen/app.js",
  "./apps/poomsae-look/index.html",
  "./apps/poomsae-look/styles.css",
  "./apps/poomsae-look/app.js",
  "./apps/required-motions/index.html",
  "./apps/required-motions/styles.css",
  "./apps/required-motions/app.js",
  "./apps/tie-belt/index.html",
  "./apps/tie-belt/styles.css",
  "./apps/tie-belt/app.js",
  "./apps/fold-dobok/index.html",
  "./apps/fold-dobok/styles.css",
  "./apps/fold-dobok/app.js",
  "./apps/ability-dodgeball/index.html",
  "./apps/ability-dodgeball/styles.css",
  "./apps/ability-dodgeball/app.js",
  "./apps/charades/index.html",
  "./apps/charades/styles.css",
  "./apps/charades/app.js",
  "./apps/strike-challenge/index.html",
  "./apps/strike-challenge/styles.css",
  "./apps/strike-challenge/app.js",
  "./apps/boss-challenge/index.html",
  "./apps/boss-challenge/styles.css",
  "./apps/boss-challenge/app.js","./apps/boss-challenge/assets/boss-images.js",
  "./apps/referee-board/index.html",
  "./apps/referee-board/styles.css",
  "./apps/referee-board/app.js",
  "./apps/kick-combo/index.html",
  "./apps/kick-combo/styles.css",
  "./apps/kick-combo/app.js",
  "./assets/live/qrcode.js",
  "./assets/live/live-client.js",
  "./apps/record-room/index.html",
  "./apps/record-room/styles.css",
  "./apps/record-room/app.js",
  "./apps/annual-timeline/index.html",
  "./apps/annual-timeline/styles.css",
  "./apps/annual-timeline/app.js",
  "./apps/face-attendance/index.html",
  "./apps/face-attendance/styles.css",
  "./apps/face-attendance/app.js","./apps/face-attendance/face-crypto.js",
  "./apps/poomsae-tournament/index.html",
  "./apps/poomsae-tournament/styles.css",
  "./apps/poomsae-tournament/app.js",
  "./apps/count/index.html",
  "./apps/count/styles.css",
  "./apps/count/app.js",
  "./assets/fs-keep.js",
  "./assets/start-sequence.js",
  "./apps/relay-battle/index.html",
  "./apps/relay-battle/styles.css",
  "./apps/relay-battle/app.js",
  "./apps/safe-cracker/index.html",
  "./apps/safe-cracker/styles.css",
  "./apps/safe-cracker/app.js",
  "./apps/card-match/index.html",
  "./apps/card-match/styles.css",
  "./apps/card-match/app.js",
  "./apps/territory-battle/index.html",
  "./apps/territory-battle/styles.css",
  "./apps/territory-battle/app.js","./assets/live/shared-sensor.js","./apps/kick-reaction/index.html","./apps/kick-reaction/styles.css","./apps/kick-reaction/app.js","./apps/kick-mugunghwa/index.html","./apps/kick-mugunghwa/styles.css","./apps/kick-mugunghwa/app.js","./apps/kick-target/index.html","./apps/kick-target/styles.css","./apps/kick-target/app.js","./apps/video-looper/index.html","./apps/video-looper/styles.css","./apps/video-looper/app.js",
  "./apps/spec-records/index.html",
  "./apps/spec-records/styles.css",
  "./apps/spec-records/app.js",
  "./apps/attendance-check/index.html",
  "./apps/attendance-check/styles.css",
  "./apps/attendance-check/app.js",
  "./assets/sound.js",
  "./assets/tts.js","./assets/coach-session.js",
  "./assets/start-sound.js",
  "./assets/end-sound.js",
  "./assets/bomb-sound.js",
  "./assets/mobile-lock.js",
  "./manifest-mobile.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_FILES)).then(() => self.skipWaiting())
  );
});

// 강제 복구(홈 forceRecoverApp)가 새 SW를 즉시 활성화할 때 보낸다
self.addEventListener("message", (event) => {
  const data = event.data;
  if (data === "SKIP_WAITING" || (data && data.type === "SKIP_WAITING")) {
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// 개인정보 응답은 절대 캐시하지 않는다: API 경로, 토큰·PIN이 든 주소,
// 출석·얼굴·기록·스펙 앱의 쿼리 주소(입장·키오스크·송신 링크 등)
function isPrivateRequest(url) {
  if (url.pathname.includes("/api/")) return true;
  if (url.searchParams.has("token") || url.searchParams.has("pin")) return true;
  if (url.search && /(attendance-check|face-attendance|record-room|spec-records)/.test(url.pathname)) return true;
  return false;
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return; // 시트·라이브 API 응답은 캐시하지 않음
  if (isPrivateRequest(url)) return; // 네트워크로만 처리, 캐시 저장·조회 모두 안 함
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok && response.type === "basic" && !isPrivateRequest(url)) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      // ?v= 버스터가 붙은 주소도 프리캐시(쿼리 없는 주소)에 닿도록 검색 무시
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
