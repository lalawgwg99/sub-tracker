/* 訂閱管家 — Gmail 收據比對表（可擴充）
 * 每條 pattern：寄件網域 ＋ 主旨關鍵字（＋必要時內文關鍵字）。
 * 金額一律以信件為準：抓不到金額就留 0（依帳單）讓使用者填，
 * 絕不編預設價（2026-12-14 QA P1-3：舊預設價表多筆過期，Netflix 390 已不存在）。
 * 幣別提示 currencyHint 只在金額只有裸 $ 時用（例：OpenAI 收美元、其餘預設台幣）。
 *
 * 商家認定（2026-12-14 QA P0-1/P0-2 收緊）：
 * - 寄件網域命中是必要條件，主旨單獨命中不認定（防偽造/轉寄誤認）。
 * - requireSubject：共用網域（google.com／apple.com／microsoft.com…）寄來的信
 *   太多種（一次性購買、訂單、出貨、門票），主旨或內文關鍵字沒命中就不成立。
 * - bodyKeywords：主旨看不出服務時（例：Apple 收據主旨只有「您的收據」），
 *   內文出現訂閱字樣才算命中；買 App 的收據內文沒有訂閱字樣，自然排除。
 * 順序重要：較具體的放前面（例：iCloud 要在 Apple 通用條目前）。
 */

export const PATTERNS = [
  {
    key: 'netflix', name: 'Netflix', category: '影音', cycle: 'monthly',
    domains: ['netflix.com'],
    subjects: [/netflix/i, /會員資格/, /帳單/],
    defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'spotify', name: 'Spotify', category: '音樂', cycle: 'monthly',
    domains: ['spotify.com'],
    subjects: [/spotify/i, /premium/i],
    defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'youtube', requireSubject: true, name: 'YouTube Premium', category: '影音', cycle: 'monthly',
    domains: ['google.com', 'youtube.com', 'googleplay.com'],
    subjects: [/youtube premium/i],
    bodyKeywords: [/youtube premium/i],
    defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'google-one', requireSubject: true, name: 'Google One', category: '雲端', cycle: 'monthly',
    domains: ['google.com', 'googleplay.com'],
    subjects: [/google one/i],
    bodyKeywords: [/google one/i],
    defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'icloud', requireSubject: true, name: 'iCloud+', category: '雲端', cycle: 'monthly',
    domains: ['apple.com', 'email.apple.com', 'itunes.com'],
    subjects: [/icloud/i],
    bodyKeywords: [/icloud\+?/i],
    defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    // Apple 通用：主旨幾乎必含 Apple，裸 \bapple\b 會讓買 App／出貨信全中（QA P0-1），
    // 只認訂閱專屬主旨，或內文出現訂閱／續訂字樣。
    key: 'apple', requireSubject: true, name: 'Apple', category: '其他', cycle: 'monthly',
    domains: ['apple.com', 'email.apple.com', 'itunes.com'],
    subjects: [/APPLE\.COM\/BILL/i, /訂閱/, /subscription/i, /續訂/, /renewal/i],
    bodyKeywords: [/訂閱/, /subscription/i, /自動續訂/, /續訂/, /renewal/i, /APPLE\.COM\/BILL/i],
    defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    // 不放 disney.com：樂園門票、商店訂單也從那個網域寄（QA P0-2 F3）。
    key: 'disney', requireSubject: true, name: 'Disney+', category: '影音', cycle: 'monthly',
    domains: ['disneyplus.com', 'email.disneyplus.com'],
    subjects: [/disney\+/i],
    bodyKeywords: [/disney\+/i],
    defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'kkbox', name: 'KKBOX', category: '音樂', cycle: 'monthly',
    domains: ['kkbox.com'],
    subjects: [/kkbox/i],
    defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'chatgpt', name: 'ChatGPT', category: 'AI／軟體', cycle: 'monthly',
    domains: ['openai.com'],
    subjects: [/chatgpt/i, /openai/i],
    defaultCurrency: 'USD', currencyHint: 'USD'
  },
  {
    key: 'xbox', requireSubject: true, name: 'Xbox Game Pass', category: '遊戲', cycle: 'monthly',
    domains: ['xbox.com', 'microsoft.com', 'email.microsoft.com'],
    subjects: [/xbox game pass/i, /game pass/i],
    bodyKeywords: [/game pass/i],
    defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    // 不放裸「任天堂」：eShop 買斷遊戲收據主旨也寫任天堂（QA P0-2 F4）。
    key: 'nintendo', requireSubject: true, name: 'Nintendo Switch Online', category: '遊戲', cycle: 'monthly',
    domains: ['nintendo.com', 'email.nintendo.com'],
    subjects: [/nintendo switch online/i, /switch online/i],
    bodyKeywords: [/switch online/i],
    defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'cht', name: '中華電信', category: '電信／網路', cycle: 'monthly', type: 'bill',
    domains: ['cht.com.tw', 'emome.net'],
    subjects: [/中華電信/, /電子帳單/, /hami/i, /emome/i],
    defaultCurrency: 'TWD', currencyHint: 'TWD'
  }
];

/* 已扣款信號（過去式／已發生）：候選成立的核心證據。
 * 只寫「付款方式」「立即付款」的促銷信沒有這些字，自然排除（QA P0-2）。 */
export const CHARGED_KEYWORDS = [
  '已扣款', '扣款金額', '本次扣款', '本期扣款', '本月扣款', '已收取', '已向您收取',
  '已付款', '已支付', '付款完成', '扣款成功', '收據', '帳單金額',
  'charged', 'billed', 'payment received', 'receipt', 'invoice',
  'thank you for your payment', '感謝您的付款', '感謝您付款'
];

/* 帳單待繳信號（電信／水電類：還沒繳，但帳單已成立） */
export const BILL_DUE_KEYWORDS = [
  '應繳金額', '應繳總額', '本期應繳', '繳納期限', '繳費期限', 'amount due', 'balance due'
];

/* 試用到期信號：必須是「即將結束」語意，裸 your trial 會把招攬信誤認（QA P1-6） */
export const TRIAL_KEYWORDS = [
  '試用即將到期', '試用期將結束', '試用即將結束', '試用結束', '試用期滿', '免費試用即將',
  'trial ending', 'trial ends', 'trial is ending', 'trial will end', 'trial expires',
  'your trial ends', 'your trial is ending', 'your free trial ends'
];

export const PRICE_CHANGE_KEYWORDS = [
  '價格調整', '價格將調整', '漲價', '新價格', '訂閱價格', '將調整為',
  'price change', 'price increase', 'price adjustment', 'new price',
  'price will increase', 'price is changing'
];

/* 續訂提醒信號（還沒扣，但已是使用中訂閱的證據） */
export const RENEWAL_KEYWORDS = [
  '自動續訂', '即將續訂', '續訂提醒', '下次扣款', '下期扣款',
  'will renew', 'auto-renew', 'renews on', 'next payment', 'next billing'
];

/* 促銷信號：出現在主旨直接排除（收據主旨不會寫優惠／立即升級）；
 * 只出現在內文時，若同時有已扣款信號視為收據頁尾推銷，不排除。 */
export const PROMO_SUBJECT_KEYWORDS = [
  '優惠', '限時', '特價', '折扣', '立即升級', '立即訂閱', '馬上訂閱', '免費試用開始',
  'special offer', 'limited time', 'upgrade now', '% off', 'start your', 'join now',
  '門票', 'ticket', '出貨', '已出貨', 'shipped', 'your order has shipped'
];

/* 相容舊引用 */
export const RECEIPT_KEYWORDS = CHARGED_KEYWORDS.concat(BILL_DUE_KEYWORDS, TRIAL_KEYWORDS, PRICE_CHANGE_KEYWORDS, RENEWAL_KEYWORDS);

/* 退款信號（陳述式才算）：
 * - 主旨含 退款／refund 直接算：收據主旨不會寫退款。
 * - 內文只認「已發生」的說法（已退款／退款金額／refunded）；「申請退款」
 *   「退款政策」這種條件式常出現在收據頁尾（例：Apple 收據），不算。 */
export const REFUND_KEYWORDS = [
  '已退款', '退款已完成', '退款完成', '已將款項退回', '款項已退回', '款項退回',
  '退款金額', '已退費', '退費已完成', '退費金額',
  'refunded', 'refund issued', 'refund has been', 'your refund', 'refund request',
  'refund confirmation', 'refund approved', 'refund complete', 'we have refunded',
  "we've refunded", 'we refunded'
];

/* 取消信號（陳述式才算）：
 * - STRONG：取消已成定局的過去式陳述。
 * - WEAK：未來式（將取消／will be cancelled）——續訂提醒信與試用到期信也會這樣寫。
 * - 兩者判定前都先剔除條件／指示性句子（「若您已取消訂閱，請忽略此信」是頁尾
 *   條件句，不是取消事實，2026-12-14 QA P1-1）；主旨本身寫已取消則直接算。
 * - 裸「取消訂閱」不算：試用到期信常寫「如不想續訂請取消訂閱」（指示，非事實）。
 * - 另有兩條 regex 抓「訂閱將於…取消」「將於…取消」這種中間夾日期的寫法。 */
export const CANCEL_STRONG_KEYWORDS = [
  '已取消', '訂閱已取消', '已取消訂閱', '取消成功',
  'subscription cancelled', 'subscription has been cancelled',
  'has been cancelled', 'has been canceled', 'is cancelled',
  'cancellation confirmed',
  'cancelled your subscription', 'canceled your subscription'
];

export const CANCEL_WEAK_KEYWORDS = [
  '將取消', '即將取消',
  '取消您的訂閱', '取消你訂閱的', '取消了你的訂閱',
  'will be cancelled', 'will be canceled'
];

/* 相容舊引用：STRONG + WEAK 全表（判定邏輯請用 isCancellationEmail，不要直接掃全表） */
export const CANCEL_KEYWORDS = CANCEL_STRONG_KEYWORDS.concat(CANCEL_WEAK_KEYWORDS);

/* 條件／指示性句子標記：含這些的句子是在假設或教使用者怎麼做，
 * 不是事實陳述，取消／失敗判定前先整句剔除（QA P1-1/P1-2）。 */
export const CONDITIONAL_MARKERS = [
  '若', '如果', '如已', '請忽略', '忽略此信', '忽略本信',
  'if you', 'if already', 'please ignore', 'ignore this', 'in case'
];

export const CANCEL_INDICATIVE_MARKERS = [
  '自動續訂', '若要取消', '如需取消', '如不想續訂', '不想續訂', '請取消',
  'unless', 'if you want to cancel', 'to cancel your', 'cancel anytime'
];

export const CANCEL_PATTERNS = [
  /訂閱將[^。\n]{0,30}取消/, // 您的訂閱將於 2027 年 7 月 17 日取消
  /將於[^。\n]{0,20}取消/     // 將於 2027-07-17 取消
];

/* 扣款失敗信號：付款沒成功就不是使用中訂閱的證據。
 * 「若付款失敗，服務將中斷」是續訂提醒的警告句，判定前剔除條件句（QA P1-2）。
 * 「請更新付款方式」單獨出現不算（到期提醒也會寫）。 */
export const FAILURE_KEYWORDS = [
  '付款失敗', '扣款失敗', '無法扣款', '扣款未成功', '付款未成功', '授權失敗',
  'payment failed', 'payment failure', "couldn't charge", 'could not charge',
  'payment declined', 'card declined', 'charge failed', 'billing failed',
  'unable to charge', 'payment unsuccessful'
];

/* Gmail list 查詢：寄件網域 ＋ 主旨收據關鍵字雙重過濾（QA P0-3）。
 * 站上文案說「只查詢已知商家的收據信」，查詢就必須真的只查收據類主旨，
 * 不能只用 from 網域把 google.com／microsoft.com 的全部信抓回來解析。 */
export const SEARCH_SUBJECT_KEYWORDS = [
  '收據', 'receipt', '訂閱', 'subscription', '帳單', 'invoice', 'billing',
  '付款', 'payment', '扣款', 'charged', '續訂', 'renewal', '試用', 'trial',
  '價格', 'price', 'premium'
];

export function gmailSearchQuery() {
  const domains = [];
  PATTERNS.forEach(function (p) {
    p.domains.forEach(function (d) { if (!domains.includes(d)) domains.push(d); });
  });
  return 'from:{' + domains.join(' ') + '} subject:{' + SEARCH_SUBJECT_KEYWORDS.join(' ') + '} newer_than:12m';
}
