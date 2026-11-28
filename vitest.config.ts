import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://bike0:bike0@localhost:5432/bike0_test',
      AI_PROVIDER: 'none',
      API_KEYS: '',
      STORAGE: 'local',
      UPLOAD_DIR: '/tmp/bike0-test-uploads',
      MIN_PHOTOS_FOR_LISTING: '2',
    },
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
