-- 訂閱管家 schema v3（2026-12-10，擴充性衝刺第一件：帳號隔離）
-- subs / price_history / scan_candidates 全加 user_id（登入 email，小寫）；
-- 舊資料 user_id 先寫 'legacy'，首次登入時由後端認領到該 user 名下（只一次）。
-- gmail_accounts 從 id=1 單行改成 user_id 主鍵，一人一組 token；
-- 新增 user_feed_tokens（行事曆 .ics 個人訂閱權杖，只存雜湊）。
-- 正式環境由 functions/api/subs.js 的 ensureSchema() 與 functions/gmail-store.js
-- 的 ensureGmailSchema() 自癒補欄位／重建表；此檔供本機/手動建表與文件對照用。

ALTER TABLE subs ADD COLUMN user_id TEXT NOT NULL DEFAULT 'legacy';
CREATE INDEX IF NOT EXISTS idx_subs_user ON subs(user_id);

ALTER TABLE price_history ADD COLUMN user_id TEXT NOT NULL DEFAULT 'legacy';
CREATE INDEX IF NOT EXISTS idx_price_history_user ON price_history(user_id);

ALTER TABLE scan_candidates ADD COLUMN user_id TEXT NOT NULL DEFAULT 'legacy';
CREATE INDEX IF NOT EXISTS idx_scan_candidates_user ON scan_candidates(user_id);

CREATE TABLE IF NOT EXISTS user_feed_tokens (
  user_id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- gmail_accounts 重建：舊表 id=1 單行 → user_id 主鍵，舊帳號先歸 'legacy'
CREATE TABLE IF NOT EXISTS gmail_accounts_new (
  user_id TEXT PRIMARY KEY,
  email TEXT NOT NULL DEFAULT '',
  refresh_token_enc TEXT NOT NULL,
  iv TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT OR IGNORE INTO gmail_accounts_new (user_id, email, refresh_token_enc, iv, created_at, updated_at)
  SELECT 'legacy', email, refresh_token_enc, iv, created_at, updated_at FROM gmail_accounts;
DROP TABLE gmail_accounts;
ALTER TABLE gmail_accounts_new RENAME TO gmail_accounts;
