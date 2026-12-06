// Golfdigg(태국 골프 예약 플랫폼, golfdigg.com) 골프장 목록·공개 시작가·필수 비용을 모아 tools/golf/data/golfdigg.json 으로 저장한다.
// 2026-12-06 운영자 기획서 "NOLPICK 해외골프 최저가 검색 및 글로벌 골프 데이터 확장" Phase 1(태국 신규 판매처)
// 어떻게 모으나(누구나 보는 공개 화면만):
//  - robots.txt: "User-agent: * Allow: /", 이용약관(/en/terms-conditions)에 자동 수집 금지 조항 없음(2026-12-06 확인)
//  - 사이트맵 https://golfdigg.com/sitemap-courses.xml 의 골프장 화면을 한 곳씩(1.2초 간격) 열어
//    화면에 든 검색엔진용 자료(schema.org GolfCourse: 이름·전화·주소·좌표·사진·평점·"start from N THB")와
//    "Quick facts"(필수 카트비·캐디피)를 읽는다. 한국어 화면(/ko/)에서 한국어 이름도 읽는다.
//  - 내부 자료 주소(api.golfdigg.com)는 공개 문서가 없어 부르지 않는다. 그래서 날짜별 티타임 가격은 없다(C등급: 공개 시작가).
// 골프장마다 7일에 한 번만 다시 연다. 실행: node tools/golf/golfdigg.mjs [--force]
import fs from 'node:fs';

const OUT = new URL('./data/golfdigg.json', import.meta.url);
const UA = 'Mozilla/5.0 (compatible; NolpickGolf/1.0; +https://holmes871217-hue.github.io/eodigaji/)';
const TTL = 7 * 864e5;
const BUDGET_MS = 25 * 60e3; // 한 번에 25분까지만(다음 실행 때 이어서)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const force = process.argv.includes('--force');

async function get(u) {
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(30000) });
      if (r.ok) return await r.text();
      if (r.status === 404) return null;
    } catch {}
    await sleep(2000 * (k + 1));
  }
  return null;
}

/** 화면의 schema.org GolfCourse 자료 */
export function ldCourse(html) {
  for (const m of String(html).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      const g = (j['@graph'] || [j]).find((x) => x['@type'] === 'GolfCourse');
      if (g) return g;
    } catch {}
  }
  return null;
}
const num = (s) => { const n = Number(String(s ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };

/** "Quick facts" 원문(두 번 이스케이프된 문자열) → 글자 */
export function quickFacts(html) {
  const s = String(html);
  const i = s.indexOf('quickFacts\\":\\"');
  if (i < 0) return '';
  const rest = s.slice(i + 'quickFacts\\":\\"'.length);
  const end = rest.search(/(?<!\\)\\",\\"/);
  const raw = end < 0 ? rest.slice(0, 4000) : rest.slice(0, end);
  return raw
    .replace(/\\\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\\\"/g, '"').replace(/\\"/g, '"')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').trim();
}

/** 화면 자료의 평일·주말 그린피·홀·파·전장·홈페이지(이스케이프된 "키":"값") */
export function courseFields(html) {
  const s = String(html);
  const f = (k) => { const m = new RegExp(`\\\\"${k}\\\\":\\\\"([^"\\\\]*)\\\\"`).exec(s); return m ? m[1].trim() : ''; };
  const web = f('website');
  return { wd: num(f('greenFeeWD')), we: num(f('greenFeeWE')), holes: num(f('holes')), par: num(f('par')), len: f('length').replace(/[^\d,]/g, ''), web: /^https?:\/\//.test(web) ? web : '' };
}

/**
 * Quick facts 글에서 필수 비용 읽기. 모르면 null(지어내지 않음).
 * → { cart: 금액|0(포함)|null, cartUnit: 'cart'|'person'|null, caddie: 금액|0|null }
 */
export function feesOf(facts) {
  const t = String(facts || '');
  let cart = null, cartUnit = null, caddie = null;
  const c = /(?:golf\s*)?carts?(?:\s*fee)?\s*:?\s*(?:THB\s*)?([\d,]{2,6})\s*(?:THB|baht|฿)?\s*(?:\/|per)?\s*(cart|person|player|golfer|pax)?/i.exec(t);
  if (/carts?\s*(?:is\s*|are\s*)?included|includ\w*\s+(?:\w+\s+(?:and|&)\s+)?(?:golf\s*)?carts?\b|incl\.?\s*cart/i.test(t)) cart = 0;
  else if (c && num(c[1])) { cart = num(c[1]); cartUnit = c[2] ? (/cart/i.test(c[2]) ? 'cart' : 'person') : null; }
  const d = /cadd(?:y|ie)\s*(?:fee)?\s*:?\s*(?:THB\s*)?([\d,]{2,6})/i.exec(t.replace(/cadd(?:y|ie)\s*tips?[^\n]*/gi, ''));
  if (/cadd(?:y|ie)s?\s*(?:fee\s*)?(?:is\s*|are\s*)?included|includ\w*\s+(?:\w+\s+(?:and|&)\s+)?cadd/i.test(t)) caddie = 0;
  else if (d && num(d[1])) caddie = num(d[1]);
  if (cart != null && cart > 0 && !cartUnit) cart = null; // 대당인지 1인당인지 모르면 쓰지 않는다
  return { cart, cartUnit, caddie };
}

async function courseUrls() {
  const xml = (await get('https://golfdigg.com/sitemap-courses.xml')) || '';
  return [...new Set([...xml.matchAll(/<loc>(https:\/\/golfdigg\.com\/en\/courses\/[^<]+)<\/loc>/g)].map((m) => m[1].trim()))];
}

async function main() {
  const cache = (() => { try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return { list: {} }; } })();
  const urls = await courseUrls();
  console.log(`Golfdigg 사이트맵 골프장 ${urls.length}곳`);
  if (!urls.length) { console.log('사이트맵을 못 받아 이전 자료를 그대로 둔다'); return; }
  const t0 = Date.now();
  let fresh = 0, fail = 0;
  for (const url of urls) {
    const slug = url.split('/').pop();
    const old = cache.list[slug];
    if (!force && old && Date.now() - old.at < TTL) continue;
    if (Date.now() - t0 > BUDGET_MS) { console.log('시간 한도 — 나머지는 다음 실행 때'); break; }
    const html = await get(url);
    await sleep(1200);
    const g = html && ldCourse(html);
    if (!g) { fail++; if (old) old.at = Date.now() - TTL + 864e5; continue; }
    const ko = await get(url.replace('/en/courses/', '/ko/courses/'));
    await sleep(1200);
    const gk = ko && ldCourse(ko);
    const facts = quickFacts(html);
    const from = /start\s*from\s*([\d,]+)/i.exec(g.priceRange || '');
    cache.list[slug] = {
      at: Date.now(),
      url,
      name: g.name || '',
      ko: gk?.name && gk.name !== g.name ? gk.name : '',
      tel: g.telephone || '',
      addr: g.address?.streetAddress || '',
      loc: g.address?.addressLocality || '',
      cc: g.address?.addressCountry || '',
      lat: Number(g.geo?.latitude) || null,
      lng: Number(g.geo?.longitude) || null,
      from: from ? num(from[1]) : null,
      cur: g.priceCurrency || 'THB',
      img: (Array.isArray(g.image) ? g.image : [g.image]).filter(Boolean).slice(0, 4),
      rating: g.aggregateRating?.ratingValue ?? null,
      reviews: g.aggregateRating?.reviewCount ?? null,
      ...courseFields(html),
      facts: facts.slice(0, 1200),
      ...feesOf(facts),
    };
    fresh++;
  }
  // 사이트맵에서 빠진 골프장은 지운다(문 닫았거나 판매 중단)
  const live = new Set(urls.map((u) => u.split('/').pop()));
  for (const k of Object.keys(cache.list)) if (!live.has(k)) delete cache.list[k];
  cache.at = new Date().toISOString();
  cache.src = 'Golfdigg 공개 골프장 화면(golfdigg.com/en/courses/…)';
  fs.mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(cache));
  const all = Object.values(cache.list);
  console.log(`Golfdigg 새로 읽음 ${fresh}곳, 실패 ${fail}곳 · 전체 ${all.length}곳 · 시작가 ${all.filter((x) => x.from).length}곳 · 카트비 ${all.filter((x) => x.cart != null).length}곳 · 캐디피 ${all.filter((x) => x.caddie != null).length}곳`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
