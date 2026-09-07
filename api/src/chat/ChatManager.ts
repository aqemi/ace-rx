import type { Config } from '../Config';
import type { User } from '../User';
import type { ChatAccessor, MessageRow, MessageType } from './ChatAccessor';
import type { WebSocketHibernationServer } from '../WebSocketHibernationServer';
import type { MessageParser } from './MessageParser';
import type { ImageTransformer } from './ImageTransformer';
import { thumbnailName, type PictureStore } from './PictureStore';

export interface Picture {
	name: string;
	url: string;
	thumbUrl: string;
	/** Human-readable filedata, e.g. '1920x1080 340 KB'. */
	filedata: string | null;
	width: number | null;
	height: number | null;
	thumbWidth: number | null;
	thumbHeight: number | null;
}

/**
 * What a client is allowed to see. Deliberately not the row: ip and asn back
 * bans and flood scoring and must never reach the wire, so the mapping below is
 * what guarantees a new column cannot leak by being added to the table.
 */
export interface Message {
	id: number;
	text: string;
	type: MessageType;
	/** ISO 8601. */
	time: string;
	userId: string;
	avatar: string | null;
	picture: Picture | null;
}

export class EmptyMessageError extends Error {
	public constructor() {
		super('Message is empty.');
		this.name = 'EmptyMessageError';
	}
}

export class ChatManager {
	public constructor(
		private readonly messages: ChatAccessor,
		private readonly config: Config,
		private readonly parser: MessageParser,
		private readonly user: User,
		private readonly connections: DurableObjectStub<WebSocketHibernationServer>,
		private readonly images: ImageTransformer,
		private readonly pictures: PictureStore,
	) {}

	public async post(text: string, file?: Blob | null): Promise<Message> {
		const normalized = this.parser.normalize(text);
		// An attachment on its own is a post; only a message with neither is not.
		if (!file && this.parser.isBlank(normalized)) {
			throw new EmptyMessageError();
		}

		const picture = file ? await this.pictures.put(await this.images.transform(file)) : null;

		const row = await this.messages.add({
			text: normalized,
			userId: this.user.id,
			ip: this.user.ip,
			asn: this.user.asn,
			picture,
		});
		const message = this.toMessage(row);

		await this.connections.broadcast({ event: 'chat.message', data: [message] });

		const orphaned = await this.messages.prune(this.config.chat.size);
		await this.pictures.delete(orphaned, this.config.chat.image.thumbnail.format);

		return message;
	}

	public async getMessages(lastId = 0): Promise<Message[]> {
		const rows = await this.messages.list(lastId, this.config.chat.size);
		return rows.map((row) => this.toMessage(row));
	}

	private toMessage(row: MessageRow): Message {
		const base = this.config.chat.image.baseUrl;

		return {
			id: row.id,
			text: row.text,
			type: row.type,
			time: new Date(row.time * 1000).toISOString(),
			userId: row.user_id,
			avatar: row.avatar ? base + row.avatar : null,
			picture: row.file ? this.toPicture(row, row.file) : null,
		};
	}

	private toPicture(row: MessageRow, file: string): Picture {
		const base = this.config.chat.image.baseUrl;

		return {
			name: file,
			url: base + file,
			thumbUrl: base + thumbnailName(file, this.config.chat.image.thumbnail.format),
			filedata: row.filedata,
			width: row.image_width,
			height: row.image_height,
			thumbWidth: row.thumb_width,
			thumbHeight: row.thumb_height,
		};
	}
}
