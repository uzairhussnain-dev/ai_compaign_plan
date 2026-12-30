// Unpacks the render jobs written by WF-04 (assets/generated/*.render-job.json) into
// <campaign>/html/*.html. Every name and size is checked, so a job can only create HTML
// files inside its own campaign folder. Unchanged files are not touched, so their PNGs stay valid.
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from './project.mjs';

const DIR = /^(_test\/)?CMP-\d{8}-[0-9a-f]{8}$/;
const ASSET = /^AST-[A-Za-z0-9-]{1,150}$/;
const SIZES = new Set(['1080x1350', '1080x1920']);

export function checkJob(job) {
  if (job?.schema_version !== 1 || !DIR.test(job.dir ?? '') || !Array.isArray(job.assets)) throw new Error('not a WF-04 render job');
  for (const a of job.assets) {
    if (!ASSET.test(a.asset_id ?? '')) throw new Error(`bad asset_id "${a.asset_id}"`);
    if (a.html_path !== `${job.dir}/html/${a.asset_id}.html` || a.png_path !== `${job.dir}/png/${a.asset_id}.png`) throw new Error(`${a.asset_id}: path outside the campaign folder`);
    const size = `${a.width}x${a.height}`;
    if (!SIZES.has(size) || !String(a.html).includes(`<meta name="render:size" content="${size}">`)) throw new Error(`${a.asset_id}: size ${size} does not match its HTML`);
    if (sha256(Buffer.from(a.html, 'utf8')) !== a.html_sha256) throw new Error(`${a.asset_id}: HTML does not match its fingerprint`);
  }
  return job;
}

export function unpackJobs(generated, onlyDir) {
  const result = { jobs: 0, written: 0, unchanged: 0 };
  if (!existsSync(generated)) return result;
  for (const name of readdirSync(generated).filter((n) => n.endsWith('.render-job.json')).sort()) {
    let job;
    try {
      job = JSON.parse(readFileSync(join(generated, name), 'utf8'));
      if (onlyDir && job.dir !== onlyDir) continue;
      checkJob(job);
    } catch (e) {
      throw new Error(`${name}: ${e.message}`);
    }
    const htmlDir = join(generated, job.dir, 'html');
    mkdirSync(htmlDir, { recursive: true });
    for (const p of [join(generated, job.dir), htmlDir]) if (lstatSync(p).isSymbolicLink()) throw new Error(`${name}: ${p} is a symbolic link`);
    result.jobs++;
    for (const a of job.assets) {
      const file = join(generated, a.html_path);
      if (existsSync(file) && readFileSync(file, 'utf8') === a.html) result.unchanged++;
      else {
        writeFileSync(file, a.html);
        result.written++;
      }
    }
  }
  return result;
}
