// 중국 골프장 수집 → tools/golf/data/cn-golf.json
// 2026-12-14 운영자 지시서 "놀픽 해외골프 중국 확장 및 현지 골프 예약 데이터 연동"
// 공급처마다 따로 도는 어댑터(한 곳이 실패해도 나머지와 지난 저장본으로 계속 간다):
//  holf  HOLF GOLF(h5.holf.cn, 광저우 하오푸 국제여행사) — 자기 화면이 쓰는 공개 자료 주소(h.holf.cn/v1/client). robots.txt 전체 허용,
//        이용약관 페이지는 찾지 못함(2026-12-14). 골프장·좌표·주소·전화·사진·상품별 가격·포함 항목(그린피·캐디·카트·락커)·예약 안내.
//  gr    골프예약망(golfreservations.club, 베이징 홍위안시대체육발전유한공사) — 공개 골프장 화면. robots.txt 전체 허용, 이용약관에 수집 금지 조항 없음.
//        날짜별 최저 게시가(약 18일) + 오늘 상품의 시간대·포함 항목·결제 조건.
//  tb    타이거부킹(tigerbooking.com, 한국 AGL) — 사이트맵의 중국 골프장 화면(링크·좌표만). 가격은 robots.txt 가 막은 /api/ 로만 나와 받지 않는다.
//  쓰지 않는 곳: BaiGolf(이용약관 "서면 동의 없이 자료 상업 이용 금지"), 미션힐스 공식 예약(위챗·딩톡 로그인 필요) → 공식 링크·전화만.
// 규칙(지시서 5·7·8·9·13·15절)
//  - 로그인·보안문자·접근 제한을 피해 가지 않는다. 요청 사이 쉬고, 동시에 2개까지만.
//  - 정보가 없으면 비워 둔다. 한국어 이름은 도시 표준 표기 + 한자 독음(유니코드 Unihan kHangul)으로 기계 변환하고 중국어 원문을 함께 둔다.
//  - 좌표: 공급처 좌표계가 섞여 있어(칭다오국제는 GCJ-02, 둥관 미션힐스는 BD-09 에 가까움) 오픈스트리트맵 골프장(WGS84)과 짝이 맞으면 그 좌표를 쓰고,
//    아니면 공급처 좌표를 그대로 두고 crs '미확인'으로 표시한다.
//  - 사진: 공급처(HOLF)가 해당 골프장 화면에 올린 사진만 쓴다(출처 표시). 다른 골프장·AI 사진은 쓰지 않는다.
// 실행: node tools/golf/china.mjs [--only holf,gr,tb] [--limit N]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { haversineKm } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = path.join(ROOT, 'tools/golf/data');
const OUT = path.join(DATA, 'cn-golf.json');
const UA = 'Mozilla/5.0 (compatible; NolpickGolf/1.0; +https://holmes871217-hue.github.io/eodigaji/)';
const args = process.argv.slice(2);
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : ['holf', 'gr', 'tb'];
const LIMIT = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity;
const TIME_CAP = Number(process.env.CN_MINUTES || 25) * 60e3;
const t0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch { return d; } };
const nowIso = () => new Date().toISOString();

async function get(url, { json = false, tries = 2 } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9,ko;q=0.8' }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return json ? await r.json() : await r.text();
    } catch (e) { err = e; await sleep(2000 * (i + 1)); }
  }
  throw err;
}
/** 일 목록을 동시에 n개씩, 사이마다 쉬며 */
async function pool(items, n, fn, gap = 700) {
  let i = 0;
  const worker = async () => { while (i < items.length && Date.now() - t0 < TIME_CAP) { const x = items[i++]; await fn(x); await sleep(gap); } };
  await Promise.all(Array.from({ length: n }, worker));
  return i;
}

// ── 한국어 이름 ─────────────────────────────────────────
// 도시: 국립국어원 외래어 표기(중국 지명은 현지 발음). 없는 도시는 한자 독음.
export const CITY_KO = { 汕尾: '산웨이',
  青岛: '칭다오', 威海: '웨이하이', 烟台: '옌타이', 海口: '하이커우', 三亚: '싼야', 大连: '다롄', 昆明: '쿤밍', 深圳: '선전', 东莞: '둥관', 广州: '광저우',
  上海: '상하이', 厦门: '샤먼', 珠海: '주하이', 北京: '베이징', 天津: '톈진', 重庆: '충칭', 成都: '청두', 武汉: '우한', 苏州: '쑤저우', 南京: '난징',
  杭州: '항저우', 惠州: '후이저우', 佛山: '포산', 中山: '중산', 万宁: '완닝', 湖州: '후저우', 阳江: '양장', 福州: '푸저우', 廊坊: '랑팡', 清远: '칭위안',
  肇庆: '자오칭', 澳门: '마카오', 海宁: '하이닝', 陵水: '링수이', 桂林: '구이린', 郑州: '정저우', 南昌: '난창', 揭阳: '제양', 南宁: '난닝', 北海: '베이하이',
  合肥: '허페이', 西安: '시안', 漳州: '장저우', 石家庄: '스자좡', 保亭: '바오팅', 泉州: '취안저우', 长沙: '창사', 唐山: '탕산', 贵阳: '구이양', 盐城: '옌청',
  秦皇岛: '친황다오', 江门: '장먼', 潮州: '차오저우', 琼海: '충하이', 南平: '난핑', 大理: '다리', 平湖: '핑후', 呼和浩特: '후허하오터', 宜昌: '이창', 包头: '바오터우',
  益阳: '이양', 莆田: '푸톈', 梧州: '우저우', 曲靖: '취징', 儋州: '단저우', 常州: '창저우', 扬州: '양저우', 汕头: '산터우', 宿迁: '쑤첸', 澄迈: '청마이',
  常德: '창더', 湛江: '잔장', 九江: '주장', 六安: '루안', 宣城: '쉬안청', 温州: '원저우', 连云港: '롄윈강', 济南: '지난', 太仓: '타이창', 黄山: '황산',
  梅州: '메이저우', 德州: '더저우', 丽江: '리장', 东方: '둥팡', 东阳: '둥양', 鄂州: '어저우', 营口: '잉커우', 绍兴: '사오싱', 张家界: '장자제', 泰州: '타이저우',
  沧州: '창저우', 淮安: '화이안', 南通: '난퉁', 铁岭: '톄링', 宁波: '닝보', 无锡: '우시', 曲阜: '취푸', 保定: '바오딩', 韶关: '사오관', 郴州: '천저우', 临沂: '린이',
  沈阳: '선양', 长春: '창춘', 哈尔滨: '하얼빈', 乐东: '러둥', 文昌: '원창', 定安: '딩안', 屯昌: '툰창', 临高: '린가오', 昌江: '창장', 五指山: '우즈산', 白沙: '바이사',
  蓬莱: '펑라이', 即墨: '지모', 胶州: '자오저우', 文登: '원덩', 荣成: '룽청', 乳山: '루산', 日照: '르자오', 潍坊: '웨이팡', 淄博: '쯔보', 泰安: '타이안', 威海市: '웨이하이',
};
// 성·지역(이름 앞머리에 붙는 경우)
const PROV_KO = { 海南: '하이난', 山东: '산둥', 广东: '광둥', 云南: '윈난', 福建: '푸젠', 江苏: '장쑤', 浙江: '저장', 辽宁: '랴오닝', 河北: '허베이', 广西: '광시', 湖南: '후난', 湖北: '후베이', 四川: '쓰촨', 安徽: '안후이', 江西: '장시', 河南: '허난', 陕西: '산시', 贵州: '구이저우', 内蒙古: '네이멍구', 吉林: '지린', 黑龙江: '헤이룽장', 山西: '산시', 中国: '중국' };
// 골프 일반 낱말(긴 것부터)
const TERMS = [
  ['高尔夫乡村俱乐部', ' 골프 컨트리클럽'], ['乡村俱乐部', ' 컨트리클럽'], ['高尔夫球俱乐部', ' 골프클럽'], ['高尔夫俱乐部', ' 골프클럽'], ['高尔夫球会', ' 골프클럽'], ['高尔夫球场', ' 골프장'],
  ['度假山庄', ' 리조트'], ['高尔夫度假村', ' 골프 리조트'], ['高尔夫度假酒店', ' 골프 리조트 호텔'], ['高尔夫会所', ' 골프 클럽하우스'], ['高尔夫', ' 골프'], ['度假村', ' 리조트'], ['俱乐部', ' 클럽'], ['球会', ' 골프클럽'],
  ['酒店', ' 호텔'], ['国际', ' 국제 '], ['旧场', ' 구코스'], ['新场', ' 신코스'], ['球场', ' 코스'],
];
// 한국에서 널리 쓰는 브랜드 이름(원문 병기)
const BRAND_KO = [['观澜湖', '미션힐스'], ['观澜', '미션힐스']];
/** 두음 법칙(낱말 첫 글자): 력→역, 룡→용, 녀→여, 락→낙 */
function dueum(syl) {
  const c = syl.charCodeAt(0) - 0xac00;
  if (c < 0 || c > 11171) return syl;
  const ini = Math.floor(c / 588), med = Math.floor((c % 588) / 28), fin = c % 28;
  const yi = [2, 6, 7, 12, 17, 20].includes(med); // ㅑㅕㅖㅛㅠㅣ
  let n = ini;
  if (ini === 5) n = yi ? 11 : 2; // ㄹ → ㅇ / ㄴ
  else if (ini === 2 && yi) n = 11; // ㄴ → ㅇ
  return n === ini ? syl : String.fromCharCode(0xac00 + n * 588 + med * 28 + fin);
}
let HANJA = null;
const hanja = () => (HANJA ||= read('cn-hanja.json', {}));
export function koName(zh, cityZh = '') {
  let s = String(zh || '').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[－—–]/g, '-').trim();
  s = s.replace(/\(原[^)]*\)/g, '').trim(); // "(原凯思乐)" 같은 옛 이름은 한글 이름에서 뺀다(중국어 원문에는 남김)
  for (const [a, b] of BRAND_KO) s = s.replaceAll(a, ` ${b} `);
  s = s.replace(/(\d+)号场/g, ' $1번 코스').replace(/[-]\s*([^-]{1,8}?)场(\s*\(|\s*$)/, ' $1 코스$2');
  for (const [a, b] of TERMS) s = s.replaceAll(a, b);
  const places = { ...PROV_KO, ...CITY_KO };
  for (const k of Object.keys(places).sort((a, b) => b.length - a.length)) s = s.replaceAll(k, ` ${places[k]} `);
  // Unihan 에 한국 한자음이 없는 간체자 보충(정체자 음: 鄉 향, 淨 정, 臥 와 등)
  const H = { ...hanja(), 荔: '려', 乡: '향', 崮: '고', 滹: '호', 净: '정', 卧: '와', 尚: '상', 佘: '사' };
  s = s.replace(/[\u3400-\u9fff]+/g, (w) => [...w].map((ch, i) => (i ? H[ch] || ch : dueum(H[ch] || ch))).join(''));
  s = s.replace(/\s*-\s*/g, ' ').replace(/\(\s*/g, '(').replace(/\s*\)/g, ')').replace(/\s+/g, ' ').trim();
  // "골프 골프클럽" 같은 겹침 정리
  return s.replace(/골프 골프/g, '골프').replace(/클럽 클럽/g, '클럽');
}
export const koCity = (zh) => CITY_KO[zh] || (zh ? [...zh].map((c) => hanja()[c] || c).join('') : '');

// ── 포함 항목 ────────────────────────────────────────────
/** 중국어 서비스 문구 → { green, caddy, cart, locker, insurance, meal } (문구에 있으면 true, 없으면 null=모름) */
export function incFromText(t) {
  const s = String(t || '');
  const has = (re) => (re.test(s) ? true : null);
  return { green: has(/果岭|green/i), caddy: has(/球僮|球童|caddie|caddy/i), cart: has(/球车|cart/i), locker: has(/衣柜|更衣|locker/i), insurance: has(/保险/), meal: has(/餐/) };
}
/** 필수 비용(그린피·캐디·카트)이 모두 포함으로 확인됐는가 */
export const fullInc = (inc) => Boolean(inc && inc.green && inc.caddy && inc.cart);

// ── HOLF GOLF ───────────────────────────────────────────
const HOLF_API = 'https://h.holf.cn/v1/client';
async function holfAdapter(prev) {
  const st = { ok: false, list: 0, detail: 0, errors: 0, at: nowIso() };
  const list = [];
  for (let page = 1; page <= 20; page++) {
    const j = await get(`${HOLF_API}/courses?page=${page}&limit=100`, { json: true });
    const l = j?.data?.list || [];
    list.push(...l);
    if (l.length < 100 || list.length >= (j?.data?.total || 0)) break;
    await sleep(800);
  }
  st.list = list.length;
  const out = {};
  const todo = list.slice(0, LIMIT);
  await pool(todo, 2, async (x) => {
    try {
      const j = await get(`${HOLF_API}/courses/${x.id}`, { json: true });
      const d = j?.data;
      if (!d) throw new Error('빈 응답');
      const products = (d.products || []).map((p) => ({
        id: p.id, name: p.productName || '', price: Number(p.price) || null, from: p.timeStart || '', to: p.timeEnd || '',
        pay: p.paymentMode || '', min: p.minPlayers || null, advH: p.minAdvanceHours ?? null, maxDays: p.maxAdvanceDays ?? null, until: p.maxBookableDate || '',
        inc: p.includes ? { green: p.includes.green ?? null, caddy: p.includes.caddy ?? null, cart: p.includes.cart ?? null, locker: p.includes.locker ?? null, insurance: p.includes.insurance ?? null, meal: p.includes.meal ?? null } : null,
        incText: p.inclusionText || '', excText: p.exclusionText || '', notice: String(p.bookingNotice || '').slice(0, 600), cancel: p.cancelPolicy || null,
      }));
      out[x.id] = {
        id: x.id, name: d.name || x.name, nameEn: d.name_en || x.name_en || '', country: d.country || '', province: d.province || '', city: d.city || x.city || '',
        addr: d.address || '', lat: Number(d.latitude) || null, lng: Number(d.longitude) || null, tel: d.contact_phone || '', holes: d.holes || x.holes || null, par: d.par || null,
        subs: d.sub_venues || [], photos: [...new Set([d.cover_image, ...(d.gallery || [])].filter(Boolean))].slice(0, 6), priceFrom: x.price_from || null,
        products, url: `https://h5.holf.cn/ko/courses/${x.id}`, at: nowIso(),
      };
      st.detail++;
    } catch (e) { st.errors++; if (prev?.[x.id]) out[x.id] = prev[x.id]; log('HOLF 상세 실패', x.id, e.message); }
  });
  // 이번에 못 본 골프장은 지난 저장본 유지(목록에서 사라진 곳은 뺀다)
  for (const x of list) if (!out[x.id] && prev?.[x.id]) out[x.id] = prev[x.id];
  st.ok = st.detail > 0;
  return { st, data: out };
}

// ── 골프예약망 ───────────────────────────────────────────
const GR = 'https://golfreservations.club';
const strip = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
export function parseGr(html, id) {
  const name = strip((/<h1 class="court-name">([\s\S]*?)<\/h1>/.exec(html) || [])[1]);
  if (!name) return null;
  const infos = [...html.matchAll(/<div class="court-phone-number">([\s\S]*?)<\/div>/g)].map((m) => strip(m[1]));
  const en = infos.find((t) => !/^(地址|电话)/.test(t)) || '';
  const addr = (infos.find((t) => /^地址/.test(t)) || '').replace(/^地址[:：]\s*/, '');
  const tel = (infos.find((t) => /^电话/.test(t)) || '').replace(/^电话[:：]\s*/, '');
  const ll = /Home\/Map\?lat=([\d.]+)&amp;lng=([\d.]+)/.exec(html);
  const days = {};
  for (const m of html.matchAll(/<li data-dt="(\d{4}-\d\d-\d\d)"[^>]*>[\s\S]*?CNY<span>([\d.]+)<\/span>/g)) { const v = Number(m[2]); if (v > 0) days[m[1]] = v; }
  const sel = (/<li data-dt="(\d{4}-\d\d-\d\d)" class="selected-item"/.exec(html) || [])[1] || '';
  const offers = [];
  const tb = (/<tbody id="tbBody">([\s\S]*?)<\/tbody>/.exec(html) || [])[1] || '';
  for (const tr of tb.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const td = [...tr[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((m) => strip(m[1]));
    if (td.length < 4) continue;
    const price = Number((/[\d.]+/.exec(td[3].replace(/,/g, '')) || [])[0]) || null;
    offers.push({ time: td[0], svc: td[1], terms: td[2], price, inc: incFromText(td[1]) });
  }
  const holes = Number((/洞数:(\d+)/.exec(html) || [])[1]) || null;
  return { id, name, nameEn: en, addr, tel, lat: ll ? Number(ll[1]) : null, lng: ll ? Number(ll[2]) : null, holes, days, offerDate: sel, offers, url: `${GR}/Booking/Detail?CourtId=${id}`, at: nowIso() };
}
async function grAdapter(prev) {
  const st = { ok: false, ids: 0, detail: 0, errors: 0, priced: 0, at: nowIso() };
  const map = await get(`${GR}/sitemap.txt`);
  const ids = [...new Set([...[...map.matchAll(/Booking\/Detail\?CourtId=(\d+)(&IsAbroad=true)?/g)].filter((m) => !m[2]).map((m) => m[1]), ...GR_EXTRA.map(String)])];
  st.ids = ids.length;
  const out = {};
  await pool(ids.slice(0, LIMIT), 2, async (id) => {
    try {
      const g = parseGr(await get(`${GR}/Booking/Detail?CourtId=${id}`), id);
      if (!g) throw new Error('이름 없음');
      out[id] = g; st.detail++; if (Object.keys(g.days).length) st.priced++;
    } catch (e) { st.errors++; if (prev?.[id]) out[id] = prev[id]; if (st.errors < 20) log('골프예약망 실패', id, e.message); }
  }, 600);
  for (const id of ids) if (!out[id] && prev?.[id]) out[id] = prev[id];
  st.ok = st.detail > 0;
  return { st, data: out };
}

// ── 타이거부킹(링크·좌표) ─────────────────────────────────
const TB = 'https://www.tigerbooking.com';
async function tbAdapter(prev) {
  const st = { ok: false, list: 0, coords: 0, errors: 0, at: nowIso() };
  const xml = await get(`${TB}/sitemap-golf-course-detail.xml`);
  // 사이트맵에는 언어별 주소가 섞여 있다 → 한국어 화면(/kr/) 주소로 맞춘다
  const urls = [...new Set([...xml.matchAll(/<loc>[^<]*\/[a-z]{2}(?:-[a-z]{2})?\/golf-course\/([^<]*-(TACN\d+))<\/loc>/g)].map((m) => `${TB}/kr/golf-course/${m[1]}|${m[2]}`))];
  const out = {};
  for (const u of urls) {
    const [url, id] = u.split('|');
    const slug = decodeURIComponent(url.split('/golf-course/')[1] || '').replace(/-TACN\d+$/, '').replace(/_$/, '');
    out[id] = { id, url: url.replace(/&amp;/g, '&'), nameEn: slug.replace(/-/g, ' ').replace(/&amp;/g, '&').trim(), ...(prev?.[id] ? { lat: prev[id].lat, lng: prev[id].lng } : {}) };
  }
  st.list = Object.keys(out).length;
  // 좌표는 처음 보는 곳만 한 번 받는다(한 번에 최대 40곳). 쿠키가 있어야 화면이 열린다(리디렉션 쿠키만, 로그인 아님).
  const need = Object.values(out).filter((x) => x.lat == null).slice(0, Math.min(Number(process.env.CN_TB_MAX || 40), LIMIT));
  let cookie = '';
  for (const x of need) {
    if (Date.now() - t0 > TIME_CAP) break;
    try {
      let url = x.url, html = '';
      for (let hop = 0; hop < 5; hop++) {
        const r = await fetch(url, { headers: { 'User-Agent': UA, Cookie: cookie }, redirect: 'manual', signal: AbortSignal.timeout(30000) });
        const sc = r.headers.getSetCookie?.() || [];
        if (sc.length) cookie = [...new Map([...cookie.split('; ').filter(Boolean), ...sc.map((c) => c.split(';')[0])].map((c) => [c.split('=')[0], c])).values()].join('; ');
        if (r.status >= 300 && r.status < 400) { url = new URL(r.headers.get('location'), url).href; continue; }
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        html = await r.text(); break;
      }
      const la = /\\?"latitude\\?":\\?"?([\d.]+)/.exec(html), lo = /\\?"longitude\\?":\\?"?([\d.]+)/.exec(html);
      x.lat = la ? Number(la[1]) : 0; x.lng = lo ? Number(lo[1]) : 0;
      if (x.lat) st.coords++;
    } catch (e) { st.errors++; log('타이거부킹 실패', x.id, e.message); }
    await sleep(1500);
  }
  st.ok = st.list > 0;
  return { st, data: out };
}

// ── 짝짓기 ───────────────────────────────────────────────
// 중국어 이름 핵심: 일반 낱말·도시·괄호를 뺀다
const GENERIC_ZH = /高尔夫|球会|俱乐部|乡村|国际|度假村|度假|酒店|球场|会所|旅游|中国|有限公司|集团|-/g;
/** 도시(한자): HOLF 도시가 '未知'(모름)이거나 비었으면 주소·이름에서 찾는다(표준 도시표 → 주소의 'OO市') */
function cityOf(city, addr = '', name = '') {
  if (city && city !== '未知') return city;
  const known = Object.keys(CITY_KO).find((k) => `${addr} ${name}`.includes(k));
  if (known) return known;
  const m = /(?:省|自治区)?([\u4e00-\u9fff]{2,3}?)市/.exec(String(addr).replace(/^.*?(省|自治区)/, ''));
  return m ? m[1] : '';
}
/** HOLF 골프장 하나가 코스별 상품을 함께 파는 곳 → 코스마다 나눈다(상품 이름이 key 로 시작하는 것만 그 코스 가격)
 *  2026-12-14 운영자 "샤먼 카이거도 코스 확인해서 합쳐줘": HOLF 상품 AB场/CD场, 골프예약망 AB场(East)·CD场(West) */
const SPLIT_HOLF = {
  319: [
    { key: 'AB', zh: '厦门凯歌高尔夫球俱乐部-AB场', en: 'KaiKou Golf Club - East Course (A.B)' },
    { key: 'CD', zh: '厦门凯歌高尔夫球俱乐部-CD场', en: 'KaiKou Golf Club - West Course (C.D)' },
  ],
};
/** 골프예약망 CourtId → HOLF 골프장 id (같은 골프장인데 이름이 달라 자동으로 못 합친 것) */
// 사이트맵에는 없지만 공개 화면이 열리는 골프예약망 번호(2026-12-14 1~1000번 확인, robots.txt 는 전체 허용).
// 다롄 금석 A·B 코스(201·295)와 날짜별 가격이 올라와 있던 중국 본토 골프장들.
const GR_EXTRA = [201, 295, 26, 185, 191, 226, 229, 352, 498, 814];
// 날짜별 가격이 아직 없어도 넣는 도시(2026-12-14 운영자 "다롄 골프장 더 찾아서 추가해줘").
// 가격이 없으니 최저가 비교에는 안 들어가고, 골프예약망·타이거부킹 링크와 전화만 보여 준다(예약 확인 등급 D).
const NOPRICE_CITY = ['大连'];
// 공급처 이름이 들쭉날쭉해 한자음 변환이 어색한 곳의 한글 이름(중국어 원문은 그대로 둔다)
const NAME_FIX = { 'cn-g201': '다롄 금석 골프클럽 A 코스(신귀장)', 'cn-g295': '다롄 금석 골프클럽 B 코스(금응장)' };
// 골프예약망 화면에 홀 수가 없는 곳(금석 36홀 = A·B 각 18홀: 중국은행 골프 혜택 목록 "大连金石高尔夫俱乐部（B场） 18洞", shougolf.com "金石 36H")
const HOLES_FIX = { 'cn-g201': 18, 'cn-g295': 18 };
// 영어 이름이 달라 자동으로 못 붙인 타이거부킹 링크(주소·좌표로 확인)
const SAME_TB = { TACN0137: 'cn-g297', TACN0140: 'cn-g298' };
const SAME_GR = {
  434: 24, // 中山温泉 新场(积尼告斯场) = 积尼告斯场(Jenny Goss)
  258: 92, // 张家界天门 = 张家界高尔夫(Sky Door), 같은 永定区
  105: 129, // 昆明华侨城云海谷(36홀) ⊃ 山景场
  626: 141, // 深圳观澜湖 ELS COURSE = 艾斯场(Els Course)
  178: 218, // 康乐园 温泉场 = 汇程温泉(康乐园)
  729: 224, // 康乐园 橡树林场 = 橡树林(Oak Forest)
  502: 333, // 威海文登天福 = 中邦天福, 둘 다 文登 世纪大道168号
  166: 17, // 阳江保利银滩 = 保利海陵岛(Yangjiang Poly), 둘 다 海陵岛
  312: 328, // 威海石岛-石岛湾 = 石岛湾(StoneBay), 같은 주소
  284: '319-ab', // 厦门凯歌 AB场(East) — HOLF AB场 상품
  283: '319-cd', // 厦门凯歌 CD场(West) — HOLF CD场 상품
  386: 78, // 黄山松柏(영문 Rainbow Course) = 松柏-彩虹谷, 같은 주소 迎宾大道78号
  226: 447, // 北京金帝-金门场 = 北京金门(Golden Gate), 같은 좌표
  229: 1936, // 北京鸿华国际 C场 = 鸿华国际 C场, 같은 좌표
};
export function zhKey(s, city = '') {
  // "嶺海(领海)"처럼 괄호 안이 바로 앞 글자의 간체·다른 표기면 그 표기로 바꾼 뒤 괄호를 지운다
  // (바로 앞 글자와 한국 한자음이 같은 다른 표기일 때만: 嶺→领. "球场(老场)"처럼 다른 말이면 그대로 지운다)
  const H = hanja();
  let x = String(s || '').replace(/([\u4e00-\u9fff]+)[（(]([\u4e00-\u9fff]{1,4})[）)]/g, (m, a, b) => {
    const tail = a.slice(-b.length);
    return a.length >= b.length && tail !== b && [...tail].every((ch, i) => H[ch] && H[ch] === H[b[i]]) ? a.slice(0, a.length - b.length) + b : m;
  }).replace(/[（(][^）)]*[）)]/g, '');
  x = x.replace(/\d+号场/g, '').replace(/[-—–][^-—–]{1,8}场$/, '').replace(/[旧新老]场/g, ''); // 코스 표시는 따로 비교
  const places = Object.keys({ ...PROV_KO, ...CITY_KO }).sort((a, b) => b.length - a.length);
  for (const p of places) x = x.replaceAll(p, '');
  if (city) x = x.replaceAll(city, '');
  return x.replace(GENERIC_ZH, '').replace(/[\s·.,，、]/g, '');
}
// 코스 표시: "-龙场", "(龙场)", "（老场）", "2号场" → 龙 / 旧 / 2  (老=旧)
const course = (s) => {
  const t = String(s || '').replace(/老/g, '旧').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[—–]/g, '-');
  const m = /(\d+)号场/.exec(t) || /[-(]\s*([^-()]{1,8}?)球?场/.exec(t) || /([旧新])场/.exec(t) || /\(([^()]{1,4}景)\)/.exec(t) || /-\s*([^-()]{2,8})\s*$/.exec(t.replace(/\([^()]*\)\s*$/, '')); // 마지막: "-格诺曼"처럼 '场' 없이 붙은 코스 이름
  return m ? m[1].trim() : '';
};
/** 같은 골프장(코스까지)인가: 핵심 이름이 같거나 한쪽이 품고(2자 이상), 코스 표시가 같고, 좌표가 있으면 8km 안 */
// 코스 표시가 같거나 한쪽이 품음("AB湖"와 "湖", "北雄鹰"와 "雄鹰")
const sameCourse = (x, y) => {
  const a = course(x), b = course(y);
  if (/^\d+$/.test(a) || /^\d+$/.test(b)) return a === b; // 코스 번호는 똑같아야 한다(1번 ≠ 10번)
  return a === b || Boolean(a && b && (a.includes(b) || b.includes(a)));
};
export function sameZh(a, b) {
  const ka = zhKey(a.name), kb = zhKey(b.name);
  // "青岛国际高尔夫俱乐部"처럼 지명·일반어만 있는 이름: 둘 다 그렇고 2km 안이면 같은 곳
  // (공급처 좌표계가 달라 1km 안팎 어긋나서 2km 까지 본다)
  if (!ka && !kb) return Boolean(a.lat && b.lat && haversineKm(a, b) <= 2 && sameCourse(a.name, b.name));
  // 핵심 이름이 짧으면("新东阳"→"新") 괄호 안까지 살린 이름으로 한 번 더 보고, 2km 안일 때만 같은 곳으로 본다
  const near2 = a.lat && b.lat && haversineKm(a, b) <= 2;
  if (near2 && ka === kb && ka) return sameCourse(a.name, b.name);
  const pa = zhKey(String(a.name).replace(/[（()）]/g, '')), pb = zhKey(String(b.name).replace(/[（()）]/g, ''));
  if (near2 && pa.length >= 2 && pb.length >= 2 && (pa === pb || pa.includes(pb) || pb.includes(pa)) && sameCourse(a.name, b.name)) return true;
  if (ka.length < 2 || kb.length < 2) return false;
  if (!(ka === kb || ka.includes(kb) || kb.includes(ka))) return false;
  if (!sameCourse(a.name, b.name)) return false;
  if (!a.lat || !b.lat || haversineKm(a, b) > 8) return false; // 좌표가 없으면 같은 곳이라 하지 않는다(푸껫 미션힐스가 선전에 붙은 일, 2026-12-14)
  return true;
}
const enKey = (s) => String(s || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/golf|country|club|resort|international|course|&|and|the|\b(cc|gc)\b/g, '').replace(/[^a-z0-9]/g, '');

// ── 오픈스트리트맵 좌표(WGS84) 짝 ─────────────────────────
function osmMatcher() {
  const osm = read('courses-osm.json', { countries: {} }).countries?.CN?.courses || [];
  return (c) => {
    if (!c.lat) return null;
    const near = osm.map((o) => ({ o, d: haversineKm(c, o) })).filter((x) => x.d <= 3).sort((a, b) => a.d - b.d);
    const k = zhKey(c.nameZh);
    const named = near.find((x) => { const ko = zhKey(x.o.name); return ko.length >= 2 && k.length >= 2 && (ko.includes(k) || k.includes(ko)); });
    const pick = named || (near.length === 1 && near[0].d <= 1.5 ? near[0] : null);
    return pick ? { lat: pick.o.lat, lng: pick.o.lng, osm: pick.o.id, d: Math.round(pick.d * 1000) } : null;
  };
}

// ── 합치기 ───────────────────────────────────────────────
function build(src) {
  const courses = [];
  const osmOf = osmMatcher();
  const add = (base) => { courses.push(base); return base; };
  // 1) HOLF 를 바탕으로
  for (const h of Object.values(src.holf || {})) {
    if ((h.country && h.country !== '中国') || /澳门|澳門|香港|Macau|Hong Kong/i.test(`${h.name || ''} ${h.city || ''} ${h.addr || ''}`)) continue; // 마카오 등은 h.country 로 거른다(중국 본토·하이난만)
    // 한 HOLF 골프장이 코스별 상품("AB场平日18洞", "CD场…")을 같이 팔면 코스마다 따로 만든다(SPLIT_HOLF)
    for (const part of SPLIT_HOLF[h.id] || [null]) {
      add({
        id: part ? `cn-h${h.id}-${part.key.toLowerCase()}` : `cn-h${h.id}`, nameZh: part ? part.zh : h.name, nameEn: part ? part.en : h.nameEn,
        cityZh: cityOf(h.city, h.addr, h.name), province: h.province, addr: h.addr, tel: h.tel,
        lat: h.lat, lng: h.lng, crsSrc: 'HOLF', holes: h.holes, par: h.par, subs: h.subs, photos: h.photos, photoSrc: h.photos?.length ? 'HOLF GOLF' : '',
        holf: h, holfPart: part ? part.key : '', gr: null, tb: null,
      });
    }
  }
  // 2) 골프예약망: 같은 곳이면 붙이고, 없으면 새로
  let grMatched = 0, grAdded = 0;
  const locked = new Set(Object.values(SAME_GR).map((h) => `cn-h${h}`)); // 손으로 확인한 짝은 자동 짝 맞추기에서 건드리지 않는다
  for (const g of Object.values(src.gr || {})) {
    if (!/[\u3400-\u9fff]/.test(g.addr || '') || /香港|澳门|澳門|台湾|台灣|普吉|泰国|越南|日本|韩国|马来|印尼|菲律宾/.test(`${g.addr} ${g.name}`)) continue; // 중국 본토만
    // 이름이 달라 자동으로 못 합친 같은 골프장(2026-12-14 운영자 "중복 의심 합쳐줘", 전화·주소·영문 코스명으로 확인)
    const manual = SAME_GR[g.id] ? courses.find((c) => c.holfId === SAME_GR[g.id] || c.id === `cn-h${SAME_GR[g.id]}`) : null;
    if (manual) { if (!manual.gr || Object.keys(g.days || {}).length > Object.keys(manual.gr.days || {}).length) manual.gr = g; grMatched++; if (!manual.tel && g.tel) manual.tel = g.tel; continue; }
    const same = (c) => sameZh({ name: c.nameZh, lat: c.lat, lng: c.lng }, { name: g.name, lat: g.lat, lng: g.lng });
    const hit = courses.find((c) => !locked.has(c.id) && c.holf && !c.gr && same(c)) || courses.find((c) => !locked.has(c.id) && same(c));
    if (hit) {
      // 이미 골프예약망 짝이 있는 곳에 같은 골프장이 또 올라와 있으면 새로 넣지 않고, 날짜별 가격이 더 많은 쪽을 쓴다
      if (!hit.gr || Object.keys(g.days || {}).length > Object.keys(hit.gr.days || {}).length) hit.gr = g;
      grMatched++; if (!hit.tel && g.tel) hit.tel = g.tel; continue;
    }
    if (!g.lat || (!Object.keys(g.days || {}).length && !NOPRICE_CITY.some((k) => `${g.addr} ${g.name}`.includes(k)))) continue; // 위치·가격 없는 곳은 넣지 않는다(NOPRICE_CITY 는 가격 없어도 넣음)
    if (!/[\u3400-\u9fff]/.test(g.addr || '') || /香港|澳门|澳門|台湾|台灣/.test(g.addr)) continue; // 중국 본토만(홍콩·마카오·대만·해외 주소 제외)
    const cityZh = Object.keys(CITY_KO).find((k) => g.addr.includes(k) || g.name.includes(k)) || '';
    add({ id: `cn-g${g.id}`, nameZh: g.name, nameEn: g.nameEn, cityZh, province: Object.keys(PROV_KO).find((p) => g.addr.startsWith(p)) || '', addr: g.addr, tel: g.tel, lat: g.lat, lng: g.lng, crsSrc: '골프예약망', holes: g.holes, par: null, subs: [], photos: [], photoSrc: '', holf: null, gr: g, tb: null });
    grAdded++;
  }
  // 3) 타이거부킹 링크: 영어 이름이 같고 좌표 8km 안
  let tbMatched = 0;
  for (const t of Object.values(src.tb || {})) {
    if (!t.lat) continue;
    const k = enKey(t.nameEn);
    if (k.length < 4) continue;
    const hit = courses.filter((c) => c.lat && haversineKm(c, t) <= 8 && (enKey(c.nameEn) === k || (enKey(c.nameEn).length >= 4 && (enKey(c.nameEn).includes(k) || k.includes(enKey(c.nameEn))))));
    if (hit.length === 1) { hit[0].tb = { url: t.url, nameEn: t.nameEn }; tbMatched++; }
  }
  for (const [tid, cid] of Object.entries(SAME_TB)) { const t = src.tb?.[tid], c = courses.find((x) => x.id === cid); if (t && c && !c.tb) { c.tb = { url: t.url, nameEn: t.nameEn }; tbMatched++; } }
  // 4) 좌표·이름·도시·리조트 묶음
  for (const c of courses) {
    const o = osmOf(c);
    if (o) { c.lat = o.lat; c.lng = o.lng; c.crs = 'WGS84'; c.osm = o.osm; c.osmGap = o.d; } else c.crs = '미확인';
    c.cityZh ||= Object.keys(CITY_KO).find((k) => c.addr?.includes(k)) || '';
    c.city = koCity(c.cityZh) || '기타';
    c.name = NAME_FIX[c.id] || koName(c.nameZh, c.cityZh);
    if (!c.holes && HOLES_FIX[c.id]) c.holes = HOLES_FIX[c.id];
    c.resortZh = c.nameZh.split(/[-－—]/)[0].trim();
  }
  // 5) 마지막 확인: 좌표를 맞춘 뒤 1.5km 안에 같은 이름(코스까지)의 HOLF 골프장이 있으면 골프예약망만 있던 것을 합친다
  for (const g of courses.filter((c) => !c.holf)) {
    const h = courses.find((c) => c.holf && haversineKm(c, g) <= 1.5 && sameZh({ name: c.nameZh, lat: c.lat, lng: c.lng }, { name: g.nameZh, lat: g.lat, lng: g.lng }));
    if (!h) continue;
    if (!h.gr || Object.keys(g.gr.days || {}).length > Object.keys(h.gr.days || {}).length) h.gr = g.gr;
    g.drop = true; grAdded--; grMatched++;
  }
  for (let i = courses.length - 1; i >= 0; i--) if (courses[i].drop) courses.splice(i, 1);
  // 같은 중국어 이름이 여럿(한 리조트의 여러 코스를 공급처가 같은 이름으로 올림) → 영어 코스 이름을 붙여 구분
  const dup = new Map();
  for (const c of courses) dup.set(c.nameZh, (dup.get(c.nameZh) || 0) + 1);
  for (const c of courses) if (dup.get(c.nameZh) > 1 && c.nameEn) { const m = /([A-Z][A-Za-z.' ]*COURSE|[A-Za-z.' ]+Course)\b/i.exec(c.nameEn); c.name += ` (${(m ? m[1] : c.nameEn).trim()})`; c.courseEn = m ? m[1].trim() : ''; }
  return { courses, stat: { grMatched, grAdded, tbMatched } };
}

async function main() {
  const prev = read('cn-golf.json', { src: {}, sources: {} });
  const src = { ...prev.src };
  const sources = { ...prev.sources };
  for (const [k, fn] of [['holf', holfAdapter], ['gr', grAdapter], ['tb', tbAdapter]]) {
    if (!ONLY.includes(k)) continue;
    try {
      const { st, data } = await fn(prev.src?.[k]);
      if (st.ok) src[k] = data;
      sources[k] = st;
      log(k, JSON.stringify(st));
    } catch (e) {
      sources[k] = { ...(prev.sources?.[k] || {}), ok: false, error: e.message, at: nowIso() };
      log(`${k} 어댑터 실패(지난 저장본 유지):`, e.message);
    }
  }
  const { courses, stat } = build(src);
  const out = { v: 1, at: nowIso(), sources, stat, src, courses: courses.map(({ holf, gr, tb, ...c }) => ({ ...c, holfId: holf?.id || null, holfPart: c.holfPart || '', grId: gr?.id || null, tb })) };
  fs.writeFileSync(OUT, JSON.stringify(out));
  log(`중국 골프장 ${courses.length}곳(HOLF ${courses.filter((c) => c.id.startsWith('cn-h')).length} · 골프예약망만 ${stat.grAdded} · 골프예약망 짝 ${stat.grMatched} · 타이거부킹 짝 ${stat.tbMatched}) → ${path.relative(ROOT, OUT)} (${Math.round(fs.statSync(OUT).size / 1024)}KB)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().catch((e) => { console.error('중국 수집 실패:', e.message); process.exit(0); });
