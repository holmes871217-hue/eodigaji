// 검증: 어떤 장소의 최근 7일 검색 인기·증가율이 오르면 그 장소의 핫플 점수와 순위가 오르는지(같은 앱 코드로 계산).
// 사용: node tools/hot/sim-rise.mjs [장소id]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const APP = fileURLToPath(new URL('../../app/', import.meta.url));
globalThis.fetch = async (p) => ({ ok: true, json: async () => JSON.parse(readFileSync(APP + p, 'utf8')) });
const { loadLive } = await import(`${APP}js/data/live.js`);
const { PLACES } = await import(`${APP}js/data/places.js`);
const { rankPlaces, hotOf } = await import(`${APP}js/core/scoring.js`);
await loadLive();
const id = process.argv[2] || 'mullae';
const p = PLACES.find((x) => x.id === id);
const members = [{ age: 33, gender: 'm', weight: 1 }, { age: 31, gender: 'f', weight: 1 }];
const rankOf = () => rankPlaces(PLACES, { members, mode: 'hot', origin: { lat: 37.5665, lng: 126.978 } }, [], 60, 'all', {}).findIndex((r) => r.place.id === id) + 1;
const orig = { ...p.hp };
const out = [];
for (const lift of [0, 10, 20, 30]) {
  p.hp = { ...orig, s7: Math.min(100, (orig.s7 ?? 50) + lift), g7: Math.min(100, (orig.g7 ?? 50) + lift) };
  out.push({ lift, h: hotOf(p).h, rank: rankOf() });
}
p.hp = orig;
console.log(`${p.name}: 최근 7일 검색 인기·증가율 백분위를 올렸을 때`);
for (const o of out) console.log(`  +${o.lift} → 핫플 ${o.h} · 순위 ${o.rank}`);
const ok = out.every((o, i) => i === 0 || (o.h >= out[i - 1].h && o.rank <= out[i - 1].rank));
console.log(ok ? '✅ 검색이 오르면 점수·순위가 오름' : '❌ 검색이 올라도 순위가 오르지 않음');
process.exit(ok ? 0 : 1);
