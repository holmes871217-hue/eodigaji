// 해외 골프 찜 탭 = 여행 계획 화면
//  ① 골프 일정(골프장별 날짜·티타임) ② 숙소(추천 5곳, 정렬) ③ 항공권(출국·귀국 날짜, 일정 충돌 확인)
//  ④ 예약 관리(각 예약 사이트로 연결, 사용자가 직접 완료 표시) ⑤ 일정표·지도 → 맨 아래 1인/전체 예상 비용
// 결제는 앱 안에서 하지 않는다. 확인 안 된 값은 만들지 않고 "확인 필요"로 둔다.
import { esc } from './util.js';
import { won, fareOf } from '../core/golf.js';
import { formatMin } from '../core/geo.js';
import { staysFor, airportPoint } from '../core/stays.js';
import { teeTimesOf, slotOf } from '../core/teetimes.js';
import { routeOf, legMin } from '../core/route.js';
import { abroadTrip, pickPlan, mdw, flightSig, courseTitle, AIRLINES, hourOf, nextDay, arrDate, flyLinks, LETTERS } from './golf.js';

const ROUND_MIN = 300; // 18홀 라운딩 + 식사·샤워 예상(5시간)
const BEFORE_TEE = 40; // 티타임 전 골프장 도착 여유
const AIRPORT_BEFORE = 180; // 국제선 출발 3시간 전 공항 도착
const ARRIVAL_MIN = 90; // 입국 심사·짐 찾기
const MODES = [['value', '가성비'], ['cheap', '최저가'], ['easy', '편의성']];
const toMin = (hm) => { const [h, m] = String(hm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
const hmOf = (min) => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const dayDiff = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 864e5);

/** 찜 탭 여행 계획 값(앱을 닫아도 남는다: store.js 가 저장) */
export function planOf(state) {
  const g = state.ui.golf;
  g.plan ||= {};
  const P = g.plan;
  P.tt ||= {}; P.when ||= {}; P.book ||= {}; P.open ||= {};
  if (!MODES.some(([k]) => k === P.mode)) P.mode = 'value';
  if (!(P.pax >= 1 && P.pax <= 8)) P.pax = 2;
  return P;
}

/** 라운딩 목록: 골프장마다 횟수만큼, 날짜는 자동 배분(사용자가 바꾼 날짜가 있으면 그 날) */
function schedule(state, rows, trip) {
  const P = planOf(state);
  const days = [];
  for (let d = trip.round; d <= trip.last; d = nextDay(d)) days.push(d);
  const out = [];
  let i = 0;
  for (const { c, n } of rows) {
    for (let k = 0; k < n; k++, i++) {
      const key = `${c.id}#${k}`;
      const auto = days[i % days.length];
      const date = days.includes(P.when[key]) ? P.when[key] : auto;
      out.push({ c, k, key, date });
    }
  }
  return { days, rounds: out };
}

/** 공식 티타임: 그날 열린 시간, 고른 시간(없으면 모드에 맞춘 추천), 1인 비용(원) */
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
    else if (mode === 'easy') slot = usable.reduce((a, b) => (Math.abs(toMin(b.t) - 510) < Math.abs(toMin(a.t) - 510) ? b : a)); // 8시 반쯤
    else { const morning = usable.filter((x) => toMin(x.t) >= 420 && toMin(x.t) <= 630); slot = low(morning.length ? morning : usable); } // 가성비: 7시~10시 반 중 가장 싼 시간
  }
  const per = slot ? slot.visitor + (slot.caddieIn ? 0 : tt.caddie || 0) : null;
  return { ...base, slots, slot, auto, per, perKrw: per != null ? krw(per) : null, status: 'ok' };
}

/** 숙소: 추천순(기획 가중치) · 최저가순 · 평점순 */
function rankStays(list, roundsByPoint, withAir) {
  if (!list?.length) return [];
  const rows = list.map(({ h, mins }) => {
    const air = withAir ? mins[0] : null;
    const cm = withAir ? mins.slice(1) : mins;
    const w = roundsByPoint.reduce((s, x) => s + x, 0) || 1;
    const travel = cm.reduce((s, m, i) => s + m * (roundsByPoint[i] || 0), 0) / w;
    const far = Math.max(...cm);
    const trust = (h.s || 0) * ((h.c || 0) / ((h.c || 0) + 50)); // 리뷰가 적으면 평점을 덜 믿는다
    return { h, mins, air, travel, far, trust };
  });
  const span = (k) => { const v = rows.map((r) => r[k]).filter((x) => x != null); const lo = Math.min(...v), hi = Math.max(...v); return (x) => (x == null || hi === lo ? 0.5 : (x - lo) / (hi - lo)); };
  const nT = span('travel'), nF = span('far'), nTr = span('trust'), nA = span('air');
  const nP = (() => { const v = rows.map((r) => r.h.p); const lo = Math.min(...v), hi = Math.max(...v); return (x) => (hi === lo ? 0.5 : (x - lo) / (hi - lo)); })();
  for (const r of rows) {
    // 라운딩 이동시간 30% · 가장 먼 골프장 20% · 가격 20% · 평점·리뷰 신뢰도 20% · 공항 10%(공항을 안 따지면 나머지로 나눔)
    const s = 0.3 * (1 - nT(r.travel)) + 0.2 * (1 - nF(r.far)) + 0.2 * (1 - nP(r.h.p)) + 0.2 * nTr(r.trust) + (r.air != null ? 0.1 * (1 - nA(r.air)) : 0);
    r.score = r.air != null ? s : s / 0.9;
  }
  return rows;
}

/** 항공편 평가: 일정 충돌(못 탐) · 주의(빠듯함) */
function flightCheck(x, trip, ctx) {
  const issues = [], warns = [];
  const arrD = arrDate(trip.dep, x.outDep, x.outArr);
  const arrive = dayDiff(arrD, trip.dep) * 1440 + toMin(x.outArr);
  if (ctx.first) {
    const need = arrive + ARRIVAL_MIN + (ctx.airToFirst ?? 0) + BEFORE_TEE;
    if (ctx.first.tee != null && need > ctx.first.tee) issues.push(`도착(${mdw(arrD)} ${x.outArr}) 뒤 첫 라운딩 ${hmOf(ctx.first.tee)}까지 시간이 모자라요`);
    else if (ctx.first.tee != null && ctx.first.tee - arrive < 6 * 60) warns.push(`도착하고 첫 라운딩까지 ${Math.floor((ctx.first.tee - arrive) / 60)}시간뿐이에요`);
  }
  const depAbs = dayDiff(trip.ret, trip.dep) * 1440 + toMin(x.backDep);
  if (ctx.last?.tee != null) {
    const need = ctx.last.tee + ROUND_MIN + (ctx.lastToAir ?? 0) + AIRPORT_BEFORE;
    if (depAbs < need) issues.push(`마지막 라운딩(${mdw(ctx.last.date)} ${hmOf(ctx.last.tee % 1440)}) 끝나고 공항까지 시간이 모자라요`);
  }
  if (toMin(x.outArr) != null && (toMin(x.outArr) >= 23 * 60 || toMin(x.outArr) < 5 * 60)) warns.push('밤늦게 도착');
  return { issues, warns, dur: (x.outMin || 0) + (x.backMin || 0) };
}

/** 항공권 목록: 거르기(항공사) · 정렬(추천·최저가·빠른 편) · 모드별 자동 선택 */
function flightsOf(state, iata, trip, ctx, mode) {
  const P = planOf(state);
  const air = AIRLINES.some(([k]) => k === P.fAir) ? P.fAir || '' : '';
  const f = fareOf(iata, trip, air);
  const all = f?.state === 'ok' ? (f.list?.length ? f.list : [f.pick]) : [];
  const rows = all.filter((x) => !air || String(x.out).startsWith(air)).map((x) => ({ x, ...flightCheck(x, trip, ctx) }));
  const ok = rows.filter((r) => !r.issues.length);
  const pool = ok.length ? ok : rows;
  const val = (r) => r.x.price + 30000 * r.warns.length;
  const ease = (r) => r.warns.length * 100000 + r.dur * 300 + r.x.price * 0.3;
  const best = (fn) => pool.reduce((a, b) => (fn(b) < fn(a) ? b : a), pool[0]);
  const autoPick = !pool.length ? null : mode === 'cheap' ? best((r) => r.x.price) : mode === 'easy' ? best(ease) : best(val);
  const sorted = [...rows].sort((a, b) => (a.issues.length > 0) - (b.issues.length > 0)
    || (P.fSort === 'price' ? a.x.price - b.x.price : P.fSort === 'fast' ? a.dur - b.dur || a.x.price - b.x.price : val(a) - val(b)));
  const sel = rows.find((r) => flightSig(r.x) === P.fSel) || null;
  return { f, air, rows: sorted, chosen: sel || autoPick, auto: !sel && Boolean(autoPick), cheapest: pool.length ? best((r) => r.x.price) : null };
}

/** 계획 전체 계산(화면·절감 비교·저장에 같이 씀) */
export function computePlan(state, data, modeOverride, { lite = false } = {}) {
  const P = planOf(state);
  const mode = modeOverride || P.mode;
  const { trip, rows } = pickPlan(state, data);
  const sch = schedule(state, rows, trip);
  // 같은 날 두 번이면 두 번째는 앞 라운딩 끝난 뒤 시간만
  const byDay = new Map();
  const rounds = sch.rounds.map((r) => ({ ...r }));
  for (const r of [...rounds].sort((a, b) => a.date.localeCompare(b.date))) {
    const prev = byDay.get(r.date);
    const tp = teeOf(state, data, r, mode, prev?.tee != null ? prev.tee + ROUND_MIN + 60 : null);
    r.tp = tp;
    r.tee = tp.slot ? toMin(tp.slot.t) : null;
    r.unit = tp.perKrw || r.c.price || 0;
    r.unitSrc = tp.perKrw ? 'official' : r.c.price ? 'monkey' : 'none';
    if (r.tee != null) byDay.set(r.date, r);
  }
  rounds.sort((a, b) => a.date.localeCompare(b.date) || (a.tee ?? 9999) - (b.tee ?? 9999));
  // 공항: 라운딩이 가장 많은 골프장 공항
  const byAir = new Map();
  for (const r of rounds) if (r.c.air?.iata) byAir.set(r.c.air.iata, (byAir.get(r.c.air.iata) || 0) + 1);
  const iata = [...byAir.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const airC = rounds.find((r) => r.c.air?.iata === iata)?.c || rows[0]?.c;
  // 숙소
  const uniq = rows.map((r) => r.c);
  const places = uniq.map((c, i) => ({ lat: c.lat, lng: c.lng, label: courseTitle(c), short: LETTERS[i] }));
  const withAir = uniq.length === 1;
  const sr = staysFor(iata, places, undefined, { withAir });
  const roundsByPoint = uniq.map((c) => rounds.filter((r) => r.c.id === c.id).length);
  const stays = sr.state === 'ok' ? rankStays(sr.list, roundsByPoint, withAir) : [];
  const stayAuto = !stays.length ? null : mode === 'cheap' ? stays.reduce((a, b) => (b.h.p < a.h.p ? b : a)) : mode === 'easy' ? stays.reduce((a, b) => (b.far + b.travel < a.far + a.travel ? b : a)) : stays.reduce((a, b) => (b.score > a.score ? b : a));
  const staySel = stays.find((s) => s.h.n === P.stay) || null;
  const stay = staySel || stayAuto;
  const nightsN = Math.max(1, dayDiff(trip.out, trip.dep));
  const rooms = Math.ceil(P.pax / 2);
  const stayAll = stay ? stay.h.p * nightsN * rooms : 0;
  const stayPer = stay ? Math.round(stayAll / P.pax) : 0;
  // 길: 공항 → 숙소 → 골프장 → 숙소 … → 공항(마지막 날 바로 공항 또는 숙소 들렀다)
  const airPt = iata ? airportPoint(iata) : null;
  const S = stay ? { lat: stay.h.lat, lng: stay.h.lng } : null;
  const pts = [];
  const at = {};
  if (airPt) { at.air0 = pts.length; pts.push(airPt); }
  if (S) { at.stay0 = pts.length; pts.push(S); }
  rounds.forEach((r, i) => {
    r.from = pts.length - 1;
    r.at = pts.length; pts.push({ lat: r.c.lat, lng: r.c.lng });
    const lastOne = i === rounds.length - 1;
    if (!(lastOne && trip.retOff === 0) && S) pts.push(S);
  });
  if (airPt) { at.air1 = pts.length; pts.push(airPt); }
  const route = airPt && rounds.length && !lite ? routeOf(pts) : null;
  const leg = (a, b) => (a == null || b == null || a < 0 ? null : legMin(route, a, b));
  for (const r of rounds) { r.drive = leg(r.from, r.at); }
  const firstR = rounds[0], lastR = rounds.at(-1);
  const ctx = {
    first: firstR ? { date: firstR.date, tee: firstR.tee != null ? dayDiff(firstR.date, trip.dep) * 1440 + firstR.tee : null } : null,
    last: lastR ? { date: lastR.date, tee: lastR.tee != null ? dayDiff(lastR.date, trip.dep) * 1440 + lastR.tee : null } : null,
    airToFirst: firstR ? leg(at.air0, firstR.at) : null,
    lastToAir: lastR ? leg(lastR.at, at.air1) : null,
  };
  const fl = iata ? flightsOf(state, iata, trip, ctx, mode) : { rows: [], chosen: null };
  const fare = fl.chosen ? fl.chosen.x.price : airC?.air?.fare || 0;
  const golf = rounds.reduce((s, r) => s + r.unit, 0);
  const per = golf + fare + stayPer;
  const unknown = [];
  if (rounds.some((r) => r.unitSrc === 'official' && r.tp.tt && r.tp.tt.cart == null && !r.tp.slot?.caddieIn)) unknown.push('카트비');
  if (rounds.some((r) => r.unitSrc === 'official' && r.tp.tt?.cart != null && !r.tp.slot?.caddieIn)) unknown.push('카트 대여(선택)');
  unknown.push('현지 이동비', '골프백 운송비');
  return { P, mode, trip, rows, sch, rounds, iata, airC, sr, stays, stay, staySel, stayAuto, nightsN, rooms, stayAll, stayPer, route, pts, at, ctx, fl, fare, golf, per, unknown, airPt, withAir };
}

/** 찜 탭 여행 계획이 볼 항공권(같은 날짜 + 날짜 비교를 켰으면 다른 출국·귀국 날짜) */
export function planFareNeeds(state, data) {
  const P = planOf(state);
  const { trip, rows } = pickPlan(state, data);
  if (!rows.length) return [];
  const iata = rows.map((r) => r.c.air?.iata).find(Boolean);
  if (!iata) return [];
  const out = [{ iata, trip, air: P.fAir || '' }];
  if (P.cmpDates) for (const t of altTrips(state)) out.push({ iata, trip: t, air: '' });
  return out;
}
function altTrips(state) {
  const g = state.ui.golf;
  const cur = abroadTrip(state);
  const res = [];
  for (const [d, r] of [[-1, 0], [-1, 1], [0, 0], [0, 1], [-2, 0]]) {
    if (d === cur.depOff && r === cur.retOff) continue;
    const save = g.plan;
    g.plan = { ...save, depOff: d, retOff: r };
    res.push(abroadTrip(state));
    g.plan = save;
  }
  return res;
}

/** 지도에 그릴 점·선 */
let lastMap = null;
export function planMapPoints() { return lastMap; }

const chip = (act, v, label, on, extra = '') => `<button type="button" class="chip ${on ? 'is-on' : ''}" data-action="${act}" data-v="${esc(v)}" aria-pressed="${on}"${extra}>${esc(label)}</button>`;
const sec = (P, k, title, status, body) => {
  const open = P.open[k] ?? (k === 'golf');
  return `<section class="pl-sec ${open ? 'is-open' : ''}">
    <button type="button" class="pl-head" data-action="plan-sec" data-v="${k}" aria-expanded="${open}"><span class="pl-title">${title}</span><span class="pl-status">${status}</span><span class="pl-arrow" aria-hidden="true">${open ? '▴' : '▾'}</span></button>
    ${open ? `<div class="pl-body">${body}</div>` : ''}
  </section>`;
};

/** 공식 티타임 묶음(라운딩 하나) */
function teeBlock(r, days) {
  const { tp } = r;
  const tt = tp.tt;
  const dayChips = days.length > 1 ? `<div class="chips tee-days" role="group" aria-label="라운딩 날짜">${days.map((d) => `<button type="button" class="chip ${d === r.date ? 'is-on' : ''}" data-action="plan-when" data-id="${esc(r.key)}" data-v="${d}" aria-pressed="${d === r.date}">${mdw(d)}</button>`).join('')}</div>` : '';
  if (!tt) {
    return `${dayChips}<p class="muted">이 골프장은 공식 실시간 티타임을 아직 못 받아요. 몽키트래블 가격 ${r.c.price ? won(r.c.price) : '없음'}으로 계산하고, 시간은 예약할 때 정해요.</p>`;
  }
  const cur = tt.cur === 'THB' ? '฿' : ` ${tt.cur}`;
  const n = (v) => `${Number(v).toLocaleString('ko-KR')}${cur}`;
  const at = new Date(tt.at);
  const atTxt = `${at.getMonth() + 1}/${at.getDate()} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const link = tt.dateParam ? `${tt.url}?${tt.dateParam}=${r.date}&hour=all` : tt.url;
  const head = `<p class="tee-head">⛳ 공식 예약 티타임 <small>${esc(atTxt)} 수집${tt.stale ? ' · 최근 수집 실패, 지난 자료' : ''} · 예약 전 다시 확인</small></p>`;
  if (tp.status !== 'ok') {
    const why = tp.status === 'full' ? `${mdw(r.date)}은 온라인 예약 시간이 모두 마감이에요(전화 예약이나 몽키트래블 확인).`
      : tp.status === 'notopen' ? `${mdw(r.date)}은 아직 온라인 예약이 열리지 않았어요${tt.maxAdvanceDays ? `(${tt.maxAdvanceDays}일 전부터)` : ''}.`
      : `${mdw(r.date)}에 열린 시간이 없어요.`;
    return `<div class="tee-box">${head}${dayChips}<p class="muted">${why} 합계는 몽키트래블 ${r.c.price ? won(r.c.price) : '가격 없음'}으로 계산했어요.</p><a class="tee-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">공식 예약 화면 열기 ›</a></div>`;
  }
  const slots = tp.slots;
  const prices = [...new Set(slots.map((x) => x.visitor))];
  const low = Math.min(...slots.map((x) => x.visitor));
  const showAll = r.showAll;
  const shown = showAll ? slots : slots.slice(0, 12);
  if (tp.slot && !shown.includes(tp.slot)) shown.push(tp.slot);
  const s = tp.slot;
  return `<div class="tee-box">${head}${dayChips}
    ${prices.length === 1 ? `<p class="tee-price">1인 <b>${n(prices[0])}</b>${tp.krw(prices[0]) ? ` (약 ${won(tp.krw(prices[0]))})` : ''} · 모든 시간 같은 값</p>` : ''}
    <div class="tee-grid" role="group" aria-label="티타임">
      ${shown.map((x) => `<button type="button" class="tee-slot ${s && s.t === x.t ? 'is-on' : ''} ${s && s.t === x.t && tp.auto ? 'is-auto' : ''}" data-action="plan-tee" data-id="${esc(r.key)}" data-v="${x.t}" aria-pressed="${Boolean(s && s.t === x.t)}"><b>${x.t}</b>${prices.length > 1 ? `<small>${n(x.visitor)}${x.visitor === low ? ' 최저' : ''}</small>` : ''}<small>${x.left != null ? `${x.left}자리` : x.course ? `${esc(x.course)}코스` : ''}</small></button>`).join('')}
    </div>
    ${slots.length > 12 ? `<button type="button" class="link-btn tee-more" data-action="plan-tee-all" data-id="${esc(r.key)}">${showAll ? '접기' : `모든 시간 보기 (${slots.length}개)`}</button>` : ''}
    ${s ? `<p class="tee-sel">${tp.auto ? '추천' : '고름'}: <b>${mdw(r.date)} ${s.t}</b> · 1인 ${n(s.visitor)}${s.caddieIn ? ' (캐디·카트 포함 패키지)' : tt.caddie ? ` + 캐디 ${n(tt.caddie)}` : ' + 캐디피 확인 필요'}${tp.perKrw ? ` = 약 <b>${won(tp.perKrw)}</b>` : ''}${tp.auto ? ' <small>(다른 시간을 누르면 바뀌어요)</small>' : ''}</p>` : ''}
    <details class="tee-more-info"><summary>가격·취소 조건</summary>
      <p>${esc(tt.priceBasis || '관광객 가격')} 기준이에요.${tt.localRateNote ? ` ${esc(tt.localRateNote)}` : ''}</p>
      <p>캐디피 ${tt.caddie ? `${n(tt.caddie)}(현장 결제)` : '확인 필요'} · 카트비 ${tt.cart ? `${n(tt.cart)}${tt.cartUnit ? `/${esc(tt.cartUnit)}` : ''}(선택, 합계 미포함)` : '현장 결제, 금액 확인 필요'}${slots[0].min ? ` · 최소 ${slots[0].min}명` : ''}.</p>
      ${tt.cancel ? `<p>${esc(tt.cancel)}</p>` : ''}
      <p>몽키트래블 1회 ${r.c.price ? won(r.c.price) : '가격 없음'}(포함 내역이 달라 같은 상품으로 비교하지 않아요).</p>
    </details>
    <a class="tee-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">공식 예약 화면${tt.dateParam ? `에서 ${mdw(r.date)}` : ''} 열기 ›</a>
  </div>`;
}

/** 찜 탭 여행 계획 창 */
export function golfPicksSheet(state, data) {
  const g = state.ui.golf;
  const pl = computePlan(state, data);
  const { P, trip, rows, rounds, sch, stays, stay, fl, iata, airC } = pl;
  const country = airC?.country || rows[0]?.c.country || '해외';
  const saved = Array.isArray(g.plans) ? g.plans : [];
  const savedBox = saved.length ? `<div class="pl-saved"><b>저장한 여행</b>${saved.map((s) => `<span class="pl-saved-row"><button type="button" class="link-btn" data-action="plan-load" data-v="${esc(s.id)}">${esc(s.name)}</button><small>${esc(s.sub || '')}</small><button type="button" class="link-btn pl-del" data-action="plan-del" data-v="${esc(s.id)}" aria-label="${esc(s.name)} 지우기">지우기</button></span>`).join('')}</div>` : '';
  const head = `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">♥ 나의 ${esc(country)} 골프 여행</h2>
        <p class="card-meta">${P.pax}명 · ${pl.nightsN}박 · 라운딩 ${rounds.length}회 · 출국 ${mdw(trip.dep)} · 귀국 ${mdw(trip.ret)}</p>
      </div>
    </div>`;
  if (!rows.length) return `${head}${savedBox}<div class="empty"><b>찜한 골프장이 없어요.</b><span>골프장 카드 오른쪽 위 하트를 누르면 여기에 모여요. 찜만 하면 일정·숙소·항공권·비용을 한 번에 짜 드려요.</span></div>`;
  for (const r of rounds) r.showAll = P.teeAll?.[r.key];

  // ── ① 골프 일정
  const timed = rounds.filter((r) => r.tp.slot && !r.tp.auto).length;
  const golfBody = `
    <ul class="golf-picks">
      ${rows.map(({ c, n }, i) => `<li>
        <span class="golf-pick-ph">${c.photo ? `<img src="${esc(c.photo)}" alt="" referrerpolicy="no-referrer" loading="lazy">` : ''}</span>
        <span class="golf-pick-body"><button type="button" class="golf-pick-name" data-action="golf-course" data-id="${esc(c.id)}"><b data-fit="shrink"><span class="golf-pick-letter">${LETTERS[i] || ''}</span>${esc(courseTitle(c))} ›</b></button><small>${teeTimesOf(c.id) ? '공식 티타임 있음' : '몽키트래블 가격'} · ${esc(c.air ? `${c.air.name}(${c.air.iata})` : '')}</small>
          <span class="golf-pick-ctl">
            <button type="button" class="chip" data-action="golf-pick-n" data-id="${esc(c.id)}" data-v="-1" aria-label="횟수 줄이기">−</button>
            <b>${n}회</b>
            <button type="button" class="chip" data-action="golf-pick-n" data-id="${esc(c.id)}" data-v="1" aria-label="횟수 늘리기">+</button>
            <button type="button" class="link-btn" data-action="golf-pick" data-id="${esc(c.id)}">빼기</button>
          </span>
        </span>
      </li>`).join('')}
    </ul>
    <h4 class="pl-h4">날짜·티타임</h4>
    <ol class="pl-rounds">${rounds.map((r) => {
      const same = rounds.filter((x) => x.date === r.date).length;
      return `<li><p class="pl-round-head"><b>${mdw(r.date)}</b> ${esc(courseTitle(r.c))}${same > 1 ? ' <em class="pl-warn-tag">하루 2번</em>' : ''} <span class="pl-round-cost">${r.unit ? `1인 ${won(r.unit)}` : '가격 없음'} <small>${r.unitSrc === 'official' ? '공식' : r.unitSrc === 'monkey' ? '몽키트래블' : ''}</small></span></p>${teeBlock(r, sch.days)}</li>`;
    }).join('')}</ol>
    <div class="golf-picks-tools"><button type="button" class="link-btn golf-picks-clear" data-action="golf-picks-clear">찜 전부 삭제</button></div>`;
  const golfStatus = `${rounds.length}회 · ${rounds.some((r) => r.tp.tt) ? `시간 ${timed}/${rounds.filter((r) => r.tp.status === 'ok').length} 고름` : '시간은 예약 때'}`;

  // ── ② 숙소
  const sorted = [...stays].sort((a, b) => (P.staySort === 'price' ? a.h.p - b.h.p : P.staySort === 'score' ? b.h.s - a.h.s : b.score - a.score));
  const names = pl.sr.state === 'ok' ? pl.sr.points.map((p) => (p.kind === 'air' ? '공항' : p.short)) : [];
  const stayBody = pl.sr.state === 'loading' ? '<p class="muted">골프장까지 차 시간을 길찾기로 계산하는 중… (몇 초)</p>'
    : pl.sr.state !== 'ok' ? `<p class="muted">${pl.sr.state === 'far' ? '찜한 골프장끼리 250km 넘게 떨어져 있어 한 숙소로 다니기 어려워요. 지역별로 나눠 찜하거나 중간에 숙소를 옮기는 일정을 생각해 보세요.' : pl.sr.state === 'empty' ? '이 지역은 아직 사진·가격이 확인된 숙소가 없어요.' : '숙소를 아직 못 불러왔어요.'}</p>`
    : `<div class="chips" role="group" aria-label="숙소 정렬">${chip('plan-stay-sort', '', '추천순', !P.staySort)}${chip('plan-stay-sort', 'price', '최저가순', P.staySort === 'price')}${chip('plan-stay-sort', 'score', '평점순', P.staySort === 'score')}</div>
      <div class="golf-stay-map" id="plan-map" aria-label="공항, 골프장, 숙소와 이동 경로 지도"></div>
      <ul class="golf-stays is-pickable">${sorted.map((s) => { const h = s.h; const on = stay && stay.h.n === h.n; return `<li class="${on ? 'is-chosen' : ''}"><a href="${esc(`${h.url}?checkin=${trip.dep}&checkout=${trip.out}&group_adults=${P.pax}&no_rooms=${pl.rooms}`)}" target="_blank" rel="noopener noreferrer">
        <span class="golf-stay-body"><b>${esc(h.n)}</b><small>★ ${h.s}/10 · 리뷰 ${Number(h.c).toLocaleString('ko-KR')}개${h.st ? ` · ${h.st}성급` : ''}</small><small class="golf-stay-times">${s.mins.map((m, k) => `${esc(names[k])} 차 ${formatMin(m)}`).join(' · ')}</small><small class="pl-stay-price">1박 약 ${won(h.p)}~ · ${pl.nightsN}박 ${pl.rooms}실 약 ${won(h.p * pl.nightsN * pl.rooms)}</small></span>
        ${h.ph ? `<img src="${esc(h.ph)}" alt="${esc(h.n)} 사진" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'), { className: 'golf-stay-ph' }))">` : '<span class="golf-stay-ph" aria-hidden="true">🏨</span>'}</a>
        <button type="button" class="golf-stay-pick" data-action="golf-stay-pick" data-v="${esc(h.n)}" aria-pressed="${Boolean(pl.staySel && on)}">${pl.staySel && on ? '✓ 고름' : on ? '추천 · 이 숙소로' : '이 숙소로'}</button></li>`; }).join('')}</ul>
      <p class="sample-note">추천순 = 라운딩 이동시간 30% · 가장 먼 골프장 20% · 가격 20% · 평점·리뷰 수 20%${pl.withAir ? ' · 공항 10%' : ''}. 가격은 부킹닷컴 ${esc(pl.sr.checkin ? mdw(pl.sr.checkin) : '')} 1박 조회값이라 실제 날짜 값과 다를 수 있어요(예약 화면에서 다시 확인). ${P.pax}명 · ${pl.rooms}실 기준. 아고다·트립닷컴 가격 비교는 제휴 승인 전이라 아직 못 해요.</p>`;
  const stayStatus = stay ? `${pl.staySel ? '고름' : '추천'} · ${esc(stay.h.n)}` : pl.sr.state === 'loading' ? '계산 중' : '선택 필요';

  // ── ③ 항공권
  const city = esc(airC?.air?.name || iata || '현지');
  const leg = (kind, date, from, to, dep, arr, no, min) => { const ad = arrDate(date, dep, arr); return `<span class="fl-leg"><em class="fl-kind ${kind === '출국' ? 'is-out' : 'is-back'}">${kind}</em><b class="fl-date">${mdw(date)}</b> ${from} <b>${esc(dep)}</b> → ${to} <b>${esc(arr)}</b>${ad !== date ? ` <span class="fl-next">${mdw(ad)} 도착</span>` : ''} <small>${esc(no)}${min ? ` · ${formatMin(min)}` : ''}</small></span>`; };
  const fRow = (r) => { const x = r.x; const on = fl.chosen && flightSig(x) === flightSig(fl.chosen.x); return `<li><button type="button" class="fl-row ${on ? 'is-on' : ''}" data-action="golf-f-sel" data-v="${esc(flightSig(x))}" aria-pressed="${on}">${leg('출국', trip.dep, '인천', city, x.outDep, x.outArr, x.out, x.outMin)}${leg('귀국', trip.ret, city, '인천', x.backDep, x.backArr, x.back, x.backMin)}${r.issues.map((t) => `<span class="fl-warn">⚠ ${esc(t)}</span>`).join('')}${r.warns.map((t) => `<span class="fl-note">· ${esc(t)}</span>`).join('')}<b class="fl-price">${won(x.price)}${on && fl.auto ? ' <small>추천</small>' : ''}</b></button></li>`; };
  const altRows = P.cmpDates ? altTrips(state).map((t) => { const f = fareOf(iata, t, ''); const best = f?.state === 'ok' ? (f.list || [f.pick]).filter((x) => hourOf(x.backDep) >= 17 || t.retOff > 0).sort((a, b) => a.price - b.price)[0] || f.pick : null; return { t, f, best }; }) : [];
  const fBody = `
    <div class="pl-dates">
      <p><em class="fl-kind is-out">출국</em> <b>${mdw(trip.dep)}</b></p>
      <div class="chips" role="group" aria-label="출국 날짜">${chip('plan-dep', '-2', '라운딩 2일 전', trip.depOff === -2)}${chip('plan-dep', '-1', '전날', trip.depOff === -1)}${chip('plan-dep', '0', '라운딩 당일', trip.depOff === 0)}</div>
      <p><em class="fl-kind is-back">귀국</em> <b>${mdw(trip.ret)}</b></p>
      <div class="chips" role="group" aria-label="귀국 날짜">${chip('plan-ret', '0', '마지막 라운딩 날', trip.retOff === 0)}${chip('plan-ret', '1', '다음 날', trip.retOff === 1)}${chip('plan-ret', '2', '하루 더 쉬고', trip.retOff === 2)}</div>
    </div>
    <div class="fl-filters">
      <div class="chips" role="group" aria-label="항공권 정렬">${chip('plan-f-sort', '', '추천순', !P.fSort)}${chip('plan-f-sort', 'price', '최저가순', P.fSort === 'price')}${chip('plan-f-sort', 'fast', '짧은 비행', P.fSort === 'fast')}</div>
      <div class="chips chips-wrap" role="group" aria-label="항공사">${AIRLINES.map(([k, l]) => chip('golf-f-air', k, l, (fl.air || '') === k)).join('')}</div>
    </div>
    ${fl.f?.state === 'loading' ? '<p class="muted">항공권 조회 중… (10초쯤 걸려요)</p>'
      : fl.f?.state === 'fail' ? `<p class="muted">이 날짜로 항공권을 못 찾았어요.${airC?.air?.fare ? ` 합계는 모아 둔 예상값 약 ${won(airC.air.fare)}로 계산했어요.` : ''}</p>`
      : fl.rows.length ? `<ul class="fl-list">${fl.rows.slice(0, P.fAll ? 30 : 6).map(fRow).join('')}</ul>${fl.rows.length > 6 ? `<button type="button" class="link-btn" data-action="plan-f-all">${P.fAll ? '접기' : `항공편 더 보기 (${fl.rows.length}개)`}</button>` : ''}`
      : fl.f?.state === 'ok' ? '<p class="muted">거른 조건에 맞는 편이 없어요.</p>' : ''}
    <p class="muted">충돌 확인: 도착 후 입국·짐 ${ARRIVAL_MIN}분 + 차 이동 + 티타임 ${BEFORE_TEE}분 전 도착, 라운딩 ${ROUND_MIN / 60}시간 + 차 이동 + 출발 ${AIRPORT_BEFORE / 60}시간 전 공항. 직항 여부·수하물·골프백 운송비·취소 조건은 네이버 항공권 결과에 없어 예약 화면에서 확인해 주세요.</p>
    ${iata ? `<p class="muted"><a href="${esc(flyLinks({ iata }, trip)[0][1])}" target="_blank" rel="noopener noreferrer">네이버 항공권에서 이 날짜 전체 보기 ›</a></p>` : ''}
    ${P.cmpDates ? `<div class="pl-alt"><b>다른 날짜 최저가</b>${altRows.map(({ t, f, best }) => `<p>출국 ${mdw(t.dep)} · 귀국 ${mdw(t.ret)} — ${best ? `<b>${won(best.price)}</b>${fl.chosen ? ` <small>(${best.price < fl.chosen.x.price ? `−${won(fl.chosen.x.price - best.price)}` : `+${won(best.price - fl.chosen.x.price)}`})</small>` : ''} ${chip('plan-dates', `${t.depOff},${t.retOff}`, '이 날짜로', false)}` : f?.state === 'loading' ? '조회 중…' : '못 찾음'}</p>`).join('')}<p class="muted">숙박 일수가 달라지면 숙소비도 달라져요. 날짜를 바꾸면 전체를 다시 계산해요.</p></div>`
      : '<button type="button" class="link-btn" data-action="plan-cmp-dates">다른 출국·귀국 날짜 항공권 비교하기 ›</button>'}`;
  const fStatus = fl.chosen ? `${fl.auto ? '추천' : '고름'} · ${won(fl.chosen.x.price)}${fl.chosen.issues.length ? ' ⚠' : ''}` : fl.f?.state === 'loading' ? '조회 중' : '선택 필요';

  // ── ④ 예약 관리
  const items = [
    ...rounds.map((r) => {
      const tt = r.tp.tt;
      const url = r.unitSrc === 'official' && tt ? (tt.dateParam ? `${tt.url}?${tt.dateParam}=${r.date}&hour=all` : tt.url) : r.c.url;
      return { key: `r:${r.key}`, title: courseTitle(r.c), sub: `${mdw(r.date)}${r.tp.slot ? ` · ${r.tp.slot.t}` : ''} · ${P.pax}명`, price: r.unit ? `1인 ${won(r.unit)}` : '가격 확인 필요', who: r.unitSrc === 'official' ? '골프장 공식 예약' : '몽키트래블', pay: r.unitSrc === 'official' ? `${tt.cur} 결제 · 캐디피·카트비 현장 결제` : '원화 결제(상품 조건 확인)', cancel: r.unitSrc === 'official' ? tt.cancel || '취소 조건 확인 필요' : '몽키트래블 상품 취소 규정 확인', url };
    }),
    stay ? { key: 'stay', title: stay.h.n, sub: `${mdw(trip.dep)}~${mdw(trip.out)} · ${pl.nightsN}박 ${pl.rooms}실`, price: `약 ${won(pl.stayAll)}(조회값)`, who: '부킹닷컴', pay: '예약 화면의 결제 방식·무료 취소 여부 확인', cancel: '객실마다 달라요', url: `${stay.h.url}?checkin=${trip.dep}&checkout=${trip.out}&group_adults=${P.pax}&no_rooms=${pl.rooms}` } : null,
    iata ? { key: 'flight', title: '왕복 항공권', sub: `출국 ${mdw(trip.dep)}${fl.chosen ? ` ${fl.chosen.x.outDep} ${fl.chosen.x.out}` : ''} · 귀국 ${mdw(trip.ret)}${fl.chosen ? ` ${fl.chosen.x.backDep} ${fl.chosen.x.back}` : ''}`, price: `1인 ${won(pl.fare)}`, who: '네이버 항공권(판매처별)', pay: '판매처 화면에서 확인', cancel: '운임 규정 확인', url: flyLinks({ iata }, trip)[0][1] } : null,
  ].filter(Boolean);
  const done = items.filter((it) => P.book[it.key]?.done).length;
  const bookBody = `<p class="muted">예약은 각 사이트에서 하고, 끝나면 "예약 완료"를 눌러 예약번호·실제 결제 금액을 적어 두세요. 사이트를 열기만 해서는 완료로 바뀌지 않아요(사용자 확인).</p>
    <ul class="pl-book">${items.map((it) => { const b = P.book[it.key] || {}; return `<li class="${b.done ? 'is-done' : ''}">
      <p class="pl-book-head"><b>${esc(it.title)}</b><span class="pl-book-state">${b.done ? '예약 완료(내가 확인)' : '미예약'}</span></p>
      <p class="pl-book-sub">${esc(it.sub)} · ${esc(it.price)}</p>
      <details><summary>예약 전 확인</summary><p>예약처: ${esc(it.who)} · ${esc(it.pay)}</p><p>취소·환불: ${esc(it.cancel)}</p></details>
      <p class="pl-book-ctl"><a class="btn-mini" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">예약하기 ›</a> <button type="button" class="btn-mini" data-action="plan-book" data-v="${esc(it.key)}" aria-pressed="${Boolean(b.done)}">${b.done ? '완료 취소' : '예약 완료'}</button></p>
      ${b.done ? `<p class="pl-book-in"><label>예약번호 <input type="text" maxlength="40" data-field="plan-book-no" data-id="${esc(it.key)}" value="${esc(b.no || '')}"></label><label>실제 결제(원) <input type="number" inputmode="numeric" min="0" data-field="plan-book-paid" data-id="${esc(it.key)}" value="${b.paid ?? ''}"></label></p>` : ''}
    </li>`; }).join('')}</ul>`;

  // ── ⑤ 일정표·지도
  const route = pl.route;
  const drive = (m) => (m == null ? (route?.state === 'loading' ? '차 시간 계산 중' : '차 시간 확인 필요') : `차 ${formatMin(m)}`);
  const days = new Map();
  const add = (date, t, text, sure = false) => {
    // 0시 전·24시 넘는 시각은 앞·뒤 날로 옮긴다(예: 새벽 출발편의 공항 도착 시각은 전날 밤)
    while (t < 0) { date = nextDay(date, -1); t += 1440; }
    while (t >= 1440) { date = nextDay(date); t -= 1440; }
    if (!days.has(date)) days.set(date, []);
    days.get(date).push({ t, text, sure });
  };
  const fc = fl.chosen?.x;
  const fDone = P.book.flight?.done;
  if (fc) {
    add(trip.dep, toMin(fc.outDep), `${fc.outDep} 인천 출발 (${fc.out})`, fDone);
    const ad = arrDate(trip.dep, fc.outDep, fc.outArr);
    add(ad, toMin(fc.outArr), `${fc.outArr} ${airC?.air?.name || ''} 도착 → 입국·짐 찾기`, fDone);
    add(ad, toMin(fc.outArr) + ARRIVAL_MIN, `숙소로 이동${stay ? ` (${drive(legMin(route, pl.at.air0, pl.at.stay0))})` : ''} · 체크인 ${stay ? esc(stay.h.n) : '(숙소 선택 필요)'}`, P.book.stay?.done);
  } else add(trip.dep, 0, '항공편 선택 필요');
  for (const r of rounds) {
    const ok = P.book[`r:${r.key}`]?.done;
    if (r.tee != null) {
      if (r.drive != null) add(r.date, r.tee - BEFORE_TEE - r.drive, `${hmOf(r.tee - BEFORE_TEE - r.drive)} 숙소 출발 (${drive(r.drive)})`, ok);
      add(r.date, r.tee - BEFORE_TEE, `${hmOf(r.tee - BEFORE_TEE)} ${esc(courseTitle(r.c))} 도착`, ok);
      add(r.date, r.tee, `${hmOf(r.tee)} 티오프${r.tp.auto ? ' (추천 시간)' : ''} → ${hmOf(r.tee + ROUND_MIN)}쯤 끝`, ok);
    } else add(r.date, 480, `${esc(courseTitle(r.c))} 라운딩 · 티타임은 예약할 때 정해요`, ok);
  }
  if (fc) {
    add(trip.ret, toMin(fc.backDep) - AIRPORT_BEFORE, `${hmOf(toMin(fc.backDep) - AIRPORT_BEFORE)}까지 공항 도착${pl.ctx.lastToAir != null && trip.retOff === 0 ? ` (마지막 골프장에서 ${drive(pl.ctx.lastToAir)})` : ''}`, fDone);
    add(trip.ret, toMin(fc.backDep), `${fc.backDep} ${airC?.air?.name || ''} 출발 (${fc.back})`, fDone);
    const ad = arrDate(trip.ret, fc.backDep, fc.backArr);
    add(ad, toMin(fc.backArr), `${fc.backArr} 인천 도착`, fDone);
  }
  const dayList = [...days.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const itin = `<ol class="pl-itin">${dayList.map(([d, list]) => `<li><b>${mdw(d)}</b>${rounds.some((r) => r.date === d) ? ` · ${rounds.filter((r) => r.date === d).map((r) => esc(courseTitle(r.c))).join(', ')}` : d === trip.dep ? ' · 출국' : ''}<ul>${list.sort((a, b) => a.t - b.t).map((x) => `<li class="${x.sure ? 'is-sure' : ''}">${x.text}${x.sure ? ' <small>예약 완료</small>' : ''}</li>`).join('')}</ul></li>`).join('')}</ol>
    <p class="muted">${route?.state === 'ok' ? `전체 차 이동 약 ${route.km}km · ${formatMin(route.min)} (오픈스트리트맵 길찾기, 막힘 없는 기준). ` : ''}예약 완료 표시가 없는 줄은 예상 일정이에요. 라운딩은 ${ROUND_MIN / 60}시간으로 잡았어요.</p>
    ${pl.sr.state === 'ok' ? '' : '<div class="golf-stay-map" id="plan-map" aria-label="이동 경로 지도"></div>'}`;

  // 지도: 공항 · 골프장(A·B…) · 숙소 + 실제 도로 선
  lastMap = {
    points: [
      ...(pl.airPt ? [{ ...pl.airPt, kind: 'air', label: pl.airPt.label }] : []),
      ...rows.map(({ c }, i) => ({ lat: c.lat, lng: c.lng, kind: 'course', short: LETTERS[i], label: courseTitle(c) })),
    ],
    hotels: stays.length ? (stay ? [stay.h] : []) : [],
    others: stays.filter((s) => !stay || s.h.n !== stay.h.n).map((s) => s.h),
    line: route?.state === 'ok' ? route.line : null,
  };

  // ── 비용(1인 · 전체) + 절감 비교
  const alt = computePlanLite(state, data, 'cheap');
  const save = [];
  if (alt) {
    if (alt.golf < pl.golf) save.push(['티타임·골프장 가격', pl.golf - alt.golf]);
    if (alt.stayPer < pl.stayPer) save.push(['숙소', pl.stayPer - alt.stayPer]);
    if (alt.fare < pl.fare) save.push(['항공편', pl.fare - alt.fare]);
  }
  const allSave = alt && alt.per < pl.per ? pl.per - alt.per : 0;
  const total = `<div class="golf-fare golf-total-box">
      <div class="chips pl-modes" role="group" aria-label="추천 기준">${MODES.map(([k, l]) => chip('plan-mode', k, l, P.mode === k)).join('')}</div>
      <p class="muted">${P.mode === 'cheap' ? '전체 여행비가 가장 적게' : P.mode === 'easy' ? '이동 짧고 여유 있는 일정으로' : '가격·숙소 품질·이동시간·항공 시간을 고루'} 골라요. 직접 고른 항목은 그대로 둬요.</p>
      <p>골프 <b>${won(pl.golf)}</b> <small>(${rounds.length}번)</small></p>
      <p>왕복 항공권 <b>${fl.chosen ? '' : '약 '}${won(pl.fare)}</b></p>
      <p>숙박 <b>${stay ? `약 ${won(pl.stayPer)}` : '미정'}</b> <small>${stay ? `(${pl.nightsN}박 ${pl.rooms}실 ÷ ${P.pax}명)` : ''}</small></p>
      <p>현지 이동비 <b>확인 필요</b> <small>(합계 미포함)</small></p>
      <p class="golf-pick-total">1인 예상 <b>${won(pl.per)}</b></p>
      <p class="pl-total-all">${P.pax}명 예상 <b>${won(pl.per * P.pax)}</b>
        <span class="pl-pax"><button type="button" class="chip" data-action="plan-pax" data-v="-1" aria-label="인원 줄이기">−</button><b>${P.pax}명</b><button type="button" class="chip" data-action="plan-pax" data-v="1" aria-label="인원 늘리기">+</button></span></p>
      <p class="muted">미확인 비용(${pl.unknown.map(esc).join(' · ')})은 빠져 있어 확정 금액이 아니에요. 골프는 공식 티타임을 고른 곳은 관광객 가격+캐디피, 나머지는 몽키트래블 가격이에요.${done ? ` 실제 결제 입력 합계 ${won(items.reduce((s, it) => s + (Number(P.book[it.key]?.paid) || 0), 0))}.` : ''}</p>
      ${allSave > 0 ? `<div class="pl-save-box"><b>더 싸게 갈 수 있어요 · 1인 −${won(allSave)}</b>${save.map(([k, v]) => `<p>${esc(k)} 바꾸면 −${won(v)}</p>`).join('')}<p class="muted">항목끼리 영향을 주니 다 바꾼 값(−${won(allSave)})은 다시 계산한 거예요.</p>${chip('plan-mode', 'cheap', '최저가로 다시 짜기', false)}</div>` : ''}
      <p class="pl-actions"><button type="button" class="btn-mini" data-action="plan-save">이 여행 계획 저장</button></p>
    </div>`;

  return `${head}${savedBox}
    <div class="pl-list">
      ${sec(P, 'golf', '① 골프 일정', golfStatus, golfBody)}
      ${sec(P, 'stay', '② 숙소', stayStatus, stayBody)}
      ${sec(P, 'fly', '③ 항공권', fStatus, fBody)}
      ${sec(P, 'book', '④ 예약 관리', `${done}/${items.length} 완료`, bookBody)}
      ${sec(P, 'itin', '⑤ 여행 일정·지도', `${dayList.length}일`, itin)}
    </div>
    ${total}`;
}

/** 절감 비교용: 직접 고른 값은 그대로, 나머지를 다른 기준으로(화면을 그리지 않고 값만) */
function computePlanLite(state, data, mode) {
  try {
    const p = computePlan(state, data, mode, { lite: true });
    return { per: p.per, golf: p.golf, stayPer: p.stayPer, fare: p.fare };
  } catch { return null; }
}

/** 저장할 계획 한 벌 */
export function snapshotPlan(state, data) {
  const g = state.ui.golf;
  const pl = computePlan(state, data);
  const country = pl.airC?.country || '해외';
  return {
    id: `p${Date.now().toString(36)}`,
    name: `${country} 골프 ${mdw(pl.trip.round)}`,
    sub: `${pl.P.pax}명 · ${pl.nightsN}박 · 라운딩 ${pl.rounds.length}회 · 1인 ${won(pl.per)}`,
    at: new Date().toISOString(),
    picks: [...(g.picks || [])], pickN: { ...(g.pickN || {}) }, abDate: g.abDate || '', abNights: g.abNights ?? null,
    plan: JSON.parse(JSON.stringify({ ...pl.P, open: {} })),
  };
}
