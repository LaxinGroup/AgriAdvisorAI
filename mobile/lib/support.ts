import { useEffect, useState } from 'react';

import type { SupportedLocale } from '@/lib/assistant';
import { getAccessToken } from '@/lib/auth';
import { API_BASE_URL } from '@/lib/config';
import { TranslatableError } from '@/lib/translations';

export type SupportStatus = 'waiting' | 'answered' | 'closed';
export type SupportAiReason = 'no_match' | 'partial' | 'eligibility';

export type SupportRequest = {
  id: string;
  status: SupportStatus;
  origin: 'assistant' | 'direct';
  aiReason: SupportAiReason | null;
  language: SupportedLocale;
  createdAt: string;
  lastMessageAt: string;
  question?: string;
  // Only present for curators.
  requester?: { name: string | null; email: string | null };
};

export type SupportMessage = {
  id: string;
  senderRole: 'user' | 'curator';
  body: string;
  createdAt: string;
  mine: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAccessToken();
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...init.headers,
      },
    });
  } catch {
    throw new TranslatableError('error.supportUnavailable');
  }

  if (response.status === 204) return undefined as T;
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new TranslatableError('error.supportInvalidResponse');
  }
  if (!response.ok) {
    throw isRecord(payload) && typeof payload.error === 'string'
      ? new Error(payload.error)
      : new TranslatableError('error.supportInvalidResponse');
  }
  return payload as T;
}

export async function getIsCurator(): Promise<boolean> {
  const result = await request<{ isCurator: boolean }>('/me');
  return result.isCurator === true;
}

// Whether the signed-in user is a curator; null while loading or if it could not be checked.
export function useIsCurator(): boolean | null {
  const [isCurator, setIsCurator] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    getIsCurator()
      .then((value) => {
        if (active) setIsCurator(value);
      })
      .catch(() => {
        if (active) setIsCurator(null);
      });
    return () => {
      active = false;
    };
  }, []);
  return isCurator;
}

export function listSupportRequests() {
  return request<{ isCurator: boolean; requests: SupportRequest[] }>('/support/requests');
}

export function createSupportRequest(input: {
  message: string;
  origin: 'assistant' | 'direct';
  aiReason?: SupportAiReason;
  language: SupportedLocale;
}) {
  return request<{ request: SupportRequest }>('/support/requests', {
    method: 'POST',
    body: JSON.stringify({ ...input, aiReason: input.aiReason ?? null }),
  });
}

export function getSupportThread(id: string) {
  return request<{ isCurator: boolean; request: SupportRequest; messages: SupportMessage[] }>(
    `/support/requests/${encodeURIComponent(id)}`,
  );
}

export function sendSupportMessage(id: string, message: string) {
  return request<{ message: SupportMessage; status: SupportStatus }>(
    `/support/requests/${encodeURIComponent(id)}/messages`,
    { method: 'POST', body: JSON.stringify({ message }) },
  );
}

export function closeSupportRequest(id: string) {
  return request<{ status: 'closed' }>(`/support/requests/${encodeURIComponent(id)}/close`, {
    method: 'POST',
  });
}

export function registerPushToken(token: string) {
  return request<void>('/push-tokens', { method: 'POST', body: JSON.stringify({ token }) });
}

export function unregisterPushToken(token: string) {
  return request<void>('/push-tokens', { method: 'DELETE', body: JSON.stringify({ token }) });
}
