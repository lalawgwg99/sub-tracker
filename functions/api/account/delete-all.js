/* 訂閱管家 — POST /api/account/delete-all 一鍵刪除全部資料（§4）
 * 刪 subs、price_history、scan_candidates、Gmail token（gmail_accounts、gmail_oauth_state）。
 * 不留備份、不問理由。前端按之前要二次確認。
 */
import { ensureSchema, deleteAllData } from '../subs.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });

export async function onRequestPost({ env, request }) {
  try {
    const blocked = await ensureSchema(env);
    if (blocked) return blocked;
    let body = {};
    try { body = await request.json(); } catch (e) { body = {}; }
    // 要求明確確認字串，避免誤觸
    if (body.confirm !== 'DELETE_ALL') {
      return json({ ok: false, error: 'confirm_required', message: '請傳 confirm=DELETE_ALL' }, 400);
    }
    await deleteAllData(env);
    return json({ ok: true, deleted: true });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
