// Support requests: users ask for help, curators answer. Rules:
// - users see and write only in their own requests; curators see and answer all;
// - a user message sets status "waiting" (and reopens a closed request);
// - a curator message sets "answered"; only curators can close.
export class SupportError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'SupportError';
    this.status = status;
  }
}

// Closed requests with no activity for this long are deleted (owner's decision, 2026-11-26).
export const CLOSED_REQUEST_RETENTION = '1 month';
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;

const MAX_MESSAGE_LENGTH = 4000;
const PREVIEW_LENGTH = 100;
const LANGUAGES = new Set(['en', 'afr', 'es', 'fr']);
const ORIGINS = new Set(['assistant', 'direct']);
const AI_REASONS = new Set(['no_match', 'partial', 'eligibility']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PUSH_TEXT = {
  en: {
    newRequest: 'New support question',
    newUserMessage: 'New message from a user',
    replyTitle: 'AgriAdvisor support',
    replyBody: 'You have a new reply.',
  },
  afr: {
    newRequest: 'Nuwe ondersteuningsvraag',
    newUserMessage: '\'n Nuwe boodskap van \'n gebruiker',
    replyTitle: 'AgriAdvisor-ondersteuning',
    replyBody: 'Jy het \'n nuwe antwoord.',
  },
  es: {
    newRequest: 'Nueva pregunta de soporte',
    newUserMessage: 'Nuevo mensaje de un usuario',
    replyTitle: 'Soporte de AgriAdvisor',
    replyBody: 'Tienes una nueva respuesta.',
  },
  fr: {
    newRequest: 'Nouvelle question d’assistance',
    newUserMessage: 'Nouveau message d’un utilisateur',
    replyTitle: 'Assistance AgriAdvisor',
    replyBody: 'Vous avez une nouvelle réponse.',
  },
};

function pushText(language) {
  return PUSH_TEXT[language] ?? PUSH_TEXT.en;
}

function preview(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > PREVIEW_LENGTH ? `${clean.slice(0, PREVIEW_LENGTH - 1)}…` : clean;
}

function validateMessage(value) {
  const message = typeof value === 'string' ? value.trim() : '';
  if (!message) throw new SupportError('Write a message before sending.');
  if (message.length > MAX_MESSAGE_LENGTH) {
    throw new SupportError(`Messages must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);
  }
  return message;
}

function validateRequestId(id) {
  if (!UUID_PATTERN.test(String(id))) throw new SupportError('The support request ID is invalid.');
  return id;
}

// Deletes closed requests older than the retention period. Never throws.
export async function cleanUpClosedSupportRequests(repository, log = console) {
  try {
    const deleted = await repository.deleteStaleClosedSupportRequests(CLOSED_REQUEST_RETENTION);
    if (deleted > 0) log.info(`Deleted ${deleted} closed support request(s) older than ${CLOSED_REQUEST_RETENTION}.`);
    return deleted;
  } catch (error) {
    log.error('Support cleanup failed.', error?.message);
    return 0;
  }
}

// Runs the cleanup now and then every 6 hours. Returns a function that stops it.
export function scheduleSupportCleanup(repository) {
  void cleanUpClosedSupportRequests(repository);
  const timer = setInterval(() => void cleanUpClosedSupportRequests(repository), CLEANUP_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}

export function validateNewRequest(body) {
  const message = validateMessage(body?.message);
  const origin = body?.origin ?? 'direct';
  if (!ORIGINS.has(origin)) throw new SupportError('The request origin is invalid.');
  const aiReason = body?.aiReason ?? null;
  if (origin === 'assistant' ? !AI_REASONS.has(aiReason) : aiReason !== null) {
    throw new SupportError('The AI reason is invalid.');
  }
  const language = body?.language ?? 'en';
  if (!LANGUAGES.has(language)) throw new SupportError('The language is invalid.');
  return { message, origin, aiReason, language };
}

export function createSupportService({ repository, sendPush }) {
  async function notifyCurators(kind, requestId, text) {
    const targets = await repository.listCuratorPushTargets();
    await sendPush(targets.map((target) => ({
      to: target.token,
      title: pushText(target.language)[kind],
      body: preview(text),
      data: { supportRequestId: requestId },
    })));
  }

  async function notifyOwner(ownerId, requestId) {
    const targets = await repository.listUserPushTargets(ownerId);
    await sendPush(targets.map((target) => ({
      to: target.token,
      title: pushText(target.language).replyTitle,
      body: pushText(target.language).replyBody,
      data: { supportRequestId: requestId },
    })));
  }

  // Returns the request if this user may see it, otherwise throws 404 (no hint it exists).
  async function loadVisibleRequest(userId, requestId) {
    validateRequestId(requestId);
    const [request, isCurator] = await Promise.all([
      repository.getSupportRequest(requestId),
      repository.isCurator(userId),
    ]);
    if (!request || (!isCurator && request.owner_id !== userId)) {
      throw new SupportError('The support request was not found.', 404);
    }
    return { request, isCurator };
  }

  return {
    async create(userId, body) {
      const input = validateNewRequest(body);
      const request = await repository.createSupportRequest({ ownerId: userId, ...input });
      await notifyCurators('newRequest', request.id, input.message);
      return request;
    },

    async list(userId) {
      const isCurator = await repository.isCurator(userId);
      const requests = await repository.listSupportRequests({ ownerId: isCurator ? null : userId });
      return { isCurator, requests };
    },

    async get(userId, requestId) {
      const { request, isCurator } = await loadVisibleRequest(userId, requestId);
      const messages = await repository.listSupportMessages(requestId);
      return { isCurator, request, messages };
    },

    async reply(userId, requestId, body) {
      const message = validateMessage(body?.message);
      const { request, isCurator } = await loadVisibleRequest(userId, requestId);
      const senderRole = isCurator ? 'curator' : 'user';
      const status = isCurator ? 'answered' : 'waiting';
      const saved = await repository.addSupportMessage({
        requestId,
        senderId: userId,
        senderRole,
        body: message,
        status,
      });

      if (isCurator) await notifyOwner(request.owner_id, requestId);
      else await notifyCurators('newUserMessage', requestId, message);
      return { message: saved, status };
    },

    async close(userId, requestId) {
      validateRequestId(requestId);
      if (!(await repository.isCurator(userId))) {
        throw new SupportError('Curator access is required.', 403);
      }
      const closed = await repository.setSupportStatus(requestId, 'closed');
      if (!closed) throw new SupportError('The support request was not found.', 404);
      return { status: 'closed' };
    },
  };
}
