/* 訂閱管家 — Cloudflare Access 身份驗證（擴充性衝刺，第一件）
 *
 * 原理：Cloudflare Access 保護整個 Pages 站時，每個請求都會帶
 * `Cf-Access-Jwt-Assertion` 標頭（Access 簽發的 RS256 JWT）。
 * 這裡用 WebCrypto 對 Access JWKS 驗簽，絕不只信標頭字串。
 *
 * 需要的 Pages 環境變數（Dashboard → Settings → Environment variables）：
 *   CF_ACCESS_TEAM_DOMAIN：Access 團隊網域，例如 lalawgwg99.cloudflareaccess.com
 *   CF_ACCESS_AUD（選用）：Access 應用程式的 AUD，設了就一定驗；沒設只驗簽名＋效期
 *   ACCESS_JWKS_JSON（測試用）：JWKS JSON 字串，測試時注入公鑰；正式環境不要設
 *
 * user_id 就是登入 email（小寫）。沒有 user_id 的請求查不到任何資料。
 */

function b64urlDecode(s) {
  s = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function b64urlEncode(bytes) {
  let bin = '';
  bytes.forEach(function (b) { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function parseJwt(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1])));
    return { header: header, payload: payload, signingInput: parts[0] + '.' + parts[1], signature: b64urlDecode(parts[2]) };
  } catch (e) {
    return null;
  }
}

// 模組層 JWKS 快取（Workers 實例內 1 小時有效，減少對外請求）
let jwksCache = { at: 0, keys: null };

async function fetchJwks(env, force) {
  if (env && env.ACCESS_JWKS_JSON) {
    const j = JSON.parse(env.ACCESS_JWKS_JSON);
    return j.keys || [];
  }
  const team = env && env.CF_ACCESS_TEAM_DOMAIN;
  if (!team) return null; // 沒設團隊網域就無法驗簽
  const now = Date.now();
  if (!force && jwksCache.keys && now - jwksCache.at < 60 * 60 * 1000) return jwksCache.keys;
  const url = 'https://' + team + '/cdn-cgi/access/certs';
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('jwks_fetch_failed');
  const j = await resp.json();
  jwksCache = { at: now, keys: j.keys || [] };
  return jwksCache.keys;
}

// 驗一個 JWT（純邏輯，可單元測試）：回傳 {email} 或 {error}
// opts: {team, aud}；傳入的 keys 為 JWKS keys 陣列
export async function verifyJwtWithKeys(token, keys, opts) {
  opts = opts || {};
  const parsed = parseJwt(token);
  if (!parsed) return { error: 'bad_token' };
  if (parsed.header.alg !== 'RS256') return { error: 'bad_alg' };
  const nowSec = Math.floor(Date.now() / 1000);
  const p = parsed.payload;
  if (!p.exp || nowSec >= p.exp) return { error: 'token_expired' };
  if (p.nbf && nowSec < p.nbf) return { error: 'token_not_yet_valid' };
  if (opts.team && p.iss !== 'https://' + opts.team) return { error: 'bad_issuer' };
  if (opts.aud) {
    const aud = Array.isArray(p.aud) ? p.aud : [p.aud];
    if (aud.indexOf(opts.aud) === -1) return { error: 'bad_audience' };
  }
  if (!p.email || typeof p.email !== 'string') return { error: 'no_email_claim' };
  const jwk = (keys || []).find(function (k) { return k.kid === parsed.header.kid; }) ||
    (keys || []).find(function (k) { return !parsed.header.kid; });
  if (!jwk) return { error: 'unknown_kid' };
  let key;
  try {
    key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  } catch (e) {
    return { error: 'bad_jwk' };
  }
  const ok = await crypto.subtle.verify(
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, key, parsed.signature,
    new TextEncoder().encode(parsed.signingInput)
  );
  if (!ok) return { error: 'bad_signature' };
  return { email: p.email.trim().toLowerCase() };
}

// 從請求驗 Access JWT；回傳 {email} 或 {error, status}
export async function verifyAccessJwt(request, env) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return { error: 'login_required', status: 401 };
  let keys;
  try {
    keys = await fetchJwks(env);
  } catch (e) {
    return { error: 'jwks_fetch_failed', status: 503 };
  }
  if (!keys) return { error: 'access_not_configured', status: 503 };
  const opts = {
    team: env && env.CF_ACCESS_TEAM_DOMAIN,
    aud: env && env.CF_ACCESS_AUD
  };
  let r = await verifyJwtWithKeys(token, keys, opts);
  if (r.error === 'unknown_kid' && !(env && env.ACCESS_JWKS_JSON)) {
    // Access 輪換簽章金鑰時，快取裡還是舊鑰匙：強制重抓 JWKS 再驗一次，
    // 不要讓全站登入壞到快取過期（最長 1 小時）。
    try {
      const fresh = await fetchJwks(env, true);
      if (fresh) r = await verifyJwtWithKeys(token, fresh, opts);
    } catch (e) { /* 重抓失敗就維持 unknown_kid */ }
  }
  if (r.error) return { error: r.error, status: 401 };
  return { email: r.email };
}

// CSRF 防護：狀態變更方法（POST/PUT/PATCH/DELETE）必須帶同源 Origin。
// Access cookie SameSite 預設 None，跨站請求也會帶 cookie；沒有 Origin
// 或 Origin 不同源一律擋。cron service token 走 isCronCall（GET），不受影響。
export function checkSameOrigin(request) {
  const method = String(request.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
  const origin = request.headers.get('Origin');
  let ok = false;
  if (origin) {
    try { ok = new URL(origin).origin === new URL(request.url).origin; } catch (e) { ok = false; }
  }
  if (ok) return null;
  return new Response(JSON.stringify({
    ok: false, error: 'csrf_origin_mismatch',
    message: '跨站請求被擋下（Origin 檢查失敗）'
  }), { status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

// 密鑰比對（避免 === 的逐字元提早結束；長度不同直接 false）
function secretEquals(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// 共用守門員：成功回 {user:{email}}；失敗回 {response}（呼叫端直接 return）
export async function requireAuth(request, env) {
  const csrf = checkSameOrigin(request);
  if (csrf) return { response: csrf };
  const r = await verifyAccessJwt(request, env);
  if (r.error) {
    const status = r.status || 401;
    const msg = r.error === 'login_required'
      ? '請先登入（Cloudflare Access）'
      : r.error === 'access_not_configured'
        ? '尚未設定 CF_ACCESS_TEAM_DOMAIN（見 README 帳號隔離一節）'
        : '登入驗證失敗：' + r.error;
    return {
      response: new Response(JSON.stringify({ ok: false, error: r.error, message: msg }), {
        status: status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      })
    };
  }
  return { user: { email: r.email } };
}

// Cron 系統呼叫認證：只收 Authorization: Bearer <DUE_CRON_SECRET> header。
// 密鑰不走 URL query（會進 log 與瀏覽歷史）。
// 沒有設 DUE_CRON_SECRET 時一律不認（fail closed）
export function isCronCall(request, env) {
  if (!env || !env.DUE_CRON_SECRET) return false;
  const auth = request.headers.get('Authorization') || '';
  return secretEquals(auth, 'Bearer ' + env.DUE_CRON_SECRET);
}

// 備份端點管理員認證：Access JWT 的 email 是 ADMIN_EMAIL，或 Bearer BACKUP_TOKEN
export async function requireAdmin(request, env) {
  const csrf = checkSameOrigin(request);
  if (csrf) return { response: csrf };
  const auth = await verifyAccessJwt(request, env);
  if (!auth.error && env && env.ADMIN_EMAIL &&
      auth.email === String(env.ADMIN_EMAIL).trim().toLowerCase()) {
    return { user: { email: auth.email } };
  }
  if (env && env.BACKUP_TOKEN) {
    // 只收 Authorization header，密鑰不走 URL query
    const h = request.headers.get('Authorization') || '';
    if (secretEquals(h, 'Bearer ' + env.BACKUP_TOKEN)) return { user: { email: 'backup-token' } };
  }
  return {
    response: new Response(JSON.stringify({
      ok: false, error: 'admin_required',
      message: '只有管理員能叫這個端點（Access 登入的管理員 email，或 BACKUP_TOKEN）'
    }), { status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  };
}

export async function sha256Hex(str) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(digest)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}

export function newFeedToken() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return b64urlEncode(b);
}
