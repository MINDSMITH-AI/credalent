# Email delivery reports: the webhook's credentials (owner, AIV-P1-416)

Event Grid posts delivery reports to `/api/webhooks/acs-email`. The route takes the secret `acs-webhook-key` in the
`x-webhook-secret` header, or an Event Grid Microsoft Entra token. It no longer takes `?key=`.

## Switching over, once per environment

**Order matters: Event Grid does not retry a webhook's 401, so a report refused during a mismatch is lost.**

1. Before the release, add the header to the live subscription, keeping its URL:
   `az eventgrid system-topic event-subscription update -g <group> --system-topic-name evgt-credalent-acs-<env> -n email-delivery-reports --delivery-attribute-mapping x-webhook-secret static "$(az keyvault secret show --vault-name <vault> -n acs-webhook-key --query value -o tsv)" true`
2. Release the web app. It reads the header and ignores the URL.
3. Apply the Bicep, which drops `?key=` from the URL.
4. Send one email and check its row reads delivered or bounced, not `sent`.

Not yet tried: whether Event Grid sends the header on the validation handshake that step 3 runs. If the apply fails
validation with a 401, stop and report it; the subscription from step 1 keeps delivering.

Also check, for the ticket: whether the container app's ingress logs keep query strings. If they do, rotate the secret.

## Rotate the secret

1. Set `acs-webhook-key` to `<new>,<old>` (`openssl rand -hex 32` for the new one) and restart the web app.
2. Apply the Bicep: Event Grid now sends the new one.
3. Set the secret to `<new>` alone and restart the web app.

## Microsoft Entra delivery (optional)

1. Register an app in the subscription's own tenant and give it an application ID URI. Create its service principal.
2. Add the app role `AzureEventGridSecureWebhookSubscriber` and assign it to Event Grid's service principal and to
   whoever applies the template
   ([Microsoft's steps](https://learn.microsoft.com/en-us/azure/event-grid/secure-webhook-delivery)).
3. Read Event Grid's application id: `az ad sp list --display-name Microsoft.EventGrid --query "[].appId"`.
4. Apply with `acsWebhookAudience=<the ID URI>` and `acsWebhookCallerId=<that id>`, then keep both in the parameter file.
