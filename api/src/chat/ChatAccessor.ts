export type MessageType = 'msg' | 'dlt' | 'pvt' | 'adm' | 'ref' | 'bot';

export interface MessageRow {
	id: number;
	text: string;
	user_id: string;
	ip: string;
	asn: string;
	recipient_ip: string | null;
	type: MessageType;
	/** Unix seconds. */
	time: number;
	file: string | null;
	/** Caption printed under an attachment, e.g. '1920x1080 340 KB'. */
	filedata: string | null;
	image_width: number | null;
	image_height: number | null;
	thumb_width: number | null;
	thumb_height: number | null;
	avatar: string | null;
}

export interface NewMessage {
	text: string;
	userId: string;
	ip: string;
	asn: string;
}

/** Every read and write of the chat table; nothing else touches D1. */
export class ChatAccessor {
	public constructor(private readonly db: D1Database) {}

	public async add({ text, userId, ip, asn }: NewMessage): Promise<MessageRow> {
		const time = Math.floor(Date.now() / 1000);

		const row = await this.db
			.prepare('INSERT INTO messages (text, user_id, ip, asn, time) VALUES (?1, ?2, ?3, ?4, ?5) RETURNING *')
			.bind(text, userId, ip, asn, time)
			.first<MessageRow>();

		if (!row) {
			throw new Error('Insert returned no row.');
		}
		return row;
	}

	public async list(lastId: number, limit: number): Promise<MessageRow[]> {
		const { results } = await this.db
			.prepare('SELECT * FROM messages WHERE id > ?1 ORDER BY id ASC LIMIT ?2')
			.bind(lastId, limit)
			.all<MessageRow>();

		return results;
	}

	public async prune(keep: number): Promise<void> {
		await this.db.prepare('DELETE FROM messages WHERE id <= (SELECT MAX(id) FROM messages) - ?1').bind(keep).run();
	}
}
