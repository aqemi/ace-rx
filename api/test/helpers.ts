import { Config } from '../src/Config';
import VALID from '../config.example.json';

export const IP = '203.0.113.7';

/** Shaped like a real one: the first 16 hex chars of an HMAC-SHA256 digest. */
export const USER_ID = '9f2c1a7b3e5d8046';

export function fakeEnv(config: unknown = VALID): Env {
	return { CONFIG: typeof config === 'string' ? config : JSON.stringify(config) } as Env;
}

/** A Config over the shipped example, for classes that only need to read it. */
export function testConfig(overrides?: (config: Record<string, any>) => void): Config {
	const copy: Record<string, any> = structuredClone(VALID);
	overrides?.(copy);
	return new Config(fakeEnv(copy));
}

/** Cloudflare's network for the fixture IP. */
export const ASN = '13335';

export function testRequest(init: RequestInit = {}, ip = IP): Request {
	return new Request('https://example.com/api', {
		// Cloudflare resolves this natively on a real request; it is the only
		// source User reads.
		cf: { asn: Number(ASN) },
		...init,
		headers: { 'CF-Connecting-IP': ip, ...(init.headers ?? {}) },
	} as RequestInit);
}
