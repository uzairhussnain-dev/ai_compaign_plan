// TEST | WF-04, part 1: responses and rows before rendering.
const cases = $('Build Test Cases').all().map((i) => i.json);
const results = $('Run WF-04').all().map((i) => i.json);
const assets = $('Read Assets').first().json.rows || [];
const a = cases[0].campaign_id;
const get = (o, p) => p.split('.').reduce((x, k) => (x === null || x === undefined ? undefined : x[k]), o);
const report = [];
const add = (name, problems) => report.push({ case: report.length + 1, name, pass: problems.length === 0, problems });
cases.forEach((c, i) => {
  const r = results[i] || {};
  if (c.expect_error) add(c.name, String(r.error || '').includes(c.expect_error) ? [] : [`expected "${c.expect_error}", got ${JSON.stringify(r).slice(0, 200)}`]);
  else add(c.name, r.error ? [String(r.error)] : Object.entries(c.checks).filter(([k, v]) => get(r, k) !== v).map(([k, v]) => `${k} should be ${JSON.stringify(v)} (got ${JSON.stringify(get(r, k))})`));
});
const p = [];
if (assets.length !== 18) p.push(`${assets.length} rows (expected 18)`);
if (new Set(assets.map((x) => x.asset_id)).size !== assets.length) p.push('duplicate asset_id');
const SIZE = { feed: ['feed-post/feed-post', 1350], carousel_slide: ['carousel/slide', 1350], story: ['story/story', 1920], reel_cover: ['reels/reel-cover', 1920] };
for (const x of assets) {
  const want = SIZE[x.asset_type] || [];
  if (x.template_id !== want[0] || x.width !== 1080 || x.height !== want[1]) p.push(`${x.asset_id}: ${x.template_id} ${x.width}x${x.height}`);
  if (x.html_path !== `_test/${a}/html/${x.asset_id}.html`) p.push(`${x.asset_id}: html_path ${x.html_path}`);
  if (x.render_status !== 'ready_to_render') p.push(`${x.asset_id}: ${x.render_status}`);
  for (const f of ['png_path', 'png_sha256', 'drive_file_id']) if (x[f] !== null) p.push(`${x.asset_id}: ${f} should be null`);
  if (!/\+05:00$/.test(x.created_at)) p.push(`${x.asset_id}: created_at ${x.created_at}`);
}
add('stored rows: exact sizes, templates and paths, empty fields null', p);
const failed = report.filter((r) => !r.pass).length;
return [{ json: { suite: 'WF-04 part 1', total: report.length, passed: report.length - failed, failed, report } }];
