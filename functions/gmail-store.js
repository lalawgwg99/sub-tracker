/* 繳費管家 — Gmail 授權資料存取（D1）
 * 表（v3：帳號隔離）：
 *   gmail_accounts(user_id 主鍵, email, refresh_token_enc, iv, created_at, updated_at)
 *     — 一人一組 token；舊 id=1 單行由 ensureGmailSchema 重建並歸 'legacy'，
 *       首次登入由 claimLegacyData 認領（須比對 email 所有權，不一致即刪除）。
 *   gmail_oauth_state(state, user_id, created_at) — OAuth state 一次性驗證，
 *     10 分鐘有效，且綁發起使用者（防把別人的 Gmail 綁到自己帳號，QA P2-6）
 *   gmail_accounts.last_scan_at — 掃描冷卻（60 秒內重複掃描擋下）
 * subs 表加 source / source_ref 欄位（匯入來源追蹤、依 Gmail 訊息 id 去重）。
 */
import { ensureSchema } from './api/subs.js';

const GMAIL_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS gmail_accounts (
    user_id TEXT PRIMARY KEY,
    email TEXT NOT NULL DEFAULT '',
    refresh_token_enc TEXT NOT NULL,
    iv TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS gmail_oauth_state (
    state TEXT PRIMARY KEY,
    user_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`
];

export async function ensureGmailSchema(env) {
  const blocked = await ensureSchema(env);
  if (blocked) return blocked;
  // 舊表 id=1 單行 → user_id 主鍵：先測有沒有 user_id 欄位，沒有就重建
  let needsRebuild = false;
  try {
    await env.DB.prepare('SELECT user_id FROM gmail_accounts LIMIT 0').run();
  } catch (e) {
    needsRebuild = true;
  }
  if (needsRebuild) {
    try {
      await env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS gmail_accounts_new (
          user_id TEXT PRIMARY KEY,
          email TEXT NOT NULL DEFAULT '',
          refresh_token_enc TEXT NOT NULL,
          iv TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`
      ).run();
      await env.DB.prepare(
        `INSERT OR IGNORE INTO gmail_accounts_new (user_id, email, refresh_token_enc, iv, created_at, updated_at)
         SELECT 'legacy', email, refresh_token_enc, iv, created_at, updated_at FROM gmail_accounts`
      ).run();
      await env.DB.prepare('DROP TABLE gmail_accounts').run();
      await env.DB.prepare('ALTER TABLE gmail_accounts_new RENAME TO gmail_accounts').run();
    } catch (e) { /* 重建失敗時由下方 CREATE TABLE IF NOT EXISTS 補新表 */ }
  }
  for (const sql of GMAIL_SCHEMA) {
    await env.DB.prepare(sql).run();
  }
  // 舊表補欄位（已存在時報錯可忽略）：state 綁使用者、掃描冷卻時間
  for (const sql of [
    "ALTER TABLE gmail_oauth_state ADD COLUMN user_id TEXT NOT NULL DEFAULT ''",
    'ALTER TABLE gmail_accounts ADD COLUMN last_scan_at TEXT'
  ]) {
    try { await env.DB.prepare(sql).run(); } catch (e) { /* 欄位已存在 */ }
  }
  // subs 加來源欄位（已存在時報錯可忽略）
  for (const col of ['source', 'source_ref']) {
    try {
      await env.DB.prepare(`ALTER TABLE subs ADD COLUMN ${col} TEXT DEFAULT ''`).run();
    } catch (e) { /* 欄位已存在 */ }
  }
  return null;
}

export async function getAccount(env, userId) {
  return env.DB.prepare('SELECT * FROM gmail_accounts WHERE user_id = ?').bind(userId).first();
}

export async function saveAccount(env, userId, email, enc) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO gmail_accounts (user_id, email, refresh_token_enc, iv, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,
       refresh_token_enc=excluded.refresh_token_enc, iv=excluded.iv, updated_at=excluded.updated_at`
  ).bind(userId, email, enc.data, enc.iv, now, now).run();
}

export async function deleteAccount(env, userId) {
  await env.DB.prepare('DELETE FROM gmail_accounts WHERE user_id = ?').bind(userId).run();
}

export async function saveState(env, state, userId) {
  const now = new Date().toISOString();
  await env.DB.prepare('INSERT INTO gmail_oauth_state (state, user_id, created_at) VALUES (?, ?, ?)')
    .bind(state, userId || '', now).run();
}

/* state 必須由同一位使用者發起才有效：別人拿 callback 連結來點，
 * 不能把發起者的 Google 帳號綁到自己名下（QA P2-6）。 */
export async function consumeState(env, state, userId) {
  const row = await env.DB.prepare('SELECT * FROM gmail_oauth_state WHERE state = ?').bind(state).first();
  if (!row) return false;
  await env.DB.prepare('DELETE FROM gmail_oauth_state WHERE state = ?').bind(state).run();
  if (!row.user_id || row.user_id !== userId) return false;
  // 10 分鐘有效
  const age = Date.now() - Date.parse(row.created_at);
  return age >= 0 && age <= 10 * 60 * 1000;
}

/* 掃描冷卻：回傳距離上次掃描的秒數（沒掃過回 null） */
export async function secondsSinceLastScan(env, userId) {
  const row = await env.DB.prepare('SELECT last_scan_at FROM gmail_accounts WHERE user_id = ?')
    .bind(userId).first();
  if (!row || !row.last_scan_at) return null;
  const age = (Date.now() - Date.parse(row.last_scan_at)) / 1000;
  return age >= 0 ? age : null;
}

export async function markScanStarted(env, userId) {
  await env.DB.prepare('UPDATE gmail_accounts SET last_scan_at = ? WHERE user_id = ?')
    .bind(new Date().toISOString(), userId).run();
}

export async function cleanupStates(env) {
  try {
    await env.DB.prepare(
      `DELETE FROM gmail_oauth_state WHERE created_at < datetime('now', '-1 hour')`
    ).run();
  } catch (e) { /* 忽略 */ }
}
