/* 訂閱管家 — POST /api/account/delete-all 一鍵刪除全部資料（§4）
 * v3：只刪該 user 自己的 subs、price_history、scan_candidates、Gmail token、
 * 行事曆訂閱權杖。不留備份、不問理由。前端按之前要二次確認。
 */
import { ensureSchema, deleteAllData } from '../subs.js';
import { requireAuth } from '../../auth.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });

export async function onRequestPost({ env, request }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    const blocked = await ensureSchema(env);
    if (blocked) return blocked;
    let body = {};
    try { body = await request.json(); } catch (e) { body = {}; }
    // 要求明確確認字串，避免誤觸
    if (body.confirm !== 'DELETE_ALL') {
      return json({ ok: false, error: 'confirm_required', message: '請傳 confirm=DELETE_ALL' }, 400);
    }
    const r = await deleteAllData(env, auth.user.email);
    if (!r.ok) {
      return json({
        ok: false, error: 'delete_failed', failed: r.failed,
        message: '部分資料刪除失敗，請稍後再試（未刪除：' + (r.failed || []).join('、') + '）'
      }, 500);
    }
    return json({ ok: true, deleted: true });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
