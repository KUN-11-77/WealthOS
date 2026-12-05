import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, cmd } from './client.ts';

export type AsyncState<T> = {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload: () => void;
};

/** Runs a command on mount / when name+payload change; keeps the previous data visible while refetching. */
export function useCommand<T>(name: string, payload: Record<string, unknown> = {}, deps: unknown[] = []): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const payloadKey = JSON.stringify(payload);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    setLoading(true);
    cmd<T>(name, JSON.parse(payloadKey))
      .then((result) => {
        if (!alive.current) return;
        setData(result);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!alive.current) return;
        setError(err instanceof ApiError ? err : new ApiError({ code: 'INTERNAL', message: String(err) }));
      })
      .finally(() => {
        if (alive.current) setLoading(false);
      });
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, payloadKey, tick, ...deps]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}
