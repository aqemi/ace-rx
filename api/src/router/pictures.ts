import { IttyRouter, error, type IRequest } from 'itty-router';
import { PictureStore } from '../chat/PictureStore';

export const pictureRouter = IttyRouter<IRequest, [Env, ExecutionContext]>({ base: '/pictures' });

/**
 * Only needed while attachments are served from the Worker. Point
 * `chat.image.baseUrl` at a public R2 domain and this route becomes dead code.
 */
pictureRouter.get('/:name', async ({ params }, env) => {
	const object = await new PictureStore(env.BUCKET).get(decodeURIComponent(params.name));
	if (!object) {
		return error(404);
	}

	const headers = new Headers();
	object.writeHttpMetadata(headers);
	headers.set('ETag', object.httpEtag);
	// The stored Content-Type is derived from the magic bytes, so refusing to let
	// a browser sniff past it is what keeps a polyglot upload inert.
	headers.set('X-Content-Type-Options', 'nosniff');

	return new Response(object.body, { headers });
});
