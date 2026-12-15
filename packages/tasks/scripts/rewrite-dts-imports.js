const fs = require('node:fs');
const path = require('node:path');

const dist = path.resolve(__dirname, '..', 'dist');
for (const name of fs.readdirSync(dist).filter((file) => file.endsWith('.d.ts'))) {
  const file = path.join(dist, name);
  const source = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, source.replace(/(from\s+['"]\.\/[^'"]+)\.ts(['"])/g, '$1.js$2'));
}
