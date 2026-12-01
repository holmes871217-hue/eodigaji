// 마라톤 대회 보조 출처 — 로드런(기본)에 없는 대회를 채운다.
//  - 마라톤Go(marathongo.co.kr): 앱이 쓰는 공개 자료 파일(S3 data/marathonInfoRaw.ts) 한 번에 약 1,260건(주최·전화·홈페이지·접수기간 포함)
//  - 마이레이스42(myrace42.kr): 공개 races.json
// 합치는 기준: 같은 날짜 + (이름이 서로 겹침 | 홈페이지 주소 같음 | 전화번호 같음)이면 같은 대회로 본다.
const S3 = 'https://marathongo-image.s3.ap-northeast-2.amazonaws.com/data';
const UA = { 'User-Agent': 'Mozilla/5.0' };
const REGIONS = ['서울', '경기', '인천', '강원', '충북', '충남', '대전', '전북', '전남', '광주', '경북', '대구', '경남', '부산', '울산', '제주', '세종'];
const ALIAS = { 서울특별시: '서울', 경기도: '경기', 인천광역시: '인천', 강원특별자치도: '강원', 강원도: '강원', 충청북도: '충북', 충청남도: '충남', 대전광역시: '대전', 전북특별자치도: '전북', 전라북도: '전북', 전라남도: '전남', 광주광역시: '광주', 경상북도: '경북', 대구광역시: '대구', 경상남도: '경남', 부산광역시: '부산', 울산광역시: '울산', 제주특별자치도: '제주', 제주도: '제주', 세종특별자치시: '세종' };
export function regionOf(s) {
  const w = String(s || '').trim().split(/\s+/)[0];
  return REGIONS.includes(w) ? w : ALIAS[w] || '';
}
const get = async (url, ms = 40000) => {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.text();
};
export async function fetchMarathongo() {
  const ver = JSON.parse(await get(`${S3}/version.json`)).marathonInfoRaw || '';
  const txt = await get(`${S3}/marathonInfoRaw.ts?v=${encodeURIComponent(ver)}`, 60000);
  const arr = JSON.parse(txt.replace(/^[\s\S]*?export\s+const\s+\w+\s*=\s*/, '').replace(/;\s*$/, ''));
  return arr.filter((x) => x.isPaused !== 1 && x.raceDate && x.raceName).map((x) => ({
    src: 'marathongo', id: 1_000_000 + Number(x.id), title: String(x.raceName).trim(), date: x.raceDate,
    area: regionOf(x.region), place: String(x.place || '').trim(), org: String(x.host || '').trim(), tel: String(x.phone || '').trim(),
    home: String(x.homepageUrl || '').trim(), distText: String(x.raceTypeList || '').trim(),
    time: String(x.raceStart || '').trim(),
    apply: x.applicationStartDate ? `${x.applicationStartDate} ~ ${x.applicationEndDate || ''}`.trim() : '',
    intro: String(x.intro || '').trim(), url: `https://marathongo.co.kr/raceDetail/domestic/${encodeURIComponent(x.raceDetailUrl || '')}`,
  }));
}
export async function fetchMyrace42() {
  const arr = JSON.parse(await get('https://myrace42.kr/races.json'));
  return arr.filter((x) => !x.cancelled).map((x, i) => {
    const m = /(\d\d)\.(\d\d)\.(\d\d)/.exec(x.race_date_fmt || '');
    return m && {
      src: 'myrace42', id: 2_000_000 + i, title: String(x.name).trim(), date: `20${m[1]}-${m[2]}-${m[3]}`, area: regionOf(x.region),
      place: String(x.venue || '').trim(), org: '', tel: '', home: String(x.link || '').trim(),
      distText: String(x.distance || '').split(/\s*\/\s*/).filter(Boolean).join(','), time: '', apply: String(x.reg_period || ''), intro: '', url: String(x.link || ''),
    };
  }).filter(Boolean);
}

// ── 같은 대회 찾기 ───────────────────────────────────────────────
export const normName = (s) => String(s).replace(/\(.*?\)/g, '').replace(/제\s*\d+\s*회/g, '').replace(/20\d\d(년|년도)?/g, '').replace(/[^가-힣a-z0-9]/gi, '').toLowerCase();
const host = (u) => { try { return new URL(/^https?:/i.test(u) ? u : `http://${u}`).hostname.replace(/^www\./, ''); } catch { return ''; } };
const digits = (t) => String(t).replace(/\D/g, '');
export function sameRace(a, b) {
  if (a.date !== b.date) return false;
  const x = normName(a.title), y = normName(b.title);
  if (x && y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))))) return true;
  const ha = host(a.home), hb = host(b.home);
  const generic = /cltoo|naver|instagram|facebook|kakao|blog|cafe|smartchip|myrace|marathongo|roadrun/;
  if (ha && ha === hb && !generic.test(ha) && (x.slice(0, 2) === y.slice(0, 2) || !x || !y)) return true;
  const ta = digits(a.tel), tb = digits(b.tel);
  if (ta.length >= 8 && ta === tb && x.slice(0, 2) === y.slice(0, 2)) return true;
  return false;
}
/** base(로드런 등)에 없는 대회만 골라 돌려준다. 보조 출처끼리도 중복을 걸러 낸다. */
export function extrasNotIn(base, ...lists) {
  const have = [...base];
  const out = [];
  for (const list of lists) {
    for (const r of list) {
      if (/취소|연기|중단/.test(r.title)) continue;
      if (have.some((b) => sameRace(b, r))) continue;
      have.push(r); out.push(r);
    }
  }
  return out;
}
