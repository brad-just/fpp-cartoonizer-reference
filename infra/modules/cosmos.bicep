param name string
param location string
param dbName string = 'petapp'
param enableFreeTier bool = true
@description('Optional list of CIDR/IP ranges allowed via Cosmos firewall.')
param allowedIpRanges array = []
@description('Allow access from public Azure datacenters.')
param allowAzureDatacenters bool = false

var ipRulesBase = [for ip in allowedIpRanges: {
  ipAddressOrRange: string(ip)
}]

var ipRules = allowAzureDatacenters
  ? concat(ipRulesBase, [ { ipAddressOrRange: '0.0.0.0' } ])
  : ipRulesBase

@description('Extra containers to deploy in addition to the defaults.')
param additionalContainers array = []

var baseContainers = [
  {
    id: 'carts'
    partitionKey: '/accountId'
  }
  {
    id: 'jobs'
    partitionKey: '/accountId'
  }
  {
    id: 'petAssets'
    partitionKey: '/accountId'
  }
  {
    id: 'pets'
    partitionKey: '/accountId'
  }
  {
    id: 'accounts'
    partitionKey: '/userId'
  }
  {
    id: 'accountLegal'
    partitionKey: '/accountId'
  }
  {
    id: 'legalDocuments'
    partitionKey: '/id'
  }
  {
    id: 'sessions'
    partitionKey: '/accountId'
  }
  {
    id: 'orders'
    partitionKey: '/accountId'
  }
  {
    id: 'catalog'
    partitionKey: '/id'
  }
  {
    id: 'comments'
    partitionKey: '/productId'
  }
  {
    id: 'articles'
    partitionKey: '/id'
  }
  {
    id: 'moderationLogs'
    partitionKey: '/accountId'
  }
  {
    id: 'mockupBatches'
    partitionKey: '/accountId'
  }
  {
    id: 'settings'
    partitionKey: '/id'
  }
  {
    id: 'emailList'
    partitionKey: '/id'
  }
  {
    id: 'shareLinks'
    partitionKey: '/id'
  }
  {
    id: 'rateLimits'
    partitionKey: '/id'
    defaultTtl: -1
  }
]

var containerConfigs = union(baseContainers, additionalContainers)

resource account 'Microsoft.DocumentDB/databaseAccounts@2023-04-15' = {
  name: name
  location: location
  kind: 'GlobalDocumentDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    enableFreeTier: enableFreeTier
    locations: [ { locationName: location, failoverPriority: 0 } ]
    consistencyPolicy: { defaultConsistencyLevel: 'Session' }
    capabilities: [ { name: 'EnableServerless' } ]
    publicNetworkAccess: 'Enabled'
    isVirtualNetworkFilterEnabled: !empty(ipRules)
    ipRules: ipRules
  }
}

resource db 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases@2023-04-15' = {
  name: dbName
  parent: account
  properties: {
    resource: { id: dbName }
    options: {}
  }
}

resource containers 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2023-04-15' = [for cfg in containerConfigs: {
  name: cfg.id
  parent: db
  properties: {
    resource: union({
      id: cfg.id
      partitionKey: {
        paths: [ cfg.partitionKey ]
        kind: 'Hash'
        version: 2
      }
      indexingPolicy: {
        indexingMode: 'consistent'
        automatic: true
      }
    }, contains(cfg, 'defaultTtl') ? { defaultTtl: cfg.defaultTtl } : {})
    options: (contains(cfg, 'options') && !empty(cfg.options)) ? cfg.options : {}
  }
}]

var keys = account.listKeys()
var connectionString = 'AccountEndpoint=${account.properties.documentEndpoint};AccountKey=${keys.primaryMasterKey};'

output accountName string = account.name
output accountId string   = account.id
output endpoint string    = account.properties.documentEndpoint
output primaryKey string  = keys.primaryMasterKey
output connectionString string = connectionString
output databaseName string = dbName
output containerNames array = [for cfg in containerConfigs: cfg.id]
