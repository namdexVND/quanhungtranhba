// API 3 — GHÉP TRẬN XẾP HẠNG (chỉ trận này mới cộng rank)
// action: 'join' (vào hàng chờ) | 'poll' (hỏi kết quả, 2 giây/lần) | 'cancel'
// Phòng xếp hạng do MÁY CHỦ tạo (ranked:true); người chơi không tự tạo được.
import { cDb, kDb, TS, route, who } from './_lib.js';
import { CFG, SIZE } from './_match.js';

const HEROES = ['giong', 'dracula', 'honghai', 'thuytinh', 'sontinh', 'tam', 'tien', 'chantinh', 'minotaur'];
const SNAKE = 'ABBAABBAAB'; // chia đội kiểu rắn: người mạnh nhất không dồn về một bên

async function tryMatch(mode, uid) {
  const need = SIZE[mode] * 2, now = Date.now();
  let picked = null;
  const r = await kDb.ref(`queue/${mode}`).transaction(q => {
    picked = null;
    if (!q) return q;
    for (const k of Object.keys(q)) if (now - q[k].seen > CFG.queueStaleMs) delete q[k];
    const me = q[uid];
    if (!me) return q;
    const range = CFG.range0 + ((now - me.at) / 1000) * CFG.rangePerSec;
    const near = Object.entries(q).map(([id, v]) => ({ id, ...v }))
      .filter(v => Math.abs(v.rank - me.rank) <= range)
      .sort((a, b) => Math.abs(a.rank - me.rank) - Math.abs(b.rank - me.rank));
    if (near.length < need) return q;
    picked = near.slice(0, need);
    for (const p of picked) delete q[p.id];
    return Object.keys(q).length ? q : null;
  });
  if (!r.committed || !picked) return;

  picked.sort((a, b) => b.rank - a.rank);
  const players = {};
  picked.forEach((p, i) => { players[p.id] = { name: p.name, hero: p.hero, team: SNAKE[i] }; });
  const id = kDb.ref('rooms').push().key;
  const up = { [`rooms/${id}`]: { host: picked[0].id, mode, ranked: true, status: 'play', name: 'Xếp hạng', startedAt: TS, seen: TS, players } };
  for (const p of picked) up[`matches/${p.id}`] = { roomId: id, at: TS };
  await kDb.ref().update(up);
}

export default route(async (body, res) => {
  const user = await who(body.idToken);
  if (!user) return res.status(401).json({ error: 'token không hợp lệ' });
  const uid = user.uid, act = String(body.action || 'poll'), mode = String(body.mode || '');
  const modes = Object.keys(SIZE);

  if (act === 'cancel') {
    await Promise.all(modes.map(m => kDb.ref(`queue/${m}/${uid}`).remove()));
    return res.json({ ok: true });
  }
  if (!SIZE[mode]) return res.status(400).json({ error: 'kiểu trận sai' });

  if (act === 'join') {
    const d = (await cDb.doc(`users/${uid}`).get()).data() || {};
    if (!d.name) return res.status(403).json({ error: 'chưa đặt tên' });
    let saved = {};
    try { saved = JSON.parse(d.data || '{}'); } catch {}
    const hero = HEROES.includes(body.hero) ? body.hero : HEROES.includes(saved.hero) ? saved.hero : 'giong';
    await kDb.ref(`matches/${uid}`).remove();
    await Promise.all(modes.map(m => kDb.ref(`queue/${m}/${uid}`).remove()));
    const t = Date.now();
    await kDb.ref(`queue/${mode}/${uid}`).set({ name: d.name, hero, rank: d.rank || 0, at: t, seen: t });
  } else {
    const e = kDb.ref(`queue/${mode}/${uid}/seen`);
    if ((await kDb.ref(`queue/${mode}/${uid}`).get()).exists()) await e.set(Date.now());
  }

  await tryMatch(mode, uid);
  const m = (await kDb.ref(`matches/${uid}`).get()).val();
  if (m?.roomId) return res.json({ matched: true, roomId: m.roomId });
  res.json({ wait: true });
});
