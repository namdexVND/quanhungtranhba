// Luật tính trận + công thức rank. Không đụng Firebase để dễ chỉnh và dễ thử.
export const SIZE = { '1v1': 1, '3v3': 3, '5v5': 5 };

export const CFG = {
  minSec: 20,                  // trận ngắn hơn số giây này thì không tính
  graceSec: 45,                // một bên đã báo, bên kia im thì chờ ngần này giây
  historyMs: 24 * 3600 * 1000, // lịch sử giữ 1 ngày
  // Điểm thắng cơ bản ở hạng Đồng. 1v1 ít nhất, 5v5 nhiều nhất.
  base: { '1v1': 14, '3v3': 22, '5v5': 28 },
  // Vàng [thắng, thua]
  gold: { '1v1': [30, 5], '3v3': [50, 10], '5v5': [70, 15] },
  slowK: 1500,                 // càng lớn thì càng tăng chậm dần ít hơn
  maxPts: 3600,                // mốc Thách Đấu
  // Ghép trận: chênh rank cho phép = range0 + rangePerSec * giây đã chờ
  range0: 150, rangePerSec: 25,
  queueStaleMs: 15000,         // quá lâu không "poll" thì coi như đã thoát
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Điểm rank đổi sau trận (chỉ dùng cho trận xếp hạng).
//  mine: điểm của chính người chơi · myAvg / oppAvg: điểm trung bình hai đội
//  THẮNG: base * 1/(1+mine/slowK)   -> Đồng 100%, Vàng ~68%, Kim Cương ~45%, Thách Đấu ~29%
//  THUA : base * (0.45 + 0.25*t)    -> thua ngày càng đau (t = mine/maxPts)
//  Cả hai nhân thêm hệ số theo độ chênh trình (thắng đội mạnh hơn được nhiều, thua đội yếu hơn mất nhiều).
export function rankDelta(mode, win, mine, myAvg, oppAvg) {
  const base = CFG.base[mode];
  const e = 1 / (1 + 10 ** ((oppAvg - myAvg) / 400));      // xác suất thắng kỳ vọng
  if (win) return Math.max(1, Math.round(base / (1 + mine / CFG.slowK) * clamp(2 * (1 - e), 0.6, 1.5)));
  const t = Math.min(mine / CFG.maxPts, 1);
  return -Math.max(1, Math.round(base * (0.45 + 0.25 * t) * clamp(2 * e, 0.6, 1.5)));
}

const bad = error => ({ state: 'bad', error });

// room = dữ liệu phòng đọc từ dự án con
// -> {state:'wait'} | {state:'void'} | {state:'win', winner:'A'|'B'} | {state:'bad', error}
export function decide(room, now = Date.now()) {
  const players = room.players || {};
  const reps = room.reports || {};
  const ids = Object.keys(players);
  const side = t => ids.filter(i => players[i].team === t);
  const size = SIZE[room.mode];

  if (!size || side('A').length !== size || side('B').length !== size) return bad('phòng chưa đủ người');
  const t0 = Number(room.startedAt);
  if (!t0) return bad('trận chưa bắt đầu');
  if (now - t0 < CFG.minSec * 1000) return bad('trận quá ngắn');

  const got = ids.filter(i => reps[i]);
  const claims = new Set(got.map(i => reps[i].w));
  if (claims.size > 1) return { state: 'void' };        // báo khác nhau -> hủy, không cộng
  if (claims.size === 0) return { state: 'wait' };

  const winner = [...claims][0];
  const silent = ['A', 'B'].filter(t => !side(t).some(i => reps[i]));
  if (silent.length === 0) return { state: 'win', winner }; // hai bên cùng báo giống nhau

  const first = Math.min(...got.map(i => Number(reps[i].t)));
  const allLeft = silent.every(t => side(t).every(i => players[i].left));
  if (allLeft || now - first > CFG.graceSec * 1000) return { state: 'win', winner };
  return { state: 'wait' };
}
