/**
 * ============================================================================
 * 脚本：构建部署单元（server/deploy/build-deploy.mjs）
 * 职责：把 site/ 复制为 server/build/site/，剔除源码与素材库：
 *       - *.ts / tsconfig.json（运行只需要编译后的 .js）
 *       - _library / assets/reference / 未引用图片目录（已移至 server/assets-library）
 *       - *.md 等非运行文件
 * 用法：node server/deploy/build-deploy.mjs（先执行根目录 npm run build）
 * ============================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const src = path.join(root, 'site');
const out = path.join(root, 'server', 'build', 'site');

/** EXCLUDE_DIRS —— 不进入部署单元的目录名（任一层命中即跳过） */
const EXCLUDE_DIRS = new Set(['_library', 'reference', 'node_modules', '.git']);

/** EXCLUDE_EXT —— 不进入部署单元的文件扩展名 */
const EXCLUDE_EXT = new Set(['.ts', '.map', '.md']);

/** KEEP_ROOT_FILES —— 允许复制的根级配置（其余未列出的根文件也按扩展名规则处理） */
const EXCLUDE_FILES = new Set(['tsconfig.json']);

/** 复制过滤器：目录与文件双重过滤 */
function filter(source) {
  const rel = path.relative(src, source);
  if (!rel) { return true; }
  const parts = rel.split(path.sep);
  if (parts.some((part) => EXCLUDE_DIRS.has(part))) { return false; }
  const base = path.basename(source);
  if (EXCLUDE_FILES.has(base)) { return false; }
  if (EXCLUDE_EXT.has(path.extname(base).toLowerCase())) { return false; }
  return true;
}

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true, filter });

/** 校验：每个 .ts 源文件都应有同名 .js 产物，否则部署单元不可运行 */
const missing = [];
function checkCompiled(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { checkCompiled(full); continue; }
    if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      const js = full.replace(/\.ts$/, '.js');
      if (!fs.existsSync(js)) { missing.push(path.relative(src, js)); }
    }
  }
}
checkCompiled(src);
if (missing.length > 0) {
  console.error('[build-deploy] 缺少编译产物，请先运行 npm run build:site：');
  for (const file of missing) { console.error('  - ' + file); }
  process.exitCode = 1;
} else {
  let total = 0;
  function sum(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { sum(full); } else { total += fs.statSync(full).size; }
    }
  }
  sum(out);
  console.log(`[build-deploy] 部署单元已生成: ${path.relative(root, out)}（${(total / 1024 / 1024).toFixed(2)} MB）`);
  console.log('[build-deploy] 已剔除 .ts/.map/.md、tsconfig、素材库与参考物');
}
