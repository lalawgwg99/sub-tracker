-- 訂閱管家 schema v2（2026-12-10，第一期）
-- 統一模型（PLAN §2）：subs 擴充 type / payment_mode / 信用卡雙日期 / 分期 / 提醒 / 來源 / 偵測欄位；
-- 新增 price_history（漲價紀錄）與 scan_candidates（掃描候選，勾選才匯入）。
-- 正式環境由 functions/api/subs.js 的 ensureSchema() 以 ALTER TABLE 自癒補欄位；
-- 此檔供本機/手動建表與文件對照用（已存在的欄位/表以 IF NOT EXISTS 保護）。

ALTER TABLE subs ADD COLUMN type TEXT NOT NULL DEFAULT 'subscription';
ALTER TABLE subs ADD COLUMN payment_mode TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE subs ADD COLUMN statement_day INTEGER;
ALTER TABLE subs ADD COLUMN due_day INTEGER;
ALTER TABLE subs ADD COLUMN min_payment REAL;
ALTER TABLE subs ADD COLUMN auto_pay INTEGER NOT NULL DEFAULT 0;
ALTER TABLE subs ADD COLUMN card_last4 TEXT DEFAULT '';
ALTER TABLE subs ADD COLUMN remind_days TEXT DEFAULT '';
ALTER TABLE subs ADD COLUMN source TEXT DEFAULT '';
ALTER TABLE subs ADD COLUMN source_ref TEXT DEFAULT '';
ALTER TABLE subs ADD COLUMN last_seen_amount REAL;
ALTER TABLE subs ADD COLUMN price_changed_at TEXT;
ALTER TABLE subs ADD COLUMN is_paid INTEGER NOT NULL DEFAULT 0;
ALTER TABLE subs ADD COLUMN paid_at TEXT;
ALTER TABLE subs ADD COLUMN detected_at TEXT;
ALTER TABLE subs ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 1;
ALTER TABLE subs ADD COLUMN total_amount REAL;
ALTER TABLE subs ADD COLUMN total_installments INTEGER;
ALTER TABLE subs ADD COLUMN paid_installments INTEGER NOT NULL DEFAULT 0;
ALTER TABLE subs ADD COLUMN installment_amount REAL;
ALTER TABLE subs ADD COLUMN first_installment_date TEXT;
ALTER TABLE subs ADD COLUMN interest_rate REAL;
ALTER TABLE subs ADD COLUMN interest_included TEXT DEFAULT '';
ALTER TABLE subs ADD COLUMN settled INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sub_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  seen_at TEXT NOT NULL,
  source TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_price_history_sub ON price_history(sub_id);

CREATE TABLE IF NOT EXISTS scan_candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'TWD',
  cycle TEXT NOT NULL DEFAULT 'monthly',
  cycle_days INTEGER,
  first_billing TEXT,
  type TEXT NOT NULL DEFAULT 'subscription',
  source TEXT DEFAULT '',
  source_ref TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scan_candidates_status ON scan_candidates(status);
