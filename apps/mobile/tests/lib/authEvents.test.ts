import { onForcedSignOut, emitForcedSignOut } from '@/lib/authEvents';

describe('authEvents', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('invokes listeners and allows unsubscribe', () => {
    const handler = jest.fn();
    const unsubscribe = onForcedSignOut(handler);

    emitForcedSignOut('manual');
    expect(handler).toHaveBeenCalledWith('manual');

    unsubscribe();
    emitForcedSignOut('unknown');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('continues invoking other listeners when one throws', () => {
    const bad = jest.fn(() => {
      throw new Error('boom');
    });
    const good = jest.fn();

    onForcedSignOut(bad);
    onForcedSignOut(good);

    expect(() => emitForcedSignOut('manual')).not.toThrow();
    expect(good).toHaveBeenCalledWith('manual');
  });
});
