// TEST | WF-02: report after cleanup; fail the run if anything failed.
const summary = $('Check Results').first().json;
const cleanup = $input.first().json;
const report = [...summary.report];
const cleanOk = !cleanup.error && cleanup.ok === true;
report.push({ case: report.length + 1, name: 'test tables dropped afterwards', pass: cleanOk, problems: cleanOk ? [] : [`cleanup failed: ${cleanup.error || 'not ok'}`] });
const failed = report.filter((r) => !r.pass);
if (failed.length) throw new Error(`WF-02 tests failed: ${JSON.stringify({ failed: failed.map((f) => ({ case: f.case, name: f.name, problems: f.problems })) })}`);
return [{ json: { ...summary, total: report.length, passed: report.length, failed: 0, report } }];
