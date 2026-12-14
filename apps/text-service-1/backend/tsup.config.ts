import { defineConfig } from 'tsup';
import { swcPlugin } from 'esbuild-plugin-swc';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['cjs'],
  outDir: '../../../dist/apps/text-service-1/backend',
  clean: true,
  sourcemap: true,
  platform: 'node',
  target: 'node22',
  keepNames: true, // NestJS DI requires class names to be preserved
  esbuildPlugins: [
    swcPlugin({
      jsc: {
        parser: { syntax: 'typescript', decorators: true },
        transform: {
          legacyDecorator: true,
          decoratorMetadata: true,
        },
        jsc: {
          target: 'es2022',
          keepClassNames: true,
        },
      },
    }),
  ],
  // node_modules stay external. The libs ship as raw .ts source, so they are bundled.
  // Dockerfile.prod copies the generated Prisma client into node_modules.
  noExternal: [/@annophis\/.*/],
  external: ['@text-service-1/generated-default-client'],
});
