// 네이버 뉴스 검색이 어느 주소·어느 키로 되는지 시험(키 값은 출력하지 않는다). 결과: tools/hot/data/probe-news.json
import { writeFileSync, mkdirSync } from 'node:fs';
const e = process.env, q = encodeURIComponent('성수동');
const tries = [
  ['클라우드 허브 · 뉴스', 'https://naverapihub.apigw.ntruss.com/search/v1/news', { 'X-NCP-APIGW-API-KEY-ID': e.NAVER_API_KEY_ID, 'X-NCP-APIGW-API-KEY': e.NAVER_API_KEY }],
  ['클라우드 허브 · 블로그', 'https://naverapihub.apigw.ntruss.com/search/v1/blog', { 'X-NCP-APIGW-API-KEY-ID': e.NAVER_API_KEY_ID, 'X-NCP-APIGW-API-KEY': e.NAVER_API_KEY }],
  ['개발자센터 주소 · 같은 키', 'https://openapi.naver.com/v1/search/news.json', { 'X-Naver-Client-Id': e.NAVER_API_KEY_ID, 'X-Naver-Client-Secret': e.NAVER_API_KEY }],
  ...(e.NAVER_CLIENT_ID ? [['개발자센터 주소 · 개발자센터 키', 'https://openapi.naver.com/v1/search/news.json', { 'X-Naver-Client-Id': e.NAVER_CLIENT_ID, 'X-Naver-Client-Secret': e.NAVER_CLIENT_SECRET }]] : []),
];
const out = { at: new Date().toISOString(), hasClientId: !!e.NAVER_CLIENT_ID, results: [] };
for (const [name, url, headers] of tries) {
  const r = await fetch(`${url}?query=${q}&display=5&sort=date`, { headers });
  const t = await r.text();
  let total = null; try { total = JSON.parse(t).total ?? null; } catch {}
  out.results.push({ name, status: r.status, total, msg: r.ok ? '' : t.slice(0, 200) });
  console.log(name, r.status, total ?? t.slice(0, 160));
}
mkdirSync('tools/hot/data', { recursive: true });
writeFileSync('tools/hot/data/probe-news.json', JSON.stringify(out, null, 1));
