import { Config } from './Config';
import { User } from './User';
import { ChatAccessor } from './chat/ChatAccessor';
import { ChatManager } from './chat/ChatManager';
import { MessageParser } from './chat/MessageParser';
import { ImageTransformer } from './chat/ImageTransformer';
import { PictureStore } from './chat/PictureStore';
import type { WebSocketHibernationServer } from './WebSocketHibernationServer';

export interface Application {
	chatManager: ChatManager;
	connectionManager: DurableObjectStub<WebSocketHibernationServer>;
	user: User;
}

export function createApplication(request: Request, env: Env): Application {
	const config = new Config(env);
	const db = env.DB;
	const user = new User(request, config);

	const connectionManager = env.WEBSOCKET_HIBERNATION_SERVER.getByName('WEBSOCKET_HIBERNATION_SERVER');

	const chatAccessor = new ChatAccessor(db);
	const messageParser = new MessageParser(config);
	const imageTransformer = new ImageTransformer(config);
	const pictureStore = new PictureStore(env.BUCKET);
	const chatManager = new ChatManager(
		chatAccessor,
		config,
		messageParser,
		user,
		connectionManager,
		imageTransformer,
		pictureStore,
	);

	return {
		chatManager,
		connectionManager,
		user,
	};
}
