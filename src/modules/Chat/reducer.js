import { updateState, union, unionBy } from '../../utils';
import {
  CHAT_UPDATE,
  CHAT_LOG,
  CHAT_LOG_LOADED,
  IGNORE_ADD,
  IGNORE_CLEAR,
  IGNORE_LOAD
} from '../../actionTypes';

import { REPLY_REGEXP } from '../../constants';

const emptyFeed = {
  messages: [],
  loaded: false,
  lastMessageId: 0,
  replies: {}
};

const initialState = {
  ...emptyFeed,
  ignoreList: [],
  logDate: null,
  live: null
};

const pickFeed = ({
  messages, loaded, lastMessageId, replies
}) => ({
  messages, loaded, lastMessageId, replies
});

function mergeFeed(feed, data, ignoreList) {
  const lastMessage = data.slice(-1).pop();

  const deleteIds = new Set(
    data.filter((msg) => msg.type === 'dlt').map((msg) => String(msg.text))
  );
  // Filter ignored, system, and deleted messages
  const messages = data.filter(
    (msg) => msg.type !== 'dlt' && !deleteIds.has(String(msg.id)) && !ignoreList.includes(msg.userId)
  );

  // Genetare "answers"
  const replies = messages.reduce((acc, message) => {
    const targetId = message.id;
    const matches = message.text.match(REPLY_REGEXP) || [];

    matches.slice(0, 6).forEach((match) => {
      const sourceId = match.replace('@', '');
      // merge existing replies, replies parsed in previous iteration and just parsed reply
      acc[sourceId] = union(feed.replies[sourceId], acc[sourceId], [targetId]);
    });

    return acc;
  }, {});

  return {
    loaded: true,
    lastMessageId: lastMessage ? Number(lastMessage.id) : feed.lastMessageId,
    messages: unionBy(feed.messages, messages, 'id').filter((m) => !deleteIds.has(String(m.id))),
    replies: updateState(feed.replies, replies)
  };
}

export default function (state = initialState, action) {
  const { data, type } = action;

  switch (type) {
    case CHAT_UPDATE:
      // Displaying a log: keep the live feed building out of sight.
      if (state.logDate) {
        return updateState(state, {
          live: mergeFeed(state.live ?? emptyFeed, data, state.ignoreList)
        });
      }
      return updateState(state, mergeFeed(state, data, state.ignoreList));

    case CHAT_LOG_LOADED:
      return updateState(state, mergeFeed(state, data, state.ignoreList));

    case IGNORE_ADD: {
      const targetUserId = data;
      const ignoredIds = new Set(
        state.messages.filter((msg) => msg.userId === targetUserId).map((msg) => String(msg.id))
      );

      const replies = Object.entries(state.replies).reduce((acc, [sourceId, targetIds]) => {
        if (ignoredIds.has(String(sourceId))) {
          return acc;
        }
        const filtered = targetIds.filter((targetId) => !ignoredIds.has(String(targetId)));
        if (filtered.length) {
          acc[sourceId] = filtered;
        }
        return acc;
      }, {});

      return updateState(state, {
        messages: state.messages.filter((msg) => msg.userId !== targetUserId),
        ignoreList: [...state.ignoreList, targetUserId],
        replies
      });
    }

    case IGNORE_CLEAR:
      return updateState(state, {
        ignoreList: []
      });

    case IGNORE_LOAD:
      return updateState(state, {
        ignoreList: data || []
      });

    case CHAT_LOG:
      return data
        ? updateState(state, {
          ...emptyFeed,
          logDate: data,
          live: state.logDate ? state.live : pickFeed(state)
        })
        : updateState(state, { ...(state.live ?? emptyFeed), logDate: null, live: null });

    default:
      return state;
  }
}
