// ADR-017: non-prod's test environment in rg-credalent-nonprod. The shared values (vnetPrefix, postgresSku,
// backupRetentionDays) must match the other non-prod file: both applies write the shared server and VNet.
// Per-run and tenant values come from the owner's shell, so none is committed (infra/README.md).
using 'main.bicep'

param env = 'test'
param location = 'uaenorth'
param vnetPrefix = '10.50.0.0/16'
param postgresSku = 'Standard_B2ats_v2'
param backupRetentionDays = 7
// Synthetic data only, so email, invitations and public listings go out (owner, 1 Dec 2026; AIV-P1-212).
param outbound = true
// AIV-P2-094 (owner, 8 Dec 2026): test runs as the pilot will, candidate site closed.
param pilotMode = true

param imageTag = readEnvironmentVariable('IMAGE_TAG')
param alertEmail = readEnvironmentVariable('ALERT_EMAIL')
param entraTenantId = readEnvironmentVariable('ENTRA_TENANT_ID')
param entraRecruiterClientId = readEnvironmentVariable('ENTRA_RECRUITER_CLIENT_ID')
param googleClientId = readEnvironmentVariable('GOOGLE_CLIENT_ID', '')
// AIV-P1-198: once set, every later apply must pass it too, or that apply turns Teams off (docs/runbooks/microsoft-teams-app.md).
param teamsClientId = readEnvironmentVariable('TEAMS_CLIENT_ID', '')
param aiServiceAudience = readEnvironmentVariable('AI_SERVICE_AUDIENCE', '')
// AIV-P4-004: once `true`, every later apply must pass it too, or that apply turns payments off (docs/runbooks/plus-payments.md).
param stripeEnabled = readEnvironmentVariable('STRIPE_ENABLED', '') == 'true'
// AIV-P2-173: as teamsClientId, pass it on every later apply too (docs/runbooks/outlook-import.md).
param outlookEnabled = readEnvironmentVariable('OUTLOOK_ENABLED', '') == 'true'
