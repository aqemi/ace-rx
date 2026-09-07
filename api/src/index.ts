import { AutoRouter, type IRequest } from 'itty-router';
import { router } from './router';
import { pictureRouter } from './router/pictures';

export { WebSocketHibernationServer } from './WebSocketHibernationServer';

/**
 * Attachments sit outside /api on purpose: they are bytes a browser loads
 * directly, and the path has to stay stable if they ever move to a public R2
 * domain — which then becomes a hostname change and nothing more.
 */
const root = AutoRouter<IRequest, [Env, ExecutionContext]>();

root.all('/pictures/*', pictureRouter.fetch);
root.all('*', router.fetch);

export default { ...root };
