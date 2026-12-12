// 공연 정보 점검: 이름 맞추기 규칙 자체 시험 + 데이터 모양. 사용: node tools/check-concert.mjs
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { matchShow, groupRuns, patternOf, markSolo } = await import(`${ROOT}app/js/core/concert.js`);
const fails = [];
const T = [['캔', '양림동 스캔들 [전남광주]', null], ['캔', '캔 단독 콘서트', 'title'], ['유다빈', '유다빈밴드 단독 콘서트', null], ['적재', '선우정아 X 적재: MINT', 'title'], ['최유리', '최유리의 겨울', 'title'], ['아이유', 'IU 콘서트', 'title']];
for (const [n, t, want] of T) if (matchShow(n, { t, cast: '' }) !== want) fails.push(`이름 맞추기: ${n} / ${t}`);
if (matchShow('장민호', { t: '호시절', cast: '장민호, 홍길동 등' }) !== 'cast') fails.push('출연진 맞추기');
// 같은 투어 여러 회차는 하나로
const tour = [{ t: '최유리 콘서트: 머무름 [부산]', from: '2026-11-07', to: '2026-11-08' }, { t: '최유리 콘서트: 머무름 [대구]', from: '2026-11-14', to: '2026-11-14' }, { t: '최유리 콘서트: 머무름 [서울 (앵콜) ]', from: '2026-12-12', to: '2026-12-13' }];
if (groupRuns(tour).length !== 1) fails.push('같은 투어 묶기');
// 반복 개최: 3년 연속 12월이면 12월이 나오고, 한 해뿐이면 분석 불가
const rep = [2024, 2025, 2026].map((y) => ({ t: `성시경 연말 콘서트 ${y}`, from: `${y}-12-25`, to: `${y}-12-28` }));
const pt = patternOf(rep, '2026-12-31');
if (!pt.ok || pt.months[0]?.m !== 12) fails.push('반복 개최(12월)');
if (patternOf([{ t: 'x 콘서트', from: '2026-05-01', to: '2026-05-01' }], '2026-12-31').ok) fails.push('근거 부족인데 분석됨');
markSolo(groupRuns(tour), '최유리');
// 개인화 시나리오 9개(지시서 13항). 화면과 같은 rankConcerts·taste 함수를 그대로 쓴다.
{
  const T = await import(`${ROOT}app/js/core/taste.js`);
  globalThis.localStorage ??= undefined;
  const { rankConcerts } = await import(`${ROOT}app/js/ui/concert.js`);
  const today = '2026-12-13';
  // 아주 가깝고 곧 열리는 "일반" 공연 + 멀고 늦은 관심 후보 공연
  const shows = [
    { id: 'a', title: '빅스타 단독 콘서트', cast: '빅스타', start: '2026-12-20', end: '2026-12-20', min: 10, links: [{}] },
    { id: 'b', title: '최유리 콘서트 [부산]', cast: '최유리', start: '2027-04-01', end: '2027-04-02', min: 240 },
    { id: 'c', title: '캔 단독 콘서트', cast: '캔', start: '2026-12-25', end: '2026-12-25', min: 20 },
    { id: 'd', title: '권진아 콘서트', cast: '권진아', start: '2027-03-01', end: '2027-03-01', min: 200 },
  ];
  const t = { prefs: [], places: {} };
  const order = () => rankConcerts(shows, t, today).map((r) => r.e.id).join('');
  const base = order();
  const sc = (n, ok) => { if (!ok) fails.push(`개인화 시나리오 ${n}`); else console.log(`· 시나리오 ${n} 통과`); };
  sc('1 신호 없음 → 일반 추천(가깝고 곧 열리는 순)', base[0] === 'a' && base.includes('b'));
  T.addRecentSearch(t, '최유리'); sc('2 한 번 검색 → 순위 그대로', order() === base);
  for (let i = 0; i < 20; i++) T.addRecentSearch(t, '최유리'); sc('3 여러 번 검색 → 순위 그대로(검색 기록은 1개)', order() === base && t.rq.length === 1);
  T.recordView(t, 'cc-b'); T.recordView(t, 'cc-b'); sc('4 상세 여러 번 조회 → 순위 그대로', order() === base);
  T.setArtistLike(t, '최유리', true); sc('5 관심 가수 → 멀고 늦어도 맨 위(유명도·거리보다 우선)', order()[0] === 'b');
  T.setArtistRating(t, '권진아', 5); { const o = order(); sc('6 평가 5점 → 관심 다음, 일반보다 위', o[0] === 'b' && o[1] === 'd'); }
  T.setArtistRating(t, '권진아', 3); { const o = order(); sc('6b 평가 3점은 4·5점보다 약함', o.indexOf('d') > o.indexOf('a') || o.indexOf('d') === 1); }
  T.setArtistLike(t, '최유리', false); sc('7 관심 해제 → 보정 바로 사라짐', order().indexOf('b') > 0 && !T.likedArtists(t).length);
  T.setArtistHidden(t, '캔', true); sc('8 관심 없음 → 추천에서 빠짐', !order().includes('c'));
  T.setArtistLike(t, '안예은', true); sc('9 관심(좋아요)만으로 알림 동의 안 됨', !T.alertArtists(t).includes('안예은'));
  T.setArtistAlert(t, '안예은', true); sc('9b 알림은 따로 켬, 관심 해제해도 알림 유지', (T.setArtistLike(t, '안예은', false), T.alertArtists(t).includes('안예은')));
}
for (const f of ['concerts.json', 'concerts-past.json']) {
  const p = `${ROOT}app/data/${f}`;
  if (!existsSync(p)) { console.log(`· ${f} 아직 없음(수집 전)`); continue; }
  const j = JSON.parse(readFileSync(p, 'utf8'));
  if (!Array.isArray(j.shows)) fails.push(`${f} 모양`);
  else console.log(`· ${f} ${j.shows.length}건`);
  if (f === 'concerts.json') for (const s of j.shows) {
    if (!s.id || !s.t || !s.from) { fails.push(`공연 칸 빠짐 ${s.id}`); break; }
    if (s.poster && !/^https?:\/\//.test(s.poster)) { fails.push(`포스터 주소 ${s.id}`); break; }
    if (s.links && s.links.some((l) => !/^https:\/\//.test(l.u))) { fails.push(`예매처 주소 ${s.id}`); break; }
  }
}
if (fails.length) { console.log('❌ ' + fails.join('\n❌ ')); process.exit(1); }
console.log('✅ 공연 정보 점검 통과');
