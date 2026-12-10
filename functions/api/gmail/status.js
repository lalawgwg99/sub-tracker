/* GET /api/gmail/status — 是否已連接 Gmail（不回傳任何 token） */
import { ensureGmailSchema, getAccount } from '../../gmail-store.js';
import { requireAuth } from '../../auth.js';
import { oauthConfigured } from '../../gmail-oauth.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

export async function onRequestGet({ env, request }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    const blocked = await ensureGmailSchema(env);
    if (blocked) return blocked;
    const acc = await getAccount(env, auth.user.email);
    return json({
      ok: true,
      connected: Boolean(acc),
      email: acc ? acc.email : null,
      connected_at: acc ? acc.updated_at : null,
      oauth_configured: oauthConfigured(env),
      token_key_configured: Boolean(env.GMAIL_TOKEN_KEY)
    });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
