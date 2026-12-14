/* GET /api/gmail/callback — OAuth 回調：驗 state、換 token、加密存 refresh token。
 * 成功後導回 App 的 #scan（前端掃描區）；失敗回 JSON 錯誤，不跳轉。 */
import { ensureGmailSchema, consumeState, saveAccount } from '../../gmail-store.js';
import { oauthConfigured, exchangeCode, gmailGetProfile } from '../../gmail-oauth.js';
import { encryptToken } from '../../gmail-crypto.js';
import { requireAuth } from '../../auth.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

export async function onRequestGet({ env, request }) {
  try {
    // Google 回調走瀏覽器，Access 保護下瀏覽器帶 Access 會話，標頭會一併回來
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    if (!oauthConfigured(env)) {
      return json({ ok: false, error: 'oauth_not_configured' }, 503);
    }
    if (!env.GMAIL_TOKEN_KEY) {
      return json({ ok: false, error: 'token_key_not_configured', message: '尚未設定 GMAIL_TOKEN_KEY（refresh token 加密金鑰）' }, 503);
    }
    const url = new URL(request.url);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const err = url.searchParams.get('error');
    if (err) return json({ ok: false, error: 'oauth_denied', message: err }, 400);
    if (!code || !state) return json({ ok: false, error: 'bad_callback' }, 400);

    const blocked = await ensureGmailSchema(env);
    if (blocked) return blocked;
    const okState = await consumeState(env, state, auth.user.email);
    if (!okState) return json({ ok: false, error: 'bad_state', message: 'state 驗證失敗或已逾時，請重新連接' }, 400);

    const tokens = await exchangeCode(env, request, code);
    if (!tokens.refresh_token) {
      return json({ ok: false, error: 'no_refresh_token', message: 'Google 未回傳 refresh token（請確認授權時有勾選離線存取）' }, 500);
    }
    const profile = await gmailGetProfile(tokens.access_token);
    const enc = await encryptToken(env.GMAIL_TOKEN_KEY, tokens.refresh_token);
    await saveAccount(env, auth.user.email, profile.emailAddress || '', enc);
    return Response.redirect(url.origin + '/app/#scan', 302);
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
