import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { PhotonImage } from '@cf-wasm/photon/workerd';
import { ImageTransformer, InvalidImageError } from '../src/chat/ImageTransformer';
import { testConfig } from './helpers';

function subject(configure?: (config: Record<string, any>) => void) {
	return new ImageTransformer(testConfig(configure));
}

/** A gradient, not a flat fill: solid colour compresses away to nothing. */
function pixels(width: number, height: number): Uint8Array {
	const raw = new Uint8Array(width * height * 4);
	for (let i = 0; i < raw.length; i += 4) {
		raw[i] = i % 256;
		raw[i + 1] = (i * 7) % 256;
		raw[i + 2] = (i * 13) % 256;
		raw[i + 3] = 255;
	}
	return raw;
}

function encoded(width: number, height: number, encode: (image: PhotonImage) => Uint8Array): Uint8Array {
	const image = new PhotonImage(pixels(width, height), width, height);
	try {
		return encode(image);
	} finally {
		image.free();
	}
}

const png = (width: number, height: number) => new Blob([encoded(width, height, (image) => image.get_bytes())]);
const jpeg = (width: number, height: number) => new Blob([encoded(width, height, (image) => image.get_bytes_jpeg(90))]);
const webpBytes = (width: number, height: number) => encoded(width, height, (image) => image.get_bytes_webp());
const webp = (width: number, height: number) => new Blob([webpBytes(width, height)]);

function uint24(bytes: Uint8Array, offset: number, value: number): void {
	bytes.set([value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff], offset);
}

/** A RIFF chunk: fourcc, little-endian payload size, payload, pad to even. */
function chunk(fourcc: string, payload: Uint8Array): Uint8Array {
	const bytes = new Uint8Array(8 + payload.length + (payload.length % 2));
	bytes.set(new TextEncoder().encode(fourcc));
	new DataView(bytes.buffer).setUint32(4, payload.length, true);
	bytes.set(payload, 8);
	return bytes;
}

/** Two-frame animated WebP, each frame the still encoder's own output. */
function animatedWebp(width: number, height: number): Blob {
	// Past the 12-byte RIFF/WEBP preamble a still file is exactly one frame chunk.
	const frame = webpBytes(width, height).subarray(12);

	const vp8x = new Uint8Array(10);
	vp8x[0] = 0x02;
	uint24(vp8x, 4, width - 1);
	uint24(vp8x, 7, height - 1);

	const anim = new Uint8Array(6);

	const anmf = new Uint8Array(16 + frame.length);
	uint24(anmf, 6, width - 1);
	uint24(anmf, 9, height - 1);
	uint24(anmf, 12, 100);
	anmf.set(frame, 16);

	const body = [chunk('VP8X', vp8x), chunk('ANIM', anim), chunk('ANMF', anmf), chunk('ANMF', anmf)];
	const size = body.reduce((total, part) => total + part.length, 4);

	const bytes = new Uint8Array(8 + size);
	bytes.set(new TextEncoder().encode('RIFF'));
	new DataView(bytes.buffer).setUint32(4, size, true);
	bytes.set(new TextEncoder().encode('WEBP'), 8);
	body.reduce((offset, part) => {
		bytes.set(part, offset);
		return offset + part.length;
	}, 12);

	return new Blob([bytes]);
}

/** A 1x1 transparent GIF — recognised, but photon cannot write the format back. */
const gif = () => new Blob([Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0))]);

/** Extended-format (VP8X) WebP header, animation flag set, no frame data. */
function extendedWebpHeader(width: number, height: number): Blob {
	const bytes = new Uint8Array(30);
	const view = new DataView(bytes.buffer);

	bytes.set(new TextEncoder().encode('RIFF'));
	view.setUint32(4, bytes.length - 8, true);
	bytes.set(new TextEncoder().encode('WEBPVP8X'), 8);
	view.setUint32(16, 10, true);
	bytes[20] = 0x02;
	bytes.set([(width - 1) & 0xff, ((width - 1) >> 8) & 0xff, ((width - 1) >> 16) & 0xff], 24);
	bytes.set([(height - 1) & 0xff, ((height - 1) >> 8) & 0xff, ((height - 1) >> 16) & 0xff], 27);

	return new Blob([bytes]);
}

/** Uncompressed 24-bit BMP; read-only for photon, same as GIF. */
function bmp(width: number, height: number): Blob {
	const stride = Math.ceil((width * 3) / 4) * 4;
	const bytes = new Uint8Array(54 + stride * height);
	const view = new DataView(bytes.buffer);

	bytes.set([0x42, 0x4d]);
	view.setUint32(2, bytes.length, true);
	view.setUint32(10, 54, true);
	view.setUint32(14, 40, true);
	view.setInt32(18, width, true);
	view.setInt32(22, height, true);
	view.setUint16(26, 1, true);
	view.setUint16(28, 24, true);
	view.setUint32(34, stride * height, true);
	bytes.fill(0x7f, 54);

	return new Blob([bytes]);
}

/** Signature and IHDR only, so nothing past the header check can succeed. */
function pngHeader(width: number, height: number): Blob {
	const bytes = new Uint8Array(24);
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

	const view = new DataView(bytes.buffer);
	view.setUint32(16, width);
	view.setUint32(20, height);

	return new Blob([bytes]);
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
	return new Uint8Array(await blob.arrayBuffer());
}

/** The still encoder's output with an APP1 EXIF segment spliced in after SOI. */
function jpegWithExif(width: number, height: number): Blob {
	const source = encoded(width, height, (image) => image.get_bytes_jpeg(90));

	const payload = new TextEncoder().encode('Exif\0\0MakeSomeCamera GPS 51.5074,-0.1278');
	const segment = new Uint8Array(4 + payload.length);
	segment.set([0xff, 0xe1]);
	new DataView(segment.buffer).setUint16(2, payload.length + 2);
	segment.set(payload, 4);

	const bytes = new Uint8Array(source.length + segment.length);
	bytes.set(source.subarray(0, 2));
	bytes.set(segment, 2);
	bytes.set(source.subarray(2), 2 + segment.length);

	return new Blob([bytes]);
}

const hasExif = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes).includes('Exif\0\0');

/** Everything from the start-of-scan marker on: the compressed pixels. */
function scanOf(bytes: Uint8Array): Uint8Array {
	const start = bytes.findIndex((byte, i) => byte === 0xff && bytes[i + 1] === 0xda);
	return bytes.subarray(start);
}

describe('ImageTransformer', () => {
	describe('validation', () => {
		it('rejects an empty upload', async () => {
			await expect(subject().transform(new Blob([]))).rejects.toThrow(InvalidImageError);
		});

		it('rejects an upload past maxFileSize', async () => {
			const transformer = subject((config) => {
				config.chat.image.maxFileSize = 2 * 1048576;
			});

			await expect(transformer.transform(new Blob([new Uint8Array(3 * 1048576)]))).rejects.toThrow(
				'Maximum file size is 2 MB.',
			);
		});

		it('rejects bytes that are not an image', async () => {
			await expect(subject().transform(new Blob(['not an image at all, just text']))).rejects.toThrow('Not a valid image.');
		});

		it('rejects a format missing from allowedExtensions', async () => {
			const transformer = subject((config) => {
				config.chat.image.allowedExtensions = ['png'];
			});

			await expect(transformer.transform(webp(40, 30))).rejects.toThrow('Allowed file types: PNG.');
		});

		// The point of reading dimensions out of the header: this never reaches the
		// decoder, so the claimed 30000x30000 bitmap is never allocated.
		it('rejects oversized dimensions from the header alone', async () => {
			await expect(subject().transform(pngHeader(30_000, 30_000))).rejects.toThrow('Image dimensions are too large.');
		});

		// A 33 megapixel phone photo passes both per-side limits and still decodes
		// to ~133 MB of RGBA, which does not fit a 128 MB isolate.
		it('rejects a pixel count that would not fit in memory', async () => {
			await expect(subject().transform(pngHeader(4941, 6719))).rejects.toThrow(
				'Image resolution is too high; the limit is 16 megapixels.',
			);
		});

	});

	describe('format detection', () => {
		it.each([
			['png', () => png(40, 30), 'png'],
			['jpeg', () => jpeg(40, 30), 'jpg'],
			['webp', () => webp(40, 30), 'webp'],
		])('reads %s dimensions and extension from the magic bytes', async (_label, build, extension) => {
			const result = await subject().transform(build());

			expect(result).toMatchObject({ extension, width: 40, height: 30 });
		});

		it('ignores the format the uploader claims', async () => {
			const file = new File([await bytesOf(png(40, 30))], 'photo.jpg', { type: 'image/jpeg' });

			expect((await subject().transform(file)).extension).toBe('png');
		});

		// Extended WebP — the container animated files use — puts the canvas size in
		// a 24-bit field of its own rather than in a VP8 frame header. Asserted
		// through the dimension limit, which is the last check before decoding.
		it('reads the canvas size out of an extended webp header', async () => {
			await expect(subject().transform(extendedWebpHeader(30_000, 20_000))).rejects.toThrow(
				'Image dimensions are too large.',
			);
		});

		it('keeps an animated webp whole and stills only its thumbnail', async () => {
			const file = animatedWebp(300, 400);

			const result = await subject().transform(file);

			expect(result.bytes).toEqual(await bytesOf(file));
			expect(result).toMatchObject({ extension: 'webp', width: 300, height: 400 });
			expect(result.thumbnail).toMatchObject({ extension: 'webp', width: 177, height: 235 });
		});
	});

	// Photon decodes far more than it can write, and only ever frame 0. Rather
	// than quietly handing back a still PNG in place of what was uploaded, these
	// are turned away — they are what the Cloudflare Images fallback is for.
	describe('formats the wasm encoder cannot round-trip', () => {
		it.each([
			['gif', gif],
			['bmp', () => bmp(4, 4)],
		])('rejects a %s even when allowedExtensions lists it', async (extension, build) => {
			const transformer = subject((config) => {
				config.chat.image.allowedExtensions.push(extension);
			});

			await expect(transformer.transform(build())).rejects.toThrow('Only JPEG, PNG and WebP are supported.');
		});

	});

	describe('thumbnail', () => {
		it('fits a landscape image into the box, preserving the ratio', async () => {
			const { thumbnail } = await subject().transform(png(400, 300));

			expect(thumbnail).toMatchObject({ width: 235, height: 177 });
		});

		it('fits a portrait image into the box, preserving the ratio', async () => {
			const { thumbnail } = await subject().transform(png(300, 400));

			expect(thumbnail).toMatchObject({ width: 177, height: 235 });
		});

		it('reuses the original when it already fits the box in the same format', async () => {
			const result = await subject().transform(png(100, 100));

			expect(result.thumbnail).toEqual({ extension: 'png', bytes: result.bytes, width: 100, height: 100 });
		});

		it('writes the configured format instead of inheriting the source one', async () => {
			const transformer = subject((config) => {
				config.chat.image.thumbnail.format = 'webp';
			});

			const { thumbnail } = await transformer.transform(png(400, 300));

			expect(thumbnail.extension).toBe('webp');
			expect(new TextDecoder().decode(thumbnail.bytes.subarray(8, 12))).toBe('WEBP');
		});

		it('inherits the source format when none is configured', async () => {
			expect((await subject().transform(webp(400, 300))).thumbnail.extension).toBe('webp');
		});
	});

	describe('the stored original', () => {
		it('drops the exif segment', async () => {
			const file = jpegWithExif(50, 50);

			const { bytes } = await subject().transform(file);

			expect(hasExif(bytes)).toBe(false);
			expect(bytes.length).toBeLessThan(file.size);
		});

		// The whole point of walking segments rather than re-encoding: the picture
		// that comes back out is pixel for pixel the one that went in.
		it('leaves the compressed image data untouched while doing it', async () => {
			const file = jpegWithExif(50, 50);

			const { bytes } = await subject().transform(file);

			expect(scanOf(bytes)).toEqual(scanOf(await bytesOf(file)));
		});

		it('keeps a jpeg carrying no metadata byte for byte', async () => {
			const file = jpeg(50, 50);

			expect((await subject().transform(file)).bytes).toEqual(await bytesOf(file));
		});

		it('keeps the exif when stripExif is off', async () => {
			const file = jpegWithExif(50, 50);
			const transformer = subject((config) => {
				config.chat.image.stripExif = false;
			});

			expect((await transformer.transform(file)).bytes).toEqual(await bytesOf(file));
		});

		// stripExif is a jpeg-only concern, so nothing else pays for recompression.
		it('never recompresses a png', async () => {
			const file = png(50, 50);

			expect((await subject().transform(file)).bytes).toEqual(await bytesOf(file));
		});
	});

	describe('filedata', () => {
		it('names the dimensions and the size', async () => {
			expect((await subject().transform(png(50, 50))).filedata).toMatch(/^50x50 \d+\.\d{2} (B|kB|MB)$/);
		});

		// Stripping metadata makes the stored file smaller than the upload, which
		// is what makes the two sizes distinguishable here.
		it('measures the stored bytes, not the uploaded ones', async () => {
			const file = jpegWithExif(200, 200);

			const result = await subject().transform(file);

			expect(result.bytes.length).toBeLessThan(file.size);
			expect(result.filedata).toBe(`200x200 ${(result.bytes.length / 1024).toFixed(2)} kB`);
		});
	});

	// Anything dropped into test/fixtures/images is picked up here. Synthetic
	// gradients exercise the code paths; real photos are what catch a decoder
	// that chokes on a progressive jpeg or an interlaced png.
	describe('real uploads', () => {
		it.each(Object.entries(env.TEST_IMAGES))('processes %s', async (name, base64) => {
			const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
			const box = testConfig().chat.image.thumbnail;

			const started = performance.now();
			const { thumbnail, ...result } = await subject().transform(new Blob([bytes]));
			const elapsed = performance.now() - started;

			expect(result.width).toBeGreaterThan(0);
			expect(result.height).toBeGreaterThan(0);
			expect(result.bytes.length).toBeGreaterThan(0);
			expect(result.filedata).toMatch(new RegExp(`^${result.width}x${result.height} \\d+\\.\\d{2} (B|kB|MB)$`));

			expect(thumbnail.bytes.length).toBeGreaterThan(0);
			expect(thumbnail.width).toBeLessThanOrEqual(box.width);
			expect(thumbnail.height).toBeLessThanOrEqual(box.height);
			// Never letterboxed: one side has to touch the box unless the source was
			// already smaller than it.
			const fills = thumbnail.width === box.width || thumbnail.height === box.height;
			expect(fills || (result.width <= box.width && result.height <= box.height)).toBe(true);

			// Thumbnail bytes are what a chat actually serves; the elapsed time is
			// the number to hold against the free plan's 10ms CPU cap.
			const kb = (n: number) => `${(n / 1024).toFixed(1)} kB`;
			console.log(
				`${name}: ${result.width}x${result.height} ${result.extension} ${kb(result.bytes.length)}` +
					` -> thumb ${thumbnail.width}x${thumbnail.height} ${thumbnail.extension} ${kb(thumbnail.bytes.length)}` +
					` in ${elapsed.toFixed(1)}ms`,
			);
		});
	});
});
