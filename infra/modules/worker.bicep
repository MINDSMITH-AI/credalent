// AIV-P0-015: the worker host in Credalent's environment: the outbox relay and the queue consumers (apps/backend/worker).
// No ingress; the probes reach its internal port. Two identities: id-credalent-<env> (aivera_app, Service Bus receive)
// and id-credalent-relay-<env> (aivera_relay, Service Bus send).
// shortcut: one replica always on, because the relay polls the outbox every second (smallest size, about $5 to $10 a
// month beyond the free grant); move the relay to PostgreSQL LISTEN/NOTIFY or a KEDA-scaled job if cost matters (AIV-P5-E03, #34)
param env string
param brand string
param location string
param tags object
param containerAppsEnvName string
param appIdentityId string
param appIdentityClientId string
param relayIdentityId string
param relayIdentityClientId string
param appInsightsSecretUri string
param databaseHost string
param databaseName string
param serviceBusNamespace string
param workerImage string
@description('OUTBOUND, as the web app\'s (AIV-P1-165): on, the worker emails members what needs them and they have not seen (AIV-P2-183).')
param outbound bool = false
@description('The web app\'s public address, for that email\'s one button. Empty: no such email.')
param appOrigin string = ''
@description('Credalent Key Vault URI (ends with a slash): notifications-encryption-key and platform-operator-emails must exist before an apply.')
param keyVaultUri string
param acsEndpoint string
param emailSender string
@description('The uploads storage account\'s blob endpoint (modules/storage.bicep, AIV-P0-016).')
param blobUrl string
@description('Whether Defender scans uploads; off in dev only (owner, 20 Nov 2026).')
param malwareScanning bool
@description('PILOT_MODE (AIV-P2-094, ADR-023 point 1): the same value as the web app, for the worker entitlement check.')
param pilotMode bool = true
@description('The AI Foundry resource evidence mapping calls with the app identity (modules/ai.bicep, AIV-P1-027).')
param aiResourceName string
@description('AI_LIGHT_DEPLOYMENT (AIV-P1-791, main.bicep): on, the short drafting tasks run on gpt-light.')
param aiLightDeployment bool = false
@description('The GitHub App that reads public repositories (AIV-P1-074, #406). Empty until the owner creates it and writes github-app-private-key to the vault: repository reads stay queued.')
param githubAppId string = ''
@description('The GitHub App installation id: the number at the end of https://github.com/settings/installations/<id>.')
param githubAppInstallationId string = ''
@description('Client id of the Microsoft Teams app registration (AIV-P2-100, docs/runbooks/microsoft-teams-app.md). Empty keeps Teams transcripts off.')
param teamsClientId string = ''
@description('Outlook folder import (AIV-P2-174, docs/runbooks/outlook-import.md): as web.bicep, the same key.')
param outlookEnabled bool = false
@description('The Python AI service (modules/ai-service.bicep): the code reading calls it with the app identity (AIV-P1-194). Empty until aiServiceAudience is set: readings stay queued.')
param aiServiceUrl string = ''
param aiServiceAudience string = ''
@description('TELEMETRY_SAMPLING_RATIO: the share of traces exported (AIV-P1-124, main.bicep).')
param samplingRatio string

var originEnv = empty(appOrigin) ? [] : [{ name: 'APP_ORIGIN', value: appOrigin }]
// GitHub repository reads (AIV-P1-074): added only once the app exists, because a secret reference to a missing vault
// secret fails the apply. Both ids or neither: with one set, none of the three settings is added.
var githubApp = !empty(githubAppId) && !empty(githubAppInstallationId)
// Microsoft Teams transcripts (AIV-P2-100): added only once the app registration exists, since an apply fails on a missing
// Key Vault secret.
var teamsSecrets = empty(teamsClientId)
  ? []
  : [{ name: 'teams-client-secret', keyVaultUrl: '${keyVaultUri}secrets/teams-client-secret', identity: appIdentityId }]
var teamsEnv = empty(teamsClientId)
  ? []
  : [
      { name: 'TEAMS_CLIENT_ID', value: teamsClientId }
      { name: 'TEAMS_CLIENT_SECRET', secretRef: 'teams-client-secret' }
    ]
var outlookOn = outlookEnabled && !empty(teamsClientId)
var outlookSecrets = outlookOn
  ? [
      {
        name: 'outlook-token-encryption-key'
        keyVaultUrl: '${keyVaultUri}secrets/outlook-token-encryption-key'
        identity: appIdentityId
      }
    ]
  : []
var outlookEnv = outlookOn
  ? [{ name: 'OUTLOOK_TOKEN_ENCRYPTION_KEY', secretRef: 'outlook-token-encryption-key' }]
  : []
var githubSecrets = githubApp
  ? [{ name: 'github-app-private-key', keyVaultUrl: '${keyVaultUri}secrets/github-app-private-key', identity: appIdentityId }]
  : []
var githubEnv = githubApp
  ? [
      { name: 'GITHUB_APP_ID', value: githubAppId }
      { name: 'GITHUB_APP_INSTALLATION_ID', value: githubAppInstallationId }
      { name: 'GITHUB_APP_PRIVATE_KEY', secretRef: 'github-app-private-key' }
    ]
  : []

var aiServiceEnv = empty(aiServiceUrl)
  ? []
  : [
      { name: 'AI_SERVICE_URL', value: aiServiceUrl }
      { name: 'AI_SERVICE_AUDIENCE', value: aiServiceAudience }
    ]

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' existing = {
  name: containerAppsEnvName
}

var probe = { port: 8080, scheme: 'HTTP' }
var database = '${databaseHost}:5432/${databaseName}?sslmode=verify-full'

resource worker 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'ca-${brand}-worker-${env}'
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${appIdentityId}': {}, '${relayIdentityId}': {} }
  }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      secrets: concat([
        { name: 'appinsights-connection-string', keyVaultUrl: appInsightsSecretUri, identity: appIdentityId }
        // The send log's column key (AIV-P0-017): the worker opens what the web app sealed.
        {
          name: 'notifications-encryption-key'
          keyVaultUrl: '${keyVaultUri}secrets/notifications-encryption-key'
          identity: appIdentityId
        }
        // The first Owners' emails (AIV-P2-231), the web app's own secret.
        {
          name: 'platform-operator-emails'
          keyVaultUrl: '${keyVaultUri}secrets/platform-operator-emails'
          identity: appIdentityId
        }
      ], githubSecrets, teamsSecrets, outlookSecrets)
    }
    template: {
      containers: [
        {
          name: 'worker'
          image: workerImage
          env: concat([
            // No passwords: packages/db signs in with each identity's Entra token.
            // Each signs in as the environment's own login and runs as the shared role (ADR-017 point 5).
            { name: 'DATABASE_URL', value: 'postgres://${databaseName}_app@${database}&role=aivera_app' }
            { name: 'RELAY_DATABASE_URL', value: 'postgres://${databaseName}_relay@${database}&role=aivera_relay' }
            { name: 'AZURE_CLIENT_ID', value: appIdentityClientId }
            { name: 'APP_ENV', value: env }
            { name: 'OUTBOUND', value: outbound ? 'on' : 'off' }
            // AIV-P2-182: the same value as the web app's (modules/web.bicep).
            { name: 'NEEDS_YOU_SUMMARY', value: outbound ? 'on' : 'off' }
            // Every span and log names its environment, and the cloud role name its app (AIV-P1-124).
            { name: 'OTEL_RESOURCE_ATTRIBUTES', value: 'deployment.environment=${env}' }
            { name: 'OTEL_SERVICE_NAME', value: '${brand}-worker-${env}' }
            { name: 'TELEMETRY_SAMPLING_RATIO', value: samplingRatio }
            { name: 'RELAY_CLIENT_ID', value: relayIdentityClientId }
            { name: 'AZURE_SERVICE_BUS_NAMESPACE', value: serviceBusNamespace }
            { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', secretRef: 'appinsights-connection-string' }
            { name: 'ACS_ENDPOINT', value: acsEndpoint }
            { name: 'EMAIL_SENDER', value: emailSender }
            { name: 'NOTIFICATIONS_ENCRYPTION_KEY', secretRef: 'notifications-encryption-key' }
            // Uploads (AIV-P0-016). With scanning off the web app settles uploads itself after re-checking the blob.
            { name: 'AZURE_STORAGE_BLOB_URL', value: blobUrl }
            { name: 'MALWARE_SCANNING', value: malwareScanning ? 'on' : 'off' }
            { name: 'AZURE_OPENAI_RESOURCE_NAME', value: aiResourceName }
            { name: 'AI_LIGHT_DEPLOYMENT', value: aiLightDeployment ? 'on' : 'off' }
            // CV parses, document reads and link reads (AIV-P1-135): Document Intelligence on the same AI resource, signed
            // in with the app identity (modules/ai.bicep). Without it the worker leaves those events in the outbox.
            {
              name: 'AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT'
              value: 'https://${aiResourceName}.cognitiveservices.azure.com'
            }
            // The catalogue draft eval (AIV-P2-048): on with the `jobs` queue this same apply creates (modules/messaging.bicep).
            { name: 'CATALOGUE_EVAL', value: 'on' }
            // Recorded decisions get the `decisions` queue this same apply creates (AIV-P1-424).
            { name: 'DECISIONS_QUEUE', value: 'on' }
            { name: 'PILOT_MODE', value: pilotMode ? 'on' : 'off' }
            // Who is on the operator team besides the database (AIV-P2-231): the web app's own secret.
            { name: 'PLATFORM_OPERATOR_EMAILS', secretRef: 'platform-operator-emails' }
          ], originEnv, githubEnv, teamsEnv, outlookEnv, aiServiceEnv)
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
          probes: [
            { type: 'Liveness', httpGet: union(probe, { path: '/health' }), periodSeconds: 30, timeoutSeconds: 12 }
            { type: 'Readiness', httpGet: union(probe, { path: '/ready' }), periodSeconds: 10, timeoutSeconds: 3 }
          ]
        }
      ]
      // Container Apps sends SIGTERM and waits this long before SIGKILL: room for a handler to finish (AIV-P0-015).
      terminationGracePeriodSeconds: 60
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
}
