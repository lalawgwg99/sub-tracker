#!/bin/bash
# 訂閱管家 — 本機備份腳本（擴充性衝刺，第三件）
# 用法：
#   BACKUP_TOKEN='<備份權杖>' BACKUP_URL='https://sub-tracker-83g.pages.dev/api/admin/backup' \
#     bash ~/workspace/sub-tracker/backup.sh
# 權杖只走環境變數，絕不寫死在腳本裡、絕不進 repo。
# 備份存到 ~/workspace/goals/sub-tracker/hidden_files/backups/（不進 repo）。
# 排程：每週跑一次（見 README「備份排程」一節，用 Muse cron 跑這支腳本）。
set -u

BACKUP_URL="${BACKUP_URL:-https://sub-tracker-83g.pages.dev/api/admin/backup}"
OUT_DIR="${BACKUP_DIR:-$HOME/workspace/goals/sub-tracker/hidden_files/backups}"
STAMP="$(date +%Y-%m-%d-%H%M)"
OUT_FILE="$OUT_DIR/sub-tracker-backup-$STAMP.json"

if [ -z "${BACKUP_TOKEN:-}" ]; then
  echo "失敗：沒有設 BACKUP_TOKEN（環境變數）。備份權杖存在 Cloudflare Pages 環境變數，不要寫進腳本。" >&2
  exit 2
fi

mkdir -p "$OUT_DIR" || { echo "失敗：建不出備份目錄 $OUT_DIR" >&2; exit 2; }

# -f：HTTP 4xx/5xx 就失敗，不要把錯誤頁存成備份假裝成功
# Access 擋在前面：有設 CF_ACCESS_CLIENT_ID/SECRET 時一併帶上 Service Token，
# 沒有（例如本機測試 stub）就不帶。
ACCESS_HEADERS=()
if [ -n "${CF_ACCESS_CLIENT_ID:-}" ] && [ -n "${CF_ACCESS_CLIENT_SECRET:-}" ]; then
  ACCESS_HEADERS=(-H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET")
fi
if ! curl -fsSL "${ACCESS_HEADERS[@]}" -H "Authorization: Bearer $BACKUP_TOKEN" "$BACKUP_URL" -o "$OUT_FILE"; then
  echo "失敗：備份端點呼叫失敗（$BACKUP_URL），檔案未存。" >&2
  rm -f "$OUT_FILE"
  exit 1
fi

# 驗：是合法 JSON、且有 tables 欄位
if ! python3 - "$OUT_FILE" <<'EOF'
import json, sys
with open(sys.argv[1], encoding='utf-8') as f:
    d = json.load(f)
tables = d.get('tables') or {}
counts = d.get('counts') or {}
print('備份驗證：' + ', '.join('%s=%s' % (k, counts.get(k, len(v))) for k, v in sorted(tables.items())))
if 'subs' not in tables:
    print('失敗：備份裡沒有 subs 表', file=sys.stderr)
    sys.exit(1)
EOF
then
  echo "失敗：備份檔不是合法 JSON 或缺表，已保留檔案供檢查：$OUT_FILE" >&2
  exit 1
fi

SIZE="$(wc -c < "$OUT_FILE" | tr -d ' ')"
echo "備份成功：$OUT_FILE（$SIZE bytes）"
# 只留最近 8 份，舊的自動清掉
ls -t "$OUT_DIR"/sub-tracker-backup-*.json 2>/dev/null | tail -n +9 | xargs -r rm -f
exit 0
