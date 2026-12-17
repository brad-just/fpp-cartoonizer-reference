import { BlobSASPermissions, SASProtocol, StorageSharedKeyCredential, generateBlobSASQueryParameters } from '@azure/storage-blob';

const ACCOUNT = process.env.STORAGE_ACCOUNT!;
const KEY = process.env.STORAGE_KEY!;

export function blobReadSasUrl(container: string, blobName: string, minutes = 24 * 60) {
  const cred = new StorageSharedKeyCredential(ACCOUNT, KEY);
  const expiresOn = new Date(Date.now() + minutes * 60 * 1000);
  const sas = generateBlobSASQueryParameters({
    containerName: container,
    blobName,
    permissions: BlobSASPermissions.parse('r'),
    protocol: SASProtocol.Https,
    startsOn: new Date(),
    expiresOn,
  }, cred).toString();
  return {
    url: `https://${ACCOUNT}.blob.core.windows.net/${container}/${encodeURIComponent(blobName)}?${sas}`,
    expiresAt: expiresOn.toISOString(),
  };
}
