// 일본 골프장 날짜별 가격·빈자리·예약 링크: 라쿠텐 GORA 공식 API(Rakuten Web Service, 무료, 가입 필요)
//  - 열쇠: GitHub 비밀값 RAKUTEN_APP_ID(UUID) · RAKUTEN_ACCESS_KEY(pk_…). 없으면 아무것도 하지 않고 끝난다.
//  - 라쿠텐 앱 설정의 "Allowed websites" 에 https://holmes871217-hue.github.io 를 넣어야 한다(Origin/Referer 로 보냄).
//  - 주소·입력값은 공개 프로젝트 k-sbro/rakuten-gora-golf(MIT), mrslbt/rakuten-mcp(MIT)가 2026년에 실제로 확인한 것을 따랐다.
//    GoraPlanSearch/20170623: areaCode(1~47)·playDate 로 그날 예약 가능한 플랜(가격·시간대·빈자리 상태·예약 주소)을 준다.
//  - 빈자리 상태(stockStatus) 1~4 = 바로 예약 가능, 5 = 요청 예약, 6 = 대기. 값은 받은 그대로 쓰고 만들지 않는다.
//  - 좌표는 옛 일본 측지계라 세계 좌표로 바꾼 뒤 골픽 일본 골프장(몽키트래블)·지도 목록과 1.5km 안이면 같은 곳으로 묶는다.
// 실행: RAKUTEN_APP_ID=… RAKUTEN_ACCESS_KEY=… node tools/golf/gora.mjs   → app/data/golf-gora.json
import fs from 'node:fs';
import { haversineKm } from './lib.mjs';

const APP = process.env.RAKUTEN_APP_ID || '';
const KEY = process.env.RAKUTEN_ACCESS_KEY || '';
const ORIGIN = process.env.RAKUTEN_ORIGIN || 'https://holmes871217-hue.github.io';
const MAX_CALLS = Number(process.env.GORA_MAX_CALLS || 2500); // 하루 날짜 8개 안팎 × 47개 지역(초당 1번 이하)
const OUT = new URL('../../app/data/golf-gora.json', import.meta.url);
const GOLF = new URL('../../app/data/golf.json', import.meta.url);
const OSM = new URL('./data/courses-osm.json', import.meta.url);
const API = 'https://openapi.rakuten.co.jp/engine/api/Gora/GoraPlanSearch/20170623';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

/** 옛 일본 측지계(Tokyo datum) → 세계 측지계(WGS84) 근사 변환(오차 수 m) */
export function tokyoToWgs(lat, lng) {
  return { lat: lat - 0.00010695 * lat + 0.000017464 * lng + 0.0046017, lng: lng - 0.000046038 * lat - 0.000083043 * lng + 0.01004 };
}

/** 조회할 날짜: 오늘(한국) 기준 after 일 뒤(기본 14일)부터 첫 수요일과 첫 토요일 */
export function refDates(now = new Date(), after = 14) {
  const base = new Date(now.getTime() + 9 * 3600e3);
  base.setUTCHours(0, 0, 0, 0);
  const out = [];
  for (const dow of [3, 6]) {
    const d = new Date(base.getTime() + after * 864e5);
    while (d.getUTCDay() !== dow) d.setUTCDate(d.getUTCDate() + 1);
    out.push(d.toISOString().slice(0, 10));
  }
  return out.sort();
}

/** 해외 가격 기준일 전체: 2주 안쪽 수·토(내일부터 1주, 2주째) + 2주 뒤부터 5개월까지 달마다 첫 수요일·토요일.
 *  2026-12-29 운영자 "해외는 미리 예약을 하는 경우가 많으니까 5개월을 기준으로 잡아서 가져오고", "2주 안쪽 날짜도 가격 나오게 해줘" */
export function horizonDates(now = new Date(), months = 5) {
  const out = new Set([...refDates(now, 1), ...refDates(now, 8)]);
  const step = months > 1 ? (months * 30 - 14) / (months - 1) : 0; // 마지막 기준일이 약 5개월(150일) 뒤가 되게
  for (let k = 0; k < months; k++) for (const d of refDates(new Date(now.getTime() + Math.round(k * step) * 864e5))) out.add(d);
  return [...out].sort();
}

/** 한 골프장 노드 → 그날 요약 [최저가, 바로예약 플랜 수, 요청예약 플랜 수, [[플랜명, 1인 가격, 시간대, 상태, 예약주소, 점심, 카트, 캐디]…싼 3개]] */
export function summarize(node) {
  const plans = [];
  for (const e of node.planInfo || []) {
    const p = e?.plan || e || {};
    const call = p.callInfo || {};
    const price = Number(p.price);
    const st = Number(call.stockStatus);
    if (!(price > 0) || !Number.isFinite(st)) continue;
    plans.push([String(p.planName || '').slice(0, 60), price, String(p.startTimeZone || ''), st, String(call.reservePageUrlPC || ''), String(p.lunch || ''), String(p.cart || ''), String(p.caddie || '')]);
  }
  const open = plans.filter((p) => p[3] >= 1 && p[3] <= 4).sort((a, b) => a[1] - b[1]);
  const req = plans.filter((p) => p[3] === 5);
  if (!open.length && !req.length) return null;
  return [open.length ? open[0][1] : null, open.length, req.length, open.slice(0, 3)];
}

async function call(params) {
  const qs = new URLSearchParams({ applicationId: APP, accessKey: KEY, format: 'json', formatVersion: '1', ...params });
  for (let t = 0; t < 3; t++) {
    const r = await fetch(`${API}?${qs}`, { headers: { Origin: ORIGIN, Referer: ORIGIN + '/', 'User-Agent': 'NolpickGolf/1.0' }, signal: AbortSignal.timeout(20000) });
    const text = await r.text();
    if (r.ok) return JSON.parse(text);
    if (r.status === 404 && /not_found|データが存在/.test(text)) return { Items: [], pageCount: 0 };
    if ([429, 500, 502, 503].includes(r.status)) { await sleep(2000 * (t + 1)); continue; }
    throw new Error(`라쿠텐 ${r.status} ${text.slice(0, 200)}`);
  }
  throw new Error('라쿠텐 응답 없음(여러 번 실패)');
}

async function main() {
  if (!APP || !KEY) { log('RAKUTEN_APP_ID / RAKUTEN_ACCESS_KEY 없음 → 건너뜀(가입 후 GitHub 비밀값에 넣으면 작동)'); return; }
  const golf = JSON.parse(fs.readFileSync(GOLF, 'utf8'));
  const mt = (golf.courses || []).filter((c) => c.country === '일본' && Number.isFinite(c.lat));
  const osm = fs.existsSync(OSM) ? (JSON.parse(fs.readFileSync(OSM, 'utf8')).countries?.JP?.courses || []) : [];
  // 날짜: 해외 티 가격과 같은 기준일(2주 안쪽 + 5개월까지, horizonDates). 3주 안쪽은 매일, 나머지는 날마다 2개씩 돌아가며 받는다
  // (2026-12-29 운영자 "해외는 … 5개월을 기준으로", 라쿠텐 GORA 도 같이)
  const all = horizonDates();
  const soon = new Date(Date.now() + 9 * 3600e3 + 21 * 864e5).toISOString().slice(0, 10);
  const far = all.filter((d) => d > soon);
  const rest = [];
  for (let i = 0; i < far.length; i += 2) rest.push(far.slice(i, i + 2));
  const dayNo = Math.floor((Date.now() + 9 * 3600e3) / 864e5);
  const dates = [...all.filter((d) => d <= soon), ...(rest.length ? rest[dayNo % rest.length] : [])];
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null;
  const courses = {};
  let calls = 0, errors = 0;
  outer: for (const date of dates) {
    for (let area = 1; area <= 47; area++) {
      for (let page = 1; page <= 30; page++) {
        if (calls >= MAX_CALLS) { log(`호출 한도 ${MAX_CALLS}번에서 멈춤`); break outer; }
        calls++;
        let j;
        try { j = await call({ areaCode: String(area), playDate: date, hits: '30', page: String(page), sort: 'price' }); }
        catch (e) { errors++; log(`  ${date} 지역 ${area} ${page}쪽 실패:`, e.message); if (/401|403|wrong_parameter|not allowed/i.test(e.message)) break outer; break; }
        for (const w of j.Items || []) {
          const n = w.Item || w;
          const id = n.golfCourseId;
          if (!id) continue;
          const s = summarize(n);
          let c = courses[id];
          if (!c) {
            const la = Number(n.latitude), ln = Number(n.longitude);
            const pos = Number.isFinite(la) && Number.isFinite(ln) && la ? tokyoToWgs(la, ln) : null;
            c = courses[id] = { n: n.golfCourseName || '', pref: n.prefecture || '', url: n.reserveCalUrlPC || '', img: n.golfCourseImageUrl || '', ev: Number(n.evaluation) || null, days: {} };
            if (pos) { c.lat = +pos.lat.toFixed(6); c.lng = +pos.lng.toFixed(6); }
          }
          if (s) c.days[date] = s;
        }
        if (!j.pageCount || page >= j.pageCount) break;
        await sleep(1100);
      }
      await sleep(1100);
    }
  }
  // 골픽 목록과 묶기
  let linkedMt = 0, linkedOsm = 0;
  for (const c of Object.values(courses)) {
    if (!Number.isFinite(c.lat)) continue;
    let b = null, bd = 1.5;
    for (const m of mt) { const d = haversineKm(m, c); if (d < bd) { bd = d; b = m; } }
    if (b) { c.mt = b.id; linkedMt++; }
    b = null; bd = 1.5;
    for (const o of osm) { const d = haversineKm(o, c); if (d < bd) { bd = d; b = o; } }
    if (b) { c.osm = b.id; linkedOsm++; }
  }
  // 오늘 받지 않은 기준일은 지난 값을 그대로 둔다
  for (const [id, pc] of Object.entries(prev?.courses || {})) {
    for (const [d, v] of Object.entries(pc.days || {})) {
      if (!all.includes(d) || dates.includes(d)) continue;
      const c = courses[id] ||= { ...pc, days: {} };
      if (!c.days[d]) c.days[d] = v;
    }
  }
  const n = Object.keys(courses).length;
  if (!n) { log(`받은 골프장 없음(호출 ${calls}, 오류 ${errors}) → 이전 파일 유지`); process.exit(errors ? 1 : 0); }
  fs.writeFileSync(OUT, JSON.stringify({ v: 1, at: new Date().toISOString(), src: '라쿠텐 GORA 공식 API', credit: 'Supported by Rakuten Developers', dates: all, courses }));
  log(`라쿠텐 GORA: 호출 ${calls}번, 오류 ${errors}, 골프장 ${n}곳 (몽키트래블과 같은 곳 ${linkedMt}, 지도 목록과 같은 곳 ${linkedOsm}), 날짜 ${dates.join(', ')}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
