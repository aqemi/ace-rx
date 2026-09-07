import { createHmac } from 'node:crypto';
import type { Config } from './Config';

/**
 * The caller's identity, derived entirely from the request — there is no
 * account system.
 */
export class User {
	public readonly ip: string;

	private cachedId: string | null = null;

	public constructor(private readonly request: Request, private readonly config: Config) {
		this.ip = this.clientIp(request);
	}

	public get asn(): string {
		const { asn } = this.request.cf ?? {};
		return asn === undefined ? '' : String(asn);
	}

	/**
	 * Public pseudonym the UI groups messages and ignore-lists by. Keyed rather
	 * than a plain hash: IPv4 is 2^32 addresses, so an unkeyed digest of an IP is
	 * reversible by enumeration. Day-salted, so it cannot be correlated across
	 * days.
	 */
	public get id(): string {
		this.cachedId ??= createHmac('sha256', this.config.user.secret)
			.update(this.ip + this.dayOfYear())
			.digest('hex')
			.slice(0, 16);

		return this.cachedId;
	}

	/** Days elapsed this year, 0-based. */
	private dayOfYear(now = new Date()): string {
		const start = Date.UTC(now.getUTCFullYear(), 0, 1);
		const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
		return String(Math.floor((today - start) / 86_400_000));
	}

	private clientIp(request: Request): string {
		request.cf
		const ip = request.headers.get('CF-Connecting-IP') ?? '';
		return ip.includes(':') ? this.truncateIpv6(ip) : ip;
	}

	/**
	 * Zero every bit past `prefix`, so a device rotating addresses within its
	 * allocation (IPv6 privacy extensions) keeps one identity.
	 */
	private truncateIpv6(ip: string): string {
		const groups = this.expandIpv6(ip);
		if (!groups) return ip;

		const bits = Math.max(0, Math.min(128, this.config.user.ipv6Prefix));
		return groups
			.map((group, i) => {
				const keep = Math.max(0, Math.min(16, bits - i * 16));
				// Mask off the low (16 - keep) bits of this group.
				return group & (0xffff << (16 - keep)) & 0xffff;
			})
			.map((group) => group.toString(16))
			.join(':');
	}

	/** Expand an IPv6 literal (including `::`) into its eight 16-bit groups. */
	private expandIpv6(ip: string): number[] | null {
		const [head, tail, ...rest] = ip.split('::');
		if (rest.length > 0) return null;

		const parse = (part: string) => (part === '' ? [] : part.split(':').map((h) => parseInt(h, 16)));
		const left = parse(head);
		const right = tail === undefined ? [] : parse(tail);

		const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill(0), ...right];

		return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
	}
}
