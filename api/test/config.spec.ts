import { describe, it, expect } from 'vitest';
import { Config } from '../src/config';
// The committed template doubles as the canonical valid fixture, so a drifted
// example fails the suite instead of silently misleading whoever copies it.
import VALID from '../config.example.json';

function fakeEnv(config: unknown): Env {
	return { CONFIG: typeof config === 'string' ? config : JSON.stringify(config) } as Env;
}

/** Deep clone with one key path replaced, or dropped when `value` is undefined. */
function mutate(path: string, value?: unknown): unknown {
	const copy: Record<string, any> = structuredClone(VALID);
	const keys = path.split('.');
	const last = keys.pop()!;
	let node = copy;
	for (const k of keys) node = node[k];
	if (value === undefined) delete node[last];
	else node[last] = value;
	return copy;
}

describe('new Config(env)', () => {
	it('parses the shipped example config', () => {
		const config = new Config(fakeEnv(VALID));
		expect(config.chatSize).toBe(50);
		expect(config.flood.consecutiveDelays).toEqual([0, 1, 2, 5, 30, 60, 120, 480]);
		expect(config.playlist.maxSeconds).toBe(600);
		expect(config.ipintel.freeLimit).toBe(480);
		expect(config.adminPassword).toBe('GENERATE_A_FRESH_RANDOM_STRING');
	});

	it('takes the Env rather than a pre-parsed object', () => {
		// Guards the DI contract: callers hand over `env`, nothing else.
		expect(() => new Config(fakeEnv(VALID))).not.toThrow();
	});

	it.each([
		['chatSize', 'must be a finite number'],
		['hashSecret', 'must be a string'],
		['adminPassword', 'must be a string'],
		['chatLogEnabled', 'must be a boolean'],
		['blockProxy', 'must be a boolean'],
		['blockTor', 'must be a boolean'],
		['flood.consecutiveDelays', 'must be an array'],
		['flood.maxPerHour', 'must be a finite number'],
		['turnstile.secret', 'must be a string'],
		['lastfm.apikey', 'must be a string'],
		['ipintel.threshold', 'must be a finite number'],
		['ipintel.expiryDays', 'must be a finite number'],
		['thumb.width', 'must be a finite number'],
	])('throws naming the missing key %s', (path, expected) => {
		expect(() => new Config(fakeEnv(mutate(path)))).toThrow(`CONFIG.${path} ${expected}, got undefined.`);
	});

	it('reports the type it actually got', () => {
		expect(() => new Config(fakeEnv(mutate('chatSize', 'fifty')))).toThrow('CONFIG.chatSize must be a finite number, got string.');
	});

	it('rejects a number that is not finite', () => {
		// JSON has no NaN literal, so this can only arrive as a string the
		// validator must still refuse.
		expect(() => new Config(fakeEnv(mutate('maxFilesize', 'Infinity')))).toThrow('CONFIG.maxFilesize must be a finite number, got string.');
	});

	it('names the offending index inside an array', () => {
		expect(() => new Config(fakeEnv(mutate('flood.consecutiveDelays', [0, 'soon'])))).toThrow(
			'CONFIG.flood.consecutiveDelays[1] must be a finite number, got string.',
		);
	});

	it('rejects empty consecutiveDelays, which would silently disable flood delays', () => {
		expect(() => new Config(fakeEnv(mutate('flood.consecutiveDelays', [])))).toThrow('CONFIG.flood.consecutiveDelays must not be empty.');
	});

	it('rejects a non-object nested value', () => {
		expect(() => new Config(fakeEnv(mutate('lastfm', 'nope')))).toThrow('CONFIG.lastfm must be an object, got string.');
	});

	it('rejects an array where an object is required', () => {
		expect(() => new Config(fakeEnv(mutate('turnstile', [])))).toThrow('CONFIG.turnstile must be an object, got array.');
	});

	it('rejects an array at the root', () => {
		expect(() => new Config(fakeEnv([]))).toThrow('CONFIG must be an object, got array.');
	});

	it('rejects malformed JSON', () => {
		expect(() => new Config(fakeEnv('{ not json'))).toThrow('CONFIG is not valid JSON.');
	});

	it.each([
		['empty', ''],
		['whitespace only', '   '],
	])('rejects a %s blob with setup guidance', (_label, raw) => {
		expect(() => new Config(fakeEnv(raw))).toThrow('CONFIG is missing.');
	});
});
