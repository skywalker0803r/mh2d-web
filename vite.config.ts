import { defineConfig } from 'vite';

// 相對路徑：部署到 GitHub Pages 子路徑 (/mh2d-web/) 或任何靜態主機都能正常載入
export default defineConfig({
  base: './',
});
