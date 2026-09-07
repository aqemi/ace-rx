import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const migrationsPath = path.join(import.meta.dirname, 'migrations');
const migrations = await readD1Migrations(migrationsPath);

const exampleConfig = readFileSync(path.join(import.meta.dirname, 'config.example.json'), 'utf-8');

/**
 * Real uploads to run the image pipeline against. Bindings are JSON, so the
 * files travel as base64; workerd has no filesystem to read them from itself.
 */
const imagesPath = path.join(import.meta.dirname, 'test/fixtures/images');
const images = Object.fromEntries(
	readdirSync(imagesPath)
		.filter((name) => !name.startsWith('.'))
		.map((name) => [name, readFileSync(path.join(imagesPath, name)).toString('base64')]),
);

export default defineConfig({
	plugins: [
		cloudflareTest({
			wrangler: { configPath: './wrangler.jsonc' },
			miniflare: {
				d1Databases: ['DB'],
				r2Buckets: ['BUCKET'],
				bindings: {
					TEST_MIGRATIONS: migrations,
					TEST_IMAGES: images,
					CONFIG: exampleConfig,
				},
			},
		}),
	],
	test: {
		setupFiles: ['./test/apply-migrations.ts'],
		// The per-upload transform line is for `wrangler dev`, not for burying
		// assertion failures under one entry per fixture.
		onConsoleLog: (log) => !log.includes('"image.transform"'),
	},
});
