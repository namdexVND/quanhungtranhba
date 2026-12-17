// API 1 — VÀO TRẬN
// Game gửi ID token (đăng nhập ở trung tâm). API trả custom token của dự án con,
// đã gắn sẵn tên + tướng lấy từ trung tâm, để người chơi không tự bịa tên.
import { cDb, kAuth, route, who } from './_lib.js';

const HEROES = ['giong', 'dracula', 'honghai', 'thuytinh', 'sontinh', 'tam', 'tien', 'chantinh', 'minotaur'];

export default route(async (body, res) => {
  const user = await who(body.idToken);
  if (!user) return res.status(401).json({ error: 'token không hợp lệ' });

  const d = (await cDb.doc(`users/${user.uid}`).get()).data() || {};
  if (!d.name) return res.status(403).json({ error: 'chưa đặt tên' });

  let saved = {};
  try { saved = JSON.parse(d.data || '{}'); } catch {}
  const hero = HEROES.includes(body.hero) ? body.hero
             : HEROES.includes(saved.hero) ? saved.hero : 'giong';

  const token = await kAuth.createCustomToken(user.uid, { nick: d.name, hero });
  res.json({ token, name: d.name, hero, rank: d.rank || 0, xu: d.xu || 0 });
});
