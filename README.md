# 📋 訂閱管家（sub-tracker）

忘記自己訂了什麼、錢花去哪的終結者。手機優先的訂閱管理網頁：記錄每筆訂閱、下次扣款倒數、月曆檢視、每月花費統計、到期前提醒。

## 功能（第一期，2026-12-10）

- **今天**：本月待繳總額一個大數字（等寬數字、千分位）、本月總額／已扣、今年預估總支出（年繳取原價，其餘月平均 ×12；分期取剩餘總額）、今天＋7 天內清單（逾期最先、紅字；手動繳寫「去繳費」、自動扣寫「等扣款」）、隱私四句話
- **清單**：全部項目按下次繳費日排，點一筆展開（取消路徑、「去官網查」官方連結、已繳打勾）；月曆、統計（每月分佈＋年度 breakdown，各分類年總額加總＝年度總計）、取消指南、Gmail 掃描、匯出與行事曆、隱私與資料收進摺疊
- **行事曆同步**：`GET /api/calendar.ics` 輸出 .ics（使用中訂閱的下次扣款日，每筆一個 VEVENT，含名稱、金額、到期日，提前 1 天提醒）；清單頁「訂閱行事曆」按鈕（webcal://，iPhone、Google、Outlook 都能訂）＋「下載 .ics」按鈕；不存任何行事曆帳號密碼
- **匯出**：清單頁「匯出 CSV」與「匯出 JSON」，前端直接從已載入的清單產生檔案下載，不經後端；CSV 欄位：名稱、類型、金額、幣別、週期、下次扣款日、狀態、來源（BOM，Excel 直接認繁中）
- **新增**（2026-12-11 改 3 套模板）：訂閱／帳單／貸險一套（名稱→金額→週期／下次扣款日→繳費方式→分類；分類跟著類型走；名稱自動帶入只帶分類與週期、不帶金額）、信用卡一套（結帳日＋繳款截止日附跨月預覽、繳費三選自動扣全額／最低／手動）、稅費一套（稅目先選自動帶法定截止日、金額可留空）；分期歸貸險「分期付款」分類（總額／期數／已繳幾期／剩幾期／下期日，最後一期補尾數）；帳單金額可留空顯示「依帳單」
- **到期提醒**：`GET /api/due` 按每筆 type 與 remind_days 發（訂閱／信用卡／生活帳單 7,3,1,0；貸款保險 14,7,3；年度稅費 30,14,7），逾期再提醒一次，手動繳完打勾就停；有設 Resend 金鑰則自動發 email
- **Gmail 收據掃描**：唯讀 OAuth 授權，掃過去 12 個月收據（Netflix、Spotify、Apple、Google／YouTube Premium、Disney+、KKBOX、iCloud+、ChatGPT、Xbox Game Pass、Nintendo Switch Online、中華電信等），解析成候選清單，使用者勾選確認才匯入；不自動寫入、不存信件全文、refresh token AES-GCM 加密存 D1
- **一鍵刪除**：`POST /api/account/delete-all`（需 confirm=DELETE_ALL），刪 subs、price_history、scan_candidates、Gmail token
- **UI**：D7 柔和生活 C（暖灰底＋細線＋紅色只給逾期／3 天內），三個分頁、線性圖標、深色模式、系統減動效；390px 基準截圖見 `~/workspace/sub-tracker-tests/shots/`

## 技術

- 純 vanilla JS，無 build step；手機優先 RWD
- Cloudflare Pages + Functions + D1（架構同 shift-fill）
- 核心日期邏輯 `public/logic.js` 為純函數，前端與後端（`functions/logic.js`，同一份複製）共用
- USD 統計以固定匯率 1:32 換算台幣，UI 標示「估算」
- 月底規則：1/31 月繳 → 2 月取 28 日（閏年 29 日），之後月份回到 31 日（錨點保留）

## 資料表

`subs`（v4，見 `migrations/0002`～`0004`）：原 15 欄＋ type（subscription/credit_card/bill/loan_insurance/tax）、payment_mode（auto/auto_min/manual）、user_id（帳號隔離）、statement_day、due_day、min_payment、auto_pay、card_last4（只存末四碼）、remind_days、source、source_ref、last_seen_amount、price_changed_at、is_paid、paid_at、detected_at、confirmed、分期欄位 total_amount／total_installments／paid_installments／installment_amount／first_installment_date／interest_rate／interest_included／settled。另有 `price_history`（sub_id, amount, seen_at, source）與 `scan_candidates`（掃描候選，勾選才匯入）。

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
- 測試：`node ~/workspace/sub-tracker-tests/gmail-test.mjs`（115 項，12 家假收據全過）。

## 提醒排程

實際機制（2026-12-10 定）：Muse 排程每天 08:00（Asia/Taipei）打 `/api/due`，帶 Access Service Token header＋`Authorization: Bearer <DUE_CRON_SECRET>`；成功靜默、失敗才通知。不要用 cron-job.org（榮德沒有該服務帳號，從未設定過）。

- URL：`https://sub-tracker-83g.pages.dev/api/due`（系統模式只認 cron 密鑰）
- 頻率：每天一次（建議早上 8 點；人多時可改每 30 分鐘打一次，進度存在伺服器、打到 done 為止不會重寄）
- 有到期項目＋有設 Resend 金鑰 → 自動寄 email；沒設 → 只記錄 JSON
- 分批：一次最多處理 50 個 user，進度寫 reminder_runs（run_id＝當天日期）；Resend 每天到 90 封就停寄（上限 100 封），沒寄的記 deferred、隔天繼續

## 帳號隔離（Cloudflare Access，2026-12-10 擴充性衝刺）

登入方式：Cloudflare Access（免費 50 人，不用寫登入程式）。**開關在 Cloudflare Dashboard，程式碼動不了，要手動做**：

1. Cloudflare Dashboard → 左側 **Zero Trust** → **Access** → **Applications** → **Add an application** → 選 **Self-hosted**。
2. Application name：`sub-tracker`；Application domain：`sub-tracker-83g.pages.dev`（子網域 `sub-tracker-83g`）。
3. **Policy**：Policy name `only-me`；Action `Allow`；Configure rules → Include → **Emails** → 填榮德本人的 email（只有他能登入；其他人要他另外加）。
4. 儲存後到 **Pages** → `sub-tracker` 專案 → **Settings** → **Environment variables**，加兩個變數（Production）：
   - `CF_ACCESS_TEAM_DOMAIN`＝你的 Zero Trust 團隊網域（例如 `xxx.cloudflareaccess.com`，在 Zero Trust → Settings → Team domain 看得到）
   - `CF_ACCESS_AUD`＝剛建的 Application 的 **Audience (AUD) Tag**（Application 詳情頁看得到，可選、建議填）
   - 另外加 `ADMIN_EMAIL`＝榮德本人的 email（備份端點的管理員）、`DUE_CRON_SECRET`＝一串隨機密鑰（cron 打 /api/due 用）、`BACKUP_TOKEN`＝另一串隨機密鑰（備份腳本用）
5. 重新部署一次（改環境變數後要重新部署才生效）。
6. 注意：Access 保護開啟後，cron-job.org 打 /api/due 會被 Access 擋下來——要在 Application 的 **Policies** 再加一條 **Bypass** 政策（Service Auth → 選 `Service Token`，或把 /api/due 的路徑排除在 Access 外；最簡單是 Policies 加一條 `Bypass`、Include `Service Token`，再到 Zero Trust → Access → Service Tokens 建一組 token 給 cron-job.org 帶上）。行事曆訂閱（webcal）：2026-12-11 已另建 Access 應用程式 `sub-tracker-calendar-feed`，只對路徑 `api/calendar.ics` 開 Bypass，函數層再驗個人權杖雜湊；預覽部署網域 `*.sub-tracker-83g.pages.dev` 同日納入主應用程式保護。

## 額度監看

`GET /api/admin/usage`（要 Access 登入）：回傳 user 數、subs 總數、今日已寄信數、今日沒寄成數、今日寫入估算、今天提醒執行進度。Resend 到 90 封就停寄，看到 sent_today 接近 90 就知道今天寄完了、剩下的明天繼續。

## 備份排程

- 備份端點：`GET /api/admin/backup`（Access 登入＋管理員 email，或 `Authorization: Bearer <BACKUP_TOKEN>`）；回傳整庫 JSON 下載（subs、price_history、scan_candidates、reminder_log、reminder_runs；不含 refresh token 與行事曆權杖）。
- 本機腳本：`backup.sh`（權杖只走環境變數 `BACKUP_TOKEN`，不寫死）。用法：
  ```bash
  BACKUP_TOKEN='<備份權杖>' bash ~/workspace/sub-tracker/backup.sh
  ```
  備份存到 `~/workspace/goals/sub-tracker/hidden_files/backups/`（不進 repo），只留最近 8 份。
- 排程：**每週跑一次**，用 Muse cron 跑上面那支腳本（腳本本身不建 cron；排程由 Muse cron 管理，失敗時腳本印錯、exit 非 0，不要假裝成功）。

## 部署失敗通知（Dashboard 手動開，程式碼動不了）

Cloudflare Dashboard → **Workers & Pages** → `sub-tracker` 專案 → **Settings** → **Notifications** → 開啟 **Deployment** 通知（部署失敗時寄信）。也可以在 Dashboard 右上角帳號 → **Notifications** → **Add** → 選 Pages 部署失敗事件。

## 本機開發

```bash
cd ~/workspace/sub-tracker
python3 -m http.server 8080 --directory public
# 開 http://localhost:8080（API 需接 Cloudflare 或用 wrangler）
npx wrangler pages dev public --d1 DB=subtracker-db
```

## 測試

```bash
node ~/workspace/sub-tracker-tests/test.js   # 181 個邏輯測試（信用卡雙日期、分期、每 2 個月、remind_days、逾期、手動已繳、年度總額、.ics）
node ~/workspace/sub-tracker-tests/gmail-test.mjs   # 115 個 Gmail 解析測試
node ~/workspace/sub-tracker-tests/auth-test.mjs   # 41 個帳號隔離測試（Access JWT 驗簽、D1 按 user 過濾、legacy 認領、權杖雜湊）
node ~/workspace/sub-tracker-tests/scale-test.mjs   # 39 個提醒分批＋額度監看測試（50 人一批、90 封停寄、deferred、游標接續）
node ~/workspace/sub-tracker-tests/backup-test.mjs   # 14 個備份端點測試（管理員權限、五張表、不含 token）
```

## 成本控制（硬性約束，2026-12-10 用戶親口定）

第一期總成本必須 ≤ US$10，最好是 $0。只准用免費額度。

| 項目 | 方案 | 金額 |
|---|---|---|
| Cloudflare Pages（託管＋Functions） | 免費方案 | US$0 |
| Cloudflare D1（資料庫） | 免費方案（5GB、每日 500 萬列讀取） | US$0 |
| 網域 | `sub-tracker-83g.pages.dev` 免費子網域，不買 .com | US$0 |
| Resend email 提醒 | 免費額度（100 封／天）；沒設金鑰只回 JSON，不寄信 | US$0 |
| 提醒排程 | Muse 排程，每天 08:00 打 /api/due | US$0 |
| Google OAuth（Gmail 唯讀掃描） | 憑證建立免費；公開上線若需 Google 驗證／CASA 評鑑，費用未定，**第一版不做** | US$0 |
| 其他 API | 不接任何付費 API | US$0 |
| **總計** | | **US$0** |

待付費、第一版不做的事（不要偷偷開下去）：

- 買網域（.com 約 US$11／年，已超 US$10 上限）→ 繼續用 pages.dev 免費子網域。
- Cloudflare Workers Paid（US$5／月）→ 不開，免費額度已夠用（Workers 請求 10 萬／天）。
- Google OAuth 驗證／CASA 評鑑（Gmail `gmail.readonly` 公開上線可能需要，費用待評估）→ 第一版 Gmail 掃描只維持現有測試模式，不為它付費上線。
- Resend 超出免費額度 → 不升級；用量到上限就只回 JSON、不寄信。
- 發票載具 appID、PDF 解析、任何付費 API → 全部是第二／三期，現階段不做、不申請付費項目。

## 第二版（未做）

財政部電子發票 API 自動匯入、家庭分攤。價格異動歷史後端表（price_history）已有、站上未呈現。Gmail 收據掃描已上線（見上）。
