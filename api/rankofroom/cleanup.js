// API 4 — DỌN PHÒNG KHÔNG HOẠT ĐỘNG
// Phòng nào quá IDLE_MS không có dấu hiệu sống thì xóa, KHÔNG cần chờ trận chạy xong.
// "Dấu hiệu sống" = mốc lớn nhất trong: rooms/<id>/seen (người trong phòng ghi mỗi 60 giây),
// startedAt, log cuối, chat cuối. Phòng không có mốc nào (phòng cũ) coi như bỏ hoang.
// Game gọi API này khi mở danh sách phòng / bắt đầu ghép trận (tối đa 1 lần/60 giây cho cả hệ thống).
import { kDb, kToken, route, who } from './_lib.js';

const IDLE_MS = 10 * 60 * 1000;   // 10 phút
const GATE_MS = 60 * 1000;
const MAX_ROOMS = 300;            // mỗi lần quét tối đa ngần này phòng

const num = v => Number(v) || 0;

async function lastAlive(id) {
  const b = kDb.ref(`rooms/${id}`);
  const [seen, started, log, chat] = await Promise.all([
    b.child('seen').get(), b.child('startedAt').get(),
    b.child('log').orderByKey().limitToLast(1).get(),
    b.child('chat').orderByKey().limitToLast(1).get(),
  ]);
  let m = Math.max(num(seen.val()), num(started.val()));
  log.forEach(c => { m = Math.max(m, num(c.val() && c.val().t)); });
  chat.forEach(c => { m = Math.max(m, num(c.val() && c.val().t)); });
  return m;
}

export default route(async (body, res) => {
  const user = await who(body.idToken);
  if (!user) return res.status(401).json({ error: 'token không hợp lệ' });

  const now = Date.now();
  const gate = await kDb.ref('meta/sweepAt').transaction(v => (v && now - v < GATE_MS ? undefined : now));
  if (!gate.committed) return res.json({ ok: true, skipped: true });

  // Chỉ lấy danh sách khóa phòng (shallow) để không tải log nặng của từng phòng.
  const r = await fetch(`${process.env.CHILD_DB_URL}/rooms.json?shallow=true&access_token=${await kToken()}`);
  if (!r.ok) throw new Error('không liệt kê được phòng: ' + r.status);
  const keys = Object.keys((await r.json()) || {}).slice(0, MAX_ROOMS);

  const gone = new Set();
  for (let i = 0; i < keys.length; i += 25) {
    await Promise.all(keys.slice(i, i + 25).map(async id => {
      const t = await lastAlive(id);
      if (now - t > IDLE_MS) { await kDb.ref(`rooms/${id}`).remove(); gone.add(id); }
    }));
  }

  // Dấu "matches/<uid>" trỏ tới phòng đã mất (và đã cũ) thì bỏ. Mục mới (< IDLE_MS) giữ lại để khỏi đụng lúc vừa ghép xong.
  let dropped = 0;
  const alive = new Set(keys.filter(k => !gone.has(k)));
  const ms = (await kDb.ref('matches').get()).val() || {};
  await Promise.all(Object.entries(ms).filter(([, m]) => m && now - num(m.at) > IDLE_MS && !alive.has(m.roomId))
    .map(([uid]) => { dropped++; return kDb.ref(`matches/${uid}`).remove(); }));

  // Người chờ ghép đã thoát mà chưa bị gỡ.
  const q = (await kDb.ref('queue').get()).val() || {};
  for (const [mode, users] of Object.entries(q))
    for (const [uid, v] of Object.entries(users || {}))
      if (now - num(v && v.seen) > 60 * 1000) await kDb.ref(`queue/${mode}/${uid}`).remove();

  res.json({ ok: true, rooms: gone.size, matches: dropped });
});
