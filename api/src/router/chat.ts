import { IttyRouter, error, status, type IRequest } from 'itty-router';
import { createApplication } from '../application';
import { EmptyMessageError } from '../chat/ChatManager';
import { InvalidImageError } from '../chat/ImageTransformer';

export const chatRouter = IttyRouter<IRequest, [Env, ExecutionContext]>({ base: '/api/chat' });

chatRouter.post('/', async (request, env) => {
	const form = await request.formData();
	const { chatManager } = createApplication(request, env);

	// The field name the legacy API used, and the one the client still sends.
	const file = form.get('filedata');

	try {
		await chatManager.post(String(form.get('text') ?? ''), file instanceof File ? file : null);
		return status(200);
	} catch (cause) {
		if (cause instanceof EmptyMessageError || cause instanceof InvalidImageError) {
			return error(400, cause.message);
		}
		throw cause;
	}
});
