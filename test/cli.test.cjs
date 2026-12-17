const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

test('CLI maps a real git diff and does not copy source text or overwrite the user’s files', (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'reposcope-test-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd });
  const file = (p) => path.join(cwd, p);
  const cli = (...args) =>
    execFileSync(process.execPath, [path.resolve(__dirname, '../cli.cjs'), '.', ...args], {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
    });
  fs.writeFileSync(file('math.js'), 'export const add = (a,b)=>a+b;');
  fs.writeFileSync(file('index.js'), "export * from './math.js'");
  fs.writeFileSync(file('add.test.js'), "import {add} from './index.js'");
  git('init', '-q');
  git('add', 'math.js', 'index.js', 'add.test.js');
  git(
    '-c',
    'user.name=Example',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--no-verify',
    '-qm',
    'fixture',
  );
  fs.appendFileSync(file('math.js'), '\n// marker_not_for_export');
  const result = cli('--diff', 'HEAD', '--report', '-');
  assert.match(result, /2 downstream files/);
  assert.match(result, /1 candidate tests/);
  const page = fs.readFileSync(file('reposcope-map.html'), 'utf8');
  assert(!page.includes('marker_not_for_export'));
  assert(page.includes('"changes":["math.js"]'));
  assert.throws(() => cli('--file', 'index.js'), /File exists/);
});
