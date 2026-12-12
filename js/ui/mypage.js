// 마이페이지: 추천의 기준이 되는 모든 설정
import { CITIES } from '../core/geo.js';
import { NIGHT_OPTIONS } from '../core/store.js';
import { todayISO } from '../core/dates.js';
import { kidStage, KID_STAGE_LABEL, bandOf, memberLabel } from '../core/segments.js';
import { esc, icon, datePill } from './util.js';
import { TASTES, hiddenCount, prefsOf } from '../core/taste.js';
import { artistManage } from './concert.js';

function memberCard(m, index, total, taste, open) {
  const stage = kidStage(m.age);
  const group = stage ? `아이 · ${KID_STAGE_LABEL[stage]}` : bandOf(m.age).label;
  const name = memberLabel(m, index);
  const prefs = prefsOf(taste || {}, m.id);
  const prefTxt = prefs.length ? TASTES.filter((t) => prefs.includes(t.v)).map((t) => t.icon).join('') : '';
  const sum = `<button type="button" class="member-sum ${open ? 'is-open' : ''}" data-action="member-open" data-id="${esc(m.id)}" aria-expanded="${open}">
      <span class="member-av">${m.gender === 'f' ? '👩' : '👨'}</span>
      <span class="member-sum-main"><b>${esc(name)}</b><small>${m.age}세 · ${m.gender === 'f' ? '여' : '남'} · ${esc(group)}${prefTxt ? ` · ${prefTxt}` : ''}</small></span>
      <span class="member-w" aria-label="가중치 ${m.weight}">가중치 ${m.weight}</span>
      <span class="member-chev" aria-hidden="true">${open ? '▲' : '▼'}</span>
    </button>`;
  if (!open) return `<div class="member is-closed">${sum}</div>`;
  return `
    <div class="member is-open">
      ${sum}
      <div class="member-edit">
        <div class="member-line">
          <label class="mini grow"><span>이름</span>
            <input type="text" class="input" maxlength="10" value="${esc(m.label || '')}" placeholder="${index === 0 ? '나' : '예: 딸, 아내'}" data-field="label" data-id="${esc(m.id)}"></label>
          <label class="mini age"><span>나이</span>
            <input type="number" class="input" inputmode="numeric" min="0" max="110" value="${m.age}" data-field="age" data-id="${esc(m.id)}"></label>
          <div class="mini"><span>성별</span>
            <div class="toggle" role="group" aria-label="${esc(name)} 성별">
              <button type="button" class="toggle-btn ${m.gender === 'm' ? 'is-on' : ''}" data-action="gender" data-id="${esc(m.id)}" data-v="m" aria-pressed="${m.gender === 'm'}">남</button>
              <button type="button" class="toggle-btn ${m.gender === 'f' ? 'is-on' : ''}" data-action="gender" data-id="${esc(m.id)}" data-v="f" aria-pressed="${m.gender === 'f'}">여</button>
            </div></div>
        </div>
        <div class="mini"><span>가중치 <em>클수록 이 사람 취향을 더 반영</em></span>
          <div class="weights" role="group" aria-label="${esc(name)} 가중치">
            ${[1, 2, 3, 4, 5].map((w) => `<button type="button" class="weight ${m.weight === w ? 'is-on' : ''}" data-action="weight" data-id="${esc(m.id)}" data-v="${w}" aria-pressed="${m.weight === w}">${w}</button>`).join('')}
          </div></div>
        <div class="mini"><span>취향 <em>(선택)</em></span>
          <div class="taste-grid" role="group" aria-label="${esc(name)} 취향">
            ${TASTES.map((t) => { const on = prefs.includes(t.v); return `<button type="button" class="chip ${on ? 'is-on' : ''}" data-action="taste-pref" data-id="${esc(m.id)}" data-v="${t.v}" aria-pressed="${on}">${t.icon} ${t.label}</button>`; }).join('')}
          </div></div>
        ${index > 0 && total > 1 ? `<button type="button" class="link-btn danger member-del" data-action="remove-member" data-id="${esc(m.id)}">${esc(name)} 빼기</button>` : ''}
      </div>
    </div>`;
}

export function renderMy(state) {
  const car = state.profile.car || { fuel: '', eff: null };
  const p = state.profile;

  return `
    <section class="my-card">
    <h2 class="h2">${icon('cal', 20)}언제 가세요?</h2>
    <div class="my-when">
      ${datePill(p.date, { min: todayISO(), field: 'date', label: '가는 날 고르기' })}
      <div class="toggle my-nights" role="group" aria-label="기간">
        ${NIGHT_OPTIONS.map((o) => `<button type="button" class="toggle-btn ${p.nights === o.v ? 'is-on' : ''}" data-action="nights" data-v="${o.v}" aria-pressed="${p.nights === o.v}">${o.label.replace(' 이상', '+')}</button>`).join('')}
      </div>
    </div>
    </section>

    <section class="my-card">
    <h2 class="h2">${icon('pin', 20)}어디서 출발하세요?</h2>
    <div class="my-loc-row">
      <b class="my-loc-now" aria-live="polite">${esc(p.origin.name)}</b>
      <button type="button" class="btn-mini" data-action="use-gps">${icon('target', 16)}현재 위치</button>
    </div>
    <form class="loc-search" data-form="loc-search" role="search">
      <label class="sr-only" for="loc-q">장소나 주소로 찾기</label>
      <input id="loc-q" name="q" type="search" class="input" enterkeyhint="search" autocomplete="off"
        placeholder="장소·주소 검색 (예: 해방촌)" value="${esc(state.ui.locQuery || '')}">
      <button type="submit" class="btn-dark">검색</button>
    </form>
    ${state.ui.locMsg ? `<p class="muted" role="status">${esc(state.ui.locMsg)}</p>` : ''}
    ${state.ui.geoMsg ? `<p class="muted" role="status">${esc(state.ui.geoMsg)}</p>` : ''}
    ${state.ui.locResults?.length ? `
    <ul class="loc-results" aria-label="검색 결과">
      ${state.ui.locResults.map((r, i) => `
      <li><button type="button" class="loc-result" data-action="pick-result" data-v="${i}">
        ${icon('pin', 18)}<span><b>${esc(r.name)}</b><small>${esc(r.addr || '')}</small></span>
      </button></li>`).join('')}
    </ul>` : ''}
    <div class="my-loc-more">
      <label class="jump">
        <span class="sr-only">지역 고르기</span>
        <select class="input sm" data-field="jump">
          <option value="" selected>도시로 고르기</option>
          ${CITIES.map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('')}
        </select>
      </label>
      <button type="button" class="btn-mini ${state.ui.myMap ? 'is-on' : ''}" data-action="my-map" aria-expanded="${Boolean(state.ui.myMap)}">🗺 지도에서 ${state.ui.myMap ? '닫기' : '고르기'}</button>
    </div>
    ${state.ui.myMap ? `<div class="picker">
      <div class="picker-map-wrap">
        <div id="pick-map" class="map picker-map" role="application" aria-label="검색 위치를 고르는 지도"></div>
      </div>
      <p class="picker-label">지도를 누르면 그곳이 검색 위치가 돼요. 지금: <b id="pick-label">${esc(p.origin.name)}</b></p>
    </div>` : ''}
    </section>

    <section class="my-card">
    <h2 class="h2">${icon('users', 20)}누구와 가세요?</h2>
    <p class="muted">같은 성별·연령대가 많이 찾는 곳과 고른 취향이 위로 올라와요. 눌러서 고쳐요.</p>
    <div class="members">${p.members.map((m, i) => memberCard(m, i, p.members.length, state.ui.taste, state.ui.memberOpen === m.id)).join('')}</div>
    ${state.ui.taste && hiddenCount(state.ui.taste) ? `<p class="muted">관심 없음으로 숨긴 곳 ${hiddenCount(state.ui.taste)}곳 <button type="button" class="link-btn" data-action="taste-unhide-all">모두 다시 보기</button></p>` : ''}
    <button type="button" class="btn-add" data-action="add-member">+ 동행 추가</button>

    </section>

    <section class="my-card">
    <h2 class="h2">🎤 내 가수</h2>
    <p class="muted">관심 가수·평가·관심 없음·알림을 여기서 모아 보고, 누르면 가수 화면에서 바꿀 수 있어요. 이 폰에만 저장돼요.</p>
    ${artistManage(state.ui.taste || {})}
    ${state.ui.taste?.rq?.length ? `<p class="muted">최근 검색 ${state.ui.taste.rq.length}개 <button type="button" class="link-btn" data-action="rq-clear">검색 기록 지우기</button></p>` : ''}
    </section>

    <section class="my-card">
    <h2 class="h2">${icon('car', 20)}내 차 연비</h2>
    <p class="muted">골픽 국내 교통비(주유·충전비 + 통행료) 계산에 써요.</p>
    <div class="car-row">
      <div class="toggle car-fuel" role="group" aria-label="연료">
        ${[['gasoline', '휘발유'], ['diesel', '경유'], ['ev', '전기']].map(([v, label]) => `<button type="button" class="toggle-btn ${car.fuel === v ? 'is-on' : ''}" data-action="car-fuel" data-v="${v}" aria-pressed="${car.fuel === v}">${label}</button>`).join('')}
      </div>
      <label class="car-eff">
        <span class="sr-only">연비</span>
        <input type="number" class="input" inputmode="decimal" min="1" max="99" step="0.1" placeholder="연비" value="${car.eff ?? ''}" data-field="car-eff">
        <span class="car-unit">${car.fuel === 'ev' ? 'km/kWh' : 'km/L'}</span>
      </label>
    </div>

    </section>

    ${state.ui.installed ? '' : `
    <div class="my-install">
      <img src="icons/icon-192.png" alt="" width="40" height="40">
      <span><b>홈 화면에 놀픽 아이콘 만들기</b><small>${state.ui.canInstall ? '버튼 한 번이면 돼요.' : '크롬 메뉴(⋮) → "홈 화면에 추가"'}</small></span>
      ${state.ui.canInstall ? '<button type="button" class="btn-mini" data-action="install">설치</button>' : ''}
    </div>`}

    <p class="footnote">설정은 이 폰에만 저장돼요. 회원가입이 없고, 위치는 거리 계산에만 쓰여요.</p>

    <div class="my-qr">
      <img src="icons/install-qr.svg" alt="놀픽 설치 주소 QR 코드" width="168" height="168">
      <p><b>앱 설치 QR</b><small>다른 휴대폰 카메라로 찍으면 놀픽 설치 화면이 열려요.<br>거기서 설치 버튼이나 안내대로 홈 화면에 추가하면 돼요.</small></p>
      <button type="button" class="my-qr-link" data-action="copy-text" data-v="https://holmes871217-hue.github.io/eodigaji/install.html" aria-label="설치 링크 복사"><span>holmes871217-hue.github.io/eodigaji/install.html</span><small>복사</small></button>
    </div>
  `;
}
