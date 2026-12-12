#!/usr/bin/env bash
# Online backup of the n8n instance and project configuration.
#   npm run backup     (or: bash scripts/backup.sh)
# Creates backups/n8n-<timestamp>.tar.gz (chmod 600) containing:
#   - a consistent SQLite copy (sqlite3 online backup API; n8n keeps running)
#   - data/n8n/config (holds a copy of the encryption key)
#   - .env (encryption key), config/, workflows/, templates/, docker-compose.yml
# The archive CONTAINS SECRETS. Keep it private; never commit or upload it publicly.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
ts=$(date +%Y%m%d-%H%M%S)
work=$(mktemp -d "${TMPDIR:-/tmp}/n8n-backup.XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir -p backups "$work/data/n8n"

python3 -I - data/n8n/database.sqlite "$work/data/n8n/database.sqlite" <<'EOF'
import sqlite3, sys
src = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
dst = sqlite3.connect(sys.argv[2])
src.backup(dst)
ok = dst.execute("pragma integrity_check").fetchone()[0]
counts = {t: dst.execute(f"select count(*) from {t}").fetchone()[0] for t in ("workflow_entity", "credentials_entity", "user")}
dst.close(); src.close()
if ok != "ok":
    sys.exit(f"integrity_check failed: {ok}")
print(f"sqlite backup OK  integrity={ok}  workflows={counts['workflow_entity']} credentials={counts['credentials_entity']} users={counts['user']}")
EOF

cp -p data/n8n/config "$work/data/n8n/config"
cp -p .env docker-compose.yml package.json "$work/"
cp -rp config workflows templates "$work/"
(cd "$work" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS)

out="backups/n8n-$ts.tar.gz"
tar -czf "$out" -C "$work" .
chmod 600 "$out"
tar -tzf "$out" > /dev/null
echo "backup written: $out ($(du -h "$out" | cut -f1)) — contains secrets, keep private"
