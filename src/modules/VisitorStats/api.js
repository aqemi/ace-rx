import { CONTROL_ENDPOINT } from '../../config';

// eslint-disable-next-line import/prefer-default-export
export function stats({ days }) {
  return fetch(`${CONTROL_ENDPOINT}&act=visitor_stats&days=${days}`, {
    credentials: 'include'
  }).then((response) => {
    if (response.status >= 400) {
      throw new Error('Bad response from server');
    }
    return response.json();
  });
}
