// 해외 골프장별 "가장 싼 예약처 한 곳"과 그곳의 시간대별 티타임 가격을 모은다 → app/data/golf-teeprices.json
// 비교하는 예약처(모두 로그인 없이 누구나 보는 예약 화면이 쓰는 값):
//  - mt  몽키트래블: 상품 화면의 "티타임 검색"이 부르는 /api/search/golfTeeoffPrice.php (robots.txt 에서 막지 않음)
//  - gt  골프티온: 상품 화면에서 날짜를 고르면 부르는 플랜·티타임 목록(robots.txt Allow: /). 실제 티타임 가격이 있는 상품만 쓴다
//  - 공식 예약 시스템(Good Drive·SOFTCOM): app/data/golf-teetimes.json (tools/golf/teetimes.mjs 가 모음)
// 타이거부킹은 티타임 가격을 수집 금지 구역(/api/)에서 불러와서 넣지 않는다.
// 비교 규칙: 4인 18홀 1인 가격(원화). 캐디·카트 포함 여부가 같은 것끼리만 비교한다(몽키트래블 최저 상품의 조건이 기준).
//   조건을 모르는 값(카트비 미확인 등)은 비교에서 뺀다. 지어낸 값·0원은 넣지 않는다.
// 날짜: 2주 뒤부터 5개월까지 달마다 첫 수요일·토요일(기준일 10개, tools/golf/gora.mjs horizonDates).
//   2주 안쪽 수·토 4개도 넣는다. 하루에 다 부르면 너무 오래 걸려서, 3주 안쪽은 매일 + 나머지는 돌아가며 2개를 새로 받고 나머지는 지난 값을 그대로 둔다(4일에 한 번씩 모두 새로).
//   앱은 라운딩 날과 가장 가까운 같은 요일 종류(평일/주말)의 기준일을 쓴다.
// 실행: node tools/golf/teeprices.mjs [--only=mt-123] [--no-gt]
import fs from 'node:fs';
import { horizonDates } from './gora.mjs';

const OUT = new URL('../../app/data/golf-teeprices.json', import.meta.url);
const golf = JSON.parse(fs.readFileSync(new URL('../../app/data/golf.json', import.meta.url), 'utf8'));
const tee = (() => { try { return JSON.parse(fs.readFileSync(new URL('../../app/data/golf-teetimes.json', import.meta.url), 'utf8')); } catch { return { courses: {} }; } })();
const FX = golf.fx?.perUnit || {};
const UA = 'Mozilla/5.0 (compatible; NolpickTeePrices/1.0; +https://holmes871217-hue.github.io/eodigaji/)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const krw = (v, cur) => (cur === 'KRW' ? v : FX[cur] ? v * FX[cur] : null);
const BAND = { Morning: '오전', Afternoon: '오후', Twilight: '트와일라잇', Night: '야간' };
/** 시각 → 시간대(몽키트래블 구분이 없을 때) */
export const bandOf = (t) => { const h = Number(String(t).slice(0, 2)); return h < 11 ? '오전' : h < 15 ? '오후' : h < 18 ? '트와일라잇' : '야간'; };

/** 같은 조건(캐디·카트)끼리만 비교하기 위한 열쇠 */
const keyOf = (caddie, cart) => `${caddie ? 'C' : '-'}${cart ? 'K' : '-'}`;

/** 몽키트래블 응답 → 제안들 [{band, from, to, pp, n, inc, key}] */
/** 같은 시간대가 여러 상품에서 나오면 하나로: 가장 싼 값, 그 값의 시작~끝 시각, 열린 시간 수는 큰 쪽 */
export function mergeBands(rows) {
  const ORDER = ['오전', '오후', '트와일라잇', '야간'];
  const by = new Map();
  for (const r of rows) {
    const o = by.get(r[0]);
    if (!o || r[3] < o[3]) by.set(r[0], [...r]);
    else if (r[3] === o[3]) { o[1] = r[1] < o[1] ? r[1] : o[1]; o[2] = r[2] > o[2] ? r[2] : o[2]; o[4] = Math.max(o[4], r[4]); }
  }
  return [...by.values()].sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
}
export function mtOffers(j) {
  const out = [];
  for (const d of j?.data || []) {
    const e = d.etc || {};
    const n = Number(d.reservationData?.adultCount || e.breakdownDisplay?.adultCount || 4);
    const total = Number(e.breakdownDisplay?.totalPrice ?? e.price);
    if (!(total > 0) || e.currency !== 'KRW') continue;
    // 예약 대행만 하는 상품(대행료만 받고 그린피·캐디·카트는 현장 결제)은 그린피 가격이 아니라서 뺀다
    if (/예약\s*대행/.test(e.promotionInfoString || '') && /직접\s*지불|현장/.test(e.promotionInfoString || '')) continue;
    const pp = Math.round(total / n);
    if (pp < 10000) continue; // 1인 1만 원 미만은 그린피로 볼 수 없음(대행료·보증금 등)
    const inc = String(e.includeExclude?.include || '');
    const key = keyOf(/Caddy/i.test(inc), /Cart/i.test(inc));
    const by = new Map();
    for (const t of d.timeData || []) {
      if (!/^\d{2}:\d{2}$/.test(t.time || '')) continue; // 상태는 몽키트래블 화면처럼 모두(4·5 즉시 확정, 1·3 요청 뒤 확정)
      const b = BAND[t.golfTimeOfDay] || bandOf(t.time);
      if (!by.has(b)) by.set(b, []);
      by.get(b).push(t.time);
    }
    for (const [band, ts] of by) { ts.sort(); out.push({ band, from: ts[0], to: ts.at(-1), pp, n: ts.length, inc: incText(inc), key, promo: e.promotionName || '' }); }
  }
  return out;
}
const incText = (inc) => {
  const has = (re) => re.test(inc);
  return ['그린피', has(/Caddy/i) && '캐디', has(/1\/2\s*Cart/i) ? '카트(2인 1대)' : has(/Cart/i) && '카트', has(/Meal|Lunch/i) && '식사'].filter(Boolean).join('·');
};

async function mtDay(pid, date) {
  const body = { checkInDate: date, authToken: null, memberSaleCurrency: 'KRW', memberCodePayCurrency: 'KRW', priceSite: 'monkey', adultCount: '4', translateLang: 'ko', nationality: 'KR', hole: '18H', product_id: String(pid) };
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch('https://www.monkeytravel.com/api/search/golfTeeoffPrice.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': UA }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
      if (r.ok) return await r.json();
    } catch { /* 다시 */ }
    await sleep(3000 * (k + 1));
  }
  return null;
}

/** 공식 예약 시스템 그날 값 → 제안들. 캐디비를 아는 곳만(카트비를 알면 카트 포함 조건도 같이) */
export function officialOffers(src, date) {
  const slots = src?.days?.[date] || [];
  if (!slots.length || !FX[src.cur]) return [];
  // 한 칸 = [시각, 남은 자리, 관광객 가격, 거주자 가격, 최소 인원, 캐디 포함, 코스]
  const cartPP = src.cart != null ? (src.cartUnit === '대' ? src.cart / 2 : src.cart) : null;
  const out = [];
  for (const withCart of [false, true]) {
    if (withCart && cartPP == null) continue;
    const by = new Map();
    for (const s of slots) {
      if (!(s[2] > 0)) continue;
      const caddie = s[5] === 1 ? 0 : src.caddie;
      if (caddie == null) continue; // 캐디비를 모르면 같은 조건 비교가 안 됨
      const local = s[2] + caddie + (withCart ? cartPP : 0);
      const b = bandOf(s[0]);
      const cur = by.get(b) || { band: b, from: s[0], to: s[0], local: Infinity, n: 0 };
      cur.from = s[0] < cur.from ? s[0] : cur.from; cur.to = s[0] > cur.to ? s[0] : cur.to; cur.n++;
      cur.local = Math.min(cur.local, local);
      by.set(b, cur);
    }
    for (const o of by.values()) out.push({ band: o.band, from: o.from, to: o.to, n: o.n, pp: Math.round(krw(o.local, src.cur)), local: o.local, cur: src.cur, inc: withCart ? '그린피·캐디·카트(2인 1대)' : '그린피·캐디', key: keyOf(true, withCart) });
  }
  return out;
}

/** 골프티온: 티타임 가격이 있는 상품만. 플레이라이트가 없으면 건너뜀 */
async function golfteeon(dates) {
  let pw;
  try { pw = await import('playwright'); } catch {
    try { pw = (await import('node:module')).createRequire(`${process.env.NODE_PATH || '/usr/lib/node_modules'}/`)('playwright'); } catch { console.log('골프티온: 플레이라이트 없음 → 건너뜀'); return []; }
  }
  const ids = new Set();
  for (let pg = 1; pg <= 10; pg++) {
    const h = await (await fetch(`https://www.golfteeon.com/page/goods/search-cate?mode=A&page=${pg}`, { headers: { 'User-Agent': UA } })).text();
    const before = ids.size;
    for (const m of h.matchAll(/\/page\/goods\/detail\/(\d+)/g)) ids.add(m[1]);
    if (ids.size === before) break;
    await sleep(800);
  }
  const b = await pw.chromium.launch();
  const out = [];
  try {
    const p = await (await b.newContext({ locale: 'ko-KR', userAgent: UA })).newPage();
    await p.goto(`https://www.golfteeon.com/page/goods/detail/${[...ids][0]}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p.waitForTimeout(3000);
    for (const g of ids) {
      for (const day of dates) {
        const r = await p.evaluate(async ([g, day]) => {
          const post = (u, d) => new Promise((ok) => $.ajax({ url: u, type: 'post', data: d, dataType: 'json', success: ok, error: () => ok({}) }));
          const d = (await post('/page/goods/getGoodsPriceByDetail', { goods_id: g, day, plan_id: '' })).data || {};
          if (!d.shop_id) return null;
          const plan = await post('/page/goods/getPlanList', { shop_id: d.shop_id, day });
          const plans = [...String(plan.pTag || '').matchAll(/value="(\d+)"[\s\S]*?radio-label">([^<]*)/g)].map((m) => [m[1], m[2].trim()]);
          const tees = [];
          for (const [pid, pn] of plans) {
            const t = await post('/page/goods/getTeetimeList', { shop_id: d.shop_id, day, currency: d.currency, plan_id: pid });
            for (const m of String(t.pTag || '').matchAll(/fnSetTeetime\(this,\s*'(\d{2}:\d{2})',\s*'[^']*',\s*'[^']*',\s*'(\d+)'/g)) tees.push([pn, m[1], Number(m[2])]);
          }
          return { title: d.title, cur: d.currency, tees };
        }, [g, day]);
        if (r?.tees?.length) out.push({ g, day, ...r });
        await sleep(700);
      }
    }
  } finally { await b.close(); }
  return out;
}
const norm = (s) => String(s || '').replace(/\[[^\]]*\]/g, '').replace(/골프\s*코스|골프클럽|골프\s*클럽|컨트리\s*클럽|CC|GC|\s|[·・\-/()]/gi, '').toLowerCase();

async function main() {
  const all = horizonDates();
  // 오늘 새로 받을 기준일: 3주 안쪽(2주 안쪽 4개 + 2주 뒤 2개)은 매일, 나머지는 날마다 돌아가며 2개
  const soon = new Date(Date.now() + 9 * 3600e3 + 21 * 864e5).toISOString().slice(0, 10);
  const near = all.filter((d) => d <= soon);
  const far = all.filter((d) => d > soon);
  const rest = [];
  for (let i = 0; i < far.length; i += 2) rest.push(far.slice(i, i + 2));
  const day = Math.floor((Date.now() + 9 * 3600e3) / 864e5);
  const pick = arg('dates'); // --dates=all 또는 --dates=2027-03-24,2027-03-27 (손으로 한 번에 채울 때)
  const dates = pick === 'all' ? all : pick ? pick.split(',').filter((d) => all.includes(d)) : [...near, ...(rest.length ? rest[day % rest.length] : [])];
  const only = arg('only');
  const list = (golf.courses || []).filter((c) => c.pid && (!only || c.id === only));
  const prev = (() => { try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return null; } })();
  const offers = new Map(); // id → date → [{src, url, ...}]
  const add = (id, date, o) => { if (!offers.has(id)) offers.set(id, {}); (offers.get(id)[date] ||= []).push(o); };

  console.log(`기준일 전체 ${all.join(', ')}`);
  console.log(`오늘 새로 받는 기준일 ${dates.join(', ')} · 몽키트래블 골프장 ${list.length}곳`);
  let done = 0, fail = 0;
  const failed = new Set(); // 응답을 못 받은 골프장·날짜(이것만 지난 값을 이어받는다)
  const queue = list.flatMap((c) => dates.map((d) => [c, d]));
  await Promise.all([0, 1].map(async () => {
    while (queue.length) {
      const [c, d] = queue.shift();
      const j = await mtDay(c.pid, d);
      if (!j) { fail++; failed.add(`${c.id}|${d}`); }
      for (const o of mtOffers(j)) add(c.id, d, { src: 'mt', url: c.url, ...o });
      if (++done % 100 === 0) console.log(`  몽키트래블 ${done}/${list.length * dates.length}`);
      await sleep(600);
    }
  }));
  console.log(`몽키트래블 완료 (응답 실패 ${fail}건)`);

  for (const [id, src] of Object.entries(tee.courses || {})) {
    if (only && id !== only) continue;
    for (const d of dates) for (const o of officialOffers(src, d)) add(id, d, { src: src.sys, url: src.url, ...o });
  }

  if (!process.argv.includes('--no-gt')) {
    try {
      const gt = await golfteeon(dates);
      const byName = new Map(list.map((c) => [norm(c.name), c]));
      let matched = 0;
      for (const x of gt) {
        const c = byName.get(norm(x.title)) || list.find((k) => norm(k.name).length > 3 && (norm(x.title).includes(norm(k.name)) || norm(k.name).includes(norm(x.title))));
        if (!c || !FX[x.cur] && x.cur !== 'KRW') continue;
        matched++;
        const byPlan = new Map();
        for (const [pn, t, price] of x.tees) {
          if (!(price > 0)) continue;
          const caddie = /캐디/.test(pn), cart = /카트/.test(pn);
          const k = `${pn}|${bandOf(t)}`;
          const cur = byPlan.get(k) || { band: bandOf(t), from: t, to: t, local: price, n: 0, inc: ['그린피', caddie && '캐디', cart && '카트'].filter(Boolean).join('·'), key: keyOf(caddie, cart), plan: pn };
          cur.from = t < cur.from ? t : cur.from; cur.to = t > cur.to ? t : cur.to; cur.n++; cur.local = Math.min(cur.local, price);
          byPlan.set(k, cur);
        }
        for (const o of byPlan.values()) add(c.id, x.day, { src: 'gt', url: `https://www.golfteeon.com/page/goods/detail/${x.g}`, ...o, cur: x.cur, pp: Math.round(krw(o.local, x.cur)) });
      }
      console.log(`골프티온: 티타임 가격 있는 상품·날짜 ${gt.length}건, 몽키트래블 골프장과 짝 ${matched}건`);
    } catch (e) { console.log('골프티온 실패', e.message); }
  }

  // 골프장·날짜마다 가장 싼 예약처 한 곳만 남긴다
  const out = { v: 1, at: new Date().toISOString(), dates: all, basis: '4인 18홀 1인 가격(원화), 같은 포함 조건끼리 비교', names: { mt: '몽키트래블', gt: '골프티온', gooddrive: '골프장 공식 예약(Good Drive)', softcom: '골프장 공식 예약(SOFTCOM)' }, courses: {} };
  let cheaperElsewhere = 0;
  for (const [id, byDate] of offers) {
    for (const [d, os] of Object.entries(byDate)) {
      const mt = os.filter((o) => o.src === 'mt');
      const baseKey = mt.length ? mt.reduce((a, b) => (b.pp < a.pp ? b : a)).key : null;
      const pool = baseKey ? os.filter((o) => o.key === baseKey) : os;
      if (!pool.length) continue;
      const best = pool.reduce((a, b) => (b.pp < a.pp ? b : a));
      if (best.src !== 'mt') cheaperElsewhere++;
      const bands = mergeBands(os.filter((o) => o.src === best.src && o.key === best.key && (o.plan || '') === (best.plan || ''))
        .map((o) => [o.band, o.from, o.to, o.pp, o.n, o.local ?? null]));
      (out.courses[id] ||= {})[d] = { at: new Date().toISOString().slice(0, 10), src: best.src, url: best.url, pp: best.pp, cur: best.cur || 'KRW', inc: best.inc, plan: best.plan || best.promo || '', bands };
    }
  }
  const fresh = Object.keys(out.courses).length;
  if (!only && fresh < list.length * 0.3) { console.log(`이번에 받은 골프장이 너무 적음(${fresh}곳) → 이전 자료를 그대로 둠`); process.exit(1); }
  // 응답을 못 받은 골프장·날짜만 지난 값(같은 기준일)을 이어받는다. 응답은 받았는데 쓸 만한 가격이 없으면 비운다
  for (const [id, byDate] of Object.entries(prev?.courses || {})) {
    if (only && only !== id) { out.courses[id] = byDate; continue; }
    for (const [d, v] of Object.entries(byDate)) {
      if (!all.includes(d) || out.courses[id]?.[d]) continue;
      // 오늘 받지 않은 기준일은 지난 값을 그대로 둔다. 오늘 받은 기준일은 응답을 못 받았을 때만 이어받는다
      if (!dates.includes(d) || failed.has(`${id}|${d}`)) (out.courses[id] ||= {})[d] = v;
    }
  }
  fs.writeFileSync(OUT, JSON.stringify(out));
  const n = Object.keys(out.courses).length;
  console.log(`저장: 골프장 ${n}곳(이번에 받은 곳 ${fresh}) · 몽키트래블보다 다른 곳이 싼 경우 ${cheaperElsewhere}건`);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
