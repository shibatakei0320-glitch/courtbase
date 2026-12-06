import { defineConfig } from 'vitest/config';

// 解析エンジン（純粋 TS）の単体テスト。React Native の部品はここでは動かさない。
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
