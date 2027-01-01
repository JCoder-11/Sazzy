import { useCallback, useEffect, useRef, useState } from 'react';

// Loads a page's records, then loads them again every minute and whenever the person comes back to the page.
export function useLive(load) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const next = await load();
      if (turn !== latest.current) return;
      setData(next);
      setError('');
    } catch (failure) {
      if (failure.status === 401) window.location.replace('#/login');
      else if (turn === latest.current) setError(failure.message);
    }
  }, [load]);

  useEffect(() => {
    refresh();
    const visible = () => { if (!document.hidden) refresh(); };
    const timer = setInterval(visible, 60_000);
    document.addEventListener('visibilitychange', visible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [refresh]);

  return { data, error, refresh };
}