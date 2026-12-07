// AIV-P0-004, ADR-017: the environment's database credalent_<env> on the group's PostgreSQL server (modules/network.bicep),
// and its migration job. Roles: infra/sql/bootstrap-roles.sql.
param env string
param brand string
param location string
param tags object
param postgresServerName string
param containerAppsEnvName string
param cicdIdentityId string
param cicdIdentityClientId string
param migrateImage string
param appIdentityId string
param appIdentityClientId string

resource server 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' existing = {
  name: postgresServerName
}

resource database 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: server
  name: '${brand}_${env}'
  properties: { charset: 'UTF8', collation: 'en_US.utf8' }
}

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' existing = {
  name: containerAppsEnvName
}

// Runs `pnpm db:migrate` as aivera_migrator (signed in as credalent_<env>_migrator) from inside the VNet (the server has no public access). Started by the
// deploy workflow before a new web revision (AIV-P0-006); a failed execution stops the deploy.
resource migrateJob 'Microsoft.App/jobs@2024-03-01' = {
  name: 'job-${brand}-migrate-${env}'
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${cicdIdentityId}': {} }
  }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
      replicaTimeout: 600
      replicaRetryLimit: 0
    }
    template: {
      containers: [
        {
          name: 'migrate'
          image: migrateImage
          env: [
            // No password: packages/db signs in with the identity's Entra token. `role` is sent at connection start, so
            // the session is aivera_migrator, which owns the schemas in every environment's database (ADR-017 point 5).
            {
              name: 'DATABASE_MIGRATOR_URL'
              value: 'postgres://${database.name}_migrator@${server.properties.fullyQualifiedDomainName}:5432/${database.name}?sslmode=verify-full&role=aivera_migrator'
            }
            { name: 'AZURE_CLIENT_ID', value: cicdIdentityClientId }
          ]
          resources: { cpu: json('0.5'), memory: '1Gi' }
        }
      ]
    }
  }
}

// AIV-P1-123: test only. Reseeds the synthetic cast (`pnpm db:seed --reset`: node tools/seed/src/cli.ts --reset) before the deployed
// suite runs. It reuses the migrate image (the whole install stage, so tools/seed is in it): no extra image to build or push.
// It runs as the app role like the worker, under row-level security. APP_ENV=test is what lets the seed run; SEED_ADMIN_EMAILS
// is never set here: the run adds it in an execution template (infra/scripts/run-job.sh), so no address is in this template or the repository.
resource seedJob 'Microsoft.App/jobs@2024-03-01' = if (env == 'test') {
  name: 'job-${brand}-seed-${env}'
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${appIdentityId}': {} }
  }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
      replicaTimeout: 600
      replicaRetryLimit: 0
    }
    template: {
      containers: [
        {
          name: 'seed'
          image: migrateImage
          command: ['node', 'tools/seed/src/cli.ts', '--reset']
          env: [
            { name: 'APP_ENV', value: 'test' }
            { name: 'DATABASE_URL', value: 'postgres://${database.name}_app@${server.properties.fullyQualifiedDomainName}:5432/${database.name}?sslmode=verify-full&role=aivera_app' }
            { name: 'AZURE_CLIENT_ID', value: appIdentityClientId }
          ]
          resources: { cpu: json('0.5'), memory: '1Gi' }
        }
      ]
    }
  }
}

output databaseHost string = server.properties.fullyQualifiedDomainName
output databaseName string = database.name
