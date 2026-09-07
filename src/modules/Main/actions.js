import { CHAT_UPDATE } from '../../actionTypes';
import * as api from './api';

// Server event name → Redux action. One socket carries chat, playlist and
// presence, so adding a stream is one entry here.
const handlers = {
  'chat.message': (data) => ({ type: CHAT_UPDATE, data })
};

export function connect() {
  return (dispatch) => {
    api.connect((frame) => {
      // Unknown events are ignored: a server that gains a stream must not break
      // clients that predate it.
      const handler = handlers[frame.event];
      if (handler) {
        dispatch(handler(frame.data));
      } else {
        console.warn('Unknown socket frame', frame);
      }
    });
  };
}

export function disconnect() {
  return () => api.disconnect();
}
