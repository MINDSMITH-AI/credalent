#!/bin/sh
# AIV-P1-123: runs the deployed specs (projects journeys and stage) against a local app seeded with tools/seed; see
# playwright.deployed-local.config.ts. Own containers (names and ports apart from `pnpm services:up`), so nothing shared is
# touched; two runs share the fixed names and ports, so run one at a time. They are removed with their volumes on exit.
# Needs Docker and `pnpm install`. Usage: sh tests/e2e/deployed-local.sh [playwright args]
set -eu
cd "$(dirname "$0")/../.."
export CI=true
export PNPM=${PNPM:-"npx -y pnpm@11.9.0"}
PG=credalent-deployed-local-pg
AZ=credalent-deployed-local-azurite
trap 'docker rm -fv "$PG" "$AZ" >/dev/null 2>&1' EXIT
docker inspect "$PG" >/dev/null 2>&1 || docker run -d --name "$PG" -p 5460:5432 \
  -e POSTGRES_USER=aivera -e POSTGRES_PASSWORD=local_dev_only -e POSTGRES_DB=aivera \
  -v "$PWD/packages/db/sql/roles.sql:/docker-entrypoint-initdb.d/01-roles.sql:ro" pgvector/pgvector:pg17 >/dev/null
docker inspect "$AZ" >/dev/null 2>&1 || docker run -d --name "$AZ" -p 10160:10000 \
  mcr.microsoft.com/azure-storage/azurite:3.38.0 azurite-blob --blobHost 0.0.0.0 --inMemoryPersistence >/dev/null
docker start "$PG" "$AZ" >/dev/null
# Over TCP: the image's temporary init server (which runs roles.sql) listens on the socket only.
n=0
until docker exec "$PG" pg_isready -h 127.0.0.1 -U aivera -d aivera >/dev/null 2>&1; do
  n=$((n + 1)); [ "$n" -lt 60 ] || { echo "PostgreSQL did not start" >&2; exit 1; }
  sleep 1
done
export DATABASE_MIGRATOR_URL=postgres://aivera_migrator:local_dev_only@localhost:5460/aivera
export DATABASE_URL=postgres://aivera_app:local_dev_only@localhost:5460/aivera
export E2E_AZURE_STORAGE_BLOB_URL=http://127.0.0.1:10160/devstoreaccount1
$PNPM db:migrate
APP_ENV=local $PNPM db:seed --reset
export E2E_BASE_URL=http://localhost:3210
cd tests/e2e
$PNPM exec node --input-type=module -e "
import { BlobServiceClient } from '@azure/storage-blob';
const key = BlobServiceClient.fromConnectionString('UseDevelopmentStorage=true').credential;
const s = new BlobServiceClient(process.env.E2E_AZURE_STORAGE_BLOB_URL, key);
for (const n of ['uploads-quarantine', 'cvs', 'evidence']) await s.getContainerClient(n).createIfNotExists();
await s.setProperties({ cors: [{ allowedOrigins: 'http://localhost:3210', allowedMethods: 'PUT', allowedHeaders: 'x-ms-blob-type,x-ms-blob-content-type,content-type', exposedHeaders: '', maxAgeInSeconds: 600 }] });
"
$PNPM exec playwright test -c playwright.deployed-local.config.ts "$@"
