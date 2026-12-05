// 골프장별 최저가 예약처·티업 시간대 가격 자료(app/data/golf-teeprices.json) 점검: 모양, 0원·빈 값 없음, 대표 가격 = 가장 싼 시간대
import fs from 'node:fs';
const j = JSON.parse(fs.readFileSync(new URL('../app/data/golf-teeprices.json', import.meta.url), 'utf8'));
const golf = JSON.parse(fs.readFileSync(new URL('../app/data/golf.json', import.meta.url), 'utf8'));
const ids = new Set(golf.courses.map((c) => c.id));
const bad = [];
const BANDS = ['오전', '오후', '트와일라잇', '야간'];
if (j.v !== 1 || !Array.isArray(j.dates) || !j.courses || !j.names) bad.push('자료 모양이 다름');
let n = 0, other = 0;
for (const [id, byDate] of Object.entries(j.courses || {})) {
  if (!ids.has(id)) bad.push(`${id}: 골프장 목록에 없는 id`);
  for (const [d, e] of Object.entries(byDate)) {
    n++;
    const w = `${id} ${d}`;
    if (!/^\d{4}-\d\d-\d\d$/.test(d)) bad.push(`${w}: 날짜 모양`);
    if (!j.names[e.src]) bad.push(`${w}: 모르는 예약처 ${e.src}`);
    if (e.src !== 'mt') other++;
    if (!/^https:\/\//.test(e.url || '')) bad.push(`${w}: 예약 주소 없음`);
    if (!(Number.isInteger(e.pp) && e.pp >= 10000 && e.pp < 3000000)) bad.push(`${w}: 1인 가격 이상 ${e.pp}`);
    if (!Array.isArray(e.bands) || !e.bands.length) { bad.push(`${w}: 시간대 없음`); continue; }
    for (const b of e.bands) {
      if (!BANDS.includes(b[0]) || !/^\d\d:\d\d$/.test(b[1]) || !/^\d\d:\d\d$/.test(b[2]) || b[1] > b[2]) bad.push(`${w}: 시간대 모양 ${JSON.stringify(b)}`);
      if (!(b[3] > 0)) bad.push(`${w}: 시간대 가격 0원 ${b[0]}`);
      if (!(b[4] > 0)) bad.push(`${w}: 열린 시간 수 0 ${b[0]}`);
    }
    const min = Math.min(...e.bands.map((b) => b[3]));
    if (min !== e.pp) bad.push(`${w}: 대표 가격 ${e.pp} ≠ 가장 싼 시간대 ${min}`);
  }
}
if (bad.length) { console.log(bad.slice(0, 30).join('\n')); console.log(`❌ 문제 ${bad.length}개`); process.exit(1); }
console.log(`최저가 자료 점검 통과 (골프장 ${Object.keys(j.courses).length}곳 · 날짜별 ${n}건 · 몽키트래블 아닌 곳이 최저 ${other}건)`);
