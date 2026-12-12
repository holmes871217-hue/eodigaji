// 핫플 추천 상위 20 비교(기존 방식 vs 새 핫플 점수). 같은 앱 코드·같은 데이터로 계산한다.
// 사용: node tools/hot/compare.mjs [--old] [--json 파일]   --old 면 핫플 신호 파일을 읽지 않는다(기존 방식).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const APP = `${ROOT}app/`;
const OLD = process.argv.includes('--old');
const i = process.argv.indexOf('--json');
globalThis.fetch = async (p) => ({ ok: true, json: async () => JSON.parse(readFileSync(APP + p, 'utf8')) });
const { loadLive } = await import(`${APP}js/data/live.js`);
const { PLACES } = await import(`${APP}js/data/places.js`);
const { rankPlaces } = await import(`${APP}js/core/scoring.js`);
await loadLive({ skipHot: OLD });
const adults = [{ age: 33, gender: 'm', weight: 1 }, { age: 31, gender: 'f', weight: 1 }];
const family = [{ age: 38, gender: 'm', weight: 1 }, { age: 7, gender: 'f', weight: 3 }];
const SEOUL = { lat: 37.5665, lng: 126.978 }, BUSAN = { lat: 35.1796, lng: 129.0756 };
const CASES = [
  ['서울·어른 2명(30대)·1시간', adults, SEOUL, 60], ['서울·어른 2명(30대)·2시간', adults, SEOUL, 120],
  ['서울·아이 가족·2시간', family, SEOUL, 120], ['부산·어른 2명(30대)·2시간', adults, BUSAN, 120], ['전국·어른 2명(30대)', adults, SEOUL, 9999],
];
const out = {};
for (const [name, members, origin, maxMin] of CASES) {
  const r = rankPlaces(PLACES, { members, mode: 'hot', origin }, [], maxMin, 'all', {});
  out[name] = r.slice(0, 20).map((x) => ({ id: x.place.id, name: x.place.name, h: x.hot?.h ?? null, why: x.reasons.map((w) => w.text).slice(0, 2).join(' / ') }));
  out[name].watch = Object.fromEntries(['seongsu', 'euljiro-alley', 'mullae', 'haebangchon-street', 'sinheung-market', 'ikseon', 'hannam', 'std-s-1pdmbcf', 'yeonnam', 'k-1852962598'].map((id) => [id, (r.findIndex((x) => x.place.id === id) + 1) || null]));
}
if (i > 0) writeFileSync(process.argv[i + 1], JSON.stringify(out, null, 1));
for (const [k, v] of Object.entries(out)) { console.log(`\n== ${k} ${OLD ? '(기존)' : '(새)'} ==`); v.forEach((x, j) => console.log(`${j + 1}. ${x.name}${x.h != null ? ` [${x.h}]` : ''}`)); }
