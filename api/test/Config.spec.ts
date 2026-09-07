import { describe, it, expect } from 'vitest';
import { Config, type AppConfig } from '../src/Config';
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

/**
 * Sections validate on access, not in the constructor, so the getter read is
 * what throws. The section is the first segment of the key path under test;
 * root-level failures surface through any of them.
 */
function read(config: unknown, path = 'chat') {
	const section = path.split('.')[0] as keyof AppConfig;
	return () => new Config(fakeEnv(config))[section];
}

describe('Config', () => {
	it('parses the shipped example config', () => {
		const config = new Config(fakeEnv(VALID));
		expect(config.chat.size).toBe(50);
		expect(config.chat.slowMode.delays).toEqual([0, 1, 2, 5, 30, 60, 120, 480]);
		expect(config.chat.image.allowedExtensions).toContain('webp');
		expect(config.playlist.maxSeconds).toBe(600);
		expect(config.ipintel.freeLimit).toBe(480);
		expect(config.admins).toEqual([{ username: 'admin', password: 'GENERATE_A_FRESH_RANDOM_STRING' }]);
		expect(config.cookie.sameSite).toBe('None');
		expect(config.user.ipv6Prefix).toBe(48);
	});

	it('defers every check to the first read, so constructing a broken config is silent', () => {
		const config = new Config(fakeEnv('{ not json'));

		expect(() => config.chat).toThrow('CONFIG is not valid JSON.');
	});

	it('rejects a sameSite value outside the cookie attribute set', () => {
		expect(read(mutate('cookie.sameSite', 'lax'), 'cookie.sameSite')).toThrow(
			'CONFIG.cookie.sameSite must be one of Strict, Lax, None, got "lax".',
		);
	});

	it('rejects an admin entry missing its password', () => {
		expect(read(mutate('admins', [{ username: 'admin' }]), 'admins')).toThrow(
			'CONFIG.admins[0].password must be a string, got undefined.',
		);
	});

	it.each([
		['chat.size', 'must be a finite number'],
		['chat.log', 'must be a boolean'],
		['chat.slowMode.delays', 'must be an array'],
		['chat.slowMode.maxPerHour', 'must be a finite number'],
		['chat.captcha.secret', 'must be a string'],
		['chat.message.maxLength', 'must be a finite number'],
		['chat.avatar.width', 'must be a finite number'],
		['chat.image.allowedExtensions', 'must be an array'],
		['chat.image.thumbnail.format', 'must be a string'],
		['chat.image.thumbnail.width', 'must be a finite number'],
		['chat.avatar.format', 'must be a string'],
		['chat.image.maxFileSize', 'must be a finite number'],
		['user.secret', 'must be a string'],
		['user.ipv6Prefix', 'must be a finite number'],
		['user.blockTor', 'must be a boolean'],
		['user.blockProxy', 'must be a boolean'],
		['cookie.secret', 'must be a string'],
		['cookie.expires', 'must be a finite number'],
		['cookie.secure', 'must be a boolean'],
		['admins', 'must be an array'],
		['lastfm.apikey', 'must be a string'],
		['ipintel.threshold', 'must be a finite number'],
		['ipintel.expiryDays', 'must be a finite number'],
	])('throws naming the missing key %s', (path, expected) => {
		expect(read(mutate(path), path)).toThrow(`CONFIG.${path} ${expected}, got undefined.`);
	});

	describe('cors', () => {
		it('reads the shipped example straight into itty CorsOptions shape', () => {
			expect(new Config(fakeEnv(VALID)).cors).toEqual({
				credentials: true,
				origin: ['https://localhost:3000'],
				maxAge: 86400,
				allowMethods: ['GET', 'POST'],
				allowHeaders: undefined,
				exposeHeaders: undefined,
			});
		});

		it('leaves every field absent when the section is empty, so itty defaults apply', () => {
			expect(new Config(fakeEnv(mutate('cors', {}))).cors).toEqual({
				credentials: undefined,
				origin: undefined,
				maxAge: undefined,
				allowMethods: undefined,
				allowHeaders: undefined,
				exposeHeaders: undefined,
			});
		});

		it('collapses credentials:false to absent, since itty types it as the literal true', () => {
			expect(new Config(fakeEnv(mutate('cors.credentials', false))).cors.credentials).toBeUndefined();
		});

		it.each([
			['a bare string origin', 'https://example.com', 'https://example.com'],
			['a wildcard boolean origin', true, true],
			['a list of origins', ['https://a.test', 'https://b.test'], ['https://a.test', 'https://b.test']],
		])('accepts %s', (_label, value, expected) => {
			expect(new Config(fakeEnv(mutate('cors.origin', value))).cors.origin).toEqual(expected);
		});

		it.each([
			['a single method string', 'GET', 'GET'],
			['a list of methods', ['GET', 'POST'], ['GET', 'POST']],
		])('accepts %s for allowMethods', (_label, value, expected) => {
			expect(new Config(fakeEnv(mutate('cors.allowMethods', value))).cors.allowMethods).toEqual(expected);
		});

		it('rejects an origin that is neither boolean, string nor string array', () => {
			expect(read(mutate('cors.origin', 42), 'cors.origin')).toThrow(
				'CONFIG.cors.origin must be a string or an array of strings, got number.',
			);
		});

		it('names the offending index inside an origin list', () => {
			expect(read(mutate('cors.origin', ['https://a.test', 7]), 'cors.origin')).toThrow(
				'CONFIG.cors.origin[1] must be a string, got number.',
			);
		});

		it('rejects a non-numeric maxAge', () => {
			expect(read(mutate('cors.maxAge', 'soon'), 'cors.maxAge')).toThrow(
				'CONFIG.cors.maxAge must be a finite number, got string.',
			);
		});
	});

	it('reports the type it actually got', () => {
		expect(read(mutate('chat.size', 'fifty'), 'chat.size')).toThrow('CONFIG.chat.size must be a finite number, got string.');
	});

	it('rejects a number that is not finite', () => {
		// JSON has no NaN literal, so this can only arrive as a string the
		// validator must still refuse.
		expect(read(mutate('chat.image.maxFileSize', 'Infinity'), 'chat.image.maxFileSize')).toThrow(
			'CONFIG.chat.image.maxFileSize must be a finite number, got string.',
		);
	});

	it('names the offending index inside an array', () => {
		expect(read(mutate('chat.slowMode.delays', [0, 'soon']), 'chat.slowMode.delays')).toThrow(
			'CONFIG.chat.slowMode.delays[1] must be a finite number, got string.',
		);
	});

	it('rejects empty delays, which would silently disable the slow-mode wait', () => {
		expect(read(mutate('chat.slowMode.delays', []), 'chat.slowMode.delays')).toThrow('CONFIG.chat.slowMode.delays must not be empty.');
	});

	it('rejects a non-object nested value', () => {
		expect(read(mutate('lastfm', 'nope'), 'lastfm')).toThrow('CONFIG.lastfm must be an object, got string.');
	});

	it('rejects an array where an object is required', () => {
		expect(read(mutate('chat.captcha', []), 'chat.captcha')).toThrow('CONFIG.chat.captcha must be an object, got array.');
	});

	it('rejects an array at the root', () => {
		expect(read([])).toThrow('CONFIG must be an object, got array.');
	});

	it('rejects malformed JSON', () => {
		expect(read('{ not json')).toThrow('CONFIG is not valid JSON.');
	});

	it.each([
		['empty', ''],
		['whitespace only', '   '],
	])('rejects a %s blob with setup guidance', (_label, raw) => {
		expect(read(raw)).toThrow('CONFIG is missing.');
	});
});
