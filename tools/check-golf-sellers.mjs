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

// Deemples 가격표 읽기 규칙
{
  const { priceList, pickRate, cellRates } = await import('./golf/deemples.mjs');
  const row = (name, wd, we, add) => `<tbody class="pt-course" data-state="X"><tr><td class="pt-course-cell" rowspan="2"><img class="pt-course-img" src="https://i/x.webp"><a class="pt-course-name"
href="https://deemples.com/th-en/course/${name}?ref=price-list">${name}</a><span class="pt-course-holes">18H</span><span class="pt-course-loc">Bangkok Region</span><span class="pt-course-rating">★ 5.0 <span class="pt-rating-count">(31)</span></span></td><td class="pt-cell pt-cell-wd">${wd}</td><td class="pt-cell pt-cell-we">${we}</td></tr><tr><td class="pt-addons" colspan="2">${add}</td></tr></tbody>`;
  const pr = (label, period, v) => `<div class="pt-type-label">${label}</div><div class="pt-price-row"><span class="pt-period">${period}</span><span class="pt-amount">THB ${v}</span></div>`;
  const L = priceList(row('a', pr('Thai ID Holder', '6 AM–2 PM', '550') + pr('Non-Thai', '6:30 AM–2:30 PM', '900'), pr('Green Fee', '6 AM–1:30 PM', '2,300') + '<div class="pt-price-row"><span class="pt-period">4 PM–7 PM</span><span class="pt-amount">THB 1,700</span></div>', '<ul class="pt-addon-extra"><li>Golf Cart THB 750 (compulsory)</li><li>Caddy THB 400 (compulsory)</li><li>Golf Club THB 2,000 (optional)</li></ul>')
    + row('b', pr('Green Fee', '6 AM–2 PM', '1,600'), '<span class="pt-no-price">--</span>', '<div class="pt-addon-incl">Incl: Golf Cart, Caddy</div>'));
  assert.equal(L.length, 2);
  assert.deepEqual([L[0].wd, L[0].we, L[0].cart, L[0].caddie], [900, 2300, 750, 400], '현지인 전용 빼고, 주말은 오전 값');
  assert.deepEqual([L[1].wd, L[1].we, L[1].cart, L[1].caddie], [1600, null, 0, 0], '포함 항목은 0');
  assert.equal(pickRate(cellRates(pr('Green Fee', '12 PM–2 PM', '1,000'))).v, 1000, '오후만 있으면 그 값');
  assert.equal(perPerson({ wd: 900, caddie: 400, cart: 750, cartUnit: null }, false), null, '카트 단위 모르면 합계 없음');
}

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
      // 중국(지시서 9절): 날짜별 가격은 B, 요금표 C, 링크만 D. 포함 항목이 다 확인되지 않은 줄은 원화 합계(비교 가격)가 없어야 한다
      if (['holf', 'gr', 'tb'].includes(x.s)) {
        assert.ok({ holf: /^https:\/\/h5\.holf\.cn\/ko\/courses\/\d+$/, gr: /^https:\/\/golfreservations\.club\/Booking\/Detail\?CourtId=\d+$/, tb: /^https:\/\/www\.tigerbooking\.com\/kr\// }[x.s].test(x.url), `링크 이상 ${id} ${x.s} ${x.url}`);
        assert.equal(x.grade, x.kind === 'link' ? 'D' : { holf: 'C', gr: 'B', tb: 'D' }[x.s], `${id} ${x.s} 등급 이상`);
        assert.ok(!x.live, `${id} 중국 줄이 실시간으로 표시됨`);
        if (x.s === 'gr') {
          for (const [d, v] of Object.entries(x.days || {})) assert.ok(/^\d{4}-\d\d-\d\d$/.test(d) && v > 50 && v < 20000, `${id} 골프예약망 ${d} 위안 값 이상 ${v}`);
          if (!x.full) assert.equal(x.krwDays ?? null, null, `${id} 조건 미확인인데 비교 가격 있음`);
          for (const v of Object.values(x.krwDays || {})) assert.ok(v > 10000 && v < 4000000, `${id} 원화 범위 밖 ${v}`);
        }
        if (x.s === 'holf' && !x.full) assert.ok(x.krwWd == null && x.krwWe == null, `${id} HOLF 조건 미확인인데 비교 가격 있음`);
        if (x.s === 'holf' && x.kind === 'rack') for (const k of ['krwWd', 'krwWe']) assert.ok(x[k] == null || (x[k] > 10000 && x[k] < 4000000), `${id} ${k} 범위 밖`);
        continue;
      }
      assert.ok({ gd: /^https:\/\/golfdigg\.com\//, dm: /^https:\/\/deemples\.com\//, gs: /^https:\/\/golfscape\.com\// }[x.s]?.test(x.url), `링크 이상 ${id} ${x.s}`);
      if (x.s === 'gs') { assert.ok(x.from > 0 && x.wd == null && x.ppWd == null, `${id} Golfscape 시작가 이상`); continue; }
      if (x.cart > 0 && !x.cartUnit) assert.equal(x.ppWd ?? null, null, `${id} 카트 단위 모르는데 합계 있음`);
      for (const k of ['wd', 'we', 'ppWd', 'ppWe', 'krwWd', 'krwWe', 'caddie', 'cart']) assert.ok(x[k] == null || (Number.isFinite(x[k]) && x[k] >= 0), `${id} ${k} 값 이상`);
      for (const k of ['wd', 'we', 'ppWd', 'ppWe', 'krwWd', 'krwWe']) assert.ok(x[k] !== 0, `${id} ${k} 0원`);
      if (x.ppWd) assert.equal(x.ppWd, perPerson(x, false), `${id} 평일 합계 계산 다름`);
      if (x.krwWd) assert.ok(x.krwWd > 10000 && x.krwWd < 2000000, `${id} 원화 범위 밖 ${x.krwWd}`);
    }
  }
  const gd = golf.courses.filter((c) => c.seller);
  for (const c of gd) {
    assert.ok(c.name && Number.isFinite(c.lat) && c.url && c.country, `새 골프장 자료 이상 ${c.id}`);
    assert.ok(c.price == null || c.price > 10000, `${c.id} 가격 이상`);
    assert.ok(s.courses[c.id], `${c.id} 판매처 자료 없음`);
  }
  console.log(`판매처 점검 통과 (판매처 가격 ${n}건 · 새 골프장 ${gd.length}곳)`);
} else console.log('판매처 자료 없음(규칙 시험만 통과)');
