// 찜 화면: 위에는 지도(번호 핀 + 순서대로 이은 선), 아래에는 끌어서 순서를 바꾸는 목록
import { routeKm, FAV_MAX } from '../core/favs.js';
import { haversineKm } from '../core/geo.js';
import { SHOP_KINDS } from '../core/nearby.js';
import { esc, icon, naverQuery, googleMapUrl, kakaoPinUrl } from './util.js';

const kmText = (km) => (km < 1 ? `${Math.max(10, Math.round(km * 100) * 10)}m` : km < 10 ? `${km.toFixed(1)}km` : `${Math.round(km)}km`);

function typeLabel(f) {
  if (f.type === 'shop') return SHOP_KINDS[f.kind]?.label || '가게';
  return f.type === 'event' ? '축제·공연' : '장소';
}

function favRow(f, i, favs, c) {
  // 장소·행사는 누르면 상세 창. 가게, 그리고 지금 날짜 목록에 없는 행사는 네이버 지도로 간다.
  const openable =
    f.type === 'place' ? c.rankedAll.some((r) => r.place.id === f.id)
    : f.type === 'event' ? (c.eventsAll || [...c.tripEvents, ...c.upcoming]).some((e) => e.id === f.id)
    : false;
  const leg = i > 0 ? `앞에서 ${kmText(haversineKm(favs[i - 1], f))}` : '';
  const body = `
    <span class="fav-num" aria-hidden="true">${i + 1}</span>
    <span class="fav-body">
      <span class="fav-name">${esc(f.name)}</span>
      <span class="card-meta"><span class="badge fav-type is-${esc(f.type === 'shop' ? f.kind : f.type)}">${esc(typeLabel(f))}</span>${esc([f.sub, leg].filter(Boolean).join(' · '))}</span>
    </span>`;
  const main = openable
    ? `<button type="button" class="fav-main" data-action="open-${f.type}" data-id="${esc(f.id)}">${body}</button>`
    : `<a class="fav-main" href="https://map.naver.com/p/search/${encodeURIComponent(naverQuery(f.nq || f.name, f.addr))}" target="_blank" rel="noopener noreferrer">${body}</a>`;
  // 가게는 네이버 검색이 안 맞는 일이 있어서, 그 자리에 핀을 바로 꽂아 주는 카카오맵·구글 지도 링크를 같이 둔다.
  const links = f.type === 'shop' ? `
      <span class="fav-links">
        <span>네이버에 안 나오면</span>
        <a class="shop-g" href="${esc(kakaoPinUrl(f))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(f.name)} 카카오맵에서 보기">카카오맵</a>
        ${f.gid ? `<a class="shop-g" href="${esc(googleMapUrl(f.name, f.gid))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(f.name)} 구글 지도에서 보기">구글 지도</a>` : ''}
      </span>` : '';
  return `
    <li class="fav" data-key="${esc(f.key)}">
      ${main}
      <button type="button" class="heart is-on" data-action="fav-remove" data-v="${i}" aria-label="${esc(f.name)} 찜에서 빼기"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.3A4.4 4.4 0 0 1 12 7.4a4.4 4.4 0 0 1 7.5 2.8c0 5.700-7.500 10.300-7.500 10.300z"/></svg></button>
      <button type="button" class="fav-handle" data-drag aria-label="${esc(f.name)} 순서 바꾸기. 끌거나 위·아래 화살표를 누르세요">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14"/></svg>
      </button>${links}
    </li>`;
}

export function renderFavs(state, c) {
  const favs = state.favs || [];
  if (!favs.length) {
    return `
      <div class="empty fav-empty">
        <b>아직 찜한 곳이 없어요.</b>
        <span>추천·행사 탭에서 ♥를 누르면 여기에 담겨요.</span>
      </div>
    <div class="pick-panel tool-panel">
      <button type="button" class="tool-tile" data-action="open-course">${icon('clock', 22)}<b>코스 자동 만들기</b><small>찜한 곳으로 시간표</small></button>
      <button type="button" class="tool-tile" data-action="open-trend">${icon('flame', 22)}<b>지역 트렌드 지도</b><small>요즘 뜨는 전국 지역</small></button>
    </div>
      <div class="sheet-actions">
        <button type="button" class="btn-primary" data-action="tab" data-v="home">추천 보러 가기</button>
        <button type="button" class="btn-secondary" data-action="tab" data-v="events">행사 보러 가기</button>
      </div>`;
  }
  const km = routeKm(favs);
  return `
    <div class="pick-panel tool-panel">
      <button type="button" class="tool-tile" data-action="open-course">${icon('clock', 22)}<b>코스 자동 만들기</b><small>찜한 곳으로 시간표</small></button>
      <button type="button" class="tool-tile" data-action="open-trend">${icon('flame', 22)}<b>지역 트렌드 지도</b><small>요즘 뜨는 전국 지역</small></button>
    </div>
    <div class="map-wrap">
      <div id="fav-map" class="map map-fav" role="application" aria-label="찜한 곳 지도. 번호는 가는 순서예요"></div>
    </div>

    <div class="row-between">
      <h2 class="h2">가는 순서 <span class="count">${favs.length}</span>곳</h2>
    </div>
    <div class="fav-tools">
        ${favs.length > 2 ? '<button type="button" class="btn-secondary sm" data-action="fav-auto">가까운 순으로 정리</button>' : ''}
        <button type="button" class="btn-secondary sm" data-action="fav-clear">목록 비우기</button>
    </div>
    <p class="muted">${favs.length > 1 ? `직선거리 약 ${kmText(km)} · ` : ''}손잡이(≡)를 끌어 순서를 바꿔요.</p>
    <ol class="fav-list" id="fav-list">
      ${favs.map((f, i) => favRow(f, i, favs, c)).join('')}
    </ol>
    <p class="note">찜은 이 폰에만 저장돼요(최대 ${FAV_MAX}곳). 지도의 선은 길이 아니라 순서를 보여 주는 직선이에요.</p>`;
}
