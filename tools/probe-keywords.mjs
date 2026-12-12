// 핫플 검색어 비교 시험(2026-12-12 운영자: "해방촌이 왜 항상 먼저 나오지? 기준이 정확한지 다시 검토해")
// 네이버 데이터랩 검색어 트렌드로 동네 검색어들의 1년·최근 4주 검색량을 남이섬(앱 기준 검색어) 대비 배수로 비교하고,
// 네이버 블로그 글 수도 함께 적는다. 결과: tools/data/probe-keywords.json
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const env = { ...process.env };
try { for (const l of readFileSync(`${ROOT}.env`, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && m[2]) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch {}
if (!env.NAVER_API_KEY_ID || !env.NAVER_API_KEY) { console.log('네이버 키가 없어요'); process.exit(1); }
const NAVER = 'https://naverapihub.apigw.ntruss.com';
const H = { 'X-NCP-APIGW-API-KEY-ID': env.NAVER_API_KEY_ID, 'X-NCP-APIGW-API-KEY': env.NAVER_API_KEY };
const ANCHOR = '남이섬';
const ymd = (d) => d.toISOString().slice(0, 10);
const y1 = new Date(Date.now() - 86400000);
const start = new Date(y1.getTime() - 364 * 86400000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 비교할 검색어 묶음(같은 묶음의 검색어는 데이터랩이 합산)
const GROUPS = {
  '해방촌': ['해방촌'],
  '해방촌 신흥시장': ['해방촌 신흥시장'],
  '성수동 카페거리(지금 앱 검색어)': ['성수동 카페거리'],
  '성수동': ['성수동'],
  '성수 카페·핫플': ['성수 카페', '성수동 카페', '성수 핫플', '성수동 핫플', '성수 팝업'],
  '을지로': ['을지로'],
  '힙지로·을지로 골목': ['힙지로', '을지로 맛집', '을지로 카페', '을지로 노가리골목', '을지로 골목'],
  '문래창작촌(지금 앱 검색어)': ['문래창작촌'],
  '문래동': ['문래동'],
  '문래 카페·골목': ['문래 카페', '문래동 카페', '문래 맛집', '문래창작촌'],
  '익선동': ['익선동'],
  '익선동 카페·골목': ['익선동 카페', '익선동 맛집', '익선동 한옥거리'],
  '해방촌 카페·골목': ['해방촌 카페', '해방촌 맛집', '해방촌 루프탑'],
  '연남동': ['연남동'],
  '연남 카페·골목': ['연남동 카페', '연남동 맛집', '연트럴파크'],
  '서촌': ['서촌'],
  '망원동': ['망원동', '망리단길'],
  '경리단길': ['경리단길'],
  '한남동': ['한남동'],
  '도산공원·압구정 카페': ['압구정 카페', '도산공원 카페', '가로수길'],
};

async function trend(groups) {
  const res = await fetch(`${NAVER}/search-trend/v1/search`, {
    method: 'POST', headers: { ...H, 'Content-Type': 'application/json' },
    body: JSON.stringify({ startDate: ymd(start), endDate: ymd(y1), timeUnit: 'week',
      keywordGroups: [{ groupName: '__a', keywords: [ANCHOR] }, ...groups.map(([n, k]) => ({ groupName: n, keywords: k }))] }),
  });
  if (!res.ok) throw new Error(`트렌드 ${res.status} ${await res.text()}`);
  return res.json();
}
const out = { at: new Date().toISOString(), anchor: ANCHOR, from: ymd(start), to: ymd(y1), groups: {} };
const entries = Object.entries(GROUPS);
for (let i = 0; i < entries.length; i += 4) {
  const part = entries.slice(i, i + 4);
  const j = await trend(part);
  const a = j.results.find((r) => r.title === '__a');
  const sum = (r, n) => (r?.data || []).slice(-n).reduce((s, d) => s + d.ratio, 0);
  const aY = sum(a, 60) || 1e-6, a4 = sum(a, 4) || 1e-6;
  for (const r of j.results) {
    if (r.title === '__a') continue;
    const yr = sum(r, 60) / aY, w4 = sum(r, 4) / a4;
    out.groups[r.title] = { keywords: GROUPS[r.title], year: +yr.toFixed(3), recent4w: +w4.toFixed(3), trend: +((sum(r, 4) / 4) / (sum(r, 60) / Math.max(1, (r.data || []).length)) || 0).toFixed(2) };
  }
  await sleep(300);
}
// 2차: 수집기(tools/collect.mjs TREND_KW·INTENT_KW)에 넣은 검색어 묶음 그대로 + 데이트/아이랑 비율
const hood = (...ns) => ns.flatMap((n) => [`${n} 카페`, `${n} 맛집`, `${n} 핫플`]);
const SETS = { seongsu: hood('성수', '성수동'), 'haebangchon-street': hood('해방촌'), mullae: hood('문래', '문래동'), 'euljiro-alley': [...hood('을지로'), '힙지로'], ikseon: hood('익선동'), gyeongnidan: hood('경리단길') };
const INTENT = { seongsu: '성수동', 'haebangchon-street': '해방촌', mullae: '문래', 'euljiro-alley': '을지로', ikseon: '익선동', gyeongnidan: '경리단길' };
const ADULT = ['데이트', '커플', '친구랑', '혼자', '연인'], KID = ['아이랑', '아이와', '아기랑', '키즈', '어린이', '유아'];
out.sets = {};
const se = Object.entries(SETS);
for (let i = 0; i < se.length; i += 4) {
  const j = await trend(se.slice(i, i + 4));
  const a = j.results.find((r) => r.title === '__a');
  const sum = (r, n) => (r?.data || []).slice(-n).reduce((s, d) => s + d.ratio, 0);
  for (const r of j.results) if (r.title !== '__a') {
    const d = r.data || [], s = d.slice(0, -1), avg = s.reduce((x, y) => x + y.ratio, 0) / (s.length || 1), rec = s.slice(-4).reduce((x, y) => x + y.ratio, 0) / 4;
    out.sets[r.title] = { year: +(sum(r, 60) / (sum(a, 60) || 1e-6)).toFixed(3), trend: avg > 0 ? +(rec / avg).toFixed(2) : 1 };
  }
  await sleep(300);
}
const st = new Date(y1); st.setMonth(st.getMonth() - 3);
for (const [g, ages, name] of [['m', ['3', '4'], '남20대'], ['f', ['3', '4'], '여20대'], ['m', ['5', '6'], '남30대'], ['f', ['5', '6'], '여30대']]) {
  const ids = Object.keys(INTENT);
  for (let i = 0; i < ids.length; i += 2) {
    const pair = ids.slice(i, i + 2);
    const res = await fetch(`${NAVER}/search-trend/v1/search`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate: ymd(st), endDate: ymd(y1), timeUnit: 'month', gender: g, ages, keywordGroups: pair.flatMap((id) => [
        { groupName: `${id}|D`, keywords: ADULT.map((w) => `${INTENT[id]} ${w}`) }, { groupName: `${id}|K`, keywords: KID.map((w) => `${INTENT[id]} ${w}`) }]) }) });
    const j = await res.json();
    const sm = (t) => ((j.results || []).find((r) => r.title === t)?.data || []).reduce((x, y) => x + y.ratio, 0);
    for (const id of pair) { const D = sm(`${id}|D`), K = sm(`${id}|K`); (out.sets[id].share ||= {})[name] = D + K >= 1 ? Math.round(((D + 1.5) / (D + K + 3)) * 100) / 100 : null; }
    await sleep(300);
  }
}
for (const [n, k] of entries) {
  try {
    const res = await fetch(`${NAVER}/search/v1/blog?query=${encodeURIComponent(k[0])}&display=1`, { headers: H });
    const j = await res.json();
    out.groups[n].blog = j.total ?? null;
  } catch { out.groups[n].blog = null; }
  await sleep(150);
}
mkdirSync(`${ROOT}tools/data`, { recursive: true });
writeFileSync(`${ROOT}tools/data/probe-keywords.json`, JSON.stringify(out, null, 1));
const rows = Object.entries(out.groups).sort((x, y) => y[1].year - x[1].year);
console.log(JSON.stringify(out.sets, null, 1));
for (const [n, g] of rows) console.log(`${n}\t1년 ${g.year}배\t최근4주 ${g.recent4w}배\t추세 ${g.trend}\t블로그 ${g.blog}`);
