import { codeInfo, badness } from '../core/weather.js';
import { CITIES, haversineKm } from '../core/geo.js';
// 화면 그리기에 공통으로 쓰는 작은 도우미.
import { fmtDate, addDays, todayISO } from '../core/dates.js';
import { TIME_OPTIONS, NIGHT_OPTIONS } from '../core/store.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** 사용자가 입력한 글자를 화면에 안전하게 넣기 위한 처리(HTML 이스케이프) */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** 선으로 그린 작은 아이콘 */
export function icon(name, size = 18) {
  const paths = {
    pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.500 20c.8-3.600 3.400-5.500 6.500-5.500s5.700 1.900 6.500 5.500"/><path d="M16 4.800a3.500 3.500 0 0 1 0 6.400M18.500 14.800c1.700.8 2.700 2.500 3.100 5.200"/>',
    clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
    target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    flame: '<path d="M12 3c1 3.5 4.5 5 4.5 9.5a4.5 4.5 0 0 1-9 0c0-1.5.5-2.5 1.5-3.5.2 1.5 1 2.300 2 2.500C10.500 8.500 11 5.500 12 3z"/>',
    car: '<path d="M5 16V12l2-5h10l2 5v4"/><path d="M3.5 16h17v2.5h-17z"/><circle cx="7.5" cy="18.5" r="1.5"/><circle cx="16.5" cy="18.5" r="1.5"/><path d="M5 12h14"/>',
    cup: '<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5V6M11.5 3v3"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    leaf: '<path d="M5 19c0-8 5-13 14-14 0 9-5 14-14 14z"/><path d="M5 19c3-4 6-6.500 9-8"/>',
    out: '<g transform="rotate(45 12 12)"><path d="M10.5 3.5a1.5 1.5 0 0 1 3 0V9l7 4v2l-7-2v4.5l2 1.5v1.5l-3.5-1-3.5 1V19l2-1.5V13l-7 2v-2l7-4z"/></g>',
    back: '<g transform="rotate(135 12 12)"><path d="M10.5 3.5a1.5 1.5 0 0 1 3 0V9l7 4v2l-7-2v4.5l2 1.5v1.5l-3.5-1-3.5 1V19l2-1.5V13l-7 2v-2l7-4z"/></g>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    heart: '<path d="M12 20.5s-7.5-4.6-7.5-10.3A4.4 4.4 0 0 1 12 7.4a4.4 4.4 0 0 1 7.5 2.8c0 5.7-7.5 10.3-7.5 10.3z"/>',
    share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>',
    flag: '<path d="M6 21V4"/><path d="M6 4.5h11l-2.5 4 2.5 4H6"/>',
    bed: '<path d="M3 18V7M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.8"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M16 12.5h2M3 9.5h18"/>',
    route: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7"/>',
    map: '<path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  };
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
}

export function tripRange(profile) {
  const nights = Math.max(0, Number(profile.nights) || 0);
  return { start: profile.date, end: addDays(profile.date, nights), nights };
}

export function tripText(profile) {
  const { start, end, nights } = tripRange(profile);
  const label = (NIGHT_OPTIONS.find((o) => o.v === nights) || NIGHT_OPTIONS[0]).label;
  return nights > 0 ? `${fmtDate(start)}~${fmtDate(end)} · ${label}` : `${fmtDate(start)} · ${label}`;
}

export function rangeText(start, end) {
  return start === end ? fmtDate(start) : `${fmtDate(start)}~${fmtDate(end)}`;
}

/** 이동시간 선택 칩 (추천·축제 화면 공용) */
export function timeChips(maxMin) {
  return `
    <div class="chips" role="group" aria-label="이동시간">
      ${TIME_OPTIONS.map(
        (o) => `<button type="button" class="chip ${o.v === maxMin ? 'is-on' : ''}" data-action="maxmin" data-v="${o.v}" aria-pressed="${o.v === maxMin}">${o.label}</button>`
      ).join('')}
    </div>`;
}

export function timeLabel(maxMin) {
  const o = TIME_OPTIONS.find((x) => x.v === maxMin);
  return o ? (o.v >= 9999 ? '전국' : `${o.label} 이내`) : '';
}

/** 핫플레이스 / 여유로운 곳 큰 선택 버튼 (추천·마이페이지 공용) */
export function modeToggle(mode) {
  const btn = (v, ic, title, sub) => `
    <button type="button" class="mode mode-${v} ${mode === v ? 'is-on' : ''}" data-action="mode" data-v="${v}" aria-pressed="${mode === v}">
      ${icon(ic, 26)}
      <span><b>${title}</b><small>${sub}</small></span>
    </button>`;
  return `
    <div class="modes" role="group" aria-label="추천 방식">
      ${btn('hot', 'flame', '핫플레이스', '요즘 뜨는 곳')}
      ${btn('calm', 'leaf', '여유로운 곳', '한산한 곳')}
    </div>`;
}

/** 조건 캡슐의 날씨 칸: 가는 날 중 가장 궂은 날의 날씨. 예보가 없으면 빈 값 */
function wxChip(wx) {
  if (!wx) return null;
  if (wx.status === 'far') return { icon: '🗓️', text: '예보 전', wet: false };
  if (wx.status !== 'ok' || !wx.here) return null;
  const d = wx.here.days.reduce((a, b) => (badness(b) > badness(a) ? b : a));
  const ci = codeInfo(d.code);
  const wet = wx.here.bad >= 0.35;
  return { icon: ci.icon, text: wet ? `${Math.round(d.pop ?? 0)}%` : `${Math.round(d.tmax)}°`, wet };
}

/** 상단 조건 띠: 검색 위치 · 날짜 · 인원. 누르면 마이페이지로 이동 */
/** 검색 위치를 시(광역시·시·군) 이름까지만. "현재 위치 (서울 송파 부근)" → "서울", "경기도 성남시 분당구 …" → "성남" */
export function originCity(o) {
  let t = String((o?.type === 'search' && o.addr) || o?.name || '').replace(/^현재 위치\s*\(?/, '').replace(/\)$/, '').replace(/\s*(부근|방면)$/, '').trim();
  if (t === '선택한 위치') return t;
  if (o?.type === 'search' && !o.addr && Number.isFinite(o.lat)) {
    const c = CITIES.reduce((a, x) => (haversineKm(o, x) < haversineKm(o, a) ? x : a), CITIES[0]);
    if (haversineKm(o, c) <= 30) return c.name;
  }
  const w = t.split(/\s+/).filter(Boolean);
  const cut = (x) => (x || '').replace(/(특별자치시|특별시|광역시|특별자치도|시)$/, '');
  if (!w.length) return '선택한 위치';
  if (/^(경기|강원|충청|충북|충남|전라|전북|전남|경상|경북|경남|제주)/.test(w[0]) && w[1]) return cut(w[1]);
  return cut(w[0]) || w[0];
}

/** 날짜 칸: "12월 5일 (토)"로 보이고, 누르면 바로 달력(투명한 날짜 입력을 칸 전체에 덮음) */
export function datePill(value, { min = '', field = 'date', id = '', label = '날짜 고르기', year = false } = {}) {
  const d = new Date(`${value}T00:00:00`);
  const text = Number.isNaN(d.getTime()) ? '날짜 고르기' : `${year ? `${String(d.getFullYear()).slice(2)}년 ` : ''}${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`;
  return `<label class="date-pill">${icon('cal', 18)}<span>${text}</span><input type="date" class="ctx-date-in" value="${esc(value || '')}" ${min ? `min="${esc(min)}"` : ''} data-field="${esc(field)}" ${id ? `id="${esc(id)}"` : ''} aria-label="${esc(label)}"></label>`;
}

export function summaryBar(state, wx = null) {
  const p = state.profile;
  const w = wxChip(wx);
  const r = tripRange(p);
  return `
    <div class="ctx" role="group" aria-label="지금 검색 조건">
      <button type="button" class="ctx-chip is-main" data-action="tab" data-v="my" aria-label="검색 위치 바꾸기">
        ${icon('pin')}<span>${esc(originCity(p.origin))}</span>
      </button>
      <label class="ctx-chip ctx-date">
        ${icon('cal')}<span>${esc(rangeText(r.start, r.end))}</span>
        <input type="date" class="ctx-date-in" value="${esc(p.date)}" min="${todayISO()}" data-field="date" aria-label="가는 날 바꾸기">
      </label>
      <button type="button" class="ctx-chip" data-action="tab" data-v="my" aria-label="함께 가는 사람 바꾸기">
        ${icon('users')}<span>${p.members.length}명</span>
      </button>
      ${w ? `<button type="button" class="ctx-chip ctx-wx ${w.wet ? 'is-wet' : ''}" data-action="open-weather" data-id="@origin" aria-label="가는 날 일기예보 보기"><span aria-hidden="true">${w.icon}</span><span>${esc(w.text)}</span></button>` : ''}
    </div>`;
}

/** 찜(하트) 버튼. 누르면 main.js 의 'fav' 동작이 처리한다. */
export function heartBtn(type, id, on, cls = '') {
  return `<button type="button" class="heart ${cls} ${on ? 'is-on' : ''}" data-action="fav" data-type="${type}" data-id="${esc(id)}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${on ? '찜에서 빼기' : '찜하기'}"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.3A4.4 4.4 0 0 1 12 7.4a4.4 4.4 0 0 1 7.5 2.8c0 5.700-7.500 10.300-7.500 10.300z"/></svg></button>`;
}

/** 네이버 지도에서 가게를 찾을 말. 같은 이름의 다른 지점이 나오지 않게 주소 맨 앞의 시·군·구를 붙인다. */
export function naverQuery(name, addr) {
  // 주소 앞쪽 세 마디 안의 시·군·구 이름("용인시", "성동구")을 붙인다. "경기 용인시 …"처럼 도 이름이 앞에 와도 찾는다.
  const town = (addr || '').split(' ').slice(0, 3).find((t) => /[시군구]$/.test(t)) || '';
  return town && !name.includes(town) ? `${town} ${name}` : name;
}

/** 구글 지도에서 같은 가게를 정확히 여는 주소(구글 번호 gid 가 있을 때) */
export function googleMapUrl(name, gid) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=${encodeURIComponent(gid)}`;
}

/** 카카오로 찾은 가게의 카카오맵 장소 번호(없으면 ''). 이름 검색이 안 되는 곳도 이 링크는 정확히 열린다. */
export const kakaoId = (s) => (/^k-\d+$/.test(s.id || '') ? s.id.slice(2) : '');

/** 카카오맵에서 이 가게를 여는 주소. 카카오로 찾은 가게는 장소 번호로, 아니면 이름+좌표로 그 자리에 핀을 꽂는다(이름 검색이 안 맞아도 열린다). */
export const kakaoPinUrl = (s) => (kakaoId(s) ? `https://place.map.kakao.com/${kakaoId(s)}` : `https://map.kakao.com/link/map/${encodeURIComponent(s.name)},${s.lat},${s.lng}`);
