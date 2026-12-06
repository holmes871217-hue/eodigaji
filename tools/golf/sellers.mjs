// 해외 골프장 하나에 여러 판매처를 붙인다 → app/data/golf-sellers.json, 그리고 몽키트래블에 없는 골프장은 golf.json 골프장 목록에 더한다.
// 2026-12-06 운영자 기획서 "NOLPICK 해외골프 최저가 검색 및 글로벌 골프 데이터 확장" Phase 1
// 붙는 판매처(앞에서부터 차례로 짝짓고, 앞 판매처가 새로 더한 골프장에도 뒤 판매처를 짝짓는다):
//  gd Golfdigg(tools/golf/golfdigg.mjs, 태국 공개 요금표)
//  dm Deemples(tools/golf/deemples.mjs, 동남아 나라별 공개 가격표, 매일 갱신)
//  gs Golfscape(tools/golf/golfscape.mjs, 공개 시작가 — 포함 항목을 몰라 합계 없음)
//  agl AGL OTA API(tools/golf/agl.mjs, 날짜별 티타임 — 제휴 열쇠가 있을 때만. 2026-12-06 운영자: 제휴 문의는 하지 않음)
// 규칙
//  - 같은 골프장인지: 이름이 같거나 한쪽이 다른 쪽을 품고 5km 안, 또는 1km 안에 하나뿐(1.5km 안에 다른 곳 없음). 애매하면 붙이지 않는다.
//  - 1인 가격은 4인 18홀 기준: 그린피 + 캐디피 + 카트비(대당이면 2명이 나눔). 카트·캐디비나 카트 단위를 모르면 합계를 만들지 않는다.
//  - 공개 요금표 값이라 날짜별 실제 빈자리·가격이 아니다(신뢰도 C). 카드의 "최저가"(날짜별 조회값)는 바꾸지 않는다.
//  - 새 골프장은 몽키트래블 골프장이 있는 나라에만 더한다(공항·항공권을 같은 지역 골프장에서 빌려 쓰므로).
// 실행: node tools/golf/sellers.mjs (golf.json 을 만든 뒤)
import fs from 'node:fs';
import { haversineKm, nameKey } from './lib.mjs';

const rd = (u, d) => { try { return JSON.parse(fs.readFileSync(new URL(u, import.meta.url), 'utf8')); } catch { return d; } };
const GOLF = new URL('../../app/data/golf.json', import.meta.url);
const OUT = new URL('../../app/data/golf-sellers.json', import.meta.url);
const CC_KO = { TH: '태국' };
const GS_KO = { Thailand: '태국', Vietnam: '베트남', 'Viet Nam': '베트남', Indonesia: '인도네시아', Malaysia: '말레이시아', Singapore: '싱가포르', Cambodia: '캄보디아', Laos: '라오스', China: '중국', Japan: '일본', Taiwan: '대만', Philippines: '필리핀', Guam: '괌' };
export const NAMES = { gd: 'Golfdigg', dm: 'Deemples', gs: 'Golfscape', agl: 'AGL(타이거 GDS)' };

/** 판매처 자료 한 곳 → 4인 18홀 1인 가격(현지 통화). 모르면 null */
export function perPerson(g, weekend) {
  const green = (weekend ? g.we : g.wd) || g.from;
  if (!(green > 0)) return null;
  if (g.caddie == null || g.cart == null) return null;
  if (g.cart > 0 && !g.cartUnit) return null;
  const cart = g.cart === 0 ? 0 : g.cartUnit === 'cart' ? g.cart / 2 : g.cart;
  return Math.round(green + g.caddie + cart);
}
const keyOf = (s) => nameKey(String(s || '').replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/골프\s*(&|앤)\s*(컨트리|스포츠)\s*클럽|골프\s*앤\s*리조트|골프\s*리조트|골프\s*링크스?|컨트리\s*클럽|골프\s*클럽|리조트|골프/g, ''));
const sim = (a, b) => { const x = keyOf(a), y = keyOf(b); return x.length >= 2 && y.length >= 2 && (x === y || (Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x)))); };

export function matchCourses(gdList, mtList) {
  const pts = mtList.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng));
  const out = new Map(); // 판매처 골프장 key → [골프장 id]
  const byName = new Set();
  const nameSim = (g, c) => (g.ko && sim(g.ko, c.name)) || sim(g.name, c.nameEn || '') || sim(g.name, c.name || '') || (c.alias || []).some((a) => sim(g.name, a));
  const ok = Object.entries(gdList).filter(([, g]) => Number.isFinite(g.lat) && Number.isFinite(g.lng));
  for (const [slug, g] of ok) {
    const named = pts.filter((c) => haversineKm(g, c) <= 5 && nameSim(g, c));
    if (named.length) { out.set(slug, named.map((c) => c.id)); named.forEach((c) => byName.add(c.id)); }
  }
  // 이름이 안 맞으면(표기 차이) 거리만: 1km 안에 하나뿐이고 1.5km 안에 다른 곳이 없으며, 그 골프장이 이름으로 짝지어지지 않았을 때
  for (const [slug, g] of ok) {
    if (out.has(slug)) continue;
    const near = pts.map((c) => ({ c, d: haversineKm(g, c) })).filter((x) => x.d <= 1.5).sort((a, b) => a.d - b.d);
    if (near.length === 1 && near[0].d <= 1 && !byName.has(near[0].c.id)) out.set(slug, [near[0].c.id]);
  }
  return out;
}
/** 짝이 없어도 새 골프장으로 넣으면 안 되는 곳: 1km 안에 골프장이 있음(어느 곳인지 애매 → 보류) */
export const nearMt = (g, mtList) => mtList.some((c) => Number.isFinite(c.lat) && haversineKm(g, c) <= 1);
/** 골프장이 아닌 판매 항목(시뮬레이터·탑골프·시험용·연습장) */
export const notCourse = (g) => /test|simulator|topgolf|driving\s*range|스크린|par\s*3\b|executive|pitch\s*(&|and)\s*putt/i.test(`${g.name} ${g.ko || ''}`) || (g.holes && g.holes < 18);

function main() {
  const golf = rd(GOLF, null);
  if (!golf?.courses) { console.log('golf.json 없음 — 건너뜀'); return; }
  const fx = golf.fx?.perUnit || {};
  const krw = (v, cur) => (v > 0 && fx[cur] ? Math.round(v * fx[cur]) : null);
  golf.courses = golf.courses.filter((c) => !c.seller); // 이전 실행에서 더한 판매처 골프장은 빼고 다시 만든다
  const mtAll = golf.courses.filter((c) => /^mt-/.test(c.id));
  const mtCountries = new Set(mtAll.map((c) => c.country));
  const sellers = {};
  const push = (id, row) => { const l = (sellers[id] ||= []); if (!l.some((x) => x.s === row.s)) l.push(row); };
  const stat = {};
  const held = [];

  // 판매처별 자료를 같은 모양으로: { name, ko, lat, lng, country, holes, row(판매처 줄), course(새 골프장 정보) }
  const gd = rd('./data/golfdigg.json', { list: {} });
  const dm = rd('./data/deemples.json', { list: {} });
  const gs = rd('./data/golfscape.json', { list: {} });
  const rowGd = (g) => {
    const wd = perPerson(g, false), we = perPerson(g, true);
    return { s: 'gd', url: g.url, cur: g.cur || 'THB', wd: g.wd || g.from || null, we: g.we || g.from || null, caddie: g.caddie, cart: g.cart, cartUnit: g.cartUnit, ppWd: wd, ppWe: we, krwWd: krw(wd, g.cur || 'THB'), krwWe: krw(we, g.cur || 'THB'), at: new Date(g.at).toISOString() };
  };
  const rowDm = (g, unit) => {
    const x = { ...g, cartUnit: g.cart > 0 ? unit || null : null };
    const wd = perPerson({ ...x, from: null }, false), we = perPerson({ ...x, from: null }, true);
    return { s: 'dm', url: g.url, cur: g.cur, wd: g.wd, we: g.we, wdTime: g.wdTime, weTime: g.weTime, caddie: g.caddie, cart: g.cart, cartUnit: x.cartUnit, inc: g.inc || '', minPax: g.minPax || '', ppWd: wd, ppWe: we, krwWd: krw(wd, g.cur), krwWe: krw(we, g.cur), at: dm.at || '' };
  };
  const rowGs = (g) => ({ s: 'gs', url: g.url, cur: g.cur, from: g.from, krwFrom: krw(g.from, g.cur), at: new Date(g.at).toISOString() });
  const SRC = [
    ['gd', Object.entries(gd.list).map(([k, g]) => [k, { ...g, country: CC_KO[g.cc] }])],
    ['dm', Object.entries(dm.list || {})],
    ['gs', Object.entries(gs.list || {}).map(([k, g]) => [k, { ...g, country: GS_KO[g.country] || '' }])],
  ];
  for (const [s, entries] of SRC) {
    const st = (stat[s] = { all: entries.length, matched: 0, added: 0, held: 0 });
    const pool = golf.courses.filter((c) => /^mt-/.test(c.id) || c.seller).map((c) => ({ ...c, alias: c._alias || [] })); // 몽키트래블 + 앞 판매처가 더한 골프장
    const list = Object.fromEntries(entries.filter(([, g]) => g.country && mtCountries.has(g.country)));
    const byCountry = {};
    for (const [k, g] of Object.entries(list)) (byCountry[g.country] ||= {})[k] = g;
    const match = new Map();
    for (const [ctry, l] of Object.entries(byCountry)) for (const [k, v] of matchCourses(l, pool.filter((c) => c.country === ctry))) match.set(k, v);
    for (const [k, g] of Object.entries(list)) {
      const ids = match.get(k);
      // Deemples 카트비 단위: 같은 골프장의 Golfdigg 자료에 같은 금액이 있으면 그 단위(대당/1인)를 쓴다
      const unitOf = (id) => { const x = (sellers[id] || []).find((r) => r.s === 'gd'); return x && x.cart === g.cart ? x.cartUnit : null; };
      const row = (id) => (s === 'gd' ? rowGd(g) : s === 'dm' ? rowDm(g, unitOf(id)) : rowGs(g));
      if (ids) {
        for (const id of ids) {
          const r = row(id);
          if (s !== 'gs' || r.from > 0) push(id, r); // Golfscape 는 시작가가 있는 곳만
          // 짝지은 판매처의 영어 이름을 별칭으로 남겨 다음 판매처 짝짓기에 쓴다
          const c = golf.courses.find((x) => x.id === id);
          if (c && g.name && !(c._alias ||= []).includes(g.name)) c._alias.push(g.name);
        }
        st.matched++; continue;
      }
      const price = s === 'gs' ? g.from : g.wd || g.from;
      if (!Number.isFinite(g.lat) || !(price > 0) || notCourse(g)) continue;
      if (nearMt(g, pool)) { held.push(`${NAMES[s]}:${g.name}`); st.held++; continue; }
      const near = pool.filter((c) => c.country === g.country && Number.isFinite(c.lat)).map((c) => ({ c, d: haversineKm(g, c) })).sort((a, b) => a.d - b.d)[0];
      const slug = s === 'gs' || s === 'dm' ? k.split('/').filter(Boolean).pop() : k;
      const id = `${s}-${slug}`;
      if (golf.courses.some((c) => c.id === id)) continue;
      const r = row(id);
      push(id, r);
      const cur = r.cur || g.cur || '';
      golf.courses.push({
        id, seller: s, sellerName: NAMES[s],
        name: g.ko || g.name, nameEn: g.name, country: g.country,
        city: near && near.d <= 60 ? near.c.city : '기타', town: g.loc || g.region || '',
        lat: g.lat, lng: g.lng, grade: null,
        rating: g.rating ?? null, reviews: g.reviews ?? null,
        photo: (g.img && (Array.isArray(g.img) ? g.img[0] : g.img)) || '', photos: Array.isArray(g.img) ? g.img : g.img ? [g.img] : [],
        // 1인 가격: 캐디·카트까지 확인된 곳만(평일 요금 기준). 모르면 null → 목록 뒤쪽, 화면에 "확인 필요"
        price: r.krwWd ?? null, cur: 'KRW', priceSrc: `${s}-rack`,
        green: s === 'gs' ? null : krw(r.wd, cur), greenLocal: s === 'gs' ? null : r.wd, fromLocal: s === 'gs' ? r.from : null, localCur: cur,
        url: g.url, holes: g.holes || null, par: g.par || null, tel: g.tel || '', web: g.web || '',
        // 공항·항공권은 같은 나라에서 가장 가까운 골프장 것을 쓴다(공항까지 거리는 비움)
        air: near && near.d <= 60 && near.c.air ? { ...near.c.air, km: null } : null,
        airFrom: near && near.d <= 60 ? near.c.airFrom || near.c.id : '',
        where: g.addr || '',
      });
      st.added++;
    }
  }
  // AGL(날짜별 티타임 4인 1인 가격, 원화). 예약 화면 링크가 없어 짝지은 몽키트래블 골프장에만 붙인다
  const agl = rd('./data/agl.json', { clubs: {}, tee: {} });
  const aglList = Object.fromEntries(Object.values(agl.clubs || {}).filter((c) => Number.isFinite(c.lat)).map((c) => [c.id, { lat: c.lat, lng: c.lng, ko: c.ko, name: c.en }]));
  let aglN = 0;
  for (const [aid, ids] of matchCourses(aglList, mtAll)) {
    const c = agl.clubs[aid], days = agl.tee?.[aid]?.days || {};
    if (!Object.keys(days).length) continue;
    for (const id of ids) push(id, { s: 'agl', url: '', cur: 'KRW', days, inc: c.inc || '', exc: c.exc || '', cancel: c.cancel || '', at: agl.tee[aid].at });
    aglN++;
  }
  fs.writeFileSync(OUT, JSON.stringify({
    v: 2, at: new Date().toISOString(),
    names: NAMES,
    basis: '4인 18홀 1인 가격(그린피 + 캐디피 + 카트비, 카트는 2명이 1대). 판매처 공개 요금표 값(날짜별 빈자리·가격 아님)',
    src: { gd: gd.at || '', dm: dm.at || '', gs: gs.at || '', agl: agl.at || '' }, dmUpdated: dm.updated || {},
    fx: Object.fromEntries(Object.entries(fx).filter(([k]) => ['THB', 'VND', 'PHP', 'MYR', 'USD', 'TWD', 'JPY', 'CNY'].includes(k))),
    courses: sellers,
  }));
  for (const c of golf.courses) delete c._alias;
  golf.sellersAt = new Date().toISOString();
  fs.writeFileSync(GOLF, JSON.stringify(golf));
  const rows = Object.values(sellers).flat();
  console.log(`판매처 붙이기: ${Object.entries(stat).map(([s, x]) => `${NAMES[s]} ${x.all}곳 → 짝 ${x.matched} · 새 골프장 ${x.added} · 보류 ${x.held}`).join(' / ')} · 합계까지 계산된 줄 ${rows.filter((x) => x.krwWd).length}건 · AGL 짝 ${aglN}곳`);
  if (held.length) console.log(`  보류: ${held.join(', ')}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
