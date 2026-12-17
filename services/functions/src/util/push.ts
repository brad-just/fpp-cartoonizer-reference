const EXPO_ENDPOINT = process.env.EXPO_PUSH_ENDPOINT || 'https://exp.host/--/api/v2/push/send';

export type ExpoPushPayload = {
  to: string | string[];
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
  sound?: 'default' | null;
  priority?: 'default' | 'normal' | 'high';
};

export type ExpoPushResult = {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: Record<string, unknown>;
};

export async function sendExpoPush(payload: ExpoPushPayload): Promise<ExpoPushResult[]> {
  const messages = Array.isArray(payload.to)
    ? payload.to.map((token) => ({ ...payload, to: token }))
    : [{ ...payload }];

  const response = await fetch(EXPO_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(messages),
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Expo push error (${response.status}): ${text}`);
  }

  if (!text) return [];

  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed?.data)) {
      return parsed.data as ExpoPushResult[];
    }
    if (Array.isArray(parsed)) {
      return parsed as ExpoPushResult[];
    }
  } catch (err) {
    throw new Error(`Expo push response parse error: ${(err as Error)?.message || err}`);
  }

  return [];
}
