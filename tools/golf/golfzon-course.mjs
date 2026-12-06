// 국내 골프장 코스 정보(홀별 파·거리·홀 그림·코스 설명·평균 타수)를 골프존 코스 소개에서 받아 app/data/golf-course.json 으로 저장한다.
// 2026-12-06 운영자 "상세탭에 코스 소개 이미지 넣어줘. 총 전장은 얼만지 평균 타수는 얼만지 같은거 네이버에 나와있는것처럼 알려줘"
// - 네이버(검색·지도·플레이스)와 네이버 자료 제공처 스마트스코어는 robots.txt 로 자동 수집을 막아 쓰지 않는다.
// - 골프존 코스 소개(www.golfzon.com/course, 자료 lobby.golfzon.com)는 로그인 없이 누구나 보는 화면이고 robots.txt 에서 막지 않는다.
// - 평균 타수는 골프존 스크린골프 기록(실력 등급별, 지난주 기준)이라 화면에 그렇게 밝힌다.
// 골프장마다 7일에 한 번만 다시 받는다(저장본 tools/golf/data/golfzon-course.json).
import fs from 'node:fs';
import path from 'node:path';
import { nameKey } from './lib.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const CACHE = path.join(ROOT, 'tools/golf/data/golfzon-course.json');
const OUT = path.join(ROOT, 'app/data/golf-course.json');
const API = 'https://lobby.golfzon.com/v1/dotcom/courses';
const HEAD = { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.golfzon.com/' };
const TTL = 7 * 864e5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

async function get(u) {
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch(u, { headers: HEAD, signal: AbortSignal.timeout(20000) });
      if (r.ok) return await r.json();
    } catch {}
    await sleep(1000 * (k + 1));
  }
  throw new Error(`골프존 응답 없음 ${u}`);
}
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const digits = (s) => String(s || '').replace(/\D/g, '');
const plain = (html) => String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&rdquo;|&ldquo;/g, '"').replace(/&nbsp;/g, ' ').replace(/&#?\w+;/g, '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
// "레이크사이드 CC - 남" → 골프장 "레이크사이드", 코스 "남"
const splitName = (s) => { const m = /^(.*?)\s+-\s+(.+)$/.exec(s); return m ? [m[1], m[2]] : [s, '']; };
// 주소에서 시·군 이름(파주시 → 파주)
// 주소의 시·군 이름들(광역시·특별시 빼고): "울산광역시 울주군 온양읍" → ['울주'], "경기도 파주시" → ['파주']
const citiesOf = (a) => String(a || '').split(/\s+/).filter((w) => /^[가-힣]{1,5}(시|군)$/.test(w) && !/(광역|특별|자치)시$/.test(w)).map((w) => w.slice(0, -1));
const sameCityOf = (a, b) => { const x = citiesOf(a); return x.length > 0 && citiesOf(b).some((y) => x.includes(y)); };

const cache = readJson(CACHE, { at: 0, list: [], detail: {} });
const now = Date.now();

// 1) 골프존 코스 목록(국내만)
if (!cache.list.length || now - cache.at > TTL) {
  const all = [];
  for (let p = 1; p < 300; p++) {
    const j = await get(`${API}/course/search/list?page=${p}&softwareType=0&orderType=1&searchWord=&ciVersion=0&areaNo=0`);
    if (!Array.isArray(j) || !j.length) break;
    all.push(...j);
    await sleep(200);
  }
  if (all.length) { cache.list = all.filter((c) => c.country === 1).map((c) => ({ ci: c.ciCode, name: c.ccName })); cache.at = now; }
  log(`골프존 국내 코스 ${cache.list.length}개`);
}

// 2) 코스마다 기본 정보(전화·주소)·홀 정보·평균 타수 — 7일 지난 것만 새로
let fresh = 0;
for (const { ci } of cache.list) {
  const d = cache.detail[ci];
  if (d && now - d.at < TTL) continue;
  try {
    const info = await get(`${API}/course/${ci}/details`);
    const holes = await get(`${API}/course/${ci}/details/hole-info`);
    const avg = await get(`${API}/course/${ci}/grade/average`).catch(() => []);
    cache.detail[ci] = { at: now, info, holes, avg };
    fresh++;
  } catch (e) { log('골프존 코스 실패', ci, e.message); }
  await sleep(250);
}
fs.mkdirSync(path.dirname(CACHE), { recursive: true });
fs.writeFileSync(CACHE, JSON.stringify(cache));
log(`골프존 코스 정보 새로 받음 ${fresh}개`);

// 3) 국내 골프장(golf.json)과 짝짓기: 전화번호가 같거나, 이름이 같고 같은 시·군
const golf = readJson(path.join(ROOT, 'app/data/golf.json'), { domestic: [] });
const GRADE = ['EA', 'FA', 'CR', 'MA', 'SP']; // 독수리·매·학·까치·참새(골프존 실력 등급, 높은 순)
const out = {};
let matched = 0;
// 이름이 어느 국내 골프장과 맞는 골프존 코스(전화번호만으로 다른 골프장에 붙이지 않는다)
const keysOf = (n) => [nameKey(n.replace(/\(구\s*[^)]*\)/g, '')), ...[...n.matchAll(/\(구\s*([^)]*)\)/g)].map((m) => nameKey(m[1]))].filter((k) => k.length >= 2);
const claimed = new Set(cache.list.filter(({ name }) => { const z = nameKey(splitName(name)[0]); return z.length >= 2 && (golf.domestic || []).some((c) => keysOf(c.name).some((k) => k === z || (Math.min(k.length, z.length) >= 3 && (k.includes(z) || z.includes(k))))); }).map((x) => x.ci));
for (const c of golf.domestic || []) {
  // 이름 열쇠: "포라이즌(P)(구 승주)" → 포라이즌, 승주 / "동훈힐마루" ⊃ "힐마루" 처럼 한쪽이 다른 쪽을 품어도 같은 이름으로 본다(짧은 쪽 3글자 이상, "구미" ≠ "골프존카운티 구미")
  const tel = digits(c.tel), hasCity = citiesOf(c.addr).length > 0;
  const keys = keysOf(c.name);
  const sim = (z) => z.length >= 2 && keys.some((k) => k === z || (Math.min(k.length, z.length) >= 3 && (k.includes(z) || z.includes(k))));
  let hits = cache.list.filter(({ ci, name }) => {
    const d = cache.detail[ci]; if (!d?.info) return false;
    const z = nameKey(splitName(name)[0].replace(/^골프존카운티\s*/, '골프존카운티'));
    const sameCity = sameCityOf(c.addr, d.info.address);
    const sameTel = tel.length >= 9 && digits(d.info.tel) === tel;
    // 전화번호만 같은 경우: 그 코스가 이름으로 다른 골프장 것이 아닐 때만(대영힐스·대영베이스는 같은 회사 번호)
    return (sim(z) && sameCity) || (sameTel && (sim(z) || ((!hasCity || sameCity) && !claimed.has(ci))));
  });
  // 이름까지 맞는 코스가 있으면 그것만(같은 회사 전화번호를 쓰는 다른 골프장 빼기: 대영힐스 ≠ 대영베이스)
  const named = hits.filter(({ name }) => sim(nameKey(splitName(name)[0])));
  if (named.length) hits = named;
  if (!hits.length) continue;
  matched++;
  const parts = [];
  let avg = null, rounds = 0;
  for (const { ci, name } of hits) {
    const d = cache.detail[ci];
    const sub = splitName(name)[1];
    const types = d.holes?.courseTypes || [];
    (d.holes?.holeInfoList || []).forEach((list, i) => {
      const cname = types[i]?.courseName || `${i + 1}코스`;
      // 코스 이름: 가야 CC - 가락/신어 의 "가락" 처럼 코스 이름이 있으면 그대로(조합이 달라도 같은 코스는 한 번만), OUT/IN 처럼 흔한 이름이면 "남 OUT"
      const generic = /^(out|in|\d+코스|east|west|south|north)$/i.test(cname);
      const label = sub && generic ? `${sub} ${cname}` : cname;
      if (parts.some((p) => p.name === label)) return;
      // 홀: [파, 블랙(백), 블루(챔피언), 화이트(프런트), 옐로(시니어), 레드(레이디), 홀 그림 경로]
      parts.push({ name: label, h: list.map((x) => [x.basicPar, x.backTee, x.champTee, x.frontTee, x.seniorTee, x.ladyTee, String(x.mapUrl || '').replace(/^\/yardage\/entire\//, '')]) });
    });
    // 평균 타수: 여러 코스면 라운드 수로 가중 평균
    const g = {};
    for (const a of Array.isArray(d.avg) ? d.avg : []) if (a.totalRound > 0) g[a.gradeCode] = a;
    const n = Object.values(g).reduce((s, a) => s + a.totalRound, 0);
    if (n) {
      avg ||= {};
      for (const k of GRADE) if (g[k]) avg[k] = [(avg[k]?.[0] || 0) + g[k].totalHit, (avg[k]?.[1] || 0) + g[k].totalRound];
      rounds += n;
    }
  }
  const first = cache.detail[hits[0].ci].info;
  const len18 = (p) => p.h.reduce((s, x) => s + (x[1] || 0), 0);
  out[c.id] = {
    gz: hits.map((h) => h.ci),
    name: hits.map((h) => h.name).join(', '),
    desc: plain(first.description).slice(0, 400),
    dc: first.difficultyCc || 0, // 코스 난이도(골프존 1~10)
    dg: first.difficultyGreen || 0, // 그린 난이도
    par: hits.length === 1 ? first.parCount : null,
    len: hits.length === 1 ? first.totalWidth : null,
    avg: avg ? Object.fromEntries(GRADE.filter((k) => avg[k]).map((k) => [k, Math.round(avg[k][0] / avg[k][1])])) : null,
    rounds,
    avgAt: (cache.detail[hits[0].ci].avg || [])[0]?.createDate || null,
    parts: parts.map((p) => ({ ...p, len: len18(p) })),
  };
}
fs.writeFileSync(OUT, JSON.stringify({ v: 1, at: new Date().toISOString(), src: '골프존 코스 소개(www.golfzon.com/course)', img: 'https://o.gzcdn.net/images/cc/yardage/entire/', thumb: 'https://t.gzcdn.net/D200x308/o.gzcdn.net/images/cc/yardage/entire/', courses: out }));
log(`국내 골프장 ${(golf.domestic || []).length}곳 중 골프존 코스 정보 짝지음 ${matched}곳 → app/data/golf-course.json (${Math.round(fs.statSync(OUT).size / 1024)}KB)`);
