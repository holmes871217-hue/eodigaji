// 12개 나라 골프장 예약 정보 목록(app/data/golf-directory.json)을 만든다.
// 재료(모두 실제로 모은 값만 쓴다. 없는 값은 비워 둔다):
//  - tools/golf/data/courses-osm.json  : 오픈스트리트맵 골프장 이름·위치·홈페이지·전화
//  - app/data/golf.json courses        : 몽키트래블 골프장(가격·예약 링크)
//  - app/data/golf-teetimes.json       : 공식 예약 시스템 티타임(Good Drive · SOFTCOM)
//  - app/data/golf-gora.json           : 라쿠텐 GORA 가격·빈자리(열쇠가 있을 때만 생김)
//  - tools/golf/data/booking-scan.json : 홈페이지에서 찾은 예약 시스템
//  - app/data/golf-sellers.json        : 다른 판매처(Golfdigg 공개 요금표, tools/golf/sellers.mjs)
// 등급
//  A 티타임·가격·남은 자리·예약 링크를 공식 예약 시스템에서 자동으로 받음
//  B 가격과 예약 링크가 있음(티타임은 자동 아님: 라쿠텐 GORA 날짜별 최저가·빈자리 상태, 또는 몽키트래블 상품가)
//  C 온라인 예약 화면 링크만 찾음(가격은 그 화면에서 확인)
//  D 홈페이지나 전화만 있음(문의 문구로 직접 문의)
//  E 위치만 확인됨
// 실행: node tools/golf/build-directory.mjs
import fs from 'node:fs';
import { COUNTRIES } from './courses-osm.mjs';
import { SYSTEMS } from './booking-scan.mjs';

const rd = (u, d) => { try { return JSON.parse(fs.readFileSync(new URL(u, import.meta.url), 'utf8')); } catch { return d; } };
const osm = rd('./data/courses-osm.json', { countries: {} });
const golf = rd('../../app/data/golf.json', { courses: [] });
const tee = rd('../../app/data/golf-teetimes.json', { courses: {} });
const gora = rd('../../app/data/golf-gora.json', { courses: {} });
const scan = rd('./data/booking-scan.json', { sites: {} });
const sellers = rd('../../app/data/golf-sellers.json', { courses: {} });
const KO2CC = Object.fromEntries(Object.entries(COUNTRIES).map(([k, v]) => [v, k]));
const SYS_NAME = Object.fromEntries([...SYSTEMS.map((s) => [s.sys, s.name]), ['own', '자체 온라인 예약'], ['mt', '몽키트래블(예약 대행)'], ['golfdigg', 'Golfdigg'], ['deemples', 'Deemples'], ['golfscape', 'Golfscape']]);
const SELLER_SYS = { gd: 'golfdigg', dm: 'deemples', gs: 'golfscape' };

// 몽키트래블 골프장만(판매처에서 더한 골프장 gd-… 은 따로)
const mtById = new Map((golf.courses || []).filter((c) => /^mt-/.test(c.id)).map((c) => [c.id, c]));
const gdOnly = (golf.courses || []).filter((c) => c.seller && Number.isFinite(c.lat));
const usedGd = new Set();
const km = (a, b) => { const R = 6371, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lng - a.lng) * r; const x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const goraByMt = new Map(), goraByOsm = new Map();
for (const [gid, g] of Object.entries(gora.courses || {})) {
  if (g.mt) goraByMt.set(g.mt, [gid, g]);
  if (g.osm) goraByOsm.set(g.osm, [gid, g]);
}
const goraMin = (g) => {
  const vals = Object.values(g.days || {}).map((d) => d[0]).filter((x) => x > 0);
  return vals.length ? Math.min(...vals) : null;
};

const rows = [];
const usedMt = new Set();
function add(base) {
  const mt = base.mt ? mtById.get(base.mt) : null;
  const tt = base.mt ? tee.courses?.[base.mt] : null;
  const gp = (base.mt && goraByMt.get(base.mt)) || goraByOsm.get(base.id) || null;
  const sc = base.web ? scan.sites?.[base.web] : null;
  let grade = 'E', sys = '', book = '', price = null, cur = '', note = '';
  if (base.web || base.phone) grade = 'D';
  if (sc?.ok && sc.sys) { grade = 'C'; sys = sc.sys; book = sc.book; }
  if (mt && !mt.price && mt.url && grade !== 'C') { grade = 'C'; sys = 'mt'; book = mt.url; }
  if (mt?.price) { grade = 'B'; if (!sys) sys = 'mt'; price = mt.price; cur = 'KRW'; if (!book) book = mt.url; }
  if (gp && goraMin(gp[1])) { grade = 'B'; sys = 'gora'; book = gp[1].url || book; price = goraMin(gp[1]); cur = 'JPY'; note = `gora:${gp[0]}`; }
  // 다른 판매처(Golfdigg·Deemples 공개 요금표, Golfscape 시작가): 가격 + 예약 링크 → B. 몽키트래블만 있던 곳은 몽키트래블 없이도 예약할 길이 생긴다
  // 가격 없는 판매처 줄은 B 로 올리지 않는다(2026-12-21부터 매일 점검 실패하던 원인)
  const sl = (sellers.courses?.[base.mt] || []).filter((x) => x.url && SELLER_SYS[x.s] && (x.wd || x.we || x.from) > 0).sort((a, b) => (a.wd ? 0 : 1) - (b.wd ? 0 : 1))[0];
  if (sl && grade !== 'A' && (grade !== 'B' || sys === 'mt')) { grade = 'B'; sys = SELLER_SYS[sl.s]; book = sl.url; price = sl.wd || sl.we || sl.from || null; cur = sl.cur || 'THB'; note = sl.s; }
  if (tt && Object.keys(tt.days || {}).length && !tt.stale) { grade = 'A'; sys = tt.sys; book = tt.url; cur = tt.cur || cur; price = null; }
  rows.push([
    base.id, base.cc, base.name, base.local || '', base.lat, base.lng, grade, sys, book || '', base.web || '', base.phone || '',
    base.holes || mt?.holes || null, base.mt || '', base.city || mt?.city || '', price, cur, note,
    gp ? gp[1].days : null,
  ]);
}

for (const [cc, v] of Object.entries(osm.countries || {})) {
  for (const c of v.courses || []) {
    if (c.mt && usedMt.has(c.mt)) c.mt = ''; // 몽키트래블 골프장 하나에 지도 점 하나만
    if (c.mt) usedMt.add(c.mt);
    // 지도 골프장 가까이(0.8km) 판매처에서 더한 골프장이 있으면 같은 곳으로 본다(카드 id 를 mt 자리에)
    if (!c.mt && Number.isFinite(c.lat)) {
      const g = gdOnly.filter((x) => !usedGd.has(x.id)).map((x) => [x, km(c, x)]).filter(([, d]) => d <= 0.8).sort((a, b) => a[1] - b[1])[0];
      if (g) { usedGd.add(g[0].id); add({ ...c, cc, mt: g[0].id, holes: c.holes || g[0].holes }); continue; }
    }
    add({ ...c, cc });
  }
}
// 지도 목록에 없는 몽키트래블 골프장도 넣는다(이름·위치·가격은 몽키트래블 값)
for (const c of golf.courses || []) {
  if (usedMt.has(c.id) || usedGd.has(c.id) || !Number.isFinite(c.lat)) continue;
  const cc = KO2CC[c.country];
  if (!cc) continue;
  add({ id: c.id, cc, name: c.name, local: c.nameEn || '', lat: c.lat, lng: c.lng, web: c.web || '', phone: c.tel || '', holes: c.holes, mt: c.id, city: c.city });
}

const gOrder = { A: 0, B: 1, C: 2, D: 3, E: 4 };
rows.sort((a, b) => gOrder[a[6]] - gOrder[b[6]] || a[2].localeCompare(b[2]));
const stats = {};
for (const cc of Object.keys(COUNTRIES)) stats[cc] = { A: 0, B: 0, C: 0, D: 0, E: 0, n: 0, osmAt: osm.countries?.[cc]?.at || '' };
for (const r of rows) { stats[r[1]][r[6]]++; stats[r[1]].n++; }
// 몽키트래블 대체 준비도: 몽키트래블에 있는 골프장 중 몽키트래블 말고도 예약 길(공식 티타임·GORA·홈페이지 예약 화면)이 있는 곳
// 목표: 이 비율을 높여 몽키트래블 없이도 예약이 되게 한 뒤 몽키트래블을 뺀다(운영자 2026-12-05).
for (const r of rows) {
  if (!/^mt-/.test(r[12] || '')) continue;
  const s = stats[r[1]];
  s.mtN = (s.mtN || 0) + 1;
  if (r[7] && r[7] !== 'mt' && r[8]) s.mtAlt = (s.mtAlt || 0) + 1;
}

const out = {
  v: 1, at: new Date().toISOString(),
  fields: ['id', 'cc', 'name', 'local', 'lat', 'lng', 'grade', 'sys', 'book', 'web', 'phone', 'holes', 'mt', 'city', 'price', 'cur', 'note', 'goraDays'],
  countries: COUNTRIES, sysNames: SYS_NAME, stats,
  sources: {
    osm: osm.at || '', mt: (golf.sources || []).find((s) => s.id === 'mt')?.at || golf.updatedAt || '',
    tee: tee.at || '', gora: gora.at || '', scan: scan.at || '', sellers: sellers.at || '',
  },
  rows,
};
fs.writeFileSync(new URL('../../app/data/golf-directory.json', import.meta.url), JSON.stringify(out));
console.log(`골프장 예약 정보 ${rows.length}곳`);
for (const [cc, s] of Object.entries(stats)) console.log(`  ${COUNTRIES[cc]}: ${s.n}곳  A${s.A} B${s.B} C${s.C} D${s.D} E${s.E}`);
