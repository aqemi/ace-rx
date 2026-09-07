// Serialises the whole of config.json into the single CONFIG secret, either by
// writing a local .dev.vars (--dev-vars) or uploading to Cloudflare (default).
//
// The entire config travels as one JSON value, not one secret per key: it is a
// single unit that is authored, reviewed and rotated together, and Config's
// constructor validates it in one pass.
//
// config.json is NOT read by the Worker. Editing it alone changes nothing —
// re-run the relevant command after every edit.
import { readFileSync, writeFileSync } from 'fs';
import { execFileSync } from 'child_process';

const SOURCE = 'config.json';

function fail(message) {
	console.error(message);
	process.exit(1);
}

let raw;
try {
	raw = readFileSync(SOURCE, 'utf-8');
} catch {
	fail(`${SOURCE} not found. Copy config.example.json to ${SOURCE} and fill it in.`);
}

// Parse to fail fast on malformed JSON, then re-serialise compactly: the value
// travels as one string and .dev.vars cannot carry newlines.
let parsed;
try {
	parsed = JSON.parse(raw);
} catch (err) {
	fail(`${SOURCE} is not valid JSON: ${err.message}`);
}

function keyPaths(node, prefix = '') {
	if (node === null || typeof node !== 'object' || Array.isArray(node)) {
		return [prefix];
	}
	return Object.entries(node).flatMap(([key, child]) => keyPaths(child, prefix ? `${prefix}.${key}` : key));
}

const expected = keyPaths(JSON.parse(readFileSync('config.example.json', 'utf-8')));
const actual = new Set(keyPaths(parsed));

const missing = expected.filter((path) => !actual.has(path));
const unknown = [...actual].filter((path) => !expected.includes(path));

if (missing.length > 0 || unknown.length > 0) {
	const lines = [`${SOURCE} does not match config.example.json:`];
	missing.forEach((path) => lines.push(`  missing: ${path}`));
	unknown.forEach((path) => lines.push(`  unknown: ${path}`));
	fail(lines.join('\n'));
}

const value = JSON.stringify(parsed);

if (value.length > 5 * 1024) {
	// Per-variable ceiling; overflow surfaces as Cloudflare error 10054.
	fail(`CONFIG is ${value.length} bytes, over the 5KB per-secret limit.`);
}

if (process.argv.includes('--dev-vars')) {
	// .dev.vars is dotenv-style, one KEY=value per line. Single quotes: dotenv
	// strips the surrounding pair but only unescapes \n and \r (never \'), so the
	// JSON payload must be embedded raw rather than escaped.
	if (value.includes("'")) {
		fail(`${SOURCE} contains a single quote, which is not representable in .dev.vars.`);
	}
	writeFileSync('.dev.vars', `CONFIG='${value}'\n`);
	console.log(`Wrote .dev.vars (CONFIG, ${value.length} bytes)`);
} else {
	// Piped on stdin so the secret never lands in a temp file or the process list.
	execFileSync('wrangler', ['secret', 'put', 'CONFIG'], { input: value, stdio: ['pipe', 'inherit', 'inherit'], shell: true });
}
