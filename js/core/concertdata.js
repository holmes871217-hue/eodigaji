// 콘서트 자료: 지난 공연(2023년부터, 매일 수집) · 서울 서버 실시간 가수 검색 · 관심 가수 새 소식 알림.
// 개인 기록(관심·평가·관심 없음·알림·최근 검색)은 taste.js 가 폰에만 저장한다. 여기서는 공개 자료만 다룬다.
import { matchShow, hasWord } from './concert.js';

const ARTIST_API = 'https://golfmon-collector-351935360699.asia-northeast3.run.app/artist';
let notify = () => {};
export const onConcertChange = (fn) => { notify = fn; };

// ── 지난 공연(앱 자료 파일, 처음 필요할 때 한 번 받는다) ──
let past = null; // undefined 아님: null=아직, false=실패, 배열=받음
let pastLoading = false;
export function pastShows() {
  if (past === null && !pastLoading) {
    pastLoading = true;
    fetch('data/concerts-past.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
      .then((j) => { const cols = j.cols || []; past = (j.shows || []).map((row) => Object.fromEntries(cols.map((c, i) => [c, row[i]]))); past.from = j.from; })
      .catch(() => { past = false; })
      .finally(() => { pastLoading = false; notify(); });
  }
  return past;
}

// ── 서울 서버 가수 검색(앱 자료에 없는 가수·다른 장르·최신 뉴스). 같은 이름은 이번 실행 동안 다시 부르지 않는다 ──
const live = new Map(); // 이름 → {state:'wait'|'ok'|'fail', data}
export function liveArtist(name) {
  const k = String(name || '').trim();
  if (!k) return null;
  if (!live.has(k)) {
    live.set(k, { state: 'wait' });
    fetch(`${ARTIST_API}?q=${encodeURIComponent(k)}`, { signal: AbortSignal.timeout ? AbortSignal.timeout(25000) : undefined })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => live.set(k, { state: 'ok', data }))
      .catch((e) => live.set(k, { state: 'fail', err: String(e.message || e) }))
      .finally(() => notify());
  }
  return live.get(k);
}

/**
 * 가수 한 명의 공연을 모은다. upcoming: 앱 자료(예정 공연, 이동시간 포함) / pastList: 지난 공연 / other: 다른 장르(동명이인일 수 있음)
 * 서버 결과는 제목 검색이라 matchShow 로 한 번 더 거른다(캔 → 스캔들 같은 잘못 걸림 방지).
 */
export function artistShows(name, concertsAll, today) {
  const upcoming = concertsAll.filter((e) => matchShow(name, { t: e.title, cast: e.cast }));
  const seen = new Set(upcoming.map((e) => e.kopisId));
  const pastAll = Array.isArray(past) ? past : [];
  const pastList = [], other = [], liveUp = [];
  for (const s of pastAll) {
    if (seen.has(s.id)) continue;
    if (!matchShow(name, s)) continue;
    seen.add(s.id);
    if ((s.to || s.from) >= today) continue; // 예정 공연은 위에서 다룬다
    pastList.push({ ...s, src: 'db' });
  }
  const lv = live.get(String(name).trim());
  if (lv?.state === 'ok') {
    for (const s of lv.data.shows || []) {
      if (seen.has(s.id) || !matchShow(name, s)) continue;
      seen.add(s.id);
      const isPop = /대중음악/.test(s.g || '');
      if (!isPop) { other.push(s); continue; }
      if ((s.to || s.from) >= today) liveUp.push(s); else pastList.push({ ...s, src: 'live' });
    }
  }
  pastList.sort((a, b) => (a.from < b.from ? 1 : -1));
  other.sort((a, b) => (a.from < b.from ? 1 : -1));
  const news = lv?.state === 'ok' ? (lv.data.news || []).filter((n) => hasWord(n.t, name) || hasWord(n.d, name)).slice(0, 8) : [];
  return { upcoming, liveUp, pastList, other, news, liveState: lv?.state || 'none', liveSrc: lv?.data?.src || null };
}

// ── 관심 가수 새 소식 ──
const ALERT_CACHE = 'nolpick-alert-prefs';
/**
 * 관심(좋아요) 또는 알림을 켠 가수의 공연 중 "새로 올라온 것(14일 안)·일정이 바뀐 것·목록에서 빠진 것"을 모은다.
 * KOPIS 에는 예매 오픈 날짜가 없어서 예매 소식은 여기서 만들지 않는다(만들어 내지 않음).
 */
export function artistNews(names, concertsAll, today) {
  const out = [];
  const lim = new Date(Date.parse(today) - 14 * 864e5).toISOString().slice(0, 10);
  for (const e of concertsAll) {
    const who = names.filter((n) => matchShow(n, { t: e.title, cast: e.cast }));
    if (!who.length) continue;
    if (e.gone) out.push({ kind: 'gone', e, who, nid: `g:${e.kopisId}` });
    else if (e.chg) out.push({ kind: 'chg', e, who, nid: `c:${e.kopisId}:${e.start}` });
    else if (e.first && e.first >= lim) out.push({ kind: 'new', e, who, nid: `n:${e.kopisId}` });
  }
  return out.sort((a, b) => ((b.e.first || '') < (a.e.first || '') ? -1 : 1));
}
export const NEWS_LABEL = { new: '새 공연', chg: '일정 변경', gone: '목록에서 빠짐(취소·변경 확인 필요)' };

/**
 * 알림을 켠 가수의 새 소식을 폰 알림으로 보낸다(권한이 있을 때만, 같은 소식은 한 번만).
 * @returns {string[]} 이번에 알린 id
 */
export async function sendAlerts(items, sentIds) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !('serviceWorker' in navigator)) return [];
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  if (!reg) return [];
  const sent = [];
  for (const it of items) {
    if (sentIds.includes(it.nid)) continue;
    const e = it.e;
    await reg.showNotification(`${it.who.join('·')} ${NEWS_LABEL[it.kind].split('(')[0]}`, { body: `${e.title}\n${e.start}${e.end !== e.start ? `~${e.end}` : ''} · ${e.region}`, tag: it.nid, icon: 'icons/icon-192.png', data: { url: './?tab=events&ev=concert' } }).catch(() => {});
    sent.push(it.nid);
    if (sent.length >= 5) break; // 한 번에 너무 많이 보내지 않는다
  }
  return sent;
}

/** 서비스 워커(앱을 닫아 둔 동안 확인)가 읽을 알림 설정: 알림 켠 가수 이름과 이미 보낸 id. 가수 이름은 폰 안의 저장소에만 둔다 */
export async function syncAlertPrefs(names, sentIds) {
  try {
    if (typeof caches === 'undefined') return;
    const c = await caches.open(ALERT_CACHE);
    await c.put('prefs.json', new Response(JSON.stringify({ names, sent: sentIds.slice(-300), at: Date.now() }), { headers: { 'Content-Type': 'application/json' } }));
    if (names.length && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg.periodicSync) await reg.periodicSync.register('concert-check', { minInterval: 12 * 3600e3 }).catch(() => {});
    }
  } catch (e) { /* 저장소를 못 쓰면 앱을 열 때만 확인 */ }
}
/** 서비스 워커가 보낸 id 를 앱 기록에 합친다 */
export async function readSwSent() {
  try { const c = await caches.open(ALERT_CACHE); const r = await c.match('prefs.json'); return r ? ((await r.json()).sent || []) : []; } catch { return []; }
}
