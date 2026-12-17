import * as React from 'react';

import { useLegalDocuments } from '@/hooks/useLegalDocuments';
import { fetchLegalDocuments, acceptLegalDocuments } from '@/lib/legalApi';

jest.mock('@/lib/legalApi', () => ({
  fetchLegalDocuments: jest.fn(),
  acceptLegalDocuments: jest.fn(),
}));

const fetchLegalDocumentsMock = fetchLegalDocuments as jest.MockedFunction<typeof fetchLegalDocuments>;
const acceptLegalDocumentsMock = acceptLegalDocuments as jest.MockedFunction<typeof acceptLegalDocuments>;

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

function renderHook<T>(callback: () => T) {
  const stateValues: any[] = [];
  const effectRecords: Array<{
    effect: () => void | (() => void);
    deps?: React.DependencyList;
    lastDeps?: React.DependencyList;
    cleanup?: void | (() => void);
  }> = [];
  const callbackRecords: Array<{ value: any; deps?: React.DependencyList }> = [];
  let stateCursor = 0;
  let effectCursor = 0;
  let callbackCursor = 0;
  let current: T;

  const depsChanged = (prev?: React.DependencyList, next?: React.DependencyList) => {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    for (let i = 0; i < prev.length; i++) {
      if (prev[i] !== next[i]) return true;
    }
    return false;
  };

  const runEffects = () => {
    for (const record of effectRecords) {
      const shouldRun = !record.deps || record.lastDeps === undefined || depsChanged(record.lastDeps, record.deps);
      if (shouldRun) {
        if (typeof record.cleanup === 'function') {
          record.cleanup();
        }
        const cleanup = record.effect();
        record.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
        record.lastDeps = record.deps ? [...record.deps] : undefined;
      }
    }
  };

  const useStateSpy = jest.spyOn(React, 'useState').mockImplementation((initial: any) => {
    const index = stateCursor++;
    if (stateValues.length <= index) {
      stateValues.push(typeof initial === 'function' ? initial() : initial);
    }
    const setState = (value: any) => {
      const next = typeof value === 'function' ? value(stateValues[index]) : value;
      if (stateValues[index] !== next) {
        stateValues[index] = next;
        trigger();
      }
    };
    return [stateValues[index], setState];
  });

  const useEffectSpy = jest.spyOn(React, 'useEffect').mockImplementation((effect, deps) => {
    const index = effectCursor++;
    if (!effectRecords[index]) {
      effectRecords[index] = { effect, deps };
    } else {
      effectRecords[index].effect = effect;
      effectRecords[index].deps = deps;
    }
  });

  const useCallbackSpy = jest.spyOn(React, 'useCallback').mockImplementation((fn, deps) => {
    const index = callbackCursor++;
    const existing = callbackRecords[index];
    if (!existing || depsChanged(existing.deps, deps)) {
      callbackRecords[index] = { value: fn, deps: deps ? [...deps] : undefined };
      return fn;
    }
    return existing.value;
  });

  function trigger() {
    stateCursor = 0;
    effectCursor = 0;
    callbackCursor = 0;
    current = callback();
    runEffects();
  }

  trigger();

  return {
    result: {
      get current() {
        return current;
      },
    },
    rerender: () => trigger(),
    unmount: () => {
      useStateSpy.mockRestore();
      useEffectSpy.mockRestore();
      useCallbackSpy.mockRestore();
      effectRecords.forEach((record) => record.cleanup && record.cleanup());
    },
  };
}

describe('useLegalDocuments', () => {
  beforeEach(() => {
    fetchLegalDocumentsMock.mockReset();
    acceptLegalDocumentsMock.mockReset();
  });

  const resolveDocuments = (docs: any[]) =>
    fetchLegalDocumentsMock.mockResolvedValue({ documents: docs });

  const settleHook = async () => {
    await flushPromises();
  };

  it('loads legal documents on mount', async () => {
    resolveDocuments([{ id: 'terms', title: 'Terms', version: 'v1' }]);
    const hook = renderHook(() => useLegalDocuments());
    await settleHook();
    expect(fetchLegalDocumentsMock).toHaveBeenCalledTimes(1);
    expect(hook.result.current.loading).toBe(false);
    expect(hook.result.current.documents).toHaveLength(1);
    expect(hook.result.current.error).toBeNull();
    hook.unmount();
  });

  it('captures fetch errors and exposes message', async () => {
    fetchLegalDocumentsMock.mockRejectedValueOnce(new Error('offline'));
    const hook = renderHook(() => useLegalDocuments());
    await settleHook();
    expect(hook.result.current.error).toBe('offline');
    expect(hook.result.current.documents).toEqual([]);
    hook.unmount();
  });

  it('accepts legal documents and refreshes state', async () => {
    resolveDocuments([
      { id: 'terms', title: 'Terms', version: 'v1', captureScreenId: 'screen-1' },
      { id: 'content', title: 'Content', version: 'v1' },
    ]);
    acceptLegalDocumentsMock.mockResolvedValue({
      documents: [{ id: 'terms', title: 'Terms', version: 'v2' }],
    });
    const hook = renderHook(() => useLegalDocuments());
    await settleHook();

    await hook.result.current.accept({
      documentIds: ['terms'],
      captureScreenOverrides: { terms: 'override' },
    });

    expect(acceptLegalDocumentsMock).toHaveBeenCalledWith([{ id: 'terms', captureScreenId: 'override' }]);
    expect(hook.result.current.documents[0].version).toBe('v2');
    hook.unmount();
  });

  it('returns existing documents when no ids provided', async () => {
    resolveDocuments([{ id: 'terms', title: 'Terms', version: 'v1' }]);
    const hook = renderHook(() => useLegalDocuments());
    await settleHook();
    const res = await hook.result.current.accept({ documentIds: [] });
    expect(res.documents).toEqual(hook.result.current.documents);
    expect(acceptLegalDocumentsMock).not.toHaveBeenCalled();
    hook.unmount();
  });
});
