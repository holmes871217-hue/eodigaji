// 해외 골프장 공식 예약 시스템 티타임(tools/golf/teetimes.mjs 가 매일 모음). 처음 필요할 때 한 번만 받는다.
let data = null;
let loading = null;
let notify = () => {};
export const onTeeTimesChange = (fn) => { notify = fn; };

/** 골프장 id 의 티타임 자료. 아직 안 받았으면 받기 시작하고 null(다 받으면 다시 그리기) */
export function teeTimesOf(id) {
  if (data) return data.courses?.[id] || null;
  if (!loading) {
    loading = fetch('data/golf-teetimes.json')
      .then((r) => (r.ok ? r.json() : { courses: {} }))
      .catch(() => ({ courses: {} }))
      .then((j) => { data = j; notify(); });
  }
  return null;
}
/** 한 칸 [시각, 남은 자리, 관광객 가격, 거주자 가격, 최소 인원, 캐디 포함] → 읽기 쉬운 모양 */
export const slotOf = (a) => ({ t: a[0], left: a[1], visitor: a[2], local: a[3], min: a[4], caddieIn: Boolean(a[5]), course: a[6] || '' });
