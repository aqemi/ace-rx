/** The validated shape of the `CONFIG` secret. */
export interface AppConfig {
	chat: {
		slowMode: {
			maxPerMinute: number;
			maxPerHour: number;
			/** How many recent posts to scan when scoring. */
			recentPostsLimit: number;
			/**
			 * Indexed by a weighted score (1 per recent post from the same IP, +2 for
			 * duplicate text, +2 for a duplicate file size), yielding the seconds the
			 * poster must wait. The score is clamped to the last index.
			 */
			delays: number[];
		};
		captcha: {
			enabled: boolean;
			/** Reject posts when siteverify is unreachable, rather than letting them through. */
			failClosed: boolean;
			/** Seconds one pass is trusted; 0 requires a fresh token on every post. */
			sessionTtl: number;
			/** Posts covered by one pass; 0 is unlimited. */
			sessionMaxPosts: number;
			secret: string;
		};
		message: {
			/** Longer text is truncated to this many code points, not rejected. */
			maxLength: number;
		};
		/** Per-message avatars, re-encoded on upload. */
		avatar: { format: string; width: number; height: number };
		image: {
			/**
			 * Prefix the client puts in front of a stored filename. Relative keeps
			 * attachments flowing through the Worker's own route; point it at a public
			 * R2 custom domain to serve them straight off the CDN instead, at which
			 * point that route can go.
			 */
			baseUrl: string;
			maxFileSize: number;
			maxWidth: number;
			maxHeight: number;
			/**
			 * Decoding holds the whole bitmap as RGBA, so width x height x 4 bytes
			 * has to fit an isolate capped at 128 MB alongside the upload itself.
			 * A per-side limit cannot express that: 10000x10000 is 400 MB.
			 */
			maxPixels: number;
			allowedExtensions: string[];
			/** Re-encode JPEG originals so their EXIF (camera, GPS) never ships. */
			stripExif: boolean;
			/** 1-100, applied wherever a JPEG is written. */
			jpegQuality: number;
			thumbnail: {
				width: number;
				height: number;
				/**
				 * Empty inherits the uploaded file's format. Limited to what the wasm
				 * encoder can write.
				 */
				format: '' | 'jpg' | 'jpeg' | 'png' | 'webp';
			};
		};
		/** Messages kept in the live feed; older ones are pruned. */
		size: number;
		/** Persist every message to the log table. */
		log: boolean;
	};
	playlist: {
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
	};
	user: {
		/**
		 * IPv6 addresses are truncated to this prefix length before being used for
		 * identity, logging and bans, so per-device address rotation (privacy
		 * extensions) still maps to one subnet. 48 is a typical end-site allocation;
		 * 128 disables truncation.
		 */
		ipv6Prefix: number;
		/** HMAC key behind the per-day public user-id hashes. */
		secret: string;
		blockTor: boolean;
		/** Reject IPs getipintel scores above `ipintel.threshold`. */
		blockProxy: boolean;
	};
	ipintel: {
		contact: string;
		subdomain: string;
		/** Score at or above which an IP counts as a proxy. */
		threshold: number;
		expiryDays: number;
		freeLimit: number;
	};
	cookie: {
		/** 'None' is required while the SPA is served from another origin, and forces `secure`. */
		sameSite: 'Strict' | 'Lax' | 'None';
		secure: boolean;
		/** Lifetime in seconds. */
		expires: number;
		/** Empty for a host-only cookie; a leading dot shares it across subdomains. */
		domain: string;
		/** HMAC key the session cookie is signed with. */
		secret: string;
	};
	/**
	 * Mirrors itty-router's `CorsOptions`, minus the two members a JSON blob
	 * cannot carry: a `RegExp` origin and the callback form. Every field is
	 * optional — omit one and itty's own default applies.
	 *
	 * Needed only while the SPA is served from another origin; a same-origin
	 * deployment makes the whole section redundant.
	 */
	cors: {
		/**
		 * Typed as the literal `true` by itty, since the header is either sent or
		 * absent. A `false` in the JSON is read as "not enabled" and omitted.
		 */
		credentials?: true;
		/** Credentialed requests reject `true`/`"*"`; list the origins exactly. */
		origin?: boolean | string | string[];
		/** Seconds a browser may cache the preflight result. */
		maxAge?: number;
		allowMethods?: string | string[];
		allowHeaders?: string | string[];
		exposeHeaders?: string | string[];
	};
	admins: { username: string; password: string }[];
	lastfm: { apikey: string; secret: string };
}

export class Config implements AppConfig {
	private cachedRoot: Record<string, unknown> | null = null;

	public constructor(private readonly env: Env) {}

	/**
	 * JSON.parse runs once per instance; the sections still validate on every
	 * access, so a malformed key surfaces when something reads it rather than at
	 * construction.
	 */
	private get root(): Record<string, unknown> {
		if (this.cachedRoot) return this.cachedRoot;

		const raw = this.env.CONFIG;
		if (typeof raw !== 'string' || raw.trim() === '') {
			throw new Error('CONFIG is missing. Copy config.example.json to config.json and run `pnpm config:local`.');
		}

		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new Error('CONFIG is not valid JSON. It must be a single-line JSON object.', { cause });
		}

		this.cachedRoot = this.obj(parsed, 'CONFIG');
		return this.cachedRoot;
	}

	public get chat(): AppConfig['chat'] {
		const p = 'CONFIG.chat';
		const chat = this.obj(this.root.chat, p);
		const slowMode = this.obj(chat.slowMode, `${p}.slowMode`);
		const captcha = this.obj(chat.captcha, `${p}.captcha`);
		const message = this.obj(chat.message, `${p}.message`);
		const avatar = this.obj(chat.avatar, `${p}.avatar`);
		const image = this.obj(chat.image, `${p}.image`);
		const thumbnail = this.obj(image.thumbnail, `${p}.image.thumbnail`);

		return {
			slowMode: {
				maxPerMinute: this.num(slowMode.maxPerMinute, `${p}.slowMode.maxPerMinute`),
				maxPerHour: this.num(slowMode.maxPerHour, `${p}.slowMode.maxPerHour`),
				recentPostsLimit: this.num(slowMode.recentPostsLimit, `${p}.slowMode.recentPostsLimit`),
				delays: this.numArray(slowMode.delays, `${p}.slowMode.delays`),
			},
			captcha: {
				enabled: this.bool(captcha.enabled, `${p}.captcha.enabled`),
				failClosed: this.bool(captcha.failClosed, `${p}.captcha.failClosed`),
				sessionTtl: this.num(captcha.sessionTtl, `${p}.captcha.sessionTtl`),
				sessionMaxPosts: this.num(captcha.sessionMaxPosts, `${p}.captcha.sessionMaxPosts`),
				secret: this.str(captcha.secret, `${p}.captcha.secret`),
			},
			message: {
				maxLength: this.num(message.maxLength, `${p}.message.maxLength`),
			},
			avatar: {
				format: this.str(avatar.format, `${p}.avatar.format`),
				width: this.num(avatar.width, `${p}.avatar.width`),
				height: this.num(avatar.height, `${p}.avatar.height`),
			},
			image: {
				baseUrl: this.str(image.baseUrl, `${p}.image.baseUrl`),
				maxFileSize: this.num(image.maxFileSize, `${p}.image.maxFileSize`),
				maxWidth: this.num(image.maxWidth, `${p}.image.maxWidth`),
				maxHeight: this.num(image.maxHeight, `${p}.image.maxHeight`),
				maxPixels: this.num(image.maxPixels, `${p}.image.maxPixels`),
				allowedExtensions: this.strArray(image.allowedExtensions, `${p}.image.allowedExtensions`),
				stripExif: this.bool(image.stripExif, `${p}.image.stripExif`),
				jpegQuality: this.num(image.jpegQuality, `${p}.image.jpegQuality`),
				thumbnail: {
					width: this.num(thumbnail.width, `${p}.image.thumbnail.width`),
					height: this.num(thumbnail.height, `${p}.image.thumbnail.height`),
					format: this.oneOf(thumbnail.format, `${p}.image.thumbnail.format`, ['', 'jpg', 'jpeg', 'png', 'webp']),
				},
			},
			size: this.num(chat.size, `${p}.size`),
			log: this.bool(chat.log, `${p}.log`),
		};
	}

	public get playlist(): AppConfig['playlist'] {
		const p = 'CONFIG.playlist';
		const playlist = this.obj(this.root.playlist, p);

		return {
			size: this.num(playlist.size, `${p}.size`),
			userLimit: this.num(playlist.userLimit, `${p}.userLimit`),
			holdDefaultHours: this.num(playlist.holdDefaultHours, `${p}.holdDefaultHours`),
			holdBonusMinutes: this.num(playlist.holdBonusMinutes, `${p}.holdBonusMinutes`),
			minSeconds: this.num(playlist.minSeconds, `${p}.minSeconds`),
			maxSeconds: this.num(playlist.maxSeconds, `${p}.maxSeconds`),
		};
	}

	public get user(): AppConfig['user'] {
		const p = 'CONFIG.user';
		const user = this.obj(this.root.user, p);

		return {
			ipv6Prefix: this.num(user.ipv6Prefix, `${p}.ipv6Prefix`),
			secret: this.str(user.secret, `${p}.secret`),
			blockTor: this.bool(user.blockTor, `${p}.blockTor`),
			blockProxy: this.bool(user.blockProxy, `${p}.blockProxy`),
		};
	}

	public get ipintel(): AppConfig['ipintel'] {
		const p = 'CONFIG.ipintel';
		const ipintel = this.obj(this.root.ipintel, p);

		return {
			contact: this.str(ipintel.contact, `${p}.contact`),
			subdomain: this.str(ipintel.subdomain, `${p}.subdomain`),
			threshold: this.num(ipintel.threshold, `${p}.threshold`),
			expiryDays: this.num(ipintel.expiryDays, `${p}.expiryDays`),
			freeLimit: this.num(ipintel.freeLimit, `${p}.freeLimit`),
		};
	}

	public get cookie(): AppConfig['cookie'] {
		const p = 'CONFIG.cookie';
		const cookie = this.obj(this.root.cookie, p);

		return {
			sameSite: this.oneOf(cookie.sameSite, `${p}.sameSite`, ['Strict', 'Lax', 'None']),
			secure: this.bool(cookie.secure, `${p}.secure`),
			expires: this.num(cookie.expires, `${p}.expires`),
			domain: this.str(cookie.domain, `${p}.domain`),
			secret: this.str(cookie.secret, `${p}.secret`),
		};
	}

	public get cors(): AppConfig['cors'] {
		const p = 'CONFIG.cors';
		const cors = this.obj(this.root.cors, p);

		return {
			// itty types this as the literal `true`, so false collapses to absent.
			credentials: this.optional(cors.credentials, `${p}.credentials`, this.bool) === true ? true : undefined,
			origin: this.optional(cors.origin, `${p}.origin`, this.corsOrigin),
			maxAge: this.optional(cors.maxAge, `${p}.maxAge`, this.num),
			allowMethods: this.optional(cors.allowMethods, `${p}.allowMethods`, this.strOrArray),
			allowHeaders: this.optional(cors.allowHeaders, `${p}.allowHeaders`, this.strOrArray),
			exposeHeaders: this.optional(cors.exposeHeaders, `${p}.exposeHeaders`, this.strOrArray),
		};
	}

	public get admins(): AppConfig['admins'] {
		const p = 'CONFIG.admins';
		const admins = this.root.admins;

		if (!Array.isArray(admins)) {
			throw new Error(`${p} must be an array, got ${this.describe(admins)}.`);
		}
		if (admins.length === 0) {
			throw new Error(`${p} must not be empty.`);
		}

		return admins.map((item, i) => {
			const admin = this.obj(item, `${p}[${i}]`);
			return {
				username: this.str(admin.username, `${p}[${i}].username`),
				password: this.str(admin.password, `${p}[${i}].password`),
			};
		});
	}

	public get lastfm(): AppConfig['lastfm'] {
		const p = 'CONFIG.lastfm';
		const lastfm = this.obj(this.root.lastfm, p);

		return {
			apikey: this.str(lastfm.apikey, `${p}.apikey`),
			secret: this.str(lastfm.secret, `${p}.secret`),
		};
	}

	private obj(value: unknown, path: string): Record<string, unknown> {
		if (typeof value !== 'object' || value === null || Array.isArray(value)) {
			throw new Error(`${path} must be an object, got ${this.describe(value)}.`);
		}
		return value as Record<string, unknown>;
	}

	private str(value: unknown, path: string): string {
		if (typeof value !== 'string') {
			throw new Error(`${path} must be a string, got ${this.describe(value)}.`);
		}
		return value;
	}

	private num(value: unknown, path: string): number {
		if (typeof value !== 'number' || !Number.isFinite(value)) {
			throw new Error(`${path} must be a finite number, got ${this.describe(value)}.`);
		}
		return value;
	}

	private bool(value: unknown, path: string): boolean {
		if (typeof value !== 'boolean') {
			throw new Error(`${path} must be a boolean, got ${this.describe(value)}.`);
		}
		return value;
	}

	private strArray(value: unknown, path: string): string[] {
		if (!Array.isArray(value)) {
			throw new Error(`${path} must be an array, got ${this.describe(value)}.`);
		}
		return value.map((item, i) => this.str(item, `${path}[${i}]`));
	}

	private numArray(value: unknown, path: string): number[] {
		if (!Array.isArray(value)) {
			throw new Error(`${path} must be an array, got ${this.describe(value)}.`);
		}
		if (value.length === 0) {
			throw new Error(`${path} must not be empty.`);
		}
		return value.map((item, i) => this.num(item, `${path}[${i}]`));
	}

	private oneOf<T extends string>(value: unknown, path: string, allowed: readonly T[]): T {
		const str = this.str(value, path);
		if (!allowed.includes(str as T)) {
			throw new Error(`${path} must be one of ${allowed.join(', ')}, got ${JSON.stringify(str)}.`);
		}
		return str as T;
	}

	/** Absent stays absent; anything present still has to be the right type. */
	private optional<T>(value: unknown, path: string, parse: (value: unknown, path: string) => T): T | undefined {
		return value === undefined ? undefined : parse.call(this, value, path);
	}

	private strOrArray(value: unknown, path: string): string | string[] {
		if (typeof value === 'string') {
			return value;
		}
		if (Array.isArray(value)) {
			return value.map((item, i) => this.str(item, `${path}[${i}]`));
		}
		throw new Error(`${path} must be a string or an array of strings, got ${this.describe(value)}.`);
	}

	private corsOrigin(value: unknown, path: string): boolean | string | string[] {
		if (typeof value === 'boolean') {
			return value;
		}
		return this.strOrArray(value, path);
	}

	private describe(value: unknown): string {
		if (value === undefined) return 'undefined';
		if (value === null) return 'null';
		return Array.isArray(value) ? 'array' : typeof value;
	}
}
