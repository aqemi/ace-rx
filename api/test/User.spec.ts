import { describe, it, expect } from 'vitest';
import { User } from '../src/User';
import { testConfig, testRequest, IP, ASN } from './helpers';

describe('User', () => {
	describe('id', () => {
		it('derives a stable 16-char id from the same IP', () => {
			const first = new User(testRequest({}, IP), testConfig());
			const second = new User(testRequest({}, IP), testConfig());

			expect(first.id).toHaveLength(16);
			expect(first.id).toBe(second.id);
		});

		it('gives different IPs different ids', () => {
			const one = new User(testRequest({}, IP), testConfig());
			const other = new User(testRequest({}, '198.51.100.1'), testConfig());

			expect(one.id).not.toBe(other.id);
		});

		it('is keyed, so the id is not a bare digest of the IP', () => {
			const one = new User(testRequest({}, IP), testConfig());
			const other = new User(
				testRequest({}, IP),
				testConfig((config) => {
					config.user.secret = 'a-different-key';
				}),
			);

			expect(other.id).not.toBe(one.id);
		});
	});

	describe('ip', () => {
		it('reads the header Cloudflare sets, which a client cannot spoof', () => {
			expect(new User(testRequest({}, IP), testConfig()).ip).toBe(IP);
		});

		it('truncates IPv6 to the configured prefix, so a rotated suffix is one identity', () => {
			// Same /48, different low bits — privacy-extension address rotation.
			const rotated = new User(testRequest({}, '2001:db8:1234:5678::1'), testConfig());
			const sameSubnet = new User(testRequest({}, '2001:db8:1234:abcd::9999'), testConfig());
			const elsewhere = new User(testRequest({}, '2001:db8:9999::1'), testConfig());

			expect(rotated.ip).toBe('2001:db8:1234:0:0:0:0:0');
			expect(rotated.id).toBe(sameSubnet.id);
			expect(rotated.id).not.toBe(elsewhere.id);
		});

		it('honours a prefix that disables truncation', () => {
			const full = new User(
				testRequest({}, '2001:db8:1234:5678::1'),
				testConfig((config) => {
					config.user.ipv6Prefix = 128;
				}),
			);

			expect(full.ip).toBe('2001:db8:1234:5678:0:0:0:1');
		});

		it('leaves a malformed IPv6 literal untouched rather than mangling it', () => {
			expect(new User(testRequest({}, '2001:db8::1::2'), testConfig()).ip).toBe('2001:db8::1::2');
		});
	});

	describe('asn', () => {
		it('reads the network Cloudflare resolved, as a string', () => {
			expect(new User(testRequest({}, IP), testConfig()).asn).toBe(ASN);
		});
	});
});
