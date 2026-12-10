/* 訂閱管家 — 提醒分批＋額度監看（擴充性衝刺，第二件）
 *
 * 問題：舊 /api/due 全表一次掃完、一次寄完。人一多就超 10ms CPU，
 * Resend 免費每天 100 封也會被一次掃完寄爆。
 *
 * 做法：
 *   - 分批：系統模式一次最多處理 50 個 user，進度寫 reminder_runs
 *    （run_id＝當天日期，一天一筆；last_user_id 記到哪個 user 為止）。
 *     每次 cron 呼叫自動從上次停的地方繼續，不用 caller 自己帶 cursor；
 *     ?cursor= 可手動指定起點（重跑、除錯用）。
 *   - 額度守門：每天寄信計數寫 reminder_log；達到 90 封就停寄
 *     （上限 100 封，留 10 封緩衝）。沒寄的記 status='deferred'，
 *     隔天繼續，不要靜默丟掉。
 */
import { ensureSchema } from './api/subs.js';

export const BATCH_SIZE = 50;
export const DAILY_EMAIL_CAP = 100;
export const DAILY_EMAIL_STOP = 90; // 到 90 封就停，留 10 封緩衝

const REMINDER_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS reminder_runs (
    run_id TEXT PRIMARY KEY,
    started_at TEXT NOT NULL,
    last_user_id TEXT DEFAULT '',
    done INTEGER NOT NULL DEFAULT 0,
    sent_count INTEGER NOT NULL DEFAULT 0,
    total_users INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reminder_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'sent'
  )`,
  `CREATE INDEX IF NOT EXISTS idx_reminder_log_date ON reminder_log(sent_at)`
];

export async function ensureReminderSchema(env) {
  const blocked = await ensureSchema(env);
  if (blocked) return blocked;
  for (const sql of REMINDER_SCHEMA) {
    await env.DB.prepare(sql).run();
  }
  return null;
}

// 純函數：從已排序的 user 清單取 cursor 之後的下一批（最多 limit 個）
// 回傳 {batch, nextCursor, done}
export function selectBatchUsers(userIds, cursor, limit) {
  limit = limit || BATCH_SIZE;
  const sorted = (userIds || []).slice().sort();
  let start = 0;
  if (cursor) {
    const idx = sorted.indexOf(cursor);
    start = idx === -1 ? 0 : idx + 1;
  }
  const batch = sorted.slice(start, start + limit);
  const nextCursor = batch.length ? batch[batch.length - 1] : (cursor || '');
  return { batch: batch, nextCursor: nextCursor, done: start + batch.length >= sorted.length };
}

// 純函數：額度守門（今天已寄 sentToday 封，還能不能再寄）
export function quotaAllows(sentToday, stopAt) {
  return (sentToday || 0) < (stopAt === undefined ? DAILY_EMAIL_STOP : stopAt);
}

export function todayRunId(today) {
  return today; // run_id 就是當天日期 YYYY-MM-DD，一天一筆
}

export async function getRun(env, runId) {
  return env.DB.prepare('SELECT * FROM reminder_runs WHERE run_id = ?').bind(runId).first();
}

export async function saveRun(env, run) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO reminder_runs (run_id, started_at, last_user_id, done, sent_count, total_users, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(run_id) DO UPDATE SET last_user_id=excluded.last_user_id,
       done=excluded.done, sent_count=excluded.sent_count,
       total_users=excluded.total_users, updated_at=excluded.updated_at`
  ).bind(run.run_id, run.started_at || now, run.last_user_id || '', run.done ? 1 : 0,
    run.sent_count || 0, run.total_users || 0, now).run();
}

export async function getSentToday(env, today) {
  const row = await env.DB.prepare(
    "SELECT COALESCE(SUM(count), 0) AS n FROM reminder_log WHERE substr(sent_at, 1, 10) = ? AND status = 'sent'"
  ).bind(today).first();
  return (row && row.n) || 0;
}

export async function logReminder(env, runId, userId, count, status) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO reminder_log (run_id, user_id, sent_at, count, status) VALUES (?, ?, ?, ?, ?)'
  ).bind(runId, userId, now, count || 0, status || 'sent').run();
}

export async function getDeferredToday(env, today) {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM reminder_log WHERE substr(sent_at, 1, 10) = ? AND status = 'deferred'"
  ).bind(today).first();
  return (row && row.n) || 0;
}
