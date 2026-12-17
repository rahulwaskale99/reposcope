const fs = require('node:fs'),
  path = require('node:path');
const read = (name) =>
  fs.readFileSync(path.join(__dirname, 'src', name), 'utf8').replaceAll('\r\n', '\n');
const sources = ['core.js', 'icons.js', 'load.js', 'city.js', 'app.js'];
const script = sources.map(read).join('\n');
if (/<\/script/i.test(script)) throw Error('Unexpected script terminator.');
const page = read('layout.html')
  .replace('/*STYLES*/', () => read('style.css'))
  .replace('__EXAMPLES__', () => read('examples.json').replaceAll('<', '\\u003c'))
  .replace('/*CODE*/', () => script);
fs.writeFileSync(path.join(__dirname, 'index.html'), page);
