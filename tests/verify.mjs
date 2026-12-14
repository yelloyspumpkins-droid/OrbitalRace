import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function walkJsFiles(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await walkJsFiles(full)));
    } else if (entry.isFile() && /\.(m?js)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function runStep(title, cmd, args) {
  console.log(`\n▶ ${title}`);
  execFileSync(cmd, args, { cwd: rootDir, stdio: 'inherit' });
}

async function verifyAssets() {
  console.log('\n▶ Checking extracted binary image headers');
  const checks = [
    ['assets/images/frame-red.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ['assets/images/frame-cyan.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ['assets/images/ship-atlas.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ['assets/images/rival-atlas-0.jpg', Buffer.from([0xff, 0xd8, 0xff])],
    ['assets/images/rival-atlas-1.jpg', Buffer.from([0xff, 0xd8, 0xff])],
    ['assets/images/rival-atlas-2.jpg', Buffer.from([0xff, 0xd8, 0xff])],
    ['assets/images/preview-orbit.jpg', Buffer.from([0xff, 0xd8, 0xff])],
    ['assets/images/preview-star.jpg', Buffer.from([0xff, 0xd8, 0xff])],
    ['assets/icons/apple-touch-icon-180.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ['assets/icons/icon-192.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ['assets/icons/icon-512.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ];
  for (const [rel, magic] of checks) {
    const full = path.join(rootDir, rel);
    const buf = await fs.readFile(full);
    if (buf.length < magic.length || !buf.subarray(0, magic.length).equals(magic)) {
      throw new Error(`Invalid magic bytes for ${rel}`);
    }
    console.log(`  OK ${rel} (${buf.length} bytes)`);
  }
}

async function main() {
  const jsFiles = [
    ...(await walkJsFiles(path.join(rootDir, 'src'))),
    ...(await walkJsFiles(path.join(rootDir, 'scripts'))),
    ...(await walkJsFiles(path.join(rootDir, 'tests'))),
  ].sort();

  console.log(`\n▶ Syntax-checking ${jsFiles.length} JS/ESM files`);
  for (const file of jsFiles) {
    execFileSync('node', ['--check', file], { cwd: rootDir, stdio: 'inherit' });
  }
  console.log(`  OK ${jsFiles.length} files passed node --check`);

  await verifyAssets();
  runStep('Running unit tests (node --test)', 'node', ['--test', 'tests/unit/physics.test.mjs']);
  runStep('Building standalone bundle (dist/orbital-race.html)', 'node', ['scripts/build-standalone.mjs']);
  runStep('Running headless Chrome E2E + parity suite', 'python3', ['tests/e2e/smoke_and_regression.py']);

  console.log('\n✅ VERIFICATION COMPLETE: ALL CHECKS PASSED.');
}

await main();
