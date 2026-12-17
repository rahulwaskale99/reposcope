const Loader = (() => {
  const MAX_BYTES = 512 * 1024;
  const eligible = (p) =>
    Scope.source(p) ||
    (Scope.valid(p) &&
      !p.split('/').some((x) => Scope.hidden.test(x)) &&
      Scope.base(p) === 'package.json');
  function labels(entries) {
    const first = entries[0]?.path.split('/')[0] || '';
    const common = entries.length && entries.every((e) => e.path.startsWith(first + '/'));
    if (common) for (const e of entries) e.path = e.path.slice(first.length + 1);
    return common ? first : 'Local folder';
  }
  async function readZip(file) {
    if (file.size > 80 * 1024 * 1024) throw Error('Use a folder for archives larger than 80 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer()),
      dv = new DataView(bytes.buffer);
    const u16 = (o) => dv.getUint16(o, true),
      u32 = (o) => dv.getUint32(o, true),
      dec = new TextDecoder();
    let i = bytes.length - 22;
    for (; i >= 0 && i >= bytes.length - 65557; i--) if (u32(i) === 0x06054b50) break;
    if (i < 0 || u32(i) !== 0x06054b50 || u16(i + 10) === 65535)
      throw Error('Choose a standard ZIP archive or open a directory.');
    let items = [],
      k = u32(i + 16);
    for (let j = 0; j < u16(i + 10); j++) {
      if (u32(k) !== 0x02014b50) throw Error('Invalid ZIP directory.');
      const mode = u16(k + 10),
        size = u32(k + 24),
        len = u32(k + 20),
        offset = u32(k + 42),
        nameLen = u16(k + 28);
      const path = dec.decode(bytes.subarray(k + 46, k + 46 + nameLen));
      k += 46 + nameLen + u16(k + 30) + u16(k + 32);
      if (!Scope.valid(path)) continue;
      items.push({
        path,
        size,
        async read() {
          if (u32(offset) !== 0x04034b50 || ![0, 8].includes(mode) || u16(offset + 6) & 1)
            throw Error('Unsupported ZIP entry');
          const start = offset + 30 + u16(offset + 26) + u16(offset + 28),
            chunk = bytes.subarray(start, start + len);
          if (mode === 0 && chunk.length === size) return dec.decode(chunk);
          const reader = new Blob([chunk])
            .stream()
            .pipeThrough(new DecompressionStream('deflate-raw'))
            .getReader();
          const out = new Uint8Array(size);
          let n = 0;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (n + value.length > size) {
              await reader.cancel();
              throw Error('Invalid ZIP size');
            }
            out.set(value, n);
            n += value.length;
          }
          if (n !== size) throw Error('ZIP entry incomplete');
          return dec.decode(out);
        },
      });
    }
    labels(items);
    return items;
  }
  async function scan(items, meta, progress, signal) {
    let budget = 42 * 1024 * 1024,
      done = 0,
      cursor = 0;
    const keep = new Set(),
      all = items.filter((f) => eligible(f.path) && !keep.has(f.path) && keep.add(f.path));
    const cap = meta.source === 'github' ? 450 : 2500;
    const files = all.filter((f) => Scope.source(f.path));
    if (!files.length)
      throw Error('No supported source files found. Try JS, TS, Python, Java or Kotlin.');
    const priority = (f) =>
      /^(src|app|lib|packages)\//i.test(f.path) ? 0 : Scope.isTest(f.path) ? 2 : 1;
    files.sort((a, b) => priority(a) - priority(b) || a.path.localeCompare(b.path));
    const list = [
      ...files.slice(0, cap),
      ...all.filter((f) => Scope.base(f.path) === 'package.json').slice(0, 24),
    ];
    meta.omitted = Math.max(files.length - cap, 0);
    progress('Reading files', 0, list.length);
    async function worker() {
      while (cursor < list.length) {
        signal.throwIfAborted();
        const f = list[cursor++];
        if (f.size <= MAX_BYTES && budget >= f.size) {
          budget -= f.size;
          try {
            f.text = await f.read();
          } catch {
            signal.throwIfAborted();
          }
        }
        done++;
        if (done % 6 === 0 || done === list.length) progress('Reading files', done, list.length);
      }
    }
    await Promise.all(Array.from({ length: 8 }, worker));
    signal.throwIfAborted();
    if (!list.some((f) => Scope.source(f.path) && typeof f.text === 'string'))
      throw Error('Source files unavailable. Try the local folder or ZIP option.');
    progress('Resolving imports', 1, 1);
    await new Promise((r) => setTimeout(r, 20));
    return Scope.analyze(list, meta);
  }
  function local(inputs, progress, signal) {
    const entries = Array.from(inputs, (f) => ({
      path: f.webkitRelativePath || f.name,
      size: f.size,
      read: () => f.text(),
    }));
    const repo = labels(entries);
    return scan(entries, { repo, source: 'folder' }, progress, signal);
  }
  async function zip(file, progress, signal) {
    return scan(
      await readZip(file),
      { repo: file.name.replace(/\.zip$/i, ''), source: 'zip' },
      progress,
      signal,
    );
  }
  function parseRepo(input) {
    let v = input
      .trim()
      .replace(/^https?:\/\/(?:www\.)?github\.com\//i, '')
      .replace(/[?#].*/, '')
      .replace(/\/+$/, '')
      .replace(/\.git$/, '');
    let [owner, name, action, ...tail] = v.split('/');
    const pr = action === 'pull' && /^[1-9]\d{0,8}$/.test(tail[0]) ? Number(tail[0]) : null;
    if (
      !/^[a-z0-9_-]+$/i.test(owner) ||
      !name ||
      !/^[a-z0-9._-]+$/i.test(name) ||
      /^\.{1,2}$/.test(name) ||
      (action && action !== 'tree' && !pr)
    )
      throw Error('Enter owner/repo or a GitHub repository link.');
    const ref = pr ? 'HEAD' : tail.join('/') || 'HEAD';
    if (!/^[\w./-]+$/.test(ref) || ref.includes('..')) throw Error('Try the root repository URL.');
    return { repo: owner + '/' + name, ref, pr };
  }
  async function github(input, progress, signal) {
    let { repo, ref, pr } = parseRepo(input);
    const request = (url, ms = 10000) =>
      fetch(url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(ms)]),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
    const extra = {};
    if (pr) {
      progress('Reading pull request', 0, 1);
      const url = 'https://api.github.com/repos/' + repo + '/pulls/' + pr;
      const res = await request(url);
      if (!res.ok)
        throw Error(
          'Cannot read this pull request. Use a public GitHub pull request link or open a local diff.',
        );
      const detail = await res.json();
      if (detail.changed_files > 1000)
        throw Error('This PR has over 1,000 paths. Use a local checkout and the CLI.');
      ref = detail.base.sha;
      const names = [];
      for (let page = 1; page <= Math.ceil(detail.changed_files / 100); page++) {
        const chunk = await request(url + '/files?per_page=100&page=' + page);
        if (!chunk.ok) throw Error('GitHub could not return the changed paths. Try Load diff.');
        for (const file of await chunk.json()) names.push(file.previous_filename || file.filename);
      }
      extra.pr = pr;
      extra.changes = names;
      if (!names.some(Scope.source)) throw Error('No supported source paths changed in this PR.');
    }
    progress('Getting GitHub tree', 0, 1);
    let tree;
    try {
      const res = await request(
        'https://api.github.com/repos/' +
          repo +
          '/git/trees/' +
          encodeURIComponent(ref) +
          '?recursive=1',
        18000,
      );
      if (!res.ok)
        throw Error(
          res.status === 404
            ? 'Repository or branch not found. For private projects, open a local folder.'
            : res.status === 403 || res.status === 429
              ? 'GitHub rate limit reached. Use a folder or ZIP file instead.'
              : 'GitHub returned ' + res.status + '.',
        );
      tree = await res.json();
    } catch (e) {
      signal.throwIfAborted();
      throw Error(e.message + ' Check the link or open a local ZIP.');
    }
    if (tree.truncated)
      throw Error('GitHub returned a partial tree. Open a ZIP or select a smaller local directory.');
    const revision = tree.sha;
    let directFails = 0,
      cdnFails = 0;
    const entries = tree.tree
      .filter((x) => x.type === 'blob' && x.mode !== '120000')
      .map((e) => ({
        path: e.path,
        size: e.size,
        async read() {
          const name = e.path.split('/').map(encodeURIComponent).join('/');
          const mirrors = [
            'https://cdn.jsdelivr.net/gh/' + repo + '@' + revision + '/' + name,
            'https://raw.githubusercontent.com/' + repo + '/' + revision + '/' + name,
          ];
          for (let j = 0; j < mirrors.length; j++) {
            if ((j === 1 && directFails >= 5) || (!j && cdnFails >= 12)) continue;
            try {
              const r = await request(mirrors[j], 7500);
              if (r.ok) {
                const bytes = await r.arrayBuffer();
                if (bytes.byteLength === e.size) return new TextDecoder().decode(bytes);
              }
            } catch {
              signal.throwIfAborted();
              if (j) directFails++;
              else cdnFails++;
            }
          }
          throw Error('File unavailable');
        },
      }));
    const result = await scan(
      entries,
      { repo, source: 'github', ref: revision, ...extra },
      progress,
      signal,
    );
    if (pr && !result.files.some((f) => result.changes.includes(f.path)))
      throw Error('No changed paths are in the base map. New files and omitted files cannot be traced.');
    return result;
  }
  return { local, zip, github, parseRepo };
})();
