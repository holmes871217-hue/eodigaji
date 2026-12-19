// 앱의 상태(설정값)를 보관하고 폰 안(localStorage)에 저장한다.
import { nextSaturday, todayISO, isValidISO } from './dates.js';
import { CITIES } from './geo.js';

const KEY = 'eodigaji.v1';

export const TIME_OPTIONS = [
  { v: 30, label: '30분' },
  { v: 60, label: '1시간' },
  { v: 120, label: '2시간' },
  { v: 180, label: '3시간' },
  { v: 9999, label: '전국' },
];

export const NIGHT_OPTIONS = [
  { v: 0, label: '당일치기' },
  { v: 1, label: '1박' },
  { v: 2, label: '2박' },
  { v: 3, label: '3박 이상' },
];

/** 기간에 따른 기본 이동시간: 당일 2시간, 1박 3시간, 2박 이상 전국 */
export function defaultMaxMin(nights) {
  if (nights <= 0) return 120;
  if (nights === 1) return 180;
  return 9999;
}

let seq = 0;
export function newId() {
  seq += 1;
  return `m${Date.now().toString(36)}${seq}`;
}

function defaults() {
  const seoul = CITIES[0];
  return {
    profile: {
      // 처음 실행하면 예시로 '나 + 아이' 한 명이 들어 있다. 마이페이지에서 바꾼다.
      members: [
        { id: newId(), label: '나', age: 38, gender: 'm', weight: 1 },
        { id: newId(), label: '아이', age: 7, gender: 'f', weight: 3 },
      ],
      mode: 'hot', // 'hot' 핫플레이스 | 'calm' 여유로운 곳
      date: nextSaturday(),
      nights: 0,
      origin: { type: 'city', name: seoul.name, lat: seoul.lat, lng: seoul.lng },
      car: { fuel: '', eff: null }, // 골픽 국내 주유비: 연료(gasoline·diesel·ev)와 연비(km/L, 전기는 km/kWh). 비우면 계산 안 함
    },
    favs: [], // 찜한 곳(담은 순서 = 동선 순서). core/favs.js 참고
    ui: {
      tab: 'home', // home | events | favs | deals | golf | my
      maxMin: 120,
      golf: { mode: 'dom', maxMin: 120, day: null, tee: [], country: '', city: '', max: 20, picks: [], pickN: {} }, // 골프 탭(국내 차 시간 기본 2시간)
      scope: 'all', // near(가까운 소소한 곳) | all(전체) | big(큰 나들이)
      view: 'list', // list | map
      evType: 'all',
      runDist: 'all', // 축제 탭 마라톤 종목 거르기: all | full | half | 10k | 5k
      sheet: null,
      hint: true,
      geoMsg: '',
      pick: null, // 마이페이지 지도에서 아직 확정하지 않은 가운데 좌표 { lat, lng }
      canInstall: false, // 브라우저가 설치 창을 띄울 준비가 됐는지
      installed: false, // 이미 홈 화면 아이콘으로 열었는지
    },
  };
}

export function loadState() {
  const state = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && saved.profile && Array.isArray(saved.profile.members) && saved.profile.members.length) {
      Object.assign(state.profile, saved.profile);
      // 지역 선택으로 저장된 이름에 붙어 있던 "(거점 설명)"은 떼어 낸다
      if (state.profile.origin?.type === 'city' && typeof state.profile.origin.name === 'string') state.profile.origin.name = state.profile.origin.name.replace(/\s*\([^)]*\)\s*$/, '');
      // 지역 거점이 바뀌면(예: 서울 → 강남 한석타워) 저장된 지역 위치도 새 거점으로 맞춘다
      { const o = state.profile.origin; const c = o?.type === 'city' ? CITIES.find((x) => x.name === o.name) : null; if (c) { o.lat = c.lat; o.lng = c.lng; } }
      const car = state.profile.car || {};
      state.profile.car = { fuel: ['gasoline', 'diesel', 'ev'].includes(car.fuel) ? car.fuel : '', eff: Number(car.eff) > 0 && Number(car.eff) < 100 ? Number(car.eff) : null };
      if (typeof saved.maxMin === 'number') state.ui.maxMin = saved.maxMin;
      if (saved.golf && typeof saved.golf === 'object') {
        if ([60, 90, 120, 150, 180].includes(saved.golf.maxMin)) state.ui.golf.maxMin = saved.golf.maxMin;
        if (saved.golf.mode === 'abroad') state.ui.golf.mode = 'abroad';
        if (Array.isArray(saved.golf.picks)) state.ui.golf.picks = saved.golf.picks.filter((x) => typeof x === 'string').slice(0, 10); // 해외 골프 찜
        // 해외 골프 여행 계획(찜 탭): 지금 계획과 저장한 계획들(앱을 닫아도 남게)
        const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
        if (obj(saved.golf.pickN)) state.ui.golf.pickN = Object.fromEntries(Object.entries(saved.golf.pickN).filter(([, n]) => Number.isInteger(n) && n >= 0 && n <= 10));
        if (typeof saved.golf.abDate === 'string' && saved.golf.abDate >= todayISO()) state.ui.golf.abDate = saved.golf.abDate;
        if ([0, 1, 2, 3].includes(saved.golf.abNights)) state.ui.golf.abNights = saved.golf.abNights;
        if (typeof saved.golf.abDep === 'string' && saved.golf.abDep > todayISO()) state.ui.golf.abDep = saved.golf.abDep;
        if (typeof saved.golf.abRet === 'string' && saved.golf.abRet > (state.ui.golf.abDep || todayISO())) state.ui.golf.abRet = saved.golf.abRet;
        if (obj(saved.golf.plan)) state.ui.golf.plan = { ...saved.golf.plan, open: {}, cmpDates: false, fAll: false, teeAll: {}, edit: '', fOpen: false, sOpen: false, fDet: '' };
        if (Array.isArray(saved.golf.plans)) state.ui.golf.plans = saved.golf.plans.filter((x) => obj(x) && typeof x.id === 'string' && typeof x.name === 'string' && Array.isArray(x.picks) && obj(x.plan)).slice(0, 10);
      }
      if (saved.hint === false) state.ui.hint = false;
      if (['near', 'all', 'big'].includes(saved.scope)) state.ui.scope = saved.scope;
      if (Array.isArray(saved.favs)) {
        state.favs = saved.favs
          .filter((f) => f && typeof f.key === 'string' && typeof f.name === 'string' && Number.isFinite(f.lat) && Number.isFinite(f.lng))
          .slice(0, 30);
      }
    }
  } catch (e) {
    // 저장소를 못 쓰는 환경(시크릿 모드 등)에서는 기본값으로 시작
  }
  // 저장된 날짜가 지났으면 다가오는 토요일로 바꾼다.
  if (!isValidISO(state.profile.date) || state.profile.date < todayISO()) {
    state.profile.date = nextSaturday();
  }
  return state;
}

export function saveState(state) {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ profile: state.profile, maxMin: state.ui.maxMin, hint: state.ui.hint, scope: state.ui.scope, favs: state.favs, golf: { mode: state.ui.golf.mode, maxMin: state.ui.golf.maxMin, picks: state.ui.golf.picks || [], pickN: state.ui.golf.pickN || {}, abDate: state.ui.golf.abDate || '', abNights: state.ui.golf.abNights ?? null, abDep: state.ui.golf.abDep || '', abRet: state.ui.golf.abRet || '', plan: state.ui.golf.plan || null, plans: state.ui.golf.plans || [] } })
    );
  } catch (e) {
    // 저장 실패는 무시 (앱은 계속 동작)
  }
}
