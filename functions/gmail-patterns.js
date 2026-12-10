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
    key: 'chatgpt', name: 'ChatGPT', category: '工具', cycle: 'monthly',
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

// Gmail list 查詢用：把 pattern 網域組成 from:{...}（Gmail OR 語法）
export function gmailSearchQuery() {
  const domains = [];
  PATTERNS.forEach(function (p) {
    p.domains.forEach(function (d) { if (!domains.includes(d)) domains.push(d); });
  });
  return 'from:{' + domains.join(' ') + '} newer_than:12m';
}
