// 행사 탭 "콘서트": 가수 검색 · 관심 가수 새 소식 · 관심 가수 다가오는 공연 · 추천 공연 · 최근 검색 / 가수 상세 창.
// 개인화 원칙(2026-12-12 지시서): 검색·조회 횟수는 순위에 쓰지 않는다. 관심(좋아요)·좋은 평가만 위로, 관심 없음은 뺀다.
import { esc } from './util.js';
import { canonName, matchShow, castList, groupRuns, patternOf } from '../core/concert.js';
import { artistBoost, artistOf, likedArtists, alertArtists, hiddenArtists, ratedArtists } from '../core/taste.js';
import { pastShows, liveArtist, artistShows, artistNews, NEWS_LABEL } from '../core/concertdata.js';
import { todayISO, diffDays } from '../core/dates.js';
import { formatMin } from '../core/geo.js';

const matchE = (name, e) => matchShow(name, { t: e.title, cast: e.cast });

/** 일반 추천 점수(0~55): 가까움·곧 열림·예매처 정보. 유명도 자료는 쓰지 않으며, 관심 가수 보정(100)보다 항상 작다 */
function baseScore(e, today) {
  const near = 30 * (1 - Math.min(1, (e.min || 0) / 240));
  const d = diffDays(today, e.start);
  const soon = 20 * (d <= 30 ? 1 : d <= 90 ? 0.6 : 0.3);
  return near + soon + (e.links?.length ? 5 : 0);
}

/** 추천 공연 순서: 관심 없음 가수 공연은 빼고, 관심·평가 보정을 더해 정렬 */
export function rankConcerts(list, taste, today) {
  return list.map((e) => {
    const a = artistBoost(taste, { t: e.title, cast: e.cast }, matchShow);
    return { e, hide: a.hide, who: a.who, score: baseScore(e, today) + a.boost };
  }).filter((r) => !r.hide).sort((x, y) => y.score - x.score || (x.e.start < y.e.start ? -1 : 1));
}

const fmtD = (s) => (s ? `${Number(s.slice(5, 7))}.${Number(s.slice(8, 10))}` : '');
const range = (a, b) => (b && b !== a ? `${a.slice(0, 4)}.${fmtD(a)}~${fmtD(b)}` : `${a.slice(0, 4)}.${fmtD(a)}`);

export function renderConcerts(state, c, { card, head }) {
  const { ui } = state;
  const t = ui.taste || {};
  const today = todayISO();
  const all = c.concertsAll || [];
  const liked = likedArtists(t);
  const watch = [...new Set([...liked, ...alertArtists(t)])];
  const news = artistNews(watch, all, today);
  const likedUp = liked.length ? all.filter((e) => liked.some((n) => matchE(n, e))).sort((a, b) => (a.start < b.start ? -1 : 1)) : [];
  const within = (e) => e.min <= ui.maxMin;
  const ranked = rankConcerts(all.filter(within), t, today);
  const max = ui.ccMax || 20;
  const rq = t.rq || [];
  const hid = hiddenArtists(t).length;
  const artistChip = (n) => `<button type="button" class="chip" data-action="open-artist" data-v="${esc(n)}">${esc(n)}</button>`;

  return `
    ${head}
    <form class="loc-search mt cc-search" data-form="cc-search" role="search">
      <label class="sr-only" for="cc-q">가수 이름으로 공연 찾기</label>
      <input id="cc-q" name="q" type="search" class="input" enterkeyhint="search" autocomplete="off" placeholder="가수·밴드 이름 (예: 최유리, IU)" value="">
      <button type="submit" class="btn-dark">검색</button>
    </form>
    <p class="muted cc-note">유명하지 않은 가수도 찾을 수 있어요. 공연예술통합전산망(KOPIS)에 올라온 공연과 최신 뉴스를 함께 보여 줘요.</p>

    <h2 class="h2 mt">관심 가수 새 소식 <span class="count">${news.length}</span></h2>
    ${!watch.length
      ? '<div class="empty"><b>아직 관심 가수가 없어요.</b><span>가수를 검색해 ♥ 관심 가수로 등록하면 새 공연·일정 변경을 여기서 알려 드려요.</span></div>'
      : news.length
        ? `<ul class="cc-news">${news.slice(0, 10).map((n) => `<li><button type="button" class="cc-news-row" data-action="open-event" data-id="${esc(n.e.id)}"><span class="badge ${n.kind === 'new' ? 'badge-live' : 'badge-dday'}">${esc(NEWS_LABEL[n.kind])}</span><b>${esc(n.e.title)}</b><small>${esc(n.who.join('·'))} · ${esc(range(n.e.start, n.e.end))} · ${esc(n.e.region)}${n.kind === 'new' && n.e.first ? ` · ${esc(fmtD(n.e.first))} 등록` : ''}</small></button></li>`).join('')}</ul>`
        : '<p class="muted">최근 14일 동안 관심 가수의 새 공연·일정 변경이 없어요.</p>'}
    ${watch.length ? `<p class="muted">예매 오픈 날짜는 KOPIS 에 없어서 알려 드리지 못해요. 가수 상세의 최신 뉴스에서 확인해 주세요.</p>` : ''}

    ${liked.length ? `<h2 class="h2 mt">관심 가수 다가오는 공연 <span class="count">${likedUp.length}</span></h2>
    <div class="chips chips-wrap cc-artists" role="group" aria-label="관심 가수">${liked.map(artistChip).join('')}</div>
    ${likedUp.length ? `<ol class="list">${likedUp.slice(0, 20).map(card).join('')}</ol>` : '<p class="muted">관심 가수의 예정 공연이 아직 KOPIS 에 없어요. 없다는 뜻은 아니니 가수 상세에서 최신 뉴스도 확인해 보세요.</p>'}` : ''}

    <h2 class="h2 mt">추천 공연 <span class="count">${ranked.length}</span></h2>
    <p class="muted">${liked.length || ratedArtists(t).length ? '관심 가수·좋게 평가한 가수의 공연을 먼저 보여 줘요. 그다음은 가깝고 곧 열리는 순이에요.' : '가깝고 곧 열리는 공연부터 보여 줘요. 가수를 ♥ 하면 그 가수 공연이 먼저 나와요.'}${hid ? ` 관심 없음 가수 ${hid}명의 공연은 뺐어요.` : ''}</p>
    ${ranked.length
      ? `<ol class="list">${ranked.slice(0, max).map((r) => card(r.e)).join('')}</ol>
         ${ranked.length > max ? '<button type="button" class="btn-secondary wide" data-action="cc-more">더 보기</button>' : ''}`
      : `<div class="empty"><b>${all.length ? '이 거리 안에는 공연이 없어요.' : '공연 자료를 아직 받지 못했어요.'}</b><span>${all.length ? '위에서 이동시간을 늘려 보세요.' : '잠시 뒤 다시 열어 주세요.'}</span></div>`}

    <h2 class="h2 mt">최근 검색</h2>
    ${rq.length
      ? `<div class="chips chips-wrap cc-recent">${rq.map((q) => `<span class="cc-rq">${artistChip(q)}<button type="button" class="cc-rq-x" data-action="rq-del" data-v="${esc(q)}" aria-label="${esc(q)} 검색 기록 지우기">×</button></span>`).join('')}</div>
         <button type="button" class="btn-link" data-action="rq-clear">검색 기록 모두 지우기</button>`
      : '<p class="muted">최근 검색한 가수가 없어요. 검색 기록은 이 폰에만 저장되고 추천 순위에는 쓰지 않아요.</p>'}
    <p class="sample-note">공연 정보: KOPIS(공연예술통합전산망) 대중음악 공연${c.concertAt ? `, ${esc(c.concertAt.slice(5, 10).replace('-', '/'))} 갱신` : ''}. 회차·가격·예매는 예매처에서 꼭 확인해 주세요. 관심·평가·검색 기록은 이 폰에만 저장돼요.</p>`;
}

/** 공연 카드에 더할 콘서트 줄(출연진·공연 시간·상태·새 공연 표시) */
export function concertCardExtra(e) {
  const today = todayISO();
  const isNew = e.first && diffDays(e.first, today) <= 7;
  const cast = castList(e.cast).slice(0, 4).join(', ');
  return `${cast ? `<span class="card-meta cc-cast">출연 ${esc(cast)}${castList(e.cast).length > 4 ? ' 외' : ''}</span>` : ''}
    ${isNew || e.chg || e.gone ? `<span class="card-meta">${isNew ? '<em class="cc-flag">새로 올라옴</em>' : ''}${e.chg ? '<em class="cc-flag is-warn">일정 변경</em>' : ''}${e.gone ? '<em class="cc-flag is-warn">목록에서 빠짐·확인 필요</em>' : ''}</span>` : ''}`;
}

/** 공연 상세 창에 더할 내용: 출연진(누르면 가수 상세)·시간·가격·예매처 */
export function concertSheetExtra(e) {
  const cast = castList(e.cast);
  return `<ul class="golf-info run-info">
      ${e.st ? `<li><b>상태</b> <span>${esc(e.st)}</span></li>` : ''}
      ${e.time ? `<li><b>시간</b> <span>${esc(e.time)}</span></li>` : '<li><b>시간</b> <span class="muted">KOPIS 에 시간 정보가 없어요</span></li>'}
      <li><b>장소</b> <span>${esc(e.venue || e.region)}${e.geo === 'region' ? ' <small class="muted">(공연장 좌표를 못 찾아 지역 기준으로 거리 계산)</small>' : ''}</span></li>
      ${e.addr ? `<li><b>주소</b> <button type="button" class="golf-copy" data-action="copy-text" data-v="${esc(e.addr)}" aria-label="주소 복사">${esc(e.addr)} <small>복사</small></button></li>` : ''}
      ${e.fee ? '' : '<li><b>가격</b> <span class="muted">KOPIS 에 가격 정보가 없어요</span></li>'}
    </ul>
    ${cast.length ? `<h3 class="golf-sub">출연 <small class="muted">누르면 가수별 공연</small></h3><div class="chips chips-wrap">${cast.slice(0, 12).map((n) => `<button type="button" class="chip" data-action="open-artist" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : '<p class="muted">KOPIS 에 출연진 정보가 없어요.</p>'}
    <h3 class="golf-sub">예매처</h3>
    ${e.links?.length ? `<ul class="cc-links">${e.links.map((l) => `<li><a href="${esc(l.u)}" target="_blank" rel="noopener noreferrer">${esc(l.n || '예매처')} 열기</a></li>`).join('')}</ul><p class="muted">KOPIS 에 등록된 공식 예매처예요. 예매 가능 여부·잔여석은 예매처에서 확인해 주세요.</p>` : '<p class="muted">KOPIS 에 예매처가 등록되지 않았어요. 아래 "공연 정보 보기"에서 확인해 주세요.</p>'}`;
}

const stars = (name, r) => [1, 2, 3, 4, 5].map((n) => `<button type="button" class="cc-star ${r >= n ? 'is-on' : ''}" data-action="ar-rate" data-v="${esc(name)}" data-n="${r === n ? 0 : n}" aria-label="${n}점${r === n ? ' (다시 누르면 지움)' : ''}" aria-pressed="${r >= n}">★</button>`).join('');

/** 가수 상세 창 */
export function artistSheet(state, c, rawName) {
  const name = canonName(rawName);
  const t = state.ui.taste || {};
  const me = artistOf(t, name);
  const today = todayISO();
  pastShows(); // 지난 공연 자료 받기 시작(한 번)
  liveArtist(name); // 서울 서버 실시간 검색(한 번)
  const r = artistShows(name, c.concertsAll || [], today);
  const pastAll = pastShows();
  const pat = patternOf(r.pastList.filter((s) => s.from >= '2023-01-01'), today, 3, name);
  const runsPast = groupRuns(r.pastList);
  const byYear = {};
  for (const run of runsPast) (byYear[run.from.slice(0, 4)] ||= []).push(run);
  const years = Object.keys(byYear).sort().reverse();
  const loading = pastAll === null || r.liveState === 'wait';
  const nothing = !r.upcoming.length && !r.liveUp.length && !r.pastList.length;
  const showRow = (s) => `<li><span class="cc-d">${esc(range(s.from, s.to))}</span> <b>${esc(s.t)}</b> <small>${esc([s.area, s.v].filter(Boolean).join(' '))}</small></li>`;
  const runRow = (run) => `<li><span class="cc-d">${esc(range(run.from, run.to))}</span> <b>${esc(run.title)}</b>${run.shows.length > 1 ? ` <small>· ${run.shows.length}회차(투어·앵콜 묶음)</small>` : ''} <small>${esc([...new Set(run.shows.map((s) => s.area).filter(Boolean))].join('·'))}</small></li>`;
  const card = (e) => `<li><button type="button" class="cc-up" data-action="open-event" data-id="${esc(e.id)}">${e.photo ? `<img src="${esc(e.photo)}" alt="${esc(e.title)} 포스터" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span><b>${esc(e.title)}</b><small>${esc(range(e.start, e.end))} · ${esc(e.region)}${Number.isFinite(e.min) ? ` · 약 ${formatMin(e.min)}` : ''}</small>${e.fee ? `<small>${esc(e.fee)}</small>` : ''}</span></button></li>`;

  return `
    <div class="sheet-head"><div>
      <h2 class="sheet-title" id="sheet-title">${esc(name)}<span class="badge badge-type">가수</span></h2>
      <p class="card-meta">${name !== String(rawName).trim() ? `"${esc(rawName)}" → ${esc(name)} · ` : ''}KOPIS 공연 · 최신 뉴스</p>
    </div></div>
    <div class="cc-me" role="group" aria-label="이 가수에 대한 나의 설정">
      <button type="button" class="chip ${me.l ? 'is-on' : ''}" data-action="ar-like" data-v="${esc(name)}" aria-pressed="${!!me.l}">${me.l ? '♥ 관심 가수' : '♡ 관심 가수 등록'}</button>
      <button type="button" class="chip ${me.n ? 'is-on' : ''}" data-action="ar-alert" data-v="${esc(name)}" aria-pressed="${!!me.n}">${me.n ? '🔔 알림 받는 중' : '🔕 알림 받기'}</button>
      <button type="button" class="chip ${me.x ? 'is-on' : ''}" data-action="ar-hide" data-v="${esc(name)}" aria-pressed="${!!me.x}">${me.x ? '관심 없음(추천에서 뺌)' : '관심 없음'}</button>
    </div>
    <div class="cc-rate"><span>평가</span>${stars(name, me.r || 0)}<small class="muted">${me.r ? `${me.r}점` : '아직 안 함'}</small></div>
    <p class="muted">♥ 관심 가수와 4~5점 평가는 추천 공연에서 이 가수를 먼저 보여 줘요. 알림은 ♥ 와 따로 켜고 끌 수 있어요. 검색·조회만으로는 순위가 바뀌지 않아요.</p>

    <h3 class="golf-sub">다가오는 공연 <span class="count">${r.upcoming.length + r.liveUp.length}</span></h3>
    ${r.upcoming.length ? `<ul class="cc-ups">${r.upcoming.sort((a, b) => (a.start < b.start ? -1 : 1)).map(card).join('')}</ul>` : ''}
    ${r.liveUp.length ? `<ul class="cc-past">${r.liveUp.map(showRow).join('')}</ul><p class="muted">위 공연은 방금 KOPIS 에서 찾은 결과예요(앱 자료에는 내일 반영).</p>` : ''}
    ${!r.upcoming.length && !r.liveUp.length ? `<p class="muted">${loading ? '찾는 중…' : 'KOPIS 에 등록된 예정 공연을 찾지 못했어요. 공연이 없다는 뜻은 아니에요(KOPIS 에 늦게 올라오거나 올라오지 않는 공연도 있어요). 아래 최신 뉴스와 공식 채널을 확인해 주세요.'}</p>` : ''}

    <h3 class="golf-sub">개최 시기 분석 <small class="muted">최근 3년, 투어 회차는 하나로 셈</small></h3>
    ${pastAll === null ? '<p class="muted">지난 공연 자료를 받는 중…</p>' : pat.ok ? `<ul class="golf-info">
      ${pat.months.length ? `<li><b>자주 연 달</b> <span>${pat.months.slice(0, 3).map((m) => `${m.m}월(${m.years.join('·')}년)`).join(', ')}</span></li>` : ''}
      ${pat.endOfYear.length >= 2 ? `<li><b>연말 공연</b> <span>${pat.endOfYear.join('·')}년 연말에 공연했어요</span></li>` : ''}
      ${pat.gapDays ? `<li><b>단독 공연 간격</b> <span>보통 약 ${Math.round(pat.gapDays / 30)}개월</span></li>` : ''}
    </ul><p class="muted">지난 기록의 흐름일 뿐, 앞으로의 공연이 정해졌다는 뜻이 아니에요.</p>` : `<p class="muted">분석 불가: ${esc(pat.note)}.</p>`}

    <h3 class="golf-sub">지난 공연 <span class="count">${runsPast.length}</span> <small class="muted">${r.pastList.length}건</small></h3>
    ${years.length ? years.map((y) => `<h4 class="cc-year">${y}년 <small>${byYear[y].length}</small></h4><ul class="cc-past">${byYear[y].map(runRow).join('')}</ul>`).join('') : `<p class="muted">${loading ? '찾는 중…' : 'KOPIS 에서 2023년 이후 지난 대중음악 공연을 찾지 못했어요.'}</p>`}
    ${r.other.length ? `<details class="cc-other"><summary>다른 장르 공연 ${r.other.length}건 (동명이인일 수 있음)</summary><ul class="cc-past">${r.other.slice(0, 30).map((s) => `<li><span class="cc-d">${esc(range(s.from, s.to))}</span> <b>${esc(s.t)}</b> <small>${esc(s.g || '')} · ${esc(s.area || '')}</small></li>`).join('')}</ul></details>` : ''}

    <h3 class="golf-sub">최신 뉴스 <small class="muted">네이버 뉴스 검색</small></h3>
    ${r.liveState === 'wait' ? '<p class="muted">찾는 중…</p>'
      : r.news.length ? `<ul class="cc-newslist">${r.news.map((n) => `<li><a href="${esc(n.u)}" target="_blank" rel="noopener noreferrer"><b>${esc(n.t)}</b><small>${esc(n.at)}</small></a></li>`).join('')}</ul><p class="muted">뉴스 제목과 링크만 보여 줘요. 이름이 같은 다른 사람 기사가 섞일 수 있어요.</p>`
      : `<p class="muted">${r.liveState === 'fail' ? '뉴스 검색 창구에 연결하지 못했어요.' : r.liveSrc?.news && r.liveSrc.news !== 'ok' ? '뉴스를 받지 못했어요.' : '이 이름이 들어간 공연 뉴스를 찾지 못했어요.'}</p>`}

    <h3 class="golf-sub">공식 채널·더 찾아보기</h3>
    <ul class="cc-links">
      <li><a href="https://search.naver.com/search.naver?query=${encodeURIComponent(`${name} 콘서트`)}" target="_blank" rel="noopener noreferrer">네이버에서 "${esc(name)} 콘서트" 검색</a></li>
      <li><a href="https://www.youtube.com/results?search_query=${encodeURIComponent(name)}" target="_blank" rel="noopener noreferrer">유튜브에서 ${esc(name)} 찾기</a></li>
    </ul>
    ${nothing && !loading ? '<p class="muted">작은 클럽·인디 공연은 KOPIS 에 안 올라오는 경우가 많아요. 가수의 공식 SNS·유튜브 공지가 가장 정확해요.</p>' : ''}
    <p class="sample-note">공연: KOPIS(공연예술통합전산망) · 뉴스: 네이버 뉴스 검색. 가수 이름이 제목이나 출연진에 그대로 있는 공연만 모았어요.</p>`;
}

/** 마이 탭: 가수 설정 모아 보기(관심·평가·관심 없음·알림을 한 곳에서 관리) */
export function artistManage(t) {
  const rows = Object.entries(t.ar || {}).sort((a, b) => (b[1].t || 0) - (a[1].t || 0));
  if (!rows.length) return '<p class="muted">아직 등록한 가수가 없어요. 행사 탭 → 콘서트에서 가수를 검색해 보세요.</p>';
  return `<ul class="cc-manage">${rows.map(([n, r]) => `<li><button type="button" class="btn-link" data-action="open-artist" data-v="${esc(n)}">${esc(n)}</button> <small>${[r.l && '♥ 관심', r.r && `${r.r}점`, r.n && '🔔 알림', r.x && '관심 없음'].filter(Boolean).join(' · ')}</small></li>`).join('')}</ul>`;
}
