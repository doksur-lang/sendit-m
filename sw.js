// 홈 화면 앱으로 설치되게 하는 최소 서비스 워커. 화면 파일만 저장하고 데이터(Supabase)는 절대 저장 안 함.
// 항상 인터넷에서 새 파일을 먼저 받고, 안 되면 저장해 둔 화면을 보여 줌 (고친 내용이 바로 반영되게)
const CACHE = "sendit-shell-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request)));
});
