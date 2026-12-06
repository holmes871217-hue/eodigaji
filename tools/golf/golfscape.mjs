// Golfscape(전 세계 골프 예약, golfscape.com) 골프장 공개 화면에서 놀픽 해외 나라 골프장의 이름·좌표·사진·평점·공개 시작가를 모아
// tools/golf/data/golfscape.json 으로 저장한다.
// 2026-12-06 운영자: "우리는 비영리 목적의 수집이라 괜찮아 수집해와"
//  - 이용약관(golfscape.com/terms)은 영리·경쟁 목적의 수집(spider, scrape)을 금지한다. 운영자가 놀픽은 비영리라며 수집을 지시함.
//  - robots.txt: "User-agent: * Allow: /", Content-Signal search=yes, ai-train=no(학습에는 쓰지 않음)
// 어떻게: 사이트맵(sitemap-EN.xml)에서 놀픽 해외 지역 골프장 화면만 골라 1.5초 간격으로 열고 schema.org GolfCourse 자료를 읽는다.
//  - priceRange("THB5,250.00")는 Golfscape 화면의 시작가. 캐디·카트 포함 여부가 화면에 없어 합계를 만들지 않는다(C등급: 공개 시작가).
// 골프장마다 7일에 한 번만 다시 연다. 실행: node tools/golf/golfscape.mjs [--force]
import fs from 'node:fs';

const OUT = new URL('./data/golfscape.json', import.meta.url);
const UA = 'Mozilla/5.0 (compatible; NolpickGolf/1.0; +https://holmes871217-hue.github.io/eodigaji/)';
const TTL = 7 * 864e5;
const BUDGET_MS = 20 * 60e3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const force = process.argv.includes('--force');
// 놀픽 해외 골프 나라(미국 본토 제외)의 Golfscape 지역 주소
const REGIONS = /^(bangkok|chiang-mai|chiang-rai|hua-hin|phuket|pattaya|krabi|thailand|da-nang|hanoi|ho-chi-minh-city|nha-trang|phu-quoc|vietnam|bali|batam|bintan|lombok|indonesia|johor|kuala-lumpur|langkawi|penang|sabah|kota-kinabalu|malaysia|singapore|cambodia|siem-reap|laos|china|hainan|japan|okinawa|taiwan|philippines|manila|cebu|clark|guam)-golf-courses$/;
// Golfscape 나라 이름 → 놀픽 나라
export const COUNTRY = { Thailand: '태국', Vietnam: '베트남', 'Viet Nam': '베트남', Indonesia: '인도네시아', Malaysia: '말레이시아', Singapore: '싱가포르', Cambodia: '캄보디아', Laos: '라오스', China: '중국', Japan: '일본', Taiwan: '대만', Philippines: '필리핀', Guam: '괌' };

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

/** 화면의 schema.org GolfCourse 자료(작은따옴표 script 태그도 읽음) */
export function ldCourse(html) {
  for (const m of String(html).matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      const g = (Array.isArray(j) ? j : j['@graph'] || [j]).find((x) => x && x['@type'] === 'GolfCourse');
      if (g) return g;
    } catch {}
  }
  return null;
}
/** "THB5,250.00" → { cur:'THB', from:5250 } · 모르면 null */
export function priceOf(s) {
  const m = /^\s*([A-Z]{3})\s*([\d,]+(?:\.\d+)?)\s*$/.exec(String(s || ''));
  if (!m) return null;
  const v = Number(m[2].replace(/,/g, ''));
  return v > 0 ? { cur: m[1], from: Math.round(v) } : null;
}
/** 화면 글의 "Par 72 6781 yards" · "18 Holes" */
export function layoutOf(html) {
  const t = String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const par = /\bPar\s+(\d{2})\b/.exec(t), holes = /\b(9|18|27|36|45|54)\s+Holes\b/i.exec(t);
  return { par: par ? Number(par[1]) : null, holes: holes ? Number(holes[1]) : null };
}

export function courseUrls(xml) {
  return [...new Set([...String(xml).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim()))]
    .filter((u) => { const p = new URL(u).pathname.split('/').filter(Boolean); return p.length >= 2 && REGIONS.test(p[0]) && !/-golf-courses$/.test(p[p.length - 1]); });
}

async function main() {
  const cache = (() => { try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return { list: {} }; } })();
  const urls = courseUrls((await get('https://golfscape.com/sitemap-EN.xml')) || '');
  console.log(`Golfscape 놀픽 해외 지역 골프장 화면 ${urls.length}곳`);
  if (!urls.length) { console.log('사이트맵을 못 받아 이전 자료를 그대로 둔다'); return; }
  const t0 = Date.now();
  let fresh = 0, fail = 0;
  for (const url of urls) {
    const old = cache.list[url];
    if (!force && old && Date.now() - old.at < TTL) continue;
    if (Date.now() - t0 > BUDGET_MS) { console.log('시간 한도 — 나머지는 다음 실행 때'); break; }
    const html = await get(url);
    await sleep(1500);
    const g = html && ldCourse(html);
    if (!g) { fail++; if (old) old.at = Date.now() - TTL + 864e5; continue; }
    const p = priceOf(g.priceRange);
    cache.list[url] = {
      at: Date.now(), url,
      name: String(g.name || '').trim(),
      country: g.address?.addressCountry || '',
      loc: g.address?.addressLocality || '',
      addr: g.address?.streetAddress || '',
      lat: Number(g.geo?.latitude) || null,
      lng: Number(g.geo?.longitude) || null,
      cur: p?.cur || g.currenciesAccepted || '',
      from: p?.from ?? null,
      img: (Array.isArray(g.image) ? g.image : [g.image]).filter(Boolean).slice(0, 4),
      // 평점은 10점 만점 → 놀픽은 5점 만점으로
      rating: Number(g.aggregateRating?.ratingValue) > 0 ? Math.round((Number(g.aggregateRating.ratingValue) / 2) * 10) / 10 : null,
      reviews: Number(g.aggregateRating?.reviewCount) || null,
      tel: g.telephone || '',
      web: /^https?:\/\//.test(g.sameAs || '') ? g.sameAs : '',
      ...layoutOf(html),
    };
    fresh++;
  }
  const live = new Set(urls);
  for (const k of Object.keys(cache.list)) if (!live.has(k)) delete cache.list[k];
  cache.at = new Date().toISOString();
  cache.src = 'Golfscape 공개 골프장 화면(golfscape.com/…-golf-courses/…)';
  fs.mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(cache));
  const all = Object.values(cache.list);
  const by = {};
  for (const x of all) by[x.country] = (by[x.country] || 0) + 1;
  console.log(`Golfscape 새로 읽음 ${fresh}곳, 실패 ${fail}곳 · 전체 ${all.length}곳 · 시작가 ${all.filter((x) => x.from).length}곳 · 나라별 ${JSON.stringify(by)}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
