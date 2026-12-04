import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';

import { createApp } from '../index.js';
import { CLOSED_REQUEST_RETENTION, cleanUpClosedSupportRequests } from '../support.js';

// In-memory stand-in for the support parts of the database.
class MemorySupportRepository {
  curators = new Set(['curator-1', 'curator-2']);
  requests = new Map();
  messages = [];
  tokens = new Map(); // token -> userId
  languages = new Map([['user-a', 'fr']]);

  async isCurator(userId) {
    return this.curators.has(userId);
  }

  async createSupportRequest({ ownerId, origin, aiReason, language, message }) {
    const request = {
      id: randomUUID(),
      owner_id: ownerId,
      status: 'waiting',
      origin,
      ai_reason: aiReason,
      language,
      created_at: new Date().toISOString(),
      last_message_at: new Date().toISOString(),
    };
    this.requests.set(request.id, request);
    this.messages.push({ id: randomUUID(), request_id: request.id, sender_id: ownerId, sender_role: 'user', body: message, created_at: new Date().toISOString() });
    return request;
  }

  async listSupportRequests({ ownerId }) {
    return [...this.requests.values()]
      .filter((request) => ownerId === null || request.owner_id === ownerId)
      .map((request) => ({
        ...request,
        question: this.messages.find((message) => message.request_id === request.id)?.body,
        requester_name: `Name of ${request.owner_id}`,
        requester_email: `${request.owner_id}@example.org`,
      }));
  }

  async getSupportRequest(id) {
    const request = this.requests.get(id);
    return request
      ? { ...request, requester_name: `Name of ${request.owner_id}`, requester_email: `${request.owner_id}@example.org` }
      : null;
  }

  async listSupportMessages(requestId) {
    return this.messages.filter((message) => message.request_id === requestId);
  }

  async addSupportMessage({ requestId, senderId, senderRole, body, status }) {
    const message = { id: randomUUID(), request_id: requestId, sender_id: senderId, sender_role: senderRole, body, created_at: new Date().toISOString() };
    this.messages.push(message);
    this.requests.get(requestId).status = status;
    return message;
  }

  async setSupportStatus(id, status) {
    const request = this.requests.get(id);
    if (!request) return false;
    request.status = status;
    return true;
  }

  async savePushToken(token, userId) {
    this.tokens.set(token, userId);
  }

  async deletePushToken(token, userId) {
    if (this.tokens.get(token) === userId) this.tokens.delete(token);
  }

  async deleteInvalidPushToken(token) {
    this.tokens.delete(token);
  }

  async listCuratorPushTargets() {
    return [...this.tokens].filter(([, userId]) => this.curators.has(userId))
      .map(([token, userId]) => ({ token, language: this.languages.get(userId) ?? 'en' }));
  }

  async listUserPushTargets(userId) {
    return [...this.tokens].filter(([, owner]) => owner === userId)
      .map(([token]) => ({ token, language: this.languages.get(userId) ?? 'en' }));
  }
}

const repository = new MemorySupportRepository();
const pushed = [];
const app = createApp({
  authUrl: 'http://localhost:3000/auth',
  verifyToken: async (token) => ({ sub: token }), // the bearer token is the user ID in tests
  repository,
  generateAnswer: null,
  embedder: null,
  sendPush: async (messages) => {
    pushed.push(...messages);
  },
});
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function call(userId, method, path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${userId}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const CURATOR_TOKEN = 'ExponentPushToken[curator-device]';
const USER_TOKEN = 'ExponentPushToken[user-a-device]';

test('me reports whether the user is a curator', async () => {
  assert.deepEqual((await call('curator-1', 'GET', '/api/me')).body, { isCurator: true });
  assert.deepEqual((await call('user-a', 'GET', '/api/me')).body, { isCurator: false });
});

test('push tokens are validated, saved, and removed only by their owner', async () => {
  assert.equal((await call('user-a', 'POST', '/api/push-tokens', { token: 'not-a-token' })).status, 400);
  assert.equal((await call('user-a', 'POST', '/api/push-tokens', { token: USER_TOKEN })).status, 204);
  assert.equal((await call('curator-1', 'POST', '/api/push-tokens', { token: CURATOR_TOKEN })).status, 204);

  await call('user-b', 'DELETE', '/api/push-tokens', { token: USER_TOKEN });
  assert.equal(repository.tokens.get(USER_TOKEN), 'user-a');
});

let requestId;

test('a user request from the assistant is saved and curators get a preview push', async () => {
  pushed.length = 0;
  const long = `What is the relocation allowance for staff moving provinces? ${'More detail. '.repeat(20)}`;
  const { status, body } = await call('user-a', 'POST', '/api/support/requests', {
    message: long,
    origin: 'assistant',
    aiReason: 'no_match',
    language: 'fr',
  });

  assert.equal(status, 201);
  assert.equal(body.request.status, 'waiting');
  assert.equal(body.request.aiReason, 'no_match');
  assert.equal('requester' in body.request, false);
  requestId = body.request.id;

  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].to, CURATOR_TOKEN);
  assert.equal(pushed[0].title, 'New support question');
  assert.ok(pushed[0].body.startsWith('What is the relocation allowance'));
  assert.ok(pushed[0].body.length <= 100);
  assert.deepEqual(pushed[0].data, { supportRequestId: requestId });
});

test('new requests are validated', async () => {
  assert.equal((await call('user-a', 'POST', '/api/support/requests', { message: '  ' })).status, 400);
  assert.equal((await call('user-a', 'POST', '/api/support/requests', { message: 'Hi', origin: 'assistant' })).status, 400);
  assert.equal((await call('user-a', 'POST', '/api/support/requests', { message: 'Hi', origin: 'direct', aiReason: 'no_match' })).status, 400);
  assert.equal((await call('user-a', 'POST', '/api/support/requests', { message: 'Hi', language: 'de' })).status, 400);
  assert.equal((await call('user-a', 'POST', '/api/support/requests', { message: 'x'.repeat(4001) })).status, 400);
});

test('users see only their own requests; curators see all with who asked', async () => {
  await call('user-b', 'POST', '/api/support/requests', { message: 'A direct question', language: 'en' });

  const own = (await call('user-a', 'GET', '/api/support/requests')).body;
  assert.equal(own.isCurator, false);
  assert.equal(own.requests.length, 1);
  assert.equal('requester' in own.requests[0], false);

  const inbox = (await call('curator-2', 'GET', '/api/support/requests')).body;
  assert.equal(inbox.isCurator, true);
  assert.equal(inbox.requests.length, 2);
  assert.deepEqual(inbox.requests[0].requester, { name: 'Name of user-a', email: 'user-a@example.org' });
});

test('another user cannot read or write in someone else\'s request', async () => {
  assert.equal((await call('user-b', 'GET', `/api/support/requests/${requestId}`)).status, 404);
  assert.equal((await call('user-b', 'POST', `/api/support/requests/${requestId}/messages`, { message: 'Hi' })).status, 404);
  assert.equal((await call('user-a', 'GET', '/api/support/requests/not-a-uuid')).status, 400);
});

test('a curator reply marks it answered and pushes to the user in their language without content', async () => {
  pushed.length = 0;
  const { status, body } = await call('curator-1', 'POST', `/api/support/requests/${requestId}/messages`, {
    message: 'The allowance is described in the HR policy, section 4.',
  });

  assert.equal(status, 201);
  assert.equal(body.status, 'answered');
  assert.equal(body.message.senderRole, 'curator');
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].to, USER_TOKEN);
  assert.equal(pushed[0].title, 'Assistance AgriAdvisor');
  assert.equal(pushed[0].body, 'Vous avez une nouvelle réponse.');
  assert.doesNotMatch(pushed[0].body, /HR policy/);

  const thread = (await call('user-a', 'GET', `/api/support/requests/${requestId}`)).body;
  assert.equal(thread.request.status, 'answered');
  assert.deepEqual(thread.messages.map((message) => [message.senderRole, message.mine]), [['user', true], ['curator', false]]);
  assert.equal('sender_id' in thread.messages[0], false);
});

test('cleanup deletes closed requests older than 1 month and never throws', async () => {
  const calls = [];
  const logs = [];
  const log = { info: (message) => logs.push(message), error: (message) => logs.push(message) };

  const deleted = await cleanUpClosedSupportRequests(
    { deleteStaleClosedSupportRequests: async (period) => { calls.push(period); return 3; } },
    log,
  );
  assert.equal(CLOSED_REQUEST_RETENTION, '1 month');
  assert.deepEqual(calls, ['1 month']);
  assert.equal(deleted, 3);
  assert.match(logs[0], /Deleted 3 closed support request/);

  const failed = await cleanUpClosedSupportRequests(
    { deleteStaleClosedSupportRequests: async () => { throw new Error('database down'); } },
    log,
  );
  assert.equal(failed, 0);
  assert.match(logs[1], /cleanup failed/i);
});

test('only curators can close, and a user message reopens a closed request', async () => {
  assert.equal((await call('user-a', 'POST', `/api/support/requests/${requestId}/close`)).status, 403);
  assert.deepEqual((await call('curator-2', 'POST', `/api/support/requests/${requestId}/close`)).body, { status: 'closed' });

  pushed.length = 0;
  const { body } = await call('user-a', 'POST', `/api/support/requests/${requestId}/messages`, { message: 'One more question.' });
  assert.equal(body.status, 'waiting');
  assert.equal(pushed[0].title, 'New message from a user');
  assert.equal(pushed[0].to, CURATOR_TOKEN);
});
