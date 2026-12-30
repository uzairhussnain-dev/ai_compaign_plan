// TEST | WF-05, part 1: responses; no publishing log may exist yet.
const cases = $('Build Test Cases').all().map((i) => i.json);
const results = $('Run WF-05').all().map((i) => i.json);
const get = (o, p) => p.split('.').reduce((x, k) => (x === null || x === undefined ? undefined : x[k]), o);
const report = cases.map((c, i) => {
  const r = results[i] || {};
  const problems = c.expect_error
    ? String(r.error || '').includes(c.expect_error) ? [] : [`expected "${c.expect_error}", got ${JSON.stringify(r).slice(0, 200)}`]
    : r.error ? [String(r.error)] : Object.entries(c.checks).filter(([k, v]) => get(r, k) !== v).map(([k, v]) => `${k} should be ${JSON.stringify(v)} (got ${JSON.stringify(get(r, k))})`);
  return { case: i + 1, name: c.name, pass: problems.length === 0, problems };
});
const logs = $('Read Publishing Logs').first().json.rows || [];
report.push({ case: report.length + 1, name: 'nothing was written to publishing_logs', pass: logs.length === 0, problems: logs.length ? [`${logs.length} rows`] : [] });
const failed = report.filter((r) => !r.pass).length;
return [{ json: { suite: 'WF-05 part 1', total: report.length, passed: report.length - failed, failed, report } }];
