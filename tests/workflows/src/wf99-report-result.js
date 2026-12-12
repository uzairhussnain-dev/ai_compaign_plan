// TEST | WF-99: report after cleanup; fail the run if a check failed.
const result = $('Check Redaction').first().json;
const cleanup = $input.first().json;
const problems = [...result.problems];
if (cleanup.error || cleanup.ok !== true) problems.push(`cleanup failed: ${cleanup.error || 'not ok'}`);
if (problems.length) throw new Error(`WF-99 test failed: ${JSON.stringify([...problems, `stored message: ${result.logged_row?.error_message ?? '(none)'}`])}`);
return [{ json: { ...result, cleanup: { dropped: cleanup.count } } }];
