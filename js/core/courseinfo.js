// 국내 골프장 코스 정보(홀별 파·거리·홀 그림·평균 타수). tools/golf/golfzon-course.mjs 가 골프존 코스 소개에서 모아 data/golf-course.json 에 둔다.
// 상세 창을 처음 열 때 한 번만 받는다. 2026-12-06 운영자 "상세탭에 코스 소개 이미지 넣어줘. 총 전장·평균 타수 네이버처럼"
let data = null;
let loading = null;
let notify = () => {};
export const onCourseInfoChange = (fn) => { notify = fn; };

function load() {
  if (!loading) {
    loading = fetch('data/golf-course.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((j) => { data = j && j.courses ? j : { courses: {} }; notify(); });
  }
}

/** 골프장 id → { info, img, thumb, at } | 'loading' | null(정보 없음) */
export function courseInfoOf(id) {
  if (!data) { load(); return 'loading'; }
  const info = data.courses[id];
  return info ? { info, img: data.img, thumb: data.thumb, at: data.at } : null;
}
