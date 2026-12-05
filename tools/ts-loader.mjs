// Node ESM 自定义解析器：为 .ts 文件的无扩展名相对导入补 .ts
// 仅用于 tools/ 下的校验脚本，Vite 构建不受影响
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && !/\.[a-zA-Z0-9]+$/.test(specifier)) {
    const baseUrl = new URL(specifier, context.parentURL);
    const basePath = fileURLToPath(baseUrl);
    for (const candidate of [`${basePath}.ts`, `${basePath}/index.ts`]) {
      if (existsSync(candidate)) {
        return nextResolve(pathToFileURL(candidate).href, context);
      }
    }
  }
  return nextResolve(specifier, context);
}
