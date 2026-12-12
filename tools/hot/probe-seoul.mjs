// 서울시 실시간 도시데이터(인구) 실제 호출 시험. 장소 이름 후보를 하나씩 불러 되는 이름과 응답 모양을 기록한다.
// 결과: tools/hot/data/probe-seoul.json   (키는 출력하지 않는다)
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const KEY = process.env.SEOUL_API_KEY;
if (!KEY) { console.log('SEOUL_API_KEY 없음'); process.exit(1); }
const NAMES = ['성수카페거리', '해방촌·경리단길', '익선동', '연남동', '가로수길', '압구정로데오거리', '여의도', '광화문·덕수궁', '종로·청계 관광특구',
  '이태원 앤틱가구거리', '한남동', '이태원 관광특구', '이태원역', '을지로3가역', '을지로입구역', '을지로', '문래동', '영등포 타임스퀘어', '망원한강공원', '망원동',
  '북촌한옥마을', '서울숲공원', '서울대공원', '남대문시장', '광장(전통)시장', '인사동', '홍대 관광특구', '명동 관광특구', '강남역', 'POI068'];
const out = { at: new Date().toISOString(), results: {} };
for (const n of NAMES) {
  const url = `http://openapi.seoul.go.kr:8088/${KEY}/json/citydata_ppltn/1/5/${encodeURIComponent(n)}`;
  const t0 = Date.now();
  try {
    const res = await fetch(url);
    const text = await res.text();
    let j = null; try { j = JSON.parse(text); } catch {}
    const row = j?.['SeoulRtd.citydata_ppltn']?.[0];
    out.results[n] = row ? { ok: true, ms: Date.now() - t0, AREA_NM: row.AREA_NM, AREA_CD: row.AREA_CD, LVL: row.AREA_CONGEST_LVL, MIN: row.AREA_PPLTN_MIN, MAX: row.AREA_PPLTN_MAX,
      TIME: row.PPLTN_TIME, FCST_YN: row.FCST_YN, FCST: (row.FCST_PPLTN || []).slice(0, 3), keys: Object.keys(row) }
      : { ok: false, ms: Date.now() - t0, status: res.status, body: text.replace(KEY, '***').slice(0, 300) };
  } catch (e) { out.results[n] = { ok: false, err: String(e.message).slice(0, 200) }; }
  console.log(n, out.results[n].ok ? `OK ${out.results[n].AREA_NM} ${out.results[n].LVL} ${out.results[n].MIN}~${out.results[n].MAX} ${out.results[n].TIME}` : `실패 ${JSON.stringify(out.results[n]).slice(0, 160)}`);
}
mkdirSync(`${ROOT}tools/hot/data`, { recursive: true });
writeFileSync(`${ROOT}tools/hot/data/probe-seoul.json`, JSON.stringify(out, null, 1));
