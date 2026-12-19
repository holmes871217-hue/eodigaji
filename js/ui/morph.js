// 같은 상세 창이 열려 있는 동안 화면을 다시 그릴 때, 창을 새로 만들지 않고 바뀐 곳만 고친다.
// → 창 안 스크롤 위치, 펼쳐 둔 <details>, 이미 뜬 사진, 그려 둔 지도(data-keep)가 그대로 남는다.
//   (예전에는 다시 그릴 때마다 창이 새로 만들어져 스크롤이 맨 위로 튀었다)

/** from(지금 화면의 요소)을 to(새로 만든 요소)와 같게 고친다. 둘은 같은 태그여야 한다. */
export function morph(from, to) {
  // 지도처럼 스크립트가 안을 채우는 칸: 표시(data-keep)가 같으면 칸의 속성(지도가 붙인 크기·모양)과 안을 모두 그대로 둔다
  if (from.hasAttribute('data-keep')) return;
  syncAttrs(from, to);
  morphChildren(from, to);
}

function sameNode(a, b) {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return false;
  if (a.nodeType !== 1) return true;
  if (a.id !== b.id) return false;
  // 지도 칸은 표시가 바뀌면 통째로 바꾼다(새로 그리게)
  if (a.hasAttribute('data-keep') || b.hasAttribute('data-keep')) return a.getAttribute('data-keep') === b.getAttribute('data-keep');
  return true;
}

function morphChildren(from, to) {
  const olds = [...from.childNodes];
  const news = [...to.childNodes];
  for (let i = 0; i < news.length; i++) {
    const n = news[i];
    const o = olds[i];
    if (!o) { from.appendChild(n); continue; }
    if (!sameNode(o, n)) { from.replaceChild(n, o); continue; }
    if (o.nodeType === 3 || o.nodeType === 8) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; continue; }
    morph(o, n);
  }
  for (let i = news.length; i < olds.length; i++) olds[i].remove();
}

function syncAttrs(from, to) {
  for (const { name } of [...from.attributes]) {
    // 사용자가 펼친 <details> 는 그대로
    if (name === 'open' && from.nodeName === 'DETAILS') continue;
    if (!to.hasAttribute(name)) from.removeAttribute(name);
  }
  for (const { name, value } of [...to.attributes]) {
    if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  }
  // 입력칸: 지금 쓰고 있는 칸은 건드리지 않는다
  if ((from.nodeName === 'INPUT' || from.nodeName === 'TEXTAREA' || from.nodeName === 'SELECT') && from !== document.activeElement) {
    const v = to.getAttribute('value');
    if (from.type === 'checkbox' || from.type === 'radio') from.checked = to.hasAttribute('checked');
    else if (from.nodeName === 'SELECT') { const sel = to.querySelector('option[selected]'); if (sel) from.value = sel.value; }
    else if (v != null && from.value !== v) from.value = v;
  }
}
