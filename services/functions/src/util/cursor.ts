export type EncodedCursor = string | null | undefined;

export function encodeCursor<T extends object | string | number | null>(value: T | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  try {
    const payload = typeof value === 'string' ? { s: value } : { j: value };
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  } catch {
    return null;
  }
}

export function decodeCursor<T>(cursor: EncodedCursor): T | null {
  if (!cursor) return null;
  try {
    const json = Buffer.from(cursor, 'base64').toString('utf8');
    const payload = JSON.parse(json);
    if (payload && typeof payload === 'object') {
      if (typeof payload.s === 'string') return payload.s as T;
      if (payload.j !== undefined) return payload.j as T;
    }
    return payload as T;
  } catch {
    return null;
  }
}
