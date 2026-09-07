import { PhotonImage, SamplingFilter, resize } from '@cf-wasm/photon/workerd';
import type { Config } from '../Config';

/** Everything the header reader can name, whether or not we can process it. */
export type ImageFormat = 'jpeg' | 'png' | 'gif' | 'bmp' | 'webp';

/**
 * What photon can write back out. It decodes far more than it encodes, so GIF
 * and BMP are recognised and turned away rather than thumbnailed into some
 * other format — they are the case for the Cloudflare Images fallback later.
 */
type EncodableFormat = 'jpeg' | 'png' | 'webp';

/** Stored file extension per format, matching the legacy API's naming. */
const EXTENSIONS: Record<ImageFormat, string> = {
	jpeg: 'jpg',
	png: 'png',
	gif: 'gif',
	bmp: 'bmp',
	webp: 'webp',
};

interface ImageHeader {
	format: ImageFormat;
	width: number;
	height: number;
}

export interface TransformedImage {
	extension: string;
	bytes: Uint8Array;
	width: number;
	height: number;
	thumbnail: {
		extension: string;
		bytes: Uint8Array;
		width: number;
		height: number;
	};
	/** filedata stored in `filedata`, e.g. '1920x1080 340.00 kB'. */
	filedata: string;
}

/** Anything the uploader can fix; the message is shown to them verbatim. */
export class InvalidImageError extends Error {
	public constructor(message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = 'InvalidImageError';
	}
}

/**
 * Validates an upload and produces the two files the chat stores: the original
 * and its thumbnail. Nothing here writes anywhere — naming and storage belong to
 * the caller.
 */
export class ImageTransformer {
	public constructor(private readonly config: Config) {}

	public async transform(file: Blob): Promise<TransformedImage> {
		const limits = this.config.chat.image;

		if (file.size === 0) {
			throw new InvalidImageError('File is empty.');
		}
		if (file.size > limits.maxFileSize) {
			throw new InvalidImageError(`Maximum file size is ${Math.round(limits.maxFileSize / 1048576)} MB.`);
		}

		const input = new Uint8Array(await file.arrayBuffer());

		// Everything from here is synchronous CPU work, which is the metered kind.
		const startedAt = performance.now();

		// Everything below runs on the declared header, before any pixel is
		// decoded: a 100 KB file can claim 30000x30000 and blow the isolate's
		// 128 MB budget on the way to finding that out.
		const header = this.readHeader(input);
		if (!header) {
			throw new InvalidImageError('Not a valid image.');
		}
		if (!this.allows(header.format)) {
			const allowed = limits.allowedExtensions.map((extension) => extension.toUpperCase()).join(', ');
			throw new InvalidImageError(`Allowed file types: ${allowed}.`);
		}
		if (!this.isEncodable(header.format)) {
			throw new InvalidImageError('Only JPEG, PNG and WebP are supported.');
		}
		if (header.width > limits.maxWidth || header.height > limits.maxHeight) {
			throw new InvalidImageError('Image dimensions are too large.');
		}
		if (header.width * header.height > limits.maxPixels) {
			const megapixels = Math.floor(limits.maxPixels / 1_000_000);
			throw new InvalidImageError(`Image resolution is too high; the limit is ${megapixels} megapixels.`);
		}

		const image = this.decode(input);
		try {
			const decodedAt = performance.now();
			const width = image.get_width();
			const height = image.get_height();

			const bytes = this.encodeOriginal(input, header.format);
			const strippedAt = performance.now();

			const thumbnail = this.encodeThumbnail(image, bytes, header.format, width, height);
			const finishedAt = performance.now();

			this.report({
				format: header.format,
				source: { bytes: input.length, width, height },
				stored: { bytes: bytes.length },
				thumbnail: {
					format: thumbnail.extension,
					bytes: thumbnail.bytes.length,
					width: thumbnail.width,
					height: thumbnail.height,
				},
				ms: {
					decode: this.round(decodedAt - startedAt),
					strip: this.round(strippedAt - decodedAt),
					thumbnail: this.round(finishedAt - strippedAt),
					total: this.round(finishedAt - startedAt),
				},
			});

			return {
				extension: EXTENSIONS[header.format],
				bytes,
				width,
				height,
				thumbnail,
				filedata: `${width}x${height} ${this.formatBytes(bytes.length)}`,
			};
		} finally {
			image.free();
		}
	}

	/**
	 * One line per upload, for holding real files against the free plan's 10ms
	 * CPU budget. Locally the timings are real; deployed, the runtime freezes
	 * clocks during synchronous work, so read CPU time off Workers Logs instead
	 * and treat these as zeroes.
	 */
	private report(entry: object): void {
		console.log(JSON.stringify({ event: 'image.transform', ...entry }));
	}

	private round(ms: number): number {
		return Math.round(ms * 100) / 100;
	}

	private decode(input: Uint8Array): PhotonImage {
		try {
			return PhotonImage.new_from_byteslice(input);
		} catch (cause) {
			throw new InvalidImageError('Not a valid image.', { cause });
		}
	}

	/**
	 * Originals are never re-encoded. Stripping EXIF is a rewrite of the JPEG
	 * container alone, so the picture a user gets back is the one they uploaded —
	 * and an animated WebP stays animated, since only its thumbnail comes from
	 * photon's frame 0.
	 */
	private encodeOriginal(input: Uint8Array, format: EncodableFormat): Uint8Array {
		return format === 'jpeg' && this.config.chat.image.stripExif ? this.stripJpegMetadata(input) : input;
	}

	/**
	 * Drops the segments that carry EXIF and XMP — camera, timestamps, GPS —
	 * copying every other byte through untouched, so no pixel is recompressed.
	 * ICC (APP2), JFIF (APP0) and Adobe (APP14) stay: they affect how the image
	 * renders, not who took it.
	 */
	private stripJpegMetadata(input: Uint8Array): Uint8Array {
		const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
		const keep: Uint8Array[] = [input.subarray(0, 2)];

		let i = 2;
		while (i + 3 < input.length) {
			if (input[i] !== 0xff) {
				// Not a marker boundary; refuse to guess and keep the file as it is.
				return input;
			}

			const marker = input[i + 1];
			// Start of scan: the compressed data runs to the end from here.
			if (marker === 0xda) {
				keep.push(input.subarray(i));
				i = input.length;
				break;
			}

			const length = view.getUint16(i + 2);
			if (length < 2 || i + 2 + length > input.length) {
				return input;
			}

			// APP1 holds both EXIF and XMP; COM is a free-text comment.
			if (marker !== 0xe1 && marker !== 0xfe) {
				keep.push(input.subarray(i, i + 2 + length));
			}
			i += 2 + length;
		}

		if (i !== input.length) {
			return input;
		}

		const stripped = new Uint8Array(keep.reduce((total, part) => total + part.length, 0));
		keep.reduce((offset, part) => {
			stripped.set(part, offset);
			return offset + part.length;
		}, 0);

		return stripped;
	}

	private encodeThumbnail(
		image: PhotonImage,
		original: Uint8Array,
		format: EncodableFormat,
		width: number,
		height: number,
	): TransformedImage['thumbnail'] {
		const { thumbnail } = this.config.chat.image;
		const target = this.thumbnailFormat(format);
		const box = this.fit(width, height, thumbnail.width, thumbnail.height);

		// Already inside the box and in the right format: the stored original is
		// its own thumbnail.
		if (target === format && box.width === width && box.height === height) {
			return { extension: EXTENSIONS[target], bytes: original, ...box };
		}

		const resized = resize(image, box.width, box.height, SamplingFilter.Lanczos3);
		try {
			return {
				extension: EXTENSIONS[target],
				bytes: this.encode(resized, target),
				width: resized.get_width(),
				height: resized.get_height(),
			};
		} finally {
			resized.free();
		}
	}

	/** An empty setting means "inherit the uploaded format". */
	private thumbnailFormat(source: EncodableFormat): EncodableFormat {
		const configured = this.canonical(this.config.chat.image.thumbnail.format);

		return this.isEncodable(configured) ? configured : source;
	}

	private encode(image: PhotonImage, format: EncodableFormat): Uint8Array {
		switch (format) {
			case 'jpeg':
				return image.get_bytes_jpeg(this.config.chat.image.jpegQuality);
			case 'webp':
				return image.get_bytes_webp();
			case 'png':
				return image.get_bytes();
		}
	}

	/** Scale to fit the box, preserving the aspect ratio and never upscaling. */
	private fit(width: number, height: number, maxWidth: number, maxHeight: number): { width: number; height: number } {
		if (width <= maxWidth && height <= maxHeight) {
			return { width, height };
		}

		const xRatio = maxWidth / width;
		const yRatio = maxHeight / height;

		return xRatio * height < maxHeight
			? { width: maxWidth, height: Math.max(1, Math.ceil(xRatio * height)) }
			: { width: Math.max(1, Math.ceil(yRatio * width)), height: maxHeight };
	}

	private allows(format: ImageFormat): boolean {
		const allowed = this.config.chat.image.allowedExtensions.map((extension) => this.canonical(extension));
		return allowed.includes(format);
	}

	/** 'jpg' and 'jpeg' name one format; everything else is already canonical. */
	private canonical(extension: string): string {
		return extension.toLowerCase() === 'jpg' ? 'jpeg' : extension.toLowerCase();
	}

	private isEncodable(format: ImageFormat | string): format is EncodableFormat {
		return format === 'jpeg' || format === 'png' || format === 'webp';
	}

	/** Matches the legacy API's filedata, e.g. 98.50 kB. */
	private formatBytes(bytes: number): string {
		const units = ['B', 'kB', 'MB', 'GB', 'TB'];

		let value = bytes;
		let unit = 0;
		while (value >= 1024 && unit < units.length - 1) {
			value /= 1024;
			unit++;
		}

		return `${value.toFixed(2)} ${units[unit]}`;
	}

	/**
	 * Format and dimensions from the magic bytes, never the filename — the
	 * extension a client sends is not evidence of anything.
	 */
	private readHeader(bytes: Uint8Array): ImageHeader | null {
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

		return (
			this.readPng(bytes, view) ??
			this.readJpeg(bytes, view) ??
			this.readGif(bytes, view) ??
			this.readBmp(bytes, view) ??
			this.readWebp(bytes, view)
		);
	}

	private readPng(bytes: Uint8Array, view: DataView): ImageHeader | null {
		const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
		if (bytes.length < 24 || signature.some((byte, i) => bytes[i] !== byte)) {
			return null;
		}

		// IHDR is mandated to be the first chunk, so its payload starts at 16.
		return { format: 'png', width: view.getUint32(16), height: view.getUint32(20) };
	}

	private readJpeg(bytes: Uint8Array, view: DataView): ImageHeader | null {
		if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
			return null;
		}

		let i = 2;
		while (i + 9 < bytes.length) {
			if (bytes[i] !== 0xff) {
				return null;
			}

			const marker = bytes[i + 1];
			if (marker === 0xff) {
				i++;
				continue;
			}
			// Standalone markers: no length field follows.
			if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
				i += 2;
				continue;
			}
			// SOF0..SOF15 carry the frame size. DHT (c4), JPG (c8) and DAC (cc)
			// share the range and do not.
			if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
				return { format: 'jpeg', height: view.getUint16(i + 5), width: view.getUint16(i + 7) };
			}

			const length = view.getUint16(i + 2);
			if (length < 2) {
				return null;
			}
			i += 2 + length;
		}

		return null;
	}

	private readGif(bytes: Uint8Array, view: DataView): ImageHeader | null {
		const version = bytes[4] === 0x37 || bytes[4] === 0x39;
		if (bytes.length < 10 || !this.matches(bytes, 0, 'GIF8') || !version || bytes[5] !== 0x61) {
			return null;
		}

		return { format: 'gif', width: view.getUint16(6, true), height: view.getUint16(8, true) };
	}

	private readBmp(bytes: Uint8Array, view: DataView): ImageHeader | null {
		if (bytes.length < 26 || !this.matches(bytes, 0, 'BM')) {
			return null;
		}

		// A 12-byte DIB header (BITMAPCOREHEADER) stores 16-bit dimensions; every
		// later header uses signed 32-bit, negative height meaning top-down rows.
		if (view.getUint32(14, true) === 12) {
			return { format: 'bmp', width: view.getUint16(18, true), height: view.getUint16(20, true) };
		}

		return { format: 'bmp', width: Math.abs(view.getInt32(18, true)), height: Math.abs(view.getInt32(22, true)) };
	}

	private readWebp(bytes: Uint8Array, view: DataView): ImageHeader | null {
		if (bytes.length < 30 || !this.matches(bytes, 0, 'RIFF') || !this.matches(bytes, 8, 'WEBP')) {
			return null;
		}

		// Lossy: a 3-byte frame tag, the 0x9d012a start code, then two 14-bit
		// dimensions.
		if (this.matches(bytes, 12, 'VP8 ')) {
			if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) {
				return null;
			}
			return { format: 'webp', width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
		}

		// Lossless: after the 0x2f signature, 14 bits of width-1 then 14 of height-1.
		if (this.matches(bytes, 12, 'VP8L')) {
			if (bytes[20] !== 0x2f) {
				return null;
			}
			const packed = view.getUint32(21, true);
			return { format: 'webp', width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1 };
		}

		// Extended (animation, alpha, metadata): a flag byte, then the 24-bit canvas
		// size stored as size-1.
		if (this.matches(bytes, 12, 'VP8X')) {
			return { format: 'webp', width: this.uint24(bytes, 24) + 1, height: this.uint24(bytes, 27) + 1 };
		}

		return null;
	}

	private matches(bytes: Uint8Array, offset: number, ascii: string): boolean {
		return [...ascii].every((char, i) => bytes[offset + i] === char.charCodeAt(0));
	}

	private uint24(bytes: Uint8Array, offset: number): number {
		return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
	}
}
