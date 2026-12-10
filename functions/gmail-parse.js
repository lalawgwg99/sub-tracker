/* 訂閱管家 — Gmail 收據解析（純函數，瀏覽器/Workers/Node 共用邏輯）
 * 輸入：{ from, subject, body, date }（date 為 YYYY-MM-DD，信件日期）
 * 輸出：candidate 或 null（不認定為收據就不回傳）。
 * 只抽出訂閱欄位，不保存信件全文；evidence 只留 from/subject/date。
 */
import { PATTERNS, RECEIPT_KEYWORDS, TRIAL_KEYWORDS, PRICE_CHANGE_KEYWORDS } from './gmail-patterns.js';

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
export function matchMerchant(from, subject) {
  const domain = domainOf(from);
  let best = null, bestScore = 0;
  PATTERNS.forEach(function (p) {
    let score = 0;
    if (domain && domainMatches(p, domain)) score += 2;
    if (subjectMatches(p, subject)) score += 2;
    if (score > bestScore) { best = p; bestScore = score; }
  });
  return bestScore >= 2 ? best : null;
}

function hasAny(text, words) {
  return words.some(function (w) { return text.indexOf(w) !== -1; });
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

/* 日期抽取：找「下次扣款/續訂/到期」附近的日期；找不到就回信件日期。 */
function parseDateToken(y, m, d) {
  const yy = parseInt(y, 10), mm = parseInt(m, 10), dd = parseInt(d, 10);
  if (!yy || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const full = yy < 100 ? 2000 + yy : yy;
  return full + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0');
}

export function extractDate(text, msgDate) {
  // YYYY-MM-DD 或 YYYY/MM/DD
  let m = String(text).match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    const d = parseDateToken(m[1], m[2], m[3]);
    if (d) return d;
  }
  // 2026年12月15日
  m = String(text).match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (m) {
    const d = parseDateToken(m[1], m[2], m[3]);
    if (d) return d;
  }
  // 12月15日（年份取信件年）
  m = String(text).match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (m && msgDate) {
    const d = parseDateToken(msgDate.slice(0, 4), m[1], m[2]);
    if (d) return d;
  }
  // Dec 15, 2026 / 15 Dec 2026
  m = String(text).match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s+(\d{4})/i);
  if (m) {
    const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    const d = parseDateToken(m[3], months[m[1].toLowerCase().slice(0, 3)], m[2]);
    if (d) return d;
  }
  return msgDate || null;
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

  const billingDate = extractDate(hay, date);
  let status = 'active', trial_end = null, first_billing = billingDate;
  if (kind === 'trial_ending') {
    status = 'trial';
    trial_end = billingDate;
    first_billing = billingDate; // 試用結束即轉付費，錨點取到期日
  }

  const confidence =
    (domainOf(from) && domainMatches(pattern, domainOf(from)) && money) ? 'high' :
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
