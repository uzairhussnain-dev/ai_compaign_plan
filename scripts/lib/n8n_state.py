"""Read-only checks on the n8n database (workflow table only; credentials are never read).

  n8n_state.py ids                  ids of all imported workflows
  n8n_state.py published            ids of published (active) workflows
  n8n_state.py match FILE...        fail unless each file equals the stored workflow
"""
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
db = sqlite3.connect(f"file:{ROOT}/data/n8n/database.sqlite?mode=ro", uri=True, timeout=10)
cmd = sys.argv[1] if len(sys.argv) > 1 else ""

if cmd == "ids":
    print("\n".join(r[0] for r in db.execute("select id from workflow_entity order by id")))
elif cmd == "published":
    rows = db.execute("select id from workflow_entity where active = 1 or activeVersionId is not null order by id")
    print("\n".join(r[0] for r in rows))
elif cmd == "match":
    bad = 0
    for name in sys.argv[2:]:
        want = json.loads(Path(name).read_text())
        row = db.execute("select name, nodes, connections, settings from workflow_entity where id = ?", (want["id"],)).fetchone()
        ok = row is not None and row[0] == want["name"] and json.loads(row[2]) == want["connections"] and json.loads(row[1]) == want["nodes"]
        ok = ok and json.loads(row[3]).get("errorWorkflow") == want["settings"].get("errorWorkflow")
        print(f"{'imported' if ok else 'MISMATCH'} {name} -> {want['id']}")
        bad += not ok
    sys.exit(1 if bad else 0)
else:
    sys.exit(__doc__)
