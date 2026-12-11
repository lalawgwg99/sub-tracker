/* 訂閱管家 — Gmail 收據解析（純函數，瀏覽器/Workers/Node 共用邏輯）
 * 輸入：{ from, subject, body, date }（date 為 YYYY-MM-DD，信件日期）
 * 輸出：candidate 或 null（不認定為收據就不回傳）。
 * 只抽出訂閱欄位，不保存信件全文；evidence 只留 from/subject/date。
 */
import { PATTERNS, RECEIPT_KEYWORDS, TRIAL_KEYWORDS, PRICE_CHANGE_KEYWORDS, REFUND_KEYWORDS, CANCEL_STRONG_KEYWORDS, CANCEL_WEAK_KEYWORDS, CANCEL_INDICATIVE_MARKERS, CANCEL_PATTERNS, FAILURE_KEYWORDS } from './gmail-patterns.js';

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

// 依分數挑商家：網域 +2、主旨 +2；>= 2 才認定。順序只影響同分。
// requireSubject 的商家（共用網域 google/apple 系）：主旨沒命中直接不成立，
// 僅憑網域不得認定——一次性購買收據也是同一個網域寄的（稽核 P1）。
export function matchMerchant(from, subject) {
  const domain = domainOf(from);
  let best = null, bestScore = 0;
  PATTERNS.forEach(function (p) {
    const subjHit = subjectMatches(p, subject);
    if (p.requireSubject && !subjHit) return;
    let score = 0;
    if (domain && domainMatches(p, domain)) score += 2;
    if (subjHit) score += 2;
    if (score > bestScore) { best = p; bestScore = score; }
  });
  return bestScore >= 2 ? best : null;
}

function hasAny(text, words) {
  return words.some(function (w) { return text.indexOf(w) !== -1; });
}

/* 大小寫不敏感的包含比對（英文關鍵字用；中文不受 toLowerCase 影響）。 */
function hasAnyFolded(text, words) {
  const lower = String(text).toLowerCase();
  return words.some(function (w) { return lower.indexOf(String(w).toLowerCase()) !== -1; });
}

/* 退款信：主旨含 退款／refund，或內文出現退款已發生的陳述。
 * 退款金額是退回的錢，不是扣款，絕不能當成訂閱證據。 */
export function isRefundEmail(subject, body) {
  const s = String(subject || '');
  if (/退款/.test(s) || /refund/i.test(s)) return true;
  return hasAnyFolded(s + '\n' + String(body || ''), REFUND_KEYWORDS);
}

/* 取消信：取消已成定局才算（稽核 P1：續訂提醒／試用到期信被誤殺）。
 * - STRONG（已取消／has been cancelled）：全文命中即算。
 * - WEAK（將取消／will be cancelled）與日期 regex：先剔除指示性句子
 *   （「將於 X 自動續訂，若要取消請至設定」整句拿掉）再判定；
 *   will be cancelled 在試用語境下是試用到期信，不算取消。 */
export function isCancellationEmail(subject, body) {
  const hay = String(subject || '') + '\n' + String(body || '');
  if (hasAnyFolded(hay, CANCEL_STRONG_KEYWORDS)) return true;
  const kept = hay.split(/(?<=[。！？.!?；;\n])/)
    .filter(function (seg) { return !hasAnyFolded(seg, CANCEL_INDICATIVE_MARKERS); })
    .join('\n');
  const trialContext = /trial|試用/i.test(hay);
  const weak = CANCEL_WEAK_KEYWORDS.filter(function (w) {
    return !(trialContext && (w === 'will be cancelled' || w === 'will be canceled'));
  });
  return hasAnyFolded(kept, weak) ||
    CANCEL_PATTERNS.some(function (re) { return re.test(kept); });
}

/* 扣款失敗信：付款沒成功，不是使用中訂閱的證據（稽核 P1）。 */
export function isPaymentFailureEmail(subject, body) {
  return hasAnyFolded(String(subject || '') + '\n' + String(body || ''), FAILURE_KEYWORDS);
}

/* 扣款日合理區間：月繳的下次扣款日離信件日不超過 45 天（月長＋寄信延遲的寬限）；
 * 季繳 100 天、半年繳 190 天、年繳 370 天。超出就是垃圾日期（例：取消信殘留的
 * 結束日、內文誤抓的遠期日），不是合理的下次扣款。
 * 注意：first_billing 在本站是「下次扣款日」錨點（見既有測試：Netflix 信件日
 * 11-15、下次扣款日 12-15），所以不能用「未來即無效」的字面規則——
 * 下次扣款日本來就常落在信件日之後；要比的是「離信件日遠不遠」。 */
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
  const floor = addDays(anchorDate, -2); // 下限：不得早於信件日（-2 天寬限，稽核 P1）
  if (!limit || !floor) return true;
  return firstBilling >= floor && firstBilling <= limit; // YYYY-MM-DD 字串可直接比大小
}

export function classifyKind(text) {
  const lower = text.toLowerCase();
  if (hasAny(text, PRICE_CHANGE_KEYWORDS) || lower.indexOf('price change') !== -1 ||
      lower.indexOf('price increase') !== -1 || lower.indexOf('new price') !== -1) {
    return 'price_change';
  }
  if (hasAny(text, TRIAL_KEYWORDS) || lower.indexOf('trial ending') !== -1 ||
      lower.indexOf('trial ends') !== -1 || lower.indexOf('your trial') !== -1) {
    return 'trial_ending';
  }
  return 'receipt';
}

/* 金額抽取：回傳 { amount, currency } 或 null。
 * 優先順序：(1) 扣款/收費/總計同一行的金額 (2) 等於商家預設價的金額 (3) 第一個金額。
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
  const found = findMoney(text);
  if (!found.length) return null;
  // (0) 漲價信：取「調整為／新價格」後面的金額（新價），不是舊價
  const pc = String(text).match(/(?:調整為|新價格|調整後)[^0-9]{0,12}((?:NT\$|TWD|US\$|USD)\s?)?([\d,]+(?:\.\d{1,2})?)/);
  if (pc) {
    const v = parseFloat(pc[2].replace(/,/g, ''));
    if (v > 0) {
      const cur = pc[1] ? ((pc[1].indexOf('US') === 0 ? 'USD' : 'TWD')) : (pattern.currencyHint || 'TWD');
      return { amount: v, currency: cur };
    }
  }
  const lines = String(text).split(/\n/);
  // (1) 扣款相關行的金額
  for (let i = 0; i < lines.length; i++) {
    if (/扣款|收費|支付|應繳|總計|小計|已收取|charged|billed|total|amount due/i.test(lines[i])) {
      const inLine = findMoney(lines[i]);
      if (inLine.length) {
        const f = inLine[0];
        return { amount: f.value, currency: f.currency || pattern.currencyHint || 'TWD' };
      }
    }
  }
  // (2) 等於預設價的金額
  if (pattern.defaultAmount) {
    const hit = found.find(function (f) { return f.value === pattern.defaultAmount; });
    if (hit) return { amount: hit.value, currency: hit.currency || pattern.defaultCurrency };
  }
  // (3) 第一個金額
  const first = found[0];
  return { amount: first.value, currency: first.currency || pattern.currencyHint || 'TWD' };
}

/* 日期抽取（稽核 P1：取全文第一個日期會抓到購買日，跨年還算錯年）：
 * 1. 收集全文所有日期（四種格式），優先取「下次扣款／續訂／到期／renew」
 *    等關鍵字附近（前 30 字或後 20 字內）的日期；
 * 2. 沒有關鍵字日期才退回第一個日期；完全沒有就回信件日期。
 * 3. 無年份的「M月D日」：12 月的信寫 1 月 15 日是次年，不是同年過去。 */
function parseDateToken(y, m, d) {
  const yy = parseInt(y, 10), mm = parseInt(m, 10), dd = parseInt(d, 10);
  if (!yy || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const full = yy < 100 ? 2000 + yy : yy;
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
    // 跳過已被 YYYY年M月D日 涵蓋的（前面緊跟著年份）
    if (/\d{4}\s*年\s*$/.test(str.slice(Math.max(0, m.index - 8), m.index))) continue;
    let iso = parseDateToken(msgDate.slice(0, 4), m[1], m[2]);
    if (iso && iso < msgDate) {
      // 跨年：信件月比日期月大半年以上（例：12 月信寫 1 月 15 日）→ 次年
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
    // after 視窗不跨行：否則「購買日 X\n下次扣款日 Y」會把 X 誤認成扣款日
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
 * candidate: { merchantKey, name, amount, currency, cycle, category,
 *   first_billing, status, trial_end, kind, confidence, evidence:{from,subject,date} } */
export function parseReceipt(msg) {
  const from = msg.from || '', subject = msg.subject || '';
  const body = msg.body || '', date = msg.date || null;
  const pattern = matchMerchant(from, subject);
  if (!pattern) return null;

  const hay = subject + '\n' + body;
  if (isRefundEmail(subject, body)) return null; // 退款信：金額是退回的錢，不是扣款
  if (isCancellationEmail(subject, body)) return null; // 取消信：已取消的訂閱不進候選
  if (isPaymentFailureEmail(subject, body)) return null; // 扣款失敗：付款沒成功，不是使用中訂閱
  if (!hasAny(hay, RECEIPT_KEYWORDS) && !hasAny(hay.toLowerCase(), ['receipt', 'payment', 'charged', 'billed', 'subscription', 'trial', 'price'])) {
    return null; // 無收據信號（行銷信）
  }

  const kind = classifyKind(hay);
  const money = extractAmount(hay, pattern);
  let amount = money ? money.amount : null;
  let currency = money ? money.currency : pattern.defaultCurrency;
  if (amount === null && pattern.defaultAmount) {
    // 抓不到金額但商家有預設價（例：試用到期信只寫「之後每月 NT$390」以外情況）
    amount = pattern.defaultAmount;
    currency = pattern.defaultCurrency;
  }
  if (amount === null) return null; // 無金額可列

  let billingDate = extractDate(hay, date);
  // 下限：first_billing 不得早於信件日（-2 天寬限）；抓到過去日期（購買日等）
  // 就回退信件日，不要拿過去日期當錨點（稽核 P1）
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
  // 只有收據類才驗扣款日合理性：試用到期日、漲價生效日本來就可能在未來。
  if (kind === 'receipt' && !isPlausibleFirstBilling(first_billing, date || todayStr(), pattern.cycle)) {
    return null; // 扣款日離信件日太遠（例：取消信殘留的結束日被誤抓），不是合理的下次扣款
  }

  // 高信心只給真正的收據／續訂通知：網域命中＋主旨命中商家＋信件內確實抓到金額。
  // 共用網域（例：googleplay.com 同時是 YouTube／Google One）只憑網域命中、
  // 或金額是拿商家預設價補的，都降級，不給 high。
  const confidence =
    (domainOf(from) && domainMatches(pattern, domainOf(from)) && subjectMatches(pattern, subject) && money) ? 'high' :
    (money ? 'medium' : 'low');

  return {
    merchantKey: pattern.key,
    name: pattern.name,
    amount: amount,
    currency: currency,
    cycle: pattern.cycle,
    category: pattern.category,
    first_billing: first_billing,
    status: status,
    trial_end: trial_end,
    kind: kind,
    confidence: confidence,
    evidence: { from: from, subject: subject, date: date }
  };
}

/* 同次掃描內去重：同商家＋同金額＋同月份只留最新一封；回傳 { kept, dupCount } */
export function dedupeCandidates(candidates) {
  const seen = new Map();
  const kept = [];
  let dupCount = 0;
  candidates.forEach(function (c) {
    const month = (c.first_billing || '').slice(0, 7);
    const k = c.merchantKey + '|' + c.amount + '|' + c.currency + '|' + month;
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

/* 對照現有 subs 標旗：
 * alreadyActive：已有使用中/試用中同名訂閱
 * cancelledButCharged：已有已取消同名訂閱，本次又收到扣款（要提示）
 * priceChanged：已有同名訂閱但金額不同（漲價/降價提醒） */
export function flagAgainstSubs(candidate, subs) {
  const flags = { alreadyActive: false, cancelledButCharged: false, priceChanged: false, existingAmount: null };
  (subs || []).forEach(function (s) {
    if (String(s.name || '').trim() !== candidate.name) return;
    if (s.status === 'cancelled') {
      if (candidate.kind === 'receipt') flags.cancelledButCharged = true;
    } else {
      flags.alreadyActive = true;
      if (Number(s.amount) !== Number(candidate.amount)) {
        flags.priceChanged = true;
        flags.existingAmount = s.amount;
      }
    }
  });
  return flags;
}
