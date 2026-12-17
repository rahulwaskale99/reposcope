#!/usr/bin/env node
'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { execFileSync } = require('node:child_process');
const S = require('./src/core.js');
const help = [
  'RepoScope • local code maps and change impact reports',
  'node cli.cjs [directory] [options]',
  '',
  '  --diff REV     Compare tracked files in the working tree to a Git revision',
  '  --file PATH    Trace a file relative to the scanned directory (repeatable)',
  '  --patch PATH   Read changed paths from a unified diff',
  '  --out FILE     Write a standalone map (default reposcope-map.html)',
  '  --report FILE  Also write Markdown, or use - for standard output',
  '  --force        Replace existing output files',
  '  --help         Show these instructions',
  'The report uses the current files and does not run your code or tests.',
].join('\n');
function run(args) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(help);
    return;
  }
  let root = null,
    selected = [],
    out = 'reposcope-map.html',
    patch,
    ref,
    report,
    force = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const val = () => {
      if (!args[i + 1] || args[i + 1].startsWith('--')) throw Error('Missing value for ' + a);
      return args[++i];
    };
    if (a === '--file') selected.push(val().replaceAll('\\', '/').replace(/^\.\//, ''));
    else if (a === '--diff') ref = val();
    else if (a === '--patch') patch = val();
    else if (a === '--out') out = val();
    else if (a === '--report') report = val();
    else if (a === '--force') force = true;
    else if (a.startsWith('-') || root !== null) throw Error('Unknown argument: ' + a);
    else root = a;
  }
  root = fs.realpathSync(root || '.');
  if (!fs.statSync(root).isDirectory()) throw Error('Choose a folder');
  if (patch) selected.push(...S.patchNames(fs.readFileSync(patch, 'utf8')));
  if (ref) {
    if (ref.startsWith('-') || !ref.length) throw Error('Invalid Git revision');
    const git = (...argv) => execFileSync('git', argv, { cwd: root, encoding: 'utf8', maxBuffer: 16e6 });
    const sha = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim();
    const list = git(
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--relative',
      '--name-only',
      '-z',
      sha,
      '--',
      '.',
    );
    selected.push(...list.split('\0').filter(Boolean));
  }
  selected = [...new Set(selected)];
  if (!selected.length && (patch || ref || report))
    throw Error('No changed paths. Pass --file, --diff or --patch for a report.');
  const rows = [];
  let total = 0,
    skipped = 0;
  function walk(rel) {
    const d = path.join(root, rel);
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const name = rel ? rel + '/' + e.name : e.name;
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory() && !S.hidden.test(e.name)) {
        walk(name);
        continue;
      }
      if (!e.isFile() || !S.valid(name) || !(S.source(name) || e.name === 'package.json')) continue;
      const file = path.join(d, e.name);
      const size = fs.statSync(file).size;
      if (size > 512 * 1024 || total + size > 128 * 1024 * 1024 || rows.length >= 10000) {
        if (S.source(name)) skipped++;
        continue;
      }
      rows.push({ path: name, text: fs.readFileSync(file, 'utf8') });
      total += size;
    }
  }
  walk('');
  const snapshot = S.analyze(rows, {
    repo: path.basename(root),
    source: 'cli',
    omitted: skipped,
    changes: selected,
  });
  const ids = new Map(snapshot.files.map((f, i) => [f.path, i]));
  if (!ids.size) throw Error('No supported source files in this directory.');
  const seeds = selected.filter((n) => ids.has(n)).map((n) => ids.get(n));
  const missing = selected.filter((n) => !ids.has(n));
  if (selected.length && !seeds.length)
    throw Error('No changed paths matched supported files in this snapshot.');
  const template = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const payload = JSON.stringify(snapshot).replaceAll('<', '\\u003c');
  const page = template.replace('id="snapshot">null<', () => 'id="snapshot">' + payload + '<');
  if (page === template) throw Error('Missing snapshot slot. Run node build.cjs first.');
  const outputs = [out, ...(report && report !== '-' ? [report] : [])].map((p) => path.resolve(p));
  if (new Set(outputs).size !== outputs.length) throw Error('Choose distinct output paths.');
  for (const p of outputs)
    if (fs.existsSync(p) && (!force || !fs.lstatSync(p).isFile()))
      throw Error('File exists: ' + p + '. Choose another output or pass --force.');
  const options = { flag: force ? 'w' : 'wx', encoding: 'utf8' };
  fs.writeFileSync(out, page, options);
  if (report) {
    const md = S.report(snapshot, seeds, missing);
    if (report === '-') process.stdout.write(md);
    else fs.writeFileSync(report, md, options);
  }
  console.error(
    ids.size +
      ' files mapped · ' +
      seeds.length +
      ' selected · ' +
      skipped +
      ' skipped · ' +
      missing.length +
      ' unmatched → ' +
      out,
  );
}
try {
  run(process.argv.slice(2));
} catch (e) {
  console.error('RepoScope: ' + e.message);
  process.exitCode = 1;
}
