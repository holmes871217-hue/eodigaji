// 나라별 골프장 예약 화면을 브라우저(플레이라이트)로 열어 티타임·가격·예약 정보를 읽을 수 있는지 시험한다.
// 로그인·CAPTCHA·접근 제한은 넘지 않는다. 그런 화면이 나오면 "막힘"으로 적고 끝낸다.
// 실행:
//   node tools/golf/probe-booking.mjs local            → 이 컴퓨터의 크롬으로 연다
//   KR_BROWSER_TOKEN=… node tools/golf/probe-booking.mjs seoul  → 놀픽 서버(구글 클라우드 서울)의 /browse 로 연다
// 결과: tools/golf/data/probe-<방식>.json
import fs from 'node:fs';

const SERVER = 'https://golfmon-collector-351935360699.asia-northeast3.run.app';
// [나라, 골프장, 예약 화면 주소] — 골프장 예약 정보(app/data/golf-directory.json)에서 홈페이지 예약 링크가 찾아진 곳 위주
export const TARGETS = [
  ['TH', 'Royal Hills (Good Drive)', 'https://royalhills.gooddrive.golf/booking'],
  ['TH', 'Panya Indra (SOFTCOM)', 'https://www.thailandgolfbooking.com/panya/customer-pny.html'],
  ['TH', 'Lam Luk Ka (SOFTCOM 새 화면)', 'https://www.thailandgolfbooking.com/lamlukka/customer-llk.html'],
  ['JP', 'Kisaichi (Accordia)', 'https://www.accordiagolf.com/golfCourse/osaka/kisaichi/'],
  ['JP', 'Omigawa Tokyu (자체)', 'https://reservation.tokyu-golf-resort.com/?golf_course_id=16'],
  ['JP', 'Higashi-Chiba (next-golf)', 'https://next-golf.jp/golf-booking'],
  ['JP', '라쿠텐 GORA 골프장 화면', 'https://gora.golf.rakuten.co.jp/'],
  ['VN', 'Montgomerie Links', 'https://www.montgomerielinks.com/booking-golf'],
  ['TW', '信誼 Hsin Yi', 'https://hsinyigolf.com.tw/booking.html'],
  ['PH', 'Valley Golf', 'https://valleygolf.com.ph/online-venue-reservation/'],
  ['VN', 'Montgomerie Links (Golfscape 예약창)', 'https://course.golfscape.com/e15156/vietnam/da-nang/montgomerie-links-golf-club'],
  ['MY', 'Els Ocean (Chronogolf 예약창)', 'https://www.chronogolf.com/en/club/19589/widget?medium=widget&source=club'],
  ['MY', 'KL Golf & Country Club', 'https://www.klgcc.com/booking'],
  ['MY', 'Forest City', 'https://fcgolfresort.com/golf-booking/'],
  ['MY', 'Els Club Desaru', 'https://www.elsclubmalaysia.com/book-tee-times-at-desaru-coast/'],
  ['ID', 'Bukit Pandawa', 'https://www.bukitpandawagolf.com/booknow.php'],
  ['ID', 'Damai Indah', 'https://www.damaiindahgolf.com/index.asp?fuseaction=golf_booking'],
  ['ID', 'Golf Graha Famili', 'https://golfgraha.com/home/booknow'],
  ['SG', 'Singapore Orchid', 'https://www.orchidclub.com/book/book-tee-time'],
  ['SG', 'Laguna National', 'https://www.lagunanational.com/international-golf-bookings'],
  ['CN', 'Mission Hills', 'https://hotelbooking.missionhillschina.com/'],
];

const CAPTCHA = /recaptcha|hcaptcha|turnstile|cf-chl|challenge-platform|Just a moment|Attention Required|Access denied|captcha/i;
const LOGIN = /type=["']?password/i;
const PRICE = /(฿|THB|￥|¥|円|JPY|₫|VND|NT\$|TWD|RM\s?\d|MYR|Rp\s?\d|IDR|S\$|SGD|PHP|₱|CNY|元)\s?[\d,.]{2,}|[\d,.]{3,}\s?(฿|THB|円|VND|₫|TWD|MYR|IDR|SGD|PHP|元|baht)/gi;
const TIME = /\b([01]?\d|2[0-3])[:：][0-5]\d\b/g;

/** 열린 화면 하나를 판정 */
export function judge(r) {
  const text = r.text || '';
  const html = r.html || '';
  const times = new Set(text.match(TIME) || []);
  const prices = [...new Set(text.match(PRICE) || [])].slice(0, 6);
  const iframes = [...html.matchAll(/<iframe[^>]+src=["']([^"']+)/gi)].map((m) => { try { return new URL(m[1], r.url).hostname; } catch { return ''; } }).filter(Boolean);
  const xhr = (r.xhr || []).filter((x) => x.status < 400).map((x) => x.url.split('?')[0]).slice(0, 8);
  let verdict;
  if (r.error) verdict = '열리지 않음';
  else if ((r.status || 0) >= 400) verdict = `거절(${r.status})`;
  // 문의 양식에 붙은 스팸 방지(reCAPTCHA)는 막힘이 아니다. 화면 전체가 확인 화면일 때만 막힘
  else if (CAPTCHA.test(r.title || '') || (CAPTCHA.test(html.slice(0, 60000)) && text.length < 300)) verdict = '막힘(CAPTCHA·접근 제한)';
  else if (times.size >= 5 && prices.length) verdict = '티타임·가격 보임';
  else if (times.size >= 5) verdict = '티타임 보임(가격 없음)';
  else if (prices.length) verdict = '가격 보임(티타임 없음)';
  else if (LOGIN.test(html)) verdict = '로그인 필요';
  else if (iframes.length) verdict = '예약창이 다른 사이트(틀 안)';
  else verdict = '예약 정보 안 보임(문의·폼)';
  return { verdict, status: r.status ?? null, title: (r.title || '').slice(0, 80), url: r.url || '', times: times.size, prices, iframes: [...new Set(iframes)].slice(0, 5), xhr, error: r.error || '' };
}

async function openLocal(browser, url) {
  const ctx = await browser.newContext({ locale: 'en-US', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' });
  const page = await ctx.newPage();
  const xhr = [];
  page.on('response', (res) => { if (/json/.test(res.headers()['content-type'] || '') && xhr.length < 40) xhr.push({ url: res.url(), status: res.status() }); });
  try {
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(6000);
    return { status: resp?.status(), url: page.url(), title: await page.title(), text: await page.innerText('body').catch(() => ''), html: await page.content(), xhr };
  } catch (e) { return { error: String(e.message || e).split('\n')[0].slice(0, 200) }; } finally { await ctx.close(); }
}

async function openSeoul(url) {
  const r = await fetch(`${SERVER}/browse`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.KR_BROWSER_TOKEN}` },
    body: JSON.stringify({ url, actions: [{ type: 'wait', ms: 4000 }], want: ['text', 'html', 'xhr'], xhrMax: 500 }), signal: AbortSignal.timeout(180000),
  });
  const j = await r.json().catch(() => ({ error: `서버 응답 ${r.status}` }));
  return r.ok ? j : { error: j.error || `서버 응답 ${r.status}` };
}

async function main() {
  const how = process.argv[2] || 'local';
  if (how === 'seoul' && !process.env.KR_BROWSER_TOKEN) { console.log('KR_BROWSER_TOKEN 없음'); process.exit(1); }
  let browser = null;
  if (how === 'local') {
    let pw;
    try { pw = await import('playwright'); } catch { pw = (await import('node:module')).createRequire(`${process.env.NODE_PATH || '/usr/lib/node_modules'}/`)('playwright'); }
    browser = await pw.chromium.launch();
  }
  const out = { how, at: new Date().toISOString(), results: [] };
  for (const [cc, name, url] of TARGETS) {
    const r = how === 'local' ? await openLocal(browser, url) : await openSeoul(url);
    const j = { cc, name, ...judge(r), target: url };
    out.results.push(j);
    console.log(`${cc} ${name}: ${j.verdict} · 시각 ${j.times}개 · 가격 ${j.prices.join(' ') || '-'}${j.iframes.length ? ` · 틀 ${j.iframes.join(',')}` : ''}${j.error ? ` · ${j.error}` : ''}`);
  }
  await browser?.close();
  fs.writeFileSync(new URL(`./data/probe-${how}.json`, import.meta.url), JSON.stringify(out, null, 1));
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
