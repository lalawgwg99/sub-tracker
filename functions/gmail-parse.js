/* 繳費管家 — Gmail 收據解析（純函數，瀏覽器/Workers/Node 共用邏輯）
 * 輸入：{ from, subject, body, date }（date 為 YYYY-MM-DD，信件日期）
 * 輸出：candidate 或 null（不認定為收據就不回傳）。
 * 只抽出訂閱欄位，不保存信件全文；evidence 只留 from/subject/date。
 *
 * 認定門檻（2026-12-14 QA 收緊）：
 * 1. 寄件網域必須命中商家（主旨單獨命中不認定）。
 * 2. 共用網域商家主旨或內文關鍵字必須命中（買 App／出貨／門票排除）。
 * 3. 必須有「已發生」證據：已扣款／帳單待繳／試用到期／價格異動／續訂提醒
 *    任一信號；只有價格的促銷信不成立。
 * 4. 抓不到金額不編預設價：amount=0（依帳單）讓使用者填，信心度 low。
 */
import {
  PATTERNS, CHARGED_KEYWORDS, BILL_DUE_KEYWORDS, TRIAL_KEYWORDS,
  PRICE_CHANGE_KEYWORDS, RENEWAL_KEYWORDS, PROMO_SUBJECT_KEYWORDS,
  REFUND_KEYWORDS, CANCEL_STRONG_KEYWORDS, CANCEL_WEAK_KEYWORDS,
  CONDITIONAL_MARKERS, CANCEL_INDICATIVE_MARKERS, CANCEL_PATTERNS, FAILURE_KEYWORDS
} from './gmail-patterns.js';

function domainOf(from) {
  const m = String(from || '').match(/@([A-Za-z0-9.-]+)/);
  if (!m) return '';
  return m[1].toLowerCase().replace(/^mail\./, '');
}

function domainMatches(pattern, domain) {
  return pattern.domains.some(function (d) {
    return domain === d || domain.endsWith('.' + d);
  });
}

function subjectMatches(pattern, subject) {
  return pattern.subjects.some(function (re) { return re.test(subject || ''); });
}

function bodyMatches(pattern, body) {
  if (!pattern.bodyKeywords) return false;
  return pattern.bodyKeywords.some(function (re) { return re.test(body || ''); });
}

/* 商家認定：網域命中是必要條件（QA P2-1）；requireSubject 的共用網域商家
 * 主旨或內文關鍵字必須命中，僅憑網域不得認定——一次性購買、出貨、門票
 * 都是同一個網域寄的（QA P0-1/P0-2）。同分時較具體（排前面）的贏。 */
export function matchMerchant(from, subject, body) {
  const domain = domainOf(from);
  if (!domain) return null;
  let best = null, bestScore = 0;
  PATTERNS.forEach(function (p) {
    if (!domainMatches(p, domain)) return;
    const subjHit = subjectMatches(p, subject);
    const bodyHit = bodyMatches(p, body);
    if (p.requireSubject && !subjHit && !bodyHit) return;
    let score = 2;
    if (subjHit) score += 2;
    if (bodyHit) score += 1;
    if (score > bestScore) { best = p; bestScore = score; }
  });
  return best;
}

function hasAnyFolded(text, words) {
  const lower = String(text).toLowerCase();
  return words.some(function (w) { return lower.indexOf(String(w).toLowerCase()) !== -1; });
}

/* 剔除條件／指示性句子後回傳剩餘文字：
 * 「若您已取消訂閱，請忽略此信」「若付款失敗，服務將中斷」是頁尾條件句，
 * 不是取消／失敗事實，判定前整句拿掉（QA P1-1/P1-2）。 */
function stripConditional(text, extraMarkers) {
  const markers = CONDITIONAL_MARKERS.concat(extraMarkers || []);
  return String(text).split(/(?<=[。！？.!?；;\n])/)
    .filter(function (seg) { return !hasAnyFolded(seg, markers); })
    .join('\n');
}

/* 退款信：主旨含 退款／refund，或內文出現退款已發生的陳述。
 * 退款金額是退回的錢，不是扣款，絕不能當成訂閱證據。 */
export function isRefundEmail(subject, body) {
  const s = String(subject || '');
  if (/退款/.test(s) || /refund/i.test(s)) return true;
  return hasAnyFolded(stripConditional(s + '\n' + String(body || '')), REFUND_KEYWORDS);
}

/* 取消信：取消已成定局才算。
 * - 主旨 STRONG 直接算（收據主旨不會寫已取消）。
 * - 內文 STRONG／WEAK／日期 regex：先剔除條件與指示性句子再判定；
 *   will be cancelled 在試用語境下是試用到期信，不算取消。 */
export function isCancellationEmail(subject, body) {
  const s = String(subject || '');
  if (hasAnyFolded(s, CANCEL_STRONG_KEYWORDS)) return true;
  const hay = s + '\n' + String(body || '');
  const kept = stripConditional(hay, CANCEL_INDICATIVE_MARKERS);
  if (hasAnyFolded(kept, CANCEL_STRONG_KEYWORDS)) return true;
  const trialContext = /trial|試用/i.test(hay);
  const weak = CANCEL_WEAK_KEYWORDS.filter(function (w) {
    return !(trialContext && (w === 'will be cancelled' || w === 'will be canceled'));
  });
  return hasAnyFolded(kept, weak) ||
    CANCEL_PATTERNS.some(function (re) { return re.test(kept); });
}

/* 扣款失敗信：付款沒成功，不是使用中訂閱的證據。
 * 條件句警告（若付款失敗將…）剔除後再判定（QA P1-2）。 */
export function isPaymentFailureEmail(subject, body) {
  const s = String(subject || '');
  if (hasAnyFolded(s, FAILURE_KEYWORDS)) return true;
  return hasAnyFolded(stripConditional(s + '\n' + String(body || '')), FAILURE_KEYWORDS);
}

/* 促銷主旨：優惠／立即升級／出貨／門票等字樣出現在主旨，直接排除。
 * 收據主旨不會這樣寫（QA P0-2）。 */
export function isPromoSubject(subject) {
  return hasAnyFolded(String(subject || ''), PROMO_SUBJECT_KEYWORDS);
}

/* 扣款日合理區間：月繳的下次扣款日離信件日不超過 45 天（月長＋寄信延遲的寬限）；
 * 季繳 100 天、半年繳 190 天、年繳 370 天。超出就是垃圾日期（例：取消信殘留的
 * 結束日、內文誤抓的遠期日），不是合理的下次扣款。 */
const BILLING_WINDOW_DAYS = { monthly: 45, quarterly: 100, halfyear: 190, yearly: 370 };

function addDays(iso, days) {
  const d = new Date(iso + 'T00:00:00Z');
  if (isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function todayStr() { return new Date().toISOString().slice(0, 10); }

export function isPlausibleFirstBilling(firstBilling, anchorDate, cycle) {
  if (!firstBilling || !anchorDate) return true; // 缺資料不排除
  const limit = addDays(anchorDate, BILLING_WINDOW_DAYS[cycle] || 45);
  const floor = addDays(anchorDate, -2); // 下限：不得早於信件日（-2 天寬限）
  if (!limit || !floor) return true;
  return firstBilling >= floor && firstBilling <= limit; // YYYY-MM-DD 字串可直接比大小
}

/* 週期偵測（QA P1-4）：pattern 預設月繳，但信裡寫年繳／12 個月／annual
 * 就改年繳，合理性窗與匯入週期才不會把年費當月費。只認文字信號，
 * 不用日期距離猜（遠期日期也可能是取消殘留）。 */
export function detectCycle(text, pattern) {
  const t = String(text);
  if (/年繳|每年|年費|12\s*個月|12\s*months?|annual|yearly|per year|\/\s*year/i.test(t)) return 'yearly';
  if (/半年繳|每半年|6\s*個月|semi-?annual|half-?year/i.test(t)) return 'halfyear';
  if (/季繳|每季|3\s*個月|quarterly/i.test(t)) return 'quarterly';
  return pattern.cycle || 'monthly';
}

/* 種類判定：試用到期優先於價格異動——試用信含新價格時，
 * 試用狀態與提醒時機才是重點（QA P1-6）。 */
export function classifyKind(text) {
  if (hasAnyFolded(text, TRIAL_KEYWORDS)) return 'trial_ending';
  if (hasAnyFolded(text, PRICE_CHANGE_KEYWORDS)) return 'price_change';
  return 'receipt';
}

/* 金額抽取：回傳 { amount, currency } 或 null。
 * 優先順序：(0) 漲價信的新價 (1) 總計／扣款相關行的金額 (2) 第一個金額。
 * 幣別：NT$/TWD/元 → TWD；US$/USD → USD；裸 $ → 依 pattern.currencyHint。 */
function findMoney(text) {
  const found = [];
  const re = /(NT\$|TWD|US\$|USD)\s?([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s?(?:元|新台幣)|\$\s?([\d,]+(?:\.\d{1,2})?)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    let currency = null, num = null;
    if (m[1]) {
      currency = (m[1] === 'US$' || m[1] === 'USD') ? 'USD' : 'TWD';
      num = m[2];
    } else if (m[3]) {
      currency = 'TWD';
      num = m[3];
    } else if (m[4]) {
      currency = null; // 裸 $，稍後依 hint 決定
      num = m[4];
    }
    const value = parseFloat(String(num).replace(/,/g, ''));
    if (value > 0 && value < 1000000) {
      found.push({ value: value, currency: currency, index: m.index, raw: m[0] });
    }
  }
  return found;
}

export function extractAmount(text, pattern) {
  const str = String(text);
  const found = findMoney(str);
  if (!found.length) return null;
  // (0) 漲價信：取新價，不是舊價（中英都認，QA P1-7）
  const pc = str.match(/(?:調整為|調整後|新價格\s*(?:為|是|:|：)?|new price[^0-9$]{0,24}|price will (?:increase|change|adjust) to[^0-9$]{0,10}|increases? to[^0-9$]{0,10})\s*((?:NT\$|TWD|US\$|USD)\s?)?\$?\s?([\d,]+(?:\.\d{1,2})?)/i);
  if (pc) {
    const v = parseFloat(pc[2].replace(/,/g, ''));
    if (v > 0) {
      const cur = pc[1] ? ((pc[1].indexOf('US') === 0 ? 'USD' : 'TWD')) : (pattern.currencyHint || 'TWD');
      return { amount: v, currency: cur };
    }
  }
  const lines = str.split(/\n/);
  // (1) 扣款相關行的金額；同行有「總計／總額／total」時取其後第一個金額
  //     （「原價 NT$460，優惠後總計 NT$380」要取 380，QA P1-7）
  for (let i = 0; i < lines.length; i++) {
    if (/扣款|收費|支付|應繳|總計|總額|合計|小計|已收取|charged|billed|total|amount due/i.test(lines[i])) {
      const totalAt = lines[i].search(/總計|總額|合計|total/i);
      const inLine = findMoney(lines[i]);
      if (!inLine.length) continue;
      let pick = inLine[0];
      if (totalAt >= 0) {
        const after = inLine.find(function (f) { return f.index > totalAt; });
        if (after) pick = after;
      }
      return { amount: pick.value, currency: pick.currency || pattern.currencyHint || 'TWD' };
    }
  }
  // (2) 第一個金額
  const first = found[0];
  return { amount: first.value, currency: first.currency || pattern.currencyHint || 'TWD' };
}

/* 日期抽取：
 * 1. 收集全文所有日期，優先取「下次扣款／續訂／到期／renew」等關鍵字附近的日期；
 * 2. 沒有關鍵字日期才退回第一個日期；完全沒有就回信件日期。
 * 3. 無年份的「M月D日」跨年正確處理；無效日期（2/31）直接丟棄（QA P2-2）。 */
function parseDateToken(y, m, d) {
  const yy = parseInt(y, 10), mm = parseInt(m, 10), dd = parseInt(d, 10);
  if (!yy || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const full = yy < 100 ? 2000 + yy : yy;
  const dt = new Date(Date.UTC(full, mm - 1, dd));
  if (dt.getUTCFullYear() !== full || dt.getUTCMonth() !== mm - 1 || dt.getUTCDate() !== dd) return null;
  return full + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0');
}

const DATE_KEYWORDS = [
  '下次扣款', '下期扣款', '扣款日', '續訂', '到期', '試用', '結束',
  '繳款', '繳納', '生效', 'renew', 'next payment', 'next billing',
  'billing date', 'payment date', 'trial ends', 'ends on'
];

function collectDates(text, msgDate) {
  const out = [];
  const str = String(text);
  let m;
  const push = function (iso, index, len) { if (iso) out.push({ iso: iso, index: index, len: len }); };
  const reIso = /(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/g;
  while ((m = reIso.exec(str)) !== null) push(parseDateToken(m[1], m[2], m[3]), m.index, m[0].length);
  const reYmd = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g;
  while ((m = reYmd.exec(str)) !== null) push(parseDateToken(m[1], m[2], m[3]), m.index, m[0].length);
  const reMd = /(\d{1,2})\s*月\s*(\d{1,2})\s*日/g;
  while ((m = reMd.exec(str)) !== null) {
    if (!msgDate) continue;
    if (/\d{4}\s*年\s*$/.test(str.slice(Math.max(0, m.index - 8), m.index))) continue;
    let iso = parseDateToken(msgDate.slice(0, 4), m[1], m[2]);
    if (iso && iso < msgDate) {
      const msgMonth = parseInt(msgDate.slice(5, 7), 10);
      const candMonth = parseInt(m[1], 10);
      if (msgMonth - candMonth >= 6) {
        iso = parseDateToken(String(parseInt(msgDate.slice(0, 4), 10) + 1), m[1], m[2]);
      }
    }
    push(iso, m.index, m[0].length);
  }
  const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const reEn = /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s+(\d{4})/gi;
  while ((m = reEn.exec(str)) !== null) {
    push(parseDateToken(m[3], months[m[1].toLowerCase().slice(0, 3)], m[2]), m.index, m[0].length);
  }
  // 15 January 2027（QA P2-2）
  const reEn2 = /(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{4})/gi;
  while ((m = reEn2.exec(str)) !== null) {
    push(parseDateToken(m[3], months[m[2].toLowerCase().slice(0, 3)], m[1]), m.index, m[0].length);
  }
  // 美式 01/15/2027（QA P2-2）；避免與 ISO 重疊：前面不能緊跟數字或 -
  const reUs = /(?<![\d-])(\d{1,2})\/(\d{1,2})\/(\d{4})(?!\d)/g;
  while ((m = reUs.exec(str)) !== null) {
    push(parseDateToken(m[3], m[1], m[2]), m.index, m[0].length);
  }
  out.sort(function (a, b) { return a.index - b.index; });
  return out;
}

export function extractDate(text, msgDate) {
  const str = String(text);
  const dates = collectDates(str, msgDate);
  if (!dates.length) return msgDate || null;
  const lower = str.toLowerCase();
  for (const d of dates) {
    const before = lower.slice(Math.max(0, d.index - 30), d.index);
    const after = lower.slice(d.index + d.len, d.index + d.len + 20).split('\n')[0];
    const near = DATE_KEYWORDS.some(function (k) {
      const kk = k.toLowerCase();
      return before.indexOf(kk) !== -1 || after.indexOf(kk) !== -1;
    });
    if (near) return d.iso;
  }
  return dates[0].iso;
}

/* 主入口：解析一封信，回傳 candidate 或 null。
 * candidate: { merchantKey, name, amount, currency, cycle, category, type,
 *   first_billing, status, trial_end, kind, confidence, evidence:{from,subject,date} }
 * amount=0 表示信裡抓不到金額（依帳單），不編預設價（QA P1-3）。 */
export function parseReceipt(msg) {
  const from = msg.from || '', subject = msg.subject || '';
  const body = msg.body || '', date = msg.date || null;
  const pattern = matchMerchant(from, subject, body);
  if (!pattern) return null;

  const hay = subject + '\n' + body;
  if (isRefundEmail(subject, body)) return null; // 退款信：金額是退回的錢，不是扣款
  if (isCancellationEmail(subject, body)) return null; // 取消信：已取消的訂閱不進候選
  if (isPaymentFailureEmail(subject, body)) return null; // 扣款失敗：付款沒成功
  if (isPromoSubject(subject)) return null; // 促銷／出貨／門票主旨

  const kind = classifyKind(hay);
  const hasCharged = hasAnyFolded(hay, CHARGED_KEYWORDS);
  const hasBillDue = hasAnyFolded(hay, BILL_DUE_KEYWORDS);
  const hasRenewal = hasAnyFolded(hay, RENEWAL_KEYWORDS);
  // 必須有已發生證據：已扣款／帳單待繳／試用到期／價格異動／續訂提醒。
  // 只有商家名＋價格的促銷信（立即付款升級、start your subscription）不成立。
  if (!hasCharged && !hasBillDue && !hasRenewal && kind === 'receipt') return null;

  const money = extractAmount(hay, pattern);
  const amount = money ? money.amount : 0; // 抓不到就留 0，不編預設價
  const currency = money ? money.currency : pattern.defaultCurrency;
  const cycle = detectCycle(hay, pattern);

  let billingDate = extractDate(hay, date);
  if (billingDate && date) {
    const floor = addDays(date, -2);
    if (floor && billingDate < floor) billingDate = date;
  }
  let status = 'active', trial_end = null, first_billing = billingDate;
  if (kind === 'trial_ending') {
    status = 'trial';
    trial_end = billingDate;
    first_billing = billingDate; // 試用結束即轉付費，錨點取到期日
  }
  // 只有收據類才驗扣款日合理性，窗寬依偵測到的週期（年繳 370 天，QA P1-4）。
  if (kind === 'receipt' && !isPlausibleFirstBilling(first_billing, date || todayStr(), cycle)) {
    return null;
  }

  // 高信心：網域命中（必要）＋主旨命中商家＋信裡確實抓到金額＋已扣款證據。
  // 金額留空（0）一律 low，提醒使用者自己填。
  const confidence =
    ((subjectMatches(pattern, subject) || bodyMatches(pattern, body)) && money && (hasCharged || hasBillDue)) ? 'high' :
    (money ? 'medium' : 'low');

  return {
    merchantKey: pattern.key,
    name: pattern.name,
    amount: amount,
    currency: currency,
    cycle: cycle,
    category: pattern.category,
    type: pattern.type || 'subscription',
    first_billing: first_billing,
    status: status,
    trial_end: trial_end,
    kind: kind,
    confidence: confidence,
    evidence: { from: from, subject: subject, date: date }
  };
}

/* 同次掃描內去重：同商家＋同金額＋同幣別＋同週期只留最新一封（QA P1-5：
 * 12 個月收據不該變 12 筆候選）；回傳 { kept, dupCount } */
export function dedupeCandidates(candidates) {
  const seen = new Map();
  const kept = [];
  let dupCount = 0;
  candidates.forEach(function (c) {
    const k = c.merchantKey + '|' + c.amount + '|' + c.currency + '|' + c.cycle;
    if (seen.has(k)) {
      dupCount++;
      const prev = seen.get(k);
      if ((c.evidence.date || '') > (prev.evidence.date || '')) {
        const idx = kept.indexOf(prev);
        kept[idx] = c;
        seen.set(k, c);
      }
      return;
    }
    seen.set(k, c);
    kept.push(c);
  });
  return { kept: kept, dupCount: dupCount };
}

/* 名稱正規化：小寫、去空白、去括號註記，讓「netflix」「Netflix 標準方案」
 * 都能對上候選的 canonical 名稱（QA P2-3）。 */
function normName(name) {
  return String(name || '').toLowerCase().replace(/[\s　]/g, '').replace(/[（(].*?[)）]/g, '');
}

/* 對照現有 subs 標旗：
 * alreadyActive：已有使用中/試用中同名訂閱
 * cancelledButCharged：已有已取消同名訂閱，本次又收到扣款（要提示）
 * priceChanged：已有同名訂閱但金額不同（漲價/降價提醒） */
export function flagAgainstSubs(candidate, subs) {
  const flags = { alreadyActive: false, cancelledButCharged: false, priceChanged: false, existingAmount: null };
  const cand = normName(candidate.name);
  (subs || []).forEach(function (s) {
    const existing = normName(s.name);
    if (!existing || !cand) return;
    if (existing !== cand && existing.indexOf(cand) === -1) return;
    if (s.status === 'cancelled') {
      if (candidate.kind === 'receipt') flags.cancelledButCharged = true;
    } else {
      flags.alreadyActive = true;
      if (candidate.amount > 0 && Number(s.amount) !== Number(candidate.amount)) {
        flags.priceChanged = true;
        flags.existingAmount = s.amount;
      }
    }
  });
  return flags;
}
