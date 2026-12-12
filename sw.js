// 서비스 워커(service worker): 앱 파일을 폰에 보관해 두었다가, 인터넷이 끊겨도 앱이 열리게 해 주는 장치.
// 규칙: 인터넷이 되면 항상 최신 파일을 받아 오고(그래서 수정이 바로 반영됨), 안 될 때만 보관해 둔 파일을 쓴다.
// 앱 파일 목록이 바뀌면 아래 CACHE 이름의 숫자를 올린다.

const CACHE = 'eodigaji-v141';
// 콘서트 알림 설정(알림 켠 가수·이미 보낸 소식). 앱 파일 보관함과 따로 두어 새 버전이 나와도 지워지지 않게 한다
const ALERT_CACHE = 'nolpick-alert-prefs';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'install.html',
  'icons/install-qr.svg',
  'icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'css/tokens.css',
  'css/app.css',
  'js/main.js',
  'js/core/dates.js',
  'js/core/geo.js',
  'js/core/locate.js',
  'js/core/scoring.js',
  'js/core/hot.js',
  'js/core/weather.js',
  'js/core/segments.js',
  'js/core/store.js',
  'js/core/search.js',
  'js/core/nearby.js',
  'js/core/taste.js',
  'js/core/concert.js',
  'js/core/concertdata.js',
  'js/ui/concert.js',
  'js/core/gphotos.js',
  'js/core/favs.js',
  'js/config.js',
  'js/data/places.js',
  'js/data/places-local.js',
  'js/data/events.js',
  'js/data/deals.js',
  'js/data/photos.js',
  'js/data/live.js',
  'js/data/dedupe.js',
  'js/ui/util.js',
  'js/ui/home.js',
  'js/ui/events.js',
  'js/ui/deals.js',
  'js/ui/golf.js',
  'js/core/golf.js',
  'js/core/stays.js',
  'js/core/teetimes.js',
  'js/core/golfdir.js',
  'js/core/route.js',
  'js/ui/golfplan.js',
  'js/core/teeprices.js',
  'js/core/mtlive.js',
  'js/core/courseinfo.js',
  'js/core/sellers.js',
  'js/core/taxi.js',
  'js/ui/morph.js',
  'js/ui/mypage.js',
  'js/ui/sheet.js',
  'js/ui/trust.js',
  'js/ui/trendmap.js',
  'js/ui/course.js',
  'js/core/course.js',
  'js/data/regions.js',
  'js/ui/map.js',
  'js/ui/favs.js',
  'js/ui/sortable.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== ALERT_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 외부 자료(장소 사진, 지도, 글꼴)는 건드리지 않는다.
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))
      )
  );
});

// ── 콘서트 알림 ──────────────────────────────────────────────
// 앱을 설치한 안드로이드 크롬 등에서는 하루 몇 번 브라우저가 깨워 준다(주기적 백그라운드 동기화, 지원하는 폰만).
// 그때 공연 자료를 받아, 알림을 켠 가수의 "최근 14일 안에 새로 올라온 공연·일정 변경·목록에서 빠짐"을 한 번씩만 알린다.
const wordIn = (text, name) => {
  if (!text || !name) return false;
  const W = /[가-힣A-Za-z0-9]/; const P = /^(의|와|과|랑|하고)(?![가-힣])/;
  let i = -1;
  const T = /[A-Za-z]/.test(name) ? text.toLowerCase() : text, N = /[A-Za-z]/.test(name) ? name.toLowerCase() : name;
  while ((i = T.indexOf(N, i + 1)) >= 0) {
    const b = T[i - 1], a = T.slice(i + N.length);
    if (b && W.test(b)) continue;
    if (a && W.test(a[0]) && !P.test(a)) continue;
    return true;
  }
  return false;
};
async function concertCheck() {
  const c = await caches.open(ALERT_CACHE);
  const r = await c.match('prefs.json');
  if (!r) return;
  const prefs = await r.json();
  if (!prefs.names?.length) return;
  const data = await (await fetch('data/concerts.json', { cache: 'no-store' })).json();
  const lim = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const sent = new Set(prefs.sent || []);
  let n = 0;
  for (const s of data.shows || []) {
    const who = prefs.names.filter((nm) => wordIn(s.t, nm) || String(s.cast || '').split(/\s*,\s*/).some((x) => x.replace(/\s*등$/, '').trim() === nm));
    if (!who.length) continue;
    const kind = s.gone ? 'g' : s.chg ? 'c' : s.first && s.first >= lim ? 'n' : '';
    if (!kind) continue;
    const id = kind === 'c' ? `c:${s.id}:${s.from}` : `${kind}:${s.id}`;
    if (sent.has(id)) continue;
    await self.registration.showNotification(`${who.join('·')} ${kind === 'n' ? '새 공연' : kind === 'c' ? '일정 변경' : '목록에서 빠짐'}`, { body: `${s.t}\n${s.from}${s.to && s.to !== s.from ? `~${s.to}` : ''} · ${s.area || ''} ${s.v || ''}`, tag: id, icon: 'icons/icon-192.png', data: { url: './?tab=events&ev=concert' } });
    sent.add(id);
    if (++n >= 5) break;
  }
  await c.put('prefs.json', new Response(JSON.stringify({ ...prefs, sent: [...sent].slice(-300), at: Date.now() }), { headers: { 'Content-Type': 'application/json' } }));
}
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'concert-check') event.waitUntil(concertCheck().catch(() => {}));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const w = list.find((x) => x.url.startsWith(self.registration.scope));
    return w ? w.navigate(url).then((x) => (x || w).focus()) : self.clients.openWindow(url);
  }));
});
