// Sends push notifications through Expo's push service.
// Docs: https://docs.expo.dev/push-notifications/sending-notifications/
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const MAX_MESSAGES_PER_REQUEST = 100; // Expo's limit per request.
const REQUEST_TIMEOUT_MS = 15_000;

export const PUSH_TOKEN_PATTERN = /^Expo(nent)?PushToken\[[^\]\s]{1,200}\]$/;

// Returns send(messages). Each message: { to, title, body, data }.
// `onInvalidToken(token)` is called for tokens Expo reports as no longer registered.
// Errors are logged, never thrown: a failed push must not fail the request that caused it.
export function createPushSender({ fetchImpl = fetch, onInvalidToken = async () => {} } = {}) {
  return async function send(messages) {
    const valid = messages.filter((message) => PUSH_TOKEN_PATTERN.test(message.to));
    for (let start = 0; start < valid.length; start += MAX_MESSAGES_PER_REQUEST) {
      const batch = valid.slice(start, start + MAX_MESSAGES_PER_REQUEST).map((message) => ({
        to: message.to,
        title: message.title,
        body: message.body,
        data: message.data ?? {},
        sound: 'default',
        channelId: 'default',
      }));

      try {
        const response = await fetchImpl(EXPO_PUSH_URL, {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'accept-encoding': 'gzip, deflate',
            'content-type': 'application/json',
          },
          body: JSON.stringify(batch),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) {
          console.error(`Push request failed with HTTP ${response.status}.`);
          continue;
        }

        const tickets = (await response.json())?.data ?? [];
        for (const [index, ticket] of tickets.entries()) {
          if (ticket?.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
            await onInvalidToken(batch[index].to);
          } else if (ticket?.status === 'error') {
            console.error('Push ticket error:', ticket.details?.error ?? ticket.message);
          }
        }
      } catch (error) {
        console.error('Push sending failed.', error?.message);
      }
    }
  };
}
