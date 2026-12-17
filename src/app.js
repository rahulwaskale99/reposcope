'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const fmt = (n) => (n == null ? '—' : n.toLocaleString('en-US'));
const examples = JSON.parse($('examples').textContent);
const imported = JSON.parse($('snapshot').textContent);
const sourceHTML = '<!doctype html>\n' + document.documentElement.outerHTML;
const popup = $('popup'),
  box = $('contents'),
  info = $('info'),
  tip = $('tooltip');
let data,
  files,
  focusId,
  metric = 'lines',
  folder = null,
  changing = false,
  seeds = [],
  unmatched = [],
  reach = null,
  tab = 'users',
  route = null,
  controller,
  timer;
const city = new City($('city'), (id) => pick(id));
icons();
function say(text) {
  clearTimeout(timer);
  $('toast').textContent = text;
  $('toast').className = 'show';
  timer = setTimeout(() => ($('toast').className = ''), 3000);
}
function link(path = '') {
  if (!['github', 'example'].includes(data.source)) return '';
  return (
    'https://github.com/' +
    data.repo +
    (path
      ? '/blob/' + encodeURIComponent(data.ref) + '/' + path.split('/').map(encodeURIComponent).join('/')
      : '')
  );
}
function modal(title, html) {
  $('heading').textContent = title;
  box.innerHTML = html + '<div id="err" role="alert"></div>';
  if (!popup.open) popup.showModal();
  popup.scrollTop = 0;
}
$('close').onclick = () => popup.close();
popup.addEventListener('close', () => {
  if (!popup.open) {
    controller?.abort();
    controller = null;
  }
});
popup.addEventListener('click', (e) => {
  if (e.target !== popup) return;
  const r = popup.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    popup.close();
});
function tile(action, symbol, title, sub) {
  return (
    '<button class="basic" data-action="' +
    action +
    '">' +
    icon(symbol) +
    '<span>' +
    esc(title) +
    '<small>' +
    esc(sub) +
    '</small></span>' +
    icon('right') +
    '</button>'
  );
}
function badge(f) {
  const ink =
    {
      TypeScript: '#77baff',
      JavaScript: '#f6cf67',
      Java: '#ffa26a',
      Python: '#77b6fa',
      Kotlin: '#ca91fc',
    }[f.language] || '#6ce8c3';
  return (
    '<span class="ext" style="--ink:' + ink + '">' + esc(Scope.ext(f.path).toUpperCase()) + '</span>'
  );
}
function row(id, action = 'pick', text = null) {
  const f = files[id];
  return (
    '<button class="listrow" data-action="' +
    action +
    '" data-id="' +
    id +
    '" title="' +
    esc(f.path) +
    '">' +
    badge(f) +
    '<span class="copy"><span class="cut">' +
    esc(f.name) +
    '</span><small class="cut">' +
    esc(text || Scope.dir(f.path) || '(root)') +
    '</small></span>' +
    icon('right') +
    '</button>'
  );
}
function stats(values) {
  return (
    '<div class="stats">' +
    values
      .map(([val, label]) => '<div><strong>' + fmt(val) + '</strong><small>' + label + '</small></div>')
      .join('') +
    '</div>'
  );
}
function init(next) {
  if (!next.files?.length) throw Error('No supported source files found.');
  data = next;
  files = Scope.graph(data);
  city.setFiles(files);
  metric = 'lines';
  $('measure').value = metric;
  folder = null;
  const [best] = files
    .slice()
    .sort(
      (a, b) =>
        b.users.length - a.users.length || b.imports.length - a.imports.length || b.lines - a.lines,
    );
  focusId = files.find((f) => data.selected === f.path)?.id ?? best.id;
  tab = files[focusId].users.length ? 'users' : 'imports';
  changing = false;
  reach = null;
  route = null;
  seeds = [];
  unmatched = [];
  const names = data.repo.split('/');
  $('repoName').innerHTML =
    names.length === 2
      ? esc(names[0]) + '<span>/</span><strong>' + esc(names[1]) + '</strong>'
      : esc(data.repo);
  document.title = data.repo + ' · RepoScope';
  const missed = files.filter((f) => f.lines == null).length + (data.omitted || 0);
  $('version').textContent = data.pr
    ? 'PR #' + data.pr
    : data.ref
      ? data.ref.length > 20
        ? data.ref.slice(0, 7)
        : data.ref
      : 'Local';
  const source =
    {
      example: 'Example snapshot',
      github: 'GitHub snapshot',
      folder: 'Local folder',
      zip: 'Local ZIP',
      cli: 'Local scan',
    }[data.source] || 'Snapshot';
  $('status').textContent =
    (data.pr ? 'PR #' + data.pr + ' · Base revision' : source) +
    '  ·  ' +
    (missed ? missed + ' skipped, partial map' : 'Static import analysis');
  $('pulse').style.background = missed ? '#ffd585' : 'var(--green)';
  $('stats').innerHTML =
    fmt(files.length) +
    ' files<i></i>' +
    fmt(files.reduce((n, f) => n + (f.lines || 0), 0)) +
    ' lines<i></i>' +
    fmt(files.reduce((n, f) => n + f.imports.length, 0)) +
    ' imports';
  $('groups').innerHTML = city.sites
    .map(
      (b, i) =>
        '<button data-action="group" data-id="' +
        i +
        '" title="Highlight ' +
        esc(b.name) +
        ' · ' +
        b.items.length +
        ' files" aria-pressed="false"><span class="dot" style="--c:' +
        b.color +
        '"></span><span class="cut">' +
        esc(b.name) +
        '</span></button>',
    )
    .join('');
  document.body.classList.remove('focus');
  if (data.changes?.length) startImpact(data.changes);
  else refresh();
  if (missed) say('Partial map · ' + missed + ' files skipped. See scan details.');
}
function map() {
  city.update(focusId, metric, reach, folder, route);
  $('groups').hidden = changing;
  $('impactKey').hidden = !changing;
  $('mode').textContent = changing ? (route == null ? 'Change impact' : 'Import chain') : 'Code city';
  [...$('groups').children].forEach((b, i) =>
    b.setAttribute('aria-pressed', city.sites[i].name === folder ? 'true' : 'false'),
  );
}
function pick(id, force = false) {
  if (!files[id]) return;
  if (changing && !force) {
    if (seeds.includes(id)) {
      if (seeds.length === 1) {
        say('Use Back to exit impact mode.');
        return;
      }
      seeds = seeds.filter((i) => i !== id);
    } else seeds.push(id);
    focusId = seeds.at(-1);
    route = null;
  } else {
    changing = false;
    reach = null;
    route = null;
    focusId = id;
    tab = files[id].users.length ? 'users' : 'imports';
    unmatched = [];
  }
  if (files[id].group !== folder) folder = null;
  refresh();
}
function startImpact(names) {
  if (names) {
    const ids = new Map(files.map((f) => [f.path, f.id]));
    const found = names.filter((n) => ids.has(n)).map((n) => ids.get(n));
    if (!found.length)
      throw Error('No changed files match this map. Use a diff from the same repository.');
    seeds = [...new Set(found)];
    unmatched = names.filter((n) => !ids.has(n));
  } else {
    seeds = [focusId];
    unmatched = [];
  }
  changing = true;
  focusId = seeds[0];
  tab = 'affected';
  route = null;
  folder = null;
  refresh();
}
function refresh() {
  info.className = changing ? 'impact' : '';
  const selected = files[focusId];
  if (changing) reach = Scope.impact(files, seeds);
  let listA, listB, detail, headers;
  if (!changing) {
    listA = selected.users;
    listB = selected.imports;
    headers = [
      ['users', 'Used by', listA],
      ['imports', 'Imports', listB],
    ];
    const remote = link(selected.path);
    detail =
      '<div class="cap">File inspector' +
      (remote
        ? '<a href="' +
          esc(remote) +
          '" target="_blank" rel="noopener noreferrer">View source ' +
          icon('out') +
          '</a>'
        : '') +
      '</div>' +
      '<div class="fileline">' +
      badge(selected) +
      '<h2 class="cut" title="' +
      esc(selected.name) +
      '">' +
      esc(selected.name) +
      '</h2></div>' +
      '<div class="path">' +
      esc(selected.path) +
      '</div>' +
      stats([
        [selected.lines, 'Lines'],
        [listB.length, 'Imports'],
        [listA.length, 'Used by'],
      ]) +
      '<div class="btnrow"><button data-action="impact" class="mint">' +
      icon('impact') +
      'Trace impact</button><button data-action="patch">' +
      icon('diff') +
      'Load diff</button></div>';
  } else {
    listA = [...reach.keys()].filter((i) => reach.get(i).depth > 0);
    listB = [...reach.keys()].filter((i) => files[i].test);
    headers = [
      ['affected', 'Downstream', listA],
      ['tests', 'Tests', listB],
    ];
    detail =
      '<div class="cap"><button class="plain" data-action="back">' +
      icon('left') +
      'File inspector</button><button class="plain" data-action="patch">Load diff ' +
      icon('diff') +
      '</button></div>' +
      '<h2>Change impact</h2><div class="seeds">' +
      seeds
        .map(
          (i) =>
            '<button title="' +
            esc(files[i].path) +
            '" data-action="pick" data-id="' +
            i +
            '"><span class="cut">' +
            esc(files[i].name) +
            '</span>' +
            (seeds.length > 1 ? icon('close') : '') +
            '</button>',
        )
        .join('') +
      '</div>' +
      stats([
        [seeds.length, 'Changed'],
        [listA.length, 'Downstream'],
        [listB.length, 'Tests'],
      ]) +
      '<div class="btnrow"><button class="mint" data-action="copy">' +
      icon('copy') +
      'Copy report</button><button data-action="saveReport">' +
      icon('download') +
      ' .md</button></div>';
    if (unmatched.length)
      detail +=
        '<button class="plain" data-action="missing">' +
        unmatched.length +
        ' paths outside this map ' +
        icon('info') +
        '</button>';
  }
  info.innerHTML =
    '<div class="block">' +
    detail +
    '</div><div class="tabs">' +
    headers
      .map(
        ([key, title, list]) =>
          '<button data-action="' +
          key +
          '" aria-pressed="' +
          (key === tab) +
          '">' +
          title +
          '<span class="counter">' +
          list.length +
          '</span></button>',
      )
      .join('') +
    '</div><div class="list" id="links"></div><div class="safety">' +
    (changing
      ? data.pr
        ? 'PR #' +
          data.pr +
          ' · Base revision. Open a row to trace its imports. Tests have not been run.'
        : 'Select buildings to combine changes. Open a row to trace its imports. Tests have not been run.'
      : selected.lines == null
        ? 'This file was unavailable. Outgoing imports are unknown.'
        : 'Select a building to inspect it. Drop a Git diff to trace multiple changes.') +
    '</div>';
  const ids = tab === headers[0][0] ? listA : listB;
  const list = $('links');
  if (!ids.length)
    list.innerHTML =
      '<p class="empty">' +
      (tab === 'tests'
        ? 'No test files found along these import paths.'
        : 'No ' +
          (tab === 'imports' ? 'internal imports' : 'downstream files') +
          ' found in this map.') +
      '</p>';
  else
    list.innerHTML = ids
      .map((i) => {
        if (!changing) return row(i);
        const depth = reach.get(i).depth;
        return (
          row(
            i,
            'trace',
            (depth === 0 ? 'Changed' : depth === 1 ? 'Direct' : depth + ' hops') + ' · ' + files[i].path,
          ) +
          (route === i
            ? '<div class="route">' +
              Scope.chain(reach, i)
                .map((k, j) => '<div>' + (j + 1) + '. ' + esc(files[k].path) + '</div>')
                .join('<i>↓ imports</i>') +
              '<button data-action="inspect" data-id="' +
              i +
              '">Inspect file ' +
              icon('right') +
              '</button></div>'
            : '')
        );
      })
      .join('');
  info.scrollTop = 0;
  map();
}
function openRepo() {
  modal(
    'Open a repository',
    '<p class="note">Paste a public GitHub repo or pull request URL. Local files stay on this device.</p>' +
      '<form id="repoForm"><input class="textbox" id="repoInput" aria-label="Public repository" placeholder="owner/repo or GitHub PR link" required autocomplete="off"><button class="mint">Map repo</button></form>' +
      '<div class="btnrow"><button data-action="folder">' +
      icon('folder') +
      'Local folder</button><button data-action="zip">' +
      icon('file') +
      'Open ZIP</button></div>' +
      '<p class="note">JS, TS, Vue, Svelte, Python, Java and Kotlin. GitHub scans read up to 450 files via GitHub and jsDelivr. Use a local folder for larger projects.</p>' +
      '<div class="cap">Explore examples</div>' +
      examples
        .map((e, i) =>
          tile(
            'example' + i,
            'repo',
            e.repo,
            (e.pr ? 'PR #' + e.pr + ' · impact preview' : e.ref) +
              ' · ' +
              e.files.length +
              ' source files',
          ),
        )
        .join(''),
  );
  $('repoForm').onsubmit = (e) => {
    e.preventDefault();
    load('github', $('repoInput').value);
  };
  $('repoInput').focus();
}
async function load(type, input) {
  controller?.abort();
  const run = new AbortController();
  controller = run;
  modal(
    'Mapping repository',
    '<p class="note" id="loading">Indexing files…</p><progress id="bar"></progress><div><button data-action="cancel">Cancel</button></div>',
  );
  const update = (text, n, total) => {
    if (run.signal.aborted) return;
    $('loading').textContent = text + ' · ' + n + ' / ' + total;
    $('bar').max = total;
    $('bar').value = n;
  };
  try {
    const next = await Loader[type](input, update, run.signal);
    if (!run.signal.aborted) {
      init(next);
      popup.close();
    }
  } catch (e) {
    if (!run.signal.aborted) {
      openRepo();
      $('err').textContent = e.message || 'Could not read these files.';
    }
  }
}
function search() {
  modal(
    changing ? 'Add or remove a file' : 'Find a file',
    '<input type="search" id="query" class="textbox" placeholder="Search by name or path" aria-label="Search by name or path"><div id="matches" class="list"></div>',
  );
  const q = $('query');
  const show = () => {
    const s = q.value.trim().toLowerCase();
    const list = files
      .filter((f) => f.path.toLowerCase().includes(s))
      .sort(
        (a, b) =>
          Number(b.name.toLowerCase().startsWith(s)) - Number(a.name.toLowerCase().startsWith(s)) ||
          b.users.length - a.users.length,
      );
    $('matches').innerHTML =
      list
        .slice(0, 100)
        .map((f) => row(f.id, 'result', f.path))
        .join('') || '<p class="empty">No matching paths.</p>';
  };
  q.oninput = show;
  show();
  q.focus();
  q.onkeydown = (e) => {
    if (e.key === 'Enter') $('matches').firstElementChild?.click();
    if (e.key === 'ArrowDown') $('matches').firstElementChild?.focus();
  };
}
function diff(text = '') {
  modal(
    'Trace a Git diff',
    '<p class="note">Paste a unified diff or drop a .patch file. Only file paths are matched against the open snapshot. Use a matching base revision for the most accurate results.</p><textarea id="diffInput" rows="7" aria-label="Diff text" placeholder="Paste the output of git diff here…"></textarea><div class="btnrow"><button class="mint" data-action="apply">Trace changes</button><button data-action="browseDiff">Choose file</button></div>',
  );
  $('diffInput').value = text;
  $('diffInput').focus();
}
async function readDiff(file) {
  if (file.size > 8000000) {
    say('Diff exceeds 8 MB. Paste the file headers only.');
    return;
  }
  diff(await file.text());
  applyDiff();
}
function applyDiff() {
  const changed = Scope.patchNames($('diffInput').value);
  try {
    if (!changed.length)
      throw Error('No diff headers found. Paste a unified Git diff with +++ and --- paths.');
    startImpact(changed);
    popup.close();
  } catch (e) {
    $('err').textContent = e.message;
  }
}
function exportMenu() {
  modal(
    'Export',
    tile(
      'html',
      'map',
      'Interactive map',
      'A portable HTML file with paths and connections, without source text.',
    ) +
      tile('png', 'image', 'City image', 'PNG of the current view.') +
      tile('saveReport', 'file', 'Review report', 'Markdown with import chains and candidate tests.') +
      tile('copy', 'copy', 'Copy report', 'Paste directly into a pull request or editor.') +
      '<p class="note" style="margin-top:14px">Exports include repository and file names. Review them before sharing.</p>',
  );
}
function details() {
  const skipped = files.filter((f) => f.lines == null).length + (data.omitted || 0);
  modal(
    'About this map',
    '<h3 class="cut">' +
      esc(data.repo) +
      '</h3><p class="path">' +
      esc(data.ref || 'Local snapshot') +
      '</p>' +
      stats([
        [files.length, 'Files'],
        [files.filter((f) => f.test).length, 'Test files'],
        [skipped, 'Skipped'],
      ]) +
      (data.pr
        ? '<p class="note">This snapshot traces existing imports at the PR base revision. New paths cannot be traced. Renames use the original path.</p><a class="btn" href="' +
          link() +
          '/pull/' +
          Number(data.pr) +
          '" target="_blank" rel="noopener">View pull request ' +
          icon('out') +
          '</a>'
        : '') +
      '<p class="note">Each building is one supported source file. Height scales with lines or direct importers, capped for readability. Colors group folders. The map draws a sample of dense connections. The inspector lists all resolved edges.</p>' +
      '<p class="note">Impact follows internal imports in reverse. A chain indicates a possible dependency. It cannot prove that a change will break a test. Runtime imports, aliases, plugin wiring and unsupported files may be missing.</p>' +
      '<p class="note">The test list is inferred from filenames and folders. It may include fixtures or helpers.</p><p class="note">Source files over 512 KiB, vendored and generated paths are excluded from full analysis. File limits are 450 for GitHub and 2,500 for local browser imports. The CLI can map larger projects.</p>' +
      (link() ? tile('visit', 'github', 'View on GitHub', data.repo) : ''),
  );
}
function guide() {
  modal(
    'Explore RepoScope',
    '<p class="note">Pick a building, choose Trace impact and open a downstream row to see the chain. For a real review, drop a Git diff anywhere on the map.</p>' +
      '<div class="cap">Controls</div><div class="guide">' +
      [
        ['Orbit', 'Drag'],
        ['Pan', 'Shift + drag'],
        ['Zoom', 'Scroll or pinch'],
        ['Search files', '/ or Ctrl + K'],
        ['Trace impact', 'I'],
        ['Load diff', 'D'],
        ['Focus map', 'F'],
        ['Reset view', 'R'],
        ['Leave impact', 'Esc'],
      ]
        .map(([a, b]) => '<span>' + a + '</span><span>' + b + '</span>')
        .join('') +
      '</div>' +
      tile('details', 'info', 'How the map works', 'Coverage, limits and snapshot details'),
  );
}
function download(name, type, content) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  link.href = url;
  link.download = data.repo.replace(/[^a-z\d._-]/gi, '-') + '-' + name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 25000);
}
function report() {
  return Scope.report(data, changing ? seeds : [focusId], unmatched);
}
function portable() {
  const changes = changing ? [...seeds.map((i) => files[i].path), ...unmatched] : [];
  const payload = JSON.stringify({ ...data, changes, selected: files[focusId].path }).replaceAll(
    '<',
    '\\u003c',
  );
  const token = 'id="snapshot">';
  const start = sourceHTML.indexOf(token) + token.length;
  const end = sourceHTML.indexOf('</scr' + 'ipt>', start);
  return sourceHTML.slice(0, start) + payload + sourceHTML.slice(end);
}
async function copy() {
  const text = report();
  try {
    await navigator.clipboard.writeText(text);
    popup.close();
    say('Markdown report copied');
  } catch {
    modal('Copy your report', '<textarea rows="14" id="manual" readonly></textarea>');
    $('manual').value = text;
    $('manual').select();
  }
}
const actions = {
  impact: () => startImpact(),
  back: () => pick(focusId, true),
  inspect: (i) => pick(i, true),
  pick,
  patch: () => diff(),
  apply: applyDiff,
  copy,
  details,
  cancel: () => popup.close(),
  zip: () => $('archive').click(),
  folder: () => $('directory').click(),
  browseDiff: () => $('patchfile').click(),
  missing: () =>
    modal(
      'Outside this map',
      '<p class="note">Deleted, unsupported or missing paths</p>' +
        unmatched.map((p) => '<div class="path">' + esc(p) + '</div>').join(''),
    ),
  trace: (i) => {
    const top = $('links').scrollTop,
      old = info.scrollTop;
    route = route === i ? null : i;
    refresh();
    $('links').scrollTop = top;
    info.scrollTop = old;
    if (route != null) info.querySelector('.route').scrollIntoView({ block: 'nearest' });
  },
  result: (i) => {
    popup.close();
    pick(i);
    city.reset();
  },
  group: (i) => {
    const n = city.sites[i].name;
    folder = folder === n ? null : n;
    map();
  },
  visit: () => window.open(link(), '_blank', 'noopener,noreferrer'),
  saveReport: () => {
    download('impact.md', 'text/markdown', report());
    popup.close();
  },
  html: () => {
    download('map.html', 'text/html', portable());
    popup.close();
  },
  png: () => {
    city.draw(performance.now());
    city.el.toBlob((b) => {
      if (b) download('map.png', 'image/png', b);
    });
    popup.close();
  },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const key = b.dataset.action;
  if (key.startsWith('example')) {
    init(examples[Number(key.at(-1))]);
    popup.close();
    return;
  }
  if (['imports', 'users', 'tests', 'affected'].includes(key)) {
    tab = key;
    route = null;
    refresh();
    return;
  }
  actions[key]?.(Number(b.dataset.id));
});
$('repo').onclick = $('open').onclick = openRepo;
$('search').onclick = search;
$('export').onclick = exportMenu;
$('help').onclick = guide;
$('details').onclick = $('version').onclick = details;
$('measure').onchange = (e) => {
  metric = e.target.value;
  map();
};
$('in').onclick = () => city.magnify(1.21);
$('out').onclick = () => city.magnify(1 / 1.21);
$('reset').onclick = () => {
  folder = null;
  city.reset();
  map();
};
$('expand').onclick = () => document.body.classList.toggle('focus');
$('directory').onchange = (e) => {
  if (e.target.files.length) load('local', [...e.target.files]);
  e.target.value = '';
};
$('archive').onchange = (e) => {
  const f = e.target.files[0];
  if (f) load('zip', f);
  e.target.value = '';
};
$('patchfile').onchange = (e) => {
  const f = e.target.files[0];
  if (f) readDiff(f);
  e.target.value = '';
};
city.onHover = (file, e) => {
  if (!file || e?.pointerType === 'touch') {
    tip.hidden = true;
    return;
  }
  tip.innerHTML =
    esc(file.path) +
    '<small>' +
    fmt(file.lines) +
    ' lines · ' +
    file.users.length +
    ' direct importers</small>';
  tip.hidden = false;
  tip.style.left = Math.max(6, Math.min(e.offsetX + 16, city.w - tip.offsetWidth - 8)) + 'px';
  tip.style.top = Math.max(4, e.offsetY - tip.offsetHeight - 14) + 'px';
};
if (matchMedia('(pointer:coarse)').matches || innerWidth < 640)
  $('gestures').textContent = 'Drag to orbit · Pinch to zoom';
document.addEventListener('keydown', (e) => {
  if (popup.open || e.repeat) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'k') {
    e.preventDefault();
    search();
    return;
  }
  if (e.altKey || e.ctrlKey || e.metaKey || (e.target.tagName === 'SELECT' && k !== 'escape')) return;
  const fn = {
    '/': search,
    '?': guide,
    r: () => $('reset').click(),
    i: () => startImpact(),
    d: () => diff(),
    f: () => $('expand').click(),
    escape: () => {
      if (document.body.classList.contains('focus')) document.body.classList.remove('focus');
      else if (changing) pick(focusId, true);
      else $('reset').click();
    },
  }[k];
  if (fn) {
    e.preventDefault();
    fn();
  }
});
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('Files')) {
    e.preventDefault();
    if (!popup.open) document.body.classList.add('drag');
  }
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('drag');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('drag');
  const f = e.dataTransfer.files[0];
  if (!f) return;
  if (/\.zip$/i.test(f.name)) load('zip', f);
  else if (/\.(diff|patch|txt)$/i.test(f.name)) readDiff(f);
  else say('Drop a .zip, .diff or .patch file');
});
init(imported || (location.search === '?demo=pr' ? examples.find((e) => e.pr) : null) || examples[0]);
city.draw(0);
