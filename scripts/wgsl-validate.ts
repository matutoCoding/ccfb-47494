// WGSL 语法校验:用 wgsl_reflect 解析全部着色器,捕获保留字/结构/语法错误
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WgslReflect } from 'wgsl_reflect/wgsl_reflect.module.js';

const here = dirname(fileURLToPath(import.meta.url));
const shaderDir = join(here, '..', 'src', 'webgpu', 'shaders');

const files = readdirSync(shaderDir).filter((f) => f.endsWith('.wgsl'));

let failed = 0;
for (const file of files) {
  const code = readFileSync(join(shaderDir, file), 'utf8');
  try {
    // 粒子着色器依赖 field.wgsl 的定义,拼接后校验
    const full = file === 'particles.wgsl' ? readFileSync(join(shaderDir, 'field.wgsl'), 'utf8') + '\n' + code : code;
    new WgslReflect(full);
    console.log(`  ✓ ${file} (${code.split('\n').length} 行) 语法通过`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${file} 解析失败:`, (e as Error).message);
  }
}

// 保留字静态扫描(防止再误用 WGSL keyword 作参数名)
for (const file of files) {
  const code = readFileSync(join(shaderDir, file), 'utf8');
  const paramMatches = code.matchAll(/\b(in|var|let|fn|struct)\s*:/g);
  for (const m of paramMatches) {
    failed++;
    console.error(`  ✗ ${file} 保留字 "${m[1]}" 被用作参数名`);
  }
}

console.log(failed === 0 ? '\n全部 WGSL 着色器语法校验通过 ✔' : `\n${failed} 个着色器有错误`);
process.exit(failed === 0 ? 0 : 1);
