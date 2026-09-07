import { env, runInDurableObject, evictDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import {
	CONNECTION_ID_HEADER,
	USER_ID_HEADER,
	type ServerEvent,
	type WebSocketHibernationServer,
} from '../src/WebSocketHibernationServer';

// Inferring the stub's RPC generic through runInDurableObject exceeds tsc's
// instantiation depth, so pin the signature once instead of per call site.
const inRoom = runInDurableObject as unknown as (
	stub: DurableObjectStub,
	fn: (instance: WebSocketHibernationServer) => void | Promise<void>,
) => Promise<void>;

const room = (name: string) => env.WEBSOCKET_HIBERNATION_SERVER.get(env.WEBSOCKET_HIBERNATION_SERVER.idFromName(name));

async function open(stub: DurableObjectStub, session: { connectionId?: string; userId?: string } = {}) {
	const headers: Record<string, string> = { Upgrade: 'websocket' };
	if (session.connectionId) headers[CONNECTION_ID_HEADER] = session.connectionId;
	if (session.userId) headers[USER_ID_HEADER] = session.userId;

	const response = await stub.fetch(new Request('https://example.com/api', { headers }));
	const socket = response.webSocket!;
	socket.accept();
	return { response, socket };
}

const event: ServerEvent = { event: 'chat.message', data: [] };

describe('WebSocketHibernationServer', () => {
	it('answers an upgrade with a 101 and a live socket', async () => {
		const { response } = await open(room('upgrade-room'));

		expect(response.status).toBe(101);
	});

	it('reports zero connections for a fresh room', async () => {
		await inRoom(room('empty-room'), (instance) => {
			expect(instance.count()).toBe(0);
		});
	});

	it('accepts a socket and broadcasts to it', async () => {
		const stub = room('broadcast-room');
		const { socket } = await open(stub);
		const received = new Promise<string>((resolve) => socket.addEventListener('message', (e) => resolve(e.data as string)));

		await inRoom(stub, (instance) => {
			expect(instance.count()).toBe(1);
			instance.broadcast({ event: 'chat.message', data: [{ text: 'pushed' }] });
		});

		// One socket carries every stream, so frames are tagged by event.
		expect(JSON.parse(await received)).toMatchObject({ event: 'chat.message', data: [{ text: 'pushed' }] });
	});

	it('reaches every tab one person has open, and no one else', async () => {
		const stub = room('sessions-room');
		const alice1 = await open(stub, { connectionId: 'a1', userId: 'alice' });
		const alice2 = await open(stub, { connectionId: 'a2', userId: 'alice' });
		const bob = await open(stub, { connectionId: 'b1', userId: 'bob' });

		const seen: string[] = [];
		alice1.socket.addEventListener('message', () => seen.push('a1'));
		alice2.socket.addEventListener('message', () => seen.push('a2'));
		bob.socket.addEventListener('message', () => seen.push('b1'));

		await inRoom(stub, (instance) => instance.sendToUser('alice', event));
		await scheduler.wait(50);

		expect(seen.sort()).toEqual(['a1', 'a2']);
	});

	it('sendToSocket reaches only the named tab', async () => {
		const stub = room('single-tab-room');
		const first = await open(stub, { connectionId: 'only-me', userId: 'carol' });
		const second = await open(stub, { connectionId: 'other', userId: 'carol' });

		const seen: string[] = [];
		first.socket.addEventListener('message', () => seen.push('only-me'));
		second.socket.addEventListener('message', () => seen.push('other'));

		await inRoom(stub, (instance) => instance.sendToSocket('only-me', event));
		await scheduler.wait(50);

		expect(seen).toEqual(['only-me']);
	});

	it('mints a connection id when the caller supplies none', async () => {
		const stub = room('anonymous-room');
		await open(stub);

		await inRoom(stub, (instance) => {
			const [session] = [...instance.sessions.values()];
			expect(session.connectionId).toMatch(/^[0-9a-f-]{36}$/);
			expect(session.userId).toBe('');
		});
	});

	it("answers 'ping' with 'pong' without waking the object", async () => {
		const { socket } = await open(room('heartbeat-room'));
		const reply = new Promise<string>((resolve) => socket.addEventListener('message', (e) => resolve(e.data as string)));

		socket.send('ping');

		expect(await reply).toBe('pong');
	});

	// Driven from the client rather than by calling webSocketClose() directly:
	// the codes a real peer produces are the whole point. A browser tab closing
	// sends no status, which arrives as the reserved code 1005 — echoing that
	// back throws, and the session was never removed.
	it.each([
		['no status, as a closing browser tab sends', undefined, undefined],
		['an explicit going-away code', 1001, 'navigating'],
	])('drops the session when a client closes with %s', async (_label, code, reason) => {
		const stub = room(`closing-${crypto.randomUUID()}`);
		const { socket } = await open(stub, { connectionId: 'closing', userId: 'dave' });
		await inRoom(stub, (instance) => expect(instance.count()).toBe(1));

		socket.close(code, reason);
		await scheduler.wait(200);

		await inRoom(stub, (instance) => expect(instance.count()).toBe(0));
	});

	// The whole point of acceptWebSocket + serializeAttachment: the object is
	// evicted from memory while sockets stay open, and the constructor rebuilds
	// `sessions` from ctx.getWebSockets(). Without forcing an eviction that
	// restore path never runs, so every other test here would pass even if
	// deserializeAttachment were broken.
	describe('across hibernation', () => {
		it('rebuilds the sessions map from the socket attachments', async () => {
			const stub = room(`hibernate-${crypto.randomUUID()}`);
			await open(stub, { connectionId: 'h1', userId: 'frank' });
			await open(stub, { connectionId: 'h2', userId: 'grace' });

			await evictDurableObject(stub, { webSockets: 'hibernate' });

			await inRoom(stub, (instance) => {
				expect(instance.count()).toBe(2);
				expect([...instance.sessions.values()].sort((a, b) => a.connectionId.localeCompare(b.connectionId))).toEqual([
					{ connectionId: 'h1', userId: 'frank' },
					{ connectionId: 'h2', userId: 'grace' },
				]);
			});
		});

		it('still routes to one user after waking', async () => {
			const stub = room(`hibernate-route-${crypto.randomUUID()}`);
			const frank = await open(stub, { connectionId: 'h1', userId: 'frank' });
			const grace = await open(stub, { connectionId: 'h2', userId: 'grace' });

			await evictDurableObject(stub, { webSockets: 'hibernate' });

			const seen: string[] = [];
			frank.socket.addEventListener('message', () => seen.push('frank'));
			grace.socket.addEventListener('message', () => seen.push('grace'));

			await inRoom(stub, (instance) => instance.sendToUser('frank', event));
			await scheduler.wait(50);

			expect(seen).toEqual(['frank']);
		});

		it('keeps answering the heartbeat without waking, since auto-response is re-registered', async () => {
			const stub = room(`hibernate-ping-${crypto.randomUUID()}`);
			const { socket } = await open(stub);

			await evictDurableObject(stub, { webSockets: 'hibernate' });

			const reply = new Promise<string>((resolve) => socket.addEventListener('message', (e) => resolve(e.data as string)));
			socket.send('ping');

			expect(await reply).toBe('pong');
		});
	});

	it('drops the session when a socket errors', async () => {
		const stub = room('erroring-room');
		await open(stub, { connectionId: 'broken', userId: 'erin' });

		await inRoom(stub, async (instance) => {
			const socket = [...instance.sessions].find(([, s]) => s.connectionId === 'broken')![0];

			await instance.webSocketError(socket);

			expect(instance.count()).toBe(0);
		});
	});
});
