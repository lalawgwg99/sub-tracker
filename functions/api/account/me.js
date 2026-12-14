/* 訂閱管家 — GET /api/account/me 取得目前登入身份（v3）
 * 回傳 Access JWT 裡的 email；未登入回 401 login_required。
 * 前端用它顯示「已登入：xxx@…」，未登入顯示「請先登入」。
 * 首次登入時順便做 legacy 認領（該 user 名下無資料才認領，只一次）。 */
import { requireAuth } from '../../auth.js';
import { ensureSchema, claimLegacyData } from '../subs.js';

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
    const claim = await claimLegacyData(env, auth.user.email);
    return json({ ok: true, email: auth.user.email, claimed: claim.claimed });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
