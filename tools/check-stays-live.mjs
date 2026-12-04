// 해외 숙소 실시간 가격 자료(app/data/golf-stays-live.json) 점검: 모양, 가격·좌표 범위, 사이트끼리 비교 규칙
// 실행: node tools/check-stays-live.mjs
import fs from 'node:fs';
import { cleanAcc } from './golf/stays-trivago.mjs';

let bad = 0;
const fail = (m) => { console.error('✗', m); bad++; };
const j = JSON.parse(fs.readFileSync(new URL('../app/data/golf-stays-live.json', import.meta.url), 'utf8'));
if (j.v !== 1 || !/^\d{4}-\d\d-\d\d$/.test(j.checkin) || !/^\d{4}-\d\d-\d\d$/.test(j.checkout)) fail('머리 정보');
if (!Array.isArray(j.hotels) || j.hotels.length < 100) fail(`숙소 수가 너무 적음: ${j.hotels?.length}`);
for (const h of j.hotels || []) {
  const [id, n, lat, lng, s, c, st, ph, bid, t, deals] = h;
  if (!id || !n || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 60) { fail(`숙소 기본값 ${id} ${n}`); continue; }
  if (!(s >= 0 && s <= 10) || !(c >= 0) || !(st >= 0 && st <= 5)) fail(`평점·성급 ${n}`);
  if (!Array.isArray(deals) || !deals.length) { fail(`가격 없음 ${n}`); continue; }
  for (let i = 1; i < deals.length; i++) if (deals[i][1] < deals[i - 1][1]) fail(`싼 순서 아님 ${n}`);
  if (deals.some((d) => !(d[1] >= 3000 && d[1] <= 20000000))) fail(`1박 가격 범위 밖 ${n}: ${deals.map((d) => d[1])}`);
  if (deals.length >= 2) { const rest = deals.slice(1).map((d) => d[1]); if (deals[0][1] < rest[Math.floor(rest.length / 2)] * 0.5) fail(`이상하게 싼 값이 남음 ${n}`); }
  if (bad > 20) break;
}
// 비교 규칙 직접 시험: 다른 사이트 절반도 안 되는 값은 빠져야 한다
const t = cleanAcc({ accommodation_id: 'x', accommodation_name: '시험', latitude: 13, longitude: 100, deals: [
  { advertiser: 'A', price_per_stay: '30,000 원' }, { advertiser: 'B', price_per_stay: '90,000 원' }, { advertiser: 'C', price_per_stay: '96,000 원' }] }, 3);
if (!t || t.deals[0].v !== 'B' || t.dropped !== 1 || t.deals[0].n !== 30000) fail(`비교 규칙: ${JSON.stringify(t)}`);
const one = cleanAcc({ accommodation_id: 'y', accommodation_name: '한곳', latitude: 13, longitude: 100, deals: [{ advertiser: 'A', price_per_stay: '30,000 원', price_attributes: [{ id: 'freeCancellation' }] }] }, 3);
if (!one || one.deals[0].fl !== 'f' || one.deals[0].n !== 10000) fail('한 곳 가격·무료 취소 표시');
console.log(bad ? `숙소 실시간 가격 점검 실패 ${bad}건` : `숙소 실시간 가격 점검 통과 (${j.hotels.length}곳, ${j.checkin}~${j.checkout})`);
process.exit(bad ? 1 : 0);
