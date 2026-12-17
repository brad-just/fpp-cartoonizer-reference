import { getCosmos } from '@petapp/common';

export type EmailListDoc = {
  id: string;
  email: string;
  createdAt: string;
  source?: string;
  accountId?: string;
};

export async function upsertEmailToList(email: string, source?: string, accountId?: string): Promise<EmailListDoc> {
  const normalized = email.trim().toLowerCase();
  const { database } = await getCosmos();
  const container = database.container('emailList');

  let createdAt = new Date().toISOString();
  try {
    const { resource } = await container.item(normalized, normalized).read<EmailListDoc>();
    if (resource?.createdAt) {
      createdAt = resource.createdAt;
    }
  } catch (err) {
    // ignore missing doc errors and proceed to upsert
  }

  const doc: EmailListDoc = {
    id: normalized,
    email: normalized,
    createdAt,
    ...(source ? { source } : {}),
    ...(accountId ? { accountId } : {}),
  };

  await container.items.upsert(doc);
  return doc;
}
