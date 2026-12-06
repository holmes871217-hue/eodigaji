// Deemples(동남아 골프 예약, deemples.com) 나라별 공개 가격표에서 골프장별 평일·주말 그린피·필수 카트·캐디비를 모아
// tools/golf/data/deemples.json 으로 저장한다.
// 2026-12-06 운영자: "우리는 비영리 목적의 수집이라 괜찮아 수집해와"
//  - 이용약관은 자동 수집(scraping·data mining)을 금지한다. 운영자가 놀픽은 비영리라며 수집을 지시함.
//  - robots.txt: "User-agent: * Allow: /"
// 어떻게(요청이 적게):
//  1) 나라별 가격표 화면 /golf-course-prices-<나라> (매일 갱신, "Prices updated …") 6장을 연다.
//  2) 골프장 좌표·전화·홈페이지는 골프장 화면(schema.org GolfCourse)에서 7일에 한 번만 읽는다(1.5초 간격).
// 1인 가격 규칙: 외국인이 낼 수 있는 요금(Thai ID·Resident·Member 전용 줄은 뺌) 중 오전(11시 전 시작) 최저가, 없으면 그날 최저가.
// 카트비 단위(대당/1인)는 Deemples 화면에 없다 → 같은 골프장의 Golfdigg 자료에 같은 금액·단위가 있을 때만 그 단위를 쓴다. 모르면 합계를 만들지 않는다.
// 실행: node tools/golf/deemples.mjs [--force]
import fs from 'node:fs';

const OUT = new URL('./data/deemples.json', import.meta.url);
const UA = 'Mozilla/5.0 (compatible; NolpickGolf/1.0; +https://holmes871217-hue.github.io/eodigaji/)';
const TTL = 7 * 864e5;
const BUDGET_MS = 20 * 60e3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const force = process.argv.includes('--force');
export const COUNTRIES = { thailand: '태국', malaysia: '말레이시아', singapore: '싱가포르', indonesia: '인도네시아', vietnam: '베트남', brunei: '브루나이' };

async function get(u) {
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(30000) });
      if (r.ok) return await r.text();
      if (r.status === 404 || r.status === 410) return null;
    } catch {}
    await sleep(2500 * (k + 1));
  }
  return null;
}
const dec = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const amt = (s) => { const m = /([A-Z]{3})\s*([\d,]+(?:\.\d+)?)/.exec(String(s)); return m ? { cur: m[1], v: Math.round(Number(m[2].replace(/,/g, ''))) } : null; };
/** "6:30 AM–1:30 PM" → 시작 시각(시, 0~24) */
const startHour = (p) => { const m = /(\d{1,2})(?::(\d\d))?\s*(AM|PM)/i.exec(String(p)); if (!m) return null; let h = Number(m[1]) % 12; if (/pm/i.test(m[3])) h += 12; return h + Number(m[2] || 0) / 60; };
const LOCAL_ONLY = /thai\s*(id|national|resident|citizen)|(?<!non[-\s]?)\bresident\b|member|local|senior|ladies|student|kid|junior/i;

/** 평일·주말 칸 하나 → [{label, period, cur, v}] (외국인 불가 줄 뺌) */
export function cellRates(cell) {
  const out = [];
  let label = '';
  for (const m of String(cell).matchAll(/<div class="pt-type-label">([\s\S]*?)<\/div>|<div class="pt-price-row">([\s\S]*?)<\/div>/g)) {
    if (m[1] != null) { label = dec(m[1]); continue; }
    const period = dec(/pt-period">([\s\S]*?)<\/span>/.exec(m[2])?.[1] || '');
    const a = amt(dec(/pt-amount">([\s\S]*?)<\/span>/.exec(m[2])?.[1] || ''));
    if (!a || !(a.v > 0)) continue;
    if (LOCAL_ONLY.test(label) && !/non[-\s]?(thai|resident|local)/i.test(label)) continue;
    out.push({ label, period, cur: a.cur, v: a.v });
  }
  return out;
}
/** 오전(11시 전 시작) 최저, 없으면 최저 */
export function pickRate(rates) {
  if (!rates.length) return null;
  const am = rates.filter((r) => { const h = startHour(r.period); return h == null || h < 11; });
  const list = am.length ? am : rates;
  return list.reduce((a, b) => (b.v < a.v ? b : a));
}
/** 부가 비용 목록 → { cart, caddie, inc(포함 항목 글), minPax } (모르면 null) */
export function addonsOf(html) {
  const s = String(html);
  const inc = dec(/pt-addon-incl">([\s\S]*?)<\/div>/.exec(s)?.[1] || '').replace(/^Incl:\s*/i, '');
  let cart = /golf\s*cart|buggy/i.test(inc) ? 0 : null, caddie = /cadd(y|ie)/i.test(inc) ? 0 : null;
  for (const m of s.matchAll(/<li>([\s\S]*?)<\/li>/g)) {
    const t = dec(m[1]);
    if (!/compulsory/i.test(t)) continue;
    const a = amt(t);
    if (!a) continue;
    if (/golf\s*cart|buggy/i.test(t) && cart == null) cart = a.v;
    else if (/cadd(y|ie)/i.test(t) && !/tip/i.test(t) && caddie == null) caddie = a.v;
  }
  const minPax = [...s.matchAll(/<ul class="pt-addon-minpax">([\s\S]*?)<\/ul>/g)].map((m) => dec(m[1])).join(' ');
  return { cart, caddie, inc, minPax };
}
/** 가격표 화면 → [{ name, url, slug, region, holes, rating, reviews, img, wd, we, cart, caddie, inc, minPax }] */
export function priceList(html) {
  const out = [];
  for (const m of String(html).matchAll(/<tbody class="pt-course"[^>]*>([\s\S]*?)<\/tbody>/g)) {
    const b = m[1];
    const a = /<a class="pt-course-name"\s+href="([^"]+)">([\s\S]*?)<\/a>/.exec(b);
    if (!a) continue;
    const url = a[1].replace(/\?.*$/, '');
    const wdCell = /<td class="pt-cell pt-cell-wd[^"]*">([\s\S]*?)<\/td>/.exec(b)?.[1] || '';
    const weCell = /<td class="pt-cell pt-cell-we[^"]*">([\s\S]*?)<\/td>/.exec(b)?.[1] || '';
    // 한 골프장이 여러 줄(tbody 안 tr)로 나뉜 경우도 칸을 모두 모은다
    const allWd = [...b.matchAll(/<td class="pt-cell pt-cell-wd[^"]*">([\s\S]*?)<\/td>/g)].flatMap((x) => cellRates(x[1]));
    const allWe = [...b.matchAll(/<td class="pt-cell pt-cell-we[^"]*">([\s\S]*?)<\/td>/g)].flatMap((x) => cellRates(x[1]));
    const wd = pickRate(allWd.length ? allWd : cellRates(wdCell)), we = pickRate(allWe.length ? allWe : cellRates(weCell));
    const rt = /pt-course-rating">\s*★\s*([\d.]+)[\s\S]*?\((\d+)\)/.exec(b);
    out.push({
      name: dec(a[2]), url, slug: url.split('/').pop(),
      region: dec(/pt-course-loc">([\s\S]*?)<\/span>/.exec(b)?.[1] || ''),
      holes: Number(/pt-course-holes">(\d+)H/.exec(b)?.[1]) || null,
      rating: rt ? Number(rt[1]) : null, reviews: rt ? Number(rt[2]) : null,
      img: /<img class="pt-course-img" src="([^"]+)"/.exec(b)?.[1] || '',
      cur: wd?.cur || we?.cur || '',
      wd: wd?.v ?? null, wdTime: wd?.period || '', wdLabel: wd?.label || '',
      we: we?.v ?? null, weTime: we?.period || '', weLabel: we?.label || '',
      ...addonsOf(b),
    });
  }
  return out;
}
export const updatedOf = (html) => dec(/Prices updated\s*([^<]+)</i.exec(String(html))?.[1] || '');

/** 골프장 화면의 schema.org GolfCourse → 좌표·전화·홈페이지 */
export function placeOf(html) {
  for (const m of String(html).matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      if (j['@type'] !== 'GolfCourse') continue;
      return { lat: Number(j.geo?.latitude) || null, lng: Number(j.geo?.longitude) || null, tel: j.telephone || '', web: /^https?:\/\//.test(j.sameAs || '') ? j.sameAs : '', addr: j.address?.streetAddress || '', photo: j.image || '' };
    } catch {}
  }
  return null;
}

async function main() {
  const cache = (() => { try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return { list: {}, place: {} }; } })();
  cache.place ||= {};
  const t0 = Date.now();
  const list = {};
  const upd = {};
  for (const [key, ko] of Object.entries(COUNTRIES)) {
    const html = await get(`https://deemples.com/golf-course-prices-${key}`);
    await sleep(1500);
    if (!html) { console.log(`  ${ko} 가격표 못 받음 — 저장본 유지`); for (const [k, v] of Object.entries(cache.list || {})) if (v.country === ko) list[k] = v; continue; }
    upd[ko] = updatedOf(html);
    const rows = priceList(html);
    for (const r of rows) list[r.url] = { ...r, country: ko };
    console.log(`  ${ko}: ${rows.length}곳 (Deemples 가격 갱신 ${upd[ko] || '알 수 없음'})`);
  }
  // 좌표(7일에 한 번)
  let fresh = 0;
  for (const url of Object.keys(list)) {
    const old = cache.place[url];
    if (!force && old && Date.now() - old.at < TTL) continue;
    if (Date.now() - t0 > BUDGET_MS) { console.log('시간 한도 — 좌표 나머지는 다음 실행 때'); break; }
    const p = placeOf(await get(url));
    await sleep(1500);
    if (p) { cache.place[url] = { at: Date.now(), ...p }; fresh++; } else if (old) old.at = Date.now() - TTL + 864e5;
  }
  for (const [url, v] of Object.entries(list)) Object.assign(v, cache.place[url] ? { lat: cache.place[url].lat, lng: cache.place[url].lng, tel: cache.place[url].tel, web: cache.place[url].web, addr: cache.place[url].addr } : {});
  for (const k of Object.keys(cache.place)) if (!list[k]) delete cache.place[k];
  cache.list = list; cache.updated = upd;
  cache.at = new Date().toISOString();
  cache.src = 'Deemples 나라별 공개 가격표(deemples.com/golf-course-prices-…)';
  fs.mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(cache));
  const all = Object.values(list);
  console.log(`Deemples 골프장 ${all.length}곳 · 평일 요금 ${all.filter((x) => x.wd).length}곳 · 카트비 ${all.filter((x) => x.cart != null).length}곳 · 캐디비 ${all.filter((x) => x.caddie != null).length}곳 · 좌표 ${all.filter((x) => x.lat).length}곳(새로 ${fresh})`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
