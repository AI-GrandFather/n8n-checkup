#!/usr/bin/env node
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { check, readWorkflows } from '../src/core.js';
import { toText } from '../src/report.js';

const HELP = `n8n-checkup: what will go wrong in this n8n workflow?

  n8n-checkup <workflow.json or folder> [more files]

Reads workflows you downloaded from n8n. Nothing is run, changed or sent.

Options
  --ignore <rules>  leave out rules, such as --ignore no-retry,time-zone
  --strict          exit with 1 when something is under "Fix first" (for CI)
  --json            print the results as JSON
  -h, --help        show this help
  -v, --version     show the version`;

const COLORS = { bold: 1, dim: 2, fix: 31, should: 33, know: 36 };
const color = process.stdout.isTTY && !process.env.NO_COLOR ? (s, c) => `\x1b[${COLORS[c]}m${s}\x1b[0m` : (s) => s;

async function filesIn(path) {
  if (!(await stat(path)).isDirectory()) return [path];
  return (await readdir(path, { recursive: true })).filter((f) => f.endsWith('.json') && !/(?:^|[\\/])(?:node_modules|\.git)[\\/]/.test(f)).sort().map((f) => join(path, f));
}

async function main() {
  const { values: opt, positionals } = parseArgs({ allowPositionals: true, options: { ignore: { type: 'string', default: '' }, strict: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } });
  if (opt.version) return console.log(JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version);
  if (opt.help || !positionals.length) { console.log(HELP); process.exitCode = opt.help ? 0 : 2; return; }
  const ignore = opt.ignore.split(',').map((s) => s.trim()).filter(Boolean), results = [], problems = [];
  for (const path of positionals) {
    const files = await filesIn(path).catch(() => { throw new Error(`I can't find ${path}.`); });
    for (const file of files) try { for (const w of readWorkflows(await readFile(file, 'utf8'), file)) results.push({ file, ...check(w, { ignore }) }); } catch (error) { if (files.length === 1) throw error; problems.push(error.message); }
  }
  if (opt.json) console.log(JSON.stringify(results, null, 2));
  else {
    for (const r of results) console.log(toText(r, color));
    if (results.length > 1) console.log(`\n  ${results.length} workflows checked, ${results.filter((r) => r.count.fix).length} with something to fix first.`);
    for (const p of problems) console.error(`  Skipped: ${p}`);
    console.log('');
  }
  if (!results.length) { console.error('No n8n workflows found.'); process.exitCode = 2; } else if (opt.strict && results.some((r) => r.count.fix)) process.exitCode = 1;
}
main().catch((error) => { console.error(error.code?.startsWith?.('ERR_PARSE_ARGS') ? `${error.message}\nRun n8n-checkup --help to see the options.` : error.message); process.exitCode = 2; });
