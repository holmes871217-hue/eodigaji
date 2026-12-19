// 추천(홈) 화면 — 디자인: 소프트 플레이
import { CATEGORIES } from '../data/places.js';
import { photoOf } from '../data/photos.js';
import { KIND_LABEL } from '../core/scoring.js';
import { tripLabel } from '../core/geo.js';

const SCOPES = [
  { v: 'near', label: '가까운 소소한 곳', title: '잠깐 들르기', sub: '가까운 소소한 곳', ic: 'cup' },
  { v: 'all', label: '전체', title: '전부 보기', sub: '작은 곳·큰 곳 모두', ic: 'grid' },
  { v: 'big', label: '큰 나들이', title: '하루 나들이', sub: '긴 시간 보낼 곳', ic: 'sun' },
];
import { fmtLong } from '../core/dates.js';
import { NIGHT_OPTIONS } from '../core/store.js';
import { esc, icon, summaryBar, timeChips, timeLabel, modeToggle } from './util.js';
import { parkingInfo } from './sheet.js';
import { heartBtn } from './util.js';
import { favSet, favKey } from '../core/favs.js';

/** 핫플 분류 중 카드에 보여 줄 것만(신규 발견·급상승·숨은 명소). 인기 유지·관심 감소는 화면을 어지럽히지 않게 표시하지 않는다. */
/** 서울시 실시간 혼잡도 단계 → 색 이름 */
export const popLvl = (l) => ({ '여유': 'calm', '보통': 'mid', '약간 붐빔': 'busy', '붐빔': 'full' }[l] || 'mid');

const HOT_CHIP = { n: '🆕 신규 발견', r: '📈 급상승', h: '💎 숨은 명소' };

/** 칩 글 줄이기: "최근 7일 검색 상위 7%" → 🔍상위 7%, "근처 행사·팝업 2곳" → 📅2곳 */
function whyText(t) {
  let m = /^최근 7일 검색 (.+)$/.exec(t);
  if (m) return `${icon('search', 11)}${esc(m[1])}`;
  m = /^근처 행사·팝업 (\d+)곳$/.exec(t);
  if (m) return `${icon('cal', 11)}근처 ${esc(m[1])}곳`;
  return esc(t);
}

/** 옆에 사진이 붙는 추천 카드 */
function placeCard(r, i, favs) {
  const p = r.place;
  const cat = CATEGORIES[p.cat] || { label: '', icon: '📍' };
  const photo = photoOf(p.id);
  const park = parkingInfo(p);
  return `
    <li>
      <button type="button" class="pcard" data-action="open-place" data-id="${esc(p.id)}">
        <span class="pcard-media ph-${esc(p.cat)}" ${photo ? '' : `data-gphoto="${esc(p.id)}"`}>
          <span class="pcard-fallback" aria-hidden="true">${cat.icon}</span>
          ${photo ? `<img src="${esc(photo.src)}" alt="" loading="${i < 4 ? 'eager' : 'lazy'}" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
          <span class="pcard-rank ${i === 0 ? 'is-top' : ''}" aria-label="${r.rank}위">${r.rank}</span>
        </span>
        <span class="pcard-body">
          <span class="pcard-title">${esc(p.name)}</span>
          <span class="pcard-meta"><span class="badge badge-${r.kind}">${KIND_LABEL[r.kind]}</span>${p.scale === 'small' ? `${esc(cat.label)} · ` : ''}${esc(p.region)} · ${tripLabel(r.km, r.min)}</span>
          <span class="pcard-chips">
            ${r.hot?.h != null ? `<span class="why why-hotscore" title="핫플 점수(0~100)">핫플 ${Math.round(r.hot.h)}${r.hot.q === 'l' ? ' · 자료 적음' : ''}</span>` : ''}${p.pop && !p.pop.stale ? `<span class="why why-pop lvl-${esc(popLvl(p.pop.lvl))}">지금 ${esc(p.pop.lvl)}</span>` : ''}
            ${r.reasons.slice(0, 2).map((x) => (x.kind === 'rain-in' || x.kind === 'rain-out' ? `<span class="why why-${x.kind} why-tap" role="button" tabindex="0" data-action="open-weather" data-id="${esc(p.id)}">${esc(x.text)} ›</span>` : `<span class="why why-${x.kind}" title="${esc(x.text)}">${whyText(x.text)}</span>`)).join('')}
            ${HOT_CHIP[p.hot] ? `<span class="why why-hot is-${p.hot}">${HOT_CHIP[p.hot]}${p.hotQ === 0 ? ' · 자료 적음' : ''}</span>` : ''}
            ${park.short ? `<span class="why why-park ${park.state === 'no' ? 'is-no' : ''}" title="${esc(park.short)}" aria-label="${esc(park.short)}"><i aria-hidden="true">P</i>${park.state === 'no' ? '불가' : /무료/.test(park.short) ? '무료' : ''}</span>` : ''}
          </span>
        </span>
      </button>
      ${heartBtn('place', p.id, favs.has(favKey('place', p.id)), 'on-card')}
    </li>`;
}

const MAX_RESULTS = 100; // 추천 결과는 최대 100곳까지만 보여준다(2026-11-16 사용자 요청. 예전에는 최대 200곳)


export function renderHome(state, c) {
  const { profile, ui } = state;
  const results = c.ranked.slice(0, MAX_RESULTS);
  const shown = Math.min(ui.listMax || 20, MAX_RESULTS); // 처음엔 20곳, "더 보기"로 20곳씩 늘려 최대 100곳
  const rows = results.slice(0, shown);
  const favs = favSet(state);
  const nights = (NIGHT_OPTIONS.find((o) => o.v === profile.nights) || NIGHT_OPTIONS[0]).label;

  const list = rows.length
    ? `<ol class="plist">${rows.map((r, i) => placeCard(r, i, favs)).join('')}</ol>
       ${results.length > rows.length ? `<button type="button" class="btn-secondary more-btn" data-action="more">더 보기 · 다음 ${Math.min(20, results.length - rows.length)}곳 (남은 ${results.length - rows.length}곳)</button>` : ''}`
    : `<div class="empty">
         <b>${esc(timeLabel(ui.maxMin))} 거리에는 추천할 곳이 없어요.</b>
         <span>위에서 이동시간을 더 길게 고르거나, 검색 위치를 옮겨 보세요.</span>
       </div>`;

  const body =
    ui.view === 'map'
      ? `<div class="map-wrap">
           <div id="map" class="map" role="application" aria-label="추천 장소 지도"></div>
           <div class="map-tools">
             <button type="button" class="btn-secondary sm" data-action="map-reset">${icon('target', 16)}검색 위치로</button>
             <button type="button" class="btn-secondary sm" data-action="map-fit">추천 전체 보기</button>
           </div>
           <p class="note">처음에는 검색 위치를 가운데 두고 가로 10km 범위를 보여줘요. 번호는 추천 순위이고, 핀을 누르면 자세히 볼 수 있어요.</p>
         </div>`
      : list;

  return `
    ${summaryBar(state, { status: c.wxStatus, here: c.wxHere })}

    <div class="pick-panel">
    ${modeToggle(profile.mode)}
    <div class="scope-grid" role="group" aria-label="장소 규모">
      ${SCOPES.map((x) => `<button type="button" class="scope ${ui.scope === x.v ? 'is-on' : ''}" data-action="scope" data-v="${x.v}" aria-pressed="${ui.scope === x.v}">${icon(x.ic, 22)}<b>${x.title}</b><small>${x.sub}</small></button>`).join('')}
    </div>
    <div class="pick-row pick-time">${timeChips(ui.maxMin)}</div>
    </div>

    <div class="row-between">
      <h2 class="h2">추천 <span class="count">${results.length}</span>곳</h2>
      <div class="toggle" role="group" aria-label="보기 방식">
        <button type="button" class="toggle-btn ${ui.view === 'list' ? 'is-on' : ''}" data-action="view" data-v="list" aria-pressed="${ui.view === 'list'}">목록</button>
        <button type="button" class="toggle-btn ${ui.view === 'map' ? 'is-on' : ''}" data-action="view" data-v="map" aria-pressed="${ui.view === 'map'}">지도</button>
      </div>
    </div>
    ${body}
  `;
}
