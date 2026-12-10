/* 訂閱管家 — GET /api/calendar.ics 行事曆同步（第二批）
 * 把使用中訂閱的下次扣款日輸出成 .ics：每筆一個 VEVENT，含名稱、金額、到期日，提前 1 天提醒。
 * 內容由 logic.js 的 buildICS 純函數產生；不存任何行事曆帳號密碼，
 * 訂閱端用 webcal:// 訂閱，行事曆 App 定期自己來抓。
 * 沒有 D1 綁定時回 500 JSON（錯誤碼 db_not_bound），不拋例外。
 */
import { buildICS, todayStr } from '../logic.js';
import { ensureSchema, listSubs } from './subs.js';

export async function onRequestGet({ env }) {
  const err = await ensureSchema(env);
  if (err) return err;
  const subs = await listSubs(env);
  const ics = buildICS(subs, todayStr());
  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="subscriptions.ics"',
      'Cache-Control': 'no-store'
    }
  });
}
