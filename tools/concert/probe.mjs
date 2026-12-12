// 공연 자료 공급원 시험(키 값은 출력하지 않는다). 결과: tools/concert/data/probe.json
import { writeFileSync, mkdirSync } from 'node:fs';
const e = process.env, out = { at: new Date().toISOString(), steps: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const field = (b, t) => (b.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`))?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').trim();
async function kopis(path, params) {
  const q = new URLSearchParams({ service: e.KOPIS_KEY, ...params });
  for (let i = 1; i <= 3; i++) {
    const r = await fetch(`https://kopis.or.kr/openApi/restful/${path}?${q}`);
    const t = await r.text();
    if (r.ok && /<dbs/.test(t)) return { status: r.status, xml: t, rows: t.match(/<db>[\s\S]*?<\/db>/g) || [] };
    if (i === 3) return { status: r.status, xml: t, rows: [], err: t.replace(/\s+/g, ' ').slice(0, 200) };
    await sleep(2000 * i);
  }
}
const log = (name, v) => { out.steps.push({ name, ...v }); console.log(name, JSON.stringify(v).slice(0, 400)); };
const brief = (b) => ({ id: field(b, 'mt20id'), t: field(b, 'prfnm'), from: field(b, 'prfpdfrom'), to: field(b, 'prfpdto'), venue: field(b, 'fcltynm'), genre: field(b, 'genrenm'), state: field(b, 'prfstate') });

// 1) 대중음악 앞으로 60일
const d = (x) => x.toISOString().slice(0, 10).replace(/-/g, '');
const now = new Date(), in60 = new Date(Date.now() + 60 * 864e5);
let n = 0, pages = 0;
for (let p = 1; p <= 30; p++) { const r = await kopis('pblprfr', { stdate: d(now), eddate: d(in60), cpage: p, rows: 100, shcate: 'CCCD' }); pages++; n += r.rows.length; if (p === 1) log('대중음악 60일 1쪽', { status: r.status, n: r.rows.length, err: r.err, sample: r.rows.slice(0, 3).map(brief) }); if (r.rows.length < 100) break; await sleep(200); }
log('대중음악 60일 합계', { n, pages });
// 2) 긴 기간 한 번에 되는지(1년)
for (const [a, b] of [['20250101', '20251231'], ['20250101', '20250131']]) {
  const r = await kopis('pblprfr', { stdate: a, eddate: b, cpage: 1, rows: 100, shcate: 'CCCD' });
  log(`기간 ${a}~${b}`, { status: r.status, n: r.rows.length, err: r.err });
}
// 3) 가수 이름으로 공연명 검색(과거 4년)
const ARTISTS = ['최유리', '권진아', '캔', '적재', '윤딴딴', '안예은', '김사월', '오존', '나상현씨밴드', '유다빈밴드', '성시경', '아이유'];
const found = {};
for (const a of ARTISTS) {
  const r = await kopis('pblprfr', { stdate: '20230101', eddate: '20271231', cpage: 1, rows: 100, shprfnm: a });
  found[a] = r.rows.map(brief);
  log(`이름검색 ${a}`, { status: r.status, n: r.rows.length, err: r.err, sample: r.rows.slice(0, 4).map(brief) });
  await sleep(300);
}
// 4) 상세(출연진·예매처)
const first = Object.values(found).flat().find((x) => x.id);
if (first) {
  const r = await kopis(`pblprfr/${first.id}`, {});
  const b = r.rows[0] || '';
  log('상세', { id: first.id, status: r.status, prfcast: field(b, 'prfcast'), prfcrew: field(b, 'prfcrew'), entrpsnm: field(b, 'entrpsnm'), price: field(b, 'pcseguidance'), time: field(b, 'dtguidance'), relates: (b.match(/<relate>[\s\S]*?<\/relate>/g) || []).map((x) => ({ nm: field(x, 'relatenm'), url: field(x, 'relateurl') })), poster: field(b, 'poster') });
}
// 5) 출연진 이름이 제목에 없는 공연도 잡히는지: 60일 대중음악 30건 상세의 출연진 확인
const r60 = await kopis('pblprfr', { stdate: d(now), eddate: d(in60), cpage: 1, rows: 30, shcate: 'CCCD' });
let castHas = 0, castNotInTitle = 0; const ex = [];
for (const b of r60.rows) {
  const id = field(b, 'mt20id'), t = field(b, 'prfnm');
  const dr = await kopis(`pblprfr/${id}`, {}); const cast = field(dr.rows[0] || '', 'prfcast');
  if (cast && cast !== ' ') { castHas++; const names = cast.split(/,\s*/).map((s) => s.replace(/\s*등$/, '').trim()).filter(Boolean); if (names.some((x) => !t.includes(x))) { castNotInTitle++; if (ex.length < 6) ex.push({ t, cast }); } }
  await sleep(150);
}
log('출연진 확인 30건', { castHas, castNotInTitle, ex });
// 6) 네이버 뉴스(공연 발표)
for (const q of ['최유리 콘서트', '김사월 공연']) {
  const r = await fetch(`https://naverapihub.apigw.ntruss.com/search/v1/news?query=${encodeURIComponent(q)}&display=5&sort=date`, { headers: { 'X-NCP-APIGW-API-KEY-ID': e.NAVER_API_KEY_ID, 'X-NCP-APIGW-API-KEY': e.NAVER_API_KEY } });
  const j = await r.json().catch(() => ({}));
  log(`뉴스 ${q}`, { status: r.status, total: j.total, items: (j.items || []).map((x) => ({ t: x.title.replace(/<[^>]+>/g, ''), d: x.pubDate })) });
}
// 7) 유튜브 키 동작
if (e.YOUTUBE_API_KEY) {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&maxResults=2&q=${encodeURIComponent('최유리')}&key=${e.YOUTUBE_API_KEY}`);
  const j = await r.json().catch(() => ({}));
  log('유튜브 채널검색', { status: r.status, items: (j.items || []).map((x) => x.snippet?.title), err: j.error?.message });
}
// 8) 인디고 이용 규칙(robots)
for (const u of ['https://www.indiego.co.kr/robots.txt']) {
  try { const r = await fetch(u); log('인디고 robots', { status: r.status, text: (await r.text()).slice(0, 400) }); } catch (x) { log('인디고 robots', { err: x.message }); }
}
mkdirSync('tools/concert/data', { recursive: true });
writeFileSync('tools/concert/data/probe.json', JSON.stringify(out, null, 1));
