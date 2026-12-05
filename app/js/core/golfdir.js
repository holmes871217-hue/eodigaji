// 12개 나라 골프장 예약 정보(tools/golf/build-directory.mjs 가 만듦). 처음 필요할 때 한 번만 받는다.
let data = null;
let loading = null;
let notify = () => {};
export const onDirChange = (fn) => { notify = fn; };

/** 자료 전체. 아직 안 받았으면 받기 시작하고 null(다 받으면 다시 그리기) */
export function golfDir() {
  if (data) return data;
  if (!loading) {
    loading = fetch('data/golf-directory.json')
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((j) => {
        data = j && Array.isArray(j.rows) ? j : { rows: [], countries: {}, stats: {}, sysNames: {}, sources: {}, failed: true };
        const f = data.fields || [];
        data.list = data.rows.map((r) => Object.fromEntries(f.map((k, i) => [k, r[i]])));
        data.byId = new Map(data.list.map((c) => [c.id, c]));
        data.byMt = new Map(data.list.filter((c) => c.mt).map((c) => [c.mt, c])); // 골픽 골프장 카드 id → 예약 정보
        notify();
      });
  }
  return null;
}

/** 나라 보여 주는 순서(기존 6개 → 새 6개) */
export const DIR_ORDER = ['TH', 'PH', 'VN', 'TW', 'JP', 'GU', 'MY', 'ID', 'CN', 'KH', 'LA', 'SG'];

export const GRADE_TEXT = {
  A: '티타임·가격·남은 자리·예약 링크 자동',
  B: '가격·예약 링크(티타임은 자동 아님)',
  C: '온라인 예약 화면 링크만',
  D: '홈페이지·전화만(문의 필요)',
  E: '위치만 확인',
};

// 예약 문의 문구: 영어 + 현지어. 시간은 24시간제. 현지어를 확신하지 못하는 나라(캄보디아·라오스)는 영어만.
const T = {
  en: (d, n, t) => `Hello, I would like to book a tee time.\n- Date: ${d}\n- Players: ${n}\n- Preferred tee time: around ${t} (24-hour)\n- Holes: 18\nCould you please let me know the green fee per person, whether caddie and cart fees are included, availability, and how to pay and cancel?\nName: \nThank you.`,
  th: (d, n, t) => `สวัสดีครับ/ค่ะ ต้องการจองเวลาออกรอบ (Tee time)\n- วันที่: ${d}\n- จำนวนผู้เล่น: ${n} ท่าน\n- เวลาที่ต้องการ: ประมาณ ${t} น.\n- 18 หลุม\nรบกวนแจ้งราคากรีนฟีต่อท่าน รวมค่าแคดดี้และรถกอล์ฟหรือไม่ เวลาที่ว่าง และวิธีชำระเงิน/ยกเลิก\nชื่อผู้จอง: \nขอบคุณครับ/ค่ะ`,
  ja: (d, n, t) => `お世話になります。ゴルフの予約についてお問い合わせいたします。\n・プレー日：${d}\n・人数：${n}名\n・希望スタート時間：${t}頃\n・18ホール\n1名あたりの料金（カート・キャディの有無）、空き状況、お支払い方法とキャンセル規定を教えていただけますでしょうか。\n予約者名：\nよろしくお願いいたします。`,
  vi: (d, n, t) => `Xin chào, tôi muốn đặt giờ chơi golf (tee time).\n- Ngày: ${d}\n- Số người chơi: ${n}\n- Giờ mong muốn: khoảng ${t}\n- 18 hố\nVui lòng cho tôi biết phí sân mỗi người, đã bao gồm phí caddie và xe điện chưa, còn chỗ không, cách thanh toán và chính sách hủy.\nTên người đặt: \nXin cảm ơn.`,
  zh: (d, n, t) => `您好，我想预订开球时间。\n- 日期：${d}\n- 人数：${n}人\n- 希望开球时间：${t}左右\n- 18洞\n请告知每人果岭费、是否包含球童费和球车费、是否有空位，以及付款方式和取消规定。\n预订人姓名：\n谢谢！`,
  tw: (d, n, t) => `您好，我想預約開球時間。\n- 日期：${d}\n- 人數：${n}人\n- 希望開球時間：${t}左右\n- 18洞\n請告知每人果嶺費、是否包含桿弟費和球車費、是否有空位，以及付款方式和取消規定。\n預約人姓名：\n謝謝！`,
  id: (d, n, t) => `Halo, saya ingin memesan tee time.\n- Tanggal: ${d}\n- Jumlah pemain: ${n} orang\n- Waktu yang diinginkan: sekitar pukul ${t}\n- 18 hole\nMohon informasikan green fee per orang, apakah sudah termasuk caddie dan buggy, ketersediaan, serta cara pembayaran dan pembatalan.\nNama pemesan: \nTerima kasih.`,
  ms: (d, n, t) => `Helo, saya ingin menempah tee time.\n- Tarikh: ${d}\n- Bilangan pemain: ${n} orang\n- Masa pilihan: sekitar jam ${t}\n- 18 lubang\nMohon maklumkan harga green fee seorang, sama ada termasuk kedi dan buggy, kekosongan, serta cara pembayaran dan pembatalan.\nNama: \nTerima kasih.`,
};
const LOCAL = { TH: ['th', '태국어'], JP: ['ja', '일본어'], VN: ['vi', '베트남어'], CN: ['zh', '중국어(간체)'], TW: ['tw', '중국어(번체)'], ID: ['id', '인도네시아어'], MY: ['ms', '말레이어'] };

/** 문의 문구 목록 [[언어 이름, 글]] */
export function inquiryTexts(cc, iso, n, time) {
  const d = new Date(`${iso}T00:00:00Z`);
  const dEn = `${iso} (${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]})`;
  const out = [['영어', T.en(dEn, n, time)]];
  const l = LOCAL[cc];
  if (l) out.push([l[1], T[l[0]](iso, n, time)]);
  return out;
}

/** 구글 지도 링크(이름 + 좌표) */
export const mapUrl = (c) => `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`;
