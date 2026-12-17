import { useEffect, useState } from 'react';
import { getJob } from '../lib/api.extra';

export function useJobPoll(jobId?: string, intervalMs = 1500) {
  const [data, setData] = useState<any>();
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    setData(undefined);
    setError(undefined);

    if (!jobId) return;
    let t: any; let stopped = false;
    const tick = async () => {
      try {
        const j = await getJob(jobId);
        if (stopped) return;
        setData(j);
        if (j.status === 'done' || j.status === 'failed' || j.status === 'moderated' || j.status === 'succeeded') return;
        t = setTimeout(tick, intervalMs);
      } catch (e:any) {
        setError(e.message);
        t = setTimeout(tick, intervalMs * 2);
      }
    };
    tick();
    return () => { stopped = true; if (t) clearTimeout(t); };
  }, [jobId, intervalMs]);
  return { data, error };
}
