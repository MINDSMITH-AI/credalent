import { BlobServiceClient, StorageSharedKeyCredential } from '@azure/storage-blob';
import { blobUrl, mainOrigin } from './playwright.config.ts';

/**
 * AIV-P1-214: the files module's containers in the main app's Azurite, and the CORS rule for the browser's signed PUT
 * (features/files/services/putBlob.ts). Both are idempotent, so a running Azurite can be reused.
 */
export default async function azurite() {
  const key = BlobServiceClient.fromConnectionString('UseDevelopmentStorage=true').credential;
  const service = new BlobServiceClient(blobUrl, key as StorageSharedKeyCredential);
  await service.getProperties().catch((error: unknown) => {
    throw new Error(`Azurite is not reachable at ${blobUrl}: run \`pnpm services:up\``, { cause: error });
  });
  for (const name of ['uploads-quarantine', 'cvs', 'evidence'])
    await service.getContainerClient(name).createIfNotExists();
  await service.setProperties({
    cors: [
      {
        allowedOrigins: mainOrigin,
        allowedMethods: 'PUT',
        allowedHeaders: 'x-ms-blob-type,x-ms-blob-content-type,content-type',
        exposedHeaders: '',
        maxAgeInSeconds: 600,
      },
    ],
  });
}
