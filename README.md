# 📋 訂閱管家（sub-tracker）

忘記自己訂了什麼、錢花去哪的終結者。手機優先的訂閱管理網頁：記錄每筆訂閱、下次扣款倒數、月曆檢視、每月花費統計、到期前提醒。

## 功能（MVP 第一版）

- **首頁**：本月已扣金額、下月預估、7 天內扣款清單、每月花費分類長條圖、即將扣款紅色橫幅
- **訂閱清單**：卡片式，下次扣款倒數、累計已付金額；可編輯；「取消訂閱」只改狀態（保留歷史供累計計算），「刪除」才是永久移除
- **新增/編輯**：常見訂閱一鍵帶入（Netflix 390、Spotify 149、YouTube Premium 199、iCloud+ 90、Google One 100GB 65、Disney+ 270、KKBOX 149，皆可再改）
- **月曆**：當月扣款日紅點標記，可切換月份；試用到期日也標示
- **取消指南**：7 個常見訂閱的取消路徑文字說明
- **到期提醒**：`GET /api/due` 回傳 7 天內扣款＋3 天內試用到期清單；有設 Resend 金鑰則自動發 email
- **Gmail 收據掃描**：唯讀 OAuth 授權，掃過去 12 個月收據（Netflix、Spotify、Apple、Google／YouTube Premium、Disney+、KKBOX、iCloud+、Google One、ChatGPT、Xbox Game Pass、Nintendo Switch Online、中華電信等），解析成候選清單，使用者勾選確認才匯入；不自動寫入、不存信件全文、refresh token AES-GCM 加密存 D1

## 技術

- 純 vanilla JS，無 build step；手機優先 RWD
- Cloudflare Pages + Functions + D1（架構同 shift-fill）
- 核心日期邏輯 `public/logic.js` 為純函數，前端與後端（`functions/logic.js`，同一份複製）共用
- USD 統計以固定匯率 1:32 換算台幣，UI 標示「估算」
- 月底規則：1/31 月繳 → 2 月取 28 日（閏年 29 日），之後月份回到 31 日（錨點保留）

## 資料表

`subs`：id, name, amount, currency('TWD'/'USD'), cycle(weekly/monthly/quarterly/halfyear/yearly/custom), cycle_days, first_billing(YYYY-MM-DD), pay_method, category, note, status(trial/active/paused/cancelled), trial_end, created_at, updated_at

## Cloudflare 部署步驟

1. 在 Cloudflare Dashboard 建立 Pages 專案，連結此 repo（或直接上傳 `public/`＋`functions/`）
2. 建立 D1 資料庫（例：`subtracker-db`），在 Pages 專案 → Settings → Functions → D1 bindings 加上變數名 `DB`
3. 部署後首次呼叫任意 API 會自動建表（`ensureSchema`，同 shift-fill 自癒寫法）；或手動執行 `migrations/0001_schema.sql`
4. （選用）提醒 email：在 Pages → Settings → Environment variables 加上：
   - `RESEND_API_KEY`：Resend API 金鑰（到 resend.com 申請免費額度）
   - `REMIND_EMAIL`：收通知的 email
   - `RESEND_FROM`：（選用）寄件者，預設 `訂閱管家 <onboarding@resend.dev>`
   - 未設定時 `/api/due` 只回 JSON，不影響使用
5. （選用）Gmail 收據掃描：先在 Google Cloud Console 建 OAuth 2.0 用戶端（網頁應用程式），
   已授權的重新導向 URI 填 `https://sub-tracker-83g.pages.dev/api/gmail/callback`，
   再到 Pages → Settings → Environment variables 加上：
   - `GOOGLE_CLIENT_ID`：OAuth 用戶端 ID
   - `GOOGLE_CLIENT_SECRET`：OAuth 用戶端密鑰
   - `GMAIL_TOKEN_KEY`：base64 的 32 位元組金鑰（refresh token AES-GCM 加密用，
     產生方式：`openssl rand -base64 32`；遺失則須重新連接 Gmail）
   - 三者缺一，`/api/gmail/auth` 回 `oauth_not_configured`／`token_key_not_configured`，
     不影響既有訂閱功能；授權範圍僅 `gmail.readonly`

## Gmail 收據掃描（流程與限制）

- 前端「掃描」頁三步：① 連接 Gmail（唯讀授權）② 開始掃描 ③ 勾選候選清單、確認匯入。
- 後端端點：`GET /api/gmail/status`、`GET /api/gmail/auth`、`GET /api/gmail/callback`、
  `POST /api/gmail/scan`、`POST /api/gmail/import`、`POST /api/gmail/disconnect`。
- 比對表在 `functions/gmail-patterns.js`（寄件網域＋主旨關鍵字＋預設價目），解析在
  `functions/gmail-parse.js`（純函數）；新商家加一條 pattern 即可。
- 匯入去重三層：同次掃描內同商家同金額同月合併、同一 Gmail 訊息 id 不重複匯入、
  已有使用中同名訂閱不重複建檔；已取消訂閱又收到扣款信時標「已取消仍扣款」提醒。
- 已知限制：收據未寫明週期時預設月繳（年繳收據請匯入後到清單編輯）；Apple 收據
  金額隨項目浮動，無預設價、抓不到金額就不列入候選（列入「未辨識」清單）。
- 測試：`node ~/workspace/sub-tracker-tests/gmail-test.mjs`（98 項，12 家假收據全過）。

## 提醒排程

用 [cron-job.org](https://cron-job.org)（免費）新增一個排程：

- URL：`https://你的網域/api/due`
- 頻率：每天一次（建議早上 8 點）
- 有到期項目＋有設 Resend 金鑰 → 自動寄 email；沒設 → 只記錄 JSON

## 本機開發

```bash
cd ~/workspace/sub-tracker
python3 -m http.server 8080 --directory public
# 開 http://localhost:8080（API 需接 Cloudflare 或用 wrangler）
npx wrangler pages dev public --d1 DB=subtracker-db
```

## 測試

```bash
node ~/workspace/sub-tracker-tests/test.js   # 32 個邏輯測試
node ~/workspace/sub-tracker-tests/gmail-test.mjs   # 98 個 Gmail 解析測試
```

## 第二版（未做）

Gmail 收據掃描、財政部電子發票 API 自動匯入、價格異動歷史、家庭分攤。
