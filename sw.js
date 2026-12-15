/* 햄찌 키우기 서비스 워커 (v26)
   - 앱처럼 설치(PWA)용 + 알림 표시용
   - 항상 "네트워크 먼저" → 업데이트가 바로 반영되고, 오프라인일 때만 캐시 사용 */
const CACHE = "hamster-v56-17";   // v46: 버전 올릴 때마다 같이 올리기 (index.html 의 ?v= 도)
const CORE = ["/", "/index.html", "/style.min.css", "/app.min.js", "/firebase-config.js", "/account.js", "/favicon.png", "/icon-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/__/")) return;   // 파이어베이스·로그인은 건드리지 않음
  if (u.searchParams.has("v")) {                                    // v35: ?v=버전 붙은 파일은 캐시 먼저 (버전 바뀌면 새로 받음)
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); } return r; })));
    return;
  }
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || caches.match("/index.html"))));
});
/* 알림 누르면 게임 화면으로 */
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const c of list) if ("focus" in c) return c.focus();
    return self.clients.openWindow("/");
  }));
});
