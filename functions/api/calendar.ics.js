/* 繳費管家 — GET /api/calendar.ics 行事曆同步（第二批，v3 改身份）
 * 把使用中訂閱的下次扣款日輸出成 .ics：每筆一個 VEVENT，含名稱、金額、到期日，提前 1 天提醒。
 * 內容由 logic.js 的 buildICS 純函數產生；不存任何行事曆帳號密碼。
 * 身份兩種（行事曆 App 送不出 Access JWT，所以多一條路）：
 *   1. Cloudflare Access JWT（瀏覽器下載 .ics 時）
 *   2. ?token=<個人行事曆權杖>（webcal:// 訂閱時；權杖只存雜湊，見 /api/account/feed-token）
 * 沒有 D1 綁定時回 500 JSON（錯誤碼 db_not_bound），不拋例外。
 */
import { buildICS } from '../logic.js';
import { taipeiTodayStr } from '../reminder.js';
import { ensureSchema, listSubs } from './subs.js';
import { verifyAccessJwt, sha256Hex } from '../auth.js';

export async function resolveFeedUser(request, env) {
  const auth = await verifyAccessJwt(request, env);
  if (!auth.error) return auth.email;
  try {
    const url = new URL(request.url);
    const token = url.searchParams.get('token');
    if (token) {
      const hash = await sha256Hex(token);
      const row = await env.DB.prepare(
        'SELECT user_id FROM user_feed_tokens WHERE token_hash = ?'
      ).bind(hash).first();
      if (row) return row.user_id;
    }
  } catch (e) { /* ignore */ }
  return null;
}

export async function onRequestGet({ env, request }) {
  // 匿名且沒帶任何憑證：直接 401，不跑 schema DDL（防未授權額度放大）
  const hasJwt = Boolean(request.headers.get('Cf-Access-Jwt-Assertion'));
  let hasToken = false;
  try { hasToken = Boolean(new URL(request.url).searchParams.get('token')); } catch (e) { /* ignore */ }
  if (!hasJwt && !hasToken) {
    return new Response(JSON.stringify({
      ok: false, error: 'login_required',
      message: '請先登入（Cloudflare Access），或用個人行事曆權杖訂閱（?token=<redacted>'
    }), { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  const err = await ensureSchema(env);
  if (err) return err;
  const userId = await resolveFeedUser(request, env);
  if (!userId) {
    return new Response(JSON.stringify({
      ok: false, error: 'login_required',
      message: '請先登入（Cloudflare Access），或用個人行事曆權杖訂閱（?token=…）'
    }), { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  const subs = await listSubs(env, userId);
  const ics = buildICS(subs, taipeiTodayStr());
  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="subscriptions.ics"',
      'Cache-Control': 'no-store'
    }
  });
}
