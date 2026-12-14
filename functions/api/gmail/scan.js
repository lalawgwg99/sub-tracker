/* POST /api/gmail/scan — 掃過去 12 個月收據，解析成候選清單（不寫入 subs）。
 * 流程：冷卻檢查（60 秒）→ 讀帳號 → 解密 refresh token → 換 access token →
 * Gmail list（from:{商家網域} subject:{收據關鍵字} newer_than:12m，最多 100 封）→
 * 逐封抓取解析 → 掃描內去重 → 對照現有 subs 標旗。
 * 回傳：{ candidates:[{...candidate, gmail_message_id, flags}], scanned, matched,
 *   dupCount, unparsedCount }
 * 未解析信件不回傳主旨／寄件者（非收據信的內容不該露出來，QA P0-3）。 */
import { ensureGmailSchema, getAccount, saveAccount, secondsSinceLastScan, markScanStarted } from '../../gmail-store.js';
import {
  gmailSearchQuery
} from '../../gmail-patterns.js';
import { parseReceipt, dedupeCandidates, flagAgainstSubs } from '../../gmail-parse.js';
import { getAccessToken, gmailListMessages, gmailGetMessage } from '../../gmail-oauth.js';
import { encryptToken } from '../../gmail-crypto.js';
import { listSubs } from '../subs.js';
import { requireAuth } from '../../auth.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

const MAX_MESSAGES = 100;
const SCAN_COOLDOWN_SECONDS = 60;

export async function onRequestPost({ env, request }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    const blocked = await ensureGmailSchema(env);
    if (blocked) return blocked;
    const acc = await getAccount(env, auth.user.email);
    if (!acc) {
      return json({ ok: false, error: 'gmail_not_connected', message: '尚未連接 Gmail，請先到「掃描」頁連接' }, 401);
    }
    // 掃描冷卻：同一使用者 60 秒內重複掃描擋下，避免連點打爆 Gmail 配額
    const sinceLast = await secondsSinceLastScan(env, auth.user.email);
    if (sinceLast !== null && sinceLast < SCAN_COOLDOWN_SECONDS) {
      const retryAfter = Math.ceil(SCAN_COOLDOWN_SECONDS - sinceLast);
      return json({
        ok: false, error: 'scan_cooldown',
        message: '掃描太頻繁，請 ' + retryAfter + ' 秒後再試',
        retry_after_seconds: retryAfter
      }, 429);
    }
    await markScanStarted(env, auth.user.email);
    let tok;
    try {
      tok = await getAccessToken(env, request, acc);
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (msg === 'token_key_not_configured') return json({ ok: false, error: 'token_key_not_configured' }, 503);
      if (msg === 'token_decrypt_failed') return json({ ok: false, error: 'token_decrypt_failed', message: 'refresh token 解密失敗（金鑰可能換過），請重新連接 Gmail' }, 500);
      throw e;
    }
    // refresh token 被輪換時更新儲存
    if (tok.newRefreshToken) {
      const enc = await encryptToken(env.GMAIL_TOKEN_KEY, tok.newRefreshToken);
      await saveAccount(env, auth.user.email, acc.email, enc);
    }

    const query = gmailSearchQuery();
    const ids = [];
    let pageToken = null, pages = 0;
    while (ids.length < MAX_MESSAGES && pages < 2) {
      const list = await gmailListMessages(tok.accessToken, query, pageToken);
      (list.messages || []).forEach(function (m) { if (ids.length < MAX_MESSAGES) ids.push(m.id); });
      pageToken = list.nextPageToken || null;
      pages++;
      if (!pageToken) break;
    }

    const subs = await listSubs(env, auth.user.email);
    const candidates = [];
    let unparsedCount = 0;
    let scanned = 0;

    // 分批抓取（每批 10 封平行）
    for (let i = 0; i < ids.length; i += 10) {
      const batch = ids.slice(i, i + 10);
      const results = await Promise.all(batch.map(function (id) {
        return gmailGetMessage(tok.accessToken, id).catch(function () { return null; });
      }));
      for (const msg of results) {
        if (!msg) continue;
        scanned++;
        const c = parseReceipt(msg);
        if (!c) {
          unparsedCount++; // 只計數，不回傳主旨／寄件者（QA P0-3）
          continue;
        }
        c.gmail_message_id = msg.id;
        c.flags = flagAgainstSubs(c, subs);
        candidates.push(c);
      }
    }

    const dd = dedupeCandidates(candidates);
    return json({
      ok: true,
      account_email: acc.email,
      scanned: scanned,
      matched: dd.kept.length,
      dupCount: dd.dupCount,
      candidates: dd.kept,
      unparsedCount: unparsedCount
    });
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (msg === 'gmail_auth_expired') {
      return json({ ok: false, error: 'gmail_auth_expired', message: 'Gmail 授權已失效，請重新連接' }, 401);
    }
    return json({ ok: false, error: 'server_error', message: msg }, 500);
  }
}
