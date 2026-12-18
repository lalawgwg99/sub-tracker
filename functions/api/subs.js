/* 訂閱管家 — /api/subs 訂閱 CRUD
 * GET  /api/subs        列表
 * POST /api/subs        新增
 * （單筆操作由 functions/api/subs/[id].js 代理進來，共用下方 export 的函數）
 *
 * v2（2026-12-10，第一期）：subs 擴充 type / payment_mode / 信用卡雙日期 /
 * 分期 / 提醒天數 / 來源 / 偵測欄位；新增 price_history 與 scan_candidates。
 * 舊資料缺欄位時以後端預設值補齊（type=subscription、payment_mode=auto）。
 */

const SCHEMA = `CREATE TABLE IF NOT EXISTS subs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'TWD',
  cycle TEXT NOT NULL DEFAULT 'monthly',
  cycle_days INTEGER,
  first_billing TEXT NOT NULL,
  pay_method TEXT DEFAULT '',
  category TEXT DEFAULT '',
  note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  trial_end TEXT,
  type TEXT NOT NULL DEFAULT 'subscription',
  payment_mode TEXT NOT NULL DEFAULT 'auto',
  statement_day INTEGER,
  due_day INTEGER,
  min_payment REAL,
  auto_pay INTEGER NOT NULL DEFAULT 0,
  card_last4 TEXT DEFAULT '',
  remind_days TEXT DEFAULT '',
  source TEXT DEFAULT '',
  source_ref TEXT DEFAULT '',
  last_seen_amount REAL,
  price_changed_at TEXT,
  is_paid INTEGER NOT NULL DEFAULT 0,
  paid_at TEXT,
  detected_at TEXT,
  confirmed INTEGER NOT NULL DEFAULT 1,
  total_amount REAL,
  total_installments INTEGER,
  paid_installments INTEGER NOT NULL DEFAULT 0,
  installment_amount REAL,
  first_installment_date TEXT,
  interest_rate REAL,
  interest_included TEXT DEFAULT '',
  settled INTEGER NOT NULL DEFAULT 0,
  user_id TEXT NOT NULL DEFAULT 'legacy',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);`;

const EXTRA_TABLES = [
  `CREATE TABLE IF NOT EXISTS price_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sub_id INTEGER NOT NULL,
    amount REAL NOT NULL,
    seen_at TEXT NOT NULL,
    source TEXT DEFAULT '',
    user_id TEXT NOT NULL DEFAULT 'legacy'
  )`,
  `CREATE INDEX IF NOT EXISTS idx_price_history_sub ON price_history(sub_id)`,
  `CREATE TABLE IF NOT EXISTS scan_candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'TWD',
    cycle TEXT NOT NULL DEFAULT 'monthly',
    cycle_days INTEGER,
    first_billing TEXT,
    type TEXT NOT NULL DEFAULT 'subscription',
    source TEXT DEFAULT '',
    source_ref TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    user_id TEXT NOT NULL DEFAULT 'legacy',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_scan_candidates_status ON scan_candidates(status)`,
  `CREATE TABLE IF NOT EXISTS user_feed_tokens (
    user_id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_subs_user ON subs(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_price_history_user ON price_history(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_scan_candidates_user ON scan_candidates(user_id)`
];

// v2 新增欄位（舊庫以 ALTER TABLE 補，已存在時報錯可忽略；學 gmail-store.js 寫法）
// v3 加 user_id（帳號隔離：登入 email，小寫；舊資料 'legacy'，首次登入認領）
const NEW_COLUMNS = [
  ['user_id', "TEXT NOT NULL DEFAULT 'legacy'"],
  ['type', "TEXT NOT NULL DEFAULT 'subscription'"],
  ['payment_mode', "TEXT NOT NULL DEFAULT 'auto'"],
  ['statement_day', 'INTEGER'],
  ['due_day', 'INTEGER'],
  ['min_payment', 'REAL'],
  ['auto_pay', 'INTEGER NOT NULL DEFAULT 0'],
  ['card_last4', "TEXT DEFAULT ''"],
  ['remind_days', "TEXT DEFAULT ''"],
  ['source', "TEXT DEFAULT ''"],
  ['source_ref', "TEXT DEFAULT ''"],
  ['last_seen_amount', 'REAL'],
  ['price_changed_at', 'TEXT'],
  ['is_paid', 'INTEGER NOT NULL DEFAULT 0'],
  ['paid_at', 'TEXT'],
  ['detected_at', 'TEXT'],
  ['confirmed', 'INTEGER NOT NULL DEFAULT 1'],
  ['total_amount', 'REAL'],
  ['total_installments', 'INTEGER'],
  ['paid_installments', 'INTEGER NOT NULL DEFAULT 0'],
  ['installment_amount', 'REAL'],
  ['first_installment_date', 'TEXT'],
  ['interest_rate', 'REAL'],
  ['interest_included', "TEXT DEFAULT ''"],
  ['settled', 'INTEGER NOT NULL DEFAULT 0']
];

// 自癒建表：DB 未綁定時回 JSON 500（錯誤碼 db_not_bound），不拋例外。
// 回傳 null 表示可用；回傳 Response 表示已產生錯誤回應，呼叫端直接 return。
const schemaDone = new WeakSet();
export async function ensureSchema(env) {
  if (!env || !env.DB) {
    return new Response(
      JSON.stringify({ ok: false, error: 'db_not_bound', message: 'D1 資料庫未綁定（DB）' }),
      { status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
    );
  }
  if (schemaDone.has(env.DB)) return null;
  // 2026-12-10 實測：exec(SCHEMA) 報 D1_EXEC_ERROR incomplete input；
  // 同一 SQL 改走 prepare().run() 可正常建表，故改用後者。
  await env.DB.prepare(SCHEMA).run();
  for (const [col, def] of NEW_COLUMNS) {
    try {
      await env.DB.prepare(`ALTER TABLE subs ADD COLUMN ${col} ${def}`).run();
    } catch (e) { /* 欄位已存在 */ }
  }
  // v3：price_history / scan_candidates 也補 user_id
  for (const t of ['price_history', 'scan_candidates']) {
    try {
      await env.DB.prepare(`ALTER TABLE ${t} ADD COLUMN user_id TEXT NOT NULL DEFAULT 'legacy'`).run();
    } catch (e) { /* 欄位已存在 */ }
  }
  for (const sql of EXTRA_TABLES) {
    await env.DB.prepare(sql).run();
  }
  schemaDone.add(env.DB);
  return null;
}

const FIELDS = ['name', 'amount', 'currency', 'cycle', 'cycle_days',
  'first_billing', 'pay_method', 'category', 'note', 'status', 'trial_end',
  'type', 'payment_mode', 'statement_day', 'due_day', 'min_payment', 'auto_pay',
  'card_last4', 'remind_days', 'source', 'source_ref', 'last_seen_amount',
  'price_changed_at', 'is_paid', 'paid_at', 'detected_at', 'confirmed',
  'total_amount', 'total_installments', 'paid_installments', 'installment_amount',
  'first_installment_date', 'interest_rate', 'interest_included', 'settled', 'user_id'];

const VALID_CYCLES = ['weekly', 'monthly', 'bimonthly', 'quarterly', 'halfyear', 'yearly', 'custom'];
const VALID_STATUS = ['trial', 'active', 'paused', 'cancelled'];
const VALID_TYPES = ['subscription', 'credit_card', 'bill', 'loan_insurance', 'tax'];
const VALID_PAYMENT_MODES = ['auto', 'auto_min', 'manual']; // auto_min＝信用卡自動扣最低
const VALID_INTEREST_INCLUDED = ['with_interest', 'principal_only', ''];

function intOrNull(v, min, max) {
  if (v === null || v === undefined || v === '') return null;
  const n = parseInt(v, 10);
  if (isNaN(n)) return null;
  if (min !== undefined && n < min) return min;
  if (max !== undefined && n > max) return max;
  return n;
}

function realOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// 金額欄位：有填就必須是有限、非負、不超過上限的數字，否則回 {error}
// （負數/1e999/亂字串不再默默夾成 0 或存進去）
const AMOUNT_MAX = 100000000;      // 單筆月繳上限 1 億
const TOTAL_AMOUNT_MAX = 1000000000; // 分期總額上限 10 億
function moneyField(v, max) {
  if (v === null || v === undefined || v === '') return { value: null };
  const n = Number(v);
  if (!Number.isFinite(n)) return { error: '金額必須是數字' };
  if (n < 0) return { error: '金額不可為負數' };
  if (n > max) return { error: '金額超過上限' };
  return { value: n };
}

function bool01(v) {
  return (v === 1 || v === true || v === '1' || v === 'true') ? 1 : 0;
}

function cleanDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  // 真實日期檢查：2026-02-30 這種不存在的日期擋下
  const y = +v.slice(0, 4), m = +v.slice(5, 7), d = +v.slice(8, 10);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return v;
}

function cleanRemindDays(v, type) {
  if (typeof v === 'string' && v.trim()) {
    const parts = v.split(',').map((p) => parseInt(p, 10))
      .filter((n) => !isNaN(n) && n >= 0 && n <= 90);
    if (parts.length) return [...new Set(parts)].join(',');
  }
  // 預設按 type 給（與前端 logic.js defaultRemindDays 一致）
  return type === 'loan_insurance' ? '14,7,3' : type === 'tax' ? '30,14,7' : '7,3,1,0';
}

function cleanSub(input) {
  const out = {};
  if (typeof input.name !== 'string' || !input.name.trim()) {
    return { error: 'name 必填' };
  }
  out.name = input.name.trim().slice(0, 100);
  const amt = moneyField(input.amount, AMOUNT_MAX);
  if (amt.error) return { error: amt.error };
  out.amount = amt.value === null ? 0 : amt.value; // 留空＝依帳單（0）
  out.currency = String(input.currency || 'TWD').toUpperCase() === 'USD' ? 'USD' : 'TWD';
  out.cycle = VALID_CYCLES.includes(input.cycle) ? input.cycle : 'monthly';
  out.cycle_days = out.cycle === 'custom' ? Math.max(1, parseInt(input.cycle_days, 10) || 30) : null;
  out.type = VALID_TYPES.includes(input.type) ? input.type : 'subscription';
  out.payment_mode = VALID_PAYMENT_MODES.includes(input.payment_mode) ? input.payment_mode : 'auto';
  out.status = VALID_STATUS.includes(input.status) ? input.status : 'active';
  out.trial_end = (out.status === 'trial' && cleanDate(input.trial_end)) ? input.trial_end : null;
  // v3 帳號隔離：user_id 是登入 email（小寫）；沒帶就歸 'legacy'，首次登入認領
  out.user_id = (typeof input.user_id === 'string' && input.user_id.trim())
    ? input.user_id.trim().toLowerCase().slice(0, 128) : 'legacy';

  // 信用卡：first_billing 無意義，沒填就以當月繳款截止日補一個錨點（只供舊邏輯相容）
  if (cleanDate(input.first_billing)) {
    out.first_billing = input.first_billing;
  } else if (typeof input.first_billing === 'string' && input.first_billing) {
    return { error: 'first_billing 須為真實日期 YYYY-MM-DD' };
  } else if (out.type === 'credit_card') {
    const now = new Date();
    const dd = intOrNull(input.due_day, 1, 31) || 1;
    const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const d = Math.min(dd, dim);
    out.first_billing = now.getFullYear() + '-' +
      String(now.getMonth() + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  } else {
    return { error: 'first_billing 格式須為 YYYY-MM-DD' };
  }

  out.pay_method = String(input.pay_method || '').slice(0, 50);
  out.category = String(input.category || '').slice(0, 30);
  out.note = String(input.note || '').slice(0, 500);

  // 信用卡雙日期
  out.statement_day = intOrNull(input.statement_day, 1, 31);
  out.due_day = intOrNull(input.due_day, 1, 31);
  if (out.type === 'credit_card') {
    const dd = Number(input.due_day);
    if (!Number.isInteger(dd) || dd < 1 || dd > 31) {
      return { error: '信用卡每月繳款截止日必填（1-31）' };
    }
    out.due_day = dd;
  }
  const minPay = moneyField(input.min_payment, AMOUNT_MAX);
  if (minPay.error) return { error: '最低應繳' + minPay.error };
  out.min_payment = minPay.value;
  out.auto_pay = bool01(input.auto_pay);
  // 卡號只存末四碼：就算使用者貼了完整卡號，也只留最後 4 碼
  out.card_last4 = String(input.card_last4 || '').replace(/\D/g, '').slice(-4);

  out.remind_days = cleanRemindDays(input.remind_days, out.type);
  out.source = String(input.source || '').slice(0, 30);
  out.source_ref = String(input.source_ref || '').slice(0, 128);
  const lastSeen = moneyField(input.last_seen_amount, AMOUNT_MAX);
  if (lastSeen.error) return { error: lastSeen.error };
  out.last_seen_amount = lastSeen.value;
  out.price_changed_at = cleanDate(input.price_changed_at);
  out.is_paid = bool01(input.is_paid);
  out.paid_at = cleanDate(input.paid_at);
  out.detected_at = cleanDate(input.detected_at);
  out.confirmed = bool01(input.confirmed === undefined ? 1 : input.confirmed);

  // 分期（§13）
  const totAmt = moneyField(input.total_amount, TOTAL_AMOUNT_MAX);
  if (totAmt.error) return { error: '分期總額' + totAmt.error };
  out.total_amount = totAmt.value;
  out.total_installments = intOrNull(input.total_installments, 1, 360);
  out.paid_installments = Math.max(0, Math.min(360, parseInt(input.paid_installments, 10) || 0));
  if (out.total_installments !== null) {
    out.paid_installments = Math.min(out.paid_installments, out.total_installments);
  }
  const instAmt = moneyField(input.installment_amount, AMOUNT_MAX);
  if (instAmt.error) return { error: '每期金額' + instAmt.error };
  out.installment_amount = instAmt.value;
  out.first_installment_date = cleanDate(input.first_installment_date);
  // 利率可空；有填必須有限且 0-100（負利率/1e999 擋下），不假設
  if (input.interest_rate === null || input.interest_rate === undefined || input.interest_rate === '') {
    out.interest_rate = null;
  } else {
    const ir = Number(input.interest_rate);
    if (!Number.isFinite(ir) || ir < 0 || ir > 100) return { error: '利率須為 0-100 的數字' };
    out.interest_rate = ir;
  }
  out.interest_included = VALID_INTEREST_INCLUDED.includes(input.interest_included)
    ? input.interest_included : '';
  out.settled = bool01(input.settled);
  // 分期欄位不完整時，視為非分期（避免半套資料）
  if (out.total_installments === null || !out.first_installment_date || out.total_amount === null) {
    out.total_installments = null;
    out.first_installment_date = null;
    out.installment_amount = null;
  }
  return out;
}

// 舊資料缺欄位時的後端預設值（讀出時補齊，前端亦有同等預設）
export function normalizeSub(row) {
  if (!row) return row;
  const r = Object.assign({}, row);
  if (!VALID_TYPES.includes(r.type)) r.type = 'subscription';
  if (!VALID_PAYMENT_MODES.includes(r.payment_mode)) r.payment_mode = 'auto';
  if (r.remind_days === null || r.remind_days === undefined || r.remind_days === '') {
    r.remind_days = cleanRemindDays('', r.type);
  }
  if (r.card_last4) r.card_last4 = String(r.card_last4).replace(/\D/g, '').slice(-4);
  if (r.is_paid === null || r.is_paid === undefined) r.is_paid = 0;
  if (r.paid_installments === null || r.paid_installments === undefined) r.paid_installments = 0;
  if (r.settled === null || r.settled === undefined) r.settled = 0;
  if (r.auto_pay === null || r.auto_pay === undefined) r.auto_pay = 0;
  if (r.confirmed === null || r.confirmed === undefined) r.confirmed = 1;
  if (!r.user_id) r.user_id = 'legacy';
  return r;
}

export async function listSubs(env, userId) {
  const r = await env.DB.prepare(
    'SELECT * FROM subs WHERE user_id = ? ORDER BY created_at DESC, id DESC'
  ).bind(userId || 'legacy').all();
  return (r.results || []).map(normalizeSub);
}

export async function recordPrice(env, subId, amount, source, userId) {
  try {
    const now = new Date().toISOString();
    await env.DB.prepare(
      'INSERT INTO price_history (sub_id, amount, seen_at, source, user_id) VALUES (?, ?, ?, ?, ?)'
    ).bind(subId, amount, now, source || '', userId || 'legacy').run();
  } catch (e) { /* 價格紀錄失敗不擋主流程 */ }
}

// 首次登入認領：該 user 名下沒有任何資料、且存在 user_id='legacy' 舊資料時，
// 把 legacy 資料一次認領到該 user 名下。之後該 user 有了資料就不會再觸發。
export async function claimLegacyData(env, userId) {
  if (!userId || userId === 'legacy') return { claimed: false };
  // 開放註冊後，舊資料只准管理員本人認領，避免陌生人先登入把舊資料拿走
  const admin = String(env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!admin || userId.toLowerCase() !== admin) return { claimed: false };
  const mine = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM subs WHERE user_id = ?'
  ).bind(userId).first();
  if (mine && mine.n > 0) return { claimed: false };
  const out = { claimed: true, subs: 0, price_history: 0, scan_candidates: 0, gmail: 0 };
  const steps = [
    ['subs', 'UPDATE subs SET user_id = ? WHERE user_id = \'legacy\''],
    ['price_history', 'UPDATE price_history SET user_id = ? WHERE user_id = \'legacy\''],
    ['scan_candidates', 'UPDATE scan_candidates SET user_id = ? WHERE user_id = \'legacy\'']
  ];
  for (const [key, sql] of steps) {
    try {
      const r = await env.DB.prepare(sql).bind(userId).run();
      out[key] = (r.meta && r.meta.changes) || 0;
    } catch (e) { /* 表或欄位不存在時忽略 */ }
  }
  try {
    // Gmail token 認領要驗所有權（稽核 P1）：legacy 列的 email 與登入 email
    // 一致才認領；不一致就刪除該 token 列（要求重新授權），絕不讓第二位
    // 使用者繼承別人的 refresh token 去讀別人的信箱。
    const legacy = await env.DB.prepare(
      "SELECT email FROM gmail_accounts WHERE user_id = 'legacy'"
    ).first();
    if (legacy) {
      const owner = String(legacy.email || '').trim().toLowerCase();
      if (owner && owner === String(userId).trim().toLowerCase()) {
        const r = await env.DB.prepare(
          "UPDATE gmail_accounts SET user_id = ? WHERE user_id = 'legacy'"
        ).bind(userId).run();
        out.gmail = (r.meta && r.meta.changes) || 0;
      } else {
        await env.DB.prepare(
          "DELETE FROM gmail_accounts WHERE user_id = 'legacy'"
        ).run();
        out.gmail = 0;
        out.gmailLegacyDeleted = true;
      }
    }
  } catch (e) { /* 忽略 */ }
  return out;
}

export const MAX_SUBS_PER_USER = 500;
export const MAX_CREATE_PER_MINUTE = 120; // 容許一次 Gmail 匯入（上限 100 筆），擋連續灌爆

export async function createSub(env, userId, input) {
  const c = cleanSub(Object.assign({}, input, { user_id: userId }));
  if (c.error) return { error: c.error, status: 400 };
  // 開放註冊防濫用：每人項目上限＋建立頻率上限（燒 D1 額度防護）
  const cnt = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM subs WHERE user_id = ?'
  ).bind(c.user_id).first();
  if (cnt && cnt.n >= MAX_SUBS_PER_USER) {
    return { error: '項目數已達上限（' + MAX_SUBS_PER_USER + ' 筆）', status: 429 };
  }
  // 分享解鎖：免費 20 筆、邀 1 人 40 筆、邀 3 人不限（站長不限）
  const isAdminUser = !!(env.ADMIN_EMAIL && env.ADMIN_EMAIL.trim().toLowerCase() === String(c.user_id).toLowerCase());
  if (!isAdminUser && cnt) {
    const cap = capFor(await invitedCount(env, c.user_id), false);
    if (cnt.n >= cap) {
      return { error: '免費版最多 ' + cap + ' 筆。分享給朋友、邀 1 人登入就變 40 筆，邀 3 人不限筆數（清單頁有你的邀請連結）。', status: 403, code: 'share_unlock' };
    }
  }
  const since = new Date(Date.now() - 60 * 1000).toISOString();
  const recent = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM subs WHERE user_id = ? AND created_at >= ?'
  ).bind(c.user_id, since).first();
  if (recent && recent.n >= MAX_CREATE_PER_MINUTE) {
    return { error: '建立太頻繁，請稍後再試', status: 429 };
  }
  const now = new Date().toISOString();
  const cols = FIELDS.concat(['created_at', 'updated_at']);
  const placeholders = cols.map(() => '?').join(', ');
  const values = FIELDS.map((f) => c[f]);
  values.push(now, now);
  const r = await env.DB.prepare(
    `INSERT INTO subs (${cols.join(', ')}) VALUES (${placeholders})`
  ).bind(...values).run();
  const row = await env.DB.prepare('SELECT * FROM subs WHERE id = ? AND user_id = ?')
    .bind(r.meta.last_row_id, c.user_id).first();
  await recordPrice(env, r.meta.last_row_id, c.amount, c.source || 'manual', c.user_id);
  return { row: normalizeSub(row) };
}

export async function getSub(env, id, userId) {
  const row = await env.DB.prepare('SELECT * FROM subs WHERE id = ? AND user_id = ?')
    .bind(id, userId || 'legacy').first();
  return normalizeSub(row);
}

export async function updateSub(env, id, userId, input) {
  const old = await getSub(env, id, userId);
  if (!old) return { error: 'not_found', status: 404 };
  const merged = Object.assign({}, old, input, { user_id: userId });
  const c = cleanSub(merged);
  if (c.error) return { error: c.error, status: 400 };
  const now = new Date().toISOString();
  const setClause = FIELDS.map((f) => f + '=?').join(', ');
  const values = FIELDS.map((f) => c[f]);
  values.push(now, id, userId);
  await env.DB.prepare(
    `UPDATE subs SET ${setClause}, updated_at=? WHERE id=? AND user_id=?`
  ).bind(...values).run();
  // 金額變了：舊金額進 price_history（§2）
  if (Number(old.amount) !== Number(c.amount)) {
    await recordPrice(env, id, Number(old.amount), old.source || 'manual', userId);
  }
  return { row: await getSub(env, id, userId) };
}

export async function deleteSub(env, id, userId) {
  const old = await getSub(env, id, userId);
  if (!old) return { error: 'not_found', status: 404 };
  await env.DB.prepare('DELETE FROM subs WHERE id = ? AND user_id = ?').bind(id, userId).run();
  try {
    await env.DB.prepare('DELETE FROM price_history WHERE sub_id = ? AND user_id = ?').bind(id, userId).run();
  } catch (e) { /* 忽略 */ }
  return { ok: true };
}

// 一鍵刪除全部資料（§4）：只刪該 user 自己的 subs、price_history、scan_candidates、Gmail token
// gmail_oauth_state 是各人進行中的 OAuth state，不動別人的。
export async function deleteAllData(env, userId) {
  const tables = [
    'subs', 'price_history', 'scan_candidates',
    'gmail_accounts', 'user_feed_tokens', 'reminder_log',
    'invite_codes'
  ];
  const failed = [];
  for (const t of tables) {
    try {
      await env.DB.prepare('DELETE FROM ' + t + ' WHERE user_id = ?').bind(userId).run();
    } catch (e) {
      // 只忽略「表不存在」（例如 reminder_log 還沒建）；其他錯誤如實回報，
      // 不准假裝刪除成功（Gmail token 刪不掉還回 ok 是 P0）。
      if (!/no such table/i.test(String((e && e.message) || e))) failed.push(t);
    }
  }
  try {
    await env.DB.prepare('DELETE FROM referrals WHERE invitee = ? OR inviter = ?').bind(userId, userId).run();
  } catch (e) {
    if (!/no such table/i.test(String((e && e.message) || e))) failed.push('referrals');
  }
  if (failed.length) return { ok: false, error: 'delete_failed', failed: failed };
  return { ok: true };
}

import { requireAuth } from '../auth.js';
import { invitedCount, capFor } from '../referral.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });

export async function onRequestGet({ env, request }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    const blocked = await ensureSchema(env);
    if (blocked) return blocked;
    // 首次登入：把舊的 legacy 資料認領到該 user 名下（只做一次）
    const claim = await claimLegacyData(env, auth.user.email);
    return json({ ok: true, subs: await listSubs(env, auth.user.email), claimed: claim.claimed });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}

export async function onRequestPost({ env, request }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    const blocked = await ensureSchema(env);
    if (blocked) return blocked;
    let body = {};
    try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'bad_json' }, 400); }
    const r = await createSub(env, auth.user.email, body);
    if (r.error) return json({ ok: false, error: r.error }, r.status || 400);
    return json({ ok: true, sub: r.row }, 201);
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
