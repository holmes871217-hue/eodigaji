// 골프 화면: 국내(차로 갈 수 있는 골프장, 1인 총비용 낮은 순) / 해외(나라·도시별 골프 상품, 가격 낮은 순)
import { datePill, esc, icon } from './util.js';
import { teeLabel, golfHoursReady, hourCost, courseTree, courseList, fareOf, fuelCost, transportCost, FUEL_LABEL, CONTINENTS, CONTINENT_OF, golfDomestic, golfDrive, golfDays, golfCountries, golfAbroad, won, localPrice, COUNTRY_CUR, sellerName, datedUrl, localWithKrw } from '../core/golf.js';
import { sellersOf, sellersAt } from '../core/sellers.js';
import { formatMin } from '../core/geo.js';
import { staysFor, STAY_SRC, stayLink, airportPoint, ensureAirports } from '../core/stays.js';
import { routeOf } from '../core/route.js';
import { todayISO } from '../core/dates.js';
import { badness, cellKey, codeInfo, FORECAST_DAYS } from '../core/weather.js';
import { CITIES } from '../core/geo.js';
import { teePriceOf, teePricesAt } from '../core/teeprices.js';
import { golfDir, GRADE_TEXT, inquiryTexts, mapUrl } from '../core/golfdir.js';
import { courseInfoOf } from '../core/courseinfo.js';

const GOLF_TIMES = [60, 90, 120, 150, 180];
const SRC = { ts: '티스캐너', gp: '골팡', tu: '티업엔조이', gm: '골프몬' };
const WD = ['일', '월', '화', '수', '목', '금', '토'];

const dayLabel = (iso) => { const d = new Date(`${iso}T00:00:00`); return `${d.getMonth() + 1}/${d.getDate()} (${WD[d.getDay()]})`; };
const kst = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const depLabel = (dep) => (dep ? `${Number(dep.slice(4, 6))}/${Number(dep.slice(6, 8))} ${dep.slice(8, 10)}:${dep.slice(10, 12)} 출발 예상` : '');
const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)}시간${min % 60 ? ` ${min % 60}분` : ''}` : `${min}분`);

const PIN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';

/** 출발 지역 고르기 창(라운딩 일정 달력처럼 눌러서 고른다): 현재 위치 · 장소 검색 · 지역 선택 */
export function golfLocSheet(state) {
  const o = state.profile.origin || {};
  const ui = state.ui;
  return `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">출발 지역</h2>
        <p class="card-meta">지금: <b>${esc(o.name || '내 위치')}</b></p>
        <p class="card-meta">이곳에서 차로 가는 시간으로 골프장을 찾아요</p>
      </div>
    </div>
    <button type="button" class="btn-accent wide golf-loc-gps" data-action="use-gps">${PIN}현재 위치 사용</button>
    ${ui.geoMsg ? `<p class="muted" role="status">${esc(ui.geoMsg)}</p>` : ''}
    <form class="loc-search mt" data-form="loc-search" role="search">
      <label class="sr-only" for="golf-loc-q">장소나 주소로 찾기</label>
      <input id="golf-loc-q" name="q" type="search" class="input" enterkeyhint="search" autocomplete="off" placeholder="장소·주소 검색 (예: 판교역, 해운대)" value="${esc(ui.locQuery || '')}">
      <button type="submit" class="btn-dark">검색</button>
    </form>
    ${ui.locMsg ? `<p class="muted" role="status">${esc(ui.locMsg)}</p>` : ''}
    ${ui.locResults?.length ? `<ul class="loc-results" aria-label="검색 결과">${ui.locResults.map((r, i) => `<li><button type="button" class="loc-result" data-action="pick-result" data-v="${i}">${PIN}<span><b>${esc(r.name)}</b><small>${esc(r.addr || '')}</small></span></button></li>`).join('')}</ul>` : ''}
    <h3 class="golf-sub">지역 선택</h3>
    <div class="chips chips-wrap golf-loc-cities" role="group" aria-label="지역">
      ${CITIES.map((c) => `<button type="button" class="chip ${o.name === c.name ? 'is-on' : ''}" data-action="golf-loc-city" data-v="${esc(c.name)}" aria-pressed="${o.name === c.name}">${esc(c.name)}</button>`).join('')}
    </div>`;
}

export const teeList = (g) => (Array.isArray(g.tee) ? g.tee.filter((h) => Number.isInteger(h) && h >= 0 && h < 24) : []);

/** 티업 시간대 고르기: 무관 또는 1시간 단위 시간대를 여러 개 골라 "설정" */
export function golfTeeSheet(state) {
  const g = state.ui.golf;
  const draft = teeList(g); // 누르는 즉시 반영(설정 단추 없음)
  // 칸 하나 = 1시간: "5~6시"(5:00~5:59 티업)
  const h12 = (h) => (h % 12) || 12;
  const chip = (h) => `<button type="button" class="chip ${draft.includes(h) ? 'is-on' : ''}" data-action="golf-tee-h" data-v="${h}" aria-pressed="${draft.includes(h)}" aria-label="${h12(h)}시부터 ${h12(h + 1)}시 전까지">${h12(h)}~${h12(h + 1)}시</button>`;
  return `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">티업 시간</h2>
      </div>
    </div>
    <button type="button" class="chip golf-tee-any ${draft.length ? '' : 'is-on'}" data-action="golf-tee-h" data-v="" aria-pressed="${!draft.length}">무관</button>
    <h3 class="golf-sub">오전</h3>
    <div class="chips chips-wrap golf-tee-chips" role="group" aria-label="오전 시간대">${[5, 6, 7, 8, 9, 10, 11].map(chip).join('')}</div>
    <h3 class="golf-sub">오후</h3>
    <div class="chips chips-wrap golf-tee-chips" role="group" aria-label="오후 시간대">${[12, 13, 14, 15, 16, 17, 18, 19].map(chip).join('')}</div>
    <button type="button" class="btn-secondary wide golf-tee-reset" data-action="golf-tee-h" data-v="">초기화</button>`;
}

export function domesticRoundDate(state) {
  const day = state.ui.golf.day;
  return day && day >= todayISO() ? day : state.profile.date;
}

export const canForecastRound = (day) => day >= todayISO() && day <= addDays(todayISO(), FORECAST_DAYS - 1);

function roundWeather(day, place, weather) {
  const key = Number.isFinite(place?.lat) && Number.isFinite(place?.lng) ? cellKey(place.lat, place.lng) : '';
  const d = key && weather?.cells?.[key]?.[day];
  const info = Number.isFinite(d?.code) ? codeInfo(d.code) : null;
  if (!info || info.text === '—') return {
    text: day > addDays(todayISO(), FORECAST_DAYS - 1) ? '예보 전'
      : key && (weather === null || weather?.pending?.(key)) ? '불러오는 중' : '예보 없음',
  };
  const wet = badness(d) >= 0.35;
  const tmax = Number.isFinite(d.tmax) ? Math.round(d.tmax) : null;
  const pop = Number.isFinite(d.pop) ? Math.round(d.pop) : null;
  const value = wet && pop !== null ? `${pop}%` : tmax !== null ? `${tmax}°` : '';
  return { icon: info.icon, condition: info.text, tmax, pop, value, text: [info.text, value].filter(Boolean).join(' '), wet };
}

const wxText = (wx) => `${wx.icon ? `<i aria-hidden="true">${wx.icon}</i> ` : ''}${esc(wx.text)}`;

function roundBar(day, tee, origin, weather) {
  const teeText = teeLabel(tee);
  const wx = roundWeather(day, origin, weather);
  const weatherLabel = `출발지 ${origin.name || '선택 위치'} 날씨: ${wx.text}`;
  const weatherContents = `${wx.icon ? `<i aria-hidden="true">${wx.icon}</i>` : ''}<span>${esc(wx.value || wx.condition || wx.text)}</span>`;
  return `
    <div class="ctx golf-round-bar" role="group" aria-label="라운딩 날짜, 티업시간, 출발지 날씨">
      <label class="ctx-chip ctx-date">
        ${icon('cal')}<span>${esc(dayLabel(day))}</span>
        <input type="date" class="ctx-date-in" id="golf-date" data-field="golf-date" value="${esc(day)}" min="${todayISO()}" aria-label="라운딩 날짜 고르기">
      </label>
      <button type="button" class="ctx-chip" data-action="golf-tee" aria-label="티업시간 고르기, 지금 ${esc(teeText)}" title="${esc(teeText)}">
        ${icon('clock')}<span>${esc(teeText)}</span>
      </button>
      ${wx.icon ? `<button type="button" class="ctx-chip ctx-wx ${wx.wet ? 'is-wet' : ''}" data-action="open-weather" data-id="@golf-origin" aria-label="${esc(weatherLabel)} 일기예보 보기" title="${esc(weatherLabel)}">${weatherContents}</button>`
        : `<div class="ctx-chip ctx-wx" title="${esc(weatherLabel)}">${weatherContents}</div>`}
    </div>`;
}

export function renderGolf(state, data, weather = null, rounds = null) {
  const g = state.ui.golf;
  const head = `
    <div class="toggle wide golf-toggle" role="group" aria-label="국내·해외">
      <button type="button" class="toggle-btn ${g.mode === 'dom' ? 'is-on' : ''}" data-action="golf-mode" data-v="dom" aria-pressed="${g.mode === 'dom'}">국내</button>
      <button type="button" class="toggle-btn ${g.mode === 'abroad' ? 'is-on' : ''}" data-action="golf-mode" data-v="abroad" aria-pressed="${g.mode === 'abroad'}">해외</button>
    </div>`;
  if (data === undefined) return `${head}<div class="empty mt"><b>골프 자료를 불러오는 중…</b></div>`;
  if (!data) return `${head}<div class="empty mt"><b>골프 자료를 불러오지 못했어요.</b><span>인터넷 연결을 확인하고 다시 열어 주세요.</span></div>`;
  return head + (g.mode === 'abroad' ? abroad(state, data) : domestic(state, weather, rounds || domesticGolfResults(state, data)));
}

export function domesticGolfResults(state, data) {
  const g = state.ui.golf;
  const days = golfDays(data, todayISO());
  // 날짜는 마이 탭 "가는 날짜"처럼 달력에서 고른다. 처음에는 마이 탭에서 정한 가는 날짜를 쓴다.
  const day = domesticRoundDate(state);
  const inRange = days.includes(day);
  const origin = state.profile.origin;
  const tee = teeList(g);
  const waiting = tee.length > 0 && !golfHoursReady();
  const withFuel = g.domFuel !== false; // "🚗 교통비 포함"(기본 켜짐). 끄면 교통비 없이 골프 비용만
  const rows = inRange && !waiting ? golfDomestic(data, { origin, day, maxMin: g.maxMin, car: withFuel ? state.profile.car : null, tee }) : [];
  const shown = rows.slice(0, g.max || 20);
  return { days, day, inRange, origin, tee, waiting, withFuel, rows, shown };
}

function domestic(state, weather, { days, day, inRange, origin, tee, waiting, withFuel, rows, shown }) {
  const g = state.ui.golf;
  if (!days.length) return '<div class="empty mt"><b>지금 볼 수 있는 날짜 자료가 없어요.</b><span>자료는 매일 새로 모아요.</span></div>';
  return `
    <div class="pick-panel golf-panel golf-dom-panel" role="group" aria-label="국내 골프 검색 조건">
    ${roundBar(day, tee, origin, weather)}
    <div class="pick-row pick-time"><div class="chips golf-times" role="group" aria-label="가는 시간, 차로 몇 시간까지">
      ${GOLF_TIMES.map((m) => `<button type="button" class="chip ${m === g.maxMin ? 'is-on' : ''}" data-action="golf-time" data-v="${m}" aria-pressed="${m === g.maxMin}">${hm(m)}</button>`).join('')}
    </div></div>
    </div>
    <div class="golf-dom-head mt">
      <h2 class="h2">${esc(dayLabel(day))} · 총 <span data-golf-total>${rows.length}</span>곳</h2>
      <div class="golf-dom-tools">
        <button type="button" class="golf-air-toggle ${withFuel ? 'is-on' : ''}" data-action="golf-dom-fuel" aria-pressed="${withFuel}" aria-label="교통비 ${withFuel ? '포함 켜짐(누르면 골프 비용만)' : '꺼짐(누르면 교통비 더하기)'}">🚗<span>교통비 포함</span></button>
        <button type="button" class="golf-loc-mini" data-action="golf-loc" aria-label="출발 지역 바꾸기, 지금 ${esc(origin.name || '내 위치')}">${PIN}<span>${esc(origin.name || '내 위치')}</span></button>
      </div>
    </div>
    ${waiting ? '<div class="empty"><b>티업 시간별 가격을 불러오는 중…</b></div>' : rows.length ? `<ol class="list golf-list">${shown.map((r, i) => domCard(r, day, i + 1, weather)).join('')}</ol>
      ${rows.length > shown.length ? `<button type="button" class="btn-secondary more-btn" data-action="golf-more">더 보기 · 다음 ${Math.min(20, rows.length - shown.length)}곳 (남은 ${rows.length - shown.length}곳)</button>` : ''}`
      : inRange ? `<div class="empty"><b>${hm(g.maxMin)} 안에 이 날${tee.length ? ` ${esc(teeLabel(tee))}` : ''} 가격이 올라온 골프장이 없어요.</b><span>${tee.length ? '티업 시간을 바꾸거나 "무관"으로 보세요.' : '시간을 늘리거나 다른 날짜를 골라 보세요.'}</span></div>`
      : `<div class="empty"><b>이 날짜는 아직 가격 자료가 없어요.</b><span>가격은 앞으로 ${days.length}일(${dayLabel(days[0])} ~ ${dayLabel(days[days.length - 1])})치를 매일 모아요.</span></div>`}`;
}

/** 가격 출처 바로가기: 그 골프장·날짜의 예약 화면 */
export function offerUrl(c, src, day) {
  const ids = c.ids || {};
  const ts = ids.ts || /^ts-(\d+)$/.exec(c.id)?.[1];
  if (src === 'ts' && ts) return `https://www.teescanner.com/booking/detail?tab=teetime&golfclub_seq=${ts}&roundDay=${day}`;
  if (src === 'tu' && ids.tu) return `https://app.teeupnjoy.com/club/${ids.tu}?dateFirst=${day}`;
  if (src === 'gp') return 'https://www.golfpang.com/web/round/booking_list.do';
  if (src === 'gm') return 'https://www.golfmon.net/booking/list?tab=%EC%96%91%EB%8F%84';
  return { ts: 'https://www.teescanner.com/', tu: 'https://app.teeupnjoy.com/' }[src] || 'https://www.golfpang.com/';
}

/** 네이버 검색어: 골프장 이름만(예: "360도CC"). (P)·(M) 같은 표시는 떼고, CC·GC·골프 같은 말이 없으면 CC 를 붙인다 */
export const naverQuery = (name) => {
  const n = String(name || '').replace(/\((P|M|퍼|퍼9|대중제|회원제)\)/gi, '').replace(/\s*\([^)]*\)/g, '').replace(/\s(노캐디|셀프|임박|특가|마샬캐디)(?=\s|$).*$/, '').replace(/[-_](퍼9|퍼)$/, '').replace(/\s+/g, ' ').trim();
  return /(CC|GC|C\.C|G\.C|골프|컨트리|클럽|리조트|레이크|힐스|밸리|파크)/i.test(n) ? n : `${n}CC`;
};
const naverUrl = (name) => `https://m.search.naver.com/search.naver?query=${encodeURIComponent(naverQuery(name))}`;

/** 오른쪽 사진: 없거나 못 불러오면 깃발 그림 */
const thumb = (url) => `<span class="golf-thumb">${url ? `<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 21V3.5l10 4-10 4"/><path d="M4 21h10"/></svg></span>`;

const costLabel = (cost) => (cost.missing?.length ? `${cost.missing.join('·')} 미포함` : cost.estimated ? '예상 포함가' : '총비용');
const driveText = (drive) => `차로 ${drive.kind === 'kakao' ? '' : '약 '}${formatMin(drive.min)} · ${drive.km}km`;

/** 특가 꼬리표 글자: "이벤트"·"특가"·"시크릿 특가" 등 예약처 표시 그대로(길면 줄임) */
const dealText = (d) => (String(d).length > 8 ? '특가' : String(d));

/** 카드 총비용 옆 내역: 그린피 + 카트비 + 캐디피(또는 노캐디), 1인 기준 */
function costBreak(cost) {
  const est = (k) => (cost.estimated?.includes(k) ? '(예상)' : '');
  const parts = [`그린피 ${won(cost.green)}`];
  parts.push(cost.cartIncluded ? '카트비 포함' : cost.cart ? `카트비 ${won(cost.cart)}${est('카트비')}` : '카트비 모름');
  parts.push(cost.noCaddie ? '노캐디' : cost.caddie ? `캐디피 ${won(cost.caddie)}${est('캐디피')}` : '캐디피 모름');
  return parts.join('+');
}

/** 카드 아래 한 줄용 짧은 내역(넘치면 글자 크기를 줄여 한 줄), 예상값은 * 로 */
function costBreakShort(cost, fuel) {
  const n = (v) => `${Number(v || 0).toLocaleString('ko-KR')}원`;
  const est = (k) => (cost.estimated?.includes(k) ? '*' : '');
  const parts = [`그린피 ${n(cost.green)}`];
  parts.push(cost.cartIncluded ? '카트 포함' : cost.cart ? `카트비 ${n(cost.cart)}${est('카트비')}` : '카트비 ?');
  parts.push(cost.noCaddie ? '노캐디' : cost.caddie ? `캐디피 ${n(cost.caddie)}${est('캐디피')}` : '캐디피 ?');
  if (fuel) parts.push(`교통비 ${n(fuel.perPerson)}`);
  return parts.join('+');
}

function domCard({ c, cost, drive, fuel, sum }, day, rank, weather) {
  const wx = roundWeather(day, c, weather);
  const temp = wx.tmax != null ? `${wx.tmax}°` : '–';
  const rain = wx.pop != null ? `${wx.pop}%` : '–';
  const wxLabel = wx.icon ? `${wx.condition}, 최고기온 ${wx.tmax != null ? `${wx.tmax}도` : '정보 없음'}, 강수확률 ${wx.pop != null ? rain : '정보 없음'}` : wx.text;
  return `
    <li class="golf-item">
      <button type="button" class="card golf-card" data-action="golf-open" data-id="${esc(c.id)}" aria-label="${rank}위 ${esc(c.name)} 상세 보기, 골프장 날씨 ${esc(wxLabel)}">
        <span class="pcard-rank golf-no ${rank === 1 ? 'is-top' : ''}" aria-hidden="true">${rank}</span>
        <span class="golf-wx-badge${wx.wet ? ' is-wet' : ''}" aria-hidden="true" title="${esc(wxLabel)}">
          ${wx.icon ? `<span class="golf-wx-icon">${wx.icon}</span><span class="golf-wx-values">${temp} · ${rain}</span>` : `<span class="golf-wx-values">${esc(wx.text)}</span>`}
        </span>
        <span class="card-body">
          <span class="card-title">${esc(c.name)}${cost.deal ? ` <span class="golf-deal">${esc(dealText(cost.deal))}</span>` : ''}</span>
          <span class="card-meta golf-drive ${drive.kind}" title="${esc(c.area.replace('>', ' '))} · ${esc(driveText(drive))}">${esc(c.area.split('>').pop())}${c.holes ? ` · ${c.holes}홀` : ''} · ${icon('car', 13)}${esc(formatMin(drive.min))}${drive.kind === 'kakao' ? '' : ' <em>추정</em>'}</span>
          <span class="golf-price" data-fit><b>${won(sum ?? cost.total)}</b> <small>1인</small>${cost.time ? ` <span class="golf-time">${icon('clock', 12)}${esc(cost.time)}</span>` : ''}</span>
        </span>
        ${thumb(c.photo)}
        <span class="golf-break" data-fit="shrink">${esc(costBreakShort(cost, fuel))}${SRC[cost.src] ? `(${SRC[cost.src]})` : ''}</span>
      </button>
    </li>`;
}

/** 상세 사진: 추천 탭 여행지처럼 옆으로 넘겨 보는 사진(최대 5장) */
function photoSlides(c) {
  const photos = (c.photos?.length ? c.photos : c.photo ? [c.photo] : []).slice(0, 5);
  if (!photos.length) return '';
  const chev = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
  return `
    <div class="sheet-photo golf-photo">
      <div class="slides" data-slides tabindex="0" role="group" aria-label="${esc(c.name)} 사진 ${photos.length}장${photos.length > 1 ? ', 옆으로 넘겨 보세요' : ''}">
        ${photos.map((src, i) => `<img src="${esc(src)}" alt="${esc(c.name)} 사진 ${i + 1}" referrerpolicy="no-referrer" ${i ? 'loading="lazy"' : ''} draggable="false">`).join('')}
      </div>
      <span class="slide-count" data-slide-count aria-hidden="true" ${photos.length > 1 ? '' : 'hidden'}>1 / ${photos.length}</span>
      ${c.photoSrc ? `<small class="photo-src">사진: ${esc(c.photoSrc)}</small>` : ''}
      <button type="button" class="slide-nav is-prev" data-action="slide" data-v="-1" aria-label="이전 사진" hidden>${chev}</button>
      <button type="button" class="slide-nav is-next" data-action="slide" data-v="1" aria-label="다음 사진" ${photos.length > 1 ? '' : 'hidden'}>${chev}</button>
    </div>`;
}

/** 카카오골프: 가격은 로그인해야 보여서 모으지 않고, 그 골프장·그 날짜 화면으로 바로 연결한다 */
function kakaoLink(c, day) {
  const kg = c.kg?.seq || c.ids?.kg;
  if (!kg) return '';
  const k = c.kg || {};
  const n = k.cnt?.[day];
  const range = k.low ? `${Math.round(k.low / 1000) / 10}만~${Math.round(k.high / 1000) / 10}만원(약 2주 그린피)` : '';
  const info = [range, n != null ? `이 날 ${n}타임` : ''].filter(Boolean).join(' · ');
  return `<li><a href="https://www.kakao.golf/golf/${encodeURIComponent(kg)}?date=${day.replace(/-/g, '')}" target="_blank" rel="noopener noreferrer"><b>카카오골프</b><span>${esc(info || '가격은 카카오골프에서 확인')}<small>정확한 시간별 가격은 카카오골프 로그인 후 확인</small></span><i aria-hidden="true">›</i></a></li>`;
}

/**
 * 코스 정보: 총 전장·파·코스별 홀 그림(홀마다 파와 티별 거리)·평균 타수. 골프존 코스 소개 자료(tools/golf/golfzon-course.mjs).
 * 2026-12-06 운영자 "상세탭에 코스 소개 이미지 넣어줘. 총 전장은 얼만지 평균 타수는 얼만지 같은거 네이버에 나와있는것처럼"
 * (네이버·스마트스코어는 자동 수집을 막아 골프존 자료를 쓰고, 평균 타수는 스크린골프 기록이라고 밝힌다)
 */
const GZ_GRADE = [['EA', '독수리'], ['FA', '매'], ['CR', '학'], ['MA', '까치'], ['SP', '참새']];
function courseInfoBox(c) {
  const r = courseInfoOf(c.id);
  if (r === 'loading') return '<p class="muted ci-wait">코스 정보 불러오는 중…</p>';
  if (!r) return '';
  const { info: x, img, thumb } = r;
  const m = (n) => `${Number(n).toLocaleString('ko-KR')}m`;
  const holes = x.parts.reduce((s, p) => s + p.h.length, 0);
  const par18 = x.par || (x.parts.length === 2 ? x.parts.reduce((s, p) => s + p.h.reduce((t, h) => t + h[0], 0), 0) : 0);
  const len = x.len || (x.parts.length === 2 ? x.parts.reduce((s, p) => s + p.len, 0) : 0);
  const avg = x.avg ? GZ_GRADE.filter(([k]) => x.avg[k]) : [];
  const avgDay = x.avgAt ? new Date(x.avgAt * 1000) : null;
  return `
    <h3 class="golf-sub">코스 정보 <small class="golf-asof">골프존 코스 소개 기준</small></h3>
    <div class="stats ci-stats">
      <div class="stat"><b>${len ? m(len) : `${x.parts.length}개 코스`}</b><span>${len ? '총 전장(18홀·백티)' : '코스별 전장은 아래'}</span></div>
      <div class="stat"><b>${par18 ? `파${par18}` : `${holes}홀`}</b><span>${x.parts.length > 2 ? `9홀 코스 ${x.parts.length}개` : `${holes}홀`}</span></div>
      <div class="stat"><b>${x.dc || '-'} · ${x.dg || '-'}</b><span>난이도 코스·그린(10점)</span></div>
    </div>
    ${avg.length ? `<div class="ci-avg" role="group" aria-label="실력 등급별 평균 타수">
      <p class="ci-avg-h"><b>평균 타수</b> <small>골프존 스크린골프 실력 등급별${avgDay ? ` · ${avgDay.getMonth() + 1}/${avgDay.getDate()} 기준 지난주` : ''}${x.rounds ? ` · ${x.rounds.toLocaleString('ko-KR')}라운드` : ''}</small></p>
      <ul>${avg.map(([k, n]) => `<li><b>${x.avg[k]}타</b><span>${n}</span></li>`).join('')}</ul>
    </div>` : ''}
    ${x.desc ? `<p class="desc ci-desc">${esc(x.desc).replace(/\n/g, '<br>')}</p>` : ''}
    ${x.parts.map((p) => `
      <div class="ci-part">
        <p class="ci-part-h"><b>${esc(p.name)}</b> <span>${p.h.length}홀 · 파${p.h.reduce((s, h) => s + h[0], 0)} · ${m(p.len)}</span><span class="ci-legend" aria-label="티 색: 백·화이트·레드, 단위 m"><span class="tee-b"><i></i>백</span><span class="tee-w"><i></i>화이트</span><span class="tee-r"><i></i>레드</span> m</span></p>
        <ol class="ci-holes" aria-label="${esc(p.name)} 코스 홀별 그림, 옆으로 넘겨 보세요">
          ${p.h.map((h, i) => `<li>
            ${h[6] ? `<a href="${esc(img + h[6])}" target="_blank" rel="noopener noreferrer" aria-label="${i + 1}번 홀 그림 크게 보기"><img src="${esc(thumb + h[6])}" alt="${esc(p.name)} ${i + 1}번 홀 파${h[0]} 그림" loading="lazy" referrerpolicy="no-referrer" width="100" height="154"></a>` : '<span class="ci-noimg" aria-hidden="true"></span>'}
            <b>${i + 1}H <em>파${h[0]}</em></b>
            <small class="ci-tees">${[['b', '백', h[1]], ['w', '화이트', h[3]], ['r', '레드', h[5]]].filter(([, , d]) => d > 0).map(([k, t, d]) => `<span class="tee-${k}" title="${t}티 ${d}m"><i aria-hidden="true"></i>${d}</span>`).join('')}</small>
          </li>`).join('')}
        </ol>
      </div>`).join('')}
    <p class="sample-note">코스 정보·홀 그림은 골프존 코스 소개(<a href="https://www.golfzon.com/course/detail/${x.gz[0]}" target="_blank" rel="noopener noreferrer">golfzon.com</a>) 자료예요. 스크린골프용 자료라 실제 골프장 전장·코스 이름과 조금 다를 수 있어요. 평균 타수는 골프존 스크린골프에서 친 기록이에요(실제 필드 기록 아님).</p>`;
}

/** 국내 골프장 상세 창 */
export function golfSheet(state, data, id, weather = null, rounds = null) {
  const c = (data?.domestic || []).find((x) => x.id === id);
  if (!c) return '';
  const g = state.ui.golf;
  const day = domesticRoundDate(state);
  const tee = teeList(g);
  const row = rounds?.rows.find((r) => r.c.id === id);
  const cost = row?.cost || (tee.length && hourCost(c, day, tee)) || c.days?.[day];
  const drive = row?.drive || golfDrive(c, state.profile.origin);
  const fuel = row ? row.fuel : g.domFuel !== false ? transportCost(drive, state.profile.car, data.fuel, day) : null;
  const wx = roundWeather(day, c, weather);
  const priceNote = cost ? (fuel ? '1인·교통 포함'
    : cost.missing?.length ? '1인·일부 제외' : cost.estimated?.length ? '1인 예상가' : '1인 총비용') : '';
  const forecastLabel = `${dayLabel(day)} 골프장 부근 날씨: ${wx.text}`;
  const offers = cost ? [...cost.offers].sort((a, b) => (a[3] ?? a[1]) - (b[3] ?? b[1])) : [];
  const q = encodeURIComponent(c.name);
  const gmAt = (data.sources || []).find((x) => x.id === 'gm')?.cachedFrom;
  return `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">${esc(c.name)}</h2>
        <p class="card-meta">${esc(c.area.replace('>', '·'))}${c.holes ? ` · ${c.holes}홀` : ''}${c.type ? ` · ${esc(c.type)}` : ''}</p>
      </div>
    </div>
    ${photoSlides(c)}
    <div class="stats golf-dom-stats" role="group" aria-label="금액, 가는시간, 평점, 날씨">
      <div class="stat"><span>금액</span><b>${cost ? won(row?.sum ?? (cost.total + (fuel?.perPerson || 0))) : '정보 없음'}</b><span>${priceNote}</span></div>
      <div class="stat"><span>가는시간</span><b>${esc(formatMin(drive.min))}</b><span>${drive.kind === 'kakao' ? '차로 · 카카오' : '차로 · 추정'}</span></div>
      <div class="stat"><span>평점</span><b>${c.grade ? esc(c.grade) : '정보 없음'}</b><span>${c.grade ? '티스캐너' : ''}</span></div>
      <div class="stat" title="${esc(forecastLabel)}"><span>날씨</span><b class="golf-local-wx${wx.wet ? ' is-wet' : ''}">${wxText({ ...wx, text: wx.value || wx.text })}</b><span>${wx.value ? esc(wx.condition) : ''}</span></div>
    </div>
    ${cost ? `<p class="desc"><b>${icon('cal', 14)}${esc(dayLabel(day))}${cost.time ? ` ${icon('clock', 14)}${esc(cost.time)}` : ''}</b>${cost.deal ? ` <span class="golf-deal">${esc(dealText(cost.deal))}</span>` : ''}<span class="golf-break-d" data-fit>${esc(costBreak(cost))}${fuel ? `+교통비 ${esc(won(fuel.perPerson))}` : ''}${SRC[cost.src] ? `(${SRC[cost.src]})` : ''}</span></p>
    ${fuel ? `<p class="muted golf-fuel">교통비 ${won(fuel.total)} = ${state.profile.car.fuel === 'ev' ? '충전비' : '주유비'} ${won(fuel.fuel)}(왕복 ${fuel.roundKm}km ÷ 연비 ${state.profile.car.eff}km/${fuel.unit} × ${FUEL_LABEL[state.profile.car.fuel]} ${won(fuel.price)}/${fuel.unit}) + ${fuel.tollKnown ? `통행료 ${won(fuel.toll)}(왕복, 카카오 길찾기${fuel.evRate ? ` · 전기차 ${Math.round(fuel.evRate * 100)}% 감면, 원래 ${won(fuel.tollFull)}` : ''})` : `통행료 ${drive.kind === 'kakao' ? '정보 준비 중' : '모름(지도·현재 위치 출발은 거점 도시 길찾기만 통행료를 알려 줘요)'}`}${state.profile.car.fuel === 'ev' ? ' (전기 요금: 기후에너지환경부 공공 완속 충전요금 기준 고정값, 집·민간 충전기는 다를 수 있어요)' : data.fuel?.date ? ` (가격 ${esc(data.fuel.date)} ${esc(data.fuel.src || '')})` : ''}</p>` : `<p class="muted golf-fuel">마이 탭 "내 차 연비"에 연료와 연비를 적으면 왕복 교통비(주유비+통행료)도 더해져요.</p>`}` : `<p class="desc">${esc(dayLabel(day))}에는 올라온 가격이 없어요.</p>`}
    ${offers.length ? `<h3 class="golf-sub">예약하러 가기 · 플랫폼별 가격 <small class="golf-asof">${esc(kst(data.updatedAt))} 기준 · 지금은 다를 수 있어요</small></h3>
    <ul class="golf-links">
      ${offers.map(([src, price, count, total, note]) => `<li><a href="${esc(offerUrl(c, src, day))}" target="_blank" rel="noopener noreferrer"><b>${SRC[src] || esc(src)}</b><span>그린피 ${won(price)} · ${count}${src === 'gp' ? '건' : '타임'}${total ? ` · 1인 ${won(total)}` : ''}${src === 'gm' && gmAt ? `<small>양도 글 · ${esc(kst(gmAt))} 자료</small>` : ''}${src === 'gp' && note ? `<small>최저가 글: ${esc(note)} · 골팡 목록에서 이 시각을 찾으세요</small>` : ''}</span><i aria-hidden="true">›</i></a></li>`).join('')}
      ${kakaoLink(c, day)}
    </ul>` : ''}
    ${courseInfoBox(c)}
    <ul class="golf-info">
      ${c.addr ? `<li><b>주소</b> <button type="button" class="golf-copy" data-action="copy-text" data-v="${esc(c.addr)}" aria-label="주소 복사">${esc(c.addr)} <small>복사</small></button></li>` : ''}
      ${c.tel ? `<li><b>전화</b> <a class="golf-tel" href="tel:${esc(String(c.tel).replace(/[^\d+]/g, ''))}">${esc(c.tel)} <small>전화 걸기</small></a></li>` : ''}
    </ul>
    <div class="sheet-actions">
      <a class="btn-secondary" href="${esc(naverUrl(c.name))}" target="_blank" rel="noopener noreferrer">네이버에서 찾기</a>
      <a class="btn-secondary" href="https://map.kakao.com/link/to/${q},${c.lat},${c.lng}" target="_blank" rel="noopener noreferrer">카카오맵 길찾기</a>
    </div>
    <p class="sample-note">가격은 ${esc(kst(data.updatedAt))}에 플랫폼(티스캐너·티업엔조이·골팡·골프몬)에 올라온 값을 모은 것이라 예약할 때 달라질 수 있어요. 1인 비용은 그린피에 카트비·캐디피(팀 요금 ÷ 4)를 더한 값이고, 모르는 항목은 같은 지역 골프장 중간값으로 채워 "예상"으로 표시해요.</p>`;
}

const HEART_SM = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.3A4.4 4.4 0 0 1 12 7.4a4.4 4.4 0 0 1 7.5 2.8c0 5.7-7.5 10.3-7.5 10.3z"/></svg>';
const HEART = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.3A4.4 4.4 0 0 1 12 7.4a4.4 4.4 0 0 1 7.5 2.8c0 5.7-7.5 10.3-7.5 10.3z"/></svg>';
const ICON_FLAG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 21V4l11 4.5L6 13"/></svg>';
const ICON_BAG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="7" width="16" height="13" rx="2"/><path d="M9 7V4h6v3"/></svg>';

// 해외 패키지 상품: 화면이 복잡해 잠시 숨김(2026-11-24 운영자 지시). 다시 보이려면 true 로 바꾸면 된다(코드·수집은 그대로 있음)
export const SHOW_PACKS = false;

function abroad(state, data) {
  const g = state.ui.golf;
  const kind = SHOW_PACKS && g.kind === 'pack' ? 'pack' : 'course';
  const t = abroadTrip(state);
  const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  const n = (g.picks || []).length;
  // 추천 탭과 같은 모양: 위 조건 띠(출국 · 귀국 · 박 수) + 큰 버튼(라운딩 플래너)
  return `
    ${tripBar(t)}
    <div class="pick-panel golf-panel">
      <div class="modes modes-1">
        <button type="button" class="mode mode-hot ${n ? 'is-on' : ''} pl-entry" data-action="golf-picks" aria-label="라운딩 플래너 열기, 골프장 ${n}곳">
          ${icon('flag', 26)}
          <span><b>라운딩 플래너</b><small>${n ? `골프장 ${n}곳 · 라운딩 최대 ${t.rounds}번` : '골프장 카드의 하트를 누르면 담겨요'}</small></span>
          <i aria-hidden="true">›</i>
        </button>
      </div>
    </div>
    ${kind === 'pack' ? abroadPacks(state, data) : abroadCourses(state, data)}`;
}
/** 추천 탭 조건 띠와 같은 모양: [✈ 출국 12/17(목)] [귀국 12/20(일)] [🌙 3박 4일]. 올해가 아니면 연도도 붙인다 */
export function tripBar(t, { ids = true } = {}) {
  const thisY = todayISO().slice(0, 4);
  const txt = (iso) => { const d = new Date(`${iso}T00:00:00`); return `${iso.slice(0, 4) !== thisY ? `${iso.slice(2, 4)}.` : ''}${d.getMonth() + 1}/${d.getDate()}(${'일월화수목금토'[d.getDay()]})`; };
  const pill = (kind, label, iso, field, min) => `<label class="ctx-chip ctx-date ${kind === 'out' ? 'is-main' : ''}">${icon(kind, 16)}<span>${txt(iso)}</span><input type="date" class="ctx-date-in" value="${esc(iso)}" min="${esc(min)}" data-field="${field}"${ids ? ` id="${field}"` : ''} aria-label="${label} 날짜 바꾸기"></label>`;
  return `<div class="ctx trip-bar" role="group" aria-label="여행 날짜">
    ${pill('out', '출국', t.dep, 'golf-ab-dep', addDays(todayISO(), 1))}
    ${pill('back', '귀국', t.ret, 'golf-ab-ret', addDays(t.dep, 1))}
    <span class="ctx-chip trip-n">${icon('moon', 16)}<span>${t.nights}박${t.days}일</span></span>
  </div>`;
}
/** 해외 일정: 출국일·귀국일(직접 고름) → 박 수·라운딩 가능한 날은 자동 계산
 *  처음 값: 예전 저장값(라운딩 첫날·박 수)이 있으면 그것으로, 없으면 마이 탭 날짜 전날 출국 · 3박 */
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 864e5);
export function abroadTrip(state) {
  const g = state.ui.golf;
  const min = addDays(todayISO(), 1);
  let dep = g.abDep;
  if (!(dep >= min)) {
    const first = g.abDate || state.profile.date;
    dep = first && addDays(first, -1) >= min ? addDays(first, -1) : min;
  }
  let ret = g.abRet;
  if (!(ret > dep)) {
    const old = [1, 2, 3].includes(Number(g.abNights)) ? Number(g.abNights) + 1 : 3;
    ret = addDays(dep, old);
  }
  const nights = daysBetween(ret, dep);
  // 라운딩은 출국 다음 날부터 귀국일까지(귀국편이 저녁·밤이면 귀국일도 라운딩 가능). 플래너에서 날마다 바꿀 수 있다
  const round = addDays(dep, 1);
  const rounds = Math.max(1, daysBetween(ret, round) + 1);
  return { dep, ret, round, last: ret, out: ret, nights, days: nights + 1, golfNights: nights, rounds };
}
export { addDays, daysBetween };

/** 골프장 1인 비용 + 항공권(라운딩 일정 실시간 조회값 → 없으면 모아 둔 예상값) */
/** 골프 1인 1회 가격: 최저가 예약처 값(라운딩 날이 주말이면 토요일 기준, 평일이면 수요일 기준) → 없으면 몽키트래블 상품 가격 */
export function golfPrice(c, trip) {
  const tp0 = teePriceOf(c.id, trip?.round);
  // 라운딩 날 근처(3주 안) 기준일에 가격이 없으면 다른 달 가격을 대신 쓰지 않고 "가격 없음"으로 둔다(2026-12-29 운영자 "3월 가격이 없으면 없다고 보여주면 되지")
  if (tp0?.far) return { pp: 0, tp: null, none: trip.round };
  const tp = tp0;
  if (!tp && c.cnDays) { const d = cnDay(c, trip?.round); if (d) return { pp: d.pp, tp: null, cn: d }; }
  return { pp: tp?.pp || c.price || 0, tp };
}
/** 중국 골프장: 라운딩 날 1인 가격(조건 확인된 것 중 최저). 그날 값이 없으면 같은 요일 종류(평일/주말)의 가장 가까운 날 */
const CN_SRC = { gr: '골프예약망', holf: 'HOLF GOLF' };
export function cnDay(c, round) {
  const days = c?.cnDays || {};
  const ds = Object.keys(days).sort();
  if (!ds.length) return null;
  const isWe = (d) => [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay());
  const we = round ? isWe(round) : false;
  const d = (round && days[round] ? round : '') || ds.find((k) => k >= (round || '') && isWe(k) === we) || ds.find((k) => isWe(k) === we) || ds[0];
  const [pp, s] = days[d];
  return { date: d, exact: d === round, pp, src: s, name: CN_SRC[s] || s, grade: s === 'gr' ? 'B' : 'C' };
}
/** 예약 확인 등급(지시서 9절) */
export const BOOK_GRADE = { A: '실시간 티타임 확인', B: '날짜별 가격 확인(빈자리 미확인)', C: '참고 가격(날짜별 가격 미확인)', D: '직접 문의' };
export function courseCost(c, trip) {
  const { pp, tp, cn, none } = golfPrice(c, trip);
  const golf = pp * (trip.rounds || 1); // 라운딩 횟수만큼
  const f = fareOf(c.air?.iata, trip);
  const live = f?.state === 'ok' ? f.pick.price : null;
  const fare = live || c.air?.fare || 0;
  return { golf, pp, tp, cn, none, rounds: trip.rounds || 1, fare, live: Boolean(live), loading: f?.state === 'loading', fareInfo: f?.state === 'ok' ? f : null, total: golf + fare };
}

/** 지금 화면에 보이는 해외 골프장 카드의 공항들(항공권 실시간 조회 대상) */
export function abroadFareNeeds(state, data) {
  const g = state.ui.golf;
  if (state.ui.tab !== 'golf' || g.mode !== 'abroad' || !data?.courses) return null;
  const trip = abroadTrip(state);
  if (g.kind === 'pack') return { trip, iatas: packRows(state, data, trip).rows.slice(0, g.max || 20).filter((t) => t.flightIncl === 'no').map((t) => t.flight?.iata || t.iata).filter(Boolean) };
  const { rows, view } = abroadRows(state, data, trip);
  const pickAir0 = (g.picks || []).map((id) => data.courses.find((c) => c.id === id)?.air?.iata).filter(Boolean);
  if (view === 'golf') return { trip, iatas: pickAir0, pickIatas: pickAir0 }; // 1인 골프만 볼 때는 목록 항공권은 조회하지 않고 찜한 곳만
  const pickAir = (g.picks || []).map((id) => data.courses.find((c) => c.id === id)?.air?.iata);
  return { trip, iatas: [...rows.slice(0, g.max || 20).map((r) => r.c.air?.iata), ...pickAir].filter(Boolean), pickIatas: pickAir.filter(Boolean) };
}

function abroadRows(state, data, trip) {
  const g = state.ui.golf;
  const tree = courseTree(data.courses);
  const conts = CONTINENTS.filter((c) => tree.has(c));
  const cont = conts.includes(g.cont) ? g.cont : '';
  const countries = cont ? [...tree.get(cont).keys()] : [];
  const country = countries.includes(g.country) ? g.country : '';
  const cities = country ? [...tree.get(cont).get(country)].sort((a, b) => b[1] - a[1]) : [];
  const city = cities.some(([n]) => n === g.city) ? g.city : '';
  const holes = ['18', '9', 'all'].includes(g.abHoles) ? g.abHoles : '18';
  // 가격 보기: 'golf' = 1인 골프 가격만(기본), 'total' = 1인 골프 비용 + 항공권
  const view = g.abView === 'total' ? 'total' : 'golf';
  const costOf = view === 'golf' ? (c) => { const { pp, tp, cn, none } = golfPrice(c, trip); return { golf: pp, pp, tp, cn, none, rounds: 1, fare: 0, total: pp, golfOnly: true }; } : (c) => courseCost(c, trip);
  const rows = courseList(data.courses, { cont, country, city, holes, costOf });
  return { rows, conts, cont, countries, country, cities, city, holes, view };
}
/** 해외 골프장(몽키트래블처럼): 대륙 → 나라 → 도시, 사진 카드, 1인당 가격 */
function abroadCourses(state, data) {
  const g = state.ui.golf;
  const trip = abroadTrip(state);
  const { rows, conts, cont, countries, country, cities, city, holes, view } = abroadRows(state, data, trip);
  const shown = rows.slice(0, g.max || 20);
  const chip = (act, v, label, on) => `<button type="button" class="chip ${on ? 'is-on' : ''}" data-action="${act}" data-v="${esc(v)}" aria-pressed="${on}">${esc(label)}</button>`;
  return `
    <h2 class="h2 mt">나라</h2>
    <div class="chips chips-wrap" role="group" aria-label="대륙">${chip('golf-cont', '', '전체', !cont)}${conts.map((c) => chip('golf-cont', c, c, c === cont)).join('')}</div>
    ${countries.length ? `<div class="chips chips-wrap" role="group" aria-label="나라">${chip('golf-country', '', `${cont} 전체`, !country)}${countries.map((c) => chip('golf-country', c, c, c === country)).join('')}</div>` : ''}
    ${cities.length > 1 ? `<div class="chips golf-cities" role="group" aria-label="도시">${chip('golf-city', '', `${country} 전체`, !city)}${cities.map(([n, k]) => chip('golf-city', n, `${n} ${k}`, n === city)).join('')}</div>` : ''}
    <div class="golf-head">
      <h2 class="h2">골프장 총 <span data-golf-total>${rows.length}</span>곳</h2>
      <div class="golf-filters">
      <button type="button" class="golf-air-toggle ${view === 'total' ? 'is-on' : ''}" data-action="golf-ab-air" aria-pressed="${view === 'total'}" aria-label="네이버 항공권 금액 ${view === 'total' ? '켜짐(누르면 1인 골프 가격만)' : '꺼짐(누르면 항공권 더하기)'}">✈️<span>항공권 포함</span></button>
      <label class="golf-filter"><span class="sr-only">홀 수</span>
        <select class="input sm" data-field="golf-ab-holes">
          <option value="18" ${holes === '18' ? 'selected' : ''}>18홀 이상</option>
          <option value="9" ${holes === '9' ? 'selected' : ''}>9홀</option>
          <option value="all" ${holes === 'all' ? 'selected' : ''}>전체</option>
        </select>
      </label>
      </div>
    </div>
    ${rows.length ? `<ol class="list golf-list">${shown.map((r, i) => courseCard(r.c, r.cost, i + 1, (g.picks || []).includes(r.c.id), data?.fx)).join('')}</ol>
      ${rows.length > shown.length ? `<button type="button" class="btn-secondary more-btn" data-action="golf-more">더 보기 · 다음 ${Math.min(20, rows.length - shown.length)}곳 (남은 ${rows.length - shown.length}곳)</button>` : ''}`
      : '<div class="empty"><b>이 조건의 골프장이 없어요.</b><span>홀 수 필터를 "전체"로 바꿔 보세요.</span></div>'}`;
}
const gradeText = (n) => (n ? `${Number.isInteger(n) ? n : n.toFixed(1)}성급` : '');
/** [나라-도시] 이름: 일본은 지역이 넓어 시·현(town) 이름을 쓴다 */
const cityOfCourse = (c) => (c.country === '일본' && c.town ? c.town.replace(/\(.*\)/, '') : c.city);
export const courseTitle = (c) => {
  // 이름 앞에 "[우돈 타니]"처럼 지역이 붙어 있으면 그 지역을 도시로 쓰고 이름에서는 뗀다
  const m = /^\[([^\]]+)\]\s*(.+)$/.exec(c.name);
  const city = m ? m[1] : cityOfCourse(c);
  const name = m ? m[2] : c.name;
  return `[${c.country}${city && city !== '기타' ? `-${city}` : ''}] ${name}`;
};
const placeText = (c) => [c.city, c.town].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ');

const man = (v) => `${(v / 10000).toFixed(v >= 1e6 ? 0 : 1).replace(/\.0$/, '')}만`;
const mdd = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}(${WD[new Date(`${iso}T00:00:00Z`).getUTCDay()]})`;
/** 예약하러 갈 주소: 몽키트래블이면 라운딩 날짜를 붙인다 */
const bookUrl = (c, tp, round) => (tp ? (tp.src === 'mt' ? `${tp.url}&checkInDate=${round}` : tp.url) : datedUrl(c, round));
/** 카드 한 줄: 시간대별 1인 가격(같으면 하나로) */
function bandLine(tp) {
  if (!tp?.bands?.length) return '';
  const same = tp.bands.every((b) => b.pp === tp.bands[0].pp);
  const txt = same ? `${tp.bands.map((b) => b.band).join('·')} ${man(tp.bands[0].pp)}` : tp.bands.map((b) => `${b.band} ${man(b.pp)}`).join(' · ');
  return `<span class="card-meta golf-bands">${icon('clock', 13)} ${esc(txt)}</span>`;
}
const priceNote = (c, tp, fx, cn = null) => (cn ? `${cn.name} ${cn.grade === 'B' ? '날짜별 가격' : '요금표'} · ${mdd(cn.date)}${cn.exact ? '' : ' 기준'} · 예약확인 ${cn.grade}등급` : c.seller === 'cn' ? (c.bookGrade === 'D' ? '가격 미게시 · 전화·판매처 문의 · 예약확인 D등급' : `가격 조건 미확인 · 예약확인 ${c.bookGrade}등급`) : tp ? `${tp.name} 최저가 · ${mdd(tp.date)} 4인 기준` : c.seller ? (c.price ? `${sellerName(c)} 공개 요금표 · 평일 4인 기준` : c.greenLocal ? `그린피 ${localWithKrw(fx, c.greenLocal, c.localCur)}부터 · 캐디·카트비 확인 필요` : c.fromLocal ? `${sellerName(c)} 시작가 ${localWithKrw(fx, c.fromLocal, c.localCur)}부터 · 포함 항목 확인 필요` : '가격 정보 없음') : c.price ? '몽키트래블 1인 가격' : c.agency ? '예약 대행(그린피 별도 안내)' : '가격 정보 없음');

/** 공항 → 골프장 실제 도로 길(오픈스트리트맵 OSRM) + 구글 지도 길안내. 도로 경로를 못 받으면 직선거리임을 밝힌다 */
function airDrive(c, a) {
  const ap = ensureAirports() ? airportPoint(a.iata) : null;
  const ok = Number.isFinite(c.lat) && Number.isFinite(c.lng);
  const r = ap && ok ? routeOf([ap, { lat: c.lat, lng: c.lng }]) : null;
  const gUrl = ap && ok ? `https://www.google.com/maps/dir/?api=1&origin=${ap.lat},${ap.lng}&destination=${c.lat},${c.lng}&travelmode=driving` : '';
  const head = `${esc(a.name)}(${esc(a.iata)}) → 골프장`;
  const body = r?.state === 'ok' ? `${head} <b>${formatMin(r.min)}</b> · ${r.km}km<small>도로 경로 · 오픈스트리트맵 길찾기 기준, 막힘 없는 시간</small>`
    : r?.state === 'loading' || (!ap && ok) ? `${head} 도로 경로 계산 중…${a.km ? `<small>직선 ${a.km}km</small>` : ''}`
    : `${head}${a.km ? ` 직선 ${a.km}km` : ''}<small>도로 경로를 못 받아 직선거리만 보여요</small>`;
  return `${body}${gUrl ? `<a class="btn-mini gd-route" href="${esc(gUrl)}" target="_blank" rel="noopener noreferrer">${icon('route', 14)} 구글 지도 길안내</a>` : ''}`;
}

/** 1인 골프만 보기 카드: 큰 숫자 = 가장 싼 예약처의 1인 가격(1회), 아래 = 시간대별 가격과 예약처 */
function courseCardGolf(c, cost, rank, picked, fx = null) {
  const pp = cost.none ? 0 : cost.pp || c.price;
  return `
    <li class="golf-item">
      <button type="button" class="card golf-card" data-action="golf-course" data-id="${esc(c.id)}" aria-label="${rank}위 ${esc(courseTitle(c))} 상세 보기">
        <span class="pcard-rank golf-no ${rank === 1 ? 'is-top' : ''}" aria-hidden="true">${rank}</span>
        <span class="card-body">
          <span class="card-title" data-fit="shrink">${esc(courseTitle(c))}</span>
          <span class="card-meta" title="${esc(c.air ? `${c.air.name}(${c.air.iata}) 공항${c.air.km ? `에서 약 ${c.air.km}km` : ''}` : placeText(c))}">${[gradeText(c.grade), c.holes ? `${c.holes}홀` : '', c.rating ? `★ ${c.rating}` : ''].filter(Boolean).map(esc).join(' · ')}${c.air ? ` · ${icon('out', 12)}${esc(c.air.iata)}${c.air.km ? ` 직선 ${c.air.km}km` : ''}` : placeText(c) ? ` · ${esc(placeText(c))}` : ''}</span>
          ${bandLine(cost.tp)}
          <span class="golf-price" data-fit><b>${pp ? won(pp) : '-'}</b> <small>1인 골프(18홀 1회)</small></span>
        </span>
        ${thumb(c.photo)}
        <span class="golf-break" data-fit="shrink">${esc(cost.none ? `${mdd(cost.none)} 가격 아직 없음 · 예약처에서 확인` : `${priceNote(c, cost.tp, fx, cost.cn)}`)}</span>
      </button>
      <button type="button" class="heart on-card golf-heart ${picked ? 'is-on' : ''}" data-action="golf-pick" data-id="${esc(c.id)}" aria-pressed="${picked}" aria-label="${picked ? '라운딩 플래너에서 빼기' : '라운딩 플래너에 담기'}">${HEART}</button>
    </li>`;
}

function courseCard(c, cost, rank, picked = false, fx = null) {
  if (cost.golfOnly) return courseCardGolf(c, cost, rank, picked, fx);
  const pp = cost.none ? 0 : cost.pp || c.price;
  const fareTxt = cost.loading ? '항공권 조회 중…' : cost.fare ? `항공권 ${won(cost.fare)}(${cost.live ? '네이버 항공권' : '예상'})` : '항공권 확인 불가';
  const golfTxt = cost.none ? `골프 ${mdd(cost.none)} 가격 없음` : pp ? `골프 ${cost.rounds > 1 ? `${won(pp)}×${cost.rounds}회` : won(pp)}(${cost.tp ? cost.tp.name : sellerName(c)})` : c.agency ? '골프 예약 대행(그린피 별도)' : '골프 가격 없음';
  return `
    <li class="golf-item">
      <button type="button" class="card golf-card" data-action="golf-course" data-id="${esc(c.id)}" aria-label="${rank}위 ${esc(courseTitle(c))} 상세 보기">
        <span class="pcard-rank golf-no ${rank === 1 ? 'is-top' : ''}" aria-hidden="true">${rank}</span>
        <span class="card-body">
          <span class="card-title" data-fit="shrink">${esc(courseTitle(c))}</span>
          <span class="card-meta" title="${esc(c.air ? `${c.air.name}(${c.air.iata}) 공항${c.air.km ? `에서 약 ${c.air.km}km` : ''}` : placeText(c))}">${[gradeText(c.grade), c.holes ? `${c.holes}홀` : '', c.rating ? `★ ${c.rating}` : ''].filter(Boolean).map(esc).join(' · ')}${c.air ? ` · ${icon('out', 12)}${esc(c.air.iata)}${c.air.km ? ` 직선 ${c.air.km}km` : ''}` : placeText(c) ? ` · ${esc(placeText(c))}` : ''}</span>
          ${bandLine(cost.tp)}
          <span class="golf-price" data-fit><b>${cost.total ? won(cost.total) : '-'}</b> <small>1인 골프+항공</small></span>
        </span>
        ${thumb(c.photo)}
        <span class="golf-break" data-fit="shrink">${esc(`${golfTxt}+${fareTxt}`)}</span>
      </button>
      <button type="button" class="heart on-card golf-heart ${picked ? 'is-on' : ''}" data-action="golf-pick" data-id="${esc(c.id)}" aria-pressed="${picked}" aria-label="${picked ? '라운딩 플래너에서 빼기' : '라운딩 플래너에 담기'}">${HEART}</button>
    </li>`;
}

/** 상세: 가장 싼 예약처의 티업 시간대별 1인 가격 */
function teeBandBox(c, tp, trip, data) {
  if (!tp) return '';
  const rate = tp.cur && tp.cur !== 'KRW' ? data?.fx?.perUnit?.[tp.cur] : null;
  return `
    <h3 class="golf-sub">티업 시간대별 가격 <small class="golf-asof">${esc(mdd(tp.date))} 기준 · 4인 18홀 1인</small></h3>
    <ul class="golf-bands-list">${tp.bands.map((b) => `<li><span><b>${esc(b.band)}</b> ${esc(b.from === b.to ? b.from : `${b.from}~${b.to}`)}<small>열린 시간 ${b.n}개${b.local ? ` · 현지 ${Number(b.local).toLocaleString('ko-KR')} ${esc(tp.cur)}` : ''}</small></span><b>${won(b.pp)}</b></li>`).join('')}</ul>
    <p class="muted">예약처: <b>${esc(tp.name)}</b>${tp.inc ? ` · 포함: ${esc(tp.inc)}` : ''}${tp.plan ? ` · ${esc(tp.plan)}` : ''}${rate ? ` · 원화는 환율 1 ${esc(tp.cur)} = ${rate.toLocaleString('ko-KR')}원으로 바꾼 값` : ''}</p>
    <p class="muted">${tp.weekend ? '주말' : '평일'} 기준일(${esc(mdd(tp.date))}) 값이에요. 라운딩 날(${esc(mdd(trip.round))}) 가격과 열린 시간은 예약 화면에서 다시 확인해 주세요.</p>`;
}

/** 상세: 판매처별 가격 비교(접힘). 날짜별 조회 최저가 · 몽키트래블 상품가 · 다른 판매처 공개 요금표 */
function sellerBox(c, tp, trip, data) {
  const sl = sellersOf(c.id, trip.round);
  if (sl === 'loading') return '';
  const lc = (v, x) => localWithKrw(data?.fx, v, x);
  const day = (w) => (w ? '주말' : '평일');
  // 줄마다: 이름·꼬리표·한 줄 설명(hint)·가격(pp, 비교함) 또는 참고 금액(show, 비교 안 함)·자세한 요금(sub)
  const rows = [];
  if (tp) rows.push({ pp: tp.pp, name: tp.name, url: bookUrl(c, tp, trip.round), tag: '실시간', cls: 'live', hint: `${mdd(tp.date)} ${day(tp.weekend)} 실제 조회값`, sub: `${mdd(tp.date)} ${day(tp.weekend)} 기준일 최저${tp.inc ? ` · 포함: ${tp.inc}` : ''}` });
  if (!c.seller && c.price && tp?.src !== 'mt') rows.push({ pp: c.price, name: '몽키트래블', url: datedUrl(c, trip.round), tag: '상품가', cls: 'prod', hint: '대표 상품 가격', sub: '몽키트래블 대표 상품 1인 가격' });
  for (const x of sl) {
    // 중국: 날짜별 가격(B) — 그날 게시 가격, 빈자리는 확인 안 됨. 실시간이라고 쓰지 않는다
    if (x.dated) {
      const ok = x.full && x.krw;
      rows.push({ pp: ok ? x.krw : 0, show: !ok && x.local ? `${lc(x.local, 'CNY')}` : '', name: x.name, url: x.url, tag: '날짜별 가격', cls: 'date', grade: 'B',
        hint: ok ? `${mdd(x.date)}${x.exact ? '' : ' 기준'} 게시가 · 빈자리 미확인` : `${mdd(x.date)} 게시가 · 조건 미확인`,
        sub: `${x.date ? mdd(x.date) : ''} 게시 1인 ${x.local ? lc(x.local, 'CNY') : '가격 없음'}${x.inc ? ` · 포함: ${x.inc}` : ''}${ok ? '' : ' · 그린피·캐디·카트 중 포함 여부가 확인 안 된 항목이 있어 최저가 비교에서 뺐어요'}${x.terms ? ` · ${x.terms.slice(0, 60)}` : ''}` });
      continue;
    }
    if (x.linkOnly) {
      rows.push({ pp: 0, name: x.name, url: x.url, tag: '링크', cls: 'link', hint: '가격은 판매처에서 확인', sub: '가격을 받아올 수 없는 곳이라 예약 화면 링크만 드려요' });
      continue;
    }
    if (x.cn) {
      const ok = x.full && x.krw;
      rows.push({ pp: ok ? x.krw : 0, show: !ok && x.local ? lc(x.local, x.cur) : '', name: x.name, url: x.url, tag: '요금표', cls: 'rack',
        hint: ok ? `${day(x.weekend)} 요금표 · 그린피·캐디·카트 포함` : `${day(x.weekend)} 요금표 · 조건 미확인`,
        sub: `${day(x.weekend)} ${x.pname ? `「${x.pname}」 ` : ''}1인 ${x.local ? lc(x.local, x.cur) : '가격 없음'}${x.inc ? ` · 포함: ${x.inc}` : ''}${x.until ? ` · ${x.until}까지` : ''}${x.pay ? ` · ${x.pay}` : ''}${ok ? '' : ' · 포함 항목이 다 확인되지 않아 최저가 비교에서 뺐어요'}` });
      continue;
    }
    if (x.live) {
      rows.push({ pp: x.krw, name: x.name, url: x.url, tag: '실시간', cls: 'live', hint: `${mdd(x.date)} 티타임 ${x.n}개`, sub: `${mdd(x.date)} ${day(x.weekend)} 기준일 4인 티타임 ${x.n}개${x.now ? ' · 즉시 확정 있음' : ''}${x.inc ? ` · 포함: ${x.inc.slice(0, 60)}` : ''}${x.url ? '' : ' · 예약 화면 링크 없음(API 예약 전용)'}` });
      continue;
    }
    if (x.fromOnly) {
      rows.push({ pp: 0, show: x.krwFrom ? `약 ${won(x.krwFrom)}~` : `${lc(x.from, x.cur)}~`, name: x.name, url: x.url, tag: '시작가', cls: 'from', hint: '캐디·카트 포함 여부 모름', sub: `시작가 ${lc(x.from, x.cur)} · 캐디·카트 포함 여부를 몰라 가격 비교에서 뺐어요` });
      continue;
    }
    const fee = [x.green ? `그린피 ${lc(x.green, x.cur)}` : '', x.caddie === 0 ? '캐디 포함' : x.caddie ? `캐디 ${lc(x.caddie, x.cur)}` : '', x.cart === 0 ? '카트 포함' : x.cart ? `카트 ${lc(x.cart, x.cur)}${x.cartUnit === 'cart' ? '/대(2명이 1대)' : x.cartUnit ? '/인' : '(대당·1인 확인 필요)'}` : ''].filter(Boolean).join(' + ');
    const greenKrw = x.green && data?.fx?.perUnit?.[x.cur] ? Math.round(x.green * data.fx.perUnit[x.cur]) : 0;
    rows.push({
      pp: x.krw, show: !x.krw && greenKrw ? `그린피 ${won(greenKrw)}` : '', name: x.name, url: x.url, tag: '요금표', cls: 'rack',
      hint: x.krw ? `${day(x.weekend)} 요금표 · 캐디·카트 포함 합계` : x.cart > 0 && !x.cartUnit ? `${day(x.weekend)} 그린피만 · 카트비 단위 확인 필요` : `${day(x.weekend)} 그린피만 · 캐디·카트비 별도`,
      sub: `${day(x.weekend)}${x.time ? `(${x.time})` : ''} ${fee}${x.pp ? ` = 1인 ${lc(x.pp, x.cur)}` : ''}${x.minPax ? ` · ${x.minPax}` : ''}`,
    });
  }
  if (rows.length < 2 && !c.seller) return '';
  // 비교되는 가격(싼 순) → 참고 금액만 있는 줄 → 나머지
  rows.sort((a, b) => (b.pp > 0) - (a.pp > 0) || (a.pp || 0) - (b.pp || 0) || Boolean(b.show) - Boolean(a.show));
  const priced = rows.filter((r) => r.pp > 0);
  const low = priced.length > 1 ? priced[0].pp : 0;
  const line = (r) => {
    const body = `<span class="sl-l"><span class="sl-n"><b>${esc(r.name)}</b><small class="sl-tag sl-${r.cls}">${esc(r.tag)}</small></span>${(() => { const h = String(r.hint || '').replace(' 요금표', '').replace('포함 합계', '포함').replace(/^대표 상품 가격$/, ''); return h ? `<small class="sl-h">${esc(h)}</small>` : ''; })()}</span>
      <span class="sl-r">${r.pp ? `<b>${won(r.pp)}</b>${r.pp === low ? '<small class="sl-low">가장 쌈</small>' : ''}` : r.show ? `<small class="sl-ref">${esc(r.show)}</small><small class="sl-h">비교 안 함</small>` : '<small class="sl-h">가격 모름</small>'}</span>`;
    return `<li class="${r.pp && r.pp === low ? 'is-pick' : ''}">${r.url ? `<a class="sl-row" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<div class="sl-row">${body}</div>`}</li>`;
  };
  return `
    <h3 class="golf-sub">어디서 예약할까요? <small class="golf-asof">1인 18홀 · 4인 기준 · 누르면 예약 화면</small></h3>
    <ul class="sl-list">${rows.map(line).join('')}</ul>
    <p class="sl-legend">${[['live', '실시간', '그날 실제 조회값'], ['date', '날짜별 가격', '그날 게시 가격(빈자리 미확인)'], ['rack', '요금표', '판매처가 적어 둔 평일·주말 요금'], ['from', '시작가', '포함 항목 모름'], ['prod', '상품가', '대표 상품 가격'], ['link', '링크', '가격 없이 예약 화면만']].filter(([k]) => rows.some((r) => r.cls === k)).map(([k, t, d]) => `<span class="sl-tag sl-${k}">${t}</span> ${d}`).join(' ')}</p>
    <details class="gd-inq"><summary>요금 자세히 보기</summary>
      <ul class="golf-info">${rows.map((r) => `<li><b>${esc(r.name)}</b><span>${esc(r.sub)}</span></li>`).join('')}</ul>
      <p class="muted">"요금표"·"시작가"는 날짜별 빈자리·실제 가격이 아니에요${sellersAt() ? `(${esc(kst(sellersAt()))} 확인)` : ''}. 캐디 팁은 넣지 않았어요. 원화는 그날 환율로 바꾼 값이에요. 놀픽이 확인한 판매처 중에서만 비교했어요.</p>
    </details>`;
}

/** 중국 골프장: 예약 확인 등급·연락처·원문 주소·좌표 기준 */
function cnBox(c) {
  const row = (k, v) => `<li><b>${k}</b><span>${v}</span></li>`;
  return `<h3 class="golf-sub">골프장 정보 <small class="golf-asof">중국 현지 자료</small></h3>
    <ul class="golf-info">
      ${row('예약 확인', `${esc(c.bookGrade || 'D')}등급 · ${esc(BOOK_GRADE[c.bookGrade || 'D'])}`)}
      ${c.tel ? row('전화', `<a href="tel:${esc(String(c.tel).replace(/[^\d+]/g, ''))}">${esc(c.tel)}</a> <small>중국어 응대일 수 있어요</small>`) : ''}
      ${c.addr ? row('주소', esc(c.addr)) : ''}
      ${c.cityZh ? row('지역', `${esc(c.city || '')} (${esc(c.cityZh)})`) : ''}
      ${row('지도 위치', c.crs === 'WGS84' ? '오픈스트리트맵 골프장 위치와 맞춘 좌표' : '판매처 좌표(좌표계 확인 안 됨 · 수백 m 어긋날 수 있어요)')}
    </ul>`;
}

const DIR_BOOK = { asked: '문의함', ok: '예약 확정', no: '취소' };
/** 상세: 골프장 예약 정보(등급·예약 시스템·전화·링크·문의 문구·내 예약 상태). 예전 "골프장 예약 정보" 화면 내용 */
function dirBox(state, c, trip, data = null) {
  const D = golfDir();
  if (!D) return '<p class="muted">골프장 예약 정보 불러오는 중…</p>';
  const d = D.byMt?.get(c.id);
  if (!d) return '';
  const g = state.ui.golf;
  const n = [1, 2, 3, 4].includes(Number(g.dirN)) ? Number(g.dirN) : 4;
  const time = /^\d\d:\d\d$/.test(g.dirT || '') ? g.dirT : '08:00';
  const b = (g.dirBook || {})[d.id] || {};
  const sysName = d.sys ? D.sysNames?.[d.sys] || d.sys : '';
  const link = (u, label) => (u ? `<a class="golf-src" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>` : '');
  const gd = d.goraDays ? Object.entries(d.goraDays) : [];
  const texts = inquiryTexts(d.cc, trip.round, n, time);
  const times = ['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00'];
  const official = d.book && d.sys !== 'mt' ? d.book : '';
  const officialLabel = { golfdigg: 'Golfdigg 예약 화면', deemples: 'Deemples 예약 화면', golfscape: 'Golfscape 예약 화면' }[d.sys] || '골프장 예약 화면';
  return `
    <details class="gd-inq gd-dir" ${b.s ? 'open' : ''}><summary>직접 예약·문의 <small class="golf-asof">전화·문의 문구·내 예약 상태</small></summary>
    <p class="gd-head"><span class="gd-grade gd-${esc(d.grade)}" aria-label="등급 ${esc(d.grade)}">${esc(d.grade)}</span> <span>${esc(GRADE_TEXT[d.grade] || '')}</span></p>
    <ul class="golf-info">
      <li><b>예약 시스템</b><span>${sysName ? esc(sysName) : '찾지 못함'}</span></li>
      ${d.local ? `<li><b>현지 이름</b><span>${esc(d.local)}</span></li>` : ''}
      ${d.phone ? `<li><b>전화</b><span><a href="tel:${esc(d.phone.replace(/[^\d+]/g, ''))}">${esc(d.phone)}</a></span></li>` : ''}
      ${gd.length ? `<li><b>라쿠텐 GORA</b><span>${gd.map(([k, v]) => `${esc(k.slice(5).replace('-', '/'))}: ${v[0] ? `1인 ${localWithKrw(data?.fx, v[0], 'JPY')}부터 · 바로 예약 플랜 ${v[1]}개` : '바로 예약 플랜 없음'}${v[2] ? ` · 요청 예약 ${v[2]}개` : ''}`).join('<br>')}<small>${esc(kst(D.sources?.gora))} 조회</small></span></li>` : ''}
    </ul>
    <div class="golf-fly">${link(official, officialLabel)}${link(d.web, '홈페이지')}${link(mapUrl(d), '구글 지도')}</div>
    <details class="gd-inq"><summary>예약 문의 문구(메일·메신저에 붙여 넣기)</summary>
      <div class="gd-q-opts">
        <label>인원 <select class="input sm" data-field="gd-n">${[1, 2, 3, 4].map((x) => `<option value="${x}" ${x === n ? 'selected' : ''}>${x}명</option>`).join('')}</select></label>
        <label>희망 시각 <select class="input sm" data-field="gd-t">${times.map((x) => `<option ${x === time ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <span class="muted">날짜 ${esc(trip.round)}(라운딩 첫날)</span>
      </div>
      ${texts.map(([lang, t]) => `<div class="gd-msg"><p class="gd-msg-h"><b>${esc(lang)}</b><button type="button" class="btn-mini" data-action="copy-text" data-v="${esc(t)}"><small>복사</small></button></p><pre>${esc(t)}</pre></div>`).join('')}
      ${['KH', 'LA', 'PH', 'GU', 'SG'].includes(d.cc) ? '<p class="muted">이 나라는 영어 문구만 넣었어요(현지어 문구의 정확성을 확인하지 못함).</p>' : ''}
    </details>
    <p class="golf-sub-s">내 예약 상태</p>
    <div class="chips" role="group" aria-label="예약 상태">${Object.entries(DIR_BOOK).map(([k, v]) => `<button type="button" class="chip ${b.s === k ? 'is-on' : ''}" data-action="gd-book" data-v="${k}" data-id="${esc(d.id)}" aria-pressed="${b.s === k}">${v}</button>`).join('')}</div>
    ${b.s ? `<p class="muted">${esc(DIR_BOOK[b.s])} · ${esc(kst(b.at))} 표시 (이 기기에만 저장)</p>` : ''}
    <p class="muted">현지 이름·전화·홈페이지·위치: © OpenStreetMap contributors(ODbL). 예약 시스템은 골프장 홈페이지에서 찾은 링크 기준이라 바뀌었을 수 있어요.</p>
    </details>`;
}

/** 해외 골프장 상세 창 */
export function golfCourseSheet(state, data, id) {
  const c = (data?.courses || []).find((x) => x.id === id);
  if (!c) return '';
  const trip = abroadTrip(state);
  const { pp, tp, cn, none } = golfPrice(c, trip);
  const cur = COUNTRY_CUR[c.country];
  const local = !none && !tp && c.seller !== 'cn' && c.price && cur && cur !== 'KRW' ? localPrice(data.fx, c.price, cur) : null;
  const a = c.air;
  const md = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : '');
  const row = (k, v) => `<li><b>${k}</b><span>${v}</span></li>`;
  const flight = a ? (a.direct ? `인천→${esc(a.name)}(${esc(a.iata)}) 직항 ${hm(a.direct)}${a.airlines?.length ? `<small>${esc(a.airlines.join(' · '))}</small>` : ''}`
    : a.transfer ? `인천→${esc(a.name)}(${esc(a.iata)}) 경유 ${hm(a.transfer)}<small>${esc(a.via)} 경유 · 그날 직항 없음</small>` : `${esc(a.name)}(${esc(a.iata)}) · 항공 정보 확인 불가`) : '가까운 공항 확인 불가';
  const mtAt = (data.sources || []).find((x) => x.id === 'mt');
  return `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">${esc(courseTitle(c))}</h2>
        ${c.nameZh ? `<p class="cn-zh">${esc(c.nameZh)}${c.nameEn ? ` · ${esc(c.nameEn)}` : ''}</p>` : ''}
        <p class="card-meta">${icon('pin', 13)}${esc([c.city, c.town].filter((x, i, a) => x && x !== '기타' && a.indexOf(x) === i).join(' · ') || c.country)}</p>
        ${c.bookGrade ? `<p><span class="cn-grade g-${esc(c.bookGrade)}">예약확인 ${esc(c.bookGrade)}등급</span> <small class="muted">${esc(BOOK_GRADE[c.bookGrade] || '')}</small></p>` : ''}
      </div>
    </div>
    ${photoSlides(c)}
    <div class="stats">
      <div class="stat"><b>${none ? '가격 없음' : pp ? won(pp) : '-'}</b>${local ? `<span>≈ ${esc(local)} ${esc(cur)}</span>` : ''}<span>${none ? `1인 · ${esc(mdd(none))}` : cn ? `1인 · ${esc(mdd(cn.date))} ${cn.grade === 'B' ? '게시가' : '요금표'}` : c.seller === 'cn' ? (c.bookGrade === 'D' ? '1인 · 가격 미게시' : '1인 · 가격 조건 미확인') : c.seller && !tp ? '1인(요금표)' : '1인 최저'}</span></div>
      <div class="stat"><b>${c.holes ? `${c.holes}홀` : '-'}</b><span>${c.par ? `파${c.par}` : '홀 수'}</span></div>
      <div class="stat"><b>${c.grade ? gradeText(c.grade) : c.bookGrade ? `${esc(c.bookGrade)}등급` : '-'}</b><span>${c.rating ? `★ ${c.rating} (${Number(c.reviews || 0).toLocaleString('ko-KR')})` : c.bookGrade ? '예약 확인' : '등급'}</span></div>
    </div>
    ${none ? `<p class="golf-pick-warn">${esc(mdd(none))} 근처 날짜는 아직 예약처에 가격이 올라오지 않았어요(시간만 열고 가격을 안 올린 경우 포함). 예약 화면에서 직접 확인해 주세요.</p>` : ''}
    ${sellerBox(c, tp, trip, data)}
    ${c.agency ? `<p class="muted">몽키트래블 예약 대행 상품이에요${c.agencyFee ? ` · 대행 수수료 ${won(c.agencyFee)} · 그린피는 예약 후 따로 안내` : ''}</p>` : ''}
    <div class="sheet-actions golf-actions">
      <a class="btn-primary" href="${esc(bookUrl(c, tp, trip.round))}" target="_blank" rel="noopener noreferrer">예약하러 가기(${esc(tp ? tp.name : sellerName(c))})</a>
    </div>
    ${teeBandBox(c, tp, trip, data)}
    <h3 class="golf-sub">가는 길</h3>
    <ul class="golf-info">
      ${c.where ? row(`<span title="위치">${icon('pin', 16)}</span>`, esc(c.where.replace(' 에서', '에서'))) : ''}
      ${a ? row(`<span title="공항에서 골프장까지 차로">${icon('car', 16)}</span>`, airDrive(c, a)) : ''}
      ${row(`<span title="비행">${icon('out', 16)}</span>`, flight)}
    </ul>
    ${a ? fareBox(c, a, trip, md) : ''}
    ${a?.fare ? `<details class="gd-inq golf-fare"><summary>항공권 예상값·주변 공항 비교</summary>
      <p class="golf-fare-cmp-t">모아 둔 예상값(날짜 고정 조회)</p>
      <ul class="golf-fare-list">
        ${(a.fareSamples || []).map(([d1, d2, v]) => `<li><span>${md(d1)} 출발 · ${md(d2)} 귀국 조회</span><b>${won(v)}</b></li>`).join('')}
      </ul>
      ${(c.airCmp || []).length > 1 ? `<p class="golf-fare-cmp-t">주변 공항 비교</p><ul class="golf-fare-list">${c.airCmp.map(([iata, name, km, rec, dir]) => `<li class="${iata === a.iata ? 'is-pick' : ''}"><span>${esc(name)}(${esc(iata)}) · 골프장에서 ${km}km${dir ? ' · 직항' : ' · 경유'}</span><b>${won(rec)}${iata === a.iata ? ' 추천' : ''}</b></li>`).join('')}</ul>` : ''}
      <p class="muted">${a.fareN > 1 ? `${fareSrc(a.fareSrc)}에서 날짜를 바꿔 ${a.fareN}번 조회해 비교했어요(1인 왕복). 두 값이 크게 다르면 싼 쪽을, 비슷하면 평균을 추천가로 썼어요.` : `${fareSrc(a.fareSrc)} 1인 왕복 조회값이에요. 주변 공항끼리 비교해 가장 합리적인 공항을 추천했어요.`} 고른 날짜(${md(trip.dep)} 출발 · ${md(trip.ret)} 귀국)는 아래 버튼으로 확인해 보세요.</p>
    </details>` : ''}
    ${a ? `<div class="golf-fly">${flyLinks(a, trip).map(([n, u]) => `<a class="golf-src" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n)}</a>`).join('')}</div>` : ''}
    ${c.air?.iata && Number.isFinite(c.lat) ? `<button type="button" class="shop-btn golf-stay-btn" data-action="golf-stays" data-id="${esc(c.id)}"><span class="shop-btn-icon" aria-hidden="true">🏨</span><span><b>숙소 추천</b><small>공항과 골프장 가운데 · 평점 높은 순 3곳</small></span></button>` : ''}
    ${dirBox(state, c, trip, data)}
    ${c.seller === 'cn' ? cnBox(c) : ''}
    <details class="gd-inq"><summary>가격·자료 기준</summary><p class="sample-note">${c.seller === 'cn' ? `중국 골프장 가격은 위안화(CNY)로 받아 원화로 바꿨어요(환율 ${esc(data.fx?.source || '')} ${esc(kst(data.fx?.at || ''))} 기준, 1위안 ${esc(String(Math.round((data.fx?.perUnit?.CNY || 0) * 10) / 10))}원). "날짜별 가격"은 골프예약망에 그날 올라온 1인 가격이고, 빈자리는 확인되지 않아요. "요금표"는 HOLF GOLF의 평일·주말 상품 가격이에요. 그린피·캐디·카트가 모두 포함된다고 확인된 가격만 최저가 비교에 넣었어요. 캐디 팁, 외국인 추가 요금 여부는 확인하지 못했어요. 사진은 ${esc(c.photoSrc || '판매처')} 자료예요. 실시간 빈자리(A등급) 확인은 아직 없어요.` : c.seller ? `${c.fromLocal ? `가격은 ${esc(sellerName(c))} 공개 골프장 화면의 시작가예요. 캐디·카트 포함 여부는 예약 화면에서 확인해 주세요.` : `1인 가격은 ${esc(sellerName(c))} 공개 골프장 화면의 요금표(평일·주말 그린피 + 캐디피 + 카트비, 4인 2카트 기준)로 계산한 값이에요.`} 날짜별 빈자리·실제 가격은 예약 화면에서 확인해 주세요. 사진·평점·위치도 ${esc(sellerName(c))} 자료예요. 공항·항공권은 같은 지역 골프장 기준이에요.` : tp ? `1인 최저가·시간대 가격은 ${esc(kst(teePricesAt()))}에 몽키트래블·골프티온·골프장 공식 예약 화면을 조회해, 포함 내역(캐디·카트)이 같은 것끼리 비교한 가장 싼 곳이에요.` : `1인당 가격은 ${esc(kst(mtAt?.at || data.updatedAt))}에 몽키트래블에 올라온 값이에요(${esc(md(mtAt?.checkIn || ''))} 라운드 기준). 포함 내역(그린피·캐디·카트)은 예약 화면에서 확인해 주세요.`}${c.seller ? '' : ' 등급·평점·사진은 몽키트래블 자료예요.'} 항공권은 ${esc(fareSrc(a?.fareSrc))} 조회값이라 날짜에 따라 달라져요.</p></details>`;
}

/** 찜한 골프장 라운딩 횟수: 사용자가 정한 값, 없으면 일정의 라운딩 횟수를 골프장마다 고르게 나눈다 */
export function pickPlan(state, data) {
  const g = state.ui.golf;
  const trip = abroadTrip(state);
  const list = (g.picks || []).map((id) => data?.courses?.find((c) => c.id === id)).filter(Boolean);
  const R = trip.rounds;
  return { trip, R, rows: list.map((c) => {
    // 찜 목록에 들어오면 골프장마다 1회로 계산한다(−/+로 바꾼 값이 있으면 그 값)
    const n = Number.isInteger(g.pickN?.[c.id]) ? g.pickN[c.id] : 1;
    return { c, n };
  }) };
}

/** 항공사 거르기(네이버 항공권에 그 항공사로 다시 조회) */
export const AIRLINES = [['', '전체'], ['KE', '대한항공'], ['OZ', '아시아나'], ['7C', '제주항공'], ['LJ', '진에어'], ['TW', '티웨이'], ['ZE', '이스타'], ['BX', '에어부산'], ['VJ', '비엣젯']];
export const hourOf = (t) => Number(String(t || '').slice(0, 2));
const DOW_KO = '일월화수목금토';
/** 날짜 'YYYY-MM-DD' → '12/17(목)' */
export const mdw = (iso) => { const d = new Date(`${iso}T00:00:00Z`); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DOW_KO[d.getUTCDay()]})`; };
export const nextDay = (iso, n = 1) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** 도착이 출발보다 이른 시각이면 다음 날 도착 */
export const arrDate = (date, dep, arr) => (String(arr) < String(dep) ? nextDay(date) : date);
export const flightSig = (f) => `${f.out}|${f.back}|${f.outDep}|${f.backDep}`;

/** 상세: 고른 라운딩 일정의 항공권(전날 출발 · 마지막 날 저녁 귀국편) */
function fareBox(c, a, trip, md) {
  const f = fareOf(a.iata, trip);
  const cost = courseCost(c, trip);
  const p = f?.state === 'ok' ? f.pick : null;
  const body = p
    ? `<p>추천 왕복 항공권 <b>${won(p.price)}</b> <small>(${esc(a.name)} ${esc(a.iata)}, 네이버 항공권)</small></p>
      <ul class="golf-fare-list">
        <li><span><em class="fl-kind is-out">출국</em> <b>${mdw(trip.dep)}</b> 인천 ${esc(p.outDep)} → ${esc(a.name)} ${esc(p.outArr)}${arrDate(trip.dep, p.outDep, p.outArr) !== trip.dep ? ` (${mdw(arrDate(trip.dep, p.outDep, p.outArr))} 도착)` : ''} · ${esc(p.out)}</span><b></b></li>
        <li><span><em class="fl-kind is-back">귀국</em> <b>${mdw(trip.ret)}</b> ${esc(a.name)} ${esc(p.backDep)} → 인천 ${esc(p.backArr)}${arrDate(trip.ret, p.backDep, p.backArr) !== trip.ret ? ` (${mdw(arrDate(trip.ret, p.backDep, p.backArr))} 도착)` : ''} · ${esc(p.back)}</span><b></b></li>
      </ul>
      ${f.outPm ? '' : '<p class="muted">전날 오후·저녁 출국편이 없어 가장 싼 출국편으로 계산했어요.</p>'}
      ${f.fitsAfter ? '' : '<p class="muted">마지막 날 저녁 귀국편이 없어 가장 싼 편으로 계산했어요.</p>'}
      ${f.min && f.min < p.price ? `<p class="muted">같은 날짜 전체 최저가는 ${won(f.min)}(귀국편이 라운딩 전에 출발)</p>` : ''}`
    : f?.state === 'loading' ? '<p>항공권 조회 중… (10초쯤 걸려요)</p>'
    : `<p>${a.fare ? `항공권 예상 <b>약 ${won(a.fare)}</b> <small class="muted">(이 날짜 실시간 값 없음)</small>` : '이 날짜 항공권을 아직 못 찾았어요.'}</p>`;
  return `<h3 class="golf-sub">항공권 더하면 <small class="golf-asof">${icon('out', 12)}${mdw(trip.dep)} ${icon('back', 12)}${mdw(trip.ret)}</small></h3>
    <div class="golf-fare">
      ${body}
      ${cost.pp && cost.fare ? `<p>골프 ${won(cost.pp)}×${cost.rounds}회(${cost.rounds * 18}홀) + 항공권 = <b>${cost.live ? '' : '약 '}${won(cost.total)}</b></p>` : ''}
    </div>`;
}

/** 항공권 값을 어디서 받았는지 */
const fareSrc = (s) => (s === 'naver' ? '네이버 항공권' : '구글 항공편');

/** 항공권 최저가 비교 바로가기(인천 출발, 고른 날짜) */
export function flyLinks(a, t) {
  const d1 = t.dep.replace(/-/g, ''), d2 = t.ret.replace(/-/g, '');
  const i = a.iata.toLowerCase();
  return [
    ['네이버 항공권', `https://flight.naver.com/flights/international/ICN-${a.iata}-${d1}/${a.iata}-ICN-${d2}?adult=1&fareType=Y`],
    ['스카이스캐너', `https://www.skyscanner.co.kr/transport/flights/icn/${i}/${d1.slice(2)}/${d2.slice(2)}/`],
    ['구글 항공편', `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from ICN to ${a.iata} on ${t.dep} through ${t.ret}`)}&hl=ko&gl=KR&curr=KRW`],
  ];
}


export const LETTERS = 'ABCDEFGH';
/** 숙소 추천 묶음: 지도(공항 ✈ · 골프장 A·B·C · 숙소 1~5) + 숙소 최대 5곳(곳마다 차 시간) */
let lastStay = null;
function stayBlock(iata, places, trip, title, { withAir = true, pickable = false, chosen = '' } = {}) {
  const r = staysFor(iata, places, undefined, { withAir });
  lastStay = { iata, places, withAir };
  const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  const head = `<h3 class="golf-sub">${title}</h3>`;
  if (r.state === 'none') return '';
  const who = withAir ? '공항·골프장' : '찜한 골프장';
  if (r.state === 'loading') return `${head}<p class="muted">${who}까지 차 시간을 길찾기로 계산하는 중… (몇 초 걸려요)</p>`;
  if (r.state !== 'ok') return `${head}<p class="muted">${r.state === 'far' ? `${withAir ? '공항과 골프장이' : '찜한 골프장끼리'} 250km 넘게 떨어져 있어 가운데 숙소를 고를 수 없어요. 가까운 골프장끼리 찜해 보세요.` : r.state === 'empty' ? '이 지역은 아직 모아 둔 숙소가 없어요.' : '길찾기 계산을 못 했어요. 잠시 뒤 다시 열어 주세요.'}</p>`;
  const names = r.points.map((p) => p.short);
  return `${head}
    <p class="muted">${who} 모두 비슷한 차 시간으로 닿는 숙소 중 평점 높은 순 · ${STAY_SRC[r.src]} 기준</p>
    <div class="golf-stay-map" id="stay-map" aria-label="${withAir ? '공항, ' : ''}골프장, 추천 숙소 위치 지도"></div>
    <ul class="golf-stays ${pickable ? 'is-pickable' : ''}">${r.list.map(({ h, mins }, i) => `<li class="${pickable && chosen === h.n ? 'is-chosen' : ''}"><a href="${esc(stayLink(h, trip.dep, trip.out, 2, 1))}" target="_blank" rel="noopener noreferrer">
      <span class="golf-stay-body"><b><span class="golf-stay-no">${i + 1}</span> ${esc(h.n)}</b><small>${h.src === 'g' ? `★ ${Math.round(h.s * 5) / 10}/5 (${Number(h.c).toLocaleString('ko-KR')}) · 구글 지도` : `★ ${h.s}/10 (${Number(h.c).toLocaleString('ko-KR')})${h.st ? ` · ${h.st}성급` : ''}${h.p ? ` · 1박 약 ${won(h.p)}~` : ''} · ${h.live ? `트리바고 ${h.live.deals.length}곳 비교` : h.src === 'tv' ? '트리바고' : '부킹닷컴'}`}</small><small class="golf-stay-times">${mins.map((m, k) => `${esc(names[k])} ${formatMin(m)}`).join(' · ')}</small></span>
      ${h.ph ? `<img src="${esc(h.ph)}" alt="${esc(h.n)} 사진" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'), { className: 'golf-stay-ph' }))">` : '<span class="golf-stay-ph" aria-hidden="true">🏨</span>'}</a>${pickable ? `<button type="button" class="golf-stay-pick" data-action="golf-stay-pick" data-v="${esc(h.n)}" aria-pressed="${chosen === h.n}">${chosen === h.n ? '✓ 고름' : '이 숙소로'}</button>` : ''}</li>`).join('')}</ul>
    <p class="sample-note">부킹닷컴 숙소는 ${md(trip.dep)} 체크인 · ${md(trip.out)} 체크아웃(성인 2명)으로, 구글 숙소는 구글 지도로 열려요. 평점은 구글 5점·부킹닷컴 10점 만점이고, 줄 세울 때는 같은 기준(10점)으로 맞췄어요. 평점·1박 가격은 ${esc(r.checkin ? md(r.checkin) : '')} 1박 기준 조회값이라 고른 날짜와 다를 수 있어요. 차 시간은 막힘 없는 기준이에요.</p>`;
}

/** 지도에 찍을 점(main.js 가 지도 그릴 때 씀) */
export function stayMapPoints() {
  if (!lastStay) return null;
  const r = staysFor(lastStay.iata, lastStay.places, undefined, { withAir: lastStay.withAir });
  return r.state === 'ok' ? { points: r.points, hotels: r.list.map((x) => x.h) } : null;
}

/** 근처 숙소 창(추천 탭 맛집처럼 한 단계 안쪽): 부킹닷컴 평점 높은 순 5곳 */
export function golfStaysSheet(state, data, id) {
  const c = (data?.courses || []).find((x) => x.id === id);
  if (!c) return '';
  const t = abroadTrip(state);
  return `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">${esc(courseTitle(c))} 숙소 추천</h2>
        <p class="card-meta">${esc(c.air ? `${c.air.name}(${c.air.iata}) 공항` : '공항')}과 골프장 가운데쯤, 평점 높은 순</p>
      </div>
    </div>
    ${stayBlock(c.air?.iata, [{ lat: c.lat, lng: c.lng, label: courseTitle(c), short: '골프장' }], t, '추천 숙소 (최대 5곳)') || '<div class="empty"><b>이 골프장은 위치 정보가 없어 숙소를 고를 수 없어요.</b></div>'}`;
}

/** 패키지 출발 기간에 고른 날짜가 들어가는지(기간 정보가 없으면 보여 준다) */
export function departsOn(t, dep) {
  const ranges = (t.options || []).map((o) => {
    const a = /(\d{4})\.(\d{2})\.(\d{2})/.exec(o.from || ''), b = /(\d{4})\.(\d{2})\.(\d{2})/.exec(o.to || '');
    if (a && b) return [`${a[1]}-${a[2]}-${a[3]}`, `${b[1]}-${b[2]}-${b[3]}`];
    const m = /(\d{2})\.(\d{2})\s*~\s*(\d{2})\.(\d{2})/.exec(o.name || '');
    if (!m) return null;
    const y = Number(dep.slice(0, 4));
    let from = `${y}-${m[1]}-${m[2]}`, to = `${y}-${m[3]}-${m[4]}`;
    if (to < from) { if (dep.slice(5) >= `${m[1]}-${m[2]}`) to = `${y + 1}-${m[3]}-${m[4]}`; else from = `${y - 1}-${m[1]}-${m[2]}`; }
    return [from, to];
  }).filter(Boolean);
  return !ranges.length || ranges.some(([f, to]) => dep >= f && dep <= to);
}

/** 해외 패키지 상품(골프몬·티스캐너) */
/** 같은 사이트·같은 제목 상품(출발일만 다른 것)은 가장 싼 하나만 남기고 몇 개였는지 센다 */
function dedupePacks(rows) {
  const m = new Map();
  for (const t of rows) {
    const k = `${t.site || ''}|${String(t.title || '').replace(/\s+/g, ' ').trim()}`;
    const e = m.get(k);
    if (!e) m.set(k, { t, n: 1 });
    else { e.n++; if (t.price && (!e.t.price || t.price < e.t.price)) e.t = t; }
  }
  return [...m.values()].map(({ t, n }) => ({ ...t, same: n }));
}

/** 패키지 1인 합계: 항공 불포함이면 라운딩 일정 항공권(실시간 → 없으면 예상)을 더한다 */
function packCost(t, trip) {
  if (t.flightIncl !== 'no') return { fare: 0, total: t.price, live: false, loading: false };
  const f = fareOf(t.flight?.iata || t.iata, trip);
  const live = f?.state === 'ok' ? f.pick.price : null;
  const fare = live || t.flight?.fare?.min || 0;
  return { fare, live: Boolean(live), loading: f?.state === 'loading', total: t.price + fare };
}
function packRows(state, data, trip) {
  const g = state.ui.golf;
  const countries = golfCountries(data);
  const country = countries.some((c) => c.name === g.country) ? g.country : '';
  const cities = countries.find((c) => c.name === country)?.cities || [];
  const city = cities.some((c) => c.name === g.city) ? g.city : '';
  const rows = dedupePacks(golfAbroad(data, { country, city }).filter((x) => departsOn(x, trip.dep)))
    .map((t) => ({ ...t, cost: packCost(t, trip) }))
    .sort((a, b) => a.cost.total - b.cost.total);
  return { rows, countries, country, cities, city };
}

function abroadPacks(state, data) {
  const g = state.ui.golf;
  const countries = golfCountries(data);
  const country = countries.some((c) => c.name === g.country) ? g.country : '';
  const cities = countries.find((c) => c.name === country)?.cities || [];
  const city = cities.some((c) => c.name === g.city) ? g.city : '';
  const trip = abroadTrip(state);
  const { rows } = packRows(state, data, trip);
  const shown = rows.slice(0, g.max || 20);
  return `
    <h2 class="h2 mt">나라</h2>
    <div class="chips chips-wrap" role="group" aria-label="나라">
      <button type="button" class="chip ${!country ? 'is-on' : ''}" data-action="golf-country" data-v="">전체</button>
      ${countries.map((c) => `<button type="button" class="chip ${c.name === country ? 'is-on' : ''}" data-action="golf-country" data-v="${esc(c.name)}">${esc(c.name)} ${c.n}</button>`).join('')}
    </div>
    ${cities.length > 1 ? `<div class="chips golf-cities" role="group" aria-label="도시">
      <button type="button" class="chip ${!city ? 'is-on' : ''}" data-action="golf-city" data-v="">${esc(country)} 전체</button>
      ${cities.map((c) => `<button type="button" class="chip ${c.name === city ? 'is-on' : ''}" data-action="golf-city" data-v="${esc(c.name)}">${esc(c.name)} ${c.n}</button>`).join('')}
    </div>` : ''}
    <h2 class="h2 mt">패키지 상품 · 총 <span data-golf-total>${rows.length}</span>개</h2>
    ${rows.length ? `<ol class="list golf-list">${shown.map((t, i) => abroadCard(t, data, i + 1)).join('')}</ol>
      ${rows.length > shown.length ? `<button type="button" class="btn-secondary more-btn" data-action="golf-more">더 보기 · 다음 ${Math.min(20, rows.length - shown.length)}개 (남은 ${rows.length - shown.length}개)</button>` : ''}`
      : '<div class="empty"><b>이 지역 상품이 아직 없어요.</b></div>'}`;
}
function flightText(f) {
  if (!f) return '항공 정보 확인 불가';
  const when = '';
  if (f.direct) return `인천→${esc(f.iata)} 직항 ${hm(f.direct.min)}${f.direct.airlines?.length ? ` (${esc(f.direct.airlines.slice(0, 3).join('·'))})` : ''}${when}`;
  if (f.transfer) return `인천→${esc(f.iata)} 경유 ${hm(f.transfer.min)}${f.transfer.via ? ` (${esc(f.transfer.via)} 경유)` : ''} · 그날 직항 없음${when}`;
  return '항공 정보 확인 불가';
}

function abroadCard(t, data, rank) {
  return `
    <li class="golf-item">
      <button type="button" class="card golf-card" data-action="golf-tour" data-id="${esc(t.id)}" aria-label="${rank}위 ${esc(tourName(t))} 상세 보기">
        <span class="pcard-rank golf-no ${rank === 1 ? 'is-top' : ''}" aria-hidden="true">${rank}</span>
        <span class="card-body">
          <span class="card-title" data-fit="shrink">${esc(tourName(t))}</span>
          <span class="card-meta">${[stay(t), siteOf(t)].filter(Boolean).map(esc).join(' · ')}</span>
          <span class="golf-price" data-fit><b>${won(t.cost.total)}~</b> <small>1인${t.flightIncl === 'no' ? ' 상품+항공' : ''}</small></span>
        </span>
        ${thumb(t.photo)}
        <span class="golf-break" data-fit="shrink">${esc(t.flightIncl === 'no' ? `상품 ${won(t.price)}+${t.cost.loading ? '항공권 조회 중…' : t.cost.fare ? `항공권 ${won(t.cost.fare)}(${t.cost.live ? '네이버 항공권' : '예상'})` : '항공권 확인 불가'}` : inclText(t))}${t.same > 1 ? ` · 같은 상품 출발일 ${t.same}개 중 최저` : ''}</span>
      </button>
    </li>`;
}
const inclText = (t) => (t.flightIncl === 'no' ? (t.flight?.fare ? `항공 불포함 · 왕복 약 ${won(t.flight.fare.min)}~` : '항공 불포함') : t.flightIncl === 'yes' ? '항공 포함' : '항공 포함 여부 확인 필요');

/** 해외 상품 상세 창 */
export function golfTourSheet(data, id) {
  const t = (data?.abroad || []).find((x) => x.id === id);
  if (!t) return '';
  const cur = COUNTRY_CUR[t.country];
  const local = cur && cur !== 'KRW' ? localPrice(data.fx, t.price, cur) : null;
  const f = t.flight;
  const fare = t.flightIncl === 'no' ? f?.fare : null;
  const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  const row = (k, v) => `<li><b>${k}</b><span>${v}</span></li>`;
  const flightRow = f?.direct ? `인천→${esc(f.iata)} 직항 ${hm(f.direct.min)}<small>${esc((f.direct.airlines || []).slice(0, 3).join(' · '))}</small>`
    : f?.transfer ? `인천→${esc(f.iata)} 경유 ${hm(f.transfer.min)}<small>${esc(f.transfer.via || '')} 경유 · 그날 직항 없음</small>` : '항공 정보 확인 불가';
  return `
    <div class="sheet-head">
      <div>
        <h2 class="sheet-title" id="sheet-title">${esc(tourName(t))}</h2>
        <p class="card-meta">${stay(t) ? `${esc(stay(t))} · ` : ''}${esc(siteOf(t))}</p>
      </div>
    </div>
    ${t.photo ? `<div class="sheet-photo golf-photo"><img src="${esc(t.photo)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></div>` : ''}
    <div class="stats">
      <div class="stat"><b>${won(t.price)}</b><span>상품가(최저)</span></div>
      <div class="stat"><b>${f?.direct ? hm(f.direct.min) : f?.transfer ? hm(f.transfer.min) : '-'}</b><span>${f?.direct ? '직항' : f?.transfer ? '경유' : '비행시간'}</span></div>
      <div class="stat"><b>${esc(stay(t) || '-')}</b><span>일정</span></div>
    </div>
    <ul class="golf-info">
      ${local ? row('현지 가격', `약 ${local} ${cur} = ${won(t.price)}`) : ''}
      ${row('항공', `${esc(inclText(t))}${t.airline ? `<small>${esc(t.airline)}</small>` : ''}`)}
      ${row('비행', flightRow)}
      ${row('상품명', esc(t.title))}
    </ul>
    ${fare ? `<h3 class="golf-sub">항공권 (따로 사야 해요)</h3>
    <div class="golf-fare">
      <p><b>왕복 약 ${won(fare.min)}~</b>${fare.direct && fare.direct !== fare.min ? ` · 직항 약 ${won(fare.direct)}~` : ''}</p>
      <p class="muted">${md(fare.dep)} 출발 · ${md(fare.ret)} 귀국, 1인 기준 ${esc(fareSrc(fare.src))} 조회</p>
      <p>상품가 + 항공권 = <b>약 ${won(t.price + fare.min)}~</b></p>
      <a class="btn-secondary" href="${esc(fare.url)}" target="_blank" rel="noopener noreferrer">항공권 찾아보기</a>
    </div>` : ''}
    ${t.clubs.length ? `<h3 class="golf-sub">골프장</h3><ul class="golf-info">${t.clubs.map((c) => row(esc(c.name), c.airport ? `공항에서 ${c.airport.km}km<small>차로 약 ${hm(c.airport.min)}</small>` : '공항 거리 확인 불가')).join('')}</ul>` : ''}
    ${t.options?.length ? `<h3 class="golf-sub">출발 기간별 가격</h3><ul class="golf-opts">${t.options.map((o) => `<li><span>${esc(o.name)}</span><b>${won(o.cost)}</b></li>`).join('')}</ul>` : ''}
    <div class="sheet-actions golf-actions">
      <a class="btn-primary" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">상품 보기(${esc(siteOf(t))})</a>
    </div>
    <p class="sample-note">가격·일정은 ${esc(kst(t.collectedAt || data.updatedAt))}에 ${esc(t.site || '티스캐너')}에 올라온 값이에요. 비행시간은 구글 항공편, 항공권은 ${esc(fareSrc(f?.fare?.src))} 조회값, 공항→골프장은 OpenStreetMap 도로 기준 예상값이라 실제와 다를 수 있어요.</p>`;
}

/**
 * 해외 카드 이름을 "[나라] 골프장+골프장" 으로 통일한다(광고 문구는 쓰지 않는다).
 * 골프장 이름은 상품의 골프장 목록, 없으면 상품명 속 "…CC/GC/골프클럽" 을 쓴다. 그것도 없으면 "[나라] 지역 N색 골프".
 */
const CLUB_RE = /([가-힣A-Za-z0-9'’&.]+(?:\s?(?:CC|GC|cc|gc|C\.C|G\.C|컨트리클럽|골프클럽|GOLF CLUB|Golf Club)))(?![가-힣A-Za-z])/g;
export function tourName(t) {
  const country = t.country || '해외';
  let names = (t.clubs || []).map((c) => c.name);
  if (!names.length) names = [...String(t.title).replace(/\[[^\]]*\]/g, ' ').matchAll(CLUB_RE)].map((m) => m[1]);
  names = names.map((n) => n.replace(/^#/, '').split(/\s+-\s*|-\s+/)[0].replace(/\s+/g, ' ').trim()).filter((n) => n.length >= 2);
  names = [...new Set(names)].filter((n, i, a) => !a.some((m, j) => j !== i && m !== n && m.startsWith(n) && m.length > n.length));
  const head = `[${country}${t.city ? `-${t.city}` : ''}]`;
  if (names.length) return `${head} ${names.slice(0, 3).join('+')}${names.length > 3 ? ` 외 ${names.length - 3}곳` : ''}`;
  const n = /(\d)\s*색/.exec(t.title);
  return `${head} ${n ? `${n[1]}색 ` : ''}골프`;
}

/** 일정: 제목·옵션에서 "3박5일"처럼 적힌 것만 읽는다(없으면 표시 안 함) */
export function stay(t) {
  const txt = `${t.title} ${(t.options || []).map((o) => o.name).join(' ')}`;
  const m = /(\d{1,2})\s*박\s*(\d{1,2})\s*일/.exec(txt);
  if (m) return `${m[1]}박 ${m[2]}일`;
  const d = /(\d{1,2})\s*일(?!\s*[~\-])/.exec(t.title);
  return d && Number(d[1]) <= 15 ? `${d[1]}일` : '';
}

/** 어느 사이트 상품인지: 수집한 사이트(티스캐너 등)와 실제 판매사가 다르면 같이 적는다 */
const siteOf = (t) => { const site = t.site || '티스캐너'; return t.seller && t.seller !== site ? `${site}·${t.seller}` : site; };
