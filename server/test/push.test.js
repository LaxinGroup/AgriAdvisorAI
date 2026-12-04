import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createPushSender } from '../push.js';

function fakeFetch(ticketsFor) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push({ url, body, headers: init.headers });
    return { ok: true, json: async () => ({ data: body.map(ticketsFor) }) };
  };
  return { requests, fetchImpl };
}

const token = (index) => `ExponentPushToken[device-${index}]`;

test('messages are sent to Expo in batches of 100 with the default channel', async () => {
  const { requests, fetchImpl } = fakeFetch(() => ({ status: 'ok', id: 'ticket' }));
  const send = createPushSender({ fetchImpl });
  await send(Array.from({ length: 150 }, (_, index) => ({ to: token(index), title: 'T', body: 'B', data: { a: 1 } })));

  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, 'https://exp.host/--/api/v2/push/send');
  assert.equal(requests[0].body.length, 100);
  assert.equal(requests[1].body.length, 50);
  assert.deepEqual(requests[0].body[0], {
    to: token(0), title: 'T', body: 'B', data: { a: 1 }, sound: 'default', channelId: 'default',
  });
});

test('invalid tokens are skipped and unregistered devices are reported', async () => {
  const removed = [];
  const { requests, fetchImpl } = fakeFetch((message) =>
    message.to === token(2)
      ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
      : { status: 'ok', id: 'ticket' });
  const send = createPushSender({ fetchImpl, onInvalidToken: async (value) => removed.push(value) });

  await send([
    { to: 'not-a-token', title: 'T', body: 'B' },
    { to: token(1), title: 'T', body: 'B' },
    { to: token(2), title: 'T', body: 'B' },
  ]);

  assert.equal(requests[0].body.length, 2);
  assert.deepEqual(removed, [token(2)]);
});

test('push failures are logged, never thrown', async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const send = createPushSender({ fetchImpl: async () => { throw new Error('network down'); } });
    await send([{ to: token(1), title: 'T', body: 'B' }]);
    const sendHttpError = createPushSender({ fetchImpl: async () => ({ ok: false, status: 500 }) });
    await sendHttpError([{ to: token(1), title: 'T', body: 'B' }]);
  } finally {
    console.error = originalError;
  }
});
