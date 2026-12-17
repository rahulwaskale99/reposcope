// Shared browser and CLI analyzer. Inputs are treated as data and never executed.
const Scope = (() => {
  'use strict';
  const languages = {
    js: 'JavaScript',
    cjs: 'JavaScript',
    mjs: 'JavaScript',
    jsx: 'JavaScript',
    ts: 'TypeScript',
    mts: 'TypeScript',
    cts: 'TypeScript',
    tsx: 'TypeScript',
    vue: 'Vue',
    svelte: 'Svelte',
    py: 'Python',
    java: 'Java',
    kt: 'Kotlin',
    kts: 'Kotlin',
  };
  const ext = (p) => p.split('.').pop().toLowerCase();
  const base = (p) => p.slice(p.lastIndexOf('/') + 1);
  const dir = (p) => p.slice(0, Math.max(p.lastIndexOf('/'), 0));
  const valid = (p) =>
    typeof p === 'string' &&
    p.length > 0 &&
    p.length < 600 &&
    !/[\x00-\x1f\\]/.test(p) &&
    !p.split('/').some((x) => !x || x === '.' || x === '..');
  const hidden =
    /^(?:\.git|\.svn|\.cache|\.venv|venv|env|\.next|\.nuxt|__pycache__|node_modules|coverage|out|target|dist|vendor|third_party|build|generated|site-packages|__MACOSX)$/i;
  const source = (p) =>
    valid(p) &&
    !p.split('/').some((x) => hidden.test(x)) &&
    !/\.(min|bundle|generated|d)\.[a-z]+$/i.test(p) &&
    Object.hasOwn(languages, ext(p));
  const isTest = (p) =>
    /(^|\/)(__tests__|tests?|specs?|testing|e2e)(\/|$)|[._-](?:spec|test)\.|(^|\/)test_|(?:Test|Tests|Spec)\.(java|kt)$/i.test(
      p,
    );
  function norm(...paths) {
    const a = [];
    for (const s of paths.join('/').split('/')) {
      if (!s || s === '.') continue;
      if (s === '..') {
        if (!a.length) return null;
        a.pop();
      } else a.push(s);
    }
    return a.join('/');
  }
  function jsRefs(code) {
    const toks = [],
      out = [];
    const re =
      /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\x60(?:\\[\s\S]|[^\x60\\])*\x60|[\w$]+|[^\s]/g;
    for (const m of code.matchAll(re)) {
      const t = m[0];
      if (!t.startsWith('//') && !t.startsWith('/*')) toks.push(t);
    }
    for (let i = 0; i < toks.length; i++) {
      let t = toks[i],
        v;
      if (t === 'require' && toks[i + 1] === '(') v = toks[i + 2];
      if (t === 'import' && toks[i + 1] !== '.') v = toks[i + (toks[i + 1] === '(' ? 2 : 1)];
      if (t === 'from') v = toks[i + 1];
      if (v && /^(?:["']|\x60)/.test(v) && !v.includes('$' + '{'))
        out.push(v.slice(1, -1).split(/[?#]/)[0]);
    }
    return out;
  }
  function analyze(rows, meta = {}) {
    const ordered = rows
      .filter((r) => source(r.path))
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const ids = new Map(ordered.map((r, i) => [r.path, i]));
    const modules = new Map(),
      pkgs = new Map(),
      java = new Map(),
      packages = new Map();
    const unique = (map, key, i) => map.set(key, map.has(key) && map.get(key) !== i ? null : i);
    for (let i = 0; i < ordered.length; i++) {
      const { path: p, text = '' } = ordered[i];
      if (ext(p) === 'py') {
        const s = p
          .replace(/\.py$/, '')
          .replace(/\/__init__$/, '')
          .replaceAll('/', '.');
        unique(modules, s, i);
        if (s.startsWith('src.')) unique(modules, s.slice(4), i);
      }
      if (/^(java|kt|kts)$/.test(ext(p))) {
        const pkg = text.match(/^\s*package\s+([\w.]+)/m)?.[1] || '';
        if (pkg) {
          unique(java, pkg + '.' + base(p).split('.')[0], i);
          for (const m of text.matchAll(
            /^\s*(?:(?:public|private|abstract|final|open|data|internal|sealed)\s+)*(?:class|interface|enum|object|record|fun)\s+(\w+)/gm,
          ))
            unique(java, pkg + '.' + m[1], i);
          if (!packages.has(pkg)) packages.set(pkg, []);
          packages.get(pkg).push(i);
        }
      }
    }
    for (const r of rows)
      if (base(r.path) === 'package.json' && r.text) {
        try {
          const p = JSON.parse(r.text);
          if (typeof p.name === 'string')
            pkgs.set(p.name, {
              root: dir(r.path),
              main: typeof p.main === 'string' ? p.main : 'index.js',
            });
        } catch {}
      }
    const suffixes = ['.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte'];
    function resolveJS(p, s) {
      if (!s) return;
      let q;
      if (s.startsWith('.')) q = norm(dir(p), s);
      else if (/^[@~]\//.test(s)) q = norm('src', s.slice(2));
      else {
        const n = s
          .split('/')
          .slice(0, s.startsWith('@') ? 2 : 1)
          .join('/');
        const pkg = pkgs.get(n);
        if (!pkg) return;
        q = norm(pkg.root, s === n ? pkg.main : s.slice(n.length + 1));
      }
      if (q === null) return;
      if (ids.has(q)) return ids.get(q);
      const noJs = q.replace(/\.(?:m|c)?jsx?$/, '');
      for (const stem of [noJs, norm(q, 'index')])
        for (const e of suffixes) if (ids.has(stem + e)) return ids.get(stem + e);
    }
    const files = ordered.map(({ path, text }, i) => {
      const out = new Set(),
        add = (j) => {
          if (Number.isInteger(j) && j !== i) out.add(j);
        };
      const kind = ext(path);
      if (typeof text !== 'string') return { path, lines: null, imports: [] };
      if (kind === 'py') {
        const clean = text
          .replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/g, '')
          .replace(/#.*/g, '')
          .replace(/\\\r?\n/g, ' ')
          .replace(/\([^()]*\)/g, (v) => v.replace(/\r?\n/g, ' '));
        for (const m of clean.matchAll(/^[ \t]*(?:from[ \t]+([.\w]+)[ \t]+)?import[ \t]+(.+)$/gm)) {
          let from = m[1] || '';
          if (from.startsWith('.')) {
            const dots = from.match(/^\.+/)[0].length;
            const parent = dir(path)
              .split('/')
              .slice(0, dir(path).split('/').length - dots + 1);
            from = parent.concat(from.slice(dots)).filter(Boolean).join('.');
          }
          for (const part of m[2].replace(/[()]/g, '').split(',')) {
            const n = part.trim().split(/\s+/)[0];
            const mod = from ? from + '.' + n : n;
            add(modules.get(mod) ?? modules.get(from));
          }
        }
      } else if (/^(java|kt|kts)$/.test(kind)) {
        for (const m of text
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .matchAll(/^\s*import\s+(?:static\s+)?([\w.*]+)/gm)) {
          let name = m[1];
          if (name.endsWith('.*')) for (const j of packages.get(name.slice(0, -2)) || []) add(j);
          while (name) {
            if (java.has(name)) {
              add(java.get(name));
              break;
            }
            name = name.includes('.') ? name.slice(0, name.lastIndexOf('.')) : '';
          }
        }
      } else for (const spec of jsRefs(text)) add(resolveJS(path, spec));
      const lines = text.length ? text.split('\n').length - Number(text.endsWith('\n')) : 0;
      return { path, lines, imports: [...out].sort((a, b) => a - b) };
    });
    return { ...meta, files };
  }
  function graph(snapshot) {
    const files = snapshot.files.map((f, i) => ({
      ...f,
      id: i,
      name: base(f.path),
      language: languages[ext(f.path)],
      test: isTest(f.path),
      users: [],
    }));
    for (const f of files) for (const t of f.imports) files[t].users.push(f.id);
    return files;
  }
  // Reverse breadth-first traversal retains one shortest import chain per file.
  function impact(files, seeds) {
    const seen = new Map(),
      queue = [];
    for (const id of new Set(seeds))
      if (files[id]) {
        seen.set(id, { depth: 0, via: null });
        queue.push(id);
      }
    for (let k = 0; k < queue.length; k++) {
      const via = queue[k];
      for (const id of files[via].users)
        if (!seen.has(id)) {
          seen.set(id, { depth: seen.get(via).depth + 1, via });
          queue.push(id);
        }
    }
    return seen;
  }
  function chain(map, id) {
    const result = [];
    while (id != null && map.has(id)) {
      result.push(id);
      id = map.get(id).via;
    }
    return result;
  }
  function patchNames(text) {
    const set = new Set();
    for (const line of text.split(/\r?\n/)) {
      if (!/^(?:\+\+\+ |--- |rename (?:to|from) )/.test(line)) continue;
      let p = line
        .replace(/^(?:\+\+\+ |--- |rename (?:to|from) )/, '')
        .split('\t')[0]
        .trim();
      if (p.startsWith('"')) {
        try {
          p = JSON.parse(p);
        } catch {
          continue;
        }
      }
      if (!line.startsWith('rename ')) p = p.replace(/^[ab]\//, '');
      if (p !== '/dev/null' && valid(p)) set.add(p);
    }
    return [...set];
  }
  function report(snapshot, seeds, unmatched = []) {
    const files = graph(snapshot),
      map = impact(files, seeds);
    const affected = [...map.keys()].filter((i) => map.get(i).depth > 0);
    const tests = [...map.keys()].filter((i) => files[i].test);
    const code = (s) => '\x60' + String(s).replace(/[\x00-\x1f\x60]/g, '_') + '\x60';
    const path = (id) => code(files[id].path);
    const lines = [
      '# Change impact for ' +
        code(snapshot.repo) +
        (snapshot.pr ? ' · PR #' + snapshot.pr + ' (base)' : ''),
      snapshot.ref ? 'Revision ' + code(snapshot.ref) : '',
      '',
      seeds.length +
        ' selected · ' +
        affected.length +
        ' downstream files · ' +
        tests.length +
        ' candidate tests',
      '',
      '## Changed files',
      ...seeds.map((i) => '- ' + path(i)),
      '',
      '## Tests to check',
      ...(tests.length
        ? tests.map((i) => '- [ ] ' + path(i))
        : ['No test files found along the indexed import paths.']),
      '',
      '## Import chains',
      'Each file on the left imports the next file to its right.',
      '',
      ...(affected.length
        ? affected.map((i) => '- ' + chain(map, i).map(path).join(' → '))
        : ['No downstream imports found.']),
    ];
    if (unmatched.length) lines.push('', '## Outside this map', ...unmatched.map((p) => '- ' + code(p)));
    const missing = files.filter((f) => f.lines === null).length + (snapshot.omitted || 0);
    lines.push(
      '',
      'Static import analysis only. Dynamic references and unsupported files may be missing. Tests have not been run.' +
        (missing ? ' Incomplete scan with ' + missing + ' skipped files.' : ''),
    );
    return lines.join('\n') + '\n';
  }
  return {
    analyze,
    graph,
    impact,
    chain,
    patchNames,
    report,
    valid,
    hidden,
    source,
    base,
    dir,
    ext,
    languages,
    isTest,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Scope;
