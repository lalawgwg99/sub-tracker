/* POST /api/gmail/import — 使用者勾選確認後才匯入 subs（絕不自動寫入）。
 * body: { items: [candidate, ...] }（candidate 為 /api/gmail/scan 回傳的物件）。
 * 每筆檢查：(1) 欄位驗證（走 createSub）(2) 同 gmail_message_id 已匯入過 → skip:already_imported
 * (3) 已有使用中同名訂閱 → skip:already_active（避免重複建檔；金額異動請到清單編輯）。
 * 回傳逐筆結果 { imported:[{id,name}], skipped:[{name, reason}] }。 */
import { ensureGmailSchema } from '../../gmail-store.js';
import { createSub } from '../subs.js';
import { requireAuth } from '../../auth.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

export async function onRequestPost({ env, request }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    const blocked = await ensureGmailSchema(env);
    if (blocked) return blocked;
    let body = {};
    try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'bad_json' }, 400); }
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) return json({ ok: false, error: 'empty' }, 400);
    if (items.length > 100) return json({ ok: false, error: 'too_many' }, 400);

    const imported = [];
    const skipped = [];
    for (const it of items) {
      const msgId = String(it.gmail_message_id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
      if (msgId) {
        const dup = await env.DB.prepare(
          'SELECT id FROM subs WHERE source_ref = ? AND user_id = ?'
        ).bind(msgId, auth.user.email).first();
        if (dup) { skipped.push({ name: it.name, reason: 'already_imported' }); continue; }
      }
      const same = await env.DB.prepare(
        "SELECT id, amount FROM subs WHERE name = ? AND status IN ('active','trial','paused') AND user_id = ?"
      ).bind(String(it.name || '').trim(), auth.user.email).first();
      if (same) { skipped.push({ name: it.name, reason: 'already_active' }); continue; }

      const r = await createSub(env, auth.user.email, {
        name: it.name,
        type: it.type || 'subscription',
        amount: it.amount,
        currency: it.currency,
        cycle: it.cycle,
        cycle_days: it.cycle_days || 30,
        first_billing: it.first_billing,
        status: it.status || 'active',
        trial_end: it.trial_end || null,
        category: it.category || '',
        pay_method: 'Gmail 掃描',
        note: it.kind === 'trial_ending' ? '由 Gmail 收據掃描匯入（試用到期信）'
          : it.kind === 'price_change' ? '由 Gmail 收據掃描匯入（價格異動信）'
          : '由 Gmail 收據掃描匯入'
      });
      if (r.error) { skipped.push({ name: it.name, reason: r.error }); continue; }
      if (msgId) {
        await env.DB.prepare(
          "UPDATE subs SET source = 'gmail', source_ref = ? WHERE id = ? AND user_id = ?"
        ).bind(msgId, r.row.id, auth.user.email).run();
        r.row.source = 'gmail';
        r.row.source_ref = msgId;
      }
      imported.push({ id: r.row.id, name: r.row.name, amount: r.row.amount, currency: r.row.currency });
    }
    return json({ ok: true, imported: imported, skipped: skipped });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
