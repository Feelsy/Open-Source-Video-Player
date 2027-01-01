import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { transform as esbuildTransform } from 'esbuild';
import fs from 'fs';
import path from 'path';
import { defineConfig, Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

interface AstNode {
  type: string;
  start?: number;
  end?: number;
  value?: unknown;
  source?: AstNode | null;
  key?: AstNode | null;
  computed?: boolean;
  body?: AstNode[] | AstNode;
  [k: string]: unknown;
}

function collectSafeStringLiterals(
  node: unknown,
  parent: AstNode | null,
  out: Array<{ start: number; end: number; value: string }>
): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectSafeStringLiterals(item, parent, out);
    }
    return;
  }

  const ast = node as AstNode;
  if (
    ast.type === 'Literal' &&
    typeof ast.value === 'string' &&
    typeof ast.start === 'number' &&
    typeof ast.end === 'number'
  ) {
    const val = ast.value;
    if (
      val.length >= 4 &&
      val.length <= 160 &&
      val !== 'use strict' &&
      !val.includes('/assets/') &&
      !val.includes('registerSW')
    ) {
      const isModuleSource =
        parent &&
        (parent.type === 'ImportDeclaration' ||
          parent.type === 'ExportNamedDeclaration' ||
          parent.type === 'ExportAllDeclaration' ||
          parent.type === 'ImportExpression') &&
        parent.source === ast;
      const isUncomputedKey =
        parent &&
        (parent.type === 'Property' ||
          parent.type === 'MethodDefinition' ||
          parent.type === 'PropertyDefinition') &&
        parent.key === ast &&
        !parent.computed;
      const isImportAttr = parent && parent.type === 'ImportAttribute';

      const isDirective = Boolean(parent && parent.type === 'ExpressionStatement' && parent.directive);
      const isModuleSpecifier =
        parent &&
        (parent.type === 'ImportSpecifier' || parent.type === 'ExportSpecifier');

      if (!isModuleSource && !isUncomputedKey && !isImportAttr && !isDirective && !isModuleSpecifier) {
        out.push({ start: ast.start, end: ast.end, value: val });
      }
    }
    return;
  }

  for (const [key, child] of Object.entries(ast)) {
    if (key === 'start' || key === 'end' || key === 'type') continue;
    if (child && typeof child === 'object') {
      collectSafeStringLiterals(child, ast, out);
    }
  }
}

function veloxSourceProtectionPlugin(): Plugin {
  return {
    name: 'velox-source-protection',
    apply: 'build',
    async renderChunk(code, chunk) {
      if (
        chunk.name.startsWith('vendor') ||
        chunk.fileName.includes('workbox') ||
        chunk.fileName.includes('sw')
      ) {
        return null;
      }

      const ast = this.parse(code) as unknown as AstNode;
      const bodyNodes = Array.isArray(ast.body) ? ast.body : [];
      let lastImportEnd = 0;
      for (const stmt of bodyNodes) {
        if (stmt.type === 'ImportDeclaration' && typeof stmt.end === 'number') {
          lastImportEnd = Math.max(lastImportEnd, stmt.end);
        }
      }

      const hits: Array<{ start: number; end: number; value: string }> = [];
      collectSafeStringLiterals(ast, null, hits);

      const safeHits = hits.filter((hit) => hit.start >= lastImportEnd);
      const isTinyVirtualHelper = !chunk.isEntry && chunk.facadeModuleId === null && safeHits.length < 5;

      let protectedCode = code;
      if (safeHits.length > 0 && !isTinyVirtualHelper) {
        const uniqueMap = new Map<string, number>();
        const encodedTable: string[] = [];
        for (const hit of safeHits) {
          if (!uniqueMap.has(hit.value)) {
            uniqueMap.set(hit.value, encodedTable.length);
            encodedTable.push(Buffer.from(hit.value, 'utf8').toString('base64'));
          }
        }

        const tblFnId = '_0x7a3f';
        const fnId = '_0x4d9c';
        const cacheId = '_0x2c1e';
        const tdId = '_0xtd';
        const helper =
          `\nvar ${cacheId},${tdId};` +
          `function ${tblFnId}(){return ${JSON.stringify(encodedTable)};}` +
          `function ${fnId}(i){` +
          `if(!${cacheId})${cacheId}=new Map();` +
          `if(!${tdId})${tdId}=new TextDecoder();` +
          `var v=${cacheId}.get(i);` +
          `if(v!==undefined)return v;` +
          `var t=${tblFnId}();` +
          `var b=atob(t[i]);` +
          `var u=new Uint8Array(b.length);` +
          `for(var j=0;j<b.length;j++)u[j]=b.charCodeAt(j);` +
          `v=${tdId}.decode(u);` +
          `${cacheId}.set(i,v);` +
          `return v;}\n`;

        const sortedDesc = [...safeHits].sort((a, b) => b.start - a.start);
        for (const hit of sortedDesc) {
          const idx = uniqueMap.get(hit.value)!;
          protectedCode =
            protectedCode.slice(0, hit.start) +
            `${fnId}(${idx})` +
            protectedCode.slice(hit.end);
        }

        protectedCode =
          protectedCode.slice(0, lastImportEnd) +
          helper +
          protectedCode.slice(lastImportEnd);
      }

      const minified = await esbuildTransform(protectedCode, {
        minify: true,
        minifyWhitespace: true,
        minifyIdentifiers: true,
        minifySyntax: true,
        drop: ['console', 'debugger'],
        legalComments: 'none',
        target: 'es2022',
        format: 'esm',
      });

      return {
        code: minified.code,
        map: null,
      };
    },
  };
}

function pwaDevHmrSafeRegisterPlugin(): Plugin {
  const safeDevSwScript = `<script id="vite-plugin-pwa:register-dev-sw" type="module">
if ('serviceWorker' in navigator) {
  const register = () => {
    navigator.serviceWorker.register('/dev-sw.js?dev-sw', { scope: '/', type: 'module' }).catch(() => {});
  };
  if (document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}
</script>`;

  return {
    name: 'velox-pwa-dev-hmr-safe-register',
    apply: 'serve',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html.replace(
          /<script id="vite-plugin-pwa:register-dev-sw"[\s\S]*?<\/script>/,
          safeDevSwScript
        );
      },
    },
    transform(_code, id) {
      if (id.includes('pwa-entry-point-loaded')) {
        return {
          code: `function registerDevSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/dev-sw.js?dev-sw', { scope: '/', type: 'module' }).catch(() => {});
  }
}
export default registerDevSW;`,
          map: null,
        };
      }
      return null;
    },
  };
}

export default defineConfig(() => {
  return {
    define: {
      __VELOX_APP_VERSION__: JSON.stringify(process.env.npm_package_version || '1.0.0'),
    },
    plugins: [
      react(),
      tailwindcss(),
      veloxSourceProtectionPlugin(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: [],
        includeManifestIcons: false,
        manifest: {
          id: '/',
          name: 'Velox Speed Controller',
          short_name: 'Velox',
          description:
            'Mobile-first ultra-speed video & pitch controller up to 20x with cross-browser overlay injection and smooth audio pitch correction.',
          theme_color: '#07080D',
          background_color: '#07080D',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      pwaDevHmrSafeRegisterPlugin(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    build: {
      sourcemap: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          entryFileNames: 'assets/v-[hash].js',
          chunkFileNames: 'assets/c-[hash].js',
          assetFileNames: 'assets/a-[hash].[ext]',
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('firebase')) return 'vendor-firebase';
              if (id.includes('hls.js')) return 'vendor-hls';
              if (id.includes('react') || id.includes('lucide-react') || id.includes('zod')) {
                return 'vendor-core';
              }
              return 'vendor-deps';
            }
            return undefined;
          },
        },
      },
    },
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
