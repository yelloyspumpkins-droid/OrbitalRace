import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const indexHtmlPath = path.join(rootDir, 'index.html');
const distDir = path.join(rootDir, 'dist');
const outHtmlPath = path.join(distDir, 'orbital-race.html');

const MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

async function inlineCssAssets(cssText, cssFilePath) {
  const cssDir = path.dirname(cssFilePath);
  const urlRe = /url\(\s*(['"]?)([^)'"]+)\1\s*\)/g;
  const matches = [...cssText.matchAll(urlRe)];
  let result = '';
  let lastIndex = 0;

  for (const m of matches) {
    const rawUrl = m[2].trim();
    result += cssText.slice(lastIndex, m.index);
    if (/^(data:|https?:|#)/i.test(rawUrl)) {
      result += m[0];
    } else {
      const assetPath = path.resolve(cssDir, rawUrl);
      const ext = path.extname(assetPath).toLowerCase();
      const mime = MIME_MAP[ext];
      if (!mime) {
        throw new Error(`Unsupported asset MIME type for ${assetPath}`);
      }
      const bytes = await fs.readFile(assetPath);
      const dataUri = `data:${mime};base64,${bytes.toString('base64')}`;
      result += `url("${dataUri}")`;
    }
    lastIndex = m.index + m[0].length;
  }
  result += cssText.slice(lastIndex);
  return result;
}

function parseNamedBindings(clause) {
  return clause
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      return m ? `${m[1]}: ${m[2]}` : part;
    })
    .join(', ');
}

function transformModule(code, filePath, resolveModuleId) {
  const deps = [];
  const exportedNames = [];
  let out = code;

  // 1. Rewrite multiline/single-line static imports at line starts.
  out = out.replace(
    /^[ \t]*import\s+([\s\S]*?)\s+from\s+(['"])([^'"]+)\2\s*;?/gm,
    (_full, clause, _q, spec) => {
      const depId = resolveModuleId(filePath, spec);
      deps.push(depId);
      const trimmed = clause.trim();
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        const inner = parseNamedBindings(trimmed.slice(1, -1));
        return `const { ${inner} } = __req("${depId}");`;
      }
      const nsMatch = trimmed.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (nsMatch) {
        return `const ${nsMatch[1]} = __req("${depId}");`;
      }
      return `const ${trimmed} = __req("${depId}").default;`;
    }
  );

  // Side-effect-only imports
  out = out.replace(/^[ \t]*import\s+(['"])([^'"]+)\1\s*;?/gm, (_full, _q, spec) => {
    const depId = resolveModuleId(filePath, spec);
    deps.push(depId);
    return `__req("${depId}");`;
  });

  // Re-exports: export { a, b as c } from './mod.js'
  out = out.replace(
    /^[ \t]*export\s*\{([^}]+)\}\s*from\s+(['"])([^'"]+)\2\s*;?/gm,
    (_full, inner, _q, spec) => {
      const depId = resolveModuleId(filePath, spec);
      deps.push(depId);
      const tmp = `__reexp_${deps.length}`;
      const lines = [`const ${tmp} = __req("${depId}");`];
      for (const part of inner.split(',').map((s) => s.trim()).filter(Boolean)) {
        const m = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
        const srcName = m ? m[1] : part;
        const expName = m ? m[2] : part;
        lines.push(`Object.defineProperty(exports, "${expName}", { enumerable: true, get: () => ${tmp}.${srcName} });`);
      }
      return lines.join('\n');
    }
  );

  // 2. Rewrite exports at line starts.
  out = out.replace(/^[ \t]*export\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)/gm, (_full, asyncKw, name) => {
    exportedNames.push([name, name]);
    return `${asyncKw || ''}function ${name}`;
  });

  out = out.replace(/^[ \t]*export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)/gm, (_full, kind, name) => {
    exportedNames.push([name, name]);
    return `${kind} ${name}`;
  });

  out = out.replace(/^[ \t]*export\s*\{([^}]+)\}\s*;?/gm, (_full, inner) => {
    for (const item of inner.split(',')) {
      const part = item.trim();
      if (!part) continue;
      const m = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (m) exportedNames.push([m[1], m[2]]);
      else exportedNames.push([part, part]);
    }
    return '';
  });

  if (/^[ \t]*(import|export)\b/m.test(out)) {
    throw new Error(`Unconverted ESM syntax left in ${filePath}`);
  }

  const exportLines = exportedNames.map(
    ([localName, exportName]) =>
      `Object.defineProperty(__exp, ${JSON.stringify(exportName)}, { enumerable: true, get: () => ${localName} });`
  );

  const body = `${out}\n${exportLines.join('\n')}`.replace(/<\/script>/gi, '<\\/script>');
  return { deps, body };
}

async function bundleScripts(entryPath) {
  const visiting = new Set();
  const visited = new Set();
  const ordered = [];

  const toId = (absPath) => path.relative(rootDir, absPath).split(path.sep).join('/');
  const resolveDep = (fromFile, spec) => {
    if (!spec.startsWith('.')) {
      throw new Error(`External bare specifier "${spec}" is not allowed in zero-dependency build (${fromFile})`);
    }
    return toId(path.resolve(path.dirname(fromFile), spec));
  };

  async function visit(absPath) {
    const id = toId(absPath);
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`Circular dependency detected involving ${id}`);
    }
    visiting.add(id);
    let code = await fs.readFile(absPath, 'utf8');
    // Inline relative JS image asset paths (e.g. './assets/images/ship-atlas.png')
    const jsAssetRe = /(['"])(\.\/assets\/images\/[^'"]+)\1/g;
    const assetMatches = [...code.matchAll(jsAssetRe)];
    if (assetMatches.length) {
      let rewritten = '';
      let lastIdx = 0;
      for (const m of assetMatches) {
        rewritten += code.slice(lastIdx, m.index);
        const assetPath = path.resolve(rootDir, m[2]);
        const ext = path.extname(assetPath).toLowerCase();
        const mime = MIME_MAP[ext];
        if (!mime) throw new Error(`Unsupported JS asset MIME type: ${assetPath}`);
        const bytes = await fs.readFile(assetPath);
        rewritten += JSON.stringify(`data:${mime};base64,${bytes.toString('base64')}`);
        lastIdx = m.index + m[0].length;
      }
      rewritten += code.slice(lastIdx);
      code = rewritten;
    }
    const transformed = transformModule(code, absPath, resolveDep);
    for (const depId of transformed.deps) {
      await visit(path.join(rootDir, depId));
    }
    visiting.delete(id);
    visited.add(id);
    ordered.push({ id, body: transformed.body });
  }

  await visit(entryPath);

  const moduleEntries = ordered
    .map(
      ({ id, body }) =>
        `  ${JSON.stringify(id)}: function(__req, __exp) {\n${body}\n  }`
    )
    .join(',\n');

  const entryId = toId(entryPath);
  const bundledJs = `'use strict';
(() => {
  const __factories = {
${moduleEntries}
  };
  const __cache = Object.create(null);
  function __req(id) {
    if (__cache[id]) return __cache[id];
    const factory = __factories[id];
    if (!factory) throw new Error('Unknown module: ' + id);
    const exp = {};
    __cache[id] = exp;
    factory(__req, exp);
    return exp;
  }
  __req(${JSON.stringify(entryId)});
})();`;

  // Verify JS syntax cleanly with Function parser.
  new Function(bundledJs);
  return bundledJs;
}

export async function buildStandalone() {
  const html = await fs.readFile(indexHtmlPath, 'utf8');

  // Inline stylesheets in order
  const linkRe = /<link\s+rel=["']stylesheet["']\s+href=["']([^"']+)["']\s*\/?>/gi;
  const links = [...html.matchAll(linkRe)];
  if (!links.length) throw new Error('No stylesheet links found in index.html');

  const cssChunks = [];
  for (const m of links) {
    const cssPath = path.resolve(rootDir, m[1]);
    const cssRaw = await fs.readFile(cssPath, 'utf8');
    cssChunks.push(await inlineCssAssets(cssRaw, cssPath));
  }
  const combinedStyle = `<style>\n${cssChunks.join('\n')}\n</style>`;

  let outHtml = html;
  let replacedStyle = false;
  outHtml = outHtml.replace(linkRe, () => {
    if (!replacedStyle) {
      replacedStyle = true;
      return combinedStyle;
    }
    return '';
  });

  // Inline entry module script
  const scriptRe = /<script\s+type=["']module["']\s+src=["']([^"']+)["']\s*><\/script>/i;
  const scriptMatch = outHtml.match(scriptRe);
  if (!scriptMatch) throw new Error('Entry module script not found in index.html');

  const entryPath = path.resolve(rootDir, scriptMatch[1]);
  const bundledJs = await bundleScripts(entryPath);
  outHtml = outHtml.replace(scriptRe, () => `<script>\n${bundledJs}\n</script>`);

  // Inline PWA / iOS icon links as base64 data URIs so standalone HTML remains self-contained
  const iconLinkRe = /(<link\b[^>]*href=["'])(\.\/assets\/icons\/[^"']+)(["'][^>]*>)/gi;
  for (const m of [...outHtml.matchAll(iconLinkRe)]) {
    const relIcon = m[2];
    const iconPath = path.resolve(rootDir, relIcon);
    const bytes = await fs.readFile(iconPath);
    const dataUri = `data:image/png;base64,${bytes.toString('base64')}`;
    outHtml = outHtml.replace(m[0], `${m[1]}${dataUri}${m[3]}`);
  }

  // Inline tutorial MP4 videos as base64 data URIs so standalone HTML remains self-contained
  const videoSrcRe = /\.\/assets\/videos\/(tutorial_[1-5]\.mp4)/g;
  for (const m of [...outHtml.matchAll(videoSrcRe)]) {
    const vidPath = path.resolve(rootDir, 'assets', 'videos', m[1]);
    const bytes = await fs.readFile(vidPath);
    const dataUri = `data:video/mp4;base64,${bytes.toString('base64')}`;
    outHtml = outHtml.replace(m[0], dataUri);
  }

  // Verify no unresolved relative asset/style/script references remain
  for (const forbidden of ['./styles/', './src/', '../assets/', './assets/']) {
    if (outHtml.includes(forbidden)) {
      throw new Error(`Unresolved relative reference "${forbidden}" found in standalone output`);
    }
  }

  await fs.mkdir(distDir, { recursive: true });
  await fs.writeFile(outHtmlPath, outHtml, 'utf8');
  await fs.copyFile(path.join(rootDir, 'manifest.webmanifest'), path.join(distDir, 'manifest.webmanifest'));
  await fs.copyFile(path.join(rootDir, 'sw.js'), path.join(distDir, 'sw.js'));
  await fs.cp(path.join(rootDir, 'assets', 'icons'), path.join(distDir, 'assets', 'icons'), { recursive: true });
  const stat = await fs.stat(outHtmlPath);
  console.log(`Built ${path.relative(rootDir, outHtmlPath)} (${stat.size} bytes)`);
  return { outHtmlPath, size: stat.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildStandalone();
}
