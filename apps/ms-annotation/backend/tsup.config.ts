import { defineConfig } from 'tsup';
import { swcPlugin } from 'esbuild-plugin-swc';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['cjs'],
  outDir: '../../../dist/apps/ms-annotation/backend',
  clean: true,
  sourcemap: true,
  platform: 'node',
  target: 'node22',
  keepNames: true, // NestJS DI needs class names
  tsconfig: 'tsconfig.app.json',
  esbuildPlugins: [
    swcPlugin({
      jsc: {
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
        target: 'es2022',
        keepClassNames: true,
      },
    }),
  ],
  // npm packages stay external (node_modules); workspace code (libs, generated client) is bundled.
  noExternal: [/^@annophis\//, /^@ms-annotation\//],
});
