import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { API_BASE_URL } from '@/lib/config';

// The free Render server sleeps when idle; the first request wakes it up.
const HEALTH_URL = `${API_BASE_URL.replace(/\/api$/, '')}/health`;
const ATTEMPT_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 3_000;
// After this long, the loader adds a "taking longer than usual" message (it keeps retrying).
const SLOW_AFTER_MS = 90_000;
// Coming back to the app after this long in the background checks the server again.
const RESUME_CHECK_AFTER_MS = 10 * 60 * 1000;

export type ServerWakeState = 'waking' | 'slow' | 'awake';
export type ServerWakeReason = 'start' | 'resume';

async function serverAnswers(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
  try {
    const response = await fetch(HEALTH_URL, { signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Keeps checking the server until it answers: when the app starts, and when it returns
// from a long time in the background.
export function useServerWake(): { state: ServerWakeState; reason: ServerWakeReason } {
  const [state, setState] = useState<ServerWakeState>('waking');
  const [reason, setReason] = useState<ServerWakeReason>('start');
  const runId = useRef(0);
  const backgroundedAt = useRef<number | null>(null);

  const wake = useCallback((why: ServerWakeReason) => {
    const id = ++runId.current;
    const startedAt = Date.now();
    setReason(why);
    setState('waking');

    void (async () => {
      while (runId.current === id) {
        if (await serverAnswers()) {
          if (runId.current === id) setState('awake');
          return;
        }
        if (runId.current !== id) return;
        if (Date.now() - startedAt >= SLOW_AFTER_MS) setState('slow');
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      }
    })();
  }, []);

  useEffect(() => {
    wake('start');
    return () => {
      runId.current += 1; // stop any running check
    };
  }, [wake]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background') {
        backgroundedAt.current = Date.now();
      } else if (next === 'active') {
        const since = backgroundedAt.current;
        backgroundedAt.current = null;
        if (since !== null && Date.now() - since >= RESUME_CHECK_AFTER_MS) wake('resume');
      }
    });
    return () => subscription.remove();
  }, [wake]);

  return { state, reason };
}
