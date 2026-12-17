import admin from 'firebase-admin';

// Env trên Vercel:
//  CENTRAL_SA  = JSON service account của dự án trung tâm (quanhungtranhba)
//  CHILD_SA    = JSON service account của dự án con (quanhungtranhba1)
//  CHILD_DB_URL= https://quanhungtranhba1-default-rtdb.asia-southeast1.firebasedatabase.app
//  ALLOW_ORIGIN= địa chỉ trang game (không đặt thì cho mọi nơi)
const open = (name, env, extra) =>
  admin.apps.find(a => a && a.name === name) ||
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env[env])), ...extra }, name);

const central = open('central', 'CENTRAL_SA');
const child = open('child', 'CHILD_SA', { databaseURL: process.env.CHILD_DB_URL });

// Access token của dự án con, để gọi REST của Realtime Database (liệt kê khóa phòng mà không tải dữ liệu).
export const kToken = async () => (await child.options.credential.getAccessToken()).access_token;

export const cAuth = admin.auth(central);
export const cDb = admin.firestore(central);
export const kAuth = admin.auth(child);
export const kDb = admin.database(child);
export const { FieldValue, Timestamp } = admin.firestore;

// Bọc mỗi API: CORS, chỉ nhận POST, đọc body, bắt lỗi.
export const route = fn => async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOW_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'chỉ nhận POST' });
  try {
    let body = req.body || {};
    if (typeof body === 'string') body = JSON.parse(body);
    await fn(body, res);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'lỗi máy chủ' });
  }
};

// Kiểm tra ID token của dự án trung tâm. Sai thì trả null.
export const who = async idToken => {
  try { return await cAuth.verifyIdToken(String(idToken || '')); } catch { return null; }
};

// Dấu thời gian của máy chủ Realtime Database (dùng khi tạo phòng xếp hạng).
export const TS = admin.database.ServerValue.TIMESTAMP;
