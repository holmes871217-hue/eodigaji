// 실제 데이터 불러오기. tools/collect.mjs 가 만든 data/places.json, data/events.json 을 읽어
// 연습용 숫자를 실제 값으로 바꾼다. 파일이 없거나 못 읽으면 연습용 데이터 그대로 동작한다.

import { PLACES, LOCAL_BASE, spotToPlace } from './places.js';
import { setRegions } from './regions.js';
import { setLivePhotos, addLivePhotos, setLivePhotoLists, addLivePhotoLists, addLiveSources } from './photos.js';
import { makeDupIndex, normName } from './dedupe.js';
import { haversineKm } from '../core/geo.js';

/** 핫플 신호 파일의 갱신 시각·기준(상세 창 안내용) */
export const HOT_META = { at: null, basis: null, popAt: null, newsOff: false };

async function getJson(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}

/** @returns {Promise<{updatedAt: string|null, events: Array|null}>} */
export async function loadLive({ skipHot = false } = {}) {
  const [placesRes, eventsRes] = await Promise.allSettled([getJson('data/places.json'), getJson('data/events.json')]);
  let updatedAt = null;
  let freeFactor = {}; // 분류별 "아이 없는 또래" 배율(직접 재지 않은 장소에 쓴다)

  if (placesRes.status === 'fulfilled') {
    const rows = placesRes.value.places || {};
    const photos = {};
    const lists = {};
    for (const p of PLACES) {
      const r = rows[p.id];
      if (!r) continue;
      if (r.interest) p.interest = { ...p.interest, ...r.interest };
      if (r.interestFree) p.interestFree = r.interestFree; // 아이 없는 또래의 실제 인기(tools/collect.mjs 의 collectKidFree)
      else if (p.local && typeof r.yearly === 'number') {
        // 전국 소소한 곳: 성별·연령대 모양은 분류 기본값, 크기는 네이버 1년 인기로 맞춘다.
        const k = r.yearly / LOCAL_BASE;
        for (const key of Object.keys(p.interest)) p.interest[key] = Math.min(100, Math.round(p.interest[key] * k));
      }
      if (typeof r.yearly === 'number') p.yearly = r.yearly;
      if (typeof r.trend === 'number') p.trend = r.trend;
      if (typeof r.buzz === 'number') p.buzz = r.buzz;
      if (r.overview) p.overview = r.overview;
      if (r.parking) p.parking = r.parking;
      if (r.parkingFee) p.parkingFee = r.parkingFee;
      if (r.photo) photos[p.id] = r.photo;
      if (Array.isArray(r.photos) && r.photos.length) lists[p.id] = r.photos;
      if (r.interest || (p.local && typeof r.yearly === 'number')) p.sample = false;
    }
    setLivePhotos(photos);
    setLivePhotoLists(lists);
    freeFactor = placesRes.value.freeFactor || {};
    for (const p of PLACES) if (!p.interestFree && freeFactor[p.cat]) p.freeFactor = freeFactor[p.cat];
    updatedAt = placesRes.value.updatedAt || null;
  }

  // 카카오로 모은 전국 동네 장소: 이미 있는 장소(또는 먼저 넣은 동네 장소)와 같은 곳·세부 시설이면 뺀다(규칙: dedupe.js).
  // 믿을 만한 쪽이 남도록 꼭 넣을 곳 > 지자체 표준데이터 > 관광공사 등록 > 인기 높은 순으로 먼저 넣는다.
  try {
    const { spots = [] } = await getJson('data/spots.json');
    const dup = makeDupIndex(PLACES);
    const rank = (x) => (x.must ? 1e6 : 0) + (x.std ? 5e5 : 0) + (x.kto ? 1e5 : 0) + (typeof x.yearly === 'number' ? x.yearly : x.base || 0);
    spots.sort((a, b) => rank(b) - rank(a));
    const photos = {};
    const lists = {};
    const sources = {};
    for (const s of spots) {
      if (PLACES.some((p) => p.id === s.id)) continue;
      if (/예정|폐업|휴업|임시휴관|공사중/.test(s.name)) continue;
      // 네이버 검색량이 거의 0인 곳(1년 인기 10점 미만)은 "남산케이블카 운전실"처럼 장소라기보다 건물 일부인 경우가 많아 뺀다.
      // 단, 사용자가 꼭 넣어 달라고 한 곳(must)·지자체 표준데이터 명소·팝업은 남긴다.
      if (typeof s.yearly === 'number' && s.yearly < 10 && !s.must && !s.std && !s.popup) continue;
      if (dup.find(s)) continue;
      const place = spotToPlace(s);
      if (freeFactor[place.cat]) place.freeFactor = freeFactor[place.cat];
      PLACES.push(place);
      dup.add(place);
      if (s.photo) photos[s.id] = s.photo;
      else if ((s.pk || s.wp)?.src) { const e = s.pk || s.wp; photos[s.id] = e.src; sources[s.id] = { page: e.page, label: e.label || '위키백과' }; }
      if (Array.isArray(s.photos) && s.photos.length) lists[s.id] = s.photos;
    }
    addLivePhotos(photos);
    addLiveSources(sources);
    addLivePhotoLists(lists);
  } catch {
    // 파일이 없으면 기존 장소만 쓴다.
  }

  // 핫플 신호(tools/hot/collect-hot.mjs 가 매일, 서울시 실시간 인구는 tools/hot/pop.mjs 가 1시간마다 만든다).
  // 새로 발굴한 동네·상권은 장소로 넣고, 모든 대상 장소에 신호 백분위(hp)·이유(hr)·실시간 인구(pop)를 붙인다. 없으면 예전 방식 그대로.
  if (!skipHot) {
    try {
      const [hot, popRes] = await Promise.all([getJson('data/hot.json'), getJson('data/hot-pop.json').catch(() => null)]);
      const photos = {}, sources = {};
      for (const a of hot.areas || []) {
        // 동네·상권은 그 안의 공원·시설(예: 여의도 ↔ 여의도한강공원)과 다른 대상이므로, 이름이 똑같은 곳이 이미 있을 때만 뺀다
        if (PLACES.some((p) => p.id === a.id || (normName(p.name) === normName(a.name) && haversineKm(p, a) < 3))) continue;
        const place = spotToPlace({ id: a.id, name: a.name, region: a.region, cat: 'area', lat: a.lat, lng: a.lng, base: LOCAL_BASE, sub: '동네·상권' });
        place.area = true; place.spot = false; place.addr = a.addr || '';
        PLACES.push(place);
        if (a.photo?.src) { photos[a.id] = a.photo.src; sources[a.id] = { page: a.photo.cid ? `https://korean.visitkorea.or.kr/detail/ms_detail.do?cotid=${a.photo.cid}` : 'https://api.visitkorea.or.kr', label: a.photo.label || '한국관광공사' }; }
      }
      addLivePhotos(photos);
      addLiveSources(sources);
      const pop = popRes?.poi || {};
      const byId = new Map(PLACES.map((p) => [p.id, p]));
      for (const [id, v] of Object.entries(hot.s || {})) {
        const p = byId.get(id);
        if (!p) continue;
        p.hp = v.p; p.hf = !!v.f; p.hr = v.r || []; p.hg = v.g; p.hb = v.b; p.hn = v.n; p.he = v.e; p.hArea = v.a || (p.area ? 'seed' : '');
        p.hOther = !!v.o;
        const pp = pop[id];
        if (pp) p.pop = { ...pp, at: popRes.at };
      }
      HOT_META.at = hot.at; HOT_META.basis = hot.basis || null; HOT_META.popAt = popRes?.at || null; HOT_META.newsOff = !!hot.newsOff;
    } catch {
      // 파일이 없으면 핫플 신호 없이 예전 점수로 동작한다.
    }
  }

  // 전국 지역 트렌드(없으면 트렌드 창만 빈 안내)
  try {
    setRegions((await getJson('data/region-trends.json')).regions);
  } catch {
    // 파일이 없으면 지역 트렌드만 빠진다.
  }

  let events = null;
  if (eventsRes.status === 'fulfilled' && Array.isArray(eventsRes.value.events)) {
    events = eventsRes.value.events.map((e) => ({ ...e, sample: false }));
    updatedAt = updatedAt || eventsRes.value.updatedAt || null;
  }
  // 마라톤 대회 일정(tools/marathon/collect.mjs, 출처 로드런·마라톤Go 등): 축제 탭 "마라톤"
  let runs = [];
  try {
    const m = await getJson('data/marathon.json');
    runs = (m.races || []).map((r) => ({
      id: `mr-${r.no}`, type: 'run', source: 'roadrun', sample: false, kid: false,
      title: r.title, start: r.date, end: r.date, region: (String(r.place || '').startsWith(r.area) ? r.place : `${r.area} ${r.place}`).trim(),
      lat: r.lat, lng: r.lng, geo: r.geo, dist: r.dist || [], distText: r.distText || '',
      org: r.org || '', tel: r.tel || '', home: r.home || '', link: r.home || r.url, // 대회 공식 홈페이지로 연결(출처 사이트는 경고가 떠서 홈페이지가 없을 때만 대신 사용)
      photo: r.photo || '', photoName: r.photoName || '', // 카드 썸네일: 대회 장소의 랜드마크(근처 명소) 사진
      photos: r.photos || [], courseImg: r.courseImg || '', courseUrl: r.courseUrl || '',
      addr: r.addr || '', time: r.time || '', apply: r.apply || '', intro: r.intro || '',
      desc: [r.distText && `종목 ${r.distText}`, r.place && `장소 ${r.place}`, r.org && `주최 ${r.org}`].filter(Boolean).join(' · '),
    }));
  } catch (e) { /* 파일이 없으면 마라톤만 빠진다 */ }
  // 대중음악 공연(tools/concert/collect-concerts.mjs, 출처 KOPIS): 행사 탭 "콘서트"에서만 보여 준다.
  // source 를 'kopis-pop' 으로 따로 둔다('kopis' 는 아동 공연이라 아이 없는 가족에게 숨기는 규칙이 걸려 있다).
  try {
    const cj = await getJson('data/concerts.json');
    CONCERT_META.at = cj.at || null;
    runs = runs.concat((cj.shows || []).map((s) => {
      const c = Number.isFinite(s.lat) ? null : AREA_CENTER[s.area];
      return {
        id: `cc-${s.id}`, kopisId: s.id, type: 'concert', source: 'kopis-pop', sample: false, kid: false,
        title: s.t, start: s.from, end: s.to || s.from, region: [s.area, s.v].filter(Boolean).join(' '), venue: s.v || '', area: s.area || '',
        lat: c ? c[0] : s.lat, lng: c ? c[1] : s.lng, geo: c ? 'region' : 'venue', addr: s.addr || '',
        photo: s.poster || '', cast: s.cast || '', time: s.time || '', fee: s.price || '', links: s.links || [], st: s.st || '', genre: s.g || '',
        first: s.first || '', chg: s.chg || null, gone: !!s.gone,
        link: `https://kopis.or.kr/por/db/pblprfr/pblprfrView.do?menuId=MNU_00020&mt20Id=${encodeURIComponent(s.id)}`,
        desc: [s.cast && `출연 ${s.cast}`, s.time && `시간 ${s.time}`].filter(Boolean).join(' · '),
      };
    }).filter((e) => e.start && Number.isFinite(e.lat)));
  } catch (e) { /* 파일이 없으면 콘서트만 빠진다 */ }
  return { updatedAt, events, runs };
}

/** 콘서트 자료를 모은 시각 */
export const CONCERT_META = { at: null };
// 공연장 좌표를 못 찾았을 때 쓰는 시·도청 근처 좌표(대략, 화면에 "지역 기준"으로 표시)
const AREA_CENTER = { 서울: [37.5665, 126.978], 부산: [35.1796, 129.0756], 대구: [35.8714, 128.6014], 인천: [37.4563, 126.7052], 광주: [35.1595, 126.8526], 대전: [36.3504, 127.3845], 울산: [35.5384, 129.3114], 세종: [36.48, 127.289], 경기: [37.2752, 127.0095], 강원: [37.8813, 127.7298], 충북: [36.6357, 127.4917], 충남: [36.6588, 126.6728], 전북: [35.8242, 127.148], 전남: [34.8161, 126.4629], 경북: [36.576, 128.5056], 경남: [35.2383, 128.6924], 제주: [33.4996, 126.5312] };
