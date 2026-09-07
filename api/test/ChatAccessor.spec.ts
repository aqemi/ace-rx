import { env } from 'cloudflare:test';
import { describe, it, expect, beforeEach } from 'vitest';
import { ChatAccessor, type NewMessage } from '../src/chat/ChatAccessor';
import { IP, USER_ID } from './helpers';

// The one class that talks to D1, so it is exercised against a real database
// rather than a stub — the schema's constraints are half of what is under test.
const accessor = () => new ChatAccessor(env.DB);

function message(overrides: Partial<NewMessage> = {}): NewMessage {
	return { text: 'hello', userId: USER_ID, ip: IP, asn: '13335', ...overrides };
}

beforeEach(async () => {
	await env.DB.prepare('DELETE FROM messages').run();
});

describe('ChatAccessor', () => {
	// Exact rather than toMatchObject: this is the one place a real `SELECT *`
	// meets the MessageRow interface, so it is what pins the two together. A
	// column added, dropped or renamed in a migration fails here — and that is
	// what lets the other suites trust a hand-written row fixture.
	it('add returns the stored row in full, defaults included', async () => {
		const row = await accessor().add(message());

		expect(row).toEqual({
			id: expect.any(Number),
			text: 'hello',
			user_id: USER_ID,
			// Persisted for bans and flood scoring; ChatManager is what keeps them
			// off the wire.
			ip: IP,
			asn: '13335',
			recipient_ip: null,
			type: 'msg',
			time: expect.any(Number),
			file: null,
			filedata: null,
			image_width: null,
			image_height: null,
			thumb_width: null,
			thumb_height: null,
			avatar: null,
		});
		expect(row.id).toBeGreaterThan(0);
		expect(row.time).toBeCloseTo(Math.floor(Date.now() / 1000), -1);

		const withPicture = await accessor().add(
			message({
				picture: { file: 'abc.jpg', filedata: '800x600 98.50 kB', width: 800, height: 600, thumbWidth: 235, thumbHeight: 176 },
			}),
		);

		expect(withPicture).toMatchObject({
			file: 'abc.jpg',
			filedata: '800x600 98.50 kB',
			image_width: 800,
			image_height: 600,
			thumb_width: 235,
			thumb_height: 176,
		});
	});

	it('list returns rows after lastId, oldest first, capped at the limit', async () => {
		const [a, b] = [await accessor().add(message({ text: 'first' })), await accessor().add(message({ text: 'second' }))];
		await accessor().add(message({ text: 'third' }));

		expect((await accessor().list(0, 50)).map((m) => m.text)).toEqual(['first', 'second', 'third']);
		expect((await accessor().list(a.id, 50)).map((m) => m.text)).toEqual(['second', 'third']);
		expect((await accessor().list(0, 2)).map((m) => m.text)).toEqual(['first', 'second']);
		expect(await accessor().list(b.id, 1)).toHaveLength(1);
	});

	it('prune keeps the newest N and reports the attachments it orphaned', async () => {
		const picture = (file: string) => ({ file, filedata: '', width: 1, height: 1, thumbWidth: 1, thumbHeight: 1 });
		await accessor().add(message({ text: 'm0', picture: picture('old.jpg') }));
		for (let i = 1; i < 5; i++) await accessor().add(message({ text: `m${i}` }));

		// The DELETE ... RETURNING that hands PictureStore its cleanup list; rows
		// without an attachment contribute nothing.
		expect(await accessor().prune(2)).toEqual(['old.jpg']);
		expect((await accessor().list(0, 50)).map((m) => m.text)).toEqual(['m3', 'm4']);

		expect(await accessor().prune(50)).toEqual([]);
		expect((await accessor().list(0, 50)).map((m) => m.text)).toEqual(['m3', 'm4']);
	});
});
