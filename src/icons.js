const paths = {
  repo: 'M5 19V5a2 2 0 0 1 2-2h12v14H7a2 2 0 0 0 0 4h12v-4M9 3v14',
  down: 'm6 9 6 6 6-6',
  right: 'm9 5 7 7-7 7',
  left: 'm15 5-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-2 6 5 5',
  github:
    'M8 21c-4 1-4-2-6-2m12 3v-3.6a3.2 3.2 0 0 0-.9-2.4c3-.34 6.2-1.5 6.2-6.7A5 5 0 0 0 18 5.8a4.8 4.8 0 0 0-.13-3.48S16.81 1.97 14 3.62a12 12 0 0 0-6 0C5.19 1.97 4.13 2.32 4.13 2.32A4.8 4.8 0 0 0 4 5.8a5 5 0 0 0-1.33 3.5c0 5.2 3.18 6.36 6.2 6.7a3 3 0 0 0-.87 2.4V22',
  mouse: 'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0zM12 6v4',
  fit: 'M9 4H4v5m0 6v5h5m6 0h5v-5m0-6V4h-5M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  height: 'M6 3v18M3 6l3-3 3 3M3 18l3 3 3-3M13 6h8m-8 6h5m-5 6h8',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  info: 'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M12 11v5m0-9v.3',
  help: 'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3v.3',
  diff: 'M14 2H5v20h14V7Zm0 0v6h5m-7 1v5m-2.5-2.5h5M10 18h4',
  impact: 'M13 2 4 14h7l-1 8 10-12h-8z',
  out: 'M14 4h6v6m0-6L10 14M9 5H4v15h15v-5',
  folder: 'M2 6a1 1 0 0 1 1-1h6l2 3h10a1 1 0 0 1 1 1v10H2Z',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  file: 'M14 3H5v18h14V8Zm0 0v6h5M9 13h6m-6 4h5',
  map: 'm12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
  image: 'M3 4h18v16H3zM3 18l6-6 5 5 3-4 4 4M16 9a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z',
};
function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[name] + '"/></svg>';
}
function icons(root = document) {
  root.querySelectorAll('[data-i]').forEach((i) => (i.outerHTML = icon(i.dataset.i)));
}
