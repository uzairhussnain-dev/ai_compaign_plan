// TEST | WF-00: compare each WF-00 response with its case. Fails the run if any case fails.
const cases = $('Build Test Cases').all().map((i) => i.json);
const results = $input.all().map((i) => i.json);
const get = (o, path) => path.split('.').reduce((a, k) => (a === null || a === undefined ? undefined : a[k]), o);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const report = cases.map((c, i) => {
  const r = results[i];
  const problems = [];
  if (r === undefined) problems.push('no response');
  else if (c.expect_error) {
    if (!r.error) problems.push(`expected an error containing "${c.expect_error}", got ok response`);
    else if (!String(r.error).includes(c.expect_error)) problems.push(`error was "${r.error}"`);
  } else if (r.error) problems.push(`unexpected error: ${r.error}`);
  else {
    if (r.ok !== true) problems.push('ok is not true');
    for (const [path, op, want] of c.checks || []) {
      const got = get(r, path);
      const pass =
        op === 'eq' ? same(got, want) : op === 'isNull' ? got === null : op === 'startsWith' ? typeof got === 'string' && got.startsWith(want) : false;
      if (!pass) problems.push(`${path} ${op} ${want === undefined ? '' : JSON.stringify(want)} (got ${JSON.stringify(got)})`);
    }
  }
  return { case: i + 1, name: c.name, pass: problems.length === 0, problems };
});

const failed = report.filter((r) => !r.pass);
const summary = { suite: 'WF-00 Data Access', total: report.length, passed: report.length - failed.length, failed: failed.length, responses: results.length, report };
if (results.length !== cases.length) summary.failed += 1;
if (summary.failed > 0) {
  throw new Error(`WF-00 tests failed: ${JSON.stringify({ failed: failed.map((f) => ({ case: f.case, name: f.name, problems: f.problems })), responses: results.length, cases: cases.length })}`);
}
return [{ json: summary }];
