import { AutoRouter, cors, error, type CorsOptions, type IRequest } from 'itty-router';
import { Config } from '../Config';
import { createApplication } from '../application';
import { chatRouter } from './chat';
import { CONNECTION_ID_HEADER, USER_ID_HEADER } from '../WebSocketHibernationServer';

function getCorsOptions(env: Env): CorsOptions {
	return new Config(env).cors;
}

export const router = AutoRouter<IRequest, [Env, ExecutionContext]>({
	base: '/api',
	before: [(request, env) => cors(getCorsOptions(env)).preflight(request)],
	finally: [(response, request, env) => cors(getCorsOptions(env)).corsify(response, request)],
	catch: (err) => {
		console.error(err);
		return error(500);
	},
});

router.get('/', async (request, env) => {
	if (request.headers.get('Upgrade') !== 'websocket') {
		return error(426, 'Expected Upgrade: websocket');
	}

	const { connectionManager, chatManager, user } = createApplication(request, env);

	const socketId = crypto.randomUUID();
	const headers = new Headers(request.headers);
	headers.set(CONNECTION_ID_HEADER, socketId);
	headers.set(USER_ID_HEADER, user.id);

	const response = await connectionManager.fetch(request.url, { headers });

	await connectionManager.sendToSocket(socketId, { event: 'chat.message', data: await chatManager.getMessages() });

	return response;
});

// Relative to the router's own base, so this mounts /api/chat.
router.all('/chat/*', chatRouter.fetch);
