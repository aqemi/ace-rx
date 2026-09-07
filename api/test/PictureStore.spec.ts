import { describe, it, expect, beforeEach } from 'vitest';
import { env } from 'cloudflare:test';
import { PictureStore, thumbnailName } from '../src/chat/PictureStore';
import type { TransformedImage } from '../src/chat/ImageTransformer';

function image(overrides: Partial<TransformedImage> = {}): TransformedImage {
	return {
		extension: 'jpg',
		bytes: new Uint8Array([1, 2, 3, 4]),
		width: 800,
		height: 600,
		thumbnail: { extension: 'jpg', bytes: new Uint8Array([5, 6]), width: 235, height: 176 },
		filedata: '800x600 98.50 kB',
		...overrides,
	};
}

async function keys(): Promise<string[]> {
	const { objects } = await env.BUCKET.list();
	return objects.map(({ key }) => key).sort();
}

describe('PictureStore', () => {
	let store: PictureStore;

	beforeEach(async () => {
		store = new PictureStore(env.BUCKET);
		await env.BUCKET.delete(await keys());
	});

	describe('put', () => {
		it('writes the original and the thumbnail under one base name', async () => {
			const { file } = await store.put(image());

			expect(await keys()).toEqual([`pictures/${thumbnailName(file, 'jpg')}`, `pictures/${file}`].sort());
		});

		it('reports the columns the row needs', async () => {
			const stored = await store.put(image());

			expect(stored).toEqual({
				file: expect.stringMatching(/^\d{14}\.jpg$/),
				filedata: '800x600 98.50 kB',
				width: 800,
				height: 600,
				thumbWidth: 235,
				thumbHeight: 176,
			});
		});

		it('names the thumbnail after its own format, not the original', async () => {
			const { file } = await store.put(image({ thumbnail: { extension: 'webp', bytes: new Uint8Array([9]), width: 1, height: 1 } }));

			expect(await keys()).toContain(`pictures/min_${file.replace(/\.jpg$/, '')}.webp`);
		});

		// Serving straight off a public R2 domain means R2 alone decides these.
		it('stores a content type derived from the format', async () => {
			const { file } = await store.put(image());

			const object = await env.BUCKET.head(`pictures/${file}`);

			expect(object?.httpMetadata?.contentType).toBe('image/jpeg');
			expect(object?.httpMetadata?.cacheControl).toBe('public, max-age=31536000, immutable');
		});

		// The legacy `gen_filename()`: microtime(true) * 10000, which PHP printed
		// at 14 significant digits — the current time in tenths of a millisecond.
		it('names files the way the legacy api did', async () => {
			const { file } = await store.put(image());

			expect(file).toMatch(/^\d{14}\.jpg$/);
			expect(Number(file.slice(0, 14)) / 10).toBeCloseTo(Date.now(), -2);
		});
	});

	describe('get', () => {
		it('returns the stored bytes', async () => {
			const { file } = await store.put(image());

			const object = await store.get(file);

			expect(new Uint8Array(await object!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
		});

		it('is null for a name that was never stored', async () => {
			expect(await store.get('nope.jpg')).toBeNull();
		});
	});

	describe('delete', () => {
		it('removes the original and its thumbnail together', async () => {
			const { file } = await store.put(image());

			await store.delete([file], '');

			expect(await keys()).toEqual([]);
		});

		it('leaves other pictures alone', async () => {
			const doomed = await store.put(image());
			const kept = await store.put(image());

			await store.delete([doomed.file], '');

			expect(await keys()).toEqual([`pictures/${kept.file}`, `pictures/min_${kept.file}`].sort());
		});

		it('does nothing when there is nothing to drop', async () => {
			await store.put(image());

			await store.delete([], '');

			expect(await keys()).toHaveLength(2);
		});
	});

	describe('thumbnailName', () => {
		it.each([
			['abc.jpg', '', 'min_abc.jpg'],
			['abc.jpg', 'webp', 'min_abc.webp'],
			['abc.png', 'jpeg', 'min_abc.jpg'],
			['abc', '', 'min_abc'],
		])('maps %s at format "%s" to %s', (file, format, expected) => {
			expect(thumbnailName(file, format)).toBe(expected);
		});
	});
});
