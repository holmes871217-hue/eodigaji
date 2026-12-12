// 동네·골목·거리·상권을 "핫플 추천 대상"으로 관리하는 목록과 자동 발굴 규칙.
// 2026-12-12 운영자 지시서 5항: 초기 검증 후보(고정 순위·강제 노출 아님) + 전국 신규 상권 자동 발굴 공통 구조.
//
// 한 상권 = { id, name, region, kw[검색어 묶음], blog[화제성 검색어], alias[같은 상권의 다른 이름], seoul(서울시 도시데이터 장소명),
//            attach(이미 앱에 있는 장소 id — 있으면 그 장소에 점수만 붙이고 새로 만들지 않는다), geo(새 장소일 때 카카오 위치 확인 검색어) }
// 검색어 묶음은 "동네 + 카페/맛집/핫플"(이름이 두 가지면 둘 다)로 모두 같은 방식이다. "~길·~거리·~로데오"는 이름 자체가 상권이라 이름 그대로 센다.
// 좌표는 적지 않는다: 이미 있는 장소는 그 좌표를, 새 장소는 카카오 장소 검색으로 확인한 좌표만 쓴다(못 찾으면 넣지 않음).

export const hood = (...names) => names.flatMap((n) => [`${n} 카페`, `${n} 맛집`, `${n} 핫플`]);

export const SEED = [
  // 서울
  { id: 'seongsu', name: '성수동 연무장길', region: '서울 성동', kw: hood('성수', '성수동'), blog: ['성수 카페', '성수 팝업', '연무장길'], alias: ['성수카페거리', '연무장길', '성수동 카페거리'], seoul: '성수카페거리', attach: 'seongsu' },
  { id: 'euljiro-alley', name: '을지로', region: '서울 중구', kw: [...hood('을지로'), '힙지로'], blog: ['을지로 카페', '을지로 맛집', '힙지로'], alias: ['힙지로', '을지로 골목'], attach: 'euljiro-alley' },
  { id: 'mullae', name: '문래동 창작촌', region: '서울 영등포', kw: hood('문래', '문래동'), blog: ['문래 카페', '문래 맛집', '문래창작촌'], alias: ['문래창작촌', '문래동창작촌'], attach: 'mullae' },
  { id: 'hannam', name: '한남동', region: '서울 용산', kw: hood('한남동'), blog: ['한남동 카페', '한남동 맛집'], alias: ['한남동카페거리'], attach: 'std-s-1pdmbcf' },
  { id: 'haebangchon-street', name: '해방촌 신흥로', region: '서울 용산', kw: hood('해방촌'), blog: ['해방촌 카페', '해방촌 맛집'], alias: ['신흥로', '해방촌'], seoul: '해방촌·경리단길', attach: 'haebangchon-street' },
  { id: 'yeonnam', name: '연남동', region: '서울 마포', kw: hood('연남', '연남동'), blog: ['연남동 카페', '연남동 맛집', '연트럴파크'], alias: ['연트럴파크', '경의선숲길 연남'], seoul: '연남동', attach: 'yeonnam' },
  { id: 'ikseon', name: '익선동', region: '서울 종로', kw: hood('익선동'), blog: ['익선동 카페', '익선동 맛집'], alias: ['익선동 한옥골목', '익선동 한옥거리'], seoul: '익선동', attach: 'ikseon' },
  { id: 'apgujeong-rodeo', name: '압구정 로데오', region: '서울 강남', kw: ['압구정로데오', '압구정 로데오', ...hood('압구정로데오')], blog: ['압구정로데오 카페', '압구정로데오 맛집'], alias: ['압구정로데오거리'], seoul: '압구정로데오거리', attach: 'k-7990409' },
  { id: 'garosu-sinsa', name: '신사동 가로수길', region: '서울 강남', kw: ['신사동 가로수길', '가로수길 카페', '가로수길 맛집', '신사 가로수길'], blog: ['신사동 가로수길'], alias: ['가로수길'], seoul: '가로수길', geo: '신사동 가로수길' },
  { id: 'mangwon-dong', name: '망원동', region: '서울 마포', kw: [...hood('망원동', '망원'), '망리단길'], blog: ['망원동 카페', '망원동 맛집', '망리단길'], alias: ['망리단길'], attach: 'k-1852962598' },
  { id: 'gwanghwamun-cheonggye', name: '광화문·청계천', region: '서울 종로', kw: ['광화문', '청계천', ...hood('광화문')], blog: ['광화문 가볼만한곳', '청계천 산책'], alias: ['청계천', '광화문'], seoul: '종로·청계 관광특구', attach: 'k-10849847' },
  { id: 'yeouido-area', name: '여의도', region: '서울 영등포', kw: [...hood('여의도'), '여의도 데이트'], blog: ['여의도 카페', '여의도 맛집'], alias: [], seoul: '여의도', geo: '여의도공원' },
  // 전국
  { id: 'haenggung', name: '수원 행리단길', region: '경기 수원', kw: ['행리단길', ...hood('행궁동')], blog: ['행리단길', '행궁동 카페'], alias: ['행궁동'], attach: 'haenggung' },
  { id: 'gaehang-ro', name: '인천 개항로', region: '인천 동구', kw: ['개항로', '인천 개항로', ...hood('개항로'), '개항장 카페'], blog: ['인천 개항로', '개항로 카페'], alias: ['개항장'], geo: ['인천 개항로', '개항로', '개항로 카페'] },
  { id: 'sojedong', name: '대전 소제동', region: '대전 동구', kw: ['소제동', ...hood('소제동')], blog: ['소제동 카페', '대전 소제동'], alias: ['소제동 카페거리'], geo: '대전 소제동 카페거리' },
  { id: 'dongseongno', name: '대구 동성로', region: '대구 중구', kw: ['동성로', ...hood('동성로')], blog: ['동성로 카페', '동성로 맛집'], alias: [], geo: '대구 동성로' },
  { id: 'jeonpo-cafe', name: '부산 전포카페거리', region: '부산 부산진구', kw: ['전포카페거리', ...hood('전포동', '전포')], blog: ['전포카페거리', '전포 카페'], alias: ['전포동 카페거리'], attach: 'std-s-1nk0hbh' },
  { id: 'gwangalli', name: '부산 광안리', region: '부산 수영구', kw: ['광안리', ...hood('광안리')], blog: ['광안리 카페', '광안리 맛집'], alias: ['광안리해수욕장'], attach: 'k-8202423' },
  { id: 'hwangnidan', name: '경주 황리단길', region: '경북 경주', kw: ['황리단길', ...hood('황리단길')], blog: ['황리단길'], alias: ['황남동'], attach: 'hwangnidan' },
  { id: 'gaekridan', name: '전주 객리단길', region: '전북 전주', kw: ['객리단길', ...hood('객리단길')], blog: ['객리단길'], alias: ['객사길'], geo: '전주 객리단길' },
  { id: 'aewol', name: '제주 애월', region: '제주 제주시', kw: ['애월', ...hood('애월')], blog: ['애월 카페', '애월 맛집'], alias: ['애월 카페거리', '한담해변'], geo: '애월 한담해안산책로' },
];

// 서울시 실시간 도시데이터 장소명 → 앱 장소 id(같은 곳이 분명한 것만). tools/hot/data/probe-seoul.json 에서 실제 호출로 확인한 이름.
export const SEOUL_POI = {
  '성수카페거리': 'seongsu', '해방촌·경리단길': 'haebangchon-street', '익선동': 'ikseon', '연남동': 'yeonnam', '가로수길': 'garosu-sinsa',
  '압구정로데오거리': 'k-7990409', '여의도': 'yeouido-area', '종로·청계 관광특구': 'k-10849847', '이태원 앤틱가구거리': 'antique-street',
  '북촌한옥마을': null, '서울숲공원': 'seoul-forest', '서울대공원': 'seoul-grandpark', '남대문시장': 'k-7934963', '광장(전통)시장': 'gwangjang',
  '영등포 타임스퀘어': 'k-11411449',
};

// 자동 발굴: 앱 동네 장소(spots.json) 중 이름이 상권 모양이고 검색 근거가 있는 곳을 핫플 대상으로 올린다.
const AREA_NAME = /(길|거리|골목|로데오|카페거리|먹자골목|단길|문화거리|특화거리)$/;
const NOT_AREA = /가로수길$|메타세쿼이아|하트나무|산책로|둘레길|등산로|숲길|올레길|자전거길|해안도로|하늘길|부채길|해안길|은행나무길|돌담길|데크길|출렁다리|꽃길|벚꽃길/; // 가로수·산책 코스는 상권이 아니다
const norm = (s) => String(s || '').replace(/[\s·()\-_/.,]/g, '').toLowerCase();
const km = (a, b) => { const R = 6371, d = Math.PI / 180; const x = (b.lng - a.lng) * d * Math.cos(((a.lat + b.lat) / 2) * d), y = (b.lat - a.lat) * d; return Math.sqrt(x * x + y * y) * R; };

/**
 * 자동 발굴 후보: spots → [{ id(=spot id), name, region, kw:[name], blog:[name], alias:[], attach: id, auto: true }]
 * 같은 상권의 다른 이름(씨앗 목록의 별칭·이름과 같거나, 400m 안에서 이름 조각이 겹침)은 새 대상으로 만들지 않고 합친다.
 * 이름이 같아도 지역이 다르면(예: 진주 가로수길 ↔ 신사동 가로수길) 합치지 않는다.
 */
export function autoAreas(spots, seedPlaces, { max = 150 } = {}) {
  const seedNames = new Map(); // 정규화 이름 → 씨앗
  for (const a of SEED) for (const n of [a.name, ...a.alias]) seedNames.set(norm(n), a);
  const merged = [], picked = [];
  const cand = spots
    .filter((s) => AREA_NAME.test(s.name) && !NOT_AREA.test(s.name) && ['walk', 'shop', 'cafe', 'culture', 'market', 'trend'].includes(s.cat))
    .filter((s) => (typeof s.yearly === 'number' && s.yearly >= 30) || (s.disc?.b || 0) >= 10 || s.std)
    .sort((a, b) => (b.yearly || 0) - (a.yearly || 0));
  for (const s of cand) {
    if (SEED.some((a) => a.attach === s.id)) continue;
    const seed = seedNames.get(norm(s.name));
    const sp = seed && seedPlaces[seed.id];
    if (seed && sp && km(sp, s) <= 3) { merged.push({ id: s.id, name: s.name, into: seed.id }); continue; }
    const near = Object.entries(seedPlaces).find(([, p]) => p && km(p, s) <= 0.4 && overlap(p.name, s.name));
    if (near) { merged.push({ id: s.id, name: s.name, into: near[0] }); continue; }
    const dupe = picked.find((x) => km(x, s) <= 0.4 && overlap(x.name, s.name));
    if (dupe) { merged.push({ id: s.id, name: s.name, into: dupe.id }); continue; }
    picked.push({ id: s.id, name: s.name, region: s.region, lat: s.lat, lng: s.lng, kw: [s.ykw && s.ykw !== s.name ? s.ykw : s.name], blog: [s.name], alias: [], attach: s.id, auto: true });
    if (picked.length >= max) break;
  }
  return { picked, merged };
}
function overlap(a, b) {
  const na = norm(a), nb = norm(b);
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const t = (s) => new Set(String(s).replace(/[()·]/g, ' ').split(/\s+/).map((w) => w.replace(/(길|거리|골목|동)$/, '')).filter((w) => w.length >= 2));
  const A = t(a); for (const w of t(b)) if (A.has(w)) return true; return false;
}
