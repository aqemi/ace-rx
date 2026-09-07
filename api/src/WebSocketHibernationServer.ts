import { DurableObject } from 'cloudflare:workers';

export type ServerEvent = { event: string; data: object | object[] };

export const CONNECTION_ID_HEADER = 'X-Connection-Id';
export const USER_ID_HEADER = 'X-User-Id';

/**
 * Holds every live socket so an update is one fan-out. Transport only: it
 * serialises whatever event it is handed and never inspects the payload.
 */
export class WebSocketHibernationServer extends DurableObject<Env> {
	// Keeps track of all WebSocket connections
	// When the DO hibernates, gets reconstructed in the constructor
	public sessions: Map<WebSocket, { [key: string]: string }>;

	public constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		this.sessions = new Map();

		// As part of constructing the Durable Object, we wake up any hibernating
		// WebSockets and place them back in the `sessions` map.
		this.ctx.getWebSockets().forEach((ws) => {
			const attachment = ws.deserializeAttachment();
			if (attachment) {
				this.sessions.set(ws, { ...attachment });
			}
		});

		// Application level auto response that does not wake hibernated WebSockets,
		// so idle connections survive proxy timeouts at no cost.
		this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
	}

	/**
	 * Reached via `stub.fetch()`, not RPC: a WebSocket cannot cross the RPC
	 * boundary, it has to ride back on a 101.
	 */
	public async fetch(request: Request): Promise<Response> {
		const webSocketPair = new WebSocketPair();
		const [client, server] = Object.values(webSocketPair);

		// Unlike `ws.accept()`, this marks the socket hibernatable: the object can
		// be evicted from memory while the connection stays open.
		this.ctx.acceptWebSocket(server);

		// `connectionId` addresses this tab alone — seeding a client that just
		// connected. `userId` addresses every tab one person has open, which is
		// what a private message needs.
		const session = {
			connectionId: request.headers.get(CONNECTION_ID_HEADER) ?? crypto.randomUUID(),
			userId: request.headers.get(USER_ID_HEADER) ?? '',
		};

		// Attached to the socket as well as mapped, so it can be restored when the
		// Durable Object wakes up.
		server.serializeAttachment(session);
		this.sessions.set(server, session);

		return new Response(null, {
			status: 101,
			webSocket: client,
		});
	}

	public broadcast(event: ServerEvent): void {
		this.send([...this.sessions.keys()], event);
	}

	public sendToSocket(connectionId: string, event: ServerEvent): void {
		this.send(this.socketsWhere('connectionId', connectionId), event);
	}

	public sendToUser(userId: string, event: ServerEvent): void {
		this.send(this.socketsWhere('userId', userId), event);
	}

	public count(): number {
		return this.sessions.size;
	}

	private socketsWhere(key: string, value: string): WebSocket[] {
		return [...this.sessions].filter(([, session]) => session[key] === value).map(([ws]) => ws);
	}

	private send(sockets: WebSocket[], event: ServerEvent): void {
		const payload = JSON.stringify(event);

		sockets.forEach((ws) => {
			try {
				ws.send(payload);
			} catch {
				// The socket can be mid-close before webSocketClose has run.
			}
		});
	}

	public async webSocketClose(ws: WebSocket): Promise<void> {
		// No close() call here. web_socket_auto_reply_to_close (default from
		// 2026-04-07) already sent the reciprocal frame before this fired, and
		// echoing the received code back breaks on a normal browser close: a peer
		// that closes without a status is reported as 1005, which is reserved and
		// illegal to send, so close() would throw and strand the session below.
		this.sessions.delete(ws);
	}

	public async webSocketError(ws: WebSocket): Promise<void> {
		this.sessions.delete(ws);
		ws.close(1011, 'Internal error');
	}
}
