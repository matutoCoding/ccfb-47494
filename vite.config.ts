import { defineConfig } from 'vite';

// 纯前端应用:IndexedDB 本地存储,无后端依赖
export default defineConfig({
  build: {
    target: 'baseline-widely-available',
    sourcemap: true,
  },
  server: {
    port: 5180,
    open: true,
  },
});
