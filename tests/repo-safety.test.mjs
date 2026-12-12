import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../scripts/lib/project.mjs';

const isRepo = existsSync(join(ROOT, '.git'));
const ignored = (p) => { try { execFileSync('git', ['check-ignore', '-q', '--no-index', p], { cwd: ROOT }); return true; } catch { return false; } };

test('secrets and runtime data are git-ignored', { skip: !isRepo && 'not a git repository' }, () => {
  for (const p of ['.env', '.env.local', 'data/n8n/database.sqlite', 'data/n8n/config', 'backups/x.tar.gz', 'secrets/a.env',
    'client_secret_123.json', 'credentials.json', 'token.json', 'node_modules/x', 'assets/generated/CMP-1/png/a.png', 'key.pem']) {
    assert.ok(ignored(p), `${p} must be ignored`);
  }
});

test('project files are NOT ignored', { skip: !isRepo && 'not a git repository' }, () => {
  for (const p of ['.env.example', 'config/settings.json', 'workflows/WF-01-campaign-initialization.json', 'templates/manifest.json', 'assets/generated/.gitkeep', 'docs/ARCHITECTURE.md']) {
    assert.ok(!ignored(p), `${p} must be tracked`);
  }
});

test('no tracked-candidate file contains the n8n encryption key', { skip: !isRepo && 'not a git repository' }, () => {
  const key = (execFileSync('sh', ['-c', "grep '^N8N_ENCRYPTION_KEY=' .env | cut -d= -f2"], { cwd: ROOT }).toString().trim());
  if (!key) return;
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT }).toString().split('\n').filter(Boolean);
  const hits = execFileSync('sh', ['-c', 'xargs -d "\\n" grep -lF -- "$K" 2>/dev/null || true'], { cwd: ROOT, input: files.join('\n'), env: { ...process.env, K: key } }).toString().trim();
  assert.equal(hits, '', 'encryption key found in files that git would track');
});
