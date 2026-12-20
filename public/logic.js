/* 繳費管家 — 核心日期邏輯（純函數）
 * 前端 public/logic.js 與後端 functions/logic.js 為同一份內容，保持一致。
 * 瀏覽器載入後掛在 window.SubLogic；Node / Workers 下用 module.exports / import。
 *
 * v2（2026-12-10，第一期）：
 * - 類型 type：subscription / credit_card / bill / loan_insurance / tax
 * - 信用卡改用 due_day 算下次繳款截止日，不再用 nextBilling 錨點
 * - 分期 installmentSummary（§13 算式寫死）
 * - 週期補 bimonthly（每 2 個月，水費／電費／國保）
 * - getDue 支援每筆 remind_days，含逾期，含手動繳已繳就停
 *
 * v3（2026-12-14，QA 修復 C 組）語意定案：
 * - 分期已繳期數：自動扣（auto/auto_min）以日期推導（期日 < today 視為已扣），
 *   不再只靠 paid_installments 欄位；手動繳以欄位為準，打勾（is_paid/paid_at）
 *   只抵「下一未繳期」一期，沒打勾的到期期數逐期列逾期。
 * - 打勾抵哪一期：離 paid_at 最近的那一期（提前繳、遲繳都算得回來）；
 *   沒有 paid_for_date 欄位前，提前超過半個週期可能誤判，屬已知限制。
 * - 本月待繳＝實際現金流出：auto_min 用最低應繳；pay_method 對上使用中信用卡
 *   且卡額 > 0 的項目視為已含在卡帳單，月總額不重複計（清單/提醒照常列）。
 * - 一年預估的分期只計未來 12 個月內的期數（含已逾期未繳），不塞整筆剩餘。
 * - 結清/繳完的分期：剩餘 0、不提醒、不進任何總額與統計。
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

  function cycleDays(sub) {
    if (sub.cycle === 'weekly') return 7;
    if (sub.cycle === 'custom') {
      var days = parseInt(sub.cycle_days, 10);
      return (!days || days <= 0) ? 30 : days;
    }
    return 0;
  }

  // 第 n 次扣款日（n 從 0 起，n=0 即 first_billing 本身）
  function billingAt(sub, n) {
    var first = sub.first_billing;
    var step = cycleDays(sub);
    if (step) return addDaysStr(first, n * step);
    return addMonthsAnchored(first, n * cycleMonths(sub.cycle));
  }

  // dateStr 距 today 還有幾天（可為 0 或負數）
  function daysUntil(dateStr, today) {
    today = today || todayStr();
    var a = parseParts(dateStr), b = parseParts(today);
    var ms = Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d);
    return Math.round(ms / 86400000);
  }

  /* 第一個 >= date 的扣款序號（數學推算起始點，不從 n=0 逐期迭代；
   * 舊錨點＋短週期也不會 guard 耗盡整筆消失） */
  function firstIndexOnOrAfter(sub, date) {
    var first = billingAt(sub, 0);
    if (first >= date) return 0;
    var n;
    var step = cycleDays(sub);
    if (step) {
      n = Math.floor(daysUntil(date, first) / step);
    } else {
      var cm = cycleMonths(sub.cycle) || 1;
      var a = parseParts(first), b = parseParts(date);
      var months = (b.y - a.y) * 12 + (b.m - a.m);
      n = Math.floor(months / cm) - 1; // 錨點 clamp 可能差幾天，先退一期再往前修
    }
    if (n < 0) n = 0;
    while (billingAt(sub, n) < date) n++;
    while (n > 0 && billingAt(sub, n - 1) >= date) n--;
    return n;
  }

  // 下次扣款日：嚴格大於 today 的第一個扣款日
  function nextBilling(sub, today) {
    today = today || todayStr();
    return billingAt(sub, firstIndexOnOrAfter(sub, addDaysStr(today, 1)));
  }

  // 某日（含當日）之後的第一個扣款日
  function billingOnOrAfter(sub, date) {
    return billingAt(sub, firstIndexOnOrAfter(sub, date));
  }

  // 已發生扣款次數（扣款日 <= today）
  function billingCount(sub, today) {
    today = today || todayStr();
    return firstIndexOnOrAfter(sub, addDaysStr(today, 1));
  }

  function totalPaid(sub, today) {
    return billingCount(sub, today) * Number(sub.amount || 0);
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

  /* ---- 分期（§13）：算式寫死；已繳期數依繳費方式推導（見檔頭 v3 語意） ---- */
  function isInstallment(sub) {
    return !!sub && Number(sub.total_installments || 0) > 0 && !!sub.first_installment_date;
  }

  function installmentDate(sub, k) { // 第 k+1 期的日期（k 從 0 起）
    return addMonthsAnchored(sub.first_installment_date, k);
  }

  function installmentSummary(sub, today) {
    today = today || todayStr();
    var total = Math.max(0, Number(sub.total_amount || 0));
    var n = Math.max(0, parseInt(sub.total_installments, 10) || 0);
    var fieldPaid = Math.min(n, Math.max(0, parseInt(sub.paid_installments, 10) || 0));
    var each = Math.max(0, Number(sub.installment_amount || 0));
    // 每期金額未填時自動算：總額 ÷ 總期數，以整數元計（floor），最後一期補尾數
    if (!each && n > 0) each = Math.floor(total / n);
    // 最後一期金額 = 總額 - 每期 × (總期數-1)，尾數補在最後一期；不一致輸入不給負數
    var lastAmt = n > 0 ? Math.max(0, total - each * (n - 1)) : 0;

    var settled = sub.settled == 1 || sub.settled === true;
    var paidN, checkoffCounted = 0;
    if (sub.payment_mode === 'manual') {
      // 手動繳：欄位為準；打勾抵下一未繳期一期（paid_at 在該期前後都算，
      // 但不能是更早期的舊打勾：paid_at 須晚於上一期日期）
      paidN = fieldPaid;
      if (!settled && paidN < n && (sub.is_paid == 1 || sub.is_paid === true) && sub.paid_at) {
        var prevDate = paidN > 0 ? installmentDate(sub, paidN - 1) : null;
        if (!prevDate || sub.paid_at > prevDate) { paidN++; checkoffCounted = 1; }
      }
    } else {
      // 自動扣：期日已過（< today）視為已扣，欄位只當下限（中途建檔已繳更多時）
      var elapsed = 0;
      while (elapsed < n && installmentDate(sub, elapsed) < today) elapsed++;
      paidN = Math.max(fieldPaid, elapsed);
    }
    paidN = Math.min(n, paidN);
    var done = settled || paidN >= n;
    var paidAmt = done ? total : Math.min(total, each * paidN);
    var remainingAmt = done ? 0 : Math.max(0, total - each * paidN);
    var remainingN = done ? 0 : n - paidN;
    var nextDate = (!done && paidN < n) ? installmentDate(sub, paidN) : null;
    var lastDate = n > 0 ? installmentDate(sub, n - 1) : null;
    return {
      total: total,
      totalInstallments: n,
      paidInstallments: paidN,
      fieldPaidInstallments: fieldPaid,
      checkoffCounted: checkoffCounted,
      each: each,
      lastAmount: lastAmt,
      paidAmount: paidAmt,
      remainingAmount: remainingAmt,
      remainingCount: remainingN,
      nextDate: nextDate,
      lastDate: lastDate,
      done: done,
      isLast: !done && remainingN === 1
    };
  }

  // 第 k+1 期（k 從 0 起）的金額；最後一期補尾數
  function installmentPeriodAmount(sub, k, summary) {
    var s = summary || installmentSummary(sub);
    return k === s.totalInstallments - 1 ? s.lastAmount : s.each;
  }

  // 一行講完：例「下一期第 4 期／共 12 期，已繳 NT$3,000，剩 9 期 NT$9,000，下期 01/25」
  function installmentText(sub, today) {
    var s = installmentSummary(sub, today);
    if (s.done) return '已繳完';
    var next = s.nextDate ? s.nextDate.slice(5).replace('-', '/') : '';
    var txt = '下一期第 ' + (s.paidInstallments + 1) + ' 期／共 ' + s.totalInstallments +
      ' 期，已繳 NT$' + fmtNum(s.paidAmount) + '，剩 ' + s.remainingCount +
      ' 期 NT$' + fmtNum(s.remainingAmount) + '，下期 ' + next;
    if (s.isLast) txt += '（最後一期）';
    return txt;
  }

  /* 下次要繳的金額：
   * 分期取下一未繳期金額（最後一期補尾數）；信用卡 auto_min 且有填最低應繳
   * 取最低應繳（實際扣款額，不超過全額）；其餘取 amount。 */
  function dueAmount(sub, today) {
    if (isInstallment(sub)) {
      var s = installmentSummary(sub, today);
      if (s.done) return 0;
      return installmentPeriodAmount(sub, s.paidInstallments, s);
    }
    var amt = Number(sub.amount || 0);
    if (sub.type === 'credit_card' && sub.payment_mode === 'auto_min') {
      var minPay = Number(sub.min_payment || 0);
      if (minPay > 0) return amt > 0 ? Math.min(amt, minPay) : minPay;
    }
    return amt;
  }

  // 換算每月平均花費（原幣別）；年繳即 amount/12；分期繳完/結清為 0
  function monthlyAvg(sub, today) {
    if (isInstallment(sub)) {
      var s = installmentSummary(sub, today);
      return s.done ? 0 : s.each;
    }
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

  /* ---- 下次繳費日（統一入口） ----
   * 信用卡：due_day；分期：下一未繳期日（手動逾期時為過去日期）；其餘：billingOnOrAfter。
   * 分期繳完回 null（不再提醒）。
   */
  function nextDueDate(sub, today) {
    today = today || todayStr();
    if (isInstallment(sub)) {
      return installmentSummary(sub, today).nextDate;
    }
    if (sub.type === 'credit_card' && sub.due_day) {
      return creditCardDueOnOrAfter(sub.due_day, today);
    }
    return billingOnOrAfter(sub, today);
  }

  // 最近一次已過的繳費日（分期回傳最後已繳期日；信用卡回傳最近截止日）
  function lastDueDate(sub, today) {
    today = today || todayStr();
    if (isInstallment(sub)) {
      var s = installmentSummary(sub, today);
      if (s.paidInstallments <= 0) return null;
      return installmentDate(sub, s.paidInstallments - 1);
    }
    if (sub.type === 'credit_card' && sub.due_day) {
      return creditCardDueOnOrBefore(sub.due_day, today);
    }
    var idx = firstIndexOnOrAfter(sub, addDaysStr(today, 1)) - 1;
    return idx < 0 ? null : billingAt(sub, idx);
  }

  /* 打勾抵的是哪一期：離 paid_at 最近的那次繳費日（平手取較早一期）。
   * 提前繳（paid_at 在到期日前）與遲繳（在到期日後）都算得回來；
   * 回傳日期字串或 null（沒打勾）。分期不走這裡（summary 已處理）。 */
  function paidForOccurrence(sub, today) {
    today = today || todayStr();
    if (!sub || (sub.is_paid != 1 && sub.is_paid !== true) || !sub.paid_at) return null;
    if (isInstallment(sub)) return null;
    var cands = [];
    if (sub.type === 'credit_card' && sub.due_day) {
      var ld = creditCardDueOnOrBefore(sub.due_day, today);
      var nd = creditCardDueOnOrAfter(sub.due_day, today);
      var prev1 = creditCardDueOnOrBefore(sub.due_day, addDaysStr(ld, -1));
      cands.push(creditCardDueOnOrBefore(sub.due_day, addDaysStr(prev1, -1)));
      cands.push(prev1);
      cands.push(ld);
      if (nd !== ld) cands.push(nd);
    } else {
      var idx = firstIndexOnOrAfter(sub, today); // 第一個 >= today
      if (idx > 1) cands.push(billingAt(sub, idx - 2));
      if (idx > 0) cands.push(billingAt(sub, idx - 1));
      cands.push(billingAt(sub, idx));
      cands.push(billingAt(sub, idx + 1));
    }
    var best = null, bestDist = Infinity;
    cands.forEach(function (d) {
      var dist = Math.abs(daysUntil(d, sub.paid_at));
      if (dist < bestDist) { bestDist = dist; best = d; }
    });
    return best;
  }

  /* 手動繳：本期（最近到期或即將到期那期）已打勾就不再催。
   * 提前繳、當天繳、遲繳補打勾都算；下一期到了自動失效（打勾抵的是舊期）。 */
  function isPaidThisPeriod(sub, today) {
    today = today || todayStr();
    if (!sub || (sub.is_paid != 1 && sub.is_paid !== true) || !sub.paid_at) return false;
    if (isInstallment(sub)) {
      var s = installmentSummary(sub, today);
      return !s.done && s.checkoffCounted > 0 && !!s.nextDate && s.nextDate > today;
    }
    var paidFor = paidForOccurrence(sub, today);
    if (!paidFor) return false;
    var nd = nextDueDate(sub, today);
    var ld = lastDueDate(sub, today);
    return paidFor === nd || paidFor === ld;
  }

  /* ---- 年度總額：年繳取原價（不 ×12），其餘取每月平均 ×12；
   * 分期只計未來 12 個月內的期數（含逾期未繳），結清/繳完為 0。
   * 回傳原幣別金額；換算台幣用 annualTWD。 ---- */
  function annualAmount(sub, today) {
    today = today || todayStr();
    if (isInstallment(sub)) {
      var s = installmentSummary(sub, today);
      if (s.done) return 0;
      var horizon = addMonthsAnchored(today, 12); // [today, horizon) 內；逾期期也計
      var sum = 0;
      for (var k = s.paidInstallments; k < s.totalInstallments; k++) {
        if (installmentDate(sub, k) >= horizon) break;
        sum += installmentPeriodAmount(sub, k, s);
      }
      return sum;
    }
    if (sub.cycle === 'yearly') return Number(sub.amount || 0);
    return monthlyAvg(sub, today) * 12;
  }

  function annualTWD(sub, today) {
    return toTWD(annualAmount(sub, today), sub.currency);
  }

  // 使用中訂閱的一年預估總支出（TWD，四捨五入到整數元）
  function annualTotal(subs, today) {
    var sum = 0;
    (subs || []).forEach(function (s) {
      if (isLive(s)) sum += annualTWD(s, today);
    });
    return Math.round(sum);
  }

  // 各分類的年度總額（TWD），key 為分類名稱
  function annualByCategory(subs, today) {
    var out = {};
    (subs || []).forEach(function (s) {
      if (!isLive(s)) return;
      var c = s.category || '其他';
      out[c] = (out[c] || 0) + annualTWD(s, today);
    });
    Object.keys(out).forEach(function (k) { out[k] = Math.round(out[k]); });
    return out;
  }

  /* ---- 月份發生額（首頁月總額/下月預估/月曆共用，邏輯層唯一實作） ---- */
  function monthRange(y, m) {
    return {
      start: y + '-' + pad(m) + '-01',
      end: y + '-' + pad(m) + '-' + pad(lastDayOf(y, m))
    };
  }

  /* 某筆在指定月份的繳費發生 [{date, amount, paid}]（原幣金額）。
   * 分期列該月所有期（paid 標已繳期）；信用卡用 due_day、金額走 dueAmount
   * （auto_min 用最低應繳）；試用只列一筆（trial_end=first_billing 不重複）。 */
  function occurrencesInMonth(sub, y, m, today) {
    today = today || todayStr();
    var r = monthRange(y, m), out = [];
    if (isInstallment(sub)) {
      var s = installmentSummary(sub, today);
      if (s.done && sub.settled) return out; // 手動結清：整筆不再出現
      for (var k = 0; k < s.totalInstallments; k++) {
        var idate = installmentDate(sub, k);
        if (idate > r.end) break;
        if (idate >= r.start) {
          out.push({ date: idate, amount: installmentPeriodAmount(sub, k, s), paid: k < s.paidInstallments });
        }
      }
      return out;
    }
    if (sub.type === 'credit_card' && sub.due_day) {
      var d = creditCardDueOnOrAfter(sub.due_day, r.start);
      if (d <= r.end) {
        out.push({ date: d, amount: dueAmount(sub, today), paid: paidForOccurrence(sub, today) === d });
      }
      return out;
    }
    var paidFor = paidForOccurrence(sub, today);
    var n = firstIndexOnOrAfter(sub, r.start);
    while (true) {
      var d2 = billingAt(sub, n);
      if (d2 > r.end) break;
      out.push({ date: d2, amount: Number(sub.amount || 0), paid: paidFor === d2 });
      n++;
    }
    return out;
  }

  /* 這筆是否已含在某張使用中信用卡的帳單裡（pay_method 對上卡名且卡額 > 0）。
   * 卡額留空（依帳單）時不排除，避免已知金額被吞掉。 */
  function isCoveredByCard(sub, subs, today) {
    if (!sub || sub.type === 'credit_card' || !sub.pay_method) return false;
    var pm = String(sub.pay_method).trim();
    if (!pm) return false;
    return (subs || []).some(function (c) {
      return c && c !== sub && c.type === 'credit_card' && isLive(c) &&
        String(c.name || '').trim() === pm && dueAmount(c, today) > 0;
    });
  }

  /* 月份發生額合計（TWD）：卡上項目不重複計；upTo 有給時只計該日（含）以前。
   * 已打勾的發生額仍計入（這是「本月總額/已到期」語意）；待繳請用 monthSummary。 */
  function sumOccurrences(subs, y, m, upTo, today) {
    today = today || todayStr();
    var total = 0;
    (subs || []).forEach(function (s) {
      if (!isLive(s) || isCoveredByCard(s, subs, today)) return;
      occurrencesInMonth(s, y, m, today).forEach(function (o) {
        if (!upTo || o.date <= upTo) total += toTWD(o.amount, s.currency);
      });
    });
    return total;
  }

  /* 首頁月摘要：total 本月總額、past 已到期（< today）、overdue 逾期未繳、
   * due 本月待繳＝今天以後未打勾的發生額＋逾期未繳（提前繳/已繳不算待繳）。 */
  function monthSummary(subs, y, m, today) {
    today = today || todayStr();
    var total = 0, past = 0, futureUnpaid = 0;
    (subs || []).forEach(function (s) {
      if (!isLive(s) || isCoveredByCard(s, subs, today)) return;
      occurrencesInMonth(s, y, m, today).forEach(function (o) {
        var twd = toTWD(o.amount, s.currency);
        total += twd;
        if (o.date < today) past += twd;
        else if (!o.paid) futureUnpaid += twd;
      });
    });
    var overdue = 0;
    getDue(subs, today).overdue.forEach(function (x) {
      if (isCoveredByCard(x.sub, subs, today)) return;
      overdue += toTWD(x.amount != null ? x.amount : dueAmount(x.sub, today), x.sub.currency);
    });
    return { total: total, past: past, overdue: overdue, due: futureUnpaid + overdue };
  }

  /* ---- 行事曆 .ics：純函數，產生 RFC 5545 行事曆文字 ----
   * 每筆使用中項目展開未來 12 個月的事件（分期展開剩餘每期），
   * UID 用項目 id＋日期穩定不變；金額 0 的帳單/稅費/信用卡顯示「依帳單」；
   * VALARM 提前 1 天提醒。每行最多 75 個八位元組，折行不切壞字元。 */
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
      if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++; } // 代理對（emoji）4 bytes
      else n += c < 128 ? 1 : c < 2048 ? 2 : 3;
    }
    return n;
  }

  function icsFold(line) {
    var out = [], cur = '', curBytes = 0;
    // 以 code point 迭代，emoji 代理對不會被折行切開
    var chars = Array.from(line);
    for (var i = 0; i < chars.length; i++) {
      var ch = chars[i], cb = icsByteLen(ch);
      if (curBytes + cb > 75 && cur !== '') { out.push(cur); cur = ' '; curBytes = 1; }
      cur += ch; curBytes += cb;
    }
    if (cur !== '') out.push(cur);
    return out.join('\r\n');
  }

  function icsDate(dateStr) { return String(dateStr || '').replace(/-/g, ''); }

  function icsAmountText(sub, amount) {
    if (!amount && (sub.type === 'bill' || sub.type === 'tax' || sub.type === 'credit_card')) return '依帳單';
    return sub.currency === 'USD' ? 'US$' + Number(amount) : 'NT$' + Math.round(Number(amount) || 0); // 不加千分位逗號，避免 ICS 跳脫
  }

  function buildICS(subs, today) {
    today = today || todayStr();
    var stamp = icsDate(today) + 'T000000Z';
    var horizon = addMonthsAnchored(today, 12); // [today, horizon)
    var raw = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//繳費管家//訂閱行事曆//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    var cycleLabel = { weekly: '每週', monthly: '每月', bimonthly: '每 2 個月', quarterly: '每季', halfyear: '每半年', yearly: '每年', custom: '自訂天數' };
    (subs || []).forEach(function (sub, idx) {
      if (!sub || !isLive(sub)) return;
      var events = []; // {date, amount, descExtra}
      if (isInstallment(sub)) {
        var s = installmentSummary(sub, today);
        if (s.done) return;
        for (var k = s.paidInstallments; k < s.totalInstallments; k++) {
          var idate = installmentDate(sub, k);
          if (idate >= horizon) break;
          if (idate < today) continue; // 逾期期不進行事曆（首頁/信件會催）
          events.push({
            date: idate,
            amount: installmentPeriodAmount(sub, k, s),
            descExtra: '第 ' + (k + 1) + ' 期／共 ' + s.totalInstallments + ' 期' +
              (k === s.totalInstallments - 1 ? '（最後一期）' : '')
          });
        }
      } else if (sub.type === 'credit_card' && sub.due_day) {
        var d = creditCardDueOnOrAfter(sub.due_day, today);
        while (d < horizon) {
          events.push({ date: d, amount: dueAmount(sub, today), descExtra: '' });
          d = creditCardDueOnOrAfter(sub.due_day, addDaysStr(d, 1));
        }
      } else {
        var n = firstIndexOnOrAfter(sub, today);
        while (events.length < 400) { // 每日自訂週期一年 365 筆上限保護
          var d2 = billingAt(sub, n);
          if (d2 >= horizon) break;
          events.push({
            date: d2,
            amount: Number(sub.amount || 0),
            descExtra: (sub.status === 'trial' && sub.trial_end === d2) ? '試用到期，將開始扣款' : ''
          });
          n++;
        }
      }
      var uidBase = 'sub-tracker-' + (sub.id != null ? sub.id : 'x' + idx);
      events.forEach(function (ev) {
        var amt = icsAmountText(sub, ev.amount);
        var desc = '繳費日 ' + ev.date + '・' + (cycleLabel[sub.cycle] || '每月') +
          (sub.payment_mode === 'manual' ? '・手動繳' : sub.payment_mode === 'auto_min' ? '・自動扣最低' : '・自動扣') +
          (ev.descExtra ? '・' + ev.descExtra : '');
        raw.push('BEGIN:VEVENT');
        raw.push('UID:' + uidBase + '-' + icsDate(ev.date) + '@sub-tracker');
        raw.push('DTSTAMP:' + stamp);
        raw.push('DTSTART;VALUE=DATE:' + icsDate(ev.date));
        raw.push('SUMMARY:' + icsEscape(sub.name + ' ' + amt));
        raw.push('DESCRIPTION:' + icsEscape(desc));
        raw.push('BEGIN:VALARM');
        raw.push('TRIGGER:-P1D');
        raw.push('ACTION:DISPLAY');
        raw.push('DESCRIPTION:' + icsEscape('明天要繳 ' + sub.name + ' ' + amt));
        raw.push('END:VALARM');
        raw.push('END:VEVENT');
      });
    });
    raw.push('END:VCALENDAR');
    return raw.map(icsFold).join('\r\n') + '\r\n';
  }

  /* 到期判斷（純函數，供 /api/due 與前端共用）
   * 回傳 { dueSoon, trialEnding, remindNow, overdue }
   * dueSoon：逾期逐期＋7 天內到期（含今天），按日期排（逾期最先）；
   *   每筆含 amount（該期金額）與 paid（該期已打勾，僅下期列可能為 true 時不列入）
   * trialEnding：試用中且 trial_end 在 [today, today+3] 內
   * remindNow：今天該提醒的（daysLeft 在該筆 remind_days 內；逾期每筆只提醒一次，
   *   試用到期與同日扣款提醒去重，不重複計筆）
   * overdue：手動繳已逾期未打勾的每一期（多期逐期列，金額不重複計）
   */
  function getDue(subs, today) {
    today = today || todayStr();
    var horizon = addDaysStr(today, 7);
    var dueSoon = [], trialEnding = [], remindNow = [], overdue = [];
    (subs || []).forEach(function (sub) {
      if (!sub || sub.status === 'cancelled' || sub.status === 'paused') return;
      var isTrialEnding = false;
      if (sub.status === 'trial' && sub.trial_end) {
        var dt = daysUntil(sub.trial_end, today);
        if (dt >= 0 && dt <= 3) { trialEnding.push({ sub: sub, daysLeft: dt }); isTrialEnding = true; }
      }

      if (isInstallment(sub)) {
        var s = installmentSummary(sub, today);
        if (s.done) return; // 結清/繳完不再提醒
        var firstOverdue = null, nextFuture = null;
        for (var k = s.paidInstallments; k < s.totalInstallments; k++) {
          var idate = installmentDate(sub, k);
          var item = {
            sub: sub, date: idate, daysLeft: daysUntil(idate, today),
            amount: installmentPeriodAmount(sub, k, s), installmentIndex: k + 1
          };
          if (idate < today) {
            // 只有手動繳會走到這裡（自動扣已由日期推導為已繳）
            overdue.push(item); dueSoon.push(item);
            if (!firstOverdue) firstOverdue = item;
          } else {
            if (!nextFuture) nextFuture = item;
            break;
          }
        }
        if (firstOverdue) {
          remindNow.push({ sub: sub, date: firstOverdue.date, daysLeft: firstOverdue.daysLeft, kind: 'overdue', amount: firstOverdue.amount });
        }
        if (nextFuture) {
          if (nextFuture.date <= horizon) dueSoon.push(nextFuture);
          if (parseRemindDays(sub).indexOf(nextFuture.daysLeft) !== -1) {
            remindNow.push({ sub: sub, date: nextFuture.date, daysLeft: nextFuture.daysLeft, kind: 'remind', amount: nextFuture.amount });
          }
        }
        return;
      }

      var nd = nextDueDate(sub, today);
      if (!nd) return;
      var paidFor = sub.payment_mode === 'manual' ? paidForOccurrence(sub, today) : null;

      // 逾期：手動繳、到期日 < today、未被打勾抵掉的每一期逐期列。
      // 打勾以前的期數視為歷史已處理（is_paid 只存最近一次），從打勾期之後算。
      if (sub.payment_mode === 'manual') {
        var occDates = [];
        if (sub.type === 'credit_card' && sub.due_day) {
          var cd = creditCardDueOnOrBefore(sub.due_day, addDaysStr(today, -1));
          var floor = sub.first_billing || addMonthsAnchored(today, -120);
          while (occDates.length < 120 && cd >= floor && (!paidFor || cd > paidFor)) {
            occDates.unshift(cd);
            cd = creditCardDueOnOrBefore(sub.due_day, addDaysStr(cd, -1));
          }
        } else {
          var endIdx = firstIndexOnOrAfter(sub, today); // 第一個 >= today
          var startIdx = paidFor
            ? firstIndexOnOrAfter(sub, addDaysStr(paidFor, 1))
            : Math.max(0, endIdx - 120);
          for (var i = startIdx; i < endIdx; i++) occDates.push(billingAt(sub, i));
        }
        var firstOd = null;
        occDates.forEach(function (d) {
          var od = { sub: sub, date: d, daysLeft: daysUntil(d, today), amount: dueAmount(sub, today) };
          overdue.push(od); dueSoon.push(od);
          if (!firstOd) firstOd = od;
        });
        if (firstOd) {
          remindNow.push({ sub: sub, date: firstOd.date, daysLeft: firstOd.daysLeft, kind: 'overdue', amount: firstOd.amount });
        }
      }

      // 下一期：已打勾抵掉（提前繳/當天繳）就不催、不列
      var dl = daysUntil(nd, today);
      if (paidFor !== nd) {
        if (nd <= horizon) {
          dueSoon.push({ sub: sub, date: nd, daysLeft: dl, amount: dueAmount(sub, today), paid: false });
        }
        if (parseRemindDays(sub).indexOf(dl) !== -1) {
          // 試用到期同日已在 trialEnding 列過，不重複計筆
          if (!(isTrialEnding && nd === sub.trial_end)) {
            remindNow.push({ sub: sub, date: nd, daysLeft: dl, kind: 'remind', amount: dueAmount(sub, today) });
          }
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
    firstIndexOnOrAfter: firstIndexOnOrAfter,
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
    installmentPeriodAmount: installmentPeriodAmount,
    dueAmount: dueAmount,
    nextDueDate: nextDueDate,
    lastDueDate: lastDueDate,
    paidForOccurrence: paidForOccurrence,
    isPaidThisPeriod: isPaidThisPeriod,
    annualAmount: annualAmount,
    annualTWD: annualTWD,
    annualTotal: annualTotal,
    annualByCategory: annualByCategory,
    monthRange: monthRange,
    occurrencesInMonth: occurrencesInMonth,
    isCoveredByCard: isCoveredByCard,
    sumOccurrences: sumOccurrences,
    monthSummary: monthSummary,
    buildICS: buildICS,
    getDue: getDue
  };
});
