/* 訂閱管家 — 行事曆訂閱權杖（v3）
 * 問題：行事曆 App（Apple／Google／Outlook）用 webcal:// 訂閱 .ics 時，
 * 送不出 Cloudflare Access JWT；直接保護的 /api/calendar.ics 會被擋在登入頁。
 * 解法：每位使用者一組個人權杖（只存 SHA-256 雜湊），訂閱網址帶 ?token=…。
 *   POST   /api/account/feed-token：建立／輪換權杖，回傳 token 一次（只顯示一次）
 *   GET    /api/account/feed-token：查詢是否已有權杖（不回傳 token）
 *   DELETE /api/account/feed-token：撤銷權杖
 * 權杖外洩就輪換或撤銷；一鍵刪除全部資料時一併清除。
 */
import { ensureSchema } from '../subs.js';
import { requireAuth, newFeedToken, sha256Hex } from '../../auth.js';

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
    const row = await env.DB.prepare(
      'SELECT user_id FROM user_feed_tokens WHERE user_id = ?'
    ).bind(auth.user.email).first();
    return json({ ok: true, has_token: Boolean(row) });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}

export async function onRequestPost({ env, request }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    const blocked = await ensureSchema(env);
    if (blocked) return blocked;
    const token = newFeedToken();
    const hash = await sha256Hex(token);
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO user_feed_tokens (user_id, token_hash, created_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash, created_at=excluded.created_at`
    ).bind(auth.user.email, hash, now).run();
    return json({ ok: true, token: token, note: '只顯示一次，請立即存好；遺失請重新建立' });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}

export async function onRequestDelete({ env, request }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    const blocked = await ensureSchema(env);
    if (blocked) return blocked;
    await env.DB.prepare('DELETE FROM user_feed_tokens WHERE user_id = ?').bind(auth.user.email).run();
    return json({ ok: true, revoked: true });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
