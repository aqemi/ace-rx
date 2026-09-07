import { describe, it, expect, vi } from 'vitest';
import { ChatManager, EmptyMessageError } from '../src/chat/ChatManager';
import type { ChatAccessor, MessageRow, NewMessage } from '../src/chat/ChatAccessor';
import type { ServerEvent, WebSocketHibernationServer } from '../src/WebSocketHibernationServer';
import { MessageParser } from '../src/chat/MessageParser';
import { InvalidImageError, type ImageTransformer, type TransformedImage } from '../src/chat/ImageTransformer';
import type { PictureStore, StoredPicture } from '../src/chat/PictureStore';
import { User } from '../src/User';
import { testConfig, testRequest, IP, ASN, USER_ID } from './helpers';

// Only the members ChatManager actually calls. Annotating the doubles with these
// makes a signature change in the real class a compile error here, which a bare
// `as unknown as` cast would swallow.
type MessageStore = Pick<ChatAccessor, 'add' | 'list' | 'prune'>;
type Connections = Pick<WebSocketHibernationServer, 'broadcast'>;
type Images = Pick<ImageTransformer, 'transform'>;
type Pictures = Pick<PictureStore, 'put' | 'delete'>;

const FEED_SIZE = 50;

const STORED: StoredPicture = {
	file: 'lz4k9x2mab12cd34.jpg',
	filedata: '800x600 98.50 kB',
	width: 800,
	height: 600,
	thumbWidth: 235,
	thumbHeight: 176,
};

function row(overrides: Partial<MessageRow> = {}): MessageRow {
	return {
		id: 1,
		text: 'hello',
		user_id: USER_ID,
		ip: IP,
		asn: '13335',
		recipient_ip: null,
		type: 'msg',
		time: 1_760_000_000,
		file: null,
		filedata: null,
		image_width: null,
		image_height: null,
		thumb_width: null,
		thumb_height: null,
		avatar: null,
		...overrides,
	};
}

function subject(configure?: (config: Record<string, any>) => void) {
	let nextId = 0;

	// `add` gets a real implementation because its return value flows onward —
	// post() maps it, broadcasts it and hands it back. The rest are pure
	// delegation, so what matters is how they were called.
	const accessor = {
		add: vi.fn(
			async ({ text, userId, ip, asn, picture }: NewMessage): Promise<MessageRow> =>
				row({
					id: ++nextId,
					text,
					user_id: userId,
					ip,
					asn,
					file: picture?.file ?? null,
					filedata: picture?.filedata ?? null,
					image_width: picture?.width ?? null,
					image_height: picture?.height ?? null,
					thumb_width: picture?.thumbWidth ?? null,
					thumb_height: picture?.thumbHeight ?? null,
				}),
		),
		list: vi.fn(async (): Promise<MessageRow[]> => []),
		prune: vi.fn(async (): Promise<string[]> => []),
	} satisfies MessageStore;

	const websocket = {
		broadcast: vi.fn((_event: ServerEvent): void => {}),
	} satisfies Connections;

	const images = {
		transform: vi.fn(async (): Promise<TransformedImage> => ({}) as TransformedImage),
	} satisfies Images;

	const pictures = {
		put: vi.fn(async (): Promise<StoredPicture> => STORED),
		delete: vi.fn(async (): Promise<void> => {}),
	} satisfies Pictures;

	const config = testConfig(configure);
	const user = new User(testRequest(), config);

	return {
		accessor,
		connections: websocket,
		images,
		pictures,
		user,
		// The real parser rather than a double: it is pure and deterministic, so
		// stubbing it would only obscure what post() stores. Its own rules are
		// covered in MessageParser.spec.
		chat: new ChatManager(
			accessor as unknown as ChatAccessor,
			config,
			new MessageParser(config),
			user,
			websocket as unknown as DurableObjectStub<WebSocketHibernationServer>,
			images as unknown as ImageTransformer,
			pictures as unknown as PictureStore,
		),
	};
}

describe('ChatManager', () => {
	describe('post', () => {
		it('stores the message and hands back the client shape', async () => {
			const { chat, user } = subject();

			const message = await chat.post('hi there');

			expect(message).toEqual({
				id: 1,
				text: 'hi there',
				type: 'msg',
				time: '2025-10-09T08:53:20.000Z',
				userId: user.id,
				avatar: null,
				picture: null,
			});
		});

		it('attaches the poster identity the client never sees', async () => {
			const { chat, accessor: messages, user } = subject();

			await chat.post('hi there');

			expect(messages.add).toHaveBeenCalledExactlyOnceWith({
				text: 'hi there',
				userId: user.id,
				ip: IP,
				asn: ASN,
				picture: null,
			});
		});

		// One case only: that the parser ran at all. Which transformations it makes
		// is MessageParser.spec's business.
		it('stores the parsed text, not the raw input', async () => {
			const { chat, accessor } = subject();

			await chat.post('\n\nhi\r\nthere\n\n');

			expect(accessor.add).toHaveBeenCalledWith(expect.objectContaining({ text: 'hi\nthere' }));
		});

		it('broadcasts the mapped message, not the row', async () => {
			const { chat, connections } = subject();

			const message = await chat.post('shout');

			expect(connections.broadcast).toHaveBeenCalledExactlyOnceWith({ event: 'chat.message', data: [message] });
		});

		it('prunes to the configured feed size', async () => {
			const { chat, accessor: messages } = subject((config) => {
				config.chat.size = 7;
			});

			await chat.post('one');

			expect(messages.prune).toHaveBeenCalledExactlyOnceWith(7);
		});

		// Pruning a row orphans its bytes; R2 has no foreign keys to do it for us.
		it('deletes the attachments the prune orphaned', async () => {
			const { chat, accessor, pictures } = subject((config) => {
				config.chat.image.thumbnail.format = 'webp';
			});
			accessor.prune.mockResolvedValue(['old.jpg', 'older.png']);

			await chat.post('one');

			expect(pictures.delete).toHaveBeenCalledExactlyOnceWith(['old.jpg', 'older.png'], 'webp');
		});
	});

	describe('post with an attachment', () => {
		const file = new Blob(['pretend jpeg']);

		it('transforms the upload before storing it', async () => {
			const { chat, images, pictures } = subject();

			await chat.post('look', file);

			expect(images.transform).toHaveBeenCalledExactlyOnceWith(file);
			expect(pictures.put).toHaveBeenCalledOnce();
		});

		it('records the stored picture on the row', async () => {
			const { chat, accessor } = subject();

			await chat.post('look', file);

			expect(accessor.add).toHaveBeenCalledWith(expect.objectContaining({ picture: STORED }));
		});

		it('hands the client the attachment', async () => {
			const { chat } = subject();

			const message = await chat.post('look', file);

			expect(message.picture).toEqual({
				name: 'lz4k9x2mab12cd34.jpg',
				url: '/pictures/lz4k9x2mab12cd34.jpg',
				thumbUrl: '/pictures/min_lz4k9x2mab12cd34.jpg',
				filedata: '800x600 98.50 kB',
				width: 800,
				height: 600,
				thumbWidth: 235,
				thumbHeight: 176,
			});
		});

		// The legacy API allowed a picture with no filedata, and so does this one.
		it('accepts an attachment with no text', async () => {
			const { chat, accessor } = subject();

			await expect(chat.post('', file)).resolves.toBeDefined();

			expect(accessor.add).toHaveBeenCalledWith(expect.objectContaining({ text: '' }));
		});

		// A rejected image has to take the whole post down: a row referencing bytes
		// that were never stored would render as a permanently broken attachment.
		it('writes nothing when the image is rejected', async () => {
			const { chat, accessor, pictures, connections, images } = subject();
			images.transform.mockRejectedValue(new InvalidImageError('Not a valid image.'));

			await expect(chat.post('look', file)).rejects.toThrow(InvalidImageError);

			expect(pictures.put).not.toHaveBeenCalled();
			expect(accessor.add).not.toHaveBeenCalled();
			expect(connections.broadcast).not.toHaveBeenCalled();
		});

		// Likewise trimmed: what counts as blank is MessageParser.spec's business,
		// this is only that a blank one is refused and nothing is written.
		it.each([
			['empty', ''],
			['invisible', '​'],
		])('rejects a %s message without touching the store or the sockets', async (_label, text) => {
			const { chat, accessor: messages, connections } = subject();

			await expect(chat.post(text)).rejects.toThrow(EmptyMessageError);

			expect(messages.add).not.toHaveBeenCalled();
			expect(messages.prune).not.toHaveBeenCalled();
			expect(connections.broadcast).not.toHaveBeenCalled();
		});
	});

	describe('getMessages', () => {
		it('asks the store for everything after lastId, capped at the feed size', async () => {
			const { chat, accessor: messages } = subject();

			await chat.getMessages(42);

			expect(messages.list).toHaveBeenCalledExactlyOnceWith(42, FEED_SIZE);
		});

		it('starts from the beginning of the retained feed by default', async () => {
			const { chat, accessor: messages } = subject();

			await chat.getMessages();

			expect(messages.list).toHaveBeenCalledExactlyOnceWith(0, FEED_SIZE);
		});
	});

	describe('the client shape', () => {
		async function mapped(overrides: Partial<MessageRow>, configure?: (config: Record<string, any>) => void) {
			const { chat, accessor: messages } = subject(configure);
			messages.list.mockResolvedValue([row(overrides)]);

			const [message] = await chat.getMessages();
			return message;
		}

		// Exhaustive on purpose: the row carries an attachment and an avatar, so the
		// assertion enumerates the whole wire contract. A column that leaks — ip,
		// asn, recipient_ip — fails here as an unexpected property.
		it('maps a fully populated row to exactly these fields', async () => {
			const message = await mapped({
				avatar: 'av_9f2c.jpg',
				file: 'abc123.jpg',
				filedata: '1920x1080 340 KB',
				image_width: 1920,
				image_height: 1080,
				thumb_width: 200,
				thumb_height: 113,
			});

			expect(message).toEqual({
				id: 1,
				text: 'hello',
				type: 'msg',
				time: '2025-10-09T08:53:20.000Z',
				userId: USER_ID,
				avatar: '/pictures/av_9f2c.jpg',
				picture: {
					name: 'abc123.jpg',
					url: '/pictures/abc123.jpg',
					thumbUrl: '/pictures/min_abc123.jpg',
					filedata: '1920x1080 340 KB',
					width: 1920,
					height: 1080,
					thumbWidth: 200,
					thumbHeight: 113,
				},
			});
		});

		it('carries the row type rather than assuming msg', async () => {
			expect((await mapped({ type: 'pvt' })).type).toBe('pvt');
		});

		it('omits the picture entirely when there is no attachment', async () => {
			expect((await mapped({ file: null })).picture).toBeNull();
		});

		it('swaps the thumbnail extension when a fixed format is configured', async () => {
			const message = await mapped({ file: 'abc123.jpg' }, (config) => {
				config.chat.image.thumbnail.format = 'webp';
			});

			expect(message.picture?.thumbUrl).toBe('/pictures/min_abc123.webp');
		});
	});
});
