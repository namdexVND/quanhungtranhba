// API 2 — HẾT TRẬN
// Game gửi ID token + mã phòng. API tự đọc phòng ở dự án con, kiểm tra, rồi ghi
// rank / vàng / lịch sử vào trung tâm. Gọi lại nhiều lần cũng chỉ tính một lần.
// Phòng tự tạo (ranked:false) KHÔNG đổi rank. Chỉ phòng do queue.js tạo mới cộng/trừ rank.
import { cDb, kDb, FieldValue, Timestamp, route, who } from './_lib.js';
import { CFG, decide, rankDelta } from './_match.js';

const answer = async (uid, roomId, res) => {
  const h = await cDb.doc(`users/${uid}/history/${roomId}`).get();
  if (!h.exists) return res.status(404).json({ error: 'không có phòng' });
  const u = (await cDb.doc(`users/${uid}`).get()).data() || {};
  const r = h.data();
  res.json({ done: true, win: r.win, dr: r.dr, gold: r.gold, ranked: r.ranked, rank: u.rank || 0, xu: u.xu || 0 });
};

export default route(async (body, res) => {
  const user = await who(body.idToken);
  if (!user) return res.status(401).json({ error: 'token không hợp lệ' });
  const uid = user.uid;

  const roomId = String(body.roomId || '');
  if (!/^[A-Za-z0-9_-]{4,20}$/.test(roomId)) return res.status(400).json({ error: 'mã phòng sai' });

  const roomRef = kDb.ref(`rooms/${roomId}`);
  const room = (await roomRef.get()).val();
  if (!room) return answer(uid, roomId, res);          // phòng đã tính xong và bị xóa
  if (!room.players?.[uid]) return res.status(403).json({ error: 'bạn không ở trong phòng' });

  const d = decide(room);
  if (d.state === 'bad') return res.status(400).json({ error: d.error });
  if (d.state === 'wait') return res.status(202).json({ wait: true });

  const players = room.players;
  const ids = Object.keys(players);

  // Chỉ tính rank khi phòng do máy chủ ghép (có dấu vết matches/<uid>.roomId của mọi người).
  let ranked = room.ranked === true;
  if (ranked) {
    const ms = await Promise.all(ids.map(i => kDb.ref(`matches/${i}/roomId`).get()));
    ranked = ms.every(s => s.val() === roomId);
  }
  const settled = cDb.doc(`settled/${roomId}_${room.startedAt}`);   // khóa chống cộng hai lần

  await cDb.runTransaction(async tx => {
    if ((await tx.get(settled)).exists) return;
    const refs = ids.map(i => cDb.doc(`users/${i}`));
    const snaps = await tx.getAll(...refs);
    const pts = ids.map((_, k) => (snaps[k].data() || {}).rank || 0);
    const avg = t => {
      const v = ids.map((i, k) => (players[i].team === t ? pts[k] : null)).filter(x => x !== null);
      return v.reduce((a, b) => a + b, 0) / v.length;
    };
    const avgs = { A: avg('A'), B: avg('B') };
    const expireAt = Timestamp.fromMillis(Date.now() + CFG.historyMs);   // TTL xóa sau 1 ngày

    ids.forEach((i, k) => {
      const u = snaps[k].data() || {};
      const team = players[i].team, opp = team === 'A' ? 'B' : 'A';
      const win = d.state === 'win' ? team === d.winner : null;
      let dr0 = 0, gold = 0;
      if (ranked && win !== null) {
        dr0 = rankDelta(room.mode, win, pts[k], avgs[team], avgs[opp]);
        gold = CFG.gold[room.mode][win ? 0 : 1];
      }
      const rank = Math.max(0, pts[k] + dr0);
      const dr = rank - pts[k];
      if (dr || gold) tx.set(refs[k], { rank, xu: (u.xu || 0) + gold }, { merge: true });
      tx.set(cDb.doc(`users/${i}/history/${roomId}`), {
        t: Date.now(), expireAt, mode: room.mode, ranked,
        win, dr, gold, team, hero: players[i].hero,
        vs: ids.filter(j => players[j].team !== team).map(j => players[j].name),
      });
    });
    tx.set(settled, { room: roomId, winner: d.winner || 'void', ranked, at: FieldValue.serverTimestamp() });
  });

  await roomRef.remove().catch(() => {});
  return answer(uid, roomId, res);
});
