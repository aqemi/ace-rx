import { IttyRouter, error, status, type IRequest } from 'itty-router';
import { createApplication } from '../application';
import { EmptyMessageError } from '../chat/ChatManager';

export const chatRouter = IttyRouter<IRequest, [Env, ExecutionContext]>({ base: '/api/chat' });

chatRouter.post('/', async (request, env) => {
	const form = await request.formData();
	const { chatManager } = createApplication(request, env);

	try {
		await chatManager.post(String(form.get('text') ?? ''));
		return status(200);
	} catch (cause) {
		if (cause instanceof EmptyMessageError) {
			return error(400, cause.message);
		}
		throw cause;
	}
});
