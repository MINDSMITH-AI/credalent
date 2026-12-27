// AIV-P1-402: Azure Front Door in front of the web app, with per-client-address rate limits at the edge. Off by default
// (main.bicep `frontDoor`): it costs money every month, and turning it on moves the public host name
// (docs/runbooks/front-door.md).
// shortcut: Standard has custom rules only; the managed rule set needs Premium_AzureFrontDoor, so it is added with that
// sku and not otherwise.
param env string
param brand string
param tags object
@allowed(['Standard_AzureFrontDoor', 'Premium_AzureFrontDoor'])
param sku string
@description('The web app\'s own host name, which Front Door forwards to.')
param originHostName string

// Requests per client address per minute, by path. A rule counts only the paths it names.
var rateRules = [
  { name: 'oauthToken', limit: 30, paths: ['/oauth/token'] }
  { name: 'signIn', limit: 30, paths: ['/sign-in', '/signup', '/oauth/register', '/oauth/consent', '/api/auth/', '/api/candidate-auth/', '/candidates/sign-in'] }
  { name: 'linkPages', limit: 60, paths: ['/r/', '/i/', '/pick/', '/share/'] }
]

resource waf 'Microsoft.Network/FrontDoorWebApplicationFirewallPolicies@2024-02-01' = {
  name: 'waf${brand}${env}'
  location: 'global'
  tags: tags
  sku: { name: sku }
  properties: {
    policySettings: { enabledState: 'Enabled', mode: 'Prevention', customBlockResponseStatusCode: 429 }
    customRules: {
      rules: concat(
        map(rateRules, (rule, i) => {
          name: rule.name
          priority: 100 + i
          ruleType: 'RateLimitRule'
          rateLimitDurationInMinutes: 1
          rateLimitThreshold: rule.limit
          action: 'Block'
          matchConditions: [
            // Decoded first, so a percent-encoded path counts as the path it names.
            {
              matchVariable: 'RequestUri'
              operator: 'RegEx'
              matchValue: map(rule.paths, path => '^https?://[^/]+${path}')
              transforms: ['UrlDecode']
            }
          ]
        }),
        [
          // Every write, upload link requests among them (they are server actions on their page's own path).
          {
            name: 'writes'
            priority: 200
            ruleType: 'RateLimitRule'
            rateLimitDurationInMinutes: 1
            // High enough for a whole office behind one address and a bulk CV upload.
            rateLimitThreshold: 600
            action: 'Block'
            matchConditions: [{ matchVariable: 'RequestMethod', operator: 'Equal', matchValue: ['POST'] }]
          }
        ]
      )
    }
    managedRules: {
      managedRuleSets: sku == 'Premium_AzureFrontDoor'
        ? [{ ruleSetType: 'Microsoft_DefaultRuleSet', ruleSetVersion: '2.1', ruleSetAction: 'Block' }]
        : []
    }
  }
}

resource profile 'Microsoft.Cdn/profiles@2024-02-01' = {
  name: 'afd-${brand}-${env}'
  location: 'global'
  tags: tags
  sku: { name: sku }
}

resource endpoint 'Microsoft.Cdn/profiles/afdEndpoints@2024-02-01' = {
  parent: profile
  name: '${brand}-${env}'
  location: 'global'
  tags: tags
}

resource originGroup 'Microsoft.Cdn/profiles/originGroups@2024-02-01' = {
  parent: profile
  name: 'web'
  properties: {
    loadBalancingSettings: { sampleSize: 4, successfulSamplesRequired: 3 }
    healthProbeSettings: { probePath: '/api/health', probeRequestType: 'GET', probeProtocol: 'Https', probeIntervalInSeconds: 100 }
  }
}

resource origin 'Microsoft.Cdn/profiles/originGroups/origins@2024-02-01' = {
  parent: originGroup
  name: 'web'
  properties: {
    hostName: originHostName
    originHostHeader: originHostName
    httpsPort: 443
  }
}

resource route 'Microsoft.Cdn/profiles/afdEndpoints/routes@2024-02-01' = {
  parent: endpoint
  name: 'web'
  properties: {
    originGroup: { id: originGroup.id }
    supportedProtocols: ['Http', 'Https']
    httpsRedirect: 'Enabled'
    forwardingProtocol: 'HttpsOnly'
    linkToDefaultDomain: 'Enabled'
    patternsToMatch: ['/*']
  }
  dependsOn: [origin]
}

resource security 'Microsoft.Cdn/profiles/securityPolicies@2024-02-01' = {
  parent: profile
  name: 'waf'
  properties: {
    parameters: {
      type: 'WebApplicationFirewall'
      wafPolicy: { id: waf.id }
      associations: [{ domains: [{ id: endpoint.id }], patternsToMatch: ['/*'] }]
    }
  }
}

output hostName string = endpoint.properties.hostName
output frontDoorId string = profile.properties.frontDoorId
