/* GET  /api/account/referral        → 我的邀請碼、已邀人數、解鎖階級、項目上限
 * POST /api/account/referral {code} → 被邀者登入後認領（只記一次） */
import { requireAuth } from '../../auth.js';
import { ensureSchema } from '../subs.js';
import { getOrCreateCode, invitedCount, claimReferral, capFor, tierFor, FREE_CAP, TIER1_CAP } from '../../referral.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
});

function isAdmin(env, email) {
  return !!(env.ADMIN_EMAIL && email && env.ADMIN_EMAIL.trim().toLowerCase() === email.toLowerCase());
}

export async function onRequestGet({ env, request }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.response) return auth.response;
    const blocked = await ensureSchema(env);
    if (blocked) return blocked;
    const code = await getOrCreateCode(env, auth.user.email);
    const invited = await invitedCount(env, auth.user.email);
    const cap = capFor(invited, isAdmin(env, auth.user.email));
    return json({ ok: true, code, invited, tier: tierFor(invited),
      cap: cap === Infinity ? null : cap, freeCap: FREE_CAP, tier1Cap: TIER1_CAP });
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
    const body = await request.json().catch(() => ({}));
    const r = await claimReferral(env, auth.user.email, body.code);
    return json({ ok: r.ok, reason: r.reason || null });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
