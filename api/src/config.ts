/**
 * Runtime configuration, ported from the PHP `config.php` array.
 *
 * The whole config travels as one encrypted `CONFIG` secret rather than being
 * split across code, `vars` and secrets — same single-source-of-truth shape the
 * PHP side had, where every class read settings off one object. Author it in
 * `config.json` (gitignored) and ship it with `pnpm config:dev-vars` or
 * `pnpm config:push`; see scripts/push-config.mjs.
 *
 * `wrangler types` can only see `CONFIG: string`, so the shape is validated here
 * and nowhere else. Every failure names the offending key path: a typo must blow
 * up at the edge of the system rather than surface as `undefined` inside a ban
 * check or an HMAC.
 */

interface Flood {
	maxPerMinute: number;
	maxPerHour: number;
	/** How many recent posts to scan when scoring. */
	recentPostsLimit: number;
	/**
	 * Indexed by a weighted score (1 per recent post from the same IP, +2 for
	 * duplicate text, +2 for a duplicate file size), yielding the seconds the
	 * poster must wait. The score is clamped to the last index.
	 */
	consecutiveDelays: number[];
}

interface PlaylistLimits {
	size: number;
	/** Max simultaneous tracks per user. */
	userLimit: number;
	/** Base time a track is held before expiry, in hours. */
	holdDefaultHours: number;
	/** Extra hold minutes granted per point of score. */
	holdBonusMinutes: number;
	/** Shortest accepted track, as an audio duration in seconds. */
	minSeconds: number;
	/** Longest accepted track, as an audio duration in seconds. */
	maxSeconds: number;
}

interface Dimensions {
	width: number;
	height: number;
}

interface Ipintel {
	contact: string;
	subdomain: string;
	/** Score at or above which an IP counts as a proxy. */
	threshold: number;
	expiryDays: number;
	freeLimit: number;
}

interface Turnstile {
	enabled: boolean;
	/** Reject posts when siteverify is unreachable, rather than letting them through. */
	failClosed: boolean;
	/** Seconds one pass is trusted; 0 requires a fresh token on every post. */
	sessionTtl: number;
	/** Posts covered by one pass; 0 is unlimited. */
	sessionMaxPosts: number;
	secret: string;
}

interface Lastfm {
	apikey: string;
	secret: string;
}

export class Config {
	/** Messages kept in the live chat feed; older ones are pruned. */
	readonly chatSize: number;
	readonly flood: Flood;
	readonly playlist: PlaylistLimits;
	/** Target box for generated post thumbnails. */
	readonly thumb: Dimensions;
	/** Target box for per-message avatars; always re-encoded to JPEG. */
	readonly avatar: Dimensions;
	/** 10MB by default, well under the 100MB Workers request body limit. */
	readonly maxFilesize: number;
	readonly maxWidth: number;
	readonly maxHeight: number;
	/**
	 * IPv6 addresses are truncated to this prefix length before being used for
	 * identity, logging and bans, so per-device address rotation (privacy
	 * extensions) still maps to one subnet. 48 is a typical end-site allocation;
	 * 128 disables truncation.
	 */
	readonly ipv6Prefix: number;
	readonly ipintel: Ipintel;
	/** Persist every chat message to the log table. */
	readonly chatLogEnabled: boolean;
	/** Domain for the session cookie; a leading dot shares it across subdomains. */
	readonly sessionDomain: string;
	/**
	 * Reject posts from IPs that getipintel scores as a proxy.
	 */
	readonly blockProxy: boolean;
	/**
	 * Reject posts arriving over Tor.
	 */
	readonly blockTor: boolean;
	readonly turnstile: Turnstile;
	/** HMAC key behind the per-day public user-id hashes (PHP get_ip_hash). */
	readonly hashSecret: string;
	/** Basic Auth password for the admin panel. */
	readonly adminPassword: string;
	readonly lastfm: Lastfm;

	/**
	 * Parses and validates the `CONFIG` secret off the Worker `Env`.
	 *
	 * Construct once per request in the fetch handler and pass the instance to
	 * whatever needs it — nothing reaches for a global. The PHP equivalent was
	 * `Config::getInstance()`, a singleton every class pulled from itself; this
	 * inverts that.
	 */
	constructor(env: Env) {
		const p = 'CONFIG';
		const root = Config.parse(env.CONFIG, p);
		this.chatSize = Config.num(root.chatSize, `${p}.chatSize`);

		const flood = Config.obj(root.flood, `${p}.flood`);
		this.flood = {
			maxPerMinute: Config.num(flood.maxPerMinute, `${p}.flood.maxPerMinute`),
			maxPerHour: Config.num(flood.maxPerHour, `${p}.flood.maxPerHour`),
			recentPostsLimit: Config.num(flood.recentPostsLimit, `${p}.flood.recentPostsLimit`),
			consecutiveDelays: Config.numArray(flood.consecutiveDelays, `${p}.flood.consecutiveDelays`),
		};

		const playlist = Config.obj(root.playlist, `${p}.playlist`);
		this.playlist = {
			size: Config.num(playlist.size, `${p}.playlist.size`),
			userLimit: Config.num(playlist.userLimit, `${p}.playlist.userLimit`),
			holdDefaultHours: Config.num(playlist.holdDefaultHours, `${p}.playlist.holdDefaultHours`),
			holdBonusMinutes: Config.num(playlist.holdBonusMinutes, `${p}.playlist.holdBonusMinutes`),
			minSeconds: Config.num(playlist.minSeconds, `${p}.playlist.minSeconds`),
			maxSeconds: Config.num(playlist.maxSeconds, `${p}.playlist.maxSeconds`),
		};

		this.thumb = Config.dimensions(root.thumb, `${p}.thumb`);
		this.avatar = Config.dimensions(root.avatar, `${p}.avatar`);
		this.maxFilesize = Config.num(root.maxFilesize, `${p}.maxFilesize`);
		this.maxWidth = Config.num(root.maxWidth, `${p}.maxWidth`);
		this.maxHeight = Config.num(root.maxHeight, `${p}.maxHeight`);
		this.ipv6Prefix = Config.num(root.ipv6Prefix, `${p}.ipv6Prefix`);


		const ipintel = Config.obj(root.ipintel, `${p}.ipintel`);
		this.ipintel = {
			contact: Config.str(ipintel.contact, `${p}.ipintel.contact`),
			subdomain: Config.str(ipintel.subdomain, `${p}.ipintel.subdomain`),
			threshold: Config.num(ipintel.threshold, `${p}.ipintel.threshold`),
			expiryDays: Config.num(ipintel.expiryDays, `${p}.ipintel.expiryDays`),
			freeLimit: Config.num(ipintel.freeLimit, `${p}.ipintel.freeLimit`),
		};

		this.chatLogEnabled = Config.bool(root.chatLogEnabled, `${p}.chatLogEnabled`);
		this.sessionDomain = Config.str(root.sessionDomain, `${p}.sessionDomain`);
		this.blockProxy = Config.bool(root.blockProxy, `${p}.blockProxy`);
		this.blockTor = Config.bool(root.blockTor, `${p}.blockTor`);

		const turnstile = Config.obj(root.turnstile, `${p}.turnstile`);
		this.turnstile = {
			enabled: Config.bool(turnstile.enabled, `${p}.turnstile.enabled`),
			failClosed: Config.bool(turnstile.failClosed, `${p}.turnstile.failClosed`),
			sessionTtl: Config.num(turnstile.sessionTtl, `${p}.turnstile.sessionTtl`),
			sessionMaxPosts: Config.num(turnstile.sessionMaxPosts, `${p}.turnstile.sessionMaxPosts`),
			secret: Config.str(turnstile.secret, `${p}.turnstile.secret`),
		};

		this.hashSecret = Config.str(root.hashSecret, `${p}.hashSecret`);
		this.adminPassword = Config.str(root.adminPassword, `${p}.adminPassword`);

		const lastfm = Config.obj(root.lastfm, `${p}.lastfm`);
		this.lastfm = {
			apikey: Config.str(lastfm.apikey, `${p}.lastfm.apikey`),
			secret: Config.str(lastfm.secret, `${p}.lastfm.secret`),
		};
	}

	private static parse(raw: unknown, path: string): Record<string, unknown> {
		if (typeof raw !== 'string' || raw.trim() === '') {
			throw new Error(`${path} is missing. Copy config.example.json to config.json and run \`pnpm config:dev\`.`);
		}

		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new Error(`${path} is not valid JSON. It must be a single-line JSON object.`, { cause });
		}

		return Config.obj(parsed, path);
	}

	private static obj(value: unknown, path: string): Record<string, unknown> {
		if (typeof value !== 'object' || value === null || Array.isArray(value)) {
			throw new Error(`${path} must be an object, got ${Config.describe(value)}.`);
		}
		return value as Record<string, unknown>;
	}

	private static str(value: unknown, path: string): string {
		if (typeof value !== 'string') {
			throw new Error(`${path} must be a string, got ${Config.describe(value)}.`);
		}
		return value;
	}

	private static num(value: unknown, path: string): number {
		if (typeof value !== 'number' || !Number.isFinite(value)) {
			throw new Error(`${path} must be a finite number, got ${Config.describe(value)}.`);
		}
		return value;
	}

	private static bool(value: unknown, path: string): boolean {
		if (typeof value !== 'boolean') {
			throw new Error(`${path} must be a boolean, got ${Config.describe(value)}.`);
		}
		return value;
	}

	private static numArray(value: unknown, path: string): number[] {
		if (!Array.isArray(value)) {
			throw new Error(`${path} must be an array, got ${Config.describe(value)}.`);
		}
		if (value.length === 0) {
			// checkFlood() indexes this by a clamped score; an empty array yields
			// undefined and silently disables flood delays.
			throw new Error(`${path} must not be empty.`);
		}
		return value.map((item, i) => Config.num(item, `${path}[${i}]`));
	}

	private static dimensions(value: unknown, path: string): Dimensions {
		const o = Config.obj(value, path);
		return { width: Config.num(o.width, `${path}.width`), height: Config.num(o.height, `${path}.height`) };
	}

	private static describe(value: unknown): string {
		if (value === undefined) return 'undefined';
		if (value === null) return 'null';
		return Array.isArray(value) ? 'array' : typeof value;
	}
}
