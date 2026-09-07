import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const migrationsPath = path.join(import.meta.dirname, 'migrations');
const migrations = await readD1Migrations(migrationsPath);

const exampleConfig = readFileSync(path.join(import.meta.dirname, 'config.example.json'), 'utf-8');

export default defineConfig({
	plugins: [
		cloudflareTest({
			wrangler: { configPath: './wrangler.jsonc' },
			miniflare: {
				d1Databases: ['DB'],
				bindings: {
					TEST_MIGRATIONS: migrations,
					CONFIG: exampleConfig,
				},
			},
		}),
	],
	test: {
		setupFiles: ['./test/apply-migrations.ts'],
	},
});
