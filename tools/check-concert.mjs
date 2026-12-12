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
