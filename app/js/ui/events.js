// 축제·행사 화면
import { EVENT_TYPES } from '../data/events.js';
import { formatMin } from '../core/geo.js';
import { diffDays, todayISO, parseISO } from '../core/dates.js';
import { esc, icon, summaryBar, timeChips, timeLabel, rangeText, tripText, heartBtn } from './util.js';
import { favSet, favKey } from '../core/favs.js';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];

function dday(start, end) {
  const today = todayISO();
  if (start <= today && end >= today) return '진행 중';
  const d = diffDays(today, start);
  return d > 0 ? `D-${d}` : '';
}

function eventCard(e, favs) {
  const d = parseISO(e.start);
  const tag = dday(e.start, e.end);
  return `
    <li>
      <button type="button" class="card event" data-action="open-event" data-id="${esc(e.id)}">
        <span class="evthumb ${e.photo ? 'has-photo' : ''}">
          <span class="datebox type-${esc(e.type)}" aria-hidden="true">
            <small>${d.getMonth() + 1}월</small>
            <b>${d.getDate()}</b>
            <small>${DOW[d.getDay()]}요일</small>
          </span>
          ${e.photo ? `<img src="${esc(e.photo)}" alt="${esc(e.type === 'run' && e.photoName ? `${e.photoName}(대회 장소 근처) 사진` : `${e.title} ${e.source === 'kopis' || e.source === 'seoul' ? '포스터' : '사진'}`)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
        </span>
        <span class="card-body">
          <span class="card-tags">
            <span class="badge badge-type">${esc(EVENT_TYPES[e.type] || '행사')}</span>
            ${tag ? `<span class="badge ${tag === '진행 중' ? 'badge-live' : 'badge-dday'}">${tag}</span>` : ''}
          </span>
          <span class="card-title">${esc(e.title)}</span>
          <span class="card-meta">${esc(rangeText(e.start, e.end))} · ${esc(e.region)}</span>
          ${e.type === 'run' && e.distText ? `<span class="card-meta run-dist">${esc(e.distText)}</span>` : ''}
          <span class="card-meta">${icon('clock', 14)} 약 ${formatMin(e.min)}${e.type === 'run' && e.geo === 'region' ? ' <em class="run-approx">지역 기준</em>' : ''}${e.fee ? `<span class="card-fee ${/^무료/.test(e.fee) ? 'is-free' : ''}">· ${esc(e.fee)}</span>` : ''}</span>
        </span>
      </button>
      ${heartBtn('event', e.id, favs.has(favKey('event', e.id)), 'on-card')}
    </li>`;
}

export function renderEvents(state, c) {
  const { ui, profile } = state;
  // 마라톤은 "마라톤" 칩에서만 보여 준다(축제 목록에 섞이면 너무 많아서)
  const byType = (e) => (ui.evType === 'all' ? e.type !== 'run' : e.type === ui.evType);
  const within = (e) => e.min <= ui.maxMin;

  const during = c.tripEvents.filter(byType).filter(within);
  const later = c.upcoming.filter(byType).filter(within);
  const favs = favSet(state);
  const card = (e) => eventCard(e, favs);

  const typeChips = `
    <div class="chips" role="group" aria-label="종류">
      <button type="button" class="chip ${ui.evType === 'all' ? 'is-on' : ''}" data-action="evtype" data-v="all" aria-pressed="${ui.evType === 'all'}">전체</button>
      ${Object.entries(EVENT_TYPES)
        .map(([k, label]) => `<button type="button" class="chip ${ui.evType === k ? 'is-on' : ''}" data-action="evtype" data-v="${k}" aria-pressed="${ui.evType === k}">${label}</button>`)
        .join('')}
    </div>`;

  // 마라톤: 가는 날과 상관없이 오늘부터 1년 안 대회를 날짜순으로, 종목(풀·하프·10km·5km)으로 거른다
  if (ui.evType === 'run') {
    const RUN_DIST = [['all', '전체'], ['full', '풀코스'], ['half', '하프'], ['10k', '10km'], ['5k', '5km']];
    const dist = ui.runDist || 'all';
    const runs = (c.runsAll || []).filter(within).filter((e) => dist === 'all' || (e.dist || []).includes(dist));
    return `
    ${summaryBar(state)}
    <div class="headline">
      <h1>다가오는 마라톤 대회</h1>
      <p>${esc(profile.origin.name)}에서 ${esc(timeLabel(ui.maxMin))} · 오늘부터 1년 안</p>
    </div>
    <div class="row-between tight"><span class="label">이동시간</span></div>
    ${timeChips(ui.maxMin)}
    ${typeChips}
    <div class="chips run-chips" role="group" aria-label="종목">
      ${RUN_DIST.map(([k, l]) => `<button type="button" class="chip ${dist === k ? 'is-on' : ''}" data-action="run-dist" data-v="${k}" aria-pressed="${dist === k}">${l}</button>`).join('')}
    </div>
    <h2 class="h2 mt">대회 <span class="count">${runs.length}</span></h2>
    ${runs.length
      ? `<ol class="list">${runs.map(card).join('')}</ol>
         <p class="muted">출처: 로드런·마라톤Go·마이레이스42 대회일정을 모았어요. 접수 기간·마감은 대회마다 달라요. 신청 전에 대회 공식 홈페이지에서 꼭 확인해 주세요.</p>`
      : '<div class="empty"><b>이 거리·종목에 맞는 대회가 없어요.</b><span>이동시간을 늘리거나 종목을 "전체"로 바꿔 보세요.</span></div>'}`;
  }

  return `
    ${summaryBar(state)}

    <div class="headline">
      <h1>가는 날 열리는 축제·행사</h1>
      <p>${esc(tripText(profile))} · ${esc(profile.origin.name)}에서 ${esc(timeLabel(ui.maxMin))}</p>
    </div>

    <div class="row-between tight">
      <span class="label">이동시간</span>
    </div>
    ${timeChips(ui.maxMin)}
    ${typeChips}

    <h2 class="h2 mt">가는 날 열리는 곳 <span class="count">${during.length}</span></h2>
    ${during.length
      ? `<ol class="list">${during.map(card).join('')}</ol>`
      : `<div class="empty"><b>이 날짜·거리에는 열리는 행사가 없어요.</b><span>이동시간을 늘리거나 마이페이지에서 날짜를 바꿔 보세요.</span></div>`}

    ${later.length
      ? `<h2 class="h2 mt">그 뒤에 열리는 곳 <span class="count">${later.length}</span></h2>
         <p class="muted">다녀온 뒤 30일 안에 시작하는 행사예요.</p>
         <ol class="list">${later.map(card).join('')}</ol>`
      : ''}
  `;
}
