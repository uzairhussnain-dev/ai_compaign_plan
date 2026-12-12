// TEST | WF-99: the error_log row must exist and contain no fake secret.
// FAKE_SECRETS_PLACEHOLDER
const res = $input.first().json;
const problems = [];
if (res.error) problems.push(`reading error_log failed: ${res.error}`);
const rows = (res.rows || []).filter((r) => r.workflow === 'TEST | WF-99 Failing Child');
if (rows.length !== 1) problems.push(`expected 1 error_log row for the failing child, found ${rows.length}`);
const row = rows[0] || {};
const msg = String(row.error_message || '');
for (const [name, value] of Object.entries(FAKE)) {
  if (msg.includes(value)) problems.push(`${name} was not redacted`);
}
for (const marker of ['[REDACTED_GOOGLE_KEY]', '[REDACTED_GOOGLE_TOKEN]', '[REDACTED_META_TOKEN]', 'Bearer [REDACTED]', '[REDACTED_EMAIL]', '[REDACTED_PHONE]']) {
  if (!msg.includes(marker)) problems.push(`missing redaction marker ${marker}`);
}
if (!msg.startsWith('Simulated failure for the WF-99 test.')) problems.push('message text lost');
if (msg.length > 1000) problems.push(`message longer than 1,000 characters (${msg.length})`);
if (!/^ERR-\d+$/.test(String(row.error_id || ''))) problems.push(`error_id "${row.error_id}" is not ERR-<execution id>`);
if (row.execution_id && row.error_id !== `ERR-${row.execution_id}`) problems.push('error_id does not match execution_id');
if (row.failed_node !== 'Throw Simulated Error') problems.push(`failed_node is "${row.failed_node}"`);
if (!row.occurred_at) problems.push('occurred_at is empty');
return [{ json: { suite: 'WF-99 Error Handler', passed: problems.length === 0, problems, logged_row: row } }];
