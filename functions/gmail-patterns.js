/* 訂閱管家 — Gmail 收據比對表（可擴充）
 * 每條 pattern：寄件網域 ＋ 主旨關鍵字 ＋ 預設價目（沿用 app.js PRESETS，不另編價格）。
 * 沒寫 defaultAmount 的商家（Apple、ChatGPT 以外皆為變動價或未收錄價目）：
 * 掃描時以信件金額為準，抓不到金額就不列入候選（列入未解析清單）。
 * 幣別提示 currencyHint 只在金額只有裸 $ 時用（例：OpenAI 收美元、其餘預設台幣）。
 *
 * 比對分數：網域命中 +2、主旨關鍵字命中 +2；>= 2 才認定。
 * 順序重要：較具體的放前面（例：iCloud 要在 Apple 通用條目前）。
 */

export const PATTERNS = [
  {
    key: 'netflix', name: 'Netflix', category: '影音', cycle: 'monthly',
    domains: ['netflix.com'],
    subjects: [/netflix/i, /會員資格/, /帳單/],
    defaultAmount: 390, defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'spotify', name: 'Spotify', category: '音樂', cycle: 'monthly',
    domains: ['spotify.com'],
    subjects: [/spotify/i, /premium/i],
    defaultAmount: 149, defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'youtube', name: 'YouTube Premium', category: '影音', cycle: 'monthly',
    domains: ['google.com', 'youtube.com', 'googleplay.com'],
    subjects: [/youtube premium/i, /YouTube Premium/],
    defaultAmount: 199, defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'google-one', name: 'Google One 100GB', category: '雲端', cycle: 'monthly',
    domains: ['google.com', 'googleplay.com'],
    subjects: [/google one/i],
    defaultAmount: 65, defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'icloud', name: 'iCloud+', category: '雲端', cycle: 'monthly',
    domains: ['apple.com', 'email.apple.com', 'itunes.com'],
    subjects: [/icloud/i],
    defaultAmount: 90, defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'apple', name: 'Apple', category: '其他', cycle: 'monthly',
    domains: ['apple.com', 'email.apple.com', 'itunes.com'],
    subjects: [/APPLE\.COM\/BILL/i, /\bapple\b/i, /App Store/i, /收據/],
    defaultAmount: null, defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'disney', name: 'Disney+', category: '影音', cycle: 'monthly',
    domains: ['disneyplus.com', 'disney.com', 'email.disneyplus.com'],
    subjects: [/disney\+/i, /迪士尼/],
    defaultAmount: 270, defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'kkbox', name: 'KKBOX', category: '音樂', cycle: 'monthly',
    domains: ['kkbox.com'],
    subjects: [/kkbox/i],
    defaultAmount: 149, defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'chatgpt', name: 'ChatGPT', category: 'AI／軟體', cycle: 'monthly',
    domains: ['openai.com'],
    subjects: [/chatgpt/i, /openai/i],
    defaultAmount: 20, defaultCurrency: 'USD', currencyHint: 'USD'
  },
  {
    key: 'xbox', name: 'Xbox Game Pass', category: '遊戲', cycle: 'monthly',
    domains: ['xbox.com', 'microsoft.com', 'email.microsoft.com'],
    subjects: [/xbox game pass/i, /game pass/i],
    defaultAmount: null, defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'nintendo', name: 'Nintendo Switch Online', category: '遊戲', cycle: 'monthly',
    domains: ['nintendo.com', 'email.nintendo.com'],
    subjects: [/nintendo switch online/i, /任天堂/],
    defaultAmount: null, defaultCurrency: 'TWD', currencyHint: 'TWD'
  },
  {
    key: 'cht', name: '中華電信', category: '其他', cycle: 'monthly',
    domains: ['cht.com.tw', 'emome.net'],
    subjects: [/中華電信/, /hami/i, /emome/i],
    defaultAmount: null, defaultCurrency: 'TWD', currencyHint: 'TWD'
  }
];

/* 收據信號關鍵字：有金額還不夠，內文或主旨至少要出現其一才認定為收據類信件
 * （避免行銷信提到價格就誤判，例如 Netflix 推薦信寫「方案 NT$390 起」）。 */
export const RECEIPT_KEYWORDS = [
  '收據', '扣款', '付款', '已付款', '已收取', '帳單', '訂閱確認', '續訂',
  'receipt', 'payment', 'charged', 'billed', 'subscription',
  '試用即將到期', '試用期將結束', '試用結束', '免費試用即將', 'trial ending', 'trial ends',
  '價格調整', '價格將調整', '漲價', '新價格', 'price change', 'price increase', '將調整為'
];

export const TRIAL_KEYWORDS = [
  '試用即將到期', '試用期將結束', '試用結束', '試用期滿', '免費試用即將',
  'trial ending', 'trial ends', 'trial is ending', 'your trial'
];

export const PRICE_CHANGE_KEYWORDS = [
  '價格調整', '價格將調整', '漲價', '新價格', '訂閱價格', '將調整為',
  'price change', 'price increase', 'price adjustment', 'new price'
];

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
 * - 「已取消／將取消／即將取消」是取消已成定局的說法。
 * - 裸「取消訂閱」不算：試用到期信常寫「如不想續訂請取消訂閱」（指示，非事實）。
 * - 另有兩條 regex 抓「訂閱將於…取消」「將於…取消」這種中間夾日期的寫法。 */
export const CANCEL_KEYWORDS = [
  '已取消', '將取消', '即將取消', '訂閱已取消', '已取消訂閱',
  '取消您的訂閱', '取消你訂閱的', '取消了你的訂閱', '取消成功',
  'subscription cancelled', 'subscription has been cancelled',
  'has been cancelled', 'has been canceled', 'will be cancelled',
  'will be canceled', 'is cancelled', 'cancellation confirmed',
  'cancelled your subscription', 'canceled your subscription'
];

export const CANCEL_PATTERNS = [
  /訂閱將[^。\n]{0,30}取消/, // 您的訂閱將於 2027 年 7 月 17 日取消
  /將於[^。\n]{0,20}取消/     // 將於 2027-07-17 取消
];

// Gmail list 查詢用：把 pattern 網域組成 from:{...}（Gmail OR 語法）
export function gmailSearchQuery() {
  const domains = [];
  PATTERNS.forEach(function (p) {
    p.domains.forEach(function (d) { if (!domains.includes(d)) domains.push(d); });
  });
  return 'from:{' + domains.join(' ') + '} newer_than:12m';
}
