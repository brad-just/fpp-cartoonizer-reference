import { encodeCursor, decodeCursor } from '../../src/util/cursor';

describe('util/cursor', () => {
  it('round trips string values', () => {
    const encoded = encodeCursor('cursor-value');
    expect(encoded).toBeTruthy();
    expect(decodeCursor(encoded)).toBe('cursor-value');
  });

  it('handles objects and null inputs safely', () => {
    const encoded = encodeCursor({ page: 2, filter: 'new' });
    expect(decodeCursor<{ page: number; filter: string }>(encoded)).toEqual({ page: 2, filter: 'new' });
    expect(encodeCursor(null)).toBeNull();
    expect(decodeCursor('invalid-base64')).toBeNull();
  });
});
