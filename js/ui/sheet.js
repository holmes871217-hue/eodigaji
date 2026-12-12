// 아래에서 올라오는 상세 창(바텀 시트)
import { CATEGORIES } from '../data/places.js';
import { photoOf, photosOf } from '../data/photos.js';
import { EVENT_TYPES } from '../data/events.js';
import { KIND_LABEL, crowdLabel, trendPct, nearbyEvents, hotOf } from '../core/scoring.js';
import { HOT_WEIGHTS, HOT_LABELS, HOT_Q_LABEL } from '../core/hot.js';
import { HOT_META } from '../data/live.js';
import { concertSheetExtra, artistSheet } from './concert.js';
import { trustBox } from './trust.js';
import { trendSheet } from './trendmap.js';
import { courseSheet } from './course.js';
import { formatMin, tripLabel } from '../core/geo.js';
import { memberLabel } from '../core/segments.js';
import { SHOP_KINDS } from '../core/nearby.js';
import { esc, icon, rangeText, heartBtn, naverQuery, googleMapUrl, kakaoPinUrl, kakaoId } from './util.js';
import { favSet, favKey } from '../core/favs.js';
import { codeInfo, forecastDays, badness, placeEnv, ENV_LABEL, FORECAST_DAYS } from '../core/weather.js';
import { fmtDate } from '../core/dates.js';
import { golfSheet, golfTourSheet, golfCourseSheet, golfStaysSheet, golfLocSheet, golfTeeSheet, domesticRoundDate } from './golf.js';
import { golfPicksSheet } from './golfplan.js';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];

/** 가는 날 이 장소 20km 안에서 열리는 축제·공연 (가까운 순, 최대 5개) */
// 목록은 core/scoring.js 의 nearbyEvents 를 그대로 쓴다(추천 카드의 "근처 …" 표시와 같은 결과).

/** 관광공사 주차 안내 글을 읽기 좋게 다듬는다. "가능요금 (무료)" → "가능", "요금 (무료)" */
function tidy(text) {
  return String(text || '')
    .replace(/(가능|불가능|불가|있음|없음)\s*(요금)/g, '$1\n$2')
    .replace(/\s*※\s*/g, '\n※ ')
    .replace(/(\S)\[/g, '$1\n[')
    .replace(/(^|\s)-\s+/g, '\n')
    .replace(/([^\s\d(~])-\s+/g, '$1\n')
    .split('\n').map((s) => s.trim()).filter(Boolean);
}

/**
 * 주차 안내 한 묶음.
 * @returns {{state: 'yes'|'no'|'unknown', title: string, short: string, lines: string[]}}
 *   short 는 추천 카드에 붙이는 짧은 말(없으면 빈 글자)
 */
export function parkingInfo(p) {
  const main = tidy(p.parking);
  const fee = tidy(p.parkingFee);
  if (!main.length && !fee.length) {
    return { state: 'unknown', title: '주차 안내가 등록돼 있지 않아요', short: '', lines: ['오른쪽 "근처 주차장" 버튼으로 가까운 주차장을 찾아보세요.'] };
  }
  const first = main[0] || '';
  const no = /^(불가|없음)/.test(first);
  const all = [...main, ...fee].join(' ');
  const free = !no && /무료/.test(all) && !/유료|\d[\d,]*\s*원/.test(all);
  const lines = [
    // "가능"·"있음"만 적힌 줄은 제목과 같은 말이라 뺀다. "가능 (500대)"는 대수만 남긴다.
    ...main.map((t) => t.replace(/^(가능|있음|불가능|불가|없음)\s*/, '').replace(/^\((.*)\)$/, '$1')).filter(Boolean),
    ...fee.map((t, i) => (i === 0 && !/^요금/.test(t) ? `요금: ${t}` : t)),
  ];
  return {
    state: no ? 'no' : 'yes',
    title: no ? '주차 불가' : free ? '주차 가능 · 무료' : '주차 가능',
    short: no ? '주차 불가' : free ? '주차 무료' : '주차 가능',
    lines: lines.length ? lines : [no ? '대중교통이나 근처 주차장을 이용해 주세요.' : '요금·대수는 가기 전에 확인해 주세요.'],
  };
}

const distText = (km) => (km < 1 ? `${Math.max(10, Math.round(km * 100) * 10)}m` : `${km.toFixed(1)}km`);


/** 장소 근처 맛집·카페 5곳. 가게를 누르면 네이버 지도로 간다. */
function shopsSheet(place, kind, data, favs) {
  const k = SHOP_KINDS[kind];
  const head = `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">${esc(place.name)} 근처 ${k.label}</h2>
        <p class="card-meta">${data?.source === 'kakao' ? '가까운 순 5곳' : '가깝고 평점 높은 순 5곳'}</p>
      </div>
    </div>`;
  if (!data || data.status === 'loading') {
    return `${head}<div class="empty shop-wait" role="status"><b>${k.icon} 근처 ${k.label} 찾는 중…</b></div>`;
  }
  if (data.status === 'error') {
    return `${head}
      <div class="empty"><b>${k.label} 목록을 불러오지 못했어요.</b><span>인터넷 연결을 확인하고 다시 눌러 주세요.</span></div>
      <div class="sheet-actions">
        <button type="button" class="btn-primary" data-action="retry-shops">다시 찾기</button>
        <a class="btn-secondary" href="https://map.naver.com/p/search/${encodeURIComponent(`${place.name} ${k.label}`)}" target="_blank" rel="noopener noreferrer">네이버 지도에서 찾기</a>
      </div>`;
  }
  if (!data.items.length) {
    return `${head}
      <div class="empty"><b>10km 안에서는 찾지 못했어요.</b></div>
      <div class="sheet-actions">
        <a class="btn-primary" href="https://map.naver.com/p/search/${encodeURIComponent(`${place.name} ${k.label}`)}" target="_blank" rel="noopener noreferrer">네이버 지도에서 찾기</a>
      </div>`;
  }
  return `${head}
    <ol class="shop-list">
      ${data.items.map((s, i) => `
      <li>
        <a class="shop has-g" href="https://map.naver.com/p/search/${encodeURIComponent(kind === 'park' && s.addr ? s.addr : naverQuery(s.nq || s.name, s.addr))}" target="_blank" rel="noopener noreferrer">
          <span class="shop-rank" aria-hidden="true">${i + 1}</span>
          <span class="shop-body">
            <span class="shop-name">${esc(s.nq || s.name)}${s.br ? ' <em class="br-badge">블루리본 선정</em>' : ''}</span>
            <span class="shop-meta">
              ${s.rating != null ? `<span class="shop-star"><i aria-hidden="true">★</i> ${s.rating.toFixed(1)}</span><span>리뷰 ${s.reviews.toLocaleString('ko-KR')}</span>` : ''}
              <span>여기서 ${distText(s.km)}</span>
            </span>
            <span class="card-meta">${esc([s.type, s.addr].filter(Boolean).join(' · '))}</span>
            ${s.fee ? `<span class="shop-fee"><b>${esc(s.fee)}</b>${s.feeSub ? `<small>${esc(s.feeSub)}</small>` : ''}</span>` : ''}
          </span>
        </a>
        ${heartBtn('shop', s.id, favs.has(favKey('shop', s.id)), 'on-shop')}
        <span class="shop-chips">
          <a class="shop-g" href="${esc(kakaoPinUrl(s))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(s.name)} 카카오맵에서 보기">카카오맵</a>
          ${s.gid ? `<a class="shop-g" href="${esc(googleMapUrl(s.name, s.gid))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(s.name)} 구글 지도에서 보기">구글 지도</a>` : ''}
        </span>
      </li>`).join('')}
    </ol>
    <p class="sample-note">${data.source === 'google'
      ? '평점·리뷰 수는 Google 지도 기준이에요(네이버는 평점을 외부에 제공하지 않아요). 네이버 지도에서 가게가 안 나오면 오른쪽 아래 "카카오맵"·"구글 지도"를 눌러 보세요(그 자리에 핀을 바로 꽂아 줘요). 리뷰가 적은 곳은 순서에서 조금 뒤로 보내고, 멀수록 점수를 조금 깎았어요.'
      : kind === 'park' ? `카카오맵에 등록된 주차장을 가까운 순으로 보여 드려요("전용"이 붙은 곳은 뺐어요). ${data.fees ? '요금·운영 정보는 서울 열린데이터광장(서울시 관리 주차장) 기준이에요. ' : ''}가기 전에 현장 안내를 꼭 확인해 주세요.` : '지금은 평점을 불러올 수 없어서 카카오맵 기준 가까운 순으로 보여 드려요.'} 거리는 직선거리예요.</p>`;
}

function placeSheet(r, tripEvents, gp, tr) {
  const p = r.place;
  const cat = CATEGORIES[p.cat] || { label: '', icon: '📍' };
  const pct = trendPct(p.trend);
  const q = encodeURIComponent(p.name);
  const photo = photoOf(p.id);
  const basePhotos = photosOf(p.id); // 옆으로 넘겨 보는 사진(최대 10장)
  // 사진이 한 장 이하면 구글 지도 사진(실시간, 저장 안 함)을 뒤에 붙인다.
  const gPhotos = basePhotos.length <= 1 ? (gp?.photos || []) : [];
  const photos = [...basePhotos, ...gPhotos.map((g) => g.src)];
  const gBy = [...new Set(gPhotos.map((g) => g.by).filter(Boolean))].slice(0, 3);
  const near = nearbyEvents(p, tripEvents);
  const tips = (p.tip || '').split(/\s+·\s+/).map((s) => s.trim()).filter(Boolean);
  const park = parkingInfo(p);

  return `
    <div class="sheet-photo ph-${esc(p.cat)}">
      <span class="pcard-fallback" aria-hidden="true">${cat.icon}</span>
      ${photos.length ? `
      <div class="slides" data-slides tabindex="0" role="group" aria-label="${esc(p.name)} 사진 ${photos.length}장${photos.length > 1 ? ', 옆으로 넘겨 보세요' : ''}">
        ${photos.map((src, i) => `<img src="${esc(src)}" alt="${esc(p.name)} 사진 ${i + 1}" ${src.startsWith('https://places.googleapis.com/') ? '' : 'referrerpolicy="no-referrer"'} ${i ? 'loading="lazy"' : ''} draggable="false">`).join('')}
      </div>
      <span class="slide-count" data-slide-count aria-hidden="true" ${photos.length > 1 ? '' : 'hidden'}>1 / ${photos.length}</span>
      <button type="button" class="slide-nav is-prev" data-action="slide" data-v="-1" aria-label="이전 사진" hidden>${icon('chevron', 20)}</button>
      <button type="button" class="slide-nav is-next" data-action="slide" data-v="1" aria-label="다음 사진" ${photos.length > 1 ? '' : 'hidden'}>${icon('chevron', 20)}</button>` : ''}
    </div>
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">${esc(p.name)}<span class="badge badge-${r.kind}">${KIND_LABEL[r.kind]}</span></h2>
        <p class="card-meta">${esc(p.region)} · ${esc(cat.label)} · 검색 위치에서 ${tripLabel(r.km, r.min)} (${r.km < 10 ? r.km.toFixed(1) : Math.round(r.km)}km)</p>
      </div>
    </div>

    <div class="park ${park.state === 'no' ? 'is-no' : ''}">
      <span class="park-icon" aria-hidden="true">P</span>
      <div class="park-body">
        <b>${esc(park.title)}</b>
        ${park.lines.map((t) => `<span>${esc(t)}</span>`).join('')}
      </div>
      <button type="button" class="park-link" data-action="open-shops" data-id="${esc(p.id)}" data-v="park">근처 주차장</button>
    </div>


    <div class="shop-btns" role="group" aria-label="근처 가게 찾기">
      ${Object.entries(SHOP_KINDS).filter(([k]) => k !== 'park').map(([k, s]) => `
      <button type="button" class="shop-btn" data-action="open-shops" data-id="${esc(p.id)}" data-v="${k}">
        <span class="shop-btn-icon" aria-hidden="true">${s.icon}</span>
        <span><b>근처 ${s.label}</b><small>평점 높은 5곳</small></span>
      </button>`).join('')}
    </div>

    ${tips.length || p.overview || p.stdOverview || p.spot ? `
    <section class="about" aria-label="볼거리 요약">
      ${tips.length ? `<h3 class="h3">이런 걸 볼 수 있어요</h3>
      <ul class="tips">${tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${p.spot ? `<h3 class="h3">어떤 곳인가요</h3>
      <ul class="tips"><li>${p.std ? `공공데이터포털 ${p.sub === '특화거리' ? '지역특화거리' : '관광지'} 등록 정보` : '카카오맵 분류'}: ${esc(p.sub || cat.label)}</li>${p.kakaoUrl ? `<li><a href="${esc(p.kakaoUrl)}" target="_blank" rel="noopener noreferrer">카카오맵에서 사진·후기 보기</a></li>` : ''}</ul>` : ''}
      ${p.overview ? `<p class="overview">${esc(p.overview)}</p><p class="credit">소개 글: 한국관광공사</p>` : p.stdOverview ? `<p class="overview">${esc(p.stdOverview)}</p><p class="credit">소개 글: 지자체 등록 정보(공공데이터포털)</p>` : ''}
    </section>` : ''}

    ${near.length ? `
    <h3 class="h3">가는 날 근처 축제·공연 <span class="count">${near.length}</span></h3>
    <ul class="near-list">
      ${near.map(({ e, km }) => {
        const d = new Date(`${e.start}T00:00:00`);
        return `
        <li>
          <button type="button" class="near-item" data-action="open-event" data-id="${esc(e.id)}">
            <span class="near-thumb ${e.photo ? 'has-photo' : ''}">
              <span class="near-date type-${esc(e.type)}"><b>${d.getMonth() + 1}/${d.getDate()}</b><small>${DOW[d.getDay()]}</small></span>
              ${e.photo ? `<img src="${esc(e.photo)}" alt="${esc(e.title)} ${e.source === 'kopis' || e.source === 'seoul' ? '포스터' : '사진'}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
            </span>
            <span class="near-body">
              <span class="near-title">${esc(e.title)}</span>
              <span class="card-meta">${esc(EVENT_TYPES[e.type] || '행사')} · ${esc(rangeText(e.start, e.end))} · 여기서 ${km < 10 ? km.toFixed(1) : Math.round(km)}km</span>
            </span>
            <span class="near-go" aria-hidden="true">${icon('chevron', 18)}</span>
          </button>
        </li>`;
      }).join('')}
    </ul>` : ''}

    <div class="stats">
      <div class="stat"><b>${Math.round(r.fam)}</b><span>우리 가족 관심도</span></div>
      <div class="stat"><b class="${pct >= 0 ? 'up' : 'down'}">${pct >= 0 ? '+' : ''}${pct}%${pct >= 100 ? ' 이상' : ''}</b><span>최근 4주 추세</span></div>
      <div class="stat"><b>${crowdLabel(p.crowd)}</b><span>혼잡 예측</span></div>
    </div>

    ${hotBox(p)}

    <h3 class="h3">사람별 점수</h3>
    <ul class="bars">
      ${r.parts
        .map(
          (x) => `
        <li>
          <span class="bar-name">${esc(memberLabel(x.member, x.index))} <em>${x.member.age}세 · 가중치 ${x.weight}</em></span>
          <span class="bar"><i style="width:${x.score}%"></i></span>
          <span class="bar-num">${x.score}</span>
        </li>`
        )
        .join('')}
    </ul>

    ${p.spot ? '' : `<p class="muted">한 달 블로그 언급 약 ${p.buzz.toLocaleString('ko-KR')}건 · 1년 누적 인기 ${p.yearly}점</p>`}
    ${trustBox(p)}
    <p class="sample-note">${p.std
      ? `지자체가 공공데이터포털에 등록한 ${p.sub === '특화거리' ? '지역특화거리' : '관광지'}예요. 인기 점수는 등록 여부와 규모로 어림한 값이라 참고만 해 주세요.`
      : p.spot
      ? '카카오 장소 검색으로 찾은 동네 장소예요. 인기 점수는 관광공사 등록 여부와 검색 순위로 어림한 값이라 참고만 해 주세요.'
      : p.sample
      ? '연습용 숫자예요. 실제 데이터 연결 전이라 참고만 해 주세요.'
      : `검색 인기·추세·블로그 수는 네이버 검색 데이터("${esc(p.keyword || p.name)}" 기준)예요.${p.local ? ' 사람별 점수는 1년 인기에 장소 분류별 경향을 더한 추정이에요.' : ''} 혼잡 예측은 아직 예시 값이에요.`}${photo ? ` <a href="${esc(photo.page)}" target="_blank" rel="noopener noreferrer">사진 출처: ${esc(photo.label || '위키미디어 공용')}</a>` : ''}${gPhotos.length ? ` 일부 사진은 Google 지도에서 그때그때 불러왔어요${gBy.length ? `(${esc(gBy.join(', '))})` : ''}.` : ''}</p>

    <div class="taste-row" role="group" aria-label="내 기록">
      <button type="button" class="taste-btn ${tr?.d ? 'is-on' : ''}" data-action="taste-visit" data-id="${esc(p.id)}" aria-pressed="${tr?.d ? 'true' : 'false'}">${tr?.d ? '✓ 다녀왔어요' : '다녀왔어요'}</button>
      <button type="button" class="taste-btn ${tr?.h ? 'is-on' : ''}" data-action="taste-hide" data-id="${esc(p.id)}" aria-pressed="${tr?.h ? 'true' : 'false'}">${tr?.h ? '숨김 해제' : '관심 없음'}</button>
    </div>
    ${tr?.d ? `<div class="taste-stars" role="group" aria-label="별점">
      <span>어땠어요?</span>
      ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star ${tr.r >= n ? 'is-on' : ''}" data-action="taste-rate" data-id="${esc(p.id)}" data-v="${n}" aria-label="${n}점">★</button>`).join('')}
    </div>` : ''}
    ${tr?.h ? '<p class="muted">관심 없음으로 숨긴 곳이에요. 추천 목록에는 나오지 않아요.</p>' : ''}
    <div class="sheet-actions">
      <a class="btn-primary" href="https://map.naver.com/p/search/${q}" target="_blank" rel="noopener noreferrer">네이버 지도에서 보기</a>
      <a class="btn-secondary" href="https://map.kakao.com/link/to/${q},${p.lat},${p.lng}" target="_blank" rel="noopener noreferrer">카카오맵 길찾기</a>
    </div>`;
}

/** 마라톤 상세: 출발 위치 지도 · 코스 그림 · 랜드마크와 코스 둘레 사진 명소 */
function runExtra(e) {
  const photos = e.photos || [];
  return `
    ${photos.length ? `<h3 class="golf-sub">랜드마크 · 코스 둘레 사진 명소 <span class="muted">${photos.length}곳</span></h3>
    <div class="run-photos">${photos.map((p) => `<figure class="run-photo"><img src="${esc(p.photo)}" alt="${esc(p.name)} 사진" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('figure').remove()"><figcaption>${esc(p.name)}${p.km ? ` · ${p.km}km` : ''}</figcaption></figure>`).join('')}</div>` : ''}
    ${e.geo !== 'region' ? `<h3 class="golf-sub">출발 위치 지도</h3>
    <div class="run-map" id="run-map" data-lat="${e.lat}" data-lng="${e.lng}" data-name="${esc(e.title)}" aria-label="${esc(e.title)} 출발 위치 지도"></div>` : ''}
    <h3 class="golf-sub">코스</h3>
    ${e.courseImg ? `<a class="run-course" href="${esc(e.courseUrl || e.courseImg)}" target="_blank" rel="noopener noreferrer"><img src="${esc(e.courseImg)}" alt="${esc(e.title)} 코스 안내 그림" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('a').outerHTML='<p class=&quot;muted&quot;>코스 그림을 불러오지 못했어요. 대회 홈페이지에서 확인해 주세요.</p>'"><small>대회 홈페이지 코스 안내 · 누르면 크게 보기</small></a>`
      : e.courseUrl ? `<p class="desc"><a href="${esc(e.courseUrl)}" target="_blank" rel="noopener noreferrer">대회 홈페이지 코스 안내 보기</a></p>`
      : `<p class="muted">코스 그림을 대회 홈페이지에서 찾지 못했어요.${e.home ? ' 아래 "대회 홈페이지 열기"에서 확인해 주세요.' : ''}</p>`}`;
}

function eventSheet(e) {
  const q = encodeURIComponent(e.title);
  return `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">${esc(e.title)}<span class="badge badge-type">${esc(EVENT_TYPES[e.type] || '행사')}</span></h2>
        <p class="card-meta">${esc(rangeText(e.start, e.end))} · ${esc(e.region)}</p>
      </div>
    </div>
    <div class="stats">
      <div class="stat"><b>${e.geo === 'region' ? '대략 ' : '약 '}${formatMin(e.min)}</b><span>검색 위치에서</span></div>
      <div class="stat"><b>${e.geo === 'region' ? '지역 기준' : `${Math.round(e.km)}km`}</b><span>직선거리</span></div>
      ${e.type === 'run' ? (() => { const ds = String(e.distText || '').split(/\s*,\s*/).filter(Boolean); return `<div class="stat"><b>${ds.length || '-'}${ds.length ? '종목' : ''}</b><span data-fit="shrink">${ds.length ? `(${esc(ds.join('·'))})` : '종목'}</span></div>`; })() : e.type === 'concert' ? `<div class="stat"><b data-fit="shrink">${esc(e.st || '-')}</b><span>공연 상태</span></div>` : `<div class="stat"><b>${e.kid ? '좋음' : '보통'}</b><span>아이 동반</span></div>`}
    </div>
    ${e.fee ? `<p class="desc"><b>요금</b> ${esc(e.fee)} <span class="muted">(공식 자료 기준, 바뀔 수 있어요)</span></p>` : ''}
    ${e.type === 'run' ? runExtra(e) : ''}
    ${e.type === 'concert' ? concertSheetExtra(e) : ''}
    ${e.type === 'run' ? `<ul class="golf-info run-info">
      ${e.time ? `<li><b>출발</b> <span>${esc(e.time)}</span></li>` : ''}
      ${e.apply ? `<li><b>접수</b> <span>${esc(e.apply)}</span></li>` : ''}
      ${e.addr ? `<li><b>주소</b> <button type="button" class="golf-copy" data-action="copy-text" data-v="${esc(e.addr)}" aria-label="주소 복사">${esc(e.addr)} <small>복사</small></button></li>` : ''}
      ${e.distText ? `<li><b>종목</b> <span>${esc(e.distText)}</span></li>` : ''}
      ${e.org ? `<li><b>주최</b> <span>${esc(e.org)}</span></li>` : ''}
      ${e.tel ? `<li><b>전화</b> <a class="golf-tel" href="tel:${esc(e.tel.replace(/[^\d+]/g, ''))}">${esc(e.tel)} <small>전화 걸기</small></a></li>` : ''}
      ${e.home ? `<li><b>홈페이지</b> <a href="${esc(e.home)}" target="_blank" rel="noopener noreferrer">대회 홈페이지 열기</a></li>` : ''}
    </ul>` : ''}
    ${e.type === 'run' ? (e.intro ? `<p class="desc">${esc(e.intro)}</p>` : '') : e.type === 'concert' ? '' : `<p class="desc">${esc(e.desc)}</p>`}
    ${e.photo && e.type !== 'run' ? `<div class="sheet-photo event-photo ${e.source === 'kopis' || e.source === 'kopis-pop' || e.source === 'seoul' ? 'is-poster' : ''}"><img src="${esc(e.photo)}" alt="${esc(e.type === 'run' && e.photoName ? `${e.photoName} 사진` : `${e.title} ${e.source === 'kopis' || e.source === 'kopis-pop' || e.source === 'seoul' ? '포스터' : '사진'}`)}" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></div>${e.type === 'run' && e.photoName ? `<p class="muted run-photo-note">사진: 대회 장소 근처 명소 "${esc(e.photoName)}"</p>` : ''}` : ''}
    <p class="sample-note">${e.sample
      ? '연습용 일정이에요. 실제 날짜와 다를 수 있으니 가기 전에 꼭 확인해 주세요.'
      : e.source === 'roadrun'
        ? `마라톤 일정: 로드런·마라톤Go·마이레이스42 대회일정을 모아 정리했어요. 접수 기간·마감·코스는 대회 공식 홈페이지에서 꼭 확인해 주세요.${e.geo === 'region' ? ' 정확한 장소를 못 찾아 지역 가운데 기준으로 거리를 계산했어요.' : ''}`
      : e.source === 'kopis'
        ? '공연 정보: KOPIS(공연예술통합전산망). 회차와 예매는 공연 정보 페이지에서 확인해 주세요.'
      : e.source === 'kopis-pop'
        ? `공연 정보: KOPIS(공연예술통합전산망) 대중음악${e.first ? `, ${e.first} 처음 확인` : ''}. 회차·가격·예매 가능 여부는 예매처에서 꼭 확인해 주세요. 포스터는 KOPIS 가 공개한 이미지예요.`
        : e.source === 'manual'
        ? '공공 자료에 아직 올라오지 않아 직접 확인해 넣은 행사예요. 일정·시간·요금이 바뀔 수 있으니 가기 전에 꼭 확인해 주세요.'
        : e.source === 'std'
        ? '지자체가 공공데이터포털에 등록한 정보 기준이에요. 일정·요금·장소가 바뀌거나 취소될 수 있으니 가기 전에 꼭 확인해 주세요.'
        : e.source === 'seoul'
        ? '서울시 문화행사 정보(서울 열린데이터광장) 기준이에요. 일정·요금·예약 여부가 바뀔 수 있으니 가기 전에 꼭 확인해 주세요.'
        : '한국관광공사 행사 정보 기준이에요. 일정이 바뀔 수 있으니 가기 전에 꼭 확인해 주세요.'}</p>
    <div class="sheet-actions">
      ${e.link
        ? `<a class="btn-primary" href="${esc(e.link)}" target="_blank" rel="noopener noreferrer">${e.source === 'roadrun' ? '대회 정보 보기' : e.source === 'seoul' || e.source === 'std' ? '행사 정보 보기' : '공연 정보 보기'}</a>`
        : `<a class="btn-primary" href="https://search.naver.com/search.naver?query=${q}" target="_blank" rel="noopener noreferrer">네이버에서 일정 확인</a>`}
      <a class="btn-secondary" href="https://map.kakao.com/link/to/${q},${e.lat},${e.lng}" target="_blank" rel="noopener noreferrer">카카오맵 길찾기</a>
    </div>`;
}

/** 비 예보 칩을 누르면 열리는 "그 지역 일기예보" 창 */
function weatherSheet(place, c, start, end, origin = false, isGolf = false) {
  const days = forecastDays(c.weather?.cells, place);
  const env = placeEnv(place);
  const note = isGolf ? '선택한 라운딩 날짜의 출발지 일일 예보입니다. 골프장 현지 또는 티업 시각의 예보는 아니에요.' : origin ? '비·눈 예보가 있으면 실내 장소를 위로, 야외 장소를 아래로 옮겨 추천해요.' : env === 'in' ? '실내 장소라 비·눈이 오면 순위를 올렸어요.' : env === 'out' ? '야외 장소라 비·눈이 오면 순위를 낮췄어요.' : '실내·야외를 함께 즐기는 곳이라 비·눈이 오면 순위를 조금 낮췄어요.';
  const rows = days.length
    ? days.map((d) => {
        const ci = codeInfo(d.code);
        const trip = d.date >= start && d.date <= end;
        const wet = badness(d) >= 0.35;
        return `<li class="wx-row${trip ? ' is-trip' : ''}${wet ? ' is-wet' : ''}"><span class="wx-date">${esc(fmtDate(d.date))}${trip ? (isGolf ? '<i>라운딩</i>' : '<i>가는 날</i>') : ''}</span><span class="wx-ico" aria-hidden="true">${ci.icon}</span><span class="wx-txt">${esc(ci.text)}</span><span class="wx-pop">☔ ${Math.round(d.pop ?? 0)}%${d.mm >= 0.5 ? ` · ${d.mm.toFixed(1)}mm` : ''}</span><span class="wx-t">${Math.round(d.tmin)}° / ${Math.round(d.tmax)}°</span></li>`;
      }).join('')
    : '<li class="wx-empty">이 지역 예보를 아직 받지 못했어요.</li>';
  return `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">${esc(place.name)} 일기예보</h2>
        <p class="muted">${isGolf ? '출발지 · 라운딩 날짜는 파란 테두리' : origin ? '검색 위치 · 가는 날은 파란 테두리' : `${esc(place.region || '')} · ${esc(ENV_LABEL[env])} 장소`}</p>
      </div>
    </div>
    <p class="wx-note">${esc(note)}</p>
    <ul class="wx-list">${rows}</ul>
    <p class="muted">출처: Open-Meteo(open-meteo.com). 오늘부터 ${FORECAST_DAYS}일 뒤까지의 예보이고, 지역은 가까운 0.5도(약 50km) 칸 기준이에요. 예보는 바뀔 수 있어요.</p>`;
}

/** 핫플 점수와 근거(신호별 백분위). 없는 신호는 "자료 없음", 서울 밖 실시간 인구는 "해당 없음"으로 그대로 보여 준다. */
function hotBox(p) {
  const pp = p.pop && !p.pop.stale ? p.pop : null;
  const hot = hotOf(p);
  if (!hot && !pp) return '';
  const fmt = (n) => Number(n).toLocaleString('ko-KR');
  const popLine = pp ? `<p class="hot-pop"><b class="pop-lvl lvl-${{ '여유': 'calm', '보통': 'mid', '약간 붐빔': 'busy', '붐빔': 'full' }[pp.lvl] || 'mid'}">${esc(pp.lvl)}</b> 지금 약 ${fmt(pp.min)}~${fmt(pp.max)}명 · ${esc(pp.t.slice(11, 16))} 기준${pp.inc ? ` · 평소 같은 요일·시각의 ${pp.inc}배` : ' · 평소 대비는 기록을 쌓는 중(2주 뒤부터)'}${pp.fc?.length ? `<br><small>예상: ${pp.fc.map(([t, l]) => `${esc(t)} ${esc(l)}`).join(' · ')}</small>` : ''}<br><small>출처: 서울시 실시간 도시데이터(${esc(pp.n)})</small></p>` : '';
  if (!hot) return `<h3 class="h3">실시간 혼잡도</h3>${popLine}`;
  const rows = Object.keys(HOT_WEIGHTS).map((k) => {
    const v = hot.p[k];
    const none = k === 'pop' && !pp ? '해당 없음' : '자료 없음';
    return `<li><span class="bar-name">${esc(HOT_LABELS[k])} <em>${Math.round(HOT_WEIGHTS[k] * 100)}%</em></span>${typeof v === 'number' ? `<span class="bar"><i style="width:${Math.round(v)}%"></i></span><span class="bar-num">${Math.round(v)}</span>` : `<span class="bar-none">${none}</span>`}</li>`;
  }).join('');
  const extra = [typeof p.hg === 'number' ? `최근 7일 검색 ${p.hg >= 0 ? '+' : ''}${p.hg}%(직전 7일 대비)` : '', typeof p.hb === 'number' ? `최근 7일 블로그 ${fmt(p.hb)}건${typeof p.hn === 'number' && !HOT_META.newsOff ? ` · 뉴스 ${fmt(p.hn)}건` : ' · 뉴스는 아직 못 모아요'}` : '', p.he ? `14일 안 근처 행사·팝업 ${p.he}곳` : ''].filter(Boolean).join(' · ');
  const at = HOT_META.at ? new Date(HOT_META.at) : null;
  return `
    <h3 class="h3">핫플 점수 <span class="count">${hot.h == null ? '-' : Math.round(hot.h)}</span> <small class="muted">${esc(HOT_Q_LABEL[hot.q])} · 자료 확보 ${Math.round(hot.cov * 100)}%</small></h3>
    ${popLine}
    <ul class="bars hot-bars">${rows}</ul>
    ${extra ? `<p class="muted">${esc(extra)}</p>` : ''}
    <p class="sample-note">막대는 비교 대상 장소들 사이의 순위(0~100)예요. 검색 값은 네이버 데이터랩의 상대 지수라 실제 검색 건수가 아니에요.${at ? ` ${at.getMonth() + 1}/${at.getDate()} 갱신.` : ''}${p.hOther ? ' 이 장소는 최근 7일 검색·화제성을 아직 재지 않아 1년 인기와 최근 추세로만 계산했어요.' : ''}</p>`;
}

export function renderSheet(state, c) {
  const s = state.ui.sheet;
  if (!s) return '';
  let inner = '';
  if (s.type === 'place') {
    const row = c.rankedAll.find((r) => r.place.id === s.id);
    if (row) inner = placeSheet(row, c.tripEvents, state.ui.gphotos?.[s.id], state.ui.taste?.places?.[s.id]);
  } else if (s.type === 'event') {
    const ev = (c.eventsAll || [...c.tripEvents, ...c.upcoming]).find((e) => e.id === s.id);
    if (ev) inner = eventSheet(ev);
  } else if (s.type === 'artist') {
    inner = artistSheet(state, c, s.id);
  } else if (s.type === 'weather' && s.id === '@golf-origin') {
    const day = domesticRoundDate(state);
    inner = weatherSheet(state.profile.origin, c, day, day, true, true);
  } else if (s.type === 'weather' && s.id === '@origin') {
    const o = state.profile.origin;
    inner = weatherSheet({ ...o, name: o.name }, c, c.wxStart, c.wxEnd, true);
  } else if (s.type === 'weather') {
    const row = c.rankedAll.find((r) => r.place.id === s.id);
    if (row) inner = weatherSheet(row.place, c, c.wxStart, c.wxEnd);
  } else if (s.type === 'trend') {
    inner = trendSheet();
  } else if (s.type === 'course') {
    inner = courseSheet(state);
  } else if (s.type === 'golf') {
    inner = golfSheet(state, c.golf, s.id, c.golfWeather, c.golfRounds);
  } else if (s.type === 'golf-course') {
    inner = golfCourseSheet(state, c.golf, s.id);
  } else if (s.type === 'golf-stays') {
    inner = golfStaysSheet(state, c.golf, s.id);
  } else if (s.type === 'golf-picks') {
    inner = golfPicksSheet(state, c.golf);
  } else if (s.type === 'golf-tee') {
    inner = golfTeeSheet(state);
  } else if (s.type === 'golf-loc') {
    inner = golfLocSheet(state);
  } else if (s.type === 'golf-tour') {
    inner = golfTourSheet(c.golf, s.id);
  } else if (s.type === 'shops' && SHOP_KINDS[s.kind]) {
    const row = c.rankedAll.find((r) => r.place.id === s.id);
    if (row) inner = shopsSheet(row.place, s.kind, state.ui.shops?.[`${s.id}|${s.kind}`], favSet(state));
  }
  if (!inner) return '';
  const canFav = s.type === 'place' || s.type === 'event'; // 가게 목록 창은 줄마다 하트가 있다
  const back = state.ui.sheetDepth > 1; // 다른 상세 창 위에 열린 창이면 "뒤로"
  return `
    <div class="scrim" data-action="close-sheet"></div>
    <section class="sheet ${s.type === 'place' ? 'has-photo' : ''} ${canFav ? 'has-fav' : ''}" data-sheet="${esc(`${s.type}:${s.id ?? ''}:${state.ui.sheetDepth || 1}`)}" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      ${canFav ? heartBtn(s.type, s.id, favSet(state).has(favKey(s.type, s.id)), 'sheet-fav') : ''}
      <button type="button" class="sheet-close" data-action="close-sheet" aria-label="${back ? '이전 화면으로' : '닫기'}">${back ? '뒤로' : '닫기'}</button>
      ${inner}
    </section>`;
}
