# 오류 수집 (Sentry) — 2026-12-04

- 목적: 사용자 폰에서 난 오류를 모아 고친다. 오류만 수집(성능 추적·화면 녹화 꺼짐).
- Sentry 조직 `316b601ef4b3`(미국 지역), 프로젝트 `nolpick`(이름 "놀픽", 플랫폼 Browser JavaScript). 화면: https://316b601ef4b3.sentry.io
- 앱 코드: `app/index.html` 머리의 "오류 수집" 블록. 로더 스크립트(`js.sentry-cdn.com/<공개 키>.min.js`)를 `holmes871217-hue.github.io` 에서만 불러온다(localhost 에서는 꺼짐). 공개 키는 비밀이 아니다(브라우저 코드에 들어가도록 만든 값).
- 개인 정보 보호: `sendDefaultPii:false`, 요청 주소의 쿼리·쿠키·헤더·사용자 정보 삭제, fetch/xhr/입력 기록 제외. 가족 구성·위치는 보내지 않는다.
- 소음 제거: ResizeObserver·네트워크 실패·확장 프로그램 오류 등은 무시.
- 확인: Sentry 화면의 Issues, 또는 이 세션의 Sentry 도구(find_issues/search_issues).
- 바꾸려면: 로더 설정(성능 추적·녹화 켜기 등)은 Sentry 프로젝트 설정 → SDK Setup → Loader Script 에서 한다.
