import {
  CHAT_LOG,
  CHAT_LOG_LOADED,
  POSTAREA_SET_UPLOADING,
  POSTAREA_SET_MESSAGE,
  SNACKBAR_OPEN,
  IGNORE_ADD,
  IGNORE_CLEAR,
  IGNORE_LOAD
} from '../../actionTypes';

import * as api from './api';
import { getAvatar } from '../../utils/avatarStore';
import { close as closeLogPicker } from '../LogPicker/slice';

export function send(message, file) {
  return async (dispatch) => {
    if (!message && !file) {
      return;
    }

    dispatch({ type: POSTAREA_SET_UPLOADING, data: true });

    let avatar = null;
    try {
      avatar = await getAvatar();
    } catch (error) {
      console.error(error);
    }

    let response;
    try {
      response = await api.post(message, file, avatar);
    } catch (error) {
      dispatch({ type: POSTAREA_SET_UPLOADING, data: false });
      let alert;
      if (error instanceof api.ServerError) {
        alert = error.message;
      } else if (/Turnstile/i.test(error?.message || '')) {
        alert = 'Не удалось пройти проверку. Обновите страницу.';
      } else {
        alert = 'Проблемы с соединением';
      }

      dispatch({ type: SNACKBAR_OPEN, data: alert });
      throw error;
    }

    if (response) {
      let alert;
      try {
        const json = JSON.parse(response);
        alert = json.msg;
      } catch {
        alert = response;
      }

      if (alert) {
        dispatch({ type: SNACKBAR_OPEN, data: alert });
        dispatch({ type: POSTAREA_SET_UPLOADING, data: false });
        throw new Error(alert);
      }
    }

    dispatch({ type: POSTAREA_SET_MESSAGE, data: '' });
    dispatch({ type: POSTAREA_SET_UPLOADING, data: false });
  };
}

export function ignoreAdd(messageId) {
  return (dispatch, getState) => {
    const targetUserId = getState().chat.messages.find((msg) => msg.id === messageId).userId;

    dispatch({ type: IGNORE_ADD, data: targetUserId });
    dispatch({
      type: SNACKBAR_OPEN,
      data: {
        message: `Автор поста #${messageId} добавлен в игнор`,
        actionType: IGNORE_CLEAR,
        actionLabel: 'Очистить игнор'
      }
    });
  };
}

export function ignoreClear() {
  // Persistence + the confirmation toast are handled by the ignore middleware.
  return { type: IGNORE_CLEAR };
}

export function ignoreLoad() {
  const ignoreList = JSON.parse(localStorage.getItem('ignoreList'));
  return { type: IGNORE_LOAD, data: ignoreList };
}

export function control(method, messageId, params) {
  return (dispatch) => {
    api.control(method, messageId, params)
      .then((response) => {
        if (response) {
          dispatch({
            type: SNACKBAR_OPEN,
            data: response
          });
        }
      })
      .catch(console.log);
  };
}

export function loadLog(date) {
  return (dispatch) => {
    dispatch({ type: CHAT_LOG, data: date });

    api.loadLog(date)
      .then((response) => {
        let data;
        try {
          data = JSON.parse(response);
        } catch {
          data = response;
        }

        if (Array.isArray(data)) {
          // Logs still come from the legacy PHP API, which names the poster user_id.
          const messages = data.map(({ user_id: userId, ...msg }) => ({ ...msg, userId }));
          dispatch({ type: CHAT_LOG_LOADED, data: messages });
        } else {
          dispatch({ type: SNACKBAR_OPEN, data: data.msg || data });
        }
      })
      .catch(console.error);
  };
}

export function exitLog() {
  return (dispatch) => {
    dispatch({ type: CHAT_LOG, data: null });
    dispatch(closeLogPicker());
  };
}
