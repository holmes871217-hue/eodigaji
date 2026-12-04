// 골프장 예약 정보(app/data/golf-directory.json) 점검: 모양, 등급 규칙, 지어낸 값·0원 없음, GORA 요약 계산 시험
// 실행: node tools/check-golf-directory.mjs
import fs from 'node:fs';
import { summarize, tokyoToWgs } from './golf/gora.mjs';
import { detect } from './golf/booking-scan.mjs';
import { toCourse } from './golf/courses-osm.mjs';

let bad = 0;
const fail = (m) => { console.error('✗', m); bad++; };
const j = JSON.parse(fs.readFileSync(new URL('../app/data/golf-directory.json', import.meta.url), 'utf8'));
const F = j.fields || [];
const ix = Object.fromEntries(F.map((k, i) => [k, i]));
if (j.v !== 1 || !Array.isArray(j.rows) || j.rows.length < 500) fail(`목록이 너무 적거나 모양이 다름: ${j.rows?.length}`);
const ids = new Set();
for (const r of j.rows || []) {
  const c = Object.fromEntries(F.map((k, i) => [k, r[i]]));
  if (ids.has(c.id)) fail(`id 중복 ${c.id}`); ids.add(c.id);
  if (!c.name || !j.countries[c.cc] || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) { fail(`기본값 ${c.id} ${c.name}`); continue; }
  if (!'ABCDE'.includes(c.grade) || c.grade.length !== 1) fail(`등급 ${c.id} ${c.grade}`);
  if (c.price !== null && !(c.price > 0)) fail(`0원·이상한 가격 ${c.id} ${c.price}`);
  if (c.grade === 'A' && !c.book) fail(`A 인데 예약 링크 없음 ${c.name}`);
  if (c.grade === 'B' && !(c.price > 0 && c.book)) fail(`B 인데 가격·링크 없음 ${c.name}`);
  if (c.grade === 'C' && !c.book) fail(`C 인데 예약 링크 없음 ${c.name}`);
  if (c.grade === 'D' && !(c.web || c.phone)) fail(`D 인데 홈페이지·전화 없음 ${c.name}`);
  for (const u of [c.book, c.web]) if (u && !/^https?:\/\//.test(u)) fail(`주소 모양 ${c.name} ${u}`);
  if (bad > 20) break;
}
for (const k of Object.keys(j.countries)) if (!j.stats[k]) fail(`나라 통계 없음 ${k}`);
// 계산 규칙 직접 시험
const s = summarize({ planInfo: [
  { plan: { planName: 'A', price: 9800, startTimeZone: '午前', callInfo: { stockStatus: 2, reservePageUrlPC: 'https://x/a' } } },
  { plan: { planName: 'B', price: 7600, callInfo: { stockStatus: 5 } } },
  { plan: { planName: 'C', price: 0, callInfo: { stockStatus: 1 } } }] });
if (!s || s[0] !== 9800 || s[1] !== 1 || s[2] !== 1) fail(`GORA 요약: ${JSON.stringify(s)}`);
if (summarize({ planInfo: [] }) !== null) fail('GORA 빈 플랜은 null');
const w = tokyoToWgs(35.68, 139.76);
if (Math.abs(w.lat - 35.6832) > 0.001 || Math.abs(w.lng - 139.7568) > 0.001) fail(`측지계 변환 ${JSON.stringify(w)}`);
if (detect('<a href="https://royalhills.gooddrive.golf/booking">', 'https://x/').sys !== 'gooddrive') fail('예약 시스템 찾기: gooddrive');
if (detect('<a href="/book-tee-time">Book</a>', 'https://club.com/').book !== 'https://club.com/book-tee-time') fail('예약 시스템 찾기: 자체 예약');
if (detect('<p>hello</p>', 'https://x/').sys !== '') fail('예약 시스템 찾기: 흔적 없음');
if (toCourse({ type: 'way', id: 1, center: { lat: 1, lon: 2 }, tags: { name: 'ABC Driving Range' } }, 'SG') !== null) fail('연습장은 빼야 함');
if (toCourse({ type: 'way', id: 2, center: { lat: 1, lon: 2 }, tags: {} }, 'SG') !== null) fail('이름 없는 곳은 빼야 함');
const by = Object.entries(j.stats).map(([k, v]) => `${j.countries[k]} ${v.n}`).join(', ');
console.log(bad ? `골프장 예약 정보 점검 실패 ${bad}건` : `골프장 예약 정보 점검 통과 (${j.rows.length}곳: ${by})`);
process.exit(bad ? 1 : 0);
