// WF-99 | Extract and Redact Error
// Builds one error_log row from the Error Trigger payload. Secrets, tokens,
// credentials and personal contact details are replaced before anything is
// stored, and the stack trace is never stored.
const MAX_LEN = 1000;

// Order matters: specific token formats first, generic patterns last.
const REDACTIONS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[REDACTED_PRIVATE_KEY]'],
  [/\bAIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_GOOGLE_KEY]'],
  [/\bya29\.[0-9A-Za-z_.-]+/g, '[REDACTED_GOOGLE_TOKEN]'],
  [/\b1\/\/[0-9A-Za-z_-]{20,}/g, '[REDACTED_REFRESH_TOKEN]'],
  [/\bEAA[A-Za-z0-9]{20,}/g, '[REDACTED_META_TOKEN]'],
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, '[REDACTED_API_KEY]'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED_GITHUB_TOKEN]'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, '[REDACTED_SLACK_TOKEN]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[REDACTED_JWT]'],
  [/\b(Bearer|Basic|Token)\s+[A-Za-z0-9_\-.=+/~]{8,}/gi, '$1 [REDACTED]'],
  [
    /((?:api[_-]?key|apikey|x-goog-api-key|access[_-]?token|refresh[_-]?token|id[_-]?token|client[_-]?secret|secret|password|passwd|pwd|token|authorization|cookie|session)["']?\s*[:=]\s*["']?)(?!\[REDACTED|Bearer \[|Basic \[|Token \[)([^\s"'&,;})]+)/gi,
    '$1[REDACTED]',
  ],
  [/([?&](?:key|token|access_token|api_key|apikey|signature|sig|code|client_secret)=)[^&\s"']+/gi, '$1[REDACTED]'],
  [/(\/\/)[^\s/:@]+:[^\s/@]+@/g, '$1[REDACTED]@'],
  [/\b[A-Fa-f0-9]{32,}\b/g, '[REDACTED_HEX]'],
  [/\b[A-Za-z0-9+/_-]{40,}={0,2}/g, '[REDACTED_LONG_TOKEN]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]'],
  [/(?:\+92|\b0092|\b0)3\d{2}[\s-]?\d{7}\b/g, '[REDACTED_PHONE]'],
  [/\+\d{10,15}\b/g, '[REDACTED_PHONE]'],
];

function redact(text) {
  let out = String(text ?? '');
  for (const [pattern, replacement] of REDACTIONS) out = out.replace(pattern, replacement);
  // Collapse control characters and whitespace runs, so a log line stays one line.
  return out.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function truncate(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 15)} …[truncated]`;
}

function nowPk() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace('Z', '+05:00');
}

const data = $input.first().json || {};
const execution = data.execution || null;
const trigger = data.trigger || null;
const wf = data.workflow || {};
const err = (execution && execution.error) || (trigger && trigger.error) || {};

// n8n wraps node errors in generic classes (WrappedExecutionError, NodeOperationError, …);
// their names add nothing for the reader, so only the message and details are kept.
const parts = [];
if (err.message) parts.push(String(err.message).replace(/\s*\[line \d+\]\s*$/, ''));
else if (err.name) parts.push(String(err.name));
if (err.description && err.description !== err.message) parts.push(String(err.description));
const httpCode = err.httpCode ?? (err.context && err.context.httpCode);
if (httpCode) parts.push(`HTTP ${httpCode}`);
const rawMessage = parts.join(' | ') || 'Unknown error (the Error Trigger payload had no message)';

const executionId = execution && execution.id !== undefined && execution.id !== null ? String(execution.id) : null;
const workflowName = String(wf.name || 'unknown workflow');
const failedNode = (err.node && err.node.name) || (execution && execution.lastNodeExecuted) || null;
const mode = (execution && execution.mode) || (trigger && trigger.mode) || null;
const occurredAt = nowPk();

const row = {
  // ERR-<execution id>: a second report of the same execution is skipped by WF-00 insert.
  error_id: executionId ? `ERR-${executionId}` : `ERR-TRIGGER-${wf.id || 'unknown'}-${occurredAt.replace(/\D/g, '').slice(0, 14)}`,
  workflow: redact(workflowName).slice(0, 200),
  execution_id: executionId ?? 'trigger',
  failed_node: failedNode ? redact(failedNode).slice(0, 200) : null,
  error_message: truncate(redact(rawMessage), MAX_LEN),
  execution_mode: mode,
  occurred_at: occurredAt,
};

// Test runs log into the test_ tables, so tests never touch campaign data: workflows named
// "TEST | ...", and errors a workflow tagged "[table_prefix:test_]" because it ran on test_ tables.
const TEST_TAG = '[table_prefix:test_]';
const tablePrefix = /^TEST \|/.test(workflowName) || rawMessage.includes(TEST_TAG) ? 'test_' : null;
row.error_message = row.error_message.replace(TEST_TAG, '').trim();

return [{ json: { row, options: tablePrefix ? { table_prefix: tablePrefix } : {} } }];
