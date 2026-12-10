/* POST /api/gmail/disconnect — 中斷 Gmail 連接（刪除儲存的 refresh token） */
import { ensureGmailSchema, deleteAccount } from '../../gmail-store.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

export async function onRequestPost({ env }) {
  try {
    const blocked = await ensureGmailSchema(env);
    if (blocked) return blocked;
    await deleteAccount(env);
    return json({ ok: true });
  } catch (e) {
    return json({ ok: false, error: 'server_error', message: String((e && e.message) || e) }, 500);
  }
}
