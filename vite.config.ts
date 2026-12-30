/// <reference types="vitest" />
import {defineConfig} from 'vitest/config';
import react from '@vitejs/plugin-react';
import {resolve} from 'path';
import {readdirSync, lstatSync, existsSync, realpathSync, readFileSync, rmSync} from 'fs';
import {execSync} from 'child_process';

const commitHash = execSync('git rev-parse HEAD', {encoding: 'utf8'}).trim();

const nodeModulesPath = resolve(__dirname, 'node_modules');

const isVegaPackage = (packageName: string): boolean => packageName === 'vega' || packageName.startsWith('vega-');

const getVegaPackageNames = (): string[] => readdirSync(nodeModulesPath).filter(isVegaPackage);

// Vega packages symlinked into node modules mapped
// to their specific source entry point so edits are picked up without rebuilding.
const getLinkedVegaPackages = (): Map<string, {entry: string; srcDir: string}> => {
  const linked = new Map<string, {entry: string; srcDir: string}>();
  for (const packageName of getVegaPackageNames()) {
    const packagePath = resolve(nodeModulesPath, packageName);
    if (!lstatSync(packagePath).isSymbolicLink()) continue;

    const realPath = realpathSync(packagePath);
    const entry = [
      resolve(realPath, 'index.js'),
      resolve(realPath, 'src', 'index.js'),
      resolve(realPath, 'src', 'index.ts'),
    ].find(existsSync);
    const srcDir = resolve(realPath, 'src');

    if (entry && existsSync(srcDir)) {
      linked.set(packageName, {entry, srcDir});
    }
  }
  return linked;
};

function createVegaHMRPlugin() {
  const linkedPackages = getLinkedVegaPackages();
  return {
    name: 'vega-packages-hmr',
    enforce: 'pre' as const,

    resolveId(id: string) {
      return linkedPackages.get(id)?.entry ?? null;
    },

    configureServer(server: {watcher: {add: (path: string) => void}}) {
      for (const {srcDir} of linkedPackages.values()) {
        server.watcher.add(srcDir);
      }
    },

    // Make each linked package's entry module accept
    // updates for the whole package tree, so propagation stops there
    transform(code: string, id: string) {
      for (const [packageName, {entry}] of linkedPackages) {
        if (id === entry) {
          return {
            code: `${code}
if (import.meta.hot) {
  import.meta.hot.accept((newModule) => {
    window.dispatchEvent(
      new CustomEvent('vega-package-hmr', {detail: {packageName: ${JSON.stringify(packageName)}, module: newModule}}),
    );
  });
}
`,
            map: null,
          };
        }
      }
      return null;
    },
  };
}

function verifyMonacoSanitizerPlugin() {
  return {
    name: 'verify-monaco-sanitizer',
    generateBundle(this: {
      getModuleIds: () => IterableIterator<string>;
      emitFile: (file: {type: 'asset'; fileName: string; source: Buffer}) => void;
    }) {
      const moduleIds = [...this.getModuleIds()];
      // Worker builds do not contain the editor entry; check the main bundle.
      if (!moduleIds.some((id) => id.includes('/monaco-editor/esm/vs/index.js'))) return;
      const sanitizer = moduleIds.some((id) => id.includes('/monaco-editor/esm/vs/base/browser/domSanitize.js'));
      const patched = moduleIds.some((id) => id.includes('/dompurify/dist/purify.es.mjs'));
      const vendored = moduleIds.some((id) => id.includes('/monaco-editor/esm/vs/base/browser/dompurify/dompurify.js'));
      if (!sanitizer || !patched || vendored) {
        throw new Error('Monaco must bundle the pinned DOMPurify package, not its vendored sanitizer');
      }
      this.emitFile({
        type: 'asset',
        fileName: 'licenses/dompurify-Apache-2.0.txt',
        source: readFileSync(resolve(__dirname, 'node_modules/dompurify/LICENSE')),
      });
    },
  };
}

function omitLegacyMonacoPlugin() {
  const outputRoot = resolve(__dirname, 'dist');
  return {
    name: 'omit-legacy-monaco-output',
    configResolved(config: {root: string; build: {outDir: string}}) {
      if (lstatSync(outputRoot, {throwIfNoEntry: false})?.isSymbolicLink()) {
        throw new Error('dist/ must not be a symlink');
      }
      if (resolve(config.root, config.build.outDir) !== outputRoot) {
        throw new Error('Vega Editor builds must write to dist/ to exclude the legacy Monaco cache safely');
      }
    },
    writeBundle() {
      // Preserve public/monaco in the checkout. Only remove its copied,
      // disposable build output so the old AMD sanitizer is not published.
      if (lstatSync(outputRoot).isSymbolicLink()) throw new Error('dist/ must not be a symlink');
      rmSync(resolve(outputRoot, 'monaco'), {recursive: true, force: true});
    },
  };
}

export default defineConfig({
  plugins: [react(), createVegaHMRPlugin(), verifyMonacoSanitizerPlugin(), omitLegacyMonacoPlugin()],

  define: {
    'process.env.VITE_COMMIT_HASH': JSON.stringify(commitHash),
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV),
  },

  base: '/editor/',

  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },

  resolve: {
    alias: [
      // Monaco's ESM domSanitize imports a vendored copy. Resolve that one
      // import to the audited package instead of shipping the old copy.
      {
        find: /^\.\/dompurify\/dompurify\.js$/,
        replacement: resolve(__dirname, 'node_modules/dompurify/dist/purify.es.mjs'),
      },
      {
        find: 'vega-lite/vega-lite-schema.json',
        replacement: resolve(__dirname, 'node_modules/vega-lite/build/vega-lite-schema.json'),
      },
      {find: 'vega/vega-schema.json', replacement: resolve(__dirname, 'node_modules/vega/build/vega-schema.json')},
    ],
    preserveSymlinks: false,
  },

  server: {
    port: 1234,
    open: true,
    fs: {
      allow: ['..', resolve(__dirname, '../..')],
    },
  },

  optimizeDeps: {
    include: [],
    exclude: getVegaPackageNames(),
  },

  publicDir: 'public',

  test: {
    projects: [
      {
        test: {
          include: ['tests/unit/*.test.{ts,tsx}'],
          name: 'unit',
          environment: 'jsdom',
          globals: true,
          setupFiles: ['tests/setup.tsx'],
        },
      },
    ],
  },
});
