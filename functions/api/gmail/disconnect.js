/* POST /api/gmail/disconnect — 中斷 Gmail 連接
 * 先向 Google 撤銷授權（revoke refresh token），再刪 D1 裡的 token。
 * revoke 失敗不擋流程（本地照刪），但記錄 log 並在回傳標示 revoked:false，
 * 讓前端能提示使用者自行到 Google 權限頁確認（QA P1-9）。 */
import { ensureGmailSchema, getAccount, deleteAccount } from '../../gmail-store.js';
import { revokeToken } from '../../gmail-oauth.js';
import { decryptToken } from '../../gmail-crypto.js';
import { requireAuth } from '../../auth.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

export async function onRequestPost({ env, request }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    const blocked = await ensureGmailSchema(env);
    if (blocked) return blocked;
    const acc = await getAccount(env, auth.user.email);
    let revoked = false;
    if (acc && env.GMAIL_TOKEN_KEY) {
      try {
        const refreshToken = await decryptToken(env.GMAIL_TOKEN_KEY, acc.iv, acc.refresh_token_enc);
        await revokeToken(refreshToken);
        revoked = true;
      } catch (e) {
        console.error('gmail revoke failed for', auth.user.email, String((e && e.message) || e));
      }
    }
    await deleteAccount(env, auth.user.email);
    return json({ ok: true, revoked: revoked });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
