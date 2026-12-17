const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core.js');
const make = (tree) =>
  S.analyze(
    Object.entries(tree).map(([path, text]) => ({ path, text })),
    { repo: 'demo' },
  );
function imports(tree, p) {
  const files = S.graph(make(tree));
  return files.find((f) => f.path === p).imports.map((id) => files[id].path);
}
test('resolves TS extensions, bare aliases, JS folder indexes, require and async imports', () => {
  assert.deepEqual(
    imports(
      {
        'src/main.ts':
          "import './a.js'; import foo from '@/b'; require('./folder'); import('../chunk.mjs'); export * from './folder'",
        'src/a.ts': '',
        'src/b.tsx': '',
        'src/folder/index.js': '',
        'chunk.mjs': '',
      },
      'src/main.ts',
    ),
    ['chunk.mjs', 'src/a.ts', 'src/b.tsx', 'src/folder/index.js'],
  );
});
test('drops unreachable targets, self links, duplicates, strings and comments', () => {
  assert.deepEqual(
    imports(
      {
        'a.js':
          "import './a';/* require('./b') */ const txt=\"import './b'\";\n// import './b'\nimport '../../b'; export * from './c'; import './c'",
        'b.js': '',
        'c.js': '',
      },
      'a.js',
    ),
    ['c.js'],
  );
});
test('matches internal npm package names', () => {
  assert.deepEqual(
    imports(
      {
        'lib/package.json': '{"name":"@x/lib","main":"main.js"}',
        'lib/main.js': '',
        'app.mjs': "import '@x/lib'",
      },
      'app.mjs',
    ),
    ['lib/main.js'],
  );
});
test('resolves Python relative and src imports', () => {
  assert.deepEqual(
    imports(
      {
        'src/p/a.py': 'from . import b\nfrom p.c import (\n answer,\n number\n)',
        'src/p/b.py': '',
        'src/p/c.py': '',
      },
      'src/p/a.py',
    ),
    ['src/p/b.py', 'src/p/c.py'],
  );
});
test('Java and Kotlin package references and static declarations', () => {
  assert.deepEqual(
    imports(
      {
        'Main.kt': 'import x.y.Order\nimport x.y.tax',
        'Order.java': 'package x.y;\npublic class Order {}',
        'Math.kt': 'package x.y\nfun tax() {}',
      },
      'Main.kt',
    ),
    ['Math.kt', 'Order.java'],
  );
});
test('reverse traversal handles cycles and finds shortest multi-source chains', () => {
  const f = S.graph(
    make({
      'a.js': "import './b'",
      'b.js': "import './a'",
      'c.js': "import './b';import './d'",
      'd.js': '',
      'e.test.js': "import './c'",
    }),
  );
  const m = S.impact(f, [0, 3, 0]);
  assert.equal(m.size, 5);
  assert.deepEqual(S.chain(m, 4), [4, 2, 3]);
  assert.equal(m.get(1).depth, 1);
});
test('reads paths from Git patches and ignores /dev/null', () => {
  assert.deepEqual(
    S.patchNames(
      '--- a/two words.js\n+++ b/two words.js\n--- /dev/null\n+++ b/new.ts\nrename from old.py\nrename to new.py',
    ),
    ['two words.js', 'new.ts', 'old.py', 'new.py'],
  );
});
test('limits scan to supported source paths', () => {
  for (const p of [
    'node_modules/a.js',
    'vendor/x.py',
    '../bad.js',
    'a.min.js',
    'generated/b.js',
    'a.d.ts',
    '/etc/a.js',
    '.env',
  ])
    assert.equal(S.source(p), false, p);
  assert.equal(S.source('src/blog/post.jsx'), true);
});
test('test checklist includes import chains without claiming execution', () => {
  const s = make({ 'a.js': '', 'b.test.js': "import './a'" });
  const md = S.report(s, [0], ['removed.js']);
  assert.match(md, /b.test.js/);
  assert.match(md, /removed.js/);
  assert.match(md, /have not been run/);
});
test('example snapshot totals and PR base paths', () => {
  const examples = require('../src/examples.json');
  const f = S.graph(examples[0]),
    a = f.find((v) => v.path === 'lib/utils.js');
  assert.equal(f.length, 160);
  assert.equal(a.users.length, 40);
  assert.equal(S.impact(f, [a.id]).size, 101);
  const pr = examples.find((s) => s.pr === 7595);
  assert.ok(pr.changes.every((p) => pr.files.some((f) => f.path === p)));
});
