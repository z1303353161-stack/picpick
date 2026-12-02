// 端到端测试配置：启动 headless Chrome（puppeteer-core + 系统 Chrome），串行执行，超时放宽。
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.e2e.test.{js,mjs}'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 180000,
    hookTimeout: 180000,
  },
});
