// Copies compiled JS from runtime-out/ over the tracked runtime locations.
// The TypeScript sources are the single source of truth; `npm run build`
// regenerates every runtime .js file the ArcaneMP manifest loads.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'runtime-out');

function walk(dir, base) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, base);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      const rel = path.relative(base, full);
      const dest = path.join(root, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(full, dest);
      console.log('copied', rel.split(path.sep).join('/'));
    }
  }
}

if (!fs.existsSync(outDir)) {
  console.error('runtime-out/ not found - run tsc first (npm run build)');
  process.exit(1);
}
walk(outDir, outDir);
console.log('runtime JS regenerated from TypeScript sources.');
