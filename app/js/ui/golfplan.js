// 해외 골프 여행 계획(찜 → 여행 계획 창)
// 처음 계획하는 사람의 생각 순서대로:
//  ① 지역·골프장(지도와 공항↔골프장 차 시간) ② 라운딩 일정(날짜·티타임) ③ 항공권(출국·귀국)
//  ④ 숙소(공항·골프장 이동 기준, 이유 표시) ⑤ 비용·예약 ⑥ 최종 일정(날짜별 경로 지도)
// 칸마다 고른 결과를 한 줄 요약으로 보여 주고, 누를 때만 펼친다. 어느 칸이든 언제든 바꿀 수 있다.
// 결제는 앱 안에서 하지 않는다. 확인 안 된 값은 만들지 않고 "확인 필요"로 둔다.
import { esc, icon } from './util.js';
import { won, fareOf, OUT_AFTER, sellerName, datedUrl, localWithKrw } from '../core/golf.js';
import { formatMin } from '../core/geo.js';
import { staysFor, airportPoint, stayLink } from '../core/stays.js';
import { teeTimesOf, slotOf } from '../core/teetimes.js';
import { teePriceOf } from '../core/teeprices.js';
import { mtTimesOf } from '../core/mtlive.js';
import { taxiEstimate } from '../core/taxi.js';
import { routeOf, legMin, tableOf } from '../core/route.js';
import { abroadTrip, pickPlan, mdw, flightSig, courseTitle, AIRLINES, nextDay, arrDate, flyLinks, LETTERS, addDays, tripBar } from './golf.js';
import { todayISO } from '../core/dates.js';

// 편명 앞 두 글자(항공사 코드) → 이름. 모르는 코드는 편명만 보여 준다
const AIR_NAME = { KE: '대한항공', OZ: '아시아나항공', '7C': '제주항공', LJ: '진에어', TW: '티웨이항공', ZE: '이스타항공', BX: '에어부산', RS: '에어서울', YP: '에어프레미아', VJ: '비엣젯항공', VZ: '타이 비엣젯', VN: '베트남항공', QH: '뱀부항공', TG: '타이항공', FD: '타이 에어아시아', XJ: '타이 에어아시아 X', D7: '에어아시아 X', AK: '에어아시아', MH: '말레이시아항공', SQ: '싱가포르항공', TR: '스쿠트', PR: '필리핀항공', '5J': '세부퍼시픽', Z2: '필리핀 에어아시아', CX: '캐세이퍼시픽', BR: '에바항공', CI: '중화항공', JL: '일본항공', NH: '전일본공수(ANA)', MM: '피치항공', GK: '젯스타 재팬', CA: '중국국제항공', MU: '중국동방항공', CZ: '중국남방항공', GA: '가루다 인도네시아', UA: '유나이티드항공' };
const ROUND_MIN = 300; // 18홀 라운딩 + 식사·샤워 예상(5시간)
const BEFORE_TEE = 40; // 티타임 전 골프장 도착 여유
const AIRPORT_BEFORE = 180; // 국제선 출발 3시간 전 공항 도착
const ARRIVAL_MIN = 90; // 입국 심사·짐 찾기
const MODES = [['value', '가성비'], ['cheap', '최저가'], ['easy', '편의성']];
const DOW = '일월화수목금토';
const toMin = (hm) => { const [h, m] = String(hm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
const hmOf = (min) => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const dayDiff = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 864e5);
/** '2026-12-18' → '12월 18일(금)' */
const kd = (iso) => { const d = new Date(`${iso}T00:00:00Z`); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${DOW[d.getUTCDay()]})`; };
/** '2026-12-18' → '2026년 12월 18일(금)' */
const kdy = (iso) => `${iso.slice(0, 4)}년 ${kd(iso)}`;

/** 여행 계획 값(앱을 닫아도 남는다: store.js 가 저장) */
export function planOf(state) {
  const g = state.ui.golf;
  g.plan ||= {};
  const P = g.plan;
  P.tt ||= {}; P.when ||= {}; P.book ||= {}; P.open ||= {}; P.skip ||= {};
  if (!Array.isArray(P.extra)) P.extra = []; // 추가 금액: [{n: 이름, a: 금액(원), all: true면 일행 전체 금액}]
  if (!MODES.some(([k]) => k === P.mode)) P.mode = 'value';
  if (!(P.pax >= 1 && P.pax <= 8)) P.pax = 2;
  return P;
}

/** 찜한 골프장 중 이번 여행에 넣은 곳(빼 둔 곳은 찜에는 남는다) */
function planRows(state, data) {
  const P = planOf(state);
  const { trip, rows } = pickPlan(state, data);
  return { trip, all: rows, rows: rows.filter((r) => !P.skip[r.c.id] && r.n > 0) };
}

/** 라운딩 목록: 골프장마다 횟수만큼, 날짜는 출국 다음 날부터 자동 배분(사용자가 바꾼 날짜가 있으면 그 날) */
function schedule(state, rows, trip) {
  const P = planOf(state);
  const days = [];
  for (let d = trip.dep; d <= trip.ret; d = nextDay(d)) days.push(d);
  // 자동 배분: 귀국일(밤 비행기면 그날 못 침)은 되도록 피하고, 사이 날에 하루 2번까지 넣는다
  const total = rows.reduce((t, r) => t + r.n, 0);
  const inner = days.slice(1, -1);
  const auto = inner.length && total <= inner.length * 2 ? inner : days.slice(1).length ? days.slice(1) : days;
  const out = [];
  let i = 0;
  for (const { c, n } of rows) {
    for (let k = 0; k < n; k++, i++) {
      const key = `${c.id}#${k}`;
      const date = days.includes(P.when[key]) ? P.when[key] : auto[i % auto.length];
      out.push({ c, k, key, date });
    }
  }
  return { days, rounds: out };
}

/** 공식 티타임: 그날 열린 시간, 고른 시간(없으면 기준에 맞춘 추천), 1인 비용(원) */
function teeOf(state, data, r, mode, notBefore = null) {
  const P = planOf(state);
  const tt = teeTimesOf(r.c.id);
  const rate = tt ? data?.fx?.perUnit?.[tt.cur] || null : null;
  const krw = (v) => (rate && Number.isFinite(v) ? Math.round(v * rate) : null);
  const base = { tt, rate, krw, slots: [], slot: null, auto: false, perKrw: null, per: null, status: tt ? 'none' : 'noapi' };
  if (!tt) return base;
  const stat = tt.stat?.[r.date];
  const slots = (tt.days?.[r.date] || []).map(slotOf);
  if (!(r.date in (tt.days || {}))) return { ...base, status: 'notopen' }; // 아직 예약이 안 열린 날(또는 못 받은 날)
  if (!slots.length) return { ...base, status: stat && stat[1] ? 'full' : 'none' }; // 모두 마감
  const usable = notBefore == null ? slots : slots.filter((x) => toMin(x.t) >= notBefore);
  const sel = slots.find((x) => x.t === P.tt[r.key]) || null;
  let slot = sel, auto = false;
  if (!slot && usable.length) {
    auto = true;
    const cost = (x) => x.visitor + (x.caddieIn ? 0 : tt.caddie || 0);
    const near = (x) => Math.abs(toMin(x.t) - 510); // 값이 같으면 8시 반에 가까운 시간(너무 이른 새벽 출발을 피함)
    const low = (arr) => arr.reduce((a, b) => (cost(b) < cost(a) || (cost(b) === cost(a) && near(b) < near(a)) ? b : a));
    if (mode === 'cheap') slot = low(usable);
    else if (mode === 'easy') slot = usable.reduce((a, b) => (near(b) < near(a) ? b : a));
    else { const morning = usable.filter((x) => toMin(x.t) >= 420 && toMin(x.t) <= 630); slot = low(morning.length ? morning : usable); } // 가성비: 7시~10시 반 중 가장 싼 시간
  }
  const per = slot ? slot.visitor + (slot.caddieIn ? 0 : tt.caddie || 0) : null;
  return { ...base, slots, slot, auto, per, perKrw: per != null ? krw(per) : null, status: 'ok' };
}

/** 숙소 점수: 라운딩 이동시간 30% · 가장 먼 골프장 20% · 가격 20% · 평점·리뷰 수 20% · 공항 10% + 이유 */
function rankStays(list, roundsByPoint) {
  if (!list?.length) return [];
  const rows = list.map(({ h, mins }) => {
    const air = mins[0];
    const cm = mins.slice(1);
    const w = roundsByPoint.reduce((s, x) => s + x, 0) || 1;
    const travel = Math.round(cm.reduce((s, m, i) => s + m * (roundsByPoint[i] || 0), 0) / w);
    const far = Math.max(...cm);
    const trust = (h.s || 0) * ((h.c || 0) / ((h.c || 0) + 50)); // 리뷰가 적으면 평점을 덜 믿는다
    return { h, mins, air, cm, travel, far, trust, why: [] };
  });
  const span = (k) => { const v = rows.map((r) => r[k]); const lo = Math.min(...v), hi = Math.max(...v); return (x) => (hi === lo ? 0.5 : (x - lo) / (hi - lo)); };
  const nT = span('travel'), nF = span('far'), nTr = span('trust'), nA = span('air');
  const nP = (() => { const v = rows.map((r) => r.h.p).filter((x) => x > 0); if (!v.length) return () => 0.5; const lo = Math.min(...v), hi = Math.max(...v); return (x) => (hi === lo ? 0.5 : (x - lo) / (hi - lo)); })();
  for (const r of rows) r.score = 0.5 * (1 - nT(r.travel)) + 0.15 * (1 - nF(r.far)) + 0.15 * (r.h.p > 0 ? 1 - nP(r.h.p) : 0.5) + 0.2 * nTr(r.trust); // 골프장 가까운 숙소가 먼저(2026-12-04 운영자)
  // 이유: 실제로 비교해서 가장 나은 항목만 적는다
  const best = (fn, label, ok = () => true) => { const c = rows.filter(ok); if (c.length < 2) return; const b = c.reduce((a, x) => (fn(x) < fn(a) ? x : a)); b.why.push(label); };
  best((r) => r.travel, '⛳ 골프장 가장 가까움');
  best((r) => r.air, '✈ 공항 가까움');
  best((r) => r.h.p, '₩ 가장 저렴', (r) => r.h.p > 0);
  best((r) => -r.h.s, '★ 평점 최고', (r) => r.h.c >= 50);
  return rows;
}

/** 항공편 평가: 일정 충돌(못 탐) · 주의(빠듯함) */
function flightCheck(x, trip, ctx) {
  const issues = [], warns = [];
  const arrD = arrDate(trip.dep, x.outDep, x.outArr);
  const arrive = dayDiff(arrD, trip.dep) * 1440 + toMin(x.outArr);
  if (ctx.first?.tee != null) {
    const need = arrive + ARRIVAL_MIN + (ctx.airToFirst ?? 0) + BEFORE_TEE;
    if (need > ctx.first.tee) issues.push(`도착 후 첫 라운딩(${kd(ctx.first.date)} ${hmOf(ctx.first.tee)})까지 시간 부족`);
    else if (ctx.first.tee - arrive < 6 * 60) warns.push(`도착 후 첫 라운딩까지 ${Math.floor((ctx.first.tee - arrive) / 60)}시간`);
  }
  const depAbs = dayDiff(trip.ret, trip.dep) * 1440 + toMin(x.backDep);
  if (ctx.last?.tee != null) {
    const need = ctx.last.tee + ROUND_MIN + (ctx.lastToAir ?? 0) + AIRPORT_BEFORE;
    if (depAbs < need) issues.push(`마지막 라운딩(${kd(ctx.last.date)} ${hmOf(ctx.last.tee)}) 후 공항까지 시간 부족`);
  }
  if (toMin(x.outArr) != null && (toMin(x.outArr) >= 23 * 60 || toMin(x.outArr) < 5 * 60)) warns.push('밤늦게 도착');
  return { issues, warns, dur: (x.outMin || 0) + (x.backMin || 0) };
}

/** 항공권 목록: 거르기(항공사) · 정렬 · 기준별 자동 선택 */
function flightsOf(state, iata, trip, ctx, mode) {
  const P = planOf(state);
  const air = AIRLINES.some(([k]) => k === P.fAir) ? P.fAir || '' : '';
  const f = fareOf(iata, trip, air);
  const all = f?.state === 'ok' ? (f.list?.length ? f.list : [f.pick]) : [];
  const rows = all.filter((x) => !air || String(x.out).startsWith(air)).map((x) => ({ x, ...flightCheck(x, trip, ctx) }));
  const ok = rows.filter((r) => !r.issues.length);
  const base = ok.length ? ok : rows;
  // 기본은 라운딩 전날 오후·저녁(12시 이후) 출국편 중에서 고른다. 그런 편이 없을 때만 전체에서
  const pm = base.filter((r) => Number(String(r.x.outDep || '').slice(0, 2)) >= OUT_AFTER);
  const pool = pm.length ? pm : base;
  const val = (r) => r.x.price + 30000 * r.warns.length;
  const ease = (r) => r.warns.length * 100000 + r.dur * 300 + r.x.price * 0.3;
  const best = (fn) => pool.reduce((a, b) => (fn(b) < fn(a) ? b : a), pool[0]);
  const autoPick = !pool.length ? null : mode === 'cheap' ? best((r) => r.x.price) : mode === 'easy' ? best(ease) : best(val);
  const sorted = [...rows].sort((a, b) => (a.issues.length > 0) - (b.issues.length > 0)
    || (P.fSort === 'price' ? a.x.price - b.x.price : P.fSort === 'fast' ? a.dur - b.dur || a.x.price - b.x.price : val(a) - val(b)));
  const sel = rows.find((r) => flightSig(r.x) === P.fSel) || null;
  return { f, air, rows: sorted, chosen: sel || autoPick, auto: !sel && Boolean(autoPick) };
}

/** 계획 전체 계산(화면·절감 비교·저장에 같이 씀) */
/** 추가 금액 칸: 캐디백 운송료·팁 같은 부대비용을 이름·금액으로 직접 넣는다. 1인 금액/일행 전체 금액을 고를 수 있다 */
const EXTRA_QUICK = ['캐디백 운송료', '캐디팁', '식비', '기타'];
function extraBox(P) {
  const rows = P.extra.map((x, i) => {
    const a = Number(x.a) > 0 ? Number(x.a) : 0;
    const perTxt = a ? (x.all ? `1인 ${won(Math.round(a / P.pax))}` : `${P.pax}명 ${won(a * P.pax)}`) : '';
    return `<li class="pl-ex-row">
      <input type="text" maxlength="20" placeholder="항목 이름" value="${esc(x.n || '')}" data-field="plan-ex-n" data-id="${i}" aria-label="추가 금액 ${i + 1} 이름">
      <button type="button" class="chip pl-ex-unit" data-action="plan-ex-all" data-v="${i}" aria-label="금액 기준 바꾸기">${x.all ? '전체' : '1인'}</button>
      <label class="pl-local"><input type="number" inputmode="numeric" min="0" step="1000" placeholder="✎ 금액" value="${a || ''}" data-field="plan-ex-a" data-id="${i}" aria-label="추가 금액 ${i + 1} 금액(원, ${x.all ? '일행 전체' : '1인'})">${perTxt ? `<small>${perTxt}</small>` : ''}</label>
      <button type="button" class="link-btn pl-ex-del" data-action="plan-ex-del" data-v="${i}" aria-label="${esc(x.n || '추가 금액')} 지우기">✕</button>
    </li>`;
  }).join('');
  const used = new Set(P.extra.map((x) => x.n));
  const quick = EXTRA_QUICK.filter((n) => n === '기타' || !used.has(n));
  return `<div class="pl-extra">
    <p class="pl-extra-h"><span>추가 금액 <small>(캐디백 운송료·팁 등 직접 넣기)</small></span></p>
    ${rows ? `<ul>${rows}</ul>` : ''}
    <div class="chips chips-wrap" role="group" aria-label="추가 금액 넣기">${quick.map((n) => `<button type="button" class="chip" data-action="plan-ex-add" data-v="${esc(n)}">＋ ${esc(n)}</button>`).join('')}</div>
  </div>`;
}

/** 현지 이동비 택시 추정 내역: 구간별 거리·요금, 택시 대수, 요금 기준과 출처, 픽업 확인 결과 */
function taxiBox(pl) {
  const t = pl.taxi;
  if (!t) return pl.localSrc === 'user' ? '' : '<p class="pl-mini">이 나라 택시 요금 기준이 없어 현지 이동비를 계산하지 못했어요. 직접 넣어 주세요.</p>';
  const names = [];
  const airName = `${pl.airC?.air?.name || ''} 공항`.trim();
  if (pl.at.air0 != null) names[pl.at.air0] = airName;
  if (pl.at.air1 != null) names[pl.at.air1] = airName;
  for (const r of pl.rounds) names[r.at] = `${LETTERS[pl.all.findIndex((x) => x.c.id === r.c.id)] || ''} 골프장`;
  pl.pts.forEach((_, i) => { names[i] ||= pl.stay ? '숙소' : '?'; });
  const cur = t.rule.cur;
  const loc = (v) => `${Math.round(v).toLocaleString('ko-KR')} ${cur}`;
  // 접힌 채로 시작(눌러서 상세 보기) — 2026-12-06 운영자 "택시 요금 추정은 접혀있는게 기본으로"
  return `<details class="pl-taxi"><summary>택시 요금 추정 ${pl.localSrc === 'user' ? '(지금은 직접 넣은 값을 써요)' : ''} · 일행 전체 약 ${won(t.all)}</summary>
    <p class="pl-taxi-cap"><span>구간 · 거리 · 택시 시간</span><span>택시 1대 요금</span></p>
    <ul>${t.legs.map((l) => `<li><span>${esc(names[l.from])} → ${esc(names[l.to])}<small>${l.est ? '약 ' : ''}${l.km}km · ${icon('clock', 12)}${l.est ? '약 ' : ''}${formatMin(l.min)}</small></span><b>${loc(l.fare)}<small>약 ${won(l.krw)}</small></b></li>`).join('')}</ul>
    <p class="pl-taxi-sum">택시 1대 ${loc(t.local)} × <b>${t.taxis}대</b> × 환율 ${Number(t.rate.toFixed(t.rate < 1 ? 4 : 2)).toLocaleString('ko-KR')}원 = <b>${won(t.all)}</b></p>
    <p class="pl-mini">캐디백 때문에 택시 1대에 2명까지 탄다고 보고 ${pl.P.pax}명 → ${t.taxis}대로 계산했어요. 요금 기준: ${esc(t.rule.basis)} (<a href="${esc(t.rule.src)}" target="_blank" rel="noopener noreferrer">출처</a>). 통행료·막힐 때 대기 요금·심야 할증은 빠져 있어요.${t.est ? ' 도로 경로를 못 받은 구간은 직선거리 × 1.3, 시간은 시속 40km로 잡은 추정값이에요. 택시 시간은 막힘 없는 기준이에요.' : ''}</p>
    <p class="pl-mini">골프장 무료 픽업: 확인한 자료가 없어요. 몽키트래블은 "골프장 왕복 차량"을 유료 옵션으로 팔지만 가격은 로그인해야 보여 비교하지 못했어요. 그래서 택시로 계산했어요.</p>
  </details>`;
}

const DAWN = 360; // 06:00 전 도착·출발은 새벽으로 본다
/** 숙소 체크인·체크아웃 날짜와 박 수(비박 반영)
 *  - 현지 도착이 출국일 다음 날(밤 비행기)이거나 새벽(06시 전)이면: 도착 전 밤은 기내·이동 → 체크인은 현지 도착일
 *  - 귀국편이 새벽(06시 전) 출발이면: 전날 밤은 공항으로 이동 → 체크아웃은 귀국 전날 */
export function stayDates(trip, x, rest = {}) {
  // rest: 비박하는 밤에 "그래도 숙소에서 쉬기"를 고른 것 { in: 새벽 도착 전날 밤, out: 새벽 출발 전날 밤 }
  // 옛 저장값(true = 전부 숙소 잡기)도 받는다
  if (rest === true) rest = { in: true, out: true };
  let inD = trip.dep, outD = trip.out;
  const notes = [];
  if (x && toMin(x.outArr) != null) {
    const ad = arrDate(trip.dep, x.outDep, x.outArr);
    if (ad > trip.dep) { const r = Boolean(rest?.in); notes.push({ k: 'in', d: trip.dep, t: x.outArr, rest: r }); if (!r) inD = ad; }
  }
  if (x && toMin(x.backDep) != null && toMin(x.backDep) < DAWN) {
    const d = nextDay(trip.out, -1);
    if (d >= inD) { notes.push({ k: 'out', d, t: x.backDep, rest: Boolean(rest?.out) }); if (!rest?.out) outD = d; }
  }
  const nights = Math.max(notes.some((n) => n.rest) ? 1 : 0, dayDiff(outD, inD));
  return { inD, outD, nights, notes, on: notes.some((n) => !n.rest) };
}
export function computePlan(state, data, modeOverride, { lite = false } = {}) {
  const P = planOf(state);
  const mode = modeOverride || P.mode;
  const { trip, all, rows } = planRows(state, data);
  const sch = schedule(state, rows, trip);
  // 같은 날 두 번이면 두 번째는 앞 라운딩 끝난 뒤 시간만
  const byDay = new Map();
  const rounds = sch.rounds.map((r) => ({ ...r }));
  for (const r of [...rounds].sort((a, b) => a.date.localeCompare(b.date))) {
    const prev = byDay.get(r.date);
    const tp = teeOf(state, data, r, mode, prev?.tee != null ? prev.tee + ROUND_MIN + 60 : null);
    r.tp = tp;
    r.tee = tp.slot ? toMin(tp.slot.t) : null;
    r.best = tp.perKrw ? null : teePriceOf(r.c.id, r.date); // 공식 티타임이 없으면 가장 싼 예약처 값
    // 시간대를 고르면 그 시간대 값, 안 고르면 가장 싼 시간대 값
    r.band = r.best ? r.best.bands.find((b) => b.band === P.tt[r.key]) || null : null;
    r.unit = tp.perKrw || r.band?.pp || r.best?.pp || r.c.price || 0;
    r.unitSrc = tp.perKrw ? 'official' : r.best ? 'best' : r.c.price ? 'monkey' : 'none';
    // 공식 티타임이 없는 몽키트래블 상품: 고른 날짜의 실제 티업 시각·가격을 몽키트래블에서 바로 받아 쓴다
    r.live = !tp.tt && !lite ? mtTimesOf(r.c, r.date, P.pax) : null;
    if (r.live?.state === 'ok') {
      r.liveSlot = r.live.slots.find((x) => x.t === P.tt[r.key]) || null;
      if (r.liveSlot) r.tee = toMin(r.liveSlot.t);
      // 몽키트래블 가격이 있으면 그 값(고른 시각 → 없으면 그날 최저). 대행료·0원 상품처럼 가격이 없으면 앞의 값(모아 둔 최저가 등)을 그대로 쓴다
      const lp = r.liveSlot?.pp || r.live.low;
      if (lp) { r.band = null; r.unit = lp; r.unitSrc = 'live'; }
    }
    if (r.tee != null) byDay.set(r.date, r);
  }
  rounds.sort((a, b) => a.date.localeCompare(b.date) || (a.tee ?? 9999) - (b.tee ?? 9999));
  // 도착 공항: 라운딩이 가장 많은 골프장의 공항
  const byAir = new Map();
  for (const r of rounds) if (r.c.air?.iata) byAir.set(r.c.air.iata, (byAir.get(r.c.air.iata) || 0) + 1);
  const iata = [...byAir.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || all.map((r) => r.c.air?.iata).find(Boolean) || null;
  const airC = rounds.find((r) => r.c.air?.iata === iata)?.c || rows[0]?.c || all[0]?.c;
  const airPt = iata ? airportPoint(iata) : null;
  // 숙소: 도착 공항 + 고른 골프장 전부 기준
  const uniq = rows.map((r) => r.c);
  const places = uniq.map((c) => ({ lat: c.lat, lng: c.lng, label: courseTitle(c), short: LETTERS[all.findIndex((x) => x.c.id === c.id)] }));
  const sr = uniq.length ? staysFor(iata, places, undefined, { withAir: true, nearGolf: true }) : { state: 'none' };
  const roundsByPoint = uniq.map((c) => rounds.filter((r) => r.c.id === c.id).length);
  const stays = sr.state === 'ok' ? rankStays(sr.list, roundsByPoint) : [];
  // 자동 선택도 가격이 확인된 숙소 중에서만 고른다
  const pool = stays.filter((s) => s.h.p > 0); // 가격 없는 숙소는 추천하지 않는다
  const stayAuto = !pool.length ? null : mode === 'cheap' ? pool.reduce((a, b) => (b.h.p < a.h.p ? b : a)) : mode === 'easy' ? pool.reduce((a, b) => (b.far + b.travel < a.far + a.travel ? b : a)) : pool.reduce((a, b) => (b.score > a.score ? b : a));
  const staySel = stays.find((s) => s.h.n === P.stay) || null;
  const stay = staySel || stayAuto;
  const rooms = Math.ceil(P.pax / 2);
  // 길: 공항 → 숙소 → 골프장 → 숙소 … → 공항
  const S = stay ? { lat: stay.h.lat, lng: stay.h.lng } : null;
  const pts = [];
  const at = {};
  if (airPt) { at.air0 = pts.length; pts.push(airPt); }
  if (S) { at.stay0 = pts.length; pts.push(S); }
  rounds.forEach((r, i) => {
    r.from = pts.length - 1;
    r.at = pts.length; pts.push({ lat: r.c.lat, lng: r.c.lng });
    const lastOnRetDay = i === rounds.length - 1 && r.date === trip.ret;
    if (!lastOnRetDay && S) { r.back = pts.length; pts.push(S); }
  });
  if (airPt) { at.air1 = pts.length; pts.push(airPt); }
  const route = airPt && rounds.length && !lite ? routeOf(pts) : null;
  const leg = (a, b) => (a == null || b == null || a < 0 ? null : legMin(route, a, b));
  for (const r of rounds) r.drive = leg(r.from, r.at);
  const firstR = rounds[0], lastR = rounds.at(-1);
  const ctx = {
    first: firstR?.tee != null ? { date: firstR.date, tee: dayDiff(firstR.date, trip.dep) * 1440 + firstR.tee } : null,
    last: lastR?.tee != null ? { date: lastR.date, tee: dayDiff(lastR.date, trip.dep) * 1440 + lastR.tee } : null,
    airToFirst: firstR ? leg(at.air0, firstR.at) : null,
    lastToAir: lastR ? leg(lastR.at, at.air1) : null,
  };
  const fl = iata ? flightsOf(state, iata, trip, ctx, mode) : { rows: [], chosen: null };
  const fare = fl.chosen ? fl.chosen.x.price : airC?.air?.fare || 0;
  // 숙박: 새벽 도착·새벽 출발이면 그 밤은 숙소에서 자지 않고 이동(비박)하므로 숙박에서 뺀다
  // 2026-12-07 운영자: "출국이나 귀국 일정이 새벽에 이루어지는 경우 … 숙소에서 자지 않고 이동하는 비박을 하게 돼. 그럴 경우도 계산해서 적용"
  // 숙박 +1박: 항공일정 자동 계산(비박)에서 한 박씩 더한다. 새벽 도착하는 밤을 먼저, 그다음 새벽 출발 전날 밤
  // 2026-12-14 운영자: "1박 추가 하면 자동 도착 새벽을 우선 하게 해줘"
  const addN = P.keepStay === true ? 2 : Math.max(0, Number(P.addN) || 0);
  const x0 = fl.chosen?.x;
  const hasIn = Boolean(x0 && toMin(x0.outArr) != null && arrDate(trip.dep, x0.outDep, x0.outArr) > trip.dep);
  const bivy = stayDates(trip, x0, { in: hasIn && addN >= 1, out: addN >= (hasIn ? 2 : 1) });
  const nightsN = bivy.nights;
  const stayAll = stay ? stay.h.p * nightsN * rooms : 0;
  const stayPer = stay ? Math.round(stayAll / P.pax) : 0;
  const golf = rounds.reduce((s, r) => s + r.unit, 0);
  // 현지 이동비: 사용자가 넣은 값이 있으면 그 값, 없으면 택시 미터 요금으로 추정(택시 1대에 2명, 캐디백 때문)
  const isAir = pts.map((_, i) => i === at.air0);
  const taxi = taxiEstimate({ pts, route, isAir, country: airC?.country, place: `${airC?.city || ''} ${airC?.town || ''}`, pax: P.pax, fx: data?.fx });
  const localIn = Number(P.local) > 0 ? Number(P.local) : 0;
  const localAll = localIn || taxi?.all || 0; // 일행 전체
  const localSrc = localIn ? 'user' : taxi ? 'taxi' : 'none';
  const localPer = localAll ? Math.round(localAll / P.pax) : 0;
  // 추가 금액(캐디백 운송료·팁 등 직접 넣는 값): 1인 금액 또는 일행 전체 금액 ÷ 인원
  const extras = P.extra.filter((x) => Number(x.a) > 0).map((x) => ({ ...x, per: x.all ? Math.round(Number(x.a) / P.pax) : Number(x.a) }));
  const extraPer = extras.reduce((t, x) => t + x.per, 0);
  const per = golf + fare + stayPer + localPer + extraPer;
  const unknown = [];
  if (rounds.some((r) => r.unitSrc === 'official' && r.tp.tt?.cart == null && !r.tp.slot?.caddieIn)) unknown.push('카트비');
  if (!localAll) unknown.push('현지 이동비');
  if (localSrc === 'taxi') unknown.push('통행료');
  if (!extras.some((x) => /캐디백|골프백/.test(x.n || ''))) unknown.push('골프백 운송비');
  return { extras, extraPer, localAll, localPer, localSrc, taxi, pts, P, mode, trip, all, rows, sch, rounds, iata, airC, airPt, sr, stays, stay, staySel, bivy, nightsN, rooms, stayAll, stayPer, route, at, ctx, fl, fare, golf, per, unknown };
}

/** 여행 계획이 조회할 항공권(같은 날짜 + 날짜 비교를 켰으면 앞뒤 하루 옮긴 날짜) */
export function planFareNeeds(state, data) {
  const P = planOf(state);
  const { trip, rows, all } = planRows(state, data);
  const iata = (rows.length ? rows : all).map((r) => r.c.air?.iata).find(Boolean);
  if (!iata) return [];
  const out = [{ iata, trip, air: P.fAir || '' }];
  if (P.cmpDates) for (const t of altTrips(state)) out.push({ iata, trip: t, air: '' });
  return out;
}
function altTrips(state) {
  const cur = abroadTrip(state);
  const min = addDays(todayISO(), 1);
  const res = [];
  for (const [d, r] of [[-1, 0], [0, 1], [1, 0], [0, -1]]) {
    const dep = addDays(cur.dep, d), ret = addDays(cur.ret, r);
    if (dep < min || ret <= dep) continue;
    res.push({ ...cur, dep, ret, out: ret, last: ret, shift: [d, r] });
  }
  return res;
}

/** 지도에 그릴 점·선(칸 id 별) */
const maps = {};
export function planMapPoints(id) { return maps[id] || null; }
const sigOf = (m) => { const s = JSON.stringify([m.points.map((p) => [p.lat.toFixed(4), p.lng.toFixed(4), p.short || '']), m.hotels.map((h) => h.n), (m.others || []).length, m.line ? m.line.length : 0]); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); };
// 좌표가 없는 곳(패키지 상품 등)은 지도에서 뺀다 — 넣으면 플래너가 열리지 않았음(2026-12-06)
const mapDiv = (id, m, label) => { const ok = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng); m = { ...m, points: (m.points || []).filter(ok), hotels: (m.hotels || []).filter((h) => !('lat' in h) || ok(h)), others: (m.others || []).filter(ok) }; maps[id] = m; return `<div class="golf-stay-map" id="${id}" data-keep="${sigOf(m)}" aria-label="${esc(label)}"></div>`; };

const SEC_ICON = { area: 'map', round: 'flag', fly: 'out', stay: 'bed', cost: 'wallet', itin: 'route', saved: 'heart' };
let shareText = '';
/** 마지막으로 그린 플래너의 공유 글 */
export function planShareText() { return shareText; }
const chip = (act, v, label, on, extra = '') => `<button type="button" class="chip ${on ? 'is-on' : ''}" data-action="${act}" data-v="${esc(v)}" aria-pressed="${on}"${extra}>${esc(label)}</button>`;
const sec = (P, k, title, status, body, def = false) => {
  const open = P.open[k] ?? def;
  return `<section class="pl-sec ${open ? 'is-open' : ''}" id="pl-${k}">
    <button type="button" class="pl-head" data-action="plan-sec" data-v="${k}" data-def="${def ? 1 : 0}" aria-expanded="${open}"><span class="pl-title">${icon(SEC_ICON[k] || 'pin', 20)}${title}</span><span class="pl-status">${status}</span><span class="pl-arrow" aria-hidden="true">${open ? '▴' : '▾'}</span></button>
    ${open ? `<div class="pl-body">${body}</div>` : ''}
  </section>`;
};
const stayUrl = (h, b, pax, rooms) => stayLink(h, b.inD, b.outD, pax, rooms);
/** 숙소 평점 한 줄: 부킹닷컴·구글 평점 + 트리바고(여러 사이트 합산) 평점이 따로 있으면 함께 */
const stayRating = (h) => {
  const own = h.src === 'g' ? `★ ${(h.s / 2).toFixed(1)}<span class="pl-dim">/5 구글</span> <span class="pl-dim">(${Number(h.c).toLocaleString('ko-KR')})</span>`
    : `★ ${h.s}${h.src === 'tv' ? '<span class="pl-dim">/10 트리바고</span>' : '<span class="pl-dim">/10 부킹</span>'} <span class="pl-dim">(${Number(h.c).toLocaleString('ko-KR')})</span>`;
  const tv = h.live && h.src !== 'tv' && h.live.c ? ` · ${h.live.s}<span class="pl-dim">/10 트리바고 (${Number(h.live.c).toLocaleString('ko-KR')})</span>` : '';
  return own + tv + (h.st ? ` · ${h.st}성` : '');
};
/** 실시간 가격 설명: 최저가 사이트 · 몇 곳 비교 · 무료 취소 */
const stayDeal = (h) => {
  if (!h.live) return '';
  const d = h.live.deals; const top = d[0];
  return `<small class="pl-deal">${esc(top.v)} 최저${d.length > 1 ? ` · ${d.length}곳 비교` : ' · 1곳 가격'}${top.f ? ' · 무료 취소' : ''}${top.b ? ' · 조식 포함' : ''}</small>`;
};
const photo = (src, alt = '') => `<span class="pl-ph">${src ? `<img src="${esc(src)}" alt="${esc(alt)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()">` : ''}</span>`;

/** 라운딩 하나의 날짜·티타임 고르기: 날짜 칩 + 시간은 좌우로 밀어서 고른다 */
function teePicker(r, days, arr = null, fx = null) { // arr: [{k:'out'|'back', d, t}]
  const { tp } = r;
  const tt = tp.tt;
  const dayChips = `<div class="pl-swipe tee-days" role="group" aria-label="라운딩 날짜">${days.map((d) => `<button type="button" class="chip ${d === r.date ? 'is-on' : ''}" data-action="plan-when" data-id="${esc(r.key)}" data-v="${d}" aria-pressed="${d === r.date}">${(() => { const m = (arr || []).filter((x) => x.d === d); return m.length ? `<span class="tee-day-arr"><span>${mdw(d)}${m.map((x) => icon(x.k, 18)).join('')}</span>${m.map((x) => `<small>${esc(x.t)} ${x.k === 'out' ? '도착' : '출발'}</small>`).join('')}</span>` : mdw(d); })()}</button>`).join('')}</div>`;
  if (!tt && r.live && r.live.state !== 'fail') {
    // 몽키트래블 실시간 티업 시각(고른 날짜)
    const mt = `${r.c.url}&checkInDate=${r.date}`;
    if (r.live.state === 'loading') return `${dayChips}<p class="pl-mini">${icon('clock', 14)} 몽키트래블에서 ${mdw(r.date)} 티업 시간을 불러오는 중…</p>`;
    if (r.live.state === 'none') return `${dayChips}<p class="pl-mini">${icon('clock', 14)} ${mdw(r.date)}은 몽키트래블에 열린 티업 시간이 없어요 <a href="${esc(mt)}" target="_blank" rel="noopener noreferrer">몽키트래블 ›</a></p>`;
    const ls = r.live.slots; const s = r.liveSlot;
    const multi = new Set(ls.filter((x) => x.pp).map((x) => x.pp)).size > 1;
    const inc = [...new Set(ls.filter((x) => x.pp).map((x) => x.inc))];
    const priced = ls.some((x) => x.pp);
    const onsite = ls.some((x) => x.onsite);
    return `${dayChips}
    <div class="pl-swipe tee-scroll" role="group" aria-label="티타임(좌우로 밀어서 보기)">
      ${ls.map((x) => `<button type="button" class="tee-slot ${s && s.t === x.t ? 'is-on' : ''}" data-action="plan-tee" data-id="${esc(r.key)}" data-v="${x.t}" aria-pressed="${Boolean(s && s.t === x.t)}"><b>${x.t}</b><small>${x.pp ? `${won(x.pp)}${multi && x.pp === r.live.low ? '↓' : ''}` : x.onsite ? '현장 결제' : '견적 문의'}</small>${x.now ? '<i class="tee-now">즉시 확정</i>' : ''}</button>`).join('')}
    </div>
    <p class="pl-mini">${icon('clock', 14)} ${s ? `${s.t} 티업으로 예약해요` : priced ? '시간을 고르지 않으면 가장 싼 시간 값으로 계산해요' : '시간을 골라 두면 일정에 들어가요'} · ${priced ? `몽키트래블 실시간 1인 가격${inc.length === 1 && inc[0] ? `(포함: ${esc(inc[0])})` : ''}` : `${onsite ? '몽키트래블은 예약 대행만 해요(그린피·캐디·카트는 현장 결제)' : '몽키트래블 가격은 견적 문의'} · ${r.unit ? `비용은 모아 둔 값 1인 ${won(r.unit)}으로 계산` : '비용에 넣을 가격이 없어요'}`}${r.live.minPax ? ` · <b>최소 ${r.live.minPax}명부터 예약</b>돼요(${r.live.minPax}명 기준 값)` : ''} <a href="${esc(mt)}" target="_blank" rel="noopener noreferrer">몽키트래블 ›</a></p>`;
  }
  if (!tt && r.best?.bands?.length) {
    // 공식 티타임이 없는 곳: 가장 싼 예약처의 시간대(오전·오후…)를 고른다. 정확한 시각은 그 예약 화면에서
    const b = r.best;
    return `${dayChips}<div class="chips chips-wrap" role="group" aria-label="티업 시간대">${b.bands.map((x) => { const on = r.band?.band === x.band; return `<button type="button" class="chip ${on ? 'is-on' : ''}" data-action="plan-tee" data-id="${esc(r.key)}" data-v="${esc(x.band)}" aria-pressed="${on}">${esc(x.band)} ${esc(x.from === x.to ? x.from : `${x.from}~${x.to}`)} · ${won(x.pp)}</button>`; }).join('')}</div>
      <p class="pl-mini">${icon('clock', 14)} ${r.band ? `${esc(r.band.band)} 시간대로 예약해요` : '시간대를 고르지 않으면 가장 싼 시간대로 계산해요'} · ${esc(b.name)} ${b.weekend ? '주말' : '평일'} 기준일 값 · 정확한 시각은 <a href="${esc(b.src === 'mt' ? `${b.url}&checkInDate=${r.date}` : b.url)}" target="_blank" rel="noopener noreferrer">예약 화면 ›</a>에서</p>`;
  }
  if (!tt) return `${dayChips}<p class="pl-mini">${icon('clock', 14)} 시간은 예약할 때 정해요 <a href="${esc(datedUrl(r.c, r.date))}" target="_blank" rel="noopener noreferrer">${esc(sellerName(r.c))} ›</a></p>`;
  const n = (v) => localWithKrw(fx, v, tt.cur);
  // 시간 칸은 좁아서 원화를 "만" 단위로: 1,700฿·6.6만
  const ns = (v) => { const per = fx?.perUnit?.[tt.cur]; const sym = tt.cur === 'THB' ? '฿' : ` ${tt.cur}`; return `${Number(v).toLocaleString('ko-KR')}${sym}${per ? `·${(v * per / 10000).toFixed(1).replace(/\.0$/, '')}만` : ''}`; };
  const link = tt.dateParam ? `${tt.url}?${tt.dateParam}=${r.date}&hour=all` : tt.url;
  if (tp.status !== 'ok') {
    const why = tp.status === 'full' ? '온라인 예약 마감' : tp.status === 'notopen' ? `아직 예약 전${tt.maxAdvanceDays ? `(${tt.maxAdvanceDays}일 전 오픈)` : ''}` : '열린 시간 없음';
    return `${dayChips}<p class="pl-mini">${icon('clock', 14)} ${why} <a href="${esc(link)}" target="_blank" rel="noopener noreferrer">공식 ›</a></p>`;
  }
  const slots = tp.slots;
  const prices = [...new Set(slots.map((x) => x.visitor))];
  const low = Math.min(...slots.map((x) => x.visitor));
  const s = tp.slot;
  return `${dayChips}
    <div class="pl-swipe tee-scroll" role="group" aria-label="티타임(좌우로 밀어서 보기)">
      ${slots.map((x) => `<button type="button" class="tee-slot ${s && s.t === x.t ? 'is-on' : ''}" data-action="plan-tee" data-id="${esc(r.key)}" data-v="${x.t}" aria-pressed="${Boolean(s && s.t === x.t)}"><b>${x.t}</b><small>${prices.length > 1 ? `${ns(x.visitor)}${x.visitor === low ? '↓' : ''}` : x.left != null ? `${x.left}자리` : x.course ? esc(x.course) : ''}</small></button>`).join('')}
    </div>
    <details class="pl-more"><summary>${icon('wallet', 14)} 요금·취소</summary>
      <p>${esc(tt.priceBasis || '관광객 가격')} ${prices.length === 1 ? n(prices[0]) : ''} · 캐디 ${tt.caddie ? n(tt.caddie) : '?'} · 카트 ${tt.cart ? `${n(tt.cart)}${tt.cartUnit ? `/${esc(tt.cartUnit)}` : ''}` : '?'}${slots[0].min ? ` · 최소 ${slots[0].min}명` : ''}</p>
      ${tt.cancel ? `<p>${esc(tt.cancel)}</p>` : ''}
      <p><a href="${esc(link)}" target="_blank" rel="noopener noreferrer">공식 예약 화면 ›</a> · ${esc(new Date(tt.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))} 수집${tt.stale ? '(최근 실패)' : ''}</p>
    </details>`;
}

/** 여행 계획 창 */
export function golfPicksSheet(state, data) {
  const g = state.ui.golf;
  const pl = computePlan(state, data);
  const { P, trip, all, rows, rounds, sch, stays, stay, fl, iata, airC, airPt } = pl;
  const country = airC?.country || '해외';
  const saved = Array.isArray(g.plans) ? g.plans : [];
  const minDep = addDays(todayISO(), 1);
  const head = `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">라운딩 플래너</h2>
        <p class="card-meta">${esc(country)}${iata ? ` · ${esc(airC?.air?.name || '')}(${iata})` : ''}</p>
      </div>
    </div>
    <div class="pl-top">${tripBar(trip, { ids: false })}
      <span class="pl-pax" role="group" aria-label="인원">${icon('users', 16)}<button type="button" class="chip" data-action="plan-pax" data-v="-1" aria-label="인원 줄이기">−</button><b>${P.pax}명</b><button type="button" class="chip" data-action="plan-pax" data-v="1" aria-label="인원 늘리기">+</button></span>
    </div>`;
  if (!all.length) return `${head}<div class="empty"><b>담은 골프장이 없어요.</b><span>골프장 카드의 하트를 누르면 플래너에 담겨요.</span></div>`;
  for (const r of rounds) r.showAll = P.teeAll?.[r.key];
  const letter = (c) => LETTERS[all.findIndex((x) => x.c.id === c.id)] || '';

  // ── ① 지역·골프장: 공항과 골프장 위치, 차 시간
  const tbl = airPt ? tableOf([airPt, ...all.map((r) => ({ lat: r.c.lat, lng: r.c.lng }))]) : null;
  const tmin = (i, k) => (tbl?.state === 'ok' ? tbl.min[i]?.[k] : null);
  const farPairs = [];
  if (tbl?.state === 'ok') for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length; k++) { const m = tmin(i + 1, k + 1); if (m != null && m >= 150 && !P.skip[all[i].c.id] && !P.skip[all[k].c.id]) farPairs.push(`${letter(all[i].c)}↔${letter(all[k].c)} 차 ${formatMin(m)}`); }
  // 지도 말풍선: 이름 + 고르기 버튼(누르면 바로 바뀜)
  const pop = (title, sub, btn) => `<span class="map-pop"><b>${esc(title)}</b>${sub ? `<small>${sub}</small>` : ''}${btn || ''}</span>`;
  const popBtn = (act, attr, label) => `<button type="button" class="btn-mini map-pop-btn" data-action="${act}" ${attr}>${label}</button>`;
  const stayPop = (s, cur) => pop(s.h.n, `★ ${s.h.src === 'g' ? `${(s.h.s / 2).toFixed(1)}/5` : s.h.s} · ${s.h.p ? `1박 ${won(s.h.p)}` : '가격 확인 필요'}`, cur ? '<em>지금 고른 숙소</em>' : popBtn('golf-stay-pick', `data-v="${esc(s.h.n)}"`, '이 숙소로 바꾸기'));
  const kmOf = (a, b) => { const R0 = 6371, t = Math.PI / 180; const x = (b.lng - a.lng) * t * Math.cos(((a.lat + b.lat) / 2) * t), y = (b.lat - a.lat) * t; return Math.hypot(x, y) * R0; };
  const base = (rows.length ? rows : all).map((r) => r.c);
  const picked = new Set(all.map((r) => r.c.id));
  const nearMore = (data?.courses || []).filter((c) => !picked.has(c.id) && Number.isFinite(c.lat) && Number.isFinite(c.lng) && base.some((b) => kmOf(b, c) < 40))
    .map((c) => ({ c, d: Math.min(...base.map((b) => kmOf(b, c))) })).sort((a, b) => a.d - b.d).slice(0, 12).map((x) => x.c);
  const areaMap = mapDiv('plan-map', {
    points: [...(airPt ? [{ ...airPt, kind: 'air', label: airPt.label }] : []),
      ...rows.map(({ c, n }) => ({ lat: c.lat, lng: c.lng, kind: 'course', short: letter(c), label: courseTitle(c), pop: pop(`${letter(c)} ${courseTitle(c)}`, `라운딩 ${n}회`, popBtn('plan-skip', `data-id="${esc(c.id)}"`, '플래너에서 빼기')) })),
      ...all.filter(({ c }) => P.skip[c.id]).map(({ c }) => ({ lat: c.lat, lng: c.lng, kind: 'more', short: '+', label: courseTitle(c), pop: pop(courseTitle(c), '뺀 골프장', popBtn('plan-skip', `data-id="${esc(c.id)}"`, '다시 넣기')) })),
      ...nearMore.map((c) => ({ lat: c.lat, lng: c.lng, kind: 'more', short: '+', label: courseTitle(c), pop: pop(courseTitle(c), c.price ? `1인 ${won(c.price)}~` : '근처 골프장', popBtn('golf-pick', `data-id="${esc(c.id)}"`, '플래너에 넣기')) }))],
    hotels: stay ? [{ ...stay.h, pop: stayPop(stay, true) }] : [],
    others: stays.filter((s) => !stay || s.h.n !== stay.h.n).map((s) => ({ ...s.h, pop: stayPop(s, false) })),
    line: null,
  }, '도착 공항, 골프장, 숙소 위치 지도. 핀을 누르면 숙소를 바꾸거나 골프장을 넣고 뺄 수 있어요');
  const areaTip = '<p class="pl-mini">📍 핀을 누르면 숙소 바꾸기 · 골프장 넣기/빼기 (＋ = 근처 골프장)</p>';
  const areaBody = `
    ${areaMap}
    ${areaTip}
    ${farPairs.length ? `<p class="pl-alert">⚠ 멀어요 ${farPairs.map(esc).join(', ')}</p>` : ''}
    <ul class="pl-courses">${all.map(({ c, n }, i) => { const on = !P.skip[c.id]; const m = tmin(0, i + 1); return `<li class="${on ? '' : 'is-off'}">
      ${photo(c.photo)}
      <span class="pl-c-body"><button type="button" class="pl-c-name" data-action="golf-course" data-id="${esc(c.id)}"><span class="golf-pick-letter">${letter(c)}</span>${esc(courseTitle(c))}</button>
        <small>${icon('out', 13)} ${m != null ? formatMin(m) : tbl?.state === 'loading' ? '…' : '?'}${teeTimesOf(c.id) ? ` · ${icon('clock', 13)} 실시간` : ''}</small>
        <span class="pl-c-ctl">${on ? `<button type="button" class="chip" data-action="golf-pick-n" data-id="${esc(c.id)}" data-v="-1" aria-label="횟수 줄이기">−</button><b>${n}회</b><button type="button" class="chip" data-action="golf-pick-n" data-id="${esc(c.id)}" data-v="1" aria-label="횟수 늘리기">+</button>` : '<small>뺌</small>'}
          <button type="button" class="chip pl-inc ${on ? 'is-on' : ''}" data-action="plan-skip" data-id="${esc(c.id)}" aria-pressed="${on}">${on ? '✓' : '+ 넣기'}</button></span>
      </span></li>`; }).join('')}</ul>
    <button type="button" class="link-btn golf-picks-clear" data-action="golf-picks-clear">모두 비우기</button>`;
  const areaStatus = `${rows.length}곳`;

  // ── ② 라운딩 일정: 요약 카드 + [날짜·티타임 변경]
  // 고른 항공편이 현지에 내리는 날·시각(현지 시각): 그 날짜 칩에 비행기와 도착 시각을 단다
  // 귀국 편은 현지에서 떠나는 날·시각을 단다
  const fx0 = fl.chosen?.x;
  const fArr = fx0 ? [
    fx0.outArr && { k: 'out', d: arrDate(trip.dep, fx0.outDep, fx0.outArr), t: fx0.outArr },
    fx0.backDep && { k: 'back', d: trip.ret, t: fx0.backDep },
  ].filter(Boolean) : null;
  const roundBody = rounds.length ? `<ul class="pl-cards">${rounds.map((r) => `<li class="pl-card">
      <div class="pl-card-row">${photo(r.c.photo)}
        <span class="pl-card-body"><button type="button" class="pl-card-name pl-name-btn" data-action="golf-course" data-id="${esc(r.c.id)}" aria-label="${esc(courseTitle(r.c))} 상세 보기"><span class="golf-pick-letter">${letter(r.c)}</span>${esc(courseTitle(r.c))}</button>
          <span class="pl-card-meta">${icon('cal', 14)}<b>${mdw(r.date)}</b> ${icon('clock', 14)}<b>${r.tp.slot ? r.tp.slot.t : r.liveSlot ? r.liveSlot.t : '미정'}</b> ${icon('users', 14)}${P.pax}</span>
          <span class="pl-card-price">${r.unit ? `1인 ${won(r.unit)}` : '가격 ?'}</span></span>
      </div>
      <div class="pl-pick">${teePicker(r, sch.days, fArr, data?.fx)}</div>
    </li>`).join('')}</ul>` : '<p class="pl-mini">골프장을 넣어 주세요.</p>';
  const timed = rounds.filter((r) => r.tp.slot && !r.tp.auto).length;
  const roundStatus = rounds.length ? `${rounds.length}회` : '-';

  // ── ③ 항공권: 고른 편 요약 + [항공편 변경]
  const city = esc(airC?.air?.name || iata || '현지');
  // 한 줄: [출국 아이콘] 17:05 → 21:25 ZE0511 (+1 = 다음 날 도착)
  const leg = (kind, date, dep, arr, no) => { const ad = arrDate(date, dep, arr); return `<span class="fl-leg"><small class="fl-d">${mdw(date)}</small>${icon(kind, 15)}<b>${esc(dep)}</b>→<b>${esc(arr)}</b>${ad !== date ? '<sup class="fl-next">+1</sup>' : ''}<small>${esc(no)}</small></span>`; };
  const fLegs = (x) => leg('out', trip.dep, x.outDep, x.outArr, x.out) + leg('back', trip.ret, x.backDep, x.backArr, x.back);
  // 고른 항공편 상세: 구간별 날짜·시각(현지)·비행 시간, 항공사, 일정과의 여유, 같은 편 가격들
  const fDetail = (r) => {
    const x = r.x;
    const ret = trip.ret;
    const oD = arrDate(trip.dep, x.outDep, x.outArr), bD = arrDate(ret, x.backDep, x.backArr);
    const air = (no) => { const n = AIR_NAME[String(no || '').slice(0, 2)]; return n ? `${esc(no)} · ${esc(n)}` : esc(no || '편명 없음'); };
    const dur = (m) => (m ? `비행 ${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : '비행 시간 정보 없음');
    const seg = (kind, title, d1, t1, p1, d2, t2, p2, no, m) => `<li><p class="fl-d-h">${icon(kind, 15)}<b>${title}</b> <small>${air(no)}</small></p>
      <p class="fl-d-t"><span><b>${esc(t1)}</b><small>${mdw(d1)} ${p1}</small></span><i aria-hidden="true">→</i><span><b>${esc(t2)}</b><small>${mdw(d2)} ${p2}</small></span></p>
      <p class="fl-d-m">${dur(m)}</p></li>`;
    const ctx = pl.ctx || {};
    const arrive = dayDiff(oD, trip.dep) * 1440 + toMin(x.outArr);
    const depAbs = dayDiff(ret, trip.dep) * 1440 + toMin(x.backDep);
    const gap = (m) => `${m < 0 ? '−' : ''}${Math.floor(Math.abs(m) / 60)}시간${Math.abs(m) % 60 ? ` ${Math.abs(m) % 60}분` : ''}`;
    const fit = [];
    if (ctx.first) {
      const ready = arrive + ARRIVAL_MIN + (ctx.airToFirst ?? 0) + BEFORE_TEE; // 입국·짐 + 골프장까지 + 티타임 전 도착
      fit.push(`첫 라운딩 ${kd(ctx.first.date)} ${hmOf(ctx.first.tee)} 전 여유 <b>${gap(ctx.first.tee - ready)}</b><small>입국·짐 찾기 ${ARRIVAL_MIN}분${ctx.airToFirst != null ? ` + 공항→골프장 차 ${formatMin(ctx.airToFirst)}` : ''} + 티타임 ${BEFORE_TEE}분 전 도착 기준</small>`);
    }
    if (ctx.last) {
      const need = ctx.last.tee + ROUND_MIN + (ctx.lastToAir ?? 0) + AIRPORT_BEFORE;
      fit.push(`마지막 라운딩 뒤 출국까지 여유 <b>${gap(depAbs - need)}</b><small>라운딩·샤워 ${ROUND_MIN / 60}시간${ctx.lastToAir != null ? ` + 골프장→공항 차 ${formatMin(ctx.lastToAir)}` : ''} + 출발 ${AIRPORT_BEFORE / 60}시간 전 공항 도착 기준</small>`);
    }
    const same = fl.rows.filter((o) => flightSig(o.x) === flightSig(x)).map((o) => o.x.price);
    const lo = Math.min(...same), hi = Math.max(...same);
    return `<div class="fl-detail">
      <ul class="fl-d-legs">
        ${seg('out', '가는 편', trip.dep, x.outDep, '인천(ICN)', oD, x.outArr, `${city}(${esc(iata || '')})`, x.out, x.outMin)}
        ${seg('back', '오는 편', ret, x.backDep, `${city}(${esc(iata || '')})`, bD, x.backArr, '인천(ICN)', x.back, x.backMin)}
      </ul>
      <p class="fl-d-p"><span>1인 왕복</span><b>${won(x.price)}</b></p>
      <p class="fl-d-p"><span>${P.pax}명</span><b>${won(x.price * P.pax)}</b></p>
      ${same.length > 1 ? `<p class="pl-mini">같은 편 가격 ${same.length}개 · ${won(lo)}${hi > lo ? `~${won(hi)}` : ''} (판매처마다 다름, 가장 싼 값으로 계산)</p>` : ''}
      ${fit.length ? `<ul class="fl-d-fit">${fit.map((t) => `<li>${t}</li>`).join('')}</ul>` : ''}
      ${r.issues.map((t) => `<p class="fl-warn">⚠ ${esc(t)}</p>`).join('')}${r.warns.map((t) => `<p class="fl-note">${esc(t)}</p>`).join('')}
      <p class="pl-mini">시각은 각 공항 현지 시각이에요. 직항·경유 여부, 수하물, 좌석 조건은 네이버 항공권 조회 결과에 없어 예약 화면에서 확인해 주세요.</p>
      ${iata ? `<a class="btn-mini fl-d-go" href="${esc(flyLinks({ iata }, trip)[0][1])}" target="_blank" rel="noopener noreferrer">네이버 항공권에서 예약 ›</a>` : ''}
    </div>`;
  };
  const fRow = (r) => { const x = r.x; const on = fl.chosen && flightSig(x) === flightSig(fl.chosen.x); const open = on && P.fDet === flightSig(x); return `<li><button type="button" class="fl-row ${on ? 'is-on' : ''} ${r.issues.length ? 'has-issue' : ''}" data-action="golf-f-sel" data-v="${esc(flightSig(x))}" aria-pressed="${on}" aria-expanded="${open}" aria-label="${on ? (open ? '고른 항공편, 누르면 상세 접기' : '고른 항공편, 누르면 상세 보기') : '누르면 이 항공편 고르기'}"><span class="fl-legs">${fLegs(x)}</span>${r.issues.length ? `<span class="fl-warn">⚠ ${esc(r.issues[0])}</span>` : r.warns.length ? `<span class="fl-note">${esc(r.warns[0])}</span>` : ''}<b class="fl-price">${won(x.price)}</b>${on ? '<i class="fl-on" aria-hidden="true">✓</i>' : ''}</button>${open ? fDetail(r) : ''}</li>`; };
  const ch = fl.chosen;
  const altRows = P.cmpDates ? altTrips(state).map((t) => { const f = fareOf(iata, t, ''); const b = f?.state === 'ok' ? [...(f.list || [f.pick])].sort((a, c) => a.price - c.price)[0] : null; return { t, f, b }; }) : [];
  // 필터마다 5개만. 고른 편이 5개 밖이면 맨 위에 붙인다
  const top = fl.rows.slice(0, 5);
  if (ch && !top.some((r) => flightSig(r.x) === flightSig(ch.x))) top.unshift(ch);
  const flyBody = `
    <p class="pl-fly-sum">${icon('out', 15)}<b>${mdw(trip.dep)}</b> 출국 · ${icon('back', 15)}<b>${mdw(trip.ret)}</b> 귀국 <small>1인 왕복</small></p>
    <div class="pl-swipe" role="group" aria-label="항공권 정렬">${chip('plan-f-sort', '', '추천', !P.fSort)}${chip('plan-f-sort', 'price', '최저가', P.fSort === 'price')}${chip('plan-f-sort', 'fast', '짧은 비행', P.fSort === 'fast')}</div>
    <div class="pl-swipe" role="group" aria-label="항공사">${AIRLINES.map(([k, l]) => chip('golf-f-air', k, l, (fl.air || '') === k)).join('')}</div>
    ${fl.f?.state === 'loading' ? '<p class="pl-mini">항공권 조회 중…</p>'
      : top.length ? `<ul class="fl-list">${top.map(fRow).join('')}</ul>`
      : `<p class="pl-mini">항공권 없음${airC?.air?.fare ? ` · 예상 ${won(airC.air.fare)}` : ''}</p>`}
    ${P.cmpDates ? `<div class="pl-alt">${altRows.map(({ t, f, b }) => `<p><span>${mdw(t.dep)}–${mdw(t.ret)}</span> ${b ? `<b>${won(b.price)}</b>${ch ? `<small>${b.price < ch.x.price ? `−${won(ch.x.price - b.price)}` : `+${won(b.price - ch.x.price)}`}</small>` : ''} ${chip('plan-dates', `${t.dep},${t.ret}`, '바꾸기', false)}` : f?.state === 'loading' ? '…' : '없음'}</p>`).join('')}</div>`
      : '<button type="button" class="link-btn" data-action="plan-cmp-dates">± 하루 옮기면?</button>'}
    ${iata ? `<a class="tee-link" href="${esc(flyLinks({ iata }, trip)[0][1])}" target="_blank" rel="noopener noreferrer">네이버 항공권 ›</a>` : ''}`;
  const flyStatus = ch ? `${won(ch.x.price)}${ch.issues.length ? ' ⚠' : ''}` : fl.f?.state === 'loading' ? '조회 중' : '-';

  // ── ④ 숙소: 사진·이름·날짜 가격·평점·차 시간 + 이유
  const sorted = [...stays].sort((a, b) => (P.staySort === 'price' ? a.h.p - b.h.p : P.staySort === 'score' ? b.h.s - a.h.s : P.staySort === 'time' ? a.travel - b.travel : b.score - a.score));
  const ptNames = rows.map((r) => letter(r.c));
  const sOpen = Boolean(P.sOpen) || !stay;
  const stayCard = (s, pick) => { const h = s.h; const on = stay && stay.h.n === h.n; return `<li class="pl-stay ${on ? 'is-chosen' : ''}">
      <a class="pl-stay-a" href="${esc(stayUrl(h, pl.bivy, P.pax, pl.rooms))}" target="_blank" rel="noopener noreferrer">${photo(h.ph, `${h.n} 사진`)}
      <span class="pl-stay-body"><b>${esc(h.n)}</b>
        <small>${stayRating(h)}</small>
        <small class="pl-times">${s.cm.map((m, k) => `<span class="pl-t"><span class="golf-pick-letter">${esc(ptNames[k] || '')}</span>${formatMin(m)}</span>`).join('')}<span class="pl-t">${icon('out', 13)}${formatMin(s.air)}</span></small>
        <span class="pl-card-price">${h.p ? `1박 ${h.live ? '약 ' : ''}${won(h.p)}<small class="pl-night-tot"> · ${pl.nightsN}박${pl.rooms > 1 ? ` ${pl.rooms}실` : ''} ${won(h.p * pl.nightsN * pl.rooms)}</small>` : '<span class="pl-unk">가격 확인 필요</span>'}</span>${stayDeal(h)}
        ${s.why.length ? `<span class="pl-why">${s.why.map((w) => `<em>${esc(w)}</em>`).join('')}</span>` : ''}</span></a>
      ${pick ? `<button type="button" class="golf-stay-pick" data-action="golf-stay-pick" data-v="${esc(h.n)}" aria-pressed="${Boolean(pl.staySel && on)}">${pl.staySel && on ? '✓ 고름' : on ? '자동 선택됨 · 이 숙소로' : '이 숙소로'}</button>` : ''}
    </li>`; };
  const stayBody0 = pl.sr.state === 'loading' ? '<p class="pl-note">골프장까지 차 시간 계산 중…</p>'
    : pl.sr.state !== 'ok' ? `<p class="pl-note">${pl.sr.state === 'empty' ? '골프장 근처 숙소 자료가 아직 없어요.' : pl.sr.state === 'none' ? '골프장을 먼저 넣어 주세요.' : '숙소를 못 불러왔어요.'}</p>`
    : `${stay && !P.sOpen ? `<ul class="pl-stays">${stayCard(stays.find((s) => s.h.n === stay.h.n), false)}</ul>` : ''}
      <button type="button" class="pl-edit ${sOpen ? 'is-on' : ''}" data-action="plan-s-open" aria-expanded="${sOpen}">${P.sOpen ? '닫기' : stay ? `다른 숙소 ${stays.length}곳` : '숙소 고르기'}</button>
      ${sOpen ? `<div class="pl-edit-body">
        <div class="pl-swipe" role="group" aria-label="숙소 정렬">${chip('plan-stay-sort', '', '추천', !P.staySort)}${chip('plan-stay-sort', 'time', '골프장 가까운', P.staySort === 'time')}${chip('plan-stay-sort', 'price', '최저가', P.staySort === 'price')}${chip('plan-stay-sort', 'score', '평점', P.staySort === 'score')}</div>
        <ul class="pl-stays">${sorted.map((s) => stayCard(s, true)).join('')}</ul>
      </div>` : ''}
      <details class="pl-more"><summary>ⓘ 고른 기준</summary><p>골프장까지 실제 차 시간이 짧은 숙소(라운딩 횟수만큼 가중).${pl.sr.live ? ` 가격은 트리바고에서 부킹닷컴·아고다·Trip.com 등 여러 사이트 값을 서로 비교한 최저가예요(하루 3번 갱신, ${esc(mdw(pl.sr.live.checkin))}~${esc(mdw(pl.sr.live.checkout))} ${pl.sr.live.nights}박·어른 2명·방 1개 기준 1박 값 × ${pl.nightsN}박). 다른 사이트보다 절반 넘게 싼 값은 잘못된 값일 수 있어 뺐어요. 숙소를 누르면 고른 날짜·인원으로 사이트별 가격이 다시 열려요.` : ` 가격은 ${esc(pl.sr.checkin ? mdw(pl.sr.checkin) : '')} 1박 조회값이에요.`} ${P.pax}명 ${pl.rooms}실 · 빈방은 예약 화면에서 확인.</p></details>`;
  // 숙박 계산 상자: 기본은 항공 시간으로 비박할 밤을 자동으로 빼고, 밤마다 "숙소에서 쉬기"를 눌러 바로 더할 수 있게
  // 2026-12-14 운영자: "숙박에 기본은 항공일정을 자동 계산하되 쉬고 싶을때 추가도 편하게 가능하도록 숙박을 조정"
  const nightPer = stay?.h.p ? Math.round((stay.h.p * pl.rooms) / P.pax) : 0;
  const addable = pl.bivy.notes.filter((n) => !n.rest);
  const added = pl.bivy.notes.filter((n) => n.rest);
  const nextAdd = addable.find((n) => n.k === 'in') || addable[0];
  // 밤마다 한 칸: 채운 칸 = 숙박, 점선 칸 = 항공일정으로 비박(✈). 글은 줄이고 그림으로 보여 준다(2026-12-15 운영자 "글자가 너무 많아")
  const nightCells = [];
  for (let d = trip.dep; d < trip.out; d = nextDay(d)) {
    const on = d >= pl.bivy.inD && d < pl.bivy.outD;
    const n = pl.bivy.notes.find((x) => x.d === d);
    nightCells.push(`<li class="pl-night ${on ? 'is-on' : ''}" title="${mdw(d)} 밤 ${on ? '숙박' : '비박'}">${icon(on ? 'bed' : n?.k === 'out' ? 'back' : 'out', 12)}<small>${Number(d.slice(8))}</small></li>`);
  }
  const bivyNote = `<div class="pl-nights">
      <span class="pl-step" role="group" aria-label="숙박 박 수">
        <button type="button" class="pl-step-b" data-action="plan-add-night" data-v="-1" ${added.length ? '' : 'disabled'} aria-label="1박 빼기">−</button>
        <b>${pl.nightsN}박</b>
        <button type="button" class="pl-step-b" data-action="plan-add-night" data-v="1" ${nextAdd ? '' : 'disabled'} aria-label="1박 더하기${nextAdd ? (nextAdd.k === 'in' ? '(새벽 도착 밤)' : '(새벽 출발 전 밤)') : ''}${nextAdd && nightPer ? `, 1인 ${won(nightPer)} 더` : ''}">+</button>
      </span>
      <ol class="pl-night-row" aria-label="밤별 숙박">${nightCells.join('')}</ol>
      ${pl.stayPer ? `<span class="pl-nights-p">1인 <b>${won(pl.stayPer)}</b></span>` : ''}
    </div>`;
  const stayBody = bivyNote + stayBody0;
  const stayStatus = stay ? `${esc(stay.h.n)}` : pl.sr.state === 'loading' ? '계산 중' : '-';

  // ── ⑤ 비용·예약
  const items = [
    ...rounds.map((r) => {
      const tt = r.tp.tt;
      const url = r.unitSrc === 'official' && tt ? (tt.dateParam ? `${tt.url}?${tt.dateParam}=${r.date}&hour=all` : tt.url) : r.unitSrc === 'live' ? `${r.c.url}&checkInDate=${r.date}` : r.best ? (r.best.src === 'mt' ? `${r.best.url}&checkInDate=${r.date}` : r.best.url) : datedUrl(r.c, r.date);
      return { key: `r:${r.key}`, title: courseTitle(r.c), sub: `${kd(r.date)}${r.tp.slot ? ` ${r.tp.slot.t}` : r.liveSlot ? ` ${r.liveSlot.t}` : r.band ? ` ${r.band.band}` : ''} · ${P.pax}명`, price: r.unit ? `1인 ${won(r.unit)}` : '가격 확인 필요', who: r.unitSrc === 'official' ? '골프장 공식 예약' : r.unitSrc === 'live' ? '몽키트래블' : r.best ? r.best.name : '몽키트래블', pay: r.unitSrc === 'official' ? `${tt.cur} 결제 · 캐디·카트 현장 결제` : r.unitSrc === 'live' ? `원화 결제${(r.liveSlot || r.live.slots[0])?.inc ? ` · 포함: ${(r.liveSlot || r.live.slots[0]).inc}` : ''}` : r.best && r.best.cur !== 'KRW' ? `${r.best.cur} 결제${r.best.inc ? ` · 포함: ${r.best.inc}` : ''}` : `원화 결제${r.best?.inc ? ` · 포함: ${r.best.inc}` : ''}`, cancel: r.unitSrc === 'official' ? tt.cancel || '확인 필요' : '상품 취소 규정 확인', url };
    }),
    stay && pl.nightsN ? { key: 'stay', title: stay.h.n, sub: `${kd(pl.bivy.inD)}~${kd(pl.bivy.outD)} · ${pl.nightsN}박 ${pl.rooms}실${pl.bivy.on ? ' · 항공일정으로 비박처리' : ''}${stay.h.p ? ` · 1박 ${won(stay.h.p)}` : ''}`, price: pl.stayAll ? `약 ${won(pl.stayAll)}` : '가격 확인 필요', who: stay.h.live ? `트리바고 가격 비교(${stay.h.live.deals[0].v} 최저)` : stay.h.src === 'g' ? '숙소 직접 예약(구글 지도)' : '부킹닷컴', pay: '결제 방식·무료 취소는 예약 화면에서', cancel: '객실마다 다름', url: stayUrl(stay.h, pl.bivy, P.pax, pl.rooms) } : null,
    iata ? { key: 'flight', title: '왕복 항공권', sub: `${kd(trip.dep)} 출국 · ${kd(trip.ret)} 귀국`, price: `1인 ${won(pl.fare)}`, who: '네이버 항공권(판매처별)', pay: '판매처 화면에서', cancel: '운임 규정 확인', url: flyLinks({ iata }, trip)[0][1] } : null,
  ].filter(Boolean);
  const done = items.filter((it) => P.book[it.key]?.done).length;
  const paid = items.reduce((s, it) => s + (Number(P.book[it.key]?.paid) || 0), 0);
  const costBody = `
    <div class="pl-cost">
      <p class="pl-cost-cap"><small>1인 기준</small></p>
      <p><span>골프 ${rounds.length}회</span>${rounds.some((r) => !r.unit) ? `<b class="pl-unk">${pl.golf ? `${won(pl.golf)} + 일부 모름` : '모름'}</b>` : `<b>${won(pl.golf)}</b>`}</p>
      <p><span>왕복 항공권</span>${pl.fare ? `<b>${ch ? '' : '약 '}${won(pl.fare)}</b>` : '<b class="pl-unk">조회 중</b>'}</p>
      <p><span>숙박 ${pl.nightsN}박${pl.bivy.on ? ` <em class="pl-bivy">항공일정으로 비박처리</em>` : ''}${stay && pl.rooms ? ` <small>(${stay.h.p ? `1박 ${won(stay.h.p)} × ${pl.nightsN}박 × ` : ''}방 ${pl.rooms}개 ÷ ${P.pax}명)</small>` : ''}</span>${stay && pl.stayPer ? `<b>약 ${won(pl.stayPer)}</b>` : `<b class="pl-unk">${stay ? '가격 확인 필요' : '미정'}</b>`}</p>
      <p class="pl-local-row"><span>현지 이동비 <small>(${pl.localSrc === 'taxi' ? `택시 ${pl.taxi.taxis}대 추정` : '일행 전체'} ÷ ${P.pax}명)</small></span><label class="pl-local"><input type="number" inputmode="numeric" min="0" step="1000" placeholder="${pl.taxi ? `택시 약 ${Number(pl.taxi.all).toLocaleString('ko-KR')}` : '✎ 예상 금액'}" data-field="plan-local" value="${pl.localSrc === 'user' ? pl.localAll : ''}" aria-label="현지 이동비(일행 전체, 원). 비워 두면 택시 요금 추정값">${pl.localAll ? `<small>1인 ${pl.localSrc === 'taxi' ? '약 ' : ''}${won(pl.localPer)}</small>` : ''}</label></p>
      ${taxiBox(pl)}
      ${extraBox(P)}
      <p class="pl-cost-sum"><span>1인 예상${pl.fare ? '' : ' <small>(항공권 빼고)</small>'}</span><b>${won(pl.per)}</b></p>
      <p class="pl-cost-all"><span>${P.pax}명 예상</span><b>${won(pl.per * P.pax)}</b></p>
      <p class="pl-mini">${pl.unknown.map(esc).join('·')} 제외</p>
    </div>
    <div class="chips pl-modes" role="group" aria-label="자동 선택 기준">${MODES.map(([k, l]) => chip('plan-mode', k, l, P.mode === k)).join('')}</div>
    <h4 class="pl-h4">예약 ${done}/${items.length}</h4>
    <ul class="pl-book">${items.map((it) => { const b = P.book[it.key] || {}; return `<li class="${b.done ? 'is-done' : ''}">
      <p class="pl-book-head"><b>${esc(it.title)}</b><span class="pl-book-state">${b.done ? '✓ 예약 완료' : '미예약'}</span></p>
      <p class="pl-book-sub">${esc(it.sub)} · ${esc(it.price)}</p>
      <p class="pl-book-ctl"><a class="btn-mini" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">예약하기 ›</a><button type="button" class="btn-mini" data-action="plan-book" data-v="${esc(it.key)}" aria-pressed="${Boolean(b.done)}">${b.done ? '완료 취소' : '완료 표시'}</button></p>
      <details class="pl-more"><summary>ⓘ</summary><p>${esc(it.who)} · ${esc(it.pay)} · 취소: ${esc(it.cancel)}</p></details>
      ${b.done ? `<p class="pl-book-in"><label>예약번호 <input type="text" maxlength="40" data-field="plan-book-no" data-id="${esc(it.key)}" value="${esc(b.no || '')}"></label><label>실제 결제(원) <input type="number" inputmode="numeric" min="0" data-field="plan-book-paid" data-id="${esc(it.key)}" value="${b.paid ?? ''}"></label></p>` : ''}
    </li>`; }).join('')}</ul>
    ${paid ? `<p class="pl-note">입력한 실제 결제 합계 ${won(paid)}</p>` : ''}`;

  // ── ⑥ 최종 일정: 날짜별 시간표 + 그날 경로 지도
  const route = pl.route;
  const drive = (m) => (m == null ? '' : ` · 차 ${formatMin(m)}`);
  const days = new Map();
  // book: undefined = 예약과 상관없는 줄, true/false = 예약 완료/미완료
  const add = (date, t, text, book) => {
    while (t < 0) { date = nextDay(date, -1); t += 1440; }
    while (t >= 1440) { date = nextDay(date); t -= 1440; }
    if (!days.has(date)) days.set(date, []);
    days.get(date).push({ t, text, book });
  };
  const fc = ch?.x;
  const fDone = Boolean(P.book.flight?.done);
  const stayName = stay ? esc(stay.h.n) : '숙소 미정';
  if (fc) {
    add(trip.dep, toMin(fc.outDep), `${fc.outDep} 인천 출발 ${esc(fc.out)}`, fDone);
    const ad = arrDate(trip.dep, fc.outDep, fc.outArr);
    add(ad, toMin(fc.outArr), `${fc.outArr} ${city} 도착`);
    add(ad, toMin(fc.outArr) + ARRIVAL_MIN, `→ ${stayName} ${pl.bivy.notes.some((n) => n.k === 'in' && !n.rest) ? '짐 맡기기 · <em class="pl-bivy">항공일정으로 비박처리</em>' : '체크인'}${drive(legMin(route, pl.at.air0, pl.at.stay0))}`, stay ? Boolean(P.book.stay?.done) : undefined);
  } else add(trip.dep, 0, '출국 · 항공편 미정');
  for (const r of rounds) {
    const ok = Boolean(P.book[`r:${r.key}`]?.done);
    if (r.tee != null) {
      if (r.drive != null) add(r.date, r.tee - BEFORE_TEE - r.drive, `${hmOf(r.tee - BEFORE_TEE - r.drive)} 숙소 출발${drive(r.drive)}`);
      add(r.date, r.tee, `${hmOf(r.tee)} ${esc(courseTitle(r.c))} 티오프 → ${hmOf(r.tee + ROUND_MIN)}쯤 끝`, ok);
    } else add(r.date, 480, `${esc(courseTitle(r.c))} 라운딩 · 시간 미정`, ok);
  }
  if (fc) {
    if (pl.bivy.notes.some((n) => n.k === 'out' && !n.rest)) add(pl.bivy.outD, 720, `${stayName} 체크아웃 · <em class="pl-bivy">항공일정으로 비박처리</em>`, stay ? Boolean(P.book.stay?.done) : undefined);
    add(trip.ret, toMin(fc.backDep) - AIRPORT_BEFORE, `${hmOf(toMin(fc.backDep) - AIRPORT_BEFORE)}까지 공항${pl.ctx.lastToAir != null && rounds.at(-1)?.date === trip.ret ? drive(pl.ctx.lastToAir) : ''}`);
    add(trip.ret, toMin(fc.backDep), `${fc.backDep} ${city} 출발 ${esc(fc.back)}`, fDone);
    add(arrDate(trip.ret, fc.backDep, fc.backArr), toMin(fc.backArr), `${fc.backArr} 인천 도착`);
  }
  const dayList = [...days.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const mapDay = dayList.some(([d]) => d === P.mapDay) ? P.mapDay : dayList.find(([d]) => rounds.some((r) => r.date === d))?.[0] || dayList[0]?.[0];
  // 그날 경로: 현지 도착일 공항→숙소 / 라운딩 날 숙소→골프장→숙소(마지막 날은 →공항) / 귀국일 숙소→공항
  // 도착일은 출국일이 아니라 비행기가 현지에 내리는 날(저녁 출발·다음 날 새벽 도착이면 다음 날) — 2026-12-06 운영자 "도착도 안했는데 숙소로 이동 경로가 나왔고 … 경로 오류라고 떠"
  const arrDay = fc ? arrDate(trip.dep, fc.outDep, fc.outArr) : trip.dep;
  // 공항 가는 날: 새벽 출발이면 전날 밤(예: 02:00 출발 → 전날 23:00까지 공항)
  const toAirDay = fc && toMin(fc.backDep) != null && toMin(fc.backDep) - AIRPORT_BEFORE < 0 ? nextDay(trip.ret, -1) : trip.ret;
  const okPt = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
  const S = stay && okPt(stay.h) ? { lat: stay.h.lat, lng: stay.h.lng } : null;
  const dayPts = [];
  const dRounds = rounds.filter((r) => r.date === mapDay);
  const dPlaced = dRounds.filter((r) => okPt(r.c)); // 위치를 모르는 상품(패키지 등)은 경로에서 뺀다
  if (mapDay === arrDay && airPt && S) dayPts.push(airPt, S);
  if (dPlaced.length) { if (S && dayPts.at(-1) !== S) dayPts.push(S); for (const r of dPlaced) dayPts.push({ lat: r.c.lat, lng: r.c.lng }); if (mapDay === toAirDay && airPt) dayPts.push(airPt); else if (S) dayPts.push(S); }
  else if (mapDay === toAirDay && airPt && S) { if (dayPts.at(-1) !== S) dayPts.push(S); dayPts.push(airPt); }
  const noPlace = dRounds.length - dPlaced.length;
  const dr = dayPts.length >= 2 ? routeOf(dayPts) : null;
  const dayMap = mapDiv('day-map', {
    points: [...(airPt && dayPts.includes(airPt) ? [{ ...airPt, kind: 'air', label: airPt.label }] : []), ...dPlaced.map((r) => ({ lat: r.c.lat, lng: r.c.lng, kind: 'course', short: letter(r.c), label: courseTitle(r.c) }))],
    hotels: stay && dayPts.includes(S) ? [stay.h] : [],
    line: dr?.state === 'ok' ? dr.line : null,
  }, `${kd(mapDay || trip.dep)} 이동 경로 지도`);
  const itinBody = `
    <div class="chips chips-wrap pl-daychips" role="group" aria-label="지도에 볼 날짜">${dayList.map(([d]) => chip('plan-map-day', d, mdw(d), d === mapDay)).join('')}</div>
    ${dayPts.length >= 2 ? `${dayMap}<p class="pl-note">${dr?.state === 'ok' ? `${kd(mapDay)} 이동 약 ${dr.km}km · ${formatMin(dr.min)}` : dr?.state === 'loading' ? '경로 계산 중…' : '경로 확인 필요'}${noPlace ? ` · 위치를 모르는 골프장 ${noPlace}곳은 지도에서 뺐어요` : ''}</p>` : `<p class="pl-note">${noPlace ? '이날 골프장 위치를 몰라 경로를 그리지 못했어요.' : mapDay === trip.dep && arrDay !== trip.dep ? '이날은 출국만 해요(현지 도착은 다음 날).' : '이날은 차로 이동할 일정이 없어요.'}</p>`}
    <ol class="pl-itin">${dayList.map(([d, list]) => `<li class="${d === mapDay ? 'is-on' : ''}"><b>${kd(d)}</b><ul>${list.sort((a, b) => a.t - b.t).map((x) => `<li class="${x.book ? 'is-sure' : ''}"><span>${x.text}</span>${x.book === undefined ? '' : `<em class="pl-bk ${x.book ? 'is-done' : ''}">${x.book ? '예약완료' : '예약미완료'}</em>`}</li>`).join('')}</ul></li>`).join('')}</ol>
    <button type="button" class="btn-mini pl-share-btn" data-action="plan-share">${icon('share', 16)} 일정 공유하기</button>`;
  // 공유할 글(카톡 등): 날짜별 일정 + 항공·숙소·비용
  const plain = (t) => String(t).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  shareText = [
    `⛳ ${country} 골프 ${mdw(trip.dep)}~${mdw(trip.ret)} (${trip.nights}박${trip.days}일 · ${P.pax}명)`,
    ...dayList.map(([d, list]) => `\n[${kd(d)}]\n${list.sort((a, b) => a.t - b.t).map((x) => `· ${plain(x.text)}${x.book === undefined ? '' : x.book ? ' [예약완료]' : ' [예약미완료]'}`).join('\n')}`),
    '',
    ch ? `✈ 항공 ${ch.x.out}/${ch.x.back} 1인 ${won(ch.x.price)}` : '',
    stay ? `🏨 숙소 ${stay.h.n} ${mdw(pl.bivy.inD)}~${mdw(pl.bivy.outD)} ${pl.nightsN}박${pl.stayAll ? ` 약 ${won(pl.stayAll)}` : ''}${pl.bivy.on ? ' (항공일정으로 비박처리)' : ''}` : '',
    `💰 1인 예상 ${won(pl.per)} (${P.pax}명 ${won(pl.per * P.pax)})`,
    '',
    '놀픽 골픽에서 만든 일정',
  ].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');

  // ── ⑦ 저장한 계획
  const savedBody = saved.length ? `<ul class="pl-saved-list">${saved.map((s) => `<li class="${s.id === g.lastSaved ? 'is-new' : ''}">
      <span class="pl-saved-main"><b>${esc(s.name)}</b>${s.id === g.lastSaved ? '<em class="pl-new">방금 저장</em>' : ''}<small>${esc(s.sub || '')}</small>${s.at ? `<small class="pl-dim">${esc(s.at.slice(5, 10).replace('-', '/'))} 저장</small>` : ''}</span>
      <span class="pl-saved-ctl"><button type="button" class="btn-mini" data-action="plan-load" data-v="${esc(s.id)}">불러오기</button><button type="button" class="link-btn pl-del" data-action="plan-del" data-v="${esc(s.id)}" aria-label="${esc(s.name)} 지우기">지우기</button></span>
    </li>`).join('')}</ul>` : '<p class="pl-mini">아래 [저장]을 누르면 여기에 쌓여요(최대 10개). 이 폰에만 저장돼요.</p>';

  const openDefault = true; // 골프장·라운딩·항공권·숙소는 처음부터 펼친다
  return `${head}
    <div class="pl-list">
      ${sec(P, 'area', '골프장', areaStatus, areaBody, openDefault)}
      ${sec(P, 'round', '라운딩', roundStatus, roundBody, openDefault)}
      ${sec(P, 'fly', '항공권', flyStatus, flyBody, openDefault)}
      ${sec(P, 'stay', '숙소', stayStatus, stayBody, openDefault)}
      ${sec(P, 'cost', '비용·예약', `${done}/${items.length} 예약`, costBody)}
      ${sec(P, 'itin', '일정표', `${dayList.length}일`, itinBody)}
      ${sec(P, 'saved', '저장한 계획', `${saved.length}개`, savedBody, Boolean(g.lastSaved))}
    </div>
    <div class="pl-bottom"><span class="pl-bot-sum"><span class="pl-bot-l">1인 예상${pl.fare ? '' : ' (항공 빼고)'} <b>${won(pl.per)}</b></span><small>${P.pax}명 ${won(pl.per * P.pax)}</small></span>
      <span class="pl-bot-btns"><button type="button" class="pl-bot-btn" data-action="plan-save" aria-label="계획 저장">${icon('heart', 18)}<i>저장</i></button><button type="button" class="pl-bot-btn" data-action="plan-share" aria-label="일정 공유">${icon('share', 18)}<i>공유</i></button></span></div>`;
}

/** 절감 비교용: 직접 고른 값은 그대로, 나머지를 다른 기준으로(값만) */
/** 저장할 계획 한 벌 */
export function snapshotPlan(state, data) {
  const g = state.ui.golf;
  const pl = computePlan(state, data);
  return {
    id: `p${Date.now().toString(36)}`,
    name: `${pl.airC?.country || '해외'} 골프 ${mdw(pl.trip.dep)}`,
    sub: `${pl.P.pax}명 · ${pl.trip.nights}박 · 라운딩 ${pl.rounds.length}회 · 1인 ${won(pl.per)}`,
    at: new Date().toISOString(),
    picks: [...(g.picks || [])], pickN: { ...(g.pickN || {}) }, abDep: pl.trip.dep, abRet: pl.trip.ret,
    plan: JSON.parse(JSON.stringify({ ...pl.P, open: {}, edit: '' })),
  };
}
