export type ForcedSignOutReason =
  | 'manual'
  | 'refresh_failed'
  | 'unauthorized'
  | 'legal_required'
  | 'unknown';

type Listener = (reason: ForcedSignOutReason) => void;

const listeners = new Set<Listener>();

export function onForcedSignOut(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitForcedSignOut(reason: ForcedSignOutReason): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener(reason);
    } catch (err) {
      console.warn('[auth-events] listener failed', err);
    }
  }
}
