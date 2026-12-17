param accountName string
param location string
@allowed([
  'Standard_LRS'
  'Standard_GRS'
  'Standard_RAGRS'
  'Standard_ZRS'
  'Premium_LRS'
])
param skuName string = 'Standard_LRS'

/**
 * Blob containers to ensure exist.
 * Defaults include existing "pet-images"/"pet-assets" plus "comment-images" and "article-images".
 */
param containers array = [
  'pet-images'
  'pet-assets'
  'comment-images'
  'article-images'
]

/**
 * Storage queues to ensure exist.
 * Defaults include your existing "cartoonize".
 */
param queues array = [
  'cartoonize'
]

@description('Enable blob CORS (typically only in dev).')
param enableBlobCors bool = false

@description('Allowed CORS origins for Blob service (use dev URLs).')
param blobCorsAllowedOrigins array = []

resource account 'Microsoft.Storage/storageAccounts@2023-01-01' = {
  name: accountName
  location: location
  sku: { name: skuName }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
    supportsHttpsTrafficOnly: true
  }
  tags: { module: 'storage' }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-01-01' = {
  name: 'default'
  parent: account
  properties: enableBlobCors && length(blobCorsAllowedOrigins) > 0 ? {
    cors: {
      corsRules: [
        {
          allowedOrigins: blobCorsAllowedOrigins
          allowedMethods: [
            'GET'
            'HEAD'
            'OPTIONS'
            'PUT'
          ]
          allowedHeaders: ['*']
          exposedHeaders: ['*']
          maxAgeInSeconds: 3600
        }
      ]
    }
  } : {}
}

// Create each requested container (private access)
@batchSize(5)
resource blobContainers 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-01-01' = [for c in containers: {
  name: c
  parent: blobService
  properties: {
    publicAccess: 'None'
  }
}]

resource queueService 'Microsoft.Storage/storageAccounts/queueServices@2023-01-01' = {
  name: 'default'
  parent: account
  properties: {}
}

@batchSize(5)
resource storageQueues 'Microsoft.Storage/storageAccounts/queueServices/queues@2023-01-01' = [for q in queues: {
  name: q
  parent: queueService
}]

var storageKeys = account.listKeys()
var primaryKey = storageKeys.keys[0].value

/* ---- Outputs ---- */
output storageAccountName string = account.name
output storageAccountId string = account.id
output blobEndpoint string = account.properties.primaryEndpoints.blob
output connectionString string = 'DefaultEndpointsProtocol=https;AccountName=${account.name};AccountKey=${primaryKey};EndpointSuffix=${environment().suffixes.storage}'
output accountPrimaryKey string = primaryKey
output containerNames array = containers
output queueNames array = queues
