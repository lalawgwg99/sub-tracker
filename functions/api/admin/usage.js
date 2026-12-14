/* 訂閱管家 — GET /api/admin/usage 額度監看（擴充性衝刺，第二件）
 * 同樣要 Cloudflare Access 登入。回傳：
 *   users：有訂閱資料的使用者數
 *   subs_total：全站訂閱總數
 *   sent_today：今天已寄幾封提醒信（Resend 免費上限 100 封／天）
 *   deferred_today：今天沒寄成的有幾筆（缺設定或寄信失敗）
 *   writes_today_estimate：今天提醒相關寫入估算（reminder_log 列數）
 *   last_run：今天提醒執行的進度（run_id、done、sent_count、total_users）
 * 數字到 90 封就該注意：提醒會停寄，隔天繼續。
 */
import { requireAdmin } from '../../auth.js';
import { ensureReminderSchema, getSentToday, getDeferredToday, getRun, todayRunId, taipeiTodayStr } from '../../reminder.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });

export async function onRequestGet({ env, request }) {
  try {
    const auth = await requireAdmin(request, env);
    if (auth.response) return auth.response;
    const blocked = await ensureReminderSchema(env);
    if (blocked) return blocked;
    const today = taipeiTodayStr();
    const users = await env.DB.prepare(
      'SELECT COUNT(DISTINCT user_id) AS n FROM subs'
    ).first();
    const subs = await env.DB.prepare('SELECT COUNT(*) AS n FROM subs').first();
    const sentToday = await getSentToday(env, today);
    const deferredToday = await getDeferredToday(env, today);
    const writes = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM reminder_log WHERE substr(sent_at, 1, 10) = ?"
    ).bind(today).first();
    const run = await getRun(env, todayRunId(today));
    return json({
      ok: true,
      today: today,
      users: (users && users.n) || 0,
      subs_total: (subs && subs.n) || 0,
      sent_today: sentToday,
      deferred_today: deferredToday,
      writes_today_estimate: (writes && writes.n) || 0,
      resend_daily_cap: 100,
      resend_stop_at: 90,
      last_run: run || null
    });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
