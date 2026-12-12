// 핫플 신호 점검: 가중치·계산 규칙 자체 점검 + 앱이 data/hot.json 을 읽어 붙이는지 + 초기 검증 상권이 대상에 들어 있는지.
// data/hot.json 이 없으면(처음) 규칙 점검만 하고 통과한다.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { selfTest } from './hot/score.mjs';
import { SEED } from './hot/areas.mjs';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = `${ROOT}app/`;
const fails = [];
if (!selfTest()) fails.push('점수 규칙 자체 점검 실패');
if (existsSync(`${APP}data/hot.json`)) {
  globalThis.fetch = async (p) => { if (!existsSync(APP + p)) return { ok: false, status: 404, json: async () => ({}) }; return { ok: true, json: async () => JSON.parse(readFileSync(APP + p, 'utf8')) }; };
  const { loadLive } = await import(`${APP}js/data/live.js`);
  const { PLACES } = await import(`${APP}js/data/places.js`);
  const { hotOf } = await import(`${APP}js/core/scoring.js`);
  await loadLive();
  const hot = JSON.parse(readFileSync(`${APP}data/hot.json`, 'utf8'));
  const ids = new Set();
  for (const a of hot.areas || []) {
    if (ids.has(a.id)) fails.push(`새 상권 id 중복: ${a.id}`); ids.add(a.id);
    if (typeof a.lat !== 'number' || typeof a.lng !== 'number') fails.push(`새 상권 좌표 없음: ${a.name}`);
    if (a.photo && !/^https:\/\//.test(a.photo.src)) fails.push(`사진 주소가 https 가 아님: ${a.name}`);
  }
  let scored = 0;
  for (const p of PLACES) { const h = hotOf(p); if (h && h.h != null) { scored++; if (h.h < 0 || h.h > 100) fails.push(`점수 범위 벗어남: ${p.name} ${h.h}`); } }
  if (scored < 100) fails.push(`핫플 점수가 붙은 장소가 너무 적어요(${scored})`);
  const missing = SEED.filter((a) => { const id = a.attach || a.id; const p = PLACES.find((x) => x.id === id); return !p || !p.hp; });
  if (missing.length) console.log(`⚠ 점수가 붙지 않은 초기 검증 상권: ${missing.map((a) => a.name).join(', ')} (위치 확인 실패 등)`);
  if (missing.length > 4) fails.push('초기 검증 상권 중 점수가 붙지 않은 곳이 너무 많아요');
  console.log(`핫플 점수 붙은 장소 ${scored}곳 · 새 상권 ${hot.areas?.length || 0}곳`);
}
if (fails.length) { console.log('❌ 핫플 점검 실패\n - ' + fails.join('\n - ')); process.exit(1); }
console.log('✅ 핫플 점검 통과');
