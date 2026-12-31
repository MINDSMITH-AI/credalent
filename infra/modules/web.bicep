// AIV-P0-005: the Credalent web app in its environment's external Container Apps environment cae-credalent-<env> (ADR-017). Consumption, one replica always on (AIV-P1-189).
// shortcut: no Front Door and no custom domain in dev; the public default FQDN serves it. Front Door, a dev host and portfolio subdomains come with the launch epic AIV-P5-E03 (#34)
param env string
param brand string
param location string
param tags object
param containerAppsEnvName string
param appIdentityId string
param appIdentityClientId string
param appInsightsSecretUri string
@description('Credalent Key Vault URI (ends with a slash); recruiter sign-in secrets live there (docs/runbooks/recruiter-sign-in.md).')
param keyVaultUri string
param databaseHost string
param databaseName string
param webImage string
param aiResourceName string
@description('AI_LIGHT_DEPLOYMENT (AIV-P1-791, main.bicep): on, the short drafting tasks run on gpt-light.')
param aiLightDeployment bool = false
param commitSha string
param entraTenantSubdomain string
param entraTenantId string
param entraRecruiterClientId string
@description('Candidate app registration (client) id in the dev External ID tenant (docs/runbooks/candidate-sign-in.md). Empty until the owner registers it: the candidate settings are then left out and candidate sign-in stays off.')
param entraCandidateClientId string = ''
@description('Google OAuth client id for recruiter "Continue with Google" (AIV-P0-928, docs/runbooks/recruiter-sign-in.md). Empty until the owner creates it and writes google-client-secret to the vault: the Google button stays hidden.')
param googleClientId string = ''

@description('Enable only after the proof OAuth client id and secret are in Key Vault.')
param githubProofEnabled bool = false
@description('Payments for candidate Plus (AIV-P4-004, docs/runbooks/plus-payments.md): false until the owner writes stripe-secret-key and stripe-webhook-secret to the vault.')
param stripeEnabled bool = false
@description('Client id of the Microsoft Teams app registration (AIV-P1-198, docs/runbooks/microsoft-teams-app.md). Empty until the owner registers it and writes teams-client-secret and teams-token-encryption-key to the vault: Teams stays off.')
param teamsClientId string = ''
@description('Outlook folder import (AIV-P2-173, docs/runbooks/outlook-import.md). On only with teamsClientId (the same app registration) and once outlook-token-encryption-key is in the vault.')
param outlookEnabled bool = false
@description('AUTH_ENTRA_MFA_ACR (AIV-P1-396): the acr value the tenant sets after a second factor, when its ID token does not list mfa in amr (docs/runbooks/apply-auth-hardening.md). Empty leaves the setting out: only amr counts.')
param entraMfaAcr string = ''

@description('AUTH_ENTRA_REQUIRE_AUTH_TIME (AIV-P1-772): sign a person in at the tenant only when the ID token\'s auth_time is from that attempt. True only once both app registrations send that optional claim and the app\'s log reads fresh (docs/runbooks/recruiter-sign-in.md), or nobody can sign in there. False leaves the setting out: the verdict is only logged.')
param entraRequireAuthTime bool = false
@description('The uploads storage account\'s blob endpoint (modules/storage.bicep, AIV-P0-016).')
param blobUrl string
@description('The AI service\'s internal URL and app registration audience (AIV-P2-068); empty when it is not deployed.')
param aiServiceUrl string = ''
param aiServiceAudience string = ''
@description('Whether Defender scans uploads; off in dev only (owner, 20 Nov 2026).')
param malwareScanning bool
@description('ADMIN_SECOND_FACTOR (AIV-P1-396): false waives a workspace admin\'s second factor; only dev and test may, the app refuses it on the pilot and production.')
param adminSecondFactor bool
@description('Whether the recruiter pilot closes the candidate site and hides prices (AIV-P2-094).')
param pilotMode bool
@description('Whether email, invitations and public listings leave the app (AIV-P1-165); off in the pilot (AIV-P1-212).')
param outbound bool
@description('TELEMETRY_SAMPLING_RATIO: the share of traces exported (AIV-P1-124, main.bicep).')
param samplingRatio string
@description('MAINTENANCE (AIV-P1-347, AIV-P1-450): on takes every page down behind the branded 503; the probes keep answering.')
param maintenance bool
@description('STATUS_URL: the https status page the branded 503 links to; empty shows no link.')
param statusUrl string
@description('The app registration and sender of Event Grid\'s Entra token (AIV-P1-416, delivery-reports.md); empty without them.')
param acsWebhookAudience string = ''
param acsWebhookCallerId string = ''
@description('The Front Door host name and profile id (AIV-P1-402, frontdoor.bicep); both empty without it.')
param publicHost string = ''
param frontDoorId string = ''

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' existing = {
  name: containerAppsEnvName
}

var probe = { port: 3000, scheme: 'HTTP' }
var appName = 'ca-${brand}-web-${env}'
// Candidate sign-in (AIV-P0-011): added only once the app exists, since an apply fails on a missing Key Vault secret.
var candidateSecrets = empty(entraCandidateClientId)
  ? []
  : [
      {
        name: 'entra-candidate-client-secret'
        keyVaultUrl: '${keyVaultUri}secrets/entra-candidate-client-secret'
        identity: appIdentityId
      }
      // The candidate side's own session secret list (AIV-P1-399): the pilot and production refuse to start without it.
      {
        name: 'candidate-auth-secret'
        keyVaultUrl: '${keyVaultUri}secrets/candidate-auth-secret'
        identity: appIdentityId
      }
    ]
var candidateEnv = empty(entraCandidateClientId)
  ? []
  : [
      { name: 'AUTH_ENTRA_CANDIDATE_CLIENT_ID', value: entraCandidateClientId }
      { name: 'AUTH_ENTRA_CANDIDATE_CLIENT_SECRET', secretRef: 'entra-candidate-client-secret' }
      { name: 'CANDIDATE_AUTH_SECRET', secretRef: 'candidate-auth-secret' }
    ]
// AIV-P1-396: the tenant's second-factor acr, only when the owner found the ID token needs it.
var mfaAcrEnv = empty(entraMfaAcr) ? [] : [{ name: 'AUTH_ENTRA_MFA_ACR', value: entraMfaAcr }]
var requireAuthTimeEnv = entraRequireAuthTime ? [{ name: 'AUTH_ENTRA_REQUIRE_AUTH_TIME', value: '1' }] : []
// Behind Front Door the client address is one hop further, and a request without the profile's id is refused.
var edgeEnv = empty(frontDoorId)
  ? []
  : [
      { name: 'TRUSTED_PROXY_HOPS', value: '1' }
      { name: 'FRONT_DOOR_ID', value: frontDoorId }
    ]
// AIV-P1-416: accept Event Grid's Microsoft Entra token too, once its app registration exists.
var webhookEnv = empty(acsWebhookAudience)
  ? []
  : [
      { name: 'ACS_WEBHOOK_TENANT_ID', value: tenant().tenantId }
      { name: 'ACS_WEBHOOK_AUDIENCE', value: acsWebhookAudience }
      { name: 'ACS_WEBHOOK_CALLER_ID', value: acsWebhookCallerId }
    ]
var statusEnv = empty(statusUrl) ? [] : [{ name: 'STATUS_URL', value: statusUrl }]
// Google sign-in (AIV-P0-928): added only once the client exists, for the same reason.
var proofSecrets = githubProofEnabled ? [
  { name: 'github-proof-id', keyVaultUrl: '${keyVaultUri}secrets/github-proof-id', identity: appIdentityId }
  { name: 'github-proof-secret', keyVaultUrl: '${keyVaultUri}secrets/github-proof-secret', identity: appIdentityId }
] : []
var proofEnv = githubProofEnabled ? [
  { name: 'GITHUB_PROOF_CLIENT_ID', secretRef: 'github-proof-id' }
  { name: 'GITHUB_PROOF_CLIENT_SECRET', secretRef: 'github-proof-secret' }
] : []

// Stripe (AIV-P4-004): added only once its secrets exist, for the same reason.
var stripeSecrets = stripeEnabled ? [
  { name: 'stripe-secret-key', keyVaultUrl: '${keyVaultUri}secrets/stripe-secret-key', identity: appIdentityId }
  { name: 'stripe-webhook-secret', keyVaultUrl: '${keyVaultUri}secrets/stripe-webhook-secret', identity: appIdentityId }
] : []
var stripeEnv = stripeEnabled ? [
  { name: 'STRIPE_SECRET_KEY', secretRef: 'stripe-secret-key' }
  { name: 'STRIPE_WEBHOOK_SECRET', secretRef: 'stripe-webhook-secret' }
] : []

// Microsoft Teams (AIV-P1-198): added only once the app registration exists, for the same reason.
var teamsSecrets = empty(teamsClientId)
  ? []
  : [
      { name: 'teams-client-secret', keyVaultUrl: '${keyVaultUri}secrets/teams-client-secret', identity: appIdentityId }
      {
        name: 'teams-token-encryption-key'
        keyVaultUrl: '${keyVaultUri}secrets/teams-token-encryption-key'
        identity: appIdentityId
      }
    ]
var teamsEnv = empty(teamsClientId)
  ? []
  : [
      { name: 'TEAMS_CLIENT_ID', value: teamsClientId }
      { name: 'TEAMS_CLIENT_SECRET', secretRef: 'teams-client-secret' }
      { name: 'TEAMS_TOKEN_ENCRYPTION_KEY', secretRef: 'teams-token-encryption-key' }
    ]

// Outlook (AIV-P2-173): the Teams app registration, plus a key of its own that seals the mail tokens.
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

var googleSecrets = empty(googleClientId)
  ? []
  : [{ name: 'google-client-secret', keyVaultUrl: '${keyVaultUri}secrets/google-client-secret', identity: appIdentityId }]
var googleEnv = empty(googleClientId)
  ? []
  : [
      { name: 'AUTH_GOOGLE_CLIENT_ID', value: googleClientId }
      { name: 'AUTH_GOOGLE_CLIENT_SECRET', secretRef: 'google-client-secret' }
    ]

// The AI service (AIV-P2-068): @credalent/ai sends its tasks there with the app identity's token.
var aiServiceEnv = empty(aiServiceUrl)
  ? []
  : [
      { name: 'AI_SERVICE_URL', value: aiServiceUrl }
      { name: 'AI_SERVICE_AUDIENCE', value: aiServiceAudience }
    ]

resource web 'Microsoft.App/containerApps@2024-03-01' = {
  name: appName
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
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 3000
        transport: 'auto'
        allowInsecure: false
      }
      // Every secret is a Key Vault reference read with the app identity; no literal secret lives on the app.
      secrets: concat([
        { name: 'appinsights-connection-string', keyVaultUrl: appInsightsSecretUri, identity: appIdentityId }
        // Recruiter sign-in (AIV-P0-009). Both secrets must exist in the vault before an apply.
        {
          name: 'entra-recruiter-client-secret'
          keyVaultUrl: '${keyVaultUri}secrets/entra-recruiter-client-secret'
          identity: appIdentityId
        }
        { name: 'auth-secret', keyVaultUrl: '${keyVaultUri}secrets/auth-secret', identity: appIdentityId }
        // Operator console (AIV-P2-035, ADR-012): the operators' emails. Must exist in the vault before an apply, or the
        // revision fails to start (docs/runbooks/operator-console.md).
        {
          name: 'platform-operator-emails'
          keyVaultUrl: '${keyVaultUri}secrets/platform-operator-emails'
          identity: appIdentityId
        }
        // ACS delivery-report webhook key (AIV-P0-017). Must exist in the vault before an apply.
        { name: 'acs-webhook-key', keyVaultUrl: '${keyVaultUri}secrets/acs-webhook-key', identity: appIdentityId }
        // The send log's column key (AIV-P0-017): the web app seals the invitation emails it queues (AIV-P1-003).
        {
          name: 'notifications-encryption-key'
          keyVaultUrl: '${keyVaultUri}secrets/notifications-encryption-key'
          identity: appIdentityId
        }
        // The delete-data links' own versioned keys (AIV-P1-408). Must exist in the vault before an apply; the pilot and
        // production refuse to start without them.
        { name: 'delete-link-keys', keyVaultUrl: '${keyVaultUri}secrets/delete-link-keys', identity: appIdentityId }
      ], candidateSecrets, googleSecrets, proofSecrets, stripeSecrets, teamsSecrets, outlookSecrets)
    }
    template: {
      containers: [
        {
          name: 'web'
          image: webImage
          env: concat([
            // pilot turns off synthetic-only behaviour (the email band, fake AI) and requires sign-in and scanning.
            { name: 'APP_ENV', value: env }
            // Every span and log names its environment, and the cloud role name its app (AIV-P1-124).
            { name: 'OTEL_RESOURCE_ATTRIBUTES', value: 'deployment.environment=${env}' }
            { name: 'OTEL_SERVICE_NAME', value: '${brand}-web-${env}' }
            { name: 'TELEMETRY_SAMPLING_RATIO', value: samplingRatio }
            { name: 'COMMIT_SHA', value: commitSha }
            // No password: packages/db signs in as credalent_<env>_app with the identity's Entra token, as aivera_app (ADR-017 point 5).
            {
              name: 'DATABASE_URL'
              value: 'postgres://${databaseName}_app@${databaseHost}:5432/${databaseName}?sslmode=verify-full&role=aivera_app'
            }
            { name: 'AZURE_CLIENT_ID', value: appIdentityClientId }
            // @credalent/ai calls https://<name>.openai.azure.com with the identity's token (AIV-P0-034).
            { name: 'AZURE_OPENAI_RESOURCE_NAME', value: aiResourceName }
            { name: 'AI_LIGHT_DEPLOYMENT', value: aiLightDeployment ? 'on' : 'off' }
            { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', secretRef: 'appinsights-connection-string' }
            // The External ID tenant and its recruiter app registration (not secrets; main.bicep).
            { name: 'AUTH_ENTRA_TENANT_SUBDOMAIN', value: entraTenantSubdomain }
            { name: 'AUTH_ENTRA_TENANT_ID', value: entraTenantId }
            { name: 'AUTH_ENTRA_CLIENT_ID', value: entraRecruiterClientId }
            { name: 'AUTH_ENTRA_CLIENT_SECRET', secretRef: 'entra-recruiter-client-secret' }
            { name: 'AUTH_SECRET', secretRef: 'auth-secret' }
            { name: 'PLATFORM_OPERATOR_EMAILS', secretRef: 'platform-operator-emails' }
            { name: 'ACS_WEBHOOK_KEY', secretRef: 'acs-webhook-key' }
            { name: 'NOTIFICATIONS_ENCRYPTION_KEY', secretRef: 'notifications-encryption-key' }
            { name: 'DELETE_LINK_KEYS', secretRef: 'delete-link-keys' }
            // The public origin: the container listens on 0.0.0.0:3000, so without this Auth.js redirects to https://0.0.0.0:3000.
            { name: 'AUTH_URL', value: 'https://${empty(publicHost) ? '${appName}.${environment.properties.defaultDomain}' : publicHost}' }
            // Uploads (AIV-P0-016). With scanning off the web app settles uploads itself after re-checking the blob.
            { name: 'AZURE_STORAGE_BLOB_URL', value: blobUrl }
            { name: 'MALWARE_SCANNING', value: malwareScanning ? 'on' : 'off' }
            { name: 'ADMIN_SECOND_FACTOR', value: adminSecondFactor ? 'on' : 'off' }
            // The recruiter pilot (AIV-P2-094): the candidate site answers 404 and no price or plan shows.
            { name: 'PILOT_MODE', value: pilotMode ? 'on' : 'off' }
            // Email, invitations and public listings (AIV-P1-165); on needs NOTIFICATIONS_ENCRYPTION_KEY and AUTH_URL, set above.
            { name: 'OUTBOUND', value: outbound ? 'on' : 'off' }
            // AIV-P2-182: the worker sends the 09:00 summary, so this app leaves those emails to it.
            { name: 'NEEDS_YOU_SUMMARY', value: outbound ? 'on' : 'off' }
            { name: 'MAINTENANCE', value: maintenance ? 'on' : 'off' }
          ], candidateEnv, googleEnv, proofEnv, stripeEnv, teamsEnv, outlookEnv, mfaAcrEnv, requireAuthTimeEnv, aiServiceEnv, edgeEnv, webhookEnv, statusEnv)
          resources: { cpu: json('0.5'), memory: '1Gi' }
          probes: [
            { type: 'Liveness', httpGet: union(probe, { path: '/api/health' }), periodSeconds: 30 }
            // AIV-P1-450: a new revision takes traffic only once its database answers (Startup, up to 2 minutes). After
            // that a database outage must not take the replica out of rotation: the ingress would serve its own page,
            // where a replica left in rotation serves the branded 503 (apps/web/src/proxy.ts). So readiness does not
            // check the database; the availability test and the deploy smoke test still call /api/ready from outside.
            // This holds for a replica that is already running: one that restarts during the outage waits on Startup, and
            // MAINTENANCE makes a new revision, so it is switched on before the database goes down (monitoring.md).
            { type: 'Startup', httpGet: union(probe, { path: '/api/ready' }), periodSeconds: 12, timeoutSeconds: 3, failureThreshold: 10 }
            { type: 'Readiness', httpGet: union(probe, { path: '/api/health' }), periodSeconds: 10, timeoutSeconds: 3 }
          ]
        }
      ]
      // One replica always runs: scaling to zero made the first click after 5 idle minutes wait on a cold start (owner, 30 Nov 2026).
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
}

output webFqdn string = web.properties.configuration.ingress.fqdn
