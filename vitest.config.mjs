// 单元测试配置：Node 环境运行；需要 DOM 的用例在测试内自行创建 jsdom 窗口，按真实 URL 加载夹具页面。
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.{js,mjs}'],
    environment: 'node',
    testTimeout: 20000,
  },
});
