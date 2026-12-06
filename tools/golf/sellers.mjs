// 해외 골프장 하나에 여러 판매처를 붙인다 → app/data/golf-sellers.json, 그리고 몽키트래블에 없는 골프장은 golf.json 골프장 목록에 더한다.
// 2026-12-06 운영자 기획서 "NOLPICK 해외골프 최저가 검색 및 글로벌 골프 데이터 확장" Phase 1
// 지금 붙는 판매처: Golfdigg(tools/golf/golfdigg.mjs 가 모은 공개 요금표), AGL OTA API(tools/golf/agl.mjs, 날짜별 티타임·제휴 열쇠가 있을 때만).
// 규칙
//  - 같은 골프장인지: (한국어 이름이 같거나 한쪽이 다른 쪽을 품고 5km 안) 또는 (0.8km 안 + 2km 안에 다른 몽키트래블 골프장 없음). 애매하면 붙이지 않는다.
//  - 1인 가격은 4인 18홀 기준: 그린피(평일/주말) + 캐디피 + 카트비(대당이면 2명이 나눔). 카트·캐디비를 모르면 합계를 만들지 않는다(그린피만 따로 보여 줌).
//  - 공개 요금표 값이라 날짜별 실제 빈자리·가격이 아니다(신뢰도 C). 카드의 "최저가"(날짜별 조회값)는 바꾸지 않는다.
// 실행: node tools/golf/sellers.mjs (golf.json 을 만든 뒤)
import fs from 'node:fs';
import { haversineKm, nameKey } from './lib.mjs';

const rd = (u, d) => { try { return JSON.parse(fs.readFileSync(new URL(u, import.meta.url), 'utf8')); } catch { return d; } };
const GOLF = new URL('../../app/data/golf.json', import.meta.url);
const OUT = new URL('../../app/data/golf-sellers.json', import.meta.url);
const CC_KO = { TH: '태국' };

/** 판매처 자료 한 곳 → 4인 18홀 1인 가격(현지 통화). 모르면 null */
export function perPerson(g, weekend) {
  const green = (weekend ? g.we : g.wd) || g.from;
  if (!(green > 0)) return null;
  if (g.caddie == null || g.cart == null) return null;
  const cart = g.cart === 0 ? 0 : g.cartUnit === 'cart' ? g.cart / 2 : g.cart;
  return Math.round(green + g.caddie + cart);
}
const keyOf = (s) => nameKey(String(s || '').replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/골프\s*(&|앤)\s*(컨트리|스포츠)\s*클럽|골프\s*앤\s*리조트|골프\s*리조트|골프\s*링크스?|컨트리\s*클럽|골프\s*클럽|리조트|골프/g, ''));
const sim = (a, b) => { const x = keyOf(a), y = keyOf(b); return x.length >= 2 && y.length >= 2 && (x === y || (Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x)))); };

export function matchCourses(gdList, mtList) {
  const pts = mtList.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng));
  const out = new Map(); // gd slug → [mt id]
  const byName = new Set(); // 이름으로 짝이 생긴 몽키트래블 골프장
  const nameSim = (g, c) => (g.ko && sim(g.ko, c.name)) || sim(g.name, c.nameEn || '');
  const ok = Object.entries(gdList).filter(([, g]) => Number.isFinite(g.lat) && Number.isFinite(g.lng));
  for (const [slug, g] of ok) {
    const named = pts.filter((c) => haversineKm(g, c) <= 5 && nameSim(g, c));
    if (named.length) { out.set(slug, named.map((c) => c.id)); named.forEach((c) => byName.add(c.id)); }
  }
  // 이름이 안 맞으면(한글 표기 차이: 라차크람/라차캄) 거리만: 1km 안에 하나뿐이고 다음 골프장은 1.5km 넘게 떨어졌으며,
  // 그 골프장이 다른 판매처 골프장과 이름으로 짝지어지지 않았을 때
  for (const [slug, g] of ok) {
    if (out.has(slug)) continue;
    const near = pts.map((c) => ({ c, d: haversineKm(g, c) })).filter((x) => x.d <= 1.5).sort((a, b) => a.d - b.d);
    if (near.length === 1 && near[0].d <= 1 && !byName.has(near[0].c.id)) out.set(slug, [near[0].c.id]);
  }
  return out;
}
/** 짝이 없어도 새 골프장으로 넣으면 안 되는 곳: 1km 안에 몽키트래블 골프장이 있음(어느 곳인지 애매 → 보류) */
export const nearMt = (g, mtList) => mtList.some((c) => Number.isFinite(c.lat) && haversineKm(g, c) <= 1);
/** 골프장이 아닌 판매 항목(시뮬레이터·탑골프·시험용) */
export const notCourse = (g) => /test|simulator|topgolf|driving\s*range|스크린/i.test(`${g.name} ${g.ko || ''}`);

function main() {
  const golf = rd(GOLF, null);
  if (!golf?.courses) { console.log('golf.json 없음 — 건너뜀'); return; }
  const gd = rd('./data/golfdigg.json', { list: {} });
  const fx = golf.fx?.perUnit || {};
  const krw = (v, cur) => (v > 0 && fx[cur] ? Math.round(v * fx[cur]) : null);
  // 이전 실행에서 더한 판매처 골프장은 빼고 다시 만든다
  golf.courses = golf.courses.filter((c) => !c.seller);
  const mt = golf.courses.filter((c) => /^mt-/.test(c.id) && c.country === '태국');
  const match = matchCourses(gd.list, mt);
  const sellers = {};
  const add = (id, g) => {
    const wd = perPerson(g, false), we = perPerson(g, true);
    (sellers[id] ||= []).push({
      s: 'gd', url: g.url, cur: g.cur || 'THB', wd: g.wd || g.from || null, we: g.we || g.from || null,
      caddie: g.caddie, cart: g.cart, cartUnit: g.cartUnit,
      ppWd: wd, ppWe: we, krwWd: krw(wd, g.cur || 'THB'), krwWe: krw(we, g.cur || 'THB'),
      at: new Date(g.at).toISOString(),
    });
  };
  let matched = 0, added = 0;
  const held = [];
  // AGL(날짜별 티타임 4인 1인 가격, 원화). 예약 화면 링크가 없어(API 예약 전용) 새 골프장으로는 넣지 않고 짝지은 곳에만 붙인다
  const agl = rd('./data/agl.json', { clubs: {}, tee: {} });
  const aglList = Object.fromEntries(Object.values(agl.clubs || {}).filter((c) => Number.isFinite(c.lat)).map((c) => [c.id, { lat: c.lat, lng: c.lng, ko: c.ko, name: c.en }]));
  const aglMatch = matchCourses(aglList, golf.courses.filter((c) => /^mt-/.test(c.id)));
  let aglN = 0;
  for (const [aid, ids] of aglMatch) {
    const c = agl.clubs[aid], days = agl.tee?.[aid]?.days || {};
    if (!Object.keys(days).length) continue;
    for (const id of ids) (sellers[id] ||= []).push({ s: 'agl', url: '', cur: 'KRW', days, inc: c.inc || '', exc: c.exc || '', cancel: c.cancel || '', at: agl.tee[aid].at });
    aglN++;
  }
  for (const [slug, ids] of match) { for (const id of ids) add(id, gd.list[slug]); matched++; }
  // 몽키트래블에 없는 골프장 → 해외 골프장 목록에 더한다(사진·평점·좌표·요금은 Golfdigg 공개 화면 값)
  for (const [slug, g] of Object.entries(gd.list)) {
    if (match.has(slug) || !CC_KO[g.cc] || !Number.isFinite(g.lat) || !(g.wd || g.from) || notCourse(g)) continue;
    if (nearMt(g, mt)) { held.push(g.name); continue; }
    const near = mt.map((c) => ({ c, d: haversineKm(g, c) })).sort((a, b) => a.d - b.d)[0];
    const id = `gd-${slug}`;
    add(id, g);
    const s = sellers[id][0];
    golf.courses.push({
      id, seller: 'gd', sellerName: 'Golfdigg',
      name: g.ko || g.name, nameEn: g.name, country: CC_KO[g.cc],
      city: near && near.d <= 60 ? near.c.city : '기타', town: g.loc || '',
      lat: g.lat, lng: g.lng, grade: null,
      rating: g.rating ?? null, reviews: g.reviews ?? null,
      photo: g.img?.[0] || '', photos: g.img || [],
      // 1인 가격: 캐디·카트까지 확인된 곳만(평일 요금표 기준). 모르면 null → 목록 뒤쪽, 화면에 "확인 필요"
      price: s.krwWd, cur: 'KRW', priceSrc: 'gd-rack',
      green: krw(s.wd, s.cur), greenLocal: s.wd, localCur: s.cur,
      url: g.url, holes: g.holes || null, par: g.par || null, tel: g.tel || '', web: g.web || '',
      // 공항·항공권은 같은 도시의 가장 가까운 몽키트래블 골프장 것을 쓴다(공항까지 거리는 비움)
      air: near && near.d <= 60 && near.c.air ? { ...near.c.air, km: null } : null,
      airFrom: near && near.d <= 60 ? near.c.id : '',
      where: g.addr || '',
    });
    added++;
  }
  fs.writeFileSync(OUT, JSON.stringify({
    v: 1, at: new Date().toISOString(),
    names: { gd: 'Golfdigg', agl: 'AGL(타이거 GDS)' },
    basis: '4인 18홀 1인 가격(그린피 + 캐디피 + 카트비, 카트는 2명이 1대). 판매처 공개 요금표 값(날짜별 빈자리·가격 아님)',
    src: { gd: gd.at || '', agl: agl.at || '' }, fx: fx.THB ? { THB: fx.THB } : {},
    courses: sellers,
  }));
  golf.sellersAt = new Date().toISOString();
  fs.writeFileSync(GOLF, JSON.stringify(golf));
  const n = Object.keys(gd.list).length;
  console.log(`판매처 붙이기: Golfdigg ${n}곳 중 몽키트래블 골프장과 짝 ${matched}곳, 새 골프장 ${added}곳 더함, 애매해서 보류 ${held.length}곳${held.length ? `(${held.join(', ')})` : ''} (합계까지 계산된 곳 ${Object.values(sellers).flat().filter((x) => x.krwWd).length}건) · AGL 골프장 ${Object.keys(agl.clubs || {}).length}곳 중 짝지어 티타임 붙인 곳 ${aglN}곳`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
