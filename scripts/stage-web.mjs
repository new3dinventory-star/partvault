// Stage only the clean frontend web assets into .tauri-dist/ so root stays 100% compatible with GitHub Pages PWA
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const out = path.join(root, '.tauri-dist');
const SKIP_DIRS = new Set(['.git', '.github', '.tauri-dist', 'src-tauri', 'node_modules', 'scripts', 'tests']);
const ALLOWED_EXT = new Set([
  '.html', '.js', '.css', '.webmanifest', '.gs', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.woff', '.woff2', '.txt', '.json', '.gz', '.wasm'
]);
const SKIP_FILES = new Set(['package.json', 'package-lock.json']);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

function copyTree(srcDir, dstDir, isRoot = false) {
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.nojekyll') continue;
    if (entry.isDirectory()) {
      if (isRoot && SKIP_DIRS.has(entry.name)) continue;
      const nextDst = path.join(dstDir, entry.name);
      fs.mkdirSync(nextDst, { recursive: true });
      copyTree(path.join(srcDir, entry.name), nextDst, false);
    } else if (entry.isFile()) {
      if (isRoot && SKIP_FILES.has(entry.name)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXT.has(ext) && entry.name !== '.nojekyll') continue;
      fs.copyFileSync(path.join(srcDir, entry.name), path.join(dstDir, entry.name));
    }
  }
}

copyTree(root, out, true);
console.log('[stage-web] Frontend staged cleanly into .tauri-dist/');
