import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

function stampServiceWorkerCacheVersion(cacheVersion: string): Plugin {
  let outDir = 'dist';
  return {
    name: 'stamp-sw-cache-version',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const swPath = resolve(outDir, 'sw.js');
      if (!existsSync(swPath)) {
        return;
      }
      const contents = readFileSync(swPath, 'utf8');
      const stamped = contents.replaceAll('__CACHE_VERSION__', cacheVersion);
      writeFileSync(swPath, stamped, 'utf8');
    },
  };
}

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version?: string;
};
const appVersion = pkg.version ?? '0.45.0';

function resolveCommitSha(): string {
  const envSha = process.env.GITHUB_SHA || process.env.VITE_GIT_SHA;
  if (envSha) {
    return envSha.slice(0, 7);
  }
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
}

const appCommit = resolveCommitSha();

export default defineConfig({
  plugins: [stampServiceWorkerCacheVersion(`${appVersion}-${appCommit}`)],
  base: './',
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/node_modules/phaser/')) {
            return 'vendor-phaser';
          }
          if (
            normalized.includes('/node_modules/kokoro-js/') ||
            normalized.includes('/node_modules/@huggingface/transformers/') ||
            normalized.includes('/node_modules/onnxruntime')
          ) {
            return 'vendor-audio';
          }
          return undefined;
        },
      },
    },
  },
  worker: {
    format: 'es',
  },
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __APP_COMMIT__: JSON.stringify(appCommit),
  },
});
