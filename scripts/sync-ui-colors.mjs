import fs from 'node:fs';
const source = fs.readFileSync(new URL('../src/app/ui-colors.css', import.meta.url), 'utf8');
const values = new Map([...source.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(match => [match[1], match[2].trim()]));
function resolve(name, seen = new Set()) {
  if (seen.has(name)) throw new Error('Palette colour cycle: ' + name);
  seen.add(name);
  const value = values.get(name), reference = value?.match(/^var\((--[\w-]+)\)$/);
  if (reference) return resolve(reference[1], seen);
  if (!value || !/^#[a-f\d]{6}$/i.test(value)) throw new Error('Native colour must resolve to #RRGGBB: ' + name);
  return value;
}
for (const [file, token] of [['tauri.conf.json', '--native-dashboard'], ['tauri.calculator.conf.json', '--native-calculator']]) {
  const path = new URL('../src-tauri/' + file, import.meta.url), config = JSON.parse(fs.readFileSync(path, 'utf8'));
  config.app.windows[0].backgroundColor = resolve(token);
  fs.writeFileSync(path, JSON.stringify(config, null, 2) + '\n');
}
