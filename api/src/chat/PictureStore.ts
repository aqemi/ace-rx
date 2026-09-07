import type { TransformedImage } from './ImageTransformer';

/** Key prefix inside the shared bucket; avatars will get their own. */
const PREFIX = 'pictures/';

const CONTENT_TYPES: Record<string, string> = {
	jpg: 'image/jpeg',
	png: 'image/png',
	webp: 'image/webp',
	gif: 'image/gif',
	bmp: 'image/bmp',
};

/** The columns a stored attachment contributes to a message row. */
export interface StoredPicture {
	file: string;
	filedata: string;
	width: number;
	height: number;
	thumbWidth: number;
	thumbHeight: number;
}

/**
 * Thumbnail key for a stored original. Derived rather than stored, so it
 * follows the current `thumbnail.format` — safe only because pruning removes
 * old pictures along with their rows.
 */
export function thumbnailName(file: string, format: string): string {
	if (!format) {
		return `min_${file}`;
	}

	const dot = file.lastIndexOf('.');
	const base = dot === -1 ? file : file.slice(0, dot);
	return `min_${base}.${format === 'jpeg' ? 'jpg' : format}`;
}

/** Every read and write of attachment bytes; nothing else touches R2. */
export class PictureStore {
	public constructor(private readonly bucket: R2Bucket) {}

	public async put(image: TransformedImage): Promise<StoredPicture> {
		const file = this.name(image.extension);
		const thumb = thumbnailName(file, image.thumbnail.extension);

		await Promise.all([
			this.bucket.put(PREFIX + file, image.bytes, this.metadata(image.extension)),
			this.bucket.put(PREFIX + thumb, image.thumbnail.bytes, this.metadata(image.thumbnail.extension)),
		]);

		return {
			file,
			filedata: image.filedata,
			width: image.width,
			height: image.height,
			thumbWidth: image.thumbnail.width,
			thumbHeight: image.thumbnail.height,
		};
	}

	public async get(name: string): Promise<R2ObjectBody | null> {
		return this.bucket.get(PREFIX + name);
	}

	/** Both the original and its thumbnail, for rows that have been pruned. */
	public async delete(files: string[], thumbnailFormat: string): Promise<void> {
		if (files.length === 0) {
			return;
		}

		const keys = files.flatMap((file) => [PREFIX + file, PREFIX + thumbnailName(file, thumbnailFormat)]);
		await this.bucket.delete(keys);
	}

	/**
	 * The legacy API's `gen_filename()`: `microtime(true) * 10000`, which PHP
	 * printed at 14 significant digits — milliseconds scaled by ten. Its last
	 * digit came from sub-millisecond precision and is random here, giving the
	 * same ten slots per millisecond the original had.
	 */
	private name(extension: string): string {
		return `${Date.now() * 10 + Math.floor(Math.random() * 10)}.${extension}`;
	}

	private metadata(extension: string): R2PutOptions {
		return {
			httpMetadata: {
				contentType: CONTENT_TYPES[extension] ?? 'application/octet-stream',
				cacheControl: 'public, max-age=31536000, immutable',
			},
		};
	}
}
