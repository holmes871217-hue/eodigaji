// 해외 골프장 다른 판매처(app/data/golf-sellers.json · golf.json 의 gd- 골프장) 점검. 실행: node tools/check-golf-sellers.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { feesOf } from './golf/golfdigg.mjs';
import { perPerson, matchCourses } from './golf/sellers.mjs';

// 규칙 시험
assert.deepEqual(feesOf('- REQUIRED Golf Carts 750 THB /cart\n- Caddy fee 400 THB, Pay at golf course\n- Caddy Tip : Not lower than 400 THB'), { cart: 750, cartUnit: 'cart', caddie: 400 });
assert.deepEqual(feesOf('Green fee included caddy and cart'), { cart: 0, cartUnit: null, caddie: 0 });
assert.equal(feesOf('Golf cart 700 THB').cart, null, '대당/1인 모르면 비움');
assert.equal(feesOf('caddy tip 300 THB').caddie, null, '캐디 팁은 캐디피가 아님');
assert.equal(perPerson({ wd: 1700, we: 2000, caddie: 400, cart: 750, cartUnit: 'cart' }, false), 2475);
assert.equal(perPerson({ wd: 1700, we: 2000, caddie: 400, cart: 750, cartUnit: 'cart' }, true), 2775);
assert.equal(perPerson({ wd: 1700, caddie: null, cart: 750, cartUnit: 'cart' }, false), null, '캐디비 모르면 합계 없음');
assert.equal(perPerson({ wd: 1700, caddie: 0, cart: 0 }, false), 1700);
const m = matchCourses({ a: { lat: 13.0, lng: 100.0, ko: '방콕 골프 클럽' }, b: { lat: 13.0, lng: 100.003, ko: '' } },
  [{ id: 'mt-1', name: '방콕 골프클럽', lat: 13.01, lng: 100.0 }, { id: 'mt-2', name: '다른 곳', lat: 13.0, lng: 100.004 }, { id: 'mt-3', name: '또 다른 곳', lat: 13.005, lng: 100.004 }]);
assert.deepEqual(m.get('a'), ['mt-1'], '이름이 맞으면 5km 안');
assert.equal(m.has('b'), false, '가까운 골프장이 여럿이면 거리만으로 붙이지 않음');

// AGL 티타임 요약 규칙(명세 v2.0 예시 모양)
{
  const { daySummary, perPerson4 } = await import('./golf/agl.mjs');
  assert.equal(perPerson4({ amounts: [{ groupSize: 4, amount: { currency: 'KRW', amountType: 'teeTimeSumAmount', amount: 400000, amountCents: 40000000 } }] }), 100000, '4인 합계는 4로 나눔');
  assert.equal(perPerson4({ amounts: [{ groupSize: 4, amount: { currency: 'KRW', amountType: 'teeTimeAmount', amount: 95000 } }] }), 95000);
  assert.equal(perPerson4({ amounts: [{ groupSize: 2, amount: { currency: 'KRW', amountType: 'teeTimeAmount', amount: 95000 } }] }), null, '4인 값 없으면 비움');
  assert.equal(perPerson4({ amounts: [{ groupSize: 4, amount: { currency: 'KRW', amountType: 'teeTimeAmount', amount: 0 } }] }), null, '0원 금지');
  const s = daySummary({ courses: [{ teeTimes: [
    { teeTimeAt: '07:10', confirmationType: 'immediate', acceptedGroupSizes: [2, 3, 4], amounts: [{ groupSize: 4, amount: { currency: 'KRW', amountType: 'teeTimeAmount', amount: 90000 } }] },
    { teeTimeAt: '13:00', acceptedGroupSizes: [4], amounts: [{ groupSize: 4, amount: { currency: 'KRW', amountType: 'teeTimeAmount', amount: 80000 } }] },
    { teeTimeAt: '14:00', acceptedGroupSizes: [2], amounts: [{ groupSize: 2, amount: { currency: 'KRW', amountType: 'teeTimeAmount', amount: 50000 } }] },
  ] }] });
  assert.deepEqual(s, { pp: 80000, n: 2, now: true, bands: [['오전', '07:10', '07:10', 90000, 1], ['오후', '13:00', '13:00', 80000, 1]] });
  assert.equal(daySummary({ courses: [] }), null);
}

// 자료 점검
const rd = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
if (fs.existsSync(new URL('../app/data/golf-sellers.json', import.meta.url))) {
  const s = rd('../app/data/golf-sellers.json');
  const golf = rd('../app/data/golf.json');
  const ids = new Set(golf.courses.map((c) => c.id));
  let n = 0;
  for (const [id, list] of Object.entries(s.courses)) {
    assert.ok(ids.has(id), `골프장 목록에 없는 id ${id}`);
    for (const x of list) {
      n++;
      if (x.s === 'agl') {
        for (const [d, v] of Object.entries(x.days || {})) assert.ok(/^\d{4}-\d\d-\d\d$/.test(d) && v.pp > 10000 && v.pp < 3000000 && v.n > 0, `${id} AGL ${d} 값 이상`);
        continue;
      }
      assert.ok(/^https:\/\/golfdigg\.com\//.test(x.url), `링크 이상 ${id}`);
      for (const k of ['wd', 'we', 'ppWd', 'ppWe', 'krwWd', 'krwWe', 'caddie', 'cart']) assert.ok(x[k] == null || (Number.isFinite(x[k]) && x[k] >= 0), `${id} ${k} 값 이상`);
      for (const k of ['wd', 'we', 'ppWd', 'ppWe', 'krwWd', 'krwWe']) assert.ok(x[k] !== 0, `${id} ${k} 0원`);
      if (x.ppWd) assert.equal(x.ppWd, perPerson(x, false), `${id} 평일 합계 계산 다름`);
      if (x.krwWd) assert.ok(x.krwWd > 10000 && x.krwWd < 2000000, `${id} 원화 범위 밖 ${x.krwWd}`);
    }
  }
  const gd = golf.courses.filter((c) => c.seller === 'gd');
  for (const c of gd) {
    assert.ok(c.name && Number.isFinite(c.lat) && c.url && c.country, `새 골프장 자료 이상 ${c.id}`);
    assert.ok(c.price == null || c.price > 10000, `${c.id} 가격 이상`);
    assert.ok(s.courses[c.id], `${c.id} 판매처 자료 없음`);
  }
  console.log(`판매처 점검 통과 (판매처 가격 ${n}건 · 새 골프장 ${gd.length}곳)`);
} else console.log('판매처 자료 없음(규칙 시험만 통과)');
