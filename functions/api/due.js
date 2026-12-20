/* 繳費管家 — GET /api/due 到期提醒（v3：帳號隔離＋分批前置）
 * 按每筆 type 與 remind_days 發（§5）：
 *   訂閱／信用卡／生活帳單 7,3,1,0；貸款保險 14,7,3；年度稅費 30,14,7
 * 逾期再提醒一次；手動繳的繳完打勾就停（見 logic.js getDue）。
 *
 * 兩種模式（v3）：
 *   A. 使用者模式：帶 Cloudflare Access JWT，只算該 user 自己的到期，
 *      唯讀回 JSON、不寄信（寄信只留系統模式，避免登入者反覆呼叫燒額度）。
 *   B. 系統模式：cron 排程帶 DUE_CRON_SECRET（只收 Authorization Bearer header），
 *      逐 user 算到期、逐 user 寄信；回應只給計數，不回任何人的到期明細。
 *      （分批 cursor 與額度守門在第二件補；本件先把按 user 拆開。）
 * 兩種都不是 → 401 login_required。沒設 Resend 只回 JSON，不影響排程打卡。
 */
import { getDue, toTWD, installmentSummary, isInstallment } from '../logic.js';
import { ensureSchema, listSubs } from './subs.js';
import { verifyAccessJwt, isCronCall } from '../auth.js';
import {
  ensureReminderSchema, selectBatchUsers, quotaAllows, todayRunId, taipeiTodayStr,
  getRun, saveRun, getSentToday, getSentUserIds, getDeferredUserIds, logReminder, BATCH_SIZE
} from '../reminder.js';

function money(n) {
  return 'NT$' + Math.round(n).toLocaleString('en-US');
}

function moneyOf(s) {
  if (!s.amount) return '依帳單';
  return s.currency === 'USD' ? 'US$' + s.amount : money(s.amount);
}

function typeLabel(type) {
  return { subscription: '訂閱', credit_card: '信用卡', bill: '生活帳單', loan_insurance: '貸款保險', tax: '年度稅費' }[type] || '訂閱';
}

function cycleLabel(cycle) {
  return { weekly: '週', monthly: '月', bimonthly: '每 2 個月', quarterly: '季', halfyear: '半年', yearly: '年', custom: '自訂' }[cycle] || '月';
}

function actionLabel(s) {
  return s.payment_mode === 'manual' ? '去繳費' : '等扣款';
}

function lineFor(it) {
  const s = it.sub;
  const when = it.daysLeft === 0 ? '今天' : it.daysLeft < 0 ? '逾期 ' + (-it.daysLeft) + ' 天' : it.daysLeft + ' 天後';
  let amount = moneyOf(s);
  let extra = '';
  if (isInstallment(s)) {
    const sum = installmentSummary(s);
    amount = money(sum.each) + '/期';
    extra = '（' + (sum.isLast ? '最後一期，' : '') + '剩 ' + sum.remainingCount + ' 期 ' + money(sum.remainingAmount) + '）';
    if (s.min_payment !== null && s.min_payment !== undefined && s.min_payment !== '') {
      extra += '；最低應繳 ' + money(s.min_payment) + '，只繳最低會生利息';
    }
  } else if (s.type === 'credit_card' && s.min_payment !== null && s.min_payment !== undefined && s.min_payment !== '') {
    extra = '；最低應繳 ' + money(s.min_payment) + '，只繳最低會生利息';
  }
  return `・${s.name}（${typeLabel(s.type)}）：${it.date}（${when}）${amount}${extra} — ${actionLabel(s)}`;
}

function buildText(due, today) {
  const lines = ['到期提醒（' + today + '）', ''];
  if (due.overdue.length) {
    lines.push('■ 已逾期（再提醒一次）：');
    due.overdue.forEach(function (it) { lines.push(lineFor(it)); });
    lines.push('');
  }
  if (due.trialEnding.length) {
    lines.push('■ 試用即將到期（3 天內）：');
    due.trialEnding.forEach(function (it) {
      const s = it.sub;
      lines.push(`・${s.name}：試用 ${s.trial_end} 到期（剩 ${it.daysLeft} 天），之後 ${moneyOf(s)}/${cycleLabel(s.cycle)} 扣款`);
    });
    lines.push('');
  }
  const upcoming = due.remindNow.filter(function (it) { return it.kind === 'remind'; });
  if (upcoming.length) {
    lines.push('■ 今天提醒（依各筆提醒天數）：');
    upcoming.forEach(function (it) { lines.push(lineFor(it)); });
    lines.push('');
  }
  lines.push('USD 以 1:32 換算為估算值。');
  return lines.join('\n');
}

async function sendResendEmail(env, to, subject, text) {
  if (!env.RESEND_API_KEY || !to) {
    return { sent: false, reason: 'missing_config' };
  }
  const from = env.RESEND_FROM || '繳費管家 <onboarding@resend.dev>';
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ from: from, to: [to], subject: subject, text: text })
    });
    let detail = null;
    try { detail = await resp.json(); } catch (e) { /* ignore */ }
    return { sent: resp.ok, status: resp.status, detail: detail };
  } catch (e) {
    return { sent: false, reason: 'fetch_error', detail: String(e) };
  }
}

// 算一位使用者的到期（不寄信）；回傳 {due, count}
async function computeDue(env, userId, today) {
  const subs = await listSubs(env, userId);
  const due = getDue(subs, today);
  const count = due.remindNow.length + due.trialEnding.length;
  return { due: due, count: count };
}

async function sendDueEmail(env, userId, today, r) {
  const subject = '' + today + ' 到期提醒（' + r.count + ' 筆）';
  const to = userId === 'legacy' ? (env.REMIND_EMAIL || '') : userId;
  return sendResendEmail(env, to, subject, buildText(r.due, today));
}

export async function onRequestGet({ env, request }) {
  try {
    const blocked = await ensureSchema(env);
    if (blocked) return blocked;
    const today = taipeiTodayStr();

    // A. 使用者模式：只算自己的，唯讀不寄信
    const auth = await verifyAccessJwt(request, env);
    if (!auth.error) {
      const r = await computeDue(env, auth.email, today);
      return new Response(JSON.stringify({
        ok: true,
        mode: 'user',
        today: today,
        dueSoon: r.due.dueSoon,
        trialEnding: r.due.trialEnding,
        remindNow: r.due.remindNow,
        overdue: r.due.overdue,
        email: { sent: false, reason: 'user_mode_readonly' }
      }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    // B. 系統模式：cron 帶密鑰，分批處理（第二件）
    //   一次最多 50 個 user，進度寫 reminder_runs（run_id＝當天日期）；
    //   每次呼叫自動從上次停的地方繼續，?cursor= 可手動指定起點。
    //   每天寄到 90 封就停（上限 100 封，留 10 封緩衝）；沒寄成的記 deferred，
    //   游標停在最後處理完的那個 user，下次呼叫／隔天繼續。
    //   回應只給計數，不回任何人的到期明細。
    if (isCronCall(request, env)) {
      const remErr = await ensureReminderSchema(env);
      if (remErr) return remErr;
      const runId = todayRunId(today);
      const url = new URL(request.url);
      const cursorParam = url.searchParams.get('cursor');
      const run = await getRun(env, runId);
      const users = await env.DB.prepare(
        'SELECT DISTINCT user_id FROM subs ORDER BY user_id'
      ).all();
      const ids = (users.results || []).map(function (x) { return x.user_id; });
      const startCursor = cursorParam !== null ? cursorParam : (run ? run.last_user_id : '');
      const sel = selectBatchUsers(ids, startCursor, BATCH_SIZE);
      let sentToday = await getSentToday(env, today);
      let runSent = run ? run.sent_count : 0;
      let sentThisCall = 0;
      let processed = 0;
      let lastProcessed = startCursor;
      let quotaStopped = false;
      const deferred = [];
      // 去重以 log 為準：今天已寄過的人，游標怎麼跳都不重寄
      const sentIds = await getSentUserIds(env, runId);
      const deferredIds = new Set(await getDeferredUserIds(env, runId));

      async function handleUser(uid) {
        // 回傳 'sent' | 'deferred' | 'no_due' | 'already_sent' | 'quota'
        if (sentIds.has(uid)) return 'already_sent';
        const r = await computeDue(env, uid, today);
        if (r.count === 0) {
          await logReminder(env, runId, uid, 0, 'no_due');
          return 'no_due';
        }
        if (!quotaAllows(sentToday)) {
          // 配額停寄也要記 deferred（同一人同日只記一次），不靜默丟掉
          if (!deferredIds.has(uid)) {
            await logReminder(env, runId, uid, 0, 'deferred');
            deferredIds.add(uid);
          }
          deferred.push(uid);
          return 'quota';
        }
        const email = await sendDueEmail(env, uid, today, r);
        if (email.sent) {
          sentToday++; runSent++; sentThisCall++;
          sentIds.add(uid);
          deferredIds.delete(uid);
          await logReminder(env, runId, uid, 1, 'sent');
          return 'sent';
        }
        // 寄失敗：記 deferred，同日補觸發會重試（見下方重試段）
        await logReminder(env, runId, uid, 0, 'deferred');
        deferredIds.add(uid);
        deferred.push(uid);
        return 'deferred';
      }

      for (const uid of sel.batch) {
        const st = await handleUser(uid);
        processed++;
        lastProcessed = uid;
        if (st === 'quota') quotaStopped = true;
      }

      // 重試段：主掃描到尾（或本批已含全部）後，同日 deferred 未寄成功的人
      // 再試一次；配額已滿就停在 deferred 狀態，回應如實揭露。
      let pendingDeferred = Array.from(deferredIds);
      if (sel.done && pendingDeferred.length) {
        for (const uid of pendingDeferred.slice(0, BATCH_SIZE)) {
          if (sel.batch.indexOf(uid) !== -1) continue; // 本批剛處理過
          const st = await handleUser(uid);
          processed++;
          if (st === 'quota') quotaStopped = true;
        }
        pendingDeferred = Array.from(deferredIds);
      }

      const done = sel.done && pendingDeferred.length === 0;
      await saveRun(env, {
        run_id: runId,
        started_at: run ? run.started_at : new Date().toISOString(),
        last_user_id: sel.done ? sel.nextCursor : lastProcessed,
        done: done, sent_count: runSent, total_users: ids.length
      });
      return new Response(JSON.stringify({
        ok: true, mode: 'system', today: today, run_id: runId,
        users_total: ids.length, users_processed: processed,
        emails_sent: sentThisCall, emails_sent_today: sentToday,
        deferred: deferred, deferred_pending: pendingDeferred,
        quota_stopped: quotaStopped,
        cursor: sel.done ? sel.nextCursor : lastProcessed, done: done
      }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    return new Response(JSON.stringify({
      ok: false, error: 'login_required',
      message: '請先登入（Cloudflare Access），或用 cron 密鑰呼叫（DUE_CRON_SECRET）'
    }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'server_error', message: String((e && e.message) || e) }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
