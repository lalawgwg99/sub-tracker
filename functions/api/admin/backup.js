/* 繳費管家 — GET /api/admin/backup 整庫匯出（擴充性衝刺，第三件）
 * 只有管理員能叫：Access JWT 的 email 是 ADMIN_EMAIL，或 Bearer BACKUP_TOKEN。
 * 回傳 JSON 下載：subs、price_history、scan_candidates、reminder_log、
 * reminder_runs（全站，不分 user，管理員備份用）。
 * 不含 gmail_accounts（refresh token 加密值不出備份）與 user_feed_tokens
 * （行事曆權杖雜湊不出備份）；備份檔本身請存在本機安全位置，不要進 repo。
 */
import { ensureSchema } from '../subs.js';
import { requireAdmin } from '../../auth.js';
import { ensureReminderSchema } from '../../reminder.js';
import { ensureReferralSchema } from '../../referral.js';

export async function onRequestGet({ env, request }) {
  try {
    const admin = await requireAdmin(request, env);
    if (admin.response) return admin.response;
    const blocked = await ensureSchema(env);
    if (blocked) return blocked;
    const remErr = await ensureReminderSchema(env);
    if (remErr) return remErr;
    await ensureReferralSchema(env);
    const tables = ['subs', 'price_history', 'scan_candidates', 'reminder_log', 'reminder_runs', 'invite_codes', 'referrals'];
    const data = { exported_at: new Date().toISOString(), tables: {} };
    for (const t of tables) {
      try {
        const r = await env.DB.prepare('SELECT * FROM ' + t).all();
        data.tables[t] = r.results || [];
      } catch (e) {
        // 單表查詢失敗就整份失敗：回空表會讓 backup.sh 以為備份成功，
        // 真正要還原時才發現是空的。
        return new Response(JSON.stringify({
          ok: false, error: 'backup_table_failed', table: t,
          message: '備份失敗：' + t + ' 表查詢錯誤'
        }), { status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
    }
    data.counts = {};
    for (const t of tables) data.counts[t] = data.tables[t].length;
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(JSON.stringify(data), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="sub-tracker-backup-' + stamp + '.json"',
        'Cache-Control': 'no-store'
      }
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'server_error', message: String((e && e.message) || e) }), {
      status: 500, headers: { 'Content-Type': 'application/json' }
    });
  }
}
