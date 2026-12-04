// 12개 나라 골프장 예약 정보 창: 나라 → 등급 → 골프장 목록, 골프장마다 예약 링크·문의 문구·예약 상태
import { esc } from './util.js';
import { golfDir, DIR_ORDER, GRADE_TEXT, inquiryTexts, mapUrl } from '../core/golfdir.js';
import { teeTimesOf, slotOf } from '../core/teetimes.js';
import { abroadTrip } from './golf.js';

const kst = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const num = (v) => Number(v).toLocaleString('ko-KR');
const BOOK = { asked: '문의함', ok: '예약 확정', no: '취소' };
const loadingBox = (D) => (D?.failed ? '<div class="empty"><b>골프장 예약 정보를 불러오지 못했어요.</b><span>잠시 뒤 다시 열어 주세요.</span></div>' : '<div class="empty"><b>불러오는 중…</b></div>');

const chip = (act, v, label, on) => `<button type="button" class="chip ${on ? 'is-on' : ''}" data-action="${act}" data-v="${esc(v)}" aria-pressed="${on}">${label}</button>`;
const badge = (g) => `<span class="gd-grade gd-${esc(g)}" aria-label="등급 ${esc(g)}">${esc(g)}</span>`;

/** 그날(라운딩 첫날) 공식 티타임 요약: 열린 시각 수·최저 관광객 가격 */
function teeLine(c, day) {
  if (c.grade !== 'A' || !c.mt) return '';
  const tt = teeTimesOf(c.mt);
  if (!tt) return '';
  const slots = (tt.days?.[day] || []).map(slotOf);
  if (!slots.length) return `<small>${esc(day.slice(5).replace('-', '/'))} 온라인 예약 열린 시간 없음(공식 예약 화면 기준)</small>`;
  const min = Math.min(...slots.map((s) => s.visitor).filter((x) => x > 0));
  return `<small>${esc(day.slice(5).replace('-', '/'))} 열린 티타임 ${slots.length}개 · ${esc(slots[0].t)}~${esc(slots[slots.length - 1].t)}${Number.isFinite(min) ? ` · 1인 ${num(min)} ${esc(tt.cur || '')}부터` : ''}</small>`;
}
function priceLine(c) {
  if (c.grade !== 'B' || !(c.price > 0)) return '';
  if (c.sys === 'gora') return `<small>라쿠텐 GORA 최저 1인 ${num(c.price)}엔(조회한 날짜 중)</small>`;
  return `<small>몽키트래블 1인 ${num(c.price)}원(상품 가격)</small>`;
}

/** 나라별 1인 예상 비용(골프 1회 + 왕복 항공): 몽키트래블 가격과 모아 둔 항공권 예상값이 둘 다 있는 골프장만, 중간값 */
function countryCost(golf) {
  const by = {};
  for (const c of golf?.courses || []) if (c.price > 0 && c.air?.fare > 0) (by[c.country] ||= []).push([c.price, c.air.fare]);
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const rows = Object.entries(by).filter(([, v]) => v.length >= 3)
    .map(([k, v]) => [k, v.length, med(v.map((x) => x[0])), med(v.map((x) => x[1])), med(v.map((x) => x[0] + x[1]))])
    .sort((a, b) => a[4] - b[4]);
  if (!rows.length) return '';
  return `<details class="gd-cost"><summary>나라별 1인 예상 비용 비교(골프 1회 + 왕복 항공)</summary>
    <table><thead><tr><th>나라</th><th>합계</th><th>골프</th><th>항공</th></tr></thead><tbody>
    ${rows.map(([k, n, g, f, t]) => `<tr><td>${esc(k)}<small>${n}곳</small></td><td><b>${num(t)}원</b></td><td>${num(g)}원</td><td>${num(f)}원</td></tr>`).join('')}
    </tbody></table>
    <p class="muted">몽키트래블 1인 가격과 모아 둔 항공권 예상값(1인 왕복)이 둘 다 있는 골프장의 중간값이에요. 숙소·현지 이동비는 빠져 있고, 새 6개 나라는 가격 자료가 없어 넣지 않았어요.</p></details>`;
}

export function golfDirSheet(state, golf) {
  const D = golfDir();
  const g = state.ui.golf;
  if (!D || D.failed) return `<div class="sheet-head"><h2 class="sheet-title" id="sheet-title">골프장 예약 정보</h2></div>${loadingBox(D)}`;
  const cc = DIR_ORDER.includes(g.dirCc) ? g.dirCc : 'TH';
  const st = D.stats?.[cc] || {};
  const grade = 'ABCDE'.includes(g.dirG || '-') ? g.dirG : '';
  const q = (g.dirQ || '').trim().toLowerCase();
  const all = D.list.filter((c) => c.cc === cc);
  const rows = all.filter((c) => (!grade || c.grade === grade) && (!q || `${c.name} ${c.local} ${c.city}`.toLowerCase().includes(q)));
  const max = g.dirMax || 30;
  const day = abroadTrip(state).round;
  const book = g.dirBook || {};
  return `
    <div class="sheet-head"><div>
      <h2 class="sheet-title" id="sheet-title">골프장 예약 정보 · 12개 나라</h2>
      <p class="card-meta">공식 예약 시스템이 있는지, 가격·티타임을 자동으로 받을 수 있는지 등급(A~E)으로 보여 줘요.</p>
    </div></div>
    ${countryCost(golf)}
    <div class="chips chips-wrap" role="group" aria-label="나라">${DIR_ORDER.map((k) => chip('gd-cc', k, `${esc(D.countries?.[k] || k)} <small>${D.stats?.[k]?.n ?? 0}</small>`, k === cc)).join('')}</div>
    <div class="chips chips-wrap" role="group" aria-label="등급">${chip('gd-g', '', `전체 ${st.n || 0}`, !grade)}${'ABCDE'.split('').map((x) => chip('gd-g', x, `${x} ${st[x] || 0}`, x === grade)).join('')}</div>
    ${st.mtN ? `<p class="muted gd-alt">몽키트래블 없이 예약 가능: <b>${st.mtAlt || 0}</b> / 몽키트래블 상품 ${st.mtN}곳 (공식 티타임·GORA·골프장 예약 화면 기준)</p>` : ''}
    <p class="muted gd-legend">${grade ? `${esc(grade)}: ${esc(GRADE_TEXT[grade])}` : 'A 티타임·가격·남은 자리 자동 · B 가격·예약 링크 · C 예약 화면 링크만 · D 홈페이지·전화만 · E 위치만'}</p>
    <label class="gd-search"><span class="sr-only">골프장 이름 찾기</span><input type="search" class="input sm" placeholder="골프장 이름 찾기" value="${esc(g.dirQ || '')}" data-field="gd-q"></label>
    ${rows.length ? `<ol class="list gd-list">${rows.slice(0, max).map((c) => `
      <li><button type="button" class="card gd-card" data-action="gd-item" data-id="${esc(c.id)}" aria-label="${esc(c.name)} 예약 정보 보기, 등급 ${esc(c.grade)}">
        ${badge(c.grade)}
        <span class="card-body">
          <span class="card-title" data-fit="shrink">${esc(c.name)}</span>
          ${c.local ? `<span class="card-meta">${esc(c.local)}</span>` : ''}
          <span class="card-meta">${esc([c.city, c.holes ? `${c.holes}홀` : '', c.sys ? D.sysNames?.[c.sys] || c.sys : ''].filter(Boolean).join(' · '))}${book[c.id] ? ` · <b class="gd-st">${esc(BOOK[book[c.id].s] || '')}</b>` : ''}</span>
          ${teeLine(c, day)}${priceLine(c)}
        </span><i aria-hidden="true">›</i>
      </button></li>`).join('')}</ol>
      ${rows.length > max ? `<button type="button" class="btn-secondary more-btn" data-action="gd-more">더 보기 · 남은 ${rows.length - max}곳</button>` : ''}`
      : `<div class="empty"><b>${all.length ? '이 조건의 골프장이 없어요.' : '이 나라 골프장 목록을 아직 못 받았어요.'}</b></div>`}
    <p class="sample-note">골프장 이름·위치·홈페이지·전화: © OpenStreetMap contributors(ODbL), ${esc(kst(st.osmAt || D.sources?.osm))} 자료. 예약 시스템은 골프장 홈페이지 첫 화면에서 찾은 것이라 바뀌었을 수 있어요. 가격·티타임은 각 출처(공식 예약 화면·라쿠텐 GORA·몽키트래블)에서 받은 그대로이며, 조건(포함 내역)이 같은지 확인되지 않은 값끼리는 비교하지 않아요.</p>`;
}

export function golfDirItemSheet(state, id) {
  const D = golfDir();
  if (!D || D.failed) return `<div class="sheet-head"><h2 class="sheet-title" id="sheet-title">골프장 예약 정보</h2></div>${loadingBox(D)}`;
  const c = D.byId.get(id);
  if (!c) return '';
  const g = state.ui.golf;
  const trip = abroadTrip(state);
  const n = [1, 2, 3, 4].includes(Number(g.dirN)) ? Number(g.dirN) : 4;
  const time = /^\d\d:\d\d$/.test(g.dirT || '') ? g.dirT : '08:00';
  const b = (g.dirBook || {})[c.id] || {};
  const sysName = c.sys ? D.sysNames?.[c.sys] || c.sys : '';
  const link = (u, label) => (u ? `<a class="golf-src" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>` : '');
  const gd = c.goraDays ? Object.entries(c.goraDays) : [];
  const texts = inquiryTexts(c.cc, trip.round, n, time);
  const times = ['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00'];
  return `
    <div class="sheet-head"><div>
      <h2 class="sheet-title" id="sheet-title">${esc(c.name)}</h2>
      <p class="card-meta">${esc([D.countries?.[c.cc], c.city, c.local, c.holes ? `${c.holes}홀` : ''].filter(Boolean).join(' · '))}</p>
    </div></div>
    <p class="gd-head">${badge(c.grade)} <span>${esc(GRADE_TEXT[c.grade])}</span></p>
    <ul class="golf-info">
      <li><b>예약 시스템</b><span>${sysName ? esc(sysName) : '찾지 못함'}</span></li>
      ${c.phone ? `<li><b>전화</b><span><a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a></span></li>` : ''}
      ${c.grade === 'A' ? `<li><b>티타임</b><span>${teeLine(c, trip.round) || '불러오는 중…'}<small>찜해서 라운딩 플래너에서 날짜별 시각·가격을 고를 수 있어요.</small></span></li>` : ''}
      ${gd.length ? `<li><b>라쿠텐 GORA</b><span>${gd.map(([d, v]) => `${esc(d.slice(5).replace('-', '/'))}: ${v[0] ? `1인 ${num(v[0])}엔부터 · 바로 예약 플랜 ${v[1]}개` : '바로 예약 플랜 없음'}${v[2] ? ` · 요청 예약 ${v[2]}개` : ''}`).join('<br>')}<small>${esc(kst(D.sources?.gora))} 조회 · 정확한 시각은 예약 화면에서</small></span></li>` : ''}
      ${c.grade === 'B' && c.sys === 'mt' && c.price ? `<li><b>가격</b><span>몽키트래블 1인 ${num(c.price)}원<small>예약 대행 상품 가격 · 포함 내역은 예약 화면에서 확인</small></span></li>` : ''}
    </ul>
    <div class="golf-fly">
      ${link(c.book, c.grade === 'B' && c.sys === 'mt' ? '예약하기(몽키트래블)' : '예약 화면')}
      ${link(c.web, '홈페이지')}
      ${link(mapUrl(c), '구글 지도')}
      ${c.mt ? `<button type="button" class="golf-src" data-action="golf-course" data-id="${esc(c.mt)}">골픽 상세</button>` : ''}
    </div>
    <h3 class="golf-sub">예약 문의 문구 <small class="golf-asof">메일·메신저에 붙여 넣기</small></h3>
    <div class="gd-q-opts">
      <label>인원 <select class="input sm" data-field="gd-n">${[1, 2, 3, 4].map((x) => `<option value="${x}" ${x === n ? 'selected' : ''}>${x}명</option>`).join('')}</select></label>
      <label>희망 시각 <select class="input sm" data-field="gd-t">${times.map((x) => `<option ${x === time ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <span class="muted">날짜 ${esc(trip.round)}(라운딩 첫날)</span>
    </div>
    ${texts.map(([lang, t]) => `<div class="gd-msg"><p class="gd-msg-h"><b>${esc(lang)}</b><button type="button" class="btn-mini" data-action="copy-text" data-v="${esc(t)}"><small>복사</small></button></p><pre>${esc(t)}</pre></div>`).join('')}
    ${['KH', 'LA', 'PH', 'GU', 'SG'].includes(c.cc) ? '<p class="muted">이 나라는 영어 문구만 넣었어요(현지어 문구의 정확성을 확인하지 못함).</p>' : ''}
    <h3 class="golf-sub">내 예약 상태</h3>
    <div class="chips" role="group" aria-label="예약 상태">${Object.entries(BOOK).map(([k, v]) => `<button type="button" class="chip ${b.s === k ? 'is-on' : ''}" data-action="gd-book" data-v="${k}" data-id="${esc(c.id)}" aria-pressed="${b.s === k}">${v}</button>`).join('')}</div>
    ${b.s ? `<p class="muted">${esc(BOOK[b.s])} · ${esc(kst(b.at))} 표시 (이 기기에만 저장)</p>` : ''}
    <p class="sample-note">이름·위치·홈페이지·전화: © OpenStreetMap contributors(ODbL). 예약 시스템은 홈페이지에서 찾은 링크 기준이에요. 실제 예약·결제는 각 예약 화면에서 직접 해 주세요.</p>`;
}
