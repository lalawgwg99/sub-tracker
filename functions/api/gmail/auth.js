/* GET /api/gmail/auth — 開始 Gmail 唯讀授權（OAuth）
 * 憑證未設定時回 JSON oauth_not_configured，不跳轉、不編造授權網址。
 * redirect_uri 由當次請求 origin 動態組成（正式站為
 * https://sub-tracker-83g.pages.dev/api/gmail/callback，須先在 Google Cloud Console 註冊）。 */
import { ensureGmailSchema, saveState, cleanupStates } from '../../gmail-store.js';
import { oauthConfigured, authUrl } from '../../gmail-oauth.js';
import { requireAuth } from '../../auth.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

function randomState() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
}

export async function onRequestGet({ env, request }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    if (!oauthConfigured(env)) {
      return json({ ok: false, error: 'oauth_not_configured', message: '尚未設定 GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET（由榮德在 Google Cloud 建好後寫入 Pages 環境變數）' }, 503);
    }
    const blocked = await ensureGmailSchema(env);
    if (blocked) return blocked;
    await cleanupStates(env);
    const state = randomState();
    await saveState(env, state, auth.user.email);
    return Response.redirect(authUrl(env, request, state), 302);
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
