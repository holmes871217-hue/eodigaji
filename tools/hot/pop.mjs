// 서울시 실시간 인구(서울 실시간 도시데이터 citydata_ppltn) 1시간마다 수집 → app/data/hot-pop.json
// API 는 한 시간에 한 번 값이 바뀐다(PPLTN_TIME 이 정각 단위, tools/hot/data/probe-seoul.json 실측). 그래서 1시간마다 부른다.
// "평소 대비"는 같은 요일·같은 시각의 지난 기록(최대 4주) 가운데 값과 비교한다. 같은 시각 기록이 2주 치 미만이면 비워 둔다(지어내지 않음).
// 기록은 tools/hot/data/pop-history.json (GitHub 자동 실행에서는 캐시에 보관) — 장소별 { "요일-시": [[날짜, 가운데 값], ...] }.
// 키(SEOUL_API_KEY)는 서버(GitHub 비밀 저장소)에만 있고 앱·파일에는 남기지 않는다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SEED, SEOUL_POI } from './areas.mjs';
import { percentileOf } from './score.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const env = { ...process.env };
try { for (const l of readFileSync(`${ROOT}.env`, 'utf8').split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && m[2] && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch {}
const OUT = `${ROOT}app/data/hot-pop.json`;
const HIST = `${ROOT}tools/hot/data/pop-history.json`;
const readJson = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };

export function popIncrease(hist, slot, date, mid) {
  const past = (hist[slot] || []).filter(([d]) => d < date).slice(-4).map(([, v]) => v);
  if (past.length < 2) return null;
  const base = median(past);
  return base > 0 ? Math.round((mid / base) * 100) / 100 : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (!env.SEOUL_API_KEY) { console.log('SEOUL_API_KEY 가 없어 건너뜀(지난 자료 유지)'); process.exit(0); }
  const names = { ...SEOUL_POI };
  for (const a of SEED) if (a.seoul) names[a.seoul] = a.attach || a.id;
  const hist = readJson(HIST, {});
  const prev = readJson(OUT, { poi: {} });
  const poi = {};
  let ok = 0, fail = 0;
  for (const [nm, id] of Object.entries(names)) {
    if (!id) continue;
    try {
      const res = await fetch(`http://openapi.seoul.go.kr:8088/${env.SEOUL_API_KEY}/json/citydata_ppltn/1/5/${encodeURIComponent(nm)}`);
      const j = JSON.parse(await res.text());
      const r = j?.['SeoulRtd.citydata_ppltn']?.[0];
      if (!r) throw new Error(JSON.stringify(j).replace(env.SEOUL_API_KEY, '***').slice(0, 120));
      const min = +r.AREA_PPLTN_MIN, max = +r.AREA_PPLTN_MAX, mid = (min + max) / 2;
      const t = r.PPLTN_TIME; // "2026-12-12 15:00" 한국 시각
      const date = t.slice(0, 10), dt = new Date(`${date}T00:00:00Z`);
      const slot = `${dt.getUTCDay()}-${t.slice(11, 13)}`;
      const h = (hist[id] ||= {});
      const inc = popIncrease(h, slot, date, mid);
      const list = (h[slot] ||= []);
      if (!list.length || list.at(-1)[0] !== date) list.push([date, mid]); else list[list.length - 1] = [date, mid];
      if (list.length > 6) list.splice(0, list.length - 6);
      poi[id] = { n: nm, lvl: r.AREA_CONGEST_LVL, min, max, t, inc, fc: (r.FCST_PPLTN || []).slice(0, 3).map((f) => [f.FCST_TIME.slice(11, 16), f.FCST_CONGEST_LVL]) };
      ok++;
    } catch (e) {
      fail++;
      console.log(`  실패 ${nm}: ${String(e.message).slice(0, 120)}`);
      if (prev.poi?.[id]) poi[id] = { ...prev.poi[id], stale: 1 }; // 실패하면 지난 값을 "오래됨" 표시로 유지
    }
  }
  const pct = percentileOf(Object.values(poi).map((v) => v.inc));
  for (const v of Object.values(poi)) v.pct = typeof v.inc === 'number' ? Math.round(pct(v.inc)) : null;
  writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), calls: ok + fail, ok, fail, poi }));
  mkdirSync(`${ROOT}tools/hot/data`, { recursive: true });
  writeFileSync(HIST, JSON.stringify(hist));
  const withInc = Object.values(poi).filter((v) => typeof v.inc === 'number').length;
  console.log(`서울 실시간 인구: 성공 ${ok} · 실패 ${fail} · 평소 대비 계산된 곳 ${withInc}(같은 요일·시각 기록 2주 치부터)`);
  for (const [id, v] of Object.entries(poi)) console.log(`  ${v.n}(${id}) ${v.lvl} ${v.min}~${v.max}명 ${v.t}${v.inc ? ` 평소 대비 ${v.inc}배` : ''}`);
}
