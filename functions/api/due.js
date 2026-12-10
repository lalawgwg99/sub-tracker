/* 訂閱管家 — GET /api/due 到期提醒（v2）
 * 按每筆 type 與 remind_days 發（§5）：
 *   訂閱／信用卡／生活帳單 7,3,1,0；貸款保險 14,7,3；年度稅費 30,14,7
 * 逾期再提醒一次；手動繳的繳完打勾就停（見 logic.js getDue）。
 * 若環境變數有 RESEND_API_KEY 與 REMIND_EMAIL，會用 Resend API 發 email 通知；
 * 沒有設定則只回 JSON（不影響排程打卡）。
 * 建議用 cron 每天定時打這個端點一次。
 */
import { getDue, todayStr, toTWD, installmentSummary, isInstallment } from '../logic.js';
import { ensureSchema } from './subs.js';

function money(n) {
  return 'NT$' + Math.round(n).toLocaleString('en-US');
}

function moneyOf(s) {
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

async function sendResendEmail(env, subject, text) {
  if (!env.RESEND_API_KEY || !env.REMIND_EMAIL) {
    return { sent: false, reason: 'missing_config' };
  }
  const from = env.RESEND_FROM || '訂閱管家 <onboarding@resend.dev>';
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ from: from, to: [env.REMIND_EMAIL], subject: subject, text: text })
    });
    let detail = null;
    try { detail = await resp.json(); } catch (e) { /* ignore */ }
    return { sent: resp.ok, status: resp.status, detail: detail };
  } catch (e) {
    return { sent: false, reason: 'fetch_error', detail: String(e) };
  }
}

export async function onRequestGet({ env }) {
  try {
    const blocked = await ensureSchema(env);
    if (blocked) return blocked;
    const today = todayStr();
    const rows = await env.DB.prepare('SELECT * FROM subs').all();
    const due = getDue(rows.results || [], today);

    let email = { sent: false, reason: 'nothing_due' };
    if (due.remindNow.length || due.trialEnding.length) {
      const subject = '' + today + ' 到期提醒（' +
        (due.remindNow.length + due.trialEnding.length) + ' 筆）';
      email = await sendResendEmail(env, subject, buildText(due, today));
    }

    return new Response(JSON.stringify({
      ok: true,
      today: today,
      dueSoon: due.dueSoon,
      trialEnding: due.trialEnding,
      remindNow: due.remindNow,
      overdue: due.overdue,
      email: email
    }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'server_error', message: String((e && e.message) || e) }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
