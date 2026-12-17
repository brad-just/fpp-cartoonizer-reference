@description('Static Web App name.')
param name string

@description('Azure region for the Static Web App.')
param location string

@description('SKU name (Free or Standard).')
@allowed([
  'Free'
  'Standard'
])
param skuName string = 'Free'

@description('Optional tags to apply to the Static Web App.')
param tags object = {}

@description('Allow config file updates via deployment (keeps repo as source of truth).')
param allowConfigFileUpdates bool = true

@description('List of custom domains to bind to this Static Web App (requires DNS validation).')
param customDomains array = []

resource swa 'Microsoft.Web/staticSites@2023-12-01' = {
  name: name
  location: location
  tags: tags
  sku: {
    name: skuName
    tier: skuName
  }
  properties: {
    allowConfigFileUpdates: allowConfigFileUpdates
  }
}

resource swaCustomDomains 'Microsoft.Web/staticSites/customDomains@2023-12-01' = [for domain in customDomains: {
  name: '${swa.name}/${domain}'
  properties: {
    // Use TXT validation so apex/root domains work (CNAME not allowed at root).
    validationMethod: 'dns-txt-token'
  }
}]

output name string = swa.name
output defaultHostname string = swa.properties.defaultHostname
output id string = swa.id
