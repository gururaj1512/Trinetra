import { useCallback, useEffect, useState } from 'react';
import { onTopic } from './live.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface Options {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  json?: unknown;
  form?: FormData;
  signal?: AbortSignal;
}

export async function api<T = void>(path: string, { method, json, form, signal }: Options = {}): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(`/api${path}`, {
      method: method ?? (json || form ? 'POST' : 'GET'),
      headers: json ? { 'Content-Type': 'application/json' } : undefined,
      body: json ? JSON.stringify(json) : form,
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, 'No connection. Please check your network and try again.');
  }
  if (reply.status === 204) return undefined as T;
  const body = await reply.json().catch(() => null);
  if (!reply.ok) throw new ApiError(reply.status, body?.detail ?? 'Something went wrong. Please try again.');
  return body as T;
}

export const media = (file: string) => `/api/media/${file}`;

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');

/** Load a path, and load it again whenever one of the live topics fires. A null path loads nothing. */
export function useData<T>(path: string | null, topics = '') {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path });
  const [turn, setTurn] = useState(0);
  const reload = useCallback(() => setTurn((n) => n + 1), []);

  useEffect(() => {
    if (!path) return;
    const stop = new AbortController();
    api<T>(path, { signal: stop.signal })
      .then((data) => setState({ path, data }))
      .catch((error) => {
        if (!stop.signal.aborted)
          setState((old) => ({ path, data: old.path === path ? old.data : undefined, error: messageOf(error) }));
      });
    return () => stop.abort();
  }, [path, turn]);

  useEffect(() => {
    const undo = topics
      .split(' ')
      .filter(Boolean)
      .map((topic) => onTopic(topic, reload));
    return () => undo.forEach((f) => f());
  }, [topics, reload]);

  const current = state.path === path ? state : undefined;
  return { data: current?.data, error: current?.error, reload };
}
