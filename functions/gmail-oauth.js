/* 訂閱管家 — Gmail OAuth 與 Gmail API 呼叫
 * 憑證全部走 Pages 環境變數：GOOGLE_CLIENT_ID、GOOGLE_CLIENT_SECRET、GMAIL_TOKEN_KEY。
 * redirect_uri 不寫死：每次從當次請求的 origin 動態組成
 * （正式站註冊值：https://sub-tracker-83g.pages.dev/api/gmail/callback，
 *  由榮德在 Google Cloud Console 註冊，程式不代為決定）。
 */
import { decryptToken } from './gmail-crypto.js';

export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

export function redirectUri(request) {
  return new URL(request.url).origin + '/api/gmail/callback';
}

export function oauthConfigured(env) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function authUrl(env, request, state) {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  u.searchParams.set('redirect_uri', redirectUri(request));
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', GMAIL_SCOPE);
  u.searchParams.set('access_type', 'offline');
  u.searchParams.set('prompt', 'consent');
  u.searchParams.set('state', state);
  return u.toString();
}

async function tokenPost(env, request, params) {
  const body = new URLSearchParams(params);
  body.set('client_id', env.GOOGLE_CLIENT_ID);
  body.set('client_secret', env.GOOGLE_CLIENT_SECRET);
  body.set('redirect_uri', redirectUri(request));
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  const j = await resp.json().catch(function () { return {}; });
  if (!resp.ok) {
    throw new Error('token_exchange_failed: ' + (j.error_description || j.error || resp.status));
  }
  return j;
}

export async function exchangeCode(env, request, code) {
  return tokenPost(env, request, { grant_type: 'authorization_code', code: code });
}

export async function refreshAccessToken(env, request, refreshToken) {
  const j = await tokenPost(env, request, { grant_type: 'refresh_token', refresh_token: refreshToken });
  return j; // { access_token, expires_in, refresh_token?（輪換時才有） }
}

/* 以儲存的帳號換 access token；token 失效（401）時丟出 gmail_auth_expired */
export async function getAccessToken(env, request, account) {
  if (!env.GMAIL_TOKEN_KEY) throw new Error('token_key_not_configured');
  let refreshToken;
  try {
    refreshToken = await decryptToken(env.GMAIL_TOKEN_KEY, account.iv, account.refresh_token_enc);
  } catch (e) {
    throw new Error('token_decrypt_failed');
  }
  const j = await refreshAccessToken(env, request, refreshToken);
  return { accessToken: j.access_token, newRefreshToken: j.refresh_token || null, refreshToken: refreshToken };
}

/* 撤銷 Google 授權（中斷連接時呼叫，QA P1-9）。
 * 用 refresh token 撤銷會一併失效 access token；失敗丟錯由呼叫端記錄，
 * 不擋中斷流程（本地 token 照刪）。 */
export async function revokeToken(refreshToken) {
  const resp = await fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: refreshToken }).toString()
  });
  if (!resp.ok) throw new Error('revoke_failed: ' + resp.status);
  return true;
}

function gmailHeaders(accessToken) {
  return { 'Authorization': 'Bearer ' + accessToken, 'Accept': 'application/json' };
}

export async function gmailListMessages(accessToken, query, pageToken) {
  const u = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
  u.searchParams.set('q', query);
  u.searchParams.set('maxResults', '50');
  if (pageToken) u.searchParams.set('pageToken', pageToken);
  const resp = await fetch(u.toString(), { headers: gmailHeaders(accessToken) });
  if (resp.status === 401) throw new Error('gmail_auth_expired');
  const j = await resp.json().catch(function () { return {}; });
  if (!resp.ok) throw new Error('gmail_list_failed: ' + (j.error && j.error.message ? j.error.message : resp.status));
  return j;
}

export async function gmailGetProfile(accessToken) {
  const resp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: gmailHeaders(accessToken)
  });
  if (resp.status === 401) throw new Error('gmail_auth_expired');
  const j = await resp.json().catch(function () { return {}; });
  if (!resp.ok) throw new Error('gmail_profile_failed');
  return j; // { emailAddress, messagesTotal, threadsTotal }
}

/* 抓單封信全文（headers + text/plain，退而求其次 text/html 去標籤）。
 * 只回傳解析所需欄位；呼叫端不得保存 body 全文。 */
function b64urlDecode(s) {
  const norm = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(norm + '='.repeat((4 - (norm.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<(br|p|div|tr|li|h\d)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n');
}

function collectBodyParts(part, out) {
  if (!part) return;
  if (part.body && part.body.data) {
    if (part.mimeType === 'text/plain') out.plain.push(b64urlDecode(part.body.data));
    else if (part.mimeType === 'text/html') out.html.push(stripHtml(b64urlDecode(part.body.data)));
  }
  if (part.parts) part.parts.forEach(function (p) { collectBodyParts(p, out); });
}

function findBodyText(part) {
  const out = { plain: [], html: [] };
  collectBodyParts(part, out);
  const longest = function (arr) {
    return arr.reduce(function (a, b) { return b.length > a.length ? b : a; }, '');
  };
  const plain = longest(out.plain);
  const html = longest(out.html);
  // text/plain 常是「請用瀏覽器查看」stub，太短就改用 HTML 版（QA P2-7）
  return plain.length >= 200 ? plain : (html.length > plain.length ? html : plain);
}

function headerOf(headers, name) {
  const h = (headers || []).find(function (x) { return x.name.toLowerCase() === name.toLowerCase(); });
  return h ? h.value : '';
}

function toDateStr(dateHeader) {
  const t = Date.parse(dateHeader || '');
  if (isNaN(t)) return null;
  // 以台北時間（UTC+8）計日，避免台灣凌晨的信被 UTC 換算差一天
  const d = new Date(t + 8 * 60 * 60 * 1000);
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}

export async function gmailGetMessage(accessToken, id) {
  const resp = await fetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/' + encodeURIComponent(id) + '?format=full',
    { headers: gmailHeaders(accessToken) }
  );
  if (resp.status === 401) throw new Error('gmail_auth_expired');
  const j = await resp.json().catch(function () { return {}; });
  if (!resp.ok) throw new Error('gmail_get_failed: ' + id);
  return {
    id: j.id,
    from: headerOf(j.payload && j.payload.headers, 'From'),
    subject: headerOf(j.payload && j.payload.headers, 'Subject'),
    date: toDateStr(headerOf(j.payload && j.payload.headers, 'Date')),
    body: findBodyText(j.payload).slice(0, 20000) // 解析用上限，不保存
  };
}
