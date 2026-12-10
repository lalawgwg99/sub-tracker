-- 訂閱管家 schema v4（2026-12-10，擴充性衝刺第二件：提醒分批＋額度監看）
-- reminder_runs：每天一筆提醒執行進度（run_id＝當天日期 YYYY-MM-DD）。
-- reminder_log：每天每位使用者的寄信紀錄（sent／deferred／no_due），
--   額度守門看這張表算今天已寄幾封；deferred 是今天沒寄成的，隔天繼續。

CREATE TABLE IF NOT EXISTS reminder_runs (
  run_id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  last_user_id TEXT DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  total_users INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reminder_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'sent'
);
CREATE INDEX IF NOT EXISTS idx_reminder_log_date ON reminder_log(sent_at);
