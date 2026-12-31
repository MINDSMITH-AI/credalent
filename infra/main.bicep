// Credalent's environments in UAE North (ADR-017). Non-prod: dev and test in rg-credalent-nonprod, sharing one VNet,
// PostgreSQL server, Log Analytics workspace and AI resource that both deployments declare identically:
//   az deployment group create -g rg-credalent-nonprod -n credalent-dev  -p infra/dev.bicepparam
//   az deployment group create -g rg-credalent-nonprod -n credalent-test -p infra/test.bicepparam
// One at a time: both write the shared resources, with the same values from the two parameter files.
// The pilot (AIV-P1-096) is the same template with infra/pilot.bicepparam, in rg-credalent-pilot with its own of each
// (docs/runbooks/pilot-environment.md). Owner-approved applies only (infra/README.md).
targetScope = 'resourceGroup'

@description('dev, test or pilot: the suffix of every per-environment resource name. Dev and test hold synthetic data only.')
@allowed(['dev', 'test', 'pilot'])
param env string = 'dev'

@description('Region of every regional resource: uaenorth (AGENTS.md 1.10), the resource group\'s.')
param location string = resourceGroup().location

@description('GitHub repository allowed to deploy with OIDC from main.')
param githubRepo string = 'MINDSMITH-AI/credalent'

@description('GitHub now puts immutable ids in the OIDC subject: owner@ownerId/repo@repoId. Must match exactly or azure/login fails with AADSTS700213.')
param githubOidcRepo string = 'MINDSMITH-AI@362913781/credalent@1462479700'

@description('Where the group\'s alerts go (AIV-P0-018, AIV-P1-124): the team\'s address in non-prod, the owner\'s in the pilot. Read from the owner\'s shell, never committed, never a candidate\'s address; dev and test must pass the same one.')
param alertEmail string

@description('Commit SHA tag of the images on ghcr.io to run. Pass the one running now so a redeploy changes nothing.')
param imageTag string

@description('Candidate app registration (client) id; empty keeps candidate sign-in off (docs/runbooks/candidate-sign-in.md).')
param entraCandidateClientId string = ''
@description('Google OAuth client id for recruiter "Continue with Google" (AIV-P0-928); empty keeps the Google button hidden.')
param googleClientId string = ''

@description('Enable only after the proof OAuth client id and secret are in Key Vault.')
param githubProofEnabled bool = false
@description('Payments for candidate Plus (AIV-P4-004, docs/runbooks/plus-payments.md). On only once stripe-secret-key and stripe-webhook-secret are in the vault.')
param stripeEnabled bool = false
@description('Client id of the Microsoft Teams app registration (AIV-P1-198, docs/runbooks/microsoft-teams-app.md); empty keeps Teams off.')
param teamsClientId string = ''
@description('Outlook folder import (AIV-P2-173, docs/runbooks/outlook-import.md). On only with teamsClientId and once outlook-token-encryption-key is in the vault.')
param outlookEnabled bool = false
@description('AUTH_ENTRA_MFA_ACR (AIV-P1-396): the tenant\'s second-factor acr, when its ID token does not list mfa in amr; empty leaves it unset (docs/runbooks/apply-auth-hardening.md).')
param entraMfaAcr string = ''

@description('AUTH_ENTRA_REQUIRE_AUTH_TIME (AIV-P1-772): sign a person in at the tenant only when the ID token\'s auth_time is from that attempt. True only once both app registrations send that optional claim and the app\'s log reads fresh (docs/runbooks/recruiter-sign-in.md), or nobody can sign in there.')
param entraRequireAuthTime bool = false
@description('Defender for Storage malware scanning on uploads (AIV-P0-016). Off in dev because of its cost (owner, 20 Nov 2026); the pilot and production set it true.')
param malwareScanning bool = false
@description('ADMIN_SECOND_FACTOR (AIV-P1-396): false waives the second factor for a workspace admin on dev and test; the pilot sets true and the app refuses off there.')
param adminSecondFactor bool = false
@description('The recruiter pilot (AIV-P2-094): the candidate site answers 404 and no price or plan shows. On in dev and the pilot; the owner turns it off without a rebuild (docs/runbooks/pilot-environment.md).')
param pilotMode bool = true
@description('AI_LIGHT_DEPLOYMENT (AIV-P1-791): true runs the short drafting tasks on gpt-light. Only after they pass the live eval on it (ADR-006 point 8), and never on the pilot, which has no gpt-light (modules/ai.bicep).')
param aiLightDeployment bool = false
@description('Creates the gpt-light deployment (gpt-4.1-nano, Global Standard) on non-prod, so the live eval can measure it before aiLightDeployment turns it on. Only once the owner has accepted Global Standard for it (AGENTS.md 1.10 names gpt-main alone) and UAE North offers the model.')
param aiLightModel bool = false
@description('MAINTENANCE (AIV-P1-347, AIV-P1-450): true takes the web app down behind the branded 503 without a rebuild; the probes keep answering.')
param maintenance bool = false
@description('STATUS_URL: the https status page the branded 503 links to; empty shows no link.')
param statusUrl string = ''
@description('Email, invitations and public job listings leave the app (AIV-P1-165). On in dev and test, off in the pilot until the owner decides (owner, 1 Dec 2026; AIV-P1-212).')
param outbound bool = false
@description('Microsoft Entra delivery of email reports (AIV-P1-416, docs/runbooks/delivery-reports.md): the webhook app registration\'s ID URI and Event Grid\'s application id. Both empty: the header secret only.')
param acsWebhookAudience string = ''
param acsWebhookCallerId string = ''
@description('Front Door with edge rate limits in front of the web app (AIV-P1-402, docs/runbooks/front-door.md). Off until the owner turns it on: it costs money and moves the public host name.')
param frontDoor bool = false
@allowed(['Standard_AzureFrontDoor', 'Premium_AzureFrontDoor'])
param frontDoorSku string = 'Standard_AzureFrontDoor'

// The External ID tenant and recruiter app registration the web app signs in with (not secrets). Non-prod's tenant is
// credalentdev (ADR-017); each apply passes the ids (infra/README.md).
param entraTenantSubdomain string = 'credalentdev'
param entraTenantId string
param entraRecruiterClientId string

@description('GitHub App id for repository reads (AIV-P1-074, #406); empty keeps them off. A public identifier, not a secret.')
param githubAppId string = '6061920'
@description('That GitHub App\'s installation id; set with githubAppId, and only after github-app-private-key is in the vault.')
param githubAppInstallationId string = '189097266'

@description('The AI service\'s app registration, as api://<client id> (AIV-P2-068, infra/README.md); empty leaves the service out.')
param aiServiceAudience string = ''

@description('Monthly budget for the whole resource group, in USD: the action group is told at 80% and 100% spent and at a forecast over 100%.')
param budgetAmount int = 80

@description('AI cost in one UTC day, in USD, above which the AI cost alert fires (AIV-P1-125). ADR-017 names no daily figure: about 20 times non-prod\'s $1-3 a month; the owner confirms or changes it.')
param aiDailyCostUsd int = 2

@description('Address space of the group\'s VNet: non-prod\'s holds dev and test, the pilot\'s its own.')
param vnetPrefix string = '10.50.0.0/16'
@description('The PostgreSQL server\'s Burstable size. B1ms is not offered for new servers in UAE North (29 Nov 2026).')
param postgresSku string = 'Standard_B2ats_v2'
@description('Days of the server\'s in-region point-in-time backups.')
param backupRetentionDays int = 7

var brand = 'credalent'
var nonprod = env != 'pilot'
// What dev and test share is named after the group, not the environment (ADR-017 point 6).
var group = nonprod ? 'nonprod' : env
var suffix = take(uniqueString(resourceGroup().id), 6)
var tags = { product: brand, env: env, data: nonprod ? 'synthetic' : 'personal' }
var sharedTags = union(tags, { env: group })
// AIV-P1-124: every trace in dev and test (ADR-017 point 8: low volume, and a failing test run needs them all), half in
// the pilot until its volume says otherwise; the Log Analytics daily cap (ADR-017 point 7 for non-prod).
var samplingRatio = nonprod ? '1' : '0.5'
var dailyCapGb = nonprod ? '0.15' : '1'
// The server's max_connections (modules/network.bicep explains the number).
var maxConnections = 70
var keyVaultName = take('kv-${brand}-${env}-${suffix}', 24)
var images = 'ghcr.io/${toLower(githubRepo)}'
// Uploads (AIV-P0-016): named here so the web app gets the endpoint and the account gets the web app's origin.
var storageName = 'stcredalent${env}${suffix}'
var blobUrl = 'https://${storageName}.blob.${az.environment().suffixes.storage}'

var shared = {
  logAnalytics: 'log-${brand}-${group}'
  postgresServer: 'psql-${brand}-${group}-${suffix}'
  vnet: 'vnet-${brand}-${group}'
}

// Dev's and test's deployments declare it identically (both subnets inline), so either apply leaves it as it is.
module network 'modules/network.bicep' = {
  name: '${brand}-network'
  params: {
    location: location
    tags: sharedTags
    brand: brand
    group: group
    logAnalyticsName: shared.logAnalytics
    vnetName: shared.vnet
    vnetPrefix: vnetPrefix
    postgresServerName: shared.postgresServer
    postgresSku: postgresSku
    backupRetentionDays: backupRetentionDays
    dailyCapGb: dailyCapGb
    serverMaxConnections: maxConnections
  }
}

module foundation 'modules/foundation.bicep' = {
  name: '${brand}-foundation-${env}'
  params: {
    env: env
    brand: brand
    location: location
    tags: tags
    logAnalyticsName: shared.logAnalytics
    githubOidcRepo: githubOidcRepo
    keyVaultName: keyVaultName
  }
  dependsOn: [network]
}

// The environment's subnet is declared in modules/network.bicep.
module environment 'modules/environment.bicep' = {
  name: '${brand}-environment'
  params: {
    brand: brand
    group: group
    location: location
    tags: sharedTags
    vnetName: shared.vnet
    logAnalyticsName: shared.logAnalytics
  }
  dependsOn: [network]
}

module database 'modules/database.bicep' = {
  name: '${brand}-database-${env}'
  params: {
    env: env
    brand: brand
    location: location
    tags: tags
    postgresServerName: shared.postgresServer
    containerAppsEnvName: environment.outputs.environmentName
    cicdIdentityId: foundation.outputs.cicdIdentityId
    cicdIdentityClientId: foundation.outputs.cicdIdentityClientId
    migrateImage: '${images}/migrate:${imageTag}'
    appIdentityId: foundation.outputs.appIdentityId
    appIdentityClientId: foundation.outputs.appIdentityClientId
  }
  dependsOn: [network] // the server: referenced by name only
}

// The AI service's own identity (AIV-P2-068): may call the AI deployments (ai.bicep) and nothing else. Here, not in
// ai-service.bicep, because ai.bicep grants it the role and ai-service.bicep needs ai.bicep's resource name.
resource aiServiceIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = if (!empty(aiServiceAudience)) {
  name: 'id-${brand}-ai-${env}'
  location: location
  tags: tags
}

module ai 'modules/ai.bicep' = {
  name: '${brand}-ai-${env}'
  params: {
    env: env
    brand: brand
    group: group
    tags: sharedTags
    appIdentityPrincipalId: foundation.outputs.appIdentityPrincipalId
    aiEvalIdentityPrincipalId: foundation.outputs.aiEvalIdentityPrincipalId
    aiServiceIdentityPrincipalId: empty(aiServiceAudience) ? '' : aiServiceIdentity!.properties.principalId
    aiLightModel: aiLightModel
  }
}

// The Python AI service (AIV-P2-068, ADR-015): internal ingress, called by the web app and the worker (the app identity).
module aiService 'modules/ai-service.bicep' = if (!empty(aiServiceAudience)) {
  name: '${brand}-ai-service-${env}'
  params: {
    env: env
    brand: brand
    location: location
    tags: tags
    containerAppsEnvName: environment.outputs.environmentName
    image: '${images}/ai-service:${imageTag}'
    identityId: aiServiceIdentity.id
    identityClientId: aiServiceIdentity!.properties.clientId
    audience: aiServiceAudience
    allowedCallers: [foundation.outputs.appIdentityPrincipalId]
    aiResourceName: ai.outputs.resourceName
  }
}

module edge 'modules/frontdoor.bicep' = if (frontDoor) {
  name: '${brand}-frontdoor-${env}'
  params: {
    env: env
    brand: brand
    tags: tags
    sku: frontDoorSku
    originHostName: 'ca-${brand}-web-${env}.${environment.outputs.defaultDomain}'
  }
}
// The host people and Azure reach the app on.
var publicHost = frontDoor ? edge!.outputs.hostName : web.outputs.webFqdn

module web 'modules/web.bicep' = {
  name: '${brand}-web-${env}'
  params: {
    env: env
    brand: brand
    location: location
    tags: tags
    containerAppsEnvName: environment.outputs.environmentName
    appIdentityId: foundation.outputs.appIdentityId
    appIdentityClientId: foundation.outputs.appIdentityClientId
    appInsightsSecretUri: foundation.outputs.appInsightsSecretUri
    keyVaultUri: foundation.outputs.keyVaultUri
    databaseHost: database.outputs.databaseHost
    databaseName: database.outputs.databaseName
    webImage: '${images}/web:${imageTag}'
    aiResourceName: ai.outputs.resourceName
    aiLightDeployment: aiLightDeployment && env != 'pilot' // the pilot has no gpt-light: its drafts would all fail
    commitSha: imageTag
    entraTenantSubdomain: entraTenantSubdomain
    entraTenantId: entraTenantId
    entraRecruiterClientId: entraRecruiterClientId
    entraCandidateClientId: entraCandidateClientId
    googleClientId: googleClientId
    githubProofEnabled: githubProofEnabled
    stripeEnabled: stripeEnabled
    teamsClientId: teamsClientId
    outlookEnabled: outlookEnabled
    entraMfaAcr: entraMfaAcr
    entraRequireAuthTime: entraRequireAuthTime
    blobUrl: blobUrl
    malwareScanning: malwareScanning
    adminSecondFactor: adminSecondFactor
    pilotMode: pilotMode
    outbound: outbound
    aiServiceUrl: empty(aiServiceAudience) ? '' : aiService!.outputs.url
    aiServiceAudience: aiServiceAudience
    samplingRatio: samplingRatio
    maintenance: maintenance
    statusUrl: statusUrl
    acsWebhookAudience: acsWebhookAudience
    acsWebhookCallerId: acsWebhookCallerId
    publicHost: frontDoor ? edge!.outputs.hostName : ''
    frontDoorId: frontDoor ? edge!.outputs.frontDoorId : ''
  }
}

// Service Bus and the outbox relay's identity (AIV-P0-014).
module messaging 'modules/messaging.bicep' = {
  name: '${brand}-messaging-${env}'
  params: {
    env: env
    brand: brand
    location: location
    tags: tags
    appIdentityPrincipalId: foundation.outputs.appIdentityPrincipalId
  }
}

// Read for the Event Grid webhook URL key only; foundation.bicep creates the vault with this name.
resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = {
  name: keyVaultName
}

// Email through ACS and its delivery reports (AIV-P0-017).
module communication 'modules/communication.bicep' = {
  name: '${brand}-communication-${env}'
  params: {
    env: env
    brand: brand
    tags: tags
    appIdentityPrincipalId: foundation.outputs.appIdentityPrincipalId
    webFqdn: publicHost
    webhookKey: vault.getSecret('acs-webhook-key')
    webhookAudience: acsWebhookAudience
  }
}

// Blob storage for uploads, and malware scanning when on (AIV-P0-016).
module storage 'modules/storage.bicep' = {
  name: '${brand}-storage-${env}'
  params: {
    env: env
    location: location
    tags: tags
    storageName: storageName
    webFqdn: publicHost
    appIdentityPrincipalId: foundation.outputs.appIdentityPrincipalId
    malwareScanning: malwareScanning
    serviceBusNamespaceName: split(messaging.outputs.serviceBusNamespace, '.')[0]
  }
}

// The worker host: outbox relay and queue consumers (AIV-P0-015).
module worker 'modules/worker.bicep' = {
  name: '${brand}-worker-${env}'
  params: {
    env: env
    brand: brand
    location: location
    tags: tags
    containerAppsEnvName: environment.outputs.environmentName
    appIdentityId: foundation.outputs.appIdentityId
    appIdentityClientId: foundation.outputs.appIdentityClientId
    relayIdentityId: messaging.outputs.relayIdentityId
    relayIdentityClientId: messaging.outputs.relayIdentityClientId
    appInsightsSecretUri: foundation.outputs.appInsightsSecretUri
    databaseHost: database.outputs.databaseHost
    databaseName: database.outputs.databaseName
    serviceBusNamespace: messaging.outputs.serviceBusNamespace
    workerImage: '${images}/worker:${imageTag}'
    outbound: outbound
    appOrigin: 'https://${publicHost}'
    keyVaultUri: foundation.outputs.keyVaultUri
    acsEndpoint: communication.outputs.endpoint
    emailSender: communication.outputs.senderAddress
    blobUrl: blobUrl
    malwareScanning: malwareScanning
    pilotMode: pilotMode
    aiResourceName: ai.outputs.resourceName
    aiLightDeployment: aiLightDeployment && env != 'pilot' // the pilot has no gpt-light: its drafts would all fail
    githubAppId: githubAppId
    githubAppInstallationId: githubAppInstallationId
    teamsClientId: teamsClientId
    outlookEnabled: outlookEnabled
    aiServiceUrl: empty(aiServiceAudience) ? '' : aiService!.outputs.url
    aiServiceAudience: aiServiceAudience
    samplingRatio: samplingRatio
  }
}

module alerts 'modules/alerts.bicep' = {
  name: '${brand}-alerts-${env}'
  params: {
    env: env
    brand: brand
    location: location
    tags: tags
    appInsightsId: foundation.outputs.appInsightsId
    alertEmail: alertEmail
    serviceBusNamespaceId: messaging.outputs.namespaceId
    logAnalyticsName: shared.logAnalytics
    postgresServerName: shared.postgresServer
    postgresSku: postgresSku
    maxConnections: maxConnections
    dailyCapGb: dailyCapGb
    webFqdn: web.outputs.webFqdn
    budgetAmount: budgetAmount
    aiDailyCostUsd: aiDailyCostUsd
  }
  dependsOn: [network] // the workspace and server: referenced by name only
}

// What the workbooks' tiles read.
var workbookSources = {
  appInsights: foundation.outputs.appInsightsId
  workspace: resourceId('Microsoft.OperationalInsights/workspaces', shared.logAnalytics)
  postgres: resourceId('Microsoft.DBforPostgreSQL/flexibleServers', shared.postgresServer)
  serviceBus: messaging.outputs.namespaceId
  budget: alerts.outputs.budgetId
}

// The environment's dashboard (AIV-P1-124): tiles in monitoring/workbook.json.
module workbook 'modules/workbook.bicep' = {
  name: '${brand}-workbook-${env}'
  params: {
    displayName: 'Credalent monitoring · ${env}'
    location: location
    tags: tags
    tiles: loadJsonContent('monitoring/workbook.json')
    sources: workbookSources
    dailyCapGb: dailyCapGb
  }
}

// AI quality per task, prompt version and deployment, cost per workspace and job, parse failures and queue lag
// (AIV-P1-125): tiles in monitoring/workbook-ai-quality.json, the same sources.
module aiQualityWorkbook 'modules/workbook.bicep' = {
  name: '${brand}-workbook-ai-${env}'
  params: {
    displayName: 'Credalent AI quality · ${env}'
    location: location
    tags: tags
    tiles: loadJsonContent('monitoring/workbook-ai-quality.json')
    sources: workbookSources
    dailyCapGb: dailyCapGb
  }
}

module deployAccess 'modules/deploy-access.bicep' = {
  name: '${brand}-deploy-access-${env}'
  params: {
    env: env
    brand: brand
    cicdPrincipalId: foundation.outputs.cicdIdentityPrincipalId
    containerAppsEnvName: environment.outputs.environmentName
    aiService: !empty(aiServiceAudience)
  }
  dependsOn: [database, web, worker, messaging, aiService]
}

output webFqdn string = web.outputs.webFqdn
output appIdentityClientId string = foundation.outputs.appIdentityClientId
output cicdIdentityClientId string = foundation.outputs.cicdIdentityClientId
output keyVaultName string = foundation.outputs.keyVaultName
output aiResourceName string = ai.outputs.resourceName
output relayIdentityClientId string = messaging.outputs.relayIdentityClientId
output serviceBusNamespace string = messaging.outputs.serviceBusNamespace
output aiEvalIdentityClientId string = foundation.outputs.aiEvalIdentityClientId
output storageAccountName string = storage.outputs.accountName
output postgresServerName string = shared.postgresServer
