// 가수별 공연 수집기(KOPIS 공연예술통합전산망, 대중음악 CCCD). 기존 아동 공연 수집(tools/collect.mjs)은 건드리지 않는다.
//  1) 예정 공연: 오늘~180일, 대중음악 전부 → 상세(출연진·가격·시간·예매처·포스터) → 공연장 좌표(카카오) → app/data/concerts.json
//  2) 지난 공연: 2023-01 부터 달마다 목록 → app/data/concerts-past.json (출연진은 상세를 하루 정해진 수만큼 채워 간다)
//  3) 바뀐 것 기록: 처음 본 날(first), 날짜 바뀜(chg), 목록에서 빠짐(gone) → 앱의 "새 공연·일정 변경" 소식과 알림에 쓴다
// 키는 출력하지 않는다. 사용: node tools/concert/collect-concerts.mjs [--detail-max N]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const APP = `${ROOT}app/`;
const DATA = `${ROOT}tools/concert/data/`;
mkdirSync(DATA, { recursive: true });
const env = { ...process.env };
try { for (const l of readFileSync(`${ROOT}.env`, 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch { /* .env 없음 */ }
if (!env.KOPIS_KEY) { console.log('KOPIS_KEY 가 없어요'); process.exit(1); }
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const DETAIL_MAX = arg('--detail-max', 2500);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const kst = () => new Date(Date.now() + 9 * 3600e3);
const ymd = (d) => d.toISOString().slice(0, 10);
const compact = (s) => s.replace(/-/g, '');
const dot = (s) => (s ? s.replace(/\./g, '-') : '');
const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const field = (b, t) => unesc((b.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`))?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').trim());
const calls = { kopisList: 0, kopisDetail: 0, kakao: 0, fail: 0 };

async function kopis(path, params, kind = 'kopisList') {
  const q = new URLSearchParams({ service: env.KOPIS_KEY, ...params });
  for (let i = 1; i <= 3; i++) {
    calls[kind]++;
    try {
      const r = await fetch(`https://kopis.or.kr/openApi/restful/${path}?${q}`, { signal: AbortSignal.timeout(30000) });
      const t = await r.text();
      if (r.ok && /<dbs/.test(t)) return t.match(/<db>[\s\S]*?<\/db>/g) || [];
    } catch { /* 다시 시도 */ }
    await sleep(2000 * i);
  }
  calls.fail++;
  throw new Error(`KOPIS ${path} 실패`);
}
const brief = (b) => ({ id: field(b, 'mt20id'), t: field(b, 'prfnm'), from: dot(field(b, 'prfpdfrom')), to: dot(field(b, 'prfpdto')), v: field(b, 'fcltynm'), area: field(b, 'area'), g: field(b, 'genrenm'), st: field(b, 'prfstate'), poster: field(b, 'poster').replace(/^https?:\/\/(www\.)?kopis\.or\.kr/, 'https://kopis.or.kr') });
async function listRange(from, to) {
  const out = [];
  for (let p = 1; p <= 60; p++) {
    const rows = await kopis('pblprfr', { stdate: compact(from), eddate: compact(to), cpage: String(p), rows: '100', shcate: 'CCCD' });
    out.push(...rows.map(brief));
    if (rows.length < 100) break;
    await sleep(120);
  }
  return out;
}

const today = ymd(kst());
const until = ymd(new Date(kst().getTime() + 180 * 864e5));
const prev = readJson(`${APP}data/concerts.json`, { shows: [] });
const prevById = new Map((prev.shows || []).map((s) => [s.id, s]));
const cache = readJson(`${DATA}details.json`, {}); // id → {cast, price, time, links, at}
const pastState = readJson(`${DATA}past-state.json`, { months: {} });
const venueCache = { ...(readJson(`${APP}data/venues.json`, {}).venues || {}), ...readJson(`${DATA}venues.json`, {}) };

// ── 1) 예정 공연 ─────────────────────────────────────────────
console.log(`· 예정 공연 목록 ${today} ~ ${until}`);
const upcoming = (await listRange(today, until)).filter((s) => s.id && s.from && (s.to || s.from) >= today);
const seenIds = new Set();
const shows = [];
for (const s of upcoming) { if (seenIds.has(s.id)) continue; seenIds.add(s.id); shows.push(s); }
console.log(`  ${shows.length}건`);

async function detail(id) {
  const rows = await kopis(`pblprfr/${id}`, {}, 'kopisDetail');
  const b = rows[0] || '';
  const links = (b.match(/<relate>[\s\S]*?<\/relate>/g) || []).map((x) => ({ n: field(x, 'relatenm'), u: field(x, 'relateurl').replace(/^http:\/\//, 'https://') })).filter((x) => /^https:\/\//.test(x.u));
  return { cast: field(b, 'prfcast'), price: field(b, 'pcseguidance'), time: field(b, 'dtguidance'), links, ent: field(b, 'entrpsnm'), age: field(b, 'prfage'), at: today };
}
let detailUsed = 0;
// 예정 공연: 처음 보는 공연, 또는 7일 넘게 지난 상세는 다시 받는다(예매처·가격이 늦게 붙는 경우가 많다)
for (const s of shows) {
  const c = cache[s.id];
  const stale = !c || (Date.parse(today) - Date.parse(c.at || '2000-01-01')) / 864e5 >= 7;
  if (!stale || detailUsed >= DETAIL_MAX) continue;
  try { cache[s.id] = await detail(s.id); detailUsed++; } catch (e) { console.log(`  상세 실패 ${s.id}`); }
  await sleep(100);
}

// 공연장 좌표(카카오). 못 찾으면 좌표 없이 둔다(이동시간은 "알 수 없음")
const AREA2 = (a) => ({ 충청북도: '충북', 충청남도: '충남', 경상북도: '경북', 경상남도: '경남', 전라북도: '전북', 전라남도: '전남', 전북특별자치도: '전북', 강원특별자치도: '강원', 제주특별자치도: '제주' }[a] || String(a || '').slice(0, 2));
async function geo(area, venue) {
  const key = `${area}|${venue}`;
  if (key in venueCache) return venueCache[key];
  if (!env.KAKAO_REST_KEY) return null;
  calls.kakao++;
  try {
    const name = venue.replace(/\s*[\[(].*?[\])]\s*/g, ' ').replace(/\s+/g, ' ').trim();
    const r = await fetch(`https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(name)}&size=5`, { headers: { Authorization: `KakaoAK ${env.KAKAO_REST_KEY}` } });
    const j = await r.json();
    const pre = AREA2(area) === '광주' ? '전남광주' : AREA2(area);
    const hit = (j.documents || []).find((d) => !pre || (d.address_name || '').startsWith(pre)) || null;
    venueCache[key] = hit ? { lat: Number(hit.y), lng: Number(hit.x), addr: hit.road_address_name || hit.address_name } : null;
  } catch { return null; }
  await sleep(60);
  return venueCache[key];
}

const out = [];
for (const s of shows) {
  const c = cache[s.id] || {};
  const g = await geo(s.area, s.v);
  const p = prevById.get(s.id);
  const row = { id: s.id, t: s.t, g: s.g, from: s.from, to: s.to || s.from, st: s.st, v: s.v, area: AREA2(s.area), poster: s.poster || '',
    ...(g ? { lat: g.lat, lng: g.lng, addr: g.addr } : {}),
    ...(c.cast ? { cast: c.cast } : {}), ...(c.price ? { price: c.price } : {}), ...(c.time ? { time: c.time } : {}), ...(c.links?.length ? { links: c.links } : {}),
    first: p?.first || today };
  // 날짜가 바뀐 공연(일정 변경) 기록
  if (p && (p.from !== row.from || p.to !== row.to)) row.chg = { at: today, from: p.from, to: p.to };
  else if (p?.chg && (Date.parse(today) - Date.parse(p.chg.at)) / 864e5 <= 14) row.chg = p.chg;
  out.push(row);
}
// 지난번에 있었는데 이번 목록에서 빠진 앞으로의 공연: 취소됐을 수 있어 14일 동안 "목록에서 빠짐"으로 남긴다(단정하지 않음)
for (const p of prev.shows || []) {
  if (seenIds.has(p.id) || (p.to || p.from) < today) continue;
  const since = p.gone || today;
  if ((Date.parse(today) - Date.parse(since)) / 864e5 > 14) continue;
  out.push({ ...p, gone: since });
}
out.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.id < b.id ? -1 : 1));
const newToday = out.filter((s) => s.first === today && prevById.size).length;

// ── 2) 지난 공연(2023-01 부터 달마다) ──────────────────────────
const PAST_FROM = '2023-01';
const past = new Map((readJson(`${APP}data/concerts-past.json`, { shows: [] }).shows || []).map((r) => [r[0], r]));
const months = [];
for (let d = new Date(`${PAST_FROM}-01T00:00:00Z`); ymd(d) < today; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(ymd(d).slice(0, 7));
const thisMonth = today.slice(0, 7);
const lastMonth = months[months.length - 2];
let monthCalls = 0;
for (const m of months) {
  if (pastState.months[m] && m !== thisMonth && m !== lastMonth) continue; // 끝난 달은 한 번만
  const first = `${m}-01`;
  const end = new Date(`${first}T00:00:00Z`); end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0);
  const to = ymd(end) < today ? ymd(end) : ymd(new Date(Date.parse(today) - 864e5));
  if (to < first) continue;
  try {
    const rows = await listRange(first, to);
    for (const s of rows) {
      if (!s.id || (s.to || s.from) >= today) continue; // 아직 안 끝난 공연은 예정 공연 쪽
      const c = cache[s.id];
      past.set(s.id, [s.id, s.t, s.from, s.to || s.from, s.v, AREA2(s.area), c?.cast || '', s.g]);
    }
    pastState.months[m] = today;
    monthCalls++;
  } catch (e) { console.log(`  ${m} 실패: ${e.message}`); }
  await sleep(150);
}
// 지난 공연 출연진 채우기(최근 것부터, 남은 상세 한도만큼)
const needCast = [...past.values()].filter((r) => !cache[r[0]]).sort((a, b) => (a[2] < b[2] ? 1 : -1));
let pastDetail = 0;
for (const r of needCast) {
  if (detailUsed >= DETAIL_MAX) break;
  try { cache[r[0]] = await detail(r[0]); detailUsed++; pastDetail++; r[6] = cache[r[0]].cast || ''; } catch { /* 다음에 */ }
  await sleep(100);
}
for (const r of past.values()) if (!r[6] && cache[r[0]]?.cast) r[6] = cache[r[0]].cast;
const pastRows = [...past.values()].sort((a, b) => (a[2] < b[2] ? -1 : 1));

// ── 3) 저장 ─────────────────────────────────────────────────
const SRC = 'KOPIS 공연예술통합전산망(대중음악)';
writeFileSync(`${APP}data/concerts.json`, JSON.stringify({ at: new Date().toISOString(), src: SRC, range: [today, until], calls, shows: out }));
writeFileSync(`${APP}data/concerts-past.json`, JSON.stringify({ at: new Date().toISOString(), src: SRC, from: `${PAST_FROM}-01`, cols: ['id', 't', 'from', 'to', 'v', 'area', 'cast', 'g'], shows: pastRows }));
writeFileSync(`${DATA}details.json`, JSON.stringify(cache));
writeFileSync(`${DATA}past-state.json`, JSON.stringify(pastState));
writeFileSync(`${DATA}venues.json`, JSON.stringify(venueCache));
const withCast = pastRows.filter((r) => r[6]).length;
console.log(`· 예정 공연 ${out.length}건(새로 ${newToday}건, 좌표 ${out.filter((s) => s.lat).length}건, 출연진 ${out.filter((s) => s.cast).length}건, 예매처 ${out.filter((s) => s.links).length}건, 목록에서 빠짐 ${out.filter((s) => s.gone).length}건)`);
console.log(`· 지난 공연 ${pastRows.length}건(${pastRows[0]?.[2] || '-'} ~), 출연진 확보 ${withCast}건, 이번에 받은 달 ${monthCalls}개, 지난 공연 상세 ${pastDetail}건`);
console.log(`· 호출: KOPIS 목록 ${calls.kopisList} · 상세 ${calls.kopisDetail} · 카카오 ${calls.kakao} · 실패 ${calls.fail}`);
