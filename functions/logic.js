/* 訂閱管家 — 核心日期邏輯（純函數）
 * 前端 public/logic.js 與後端 functions/logic.js 為同一份內容，保持一致。
 * 瀏覽器載入後掛在 window.SubLogic；Node / Workers 下用 module.exports / import。
 *
 * v2（2026-12-10，第一期）：
 * - 類型 type：subscription / credit_card / bill / loan_insurance / tax
 * - 信用卡改用 due_day 算下次繳款截止日，不再用 nextBilling 錨點
 * - 分期 installmentSummary（§13 算式寫死）
 * - 週期補 bimonthly（每 2 個月，水費／電費／國保）
 * - getDue 支援每筆 remind_days，含逾期，含手動繳已繳就停
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SubLogic = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }

  // 本地日期字串 YYYY-MM-DD
  function todayStr(d) {
    d = d || new Date();
    return fmtDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  function parseParts(s) {
    var p = String(s).split('-');
    return { y: +p[0], m: +p[1], d: +p[2] };
  }

  function lastDayOf(y, m) { return new Date(y, m, 0).getDate(); }

  function fmtNum(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }

  // 月相關週期：以原始 firstBilling 的「日」為錨點，加 n 個週期月數；
  // 若目標月份沒有該日（例 1/31 → 2月），取該月最後一天。
  function addMonthsAnchored(firstBilling, months) {
    var p = parseParts(firstBilling);
    var total = (p.m - 1) + months;
    var ny = p.y + Math.floor(total / 12);
    var nm = (total % 12) + 1;
    var nd = Math.min(p.d, lastDayOf(ny, nm));
    return fmtDate(ny, nm, nd);
  }

  function addDaysStr(dateStr, days) {
    var p = parseParts(dateStr);
    var d = new Date(p.y, p.m - 1, p.d);
    d.setDate(d.getDate() + days);
    return fmtDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  function cycleMonths(cycle) {
    switch (cycle) {
      case 'monthly': return 1;
      case 'bimonthly': return 2;
      case 'quarterly': return 3;
      case 'halfyear': return 6;
      case 'yearly': return 12;
      default: return 0;
    }
  }

  // 第 n 次扣款日（n 從 0 起，n=0 即 first_billing 本身）
  function billingAt(sub, n) {
    var first = sub.first_billing;
    if (sub.cycle === 'weekly') return addDaysStr(first, n * 7);
    if (sub.cycle === 'custom') {
      var days = parseInt(sub.cycle_days, 10);
      if (!days || days <= 0) days = 30;
      return addDaysStr(first, n * days);
    }
    return addMonthsAnchored(first, n * cycleMonths(sub.cycle));
  }

  // 下次扣款日：嚴格大於 today 的第一個扣款日
  function nextBilling(sub, today) {
    today = today || todayStr();
    var n = 0, date = billingAt(sub, 0), guard = 0;
    while (date <= today && guard < 5000) { n++; date = billingAt(sub, n); guard++; }
    return date;
  }

  // 某日（含當日）之後的第一個扣款日
  function billingOnOrAfter(sub, date) {
    var n = 0, d = billingAt(sub, 0), guard = 0;
    while (d < date && guard < 5000) { n++; d = billingAt(sub, n); guard++; }
    return d;
  }

  // dateStr 距 today 還有幾天（可為 0 或負數）
  function daysUntil(dateStr, today) {
    today = today || todayStr();
    var a = parseParts(dateStr), b = parseParts(today);
    var ms = Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d);
    return Math.round(ms / 86400000);
  }

  // 已發生扣款次數（扣款日 <= today）
  function billingCount(sub, today) {
    today = today || todayStr();
    var n = 0, count = 0, guard = 0;
    while (guard < 5000) {
      if (billingAt(sub, n) > today) break;
      count++; n++; guard++;
    }
    return count;
  }

  function totalPaid(sub, today) {
    return billingCount(sub, today) * Number(sub.amount || 0);
  }

  // 換算每月平均花費（原幣別）；年繳即 amount/12
  function monthlyAvg(sub) {
    var amt = Number(sub.amount || 0);
    switch (sub.cycle) {
      case 'weekly': return amt * 52 / 12;
      case 'monthly': return amt;
      case 'bimonthly': return amt / 2;
      case 'quarterly': return amt / 3;
      case 'halfyear': return amt / 6;
      case 'yearly': return amt / 12;
      case 'custom': {
        var days = parseInt(sub.cycle_days, 10);
        if (!days || days <= 0) days = 30;
        return amt * 30 / days;
      }
      default: return amt;
    }
  }

  var USD_RATE = 32; // USD 轉 TWD 固定匯率（估算用）
  function toTWD(amount, currency) {
    return String(currency || 'TWD').toUpperCase() === 'USD'
      ? Number(amount) * USD_RATE
      : Number(amount);
  }

  // 會產生費用的狀態（paused 暫停中不計、cancelled 已取消不計）
  function isLive(sub) { return sub.status === 'active' || sub.status === 'trial'; }

  /* ---- 提醒天數（§5） ---- */
  function defaultRemindDays(type) {
    switch (type) {
      case 'loan_insurance': return '14,7,3';
      case 'tax': return '30,14,7';
      default: return '7,3,1,0'; // subscription / credit_card / bill
    }
  }

  function parseRemindDays(sub) {
    var raw = (sub && sub.remind_days != null && String(sub.remind_days).trim() !== '')
      ? String(sub.remind_days) : defaultRemindDays(sub && sub.type);
    var out = [];
    raw.split(',').forEach(function (p) {
      var n = parseInt(p, 10);
      if (!isNaN(n) && n >= 0 && n <= 90 && out.indexOf(n) === -1) out.push(n);
    });
    return out.length ? out : [7, 3, 1, 0];
  }

  /* ---- 信用卡雙日期（§2）：改用 due_day 算下次繳款截止日 ---- */
  // dateStr（含當日）之後的第一個繳款截止日；月底無該日取當月最後一天
  function creditCardDueOnOrAfter(dueDay, dateStr) {
    var dd = Math.max(1, Math.min(31, parseInt(dueDay, 10) || 1));
    var p = parseParts(dateStr);
    var cand = fmtDate(p.y, p.m, Math.min(dd, lastDayOf(p.y, p.m)));
    if (cand < dateStr) {
      var nm = p.m === 12 ? 1 : p.m + 1, ny = p.m === 12 ? p.y + 1 : p.y;
      cand = fmtDate(ny, nm, Math.min(dd, lastDayOf(ny, nm)));
    }
    return cand;
  }

  // dateStr（含當日）之前最近一次繳款截止日
  function creditCardDueOnOrBefore(dueDay, dateStr) {
    var dd = Math.max(1, Math.min(31, parseInt(dueDay, 10) || 1));
    var p = parseParts(dateStr);
    var cand = fmtDate(p.y, p.m, Math.min(dd, lastDayOf(p.y, p.m)));
    if (cand > dateStr) {
      var pm = p.m === 1 ? 12 : p.m - 1, py = p.m === 1 ? p.y - 1 : p.y;
      cand = fmtDate(py, pm, Math.min(dd, lastDayOf(py, pm)));
    }
    return cand;
  }

  /* ---- 分期（§13）：算式寫死 ---- */
  function isInstallment(sub) {
    return !!sub && Number(sub.total_installments || 0) > 0 && !!sub.first_installment_date;
  }

  function installmentSummary(sub) {
    var total = Number(sub.total_amount || 0);
    var n = Math.max(0, parseInt(sub.total_installments, 10) || 0);
    var paidN = Math.min(n, Math.max(0, parseInt(sub.paid_installments, 10) || 0));
    var each = Number(sub.installment_amount || 0);
    // 每期金額未填時自動算：總額 ÷ 總期數，以整數元計（floor），最後一期補尾數
    if (!each && n > 0) each = Math.floor(total / n);
    var paidAmt = each * paidN;
    var remainingAmt = total - paidAmt;
    var remainingN = n - paidN;
    // 最後一期金額 = 總額 - 每期 × (總期數-1)，尾數補在最後一期
    // 例：10,000 分 3 期，每期 3,333，最後一期 3,334
    var lastAmt = n > 0 ? total - each * (n - 1) : 0;
    var nextDate = paidN < n ? addMonthsAnchored(sub.first_installment_date, paidN) : null;
    var lastDate = n > 0 ? addMonthsAnchored(sub.first_installment_date, n - 1) : null;
    var done = sub.settled == 1 || sub.settled === true || paidN >= n;
    return {
      total: total,
      totalInstallments: n,
      paidInstallments: paidN,
      each: each,
      lastAmount: lastAmt,
      paidAmount: paidAmt,
      remainingAmount: remainingAmt,
      remainingCount: remainingN,
      nextDate: done ? null : nextDate,
      lastDate: lastDate,
      done: done,
      isLast: !done && remainingN === 1
    };
  }

  // 一行講完：例「第 3 期／共 12 期，已繳 NT$3,000，剩 9 期 NT$9,000，下期 01/25」
  function installmentText(sub) {
    var s = installmentSummary(sub);
    if (s.done) return '已繳完';
    var next = s.nextDate ? s.nextDate.slice(5).replace('-', '/') : '';
    var txt = '第 ' + s.paidInstallments + ' 期／共 ' + s.totalInstallments + ' 期，已繳 NT$' +
      fmtNum(s.paidAmount) + '，剩 ' + s.remainingCount + ' 期 NT$' + fmtNum(s.remainingAmount) +
      '，下期 ' + next;
    if (s.isLast) txt += '（最後一期）';
    return txt;
  }

  // 下次要繳的金額：分期取當期金額（最後一期取補尾數後的金額），其餘取 amount
  function dueAmount(sub) {
    if (isInstallment(sub)) {
      var s = installmentSummary(sub);
      if (s.done) return 0;
      return s.isLast ? s.lastAmount : s.each;
    }
    return Number(sub.amount || 0);
  }

  /* ---- 下次繳費日（統一入口） ----
   * 信用卡：due_day；分期：下期日；其餘：billingOnOrAfter。
   * 分期繳完回 null（不再提醒）。
   */
  function nextDueDate(sub, today) {
    today = today || todayStr();
    if (isInstallment(sub)) {
      return installmentSummary(sub).nextDate;
    }
    if (sub.type === 'credit_card' && sub.due_day) {
      return creditCardDueOnOrAfter(sub.due_day, today);
    }
    return billingOnOrAfter(sub, today);
  }

  // 最近一次已過的繳費日（用來判斷手動繳本期是否已繳）
  function lastDueDate(sub, today) {
    today = today || todayStr();
    if (isInstallment(sub)) {
      var s = installmentSummary(sub);
      if (s.paidInstallments <= 0) return null;
      return addMonthsAnchored(sub.first_installment_date, s.paidInstallments - 1);
    }
    if (sub.type === 'credit_card' && sub.due_day) {
      return creditCardDueOnOrBefore(sub.due_day, today);
    }
    var prev = null, n = 0, guard = 0;
    while (guard < 5000) {
      var d = billingAt(sub, n);
      if (d > today) break;
      prev = d; n++; guard++;
    }
    return prev;
  }

  // 手動繳：本期已繳（is_paid 且 paid_at 不早於最近一次繳費日）就不再提醒
  function isPaidThisPeriod(sub, today) {
    today = today || todayStr();
    if (!sub || (sub.is_paid != 1 && sub.is_paid !== true)) return false;
    if (!sub.paid_at) return false;
    var ld = lastDueDate(sub, today);
    if (!ld) return false;
    return sub.paid_at >= ld;
  }

  /* ---- 年度總額（第二批）：年繳取原價（不 ×12），其餘取每月平均 ×12；
   * 分期是有限期數，取剩餘總額（不是每年都繳）。
   * 回傳原幣別金額；換算台幣用 annualTWD。 ---- */
  function annualAmount(sub) {
    if (isInstallment(sub)) {
      return installmentSummary(sub).remainingAmount;
    }
    if (sub.cycle === 'yearly') return Number(sub.amount || 0);
    return monthlyAvg(sub) * 12;
  }

  function annualTWD(sub) {
    return toTWD(annualAmount(sub), sub.currency);
  }

  // 使用中訂閱的今年預估總支出（TWD，四捨五入到整數元）
  function annualTotal(subs) {
    var sum = 0;
    (subs || []).forEach(function (s) {
      if (isLive(s)) sum += annualTWD(s);
    });
    return Math.round(sum);
  }

  // 各分類的年度總額（TWD），key 為分類名稱；各分類加總＝annualTotal
  function annualByCategory(subs) {
    var out = {};
    (subs || []).forEach(function (s) {
      if (!isLive(s)) return;
      var c = s.category || '未分類';
      out[c] = (out[c] || 0) + annualTWD(s);
    });
    Object.keys(out).forEach(function (k) { out[k] = Math.round(out[k]); });
    return out;
  }

  /* ---- 行事曆 .ics（第二批）：純函數，產生 RFC 5545 行事曆文字 ----
   * 每筆使用中訂閱一個 VEVENT：DTSTART 為下次扣款日（全日事件，不綁時區），
   * SUMMARY 含名稱＋金額，VALARM 提前 1 天提醒。不含任何帳號密碼。
   * 每行最多 75 個八位元組，超過就折行（續行以 CRLF + 空白開始）。 */
  function icsEscape(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,')
      .replace(/\r\n|\r|\n/g, '\\n');
  }

  function icsByteLen(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length;
    var n = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      n += c < 128 ? 1 : c < 2048 ? 2 : 3;
    }
    return n;
  }

  function icsFold(line) {
    var out = [], cur = '', curBytes = 0;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i], cb = icsByteLen(ch);
      if (curBytes + cb > 75 && cur !== '') { out.push(cur); cur = ' '; curBytes = 1; }
      cur += ch; curBytes += cb;
    }
    if (cur !== '') out.push(cur);
    return out.join('\r\n');
  }

  function icsDate(dateStr) { return String(dateStr || '').replace(/-/g, ''); }

  function buildICS(subs, today) {
    today = today || todayStr();
    var stamp = icsDate(today) + 'T000000Z';
    var raw = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//訂閱管家//訂閱行事曆//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    var idx = 0;
    (subs || []).forEach(function (sub) {
      if (!sub || !isLive(sub)) return;
      var nd = nextDueDate(sub, today);
      if (!nd) return; // 分期已繳完
      idx++;
      var amt = sub.currency === 'USD' ? 'US$' + Number(dueAmount(sub)) : 'NT$' + fmtNum(dueAmount(sub));
      var desc = '下次繳費 ' + nd + '・' +
        ({ weekly: '每週', monthly: '每月', bimonthly: '每 2 個月', quarterly: '每季', halfyear: '每半年', yearly: '每年', custom: '自訂天數' }[sub.cycle] || '每月') +
        (sub.payment_mode === 'manual' ? '・手動繳' : '・自動扣');
      if (isInstallment(sub)) desc += '・' + installmentText(sub);
      raw.push('BEGIN:VEVENT');
      raw.push('UID:sub-tracker-' + idx + '-' + icsDate(nd) + '@sub-tracker');
      raw.push('DTSTAMP:' + stamp);
      raw.push('DTSTART;VALUE=DATE:' + icsDate(nd));
      raw.push('SUMMARY:' + icsEscape(sub.name + ' ' + amt));
      raw.push('DESCRIPTION:' + icsEscape(desc));
      raw.push('BEGIN:VALARM');
      raw.push('TRIGGER:-P1D');
      raw.push('ACTION:DISPLAY');
      raw.push('DESCRIPTION:' + icsEscape('明天要繳 ' + sub.name + ' ' + amt));
      raw.push('END:VALARM');
      raw.push('END:VEVENT');
    });
    raw.push('END:VCALENDAR');
    return raw.map(icsFold).join('\r\n') + '\r\n';
  }

  /* 到期判斷（純函數，供 /api/due 與前端共用）
   * 回傳 { dueSoon, trialEnding, remindNow, overdue }
   * dueSoon：逾期＋7 天內到期（含今天），按日期排（逾期最先）
   * trialEnding：試用中且 trial_end 在 [today, today+3] 內
   * remindNow：今天該提醒的（daysLeft 在該筆 remind_days 內，或已逾期）
   * overdue：已逾期（daysLeft < 0）的筆
   */
  function getDue(subs, today) {
    today = today || todayStr();
    var horizon = addDaysStr(today, 7);
    var dueSoon = [], trialEnding = [], remindNow = [], overdue = [];
    (subs || []).forEach(function (sub) {
      if (!sub || sub.status === 'cancelled' || sub.status === 'paused') return;
      if (sub.status === 'trial' && sub.trial_end) {
        var dt = daysUntil(sub.trial_end, today);
        if (dt >= 0 && dt <= 3) trialEnding.push({ sub: sub, daysLeft: dt });
      }
      var nd = nextDueDate(sub, today);
      if (!nd) return; // 分期已繳完
      if (sub.payment_mode === 'manual' && isPaidThisPeriod(sub, today)) return; // 手動繳完就停
      // 逾期：最近一次繳費日已過、未繳。只對手動繳的筆（要打勾才算繳）；
      // 自動扣的預設已扣，不憑空說逾期；信用卡要設手動繳才列逾期。
      var ld = lastDueDate(sub, today);
      if (ld && ld < today && sub.payment_mode === 'manual' && !isPaidThisPeriod(sub, today)) {
        var dl0 = daysUntil(ld, today);
        var od = { sub: sub, date: ld, daysLeft: dl0 };
        overdue.push(od);
        dueSoon.push(od);
        remindNow.push({ sub: sub, date: ld, daysLeft: dl0, kind: 'overdue' });
      }
      var dl = daysUntil(nd, today);
      var item = { sub: sub, date: nd, daysLeft: dl };
      if (dl < 0) {
        overdue.push(item);
        dueSoon.push(item);
        remindNow.push({ sub: sub, date: nd, daysLeft: dl, kind: 'overdue' });
      } else {
        if (nd <= horizon) dueSoon.push(item);
        if (parseRemindDays(sub).indexOf(dl) !== -1) {
          remindNow.push({ sub: sub, date: nd, daysLeft: dl, kind: 'remind' });
        }
      }
    });
    dueSoon.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    trialEnding.sort(function (a, b) { return a.daysLeft - b.daysLeft; });
    remindNow.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    overdue.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    return { dueSoon: dueSoon, trialEnding: trialEnding, remindNow: remindNow, overdue: overdue };
  }

  return {
    todayStr: todayStr,
    pad: pad,
    fmtNum: fmtNum,
    addMonthsAnchored: addMonthsAnchored,
    addDaysStr: addDaysStr,
    billingAt: billingAt,
    nextBilling: nextBilling,
    billingOnOrAfter: billingOnOrAfter,
    daysUntil: daysUntil,
    billingCount: billingCount,
    totalPaid: totalPaid,
    monthlyAvg: monthlyAvg,
    toTWD: toTWD,
    USD_RATE: USD_RATE,
    isLive: isLive,
    defaultRemindDays: defaultRemindDays,
    parseRemindDays: parseRemindDays,
    creditCardDueOnOrAfter: creditCardDueOnOrAfter,
    creditCardDueOnOrBefore: creditCardDueOnOrBefore,
    isInstallment: isInstallment,
    installmentSummary: installmentSummary,
    installmentText: installmentText,
    dueAmount: dueAmount,
    nextDueDate: nextDueDate,
    lastDueDate: lastDueDate,
    isPaidThisPeriod: isPaidThisPeriod,
    annualAmount: annualAmount,
    annualTWD: annualTWD,
    annualTotal: annualTotal,
    annualByCategory: annualByCategory,
    buildICS: buildICS,
    getDue: getDue
  };
});
