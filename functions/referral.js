/* 分享解鎖（2026-12-17 榮德定案：不收費，分享引流）
 * 免費版項目上限 20 筆；邀 1 人登入 → 40 筆；邀 3 人 → 不限（防濫用硬上限 500 仍在）。
 * 核心清單與到期提醒永遠免費，只鎖項目數。站長本人不限。 */
export const FREE_CAP = 20;
export const TIER1_CAP = 40;
export const TIER1_INVITES = 1;
export const TIER2_INVITES = 3;

export function capFor(invitedCount, isAdmin) {
  if (isAdmin) return Infinity;
  if (invitedCount >= TIER2_INVITES) return Infinity;
  if (invitedCount >= TIER1_INVITES) return TIER1_CAP;
  return FREE_CAP;
}
export function tierFor(invitedCount) {
  if (invitedCount >= TIER2_INVITES) return 2;
  if (invitedCount >= TIER1_INVITES) return 1;
  return 0;
}

const done = new WeakSet();
export async function ensureReferralSchema(env) {
  if (done.has(env.DB)) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS invite_codes (
    user_id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS referrals (
    invitee TEXT PRIMARY KEY, inviter TEXT NOT NULL, created_at TEXT NOT NULL)`).run();
  done.add(env.DB);
}

function randomCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const buf = new Uint8Array(8);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => chars[b % chars.length]).join('');
}

export async function getOrCreateCode(env, userId) {
  await ensureReferralSchema(env);
  const row = await env.DB.prepare('SELECT code FROM invite_codes WHERE user_id = ?').bind(userId).first();
  if (row) return row.code;
  for (let i = 0; i < 5; i++) {
    const code = randomCode();
    try {
      await env.DB.prepare('INSERT INTO invite_codes (user_id, code, created_at) VALUES (?, ?, ?)')
        .bind(userId, code, new Date().toISOString()).run();
      return code;
    } catch (e) { /* code 撞號或併發，重試 */ 
      const again = await env.DB.prepare('SELECT code FROM invite_codes WHERE user_id = ?').bind(userId).first();
      if (again) return again.code;
    }
  }
  throw new Error('invite_code_failed');
}

export async function invitedCount(env, userId) {
  await ensureReferralSchema(env);
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM referrals WHERE inviter = ?').bind(userId).first();
  return r ? r.n : 0;
}

/* 被邀者登入後認領：invitee 只能被記一次、不能邀自己、code 必須存在 */
export async function claimReferral(env, invitee, code) {
  await ensureReferralSchema(env);
  const clean = String(code || '').trim().toLowerCase();
  if (!/^[a-z0-9]{8}$/.test(clean)) return { ok: false, reason: 'bad_code' };
  const row = await env.DB.prepare('SELECT user_id FROM invite_codes WHERE code = ?').bind(clean).first();
  if (!row) return { ok: false, reason: 'unknown_code' };
  if (row.user_id === invitee) return { ok: false, reason: 'self' };
  try {
    await env.DB.prepare('INSERT INTO referrals (invitee, inviter, created_at) VALUES (?, ?, ?)')
      .bind(invitee, row.user_id, new Date().toISOString()).run();
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: 'already_claimed' };
  }
}
