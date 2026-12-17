@description('Function App name')
param name string

@description('App Service Plan name')
param planName string

@description('App Service Plan SKU name (Y1 for Consumption)')
param planSkuName string = 'Y1'

@description('App Service Plan SKU tier (Dynamic for Consumption)')
param planSkuTier string = 'Dynamic'

@description('App Service Plan capacity (instances) for non-consumption plans.')
param planSkuCapacity int = 1

@description('Azure region')
param location string

@secure()
@description('Storage connection string')
param storageConn string

@description('Storage account name')
param storageAccountName string

@secure()
@description('Storage account key')
param storageAccountKey string

@description('Application Insights instrumentation key')
param appInsightsInstrumentationKey string

@description('Queue name for local mockup jobs')
param localMockupQueueName string = 'local-mockups'

@description('Queue name for mockup ready notifications')
param mockupNotifyQueueName string = 'mockup-ready-notifications'

@description('Rendered mockups blob container')
param mockupsContainerName string = 'mockups'

@description('Static mockup asset container (masks/base images)')
param mockupAssetsContainerName string = 'mockup-assets'

@description('Cosmos DB database name')
param cosmosDbName string = 'petapp'

@secure()
@description('Cosmos DB connection string')
param cosmosConnectionString string

@description('Environment tag (dev, test, prod)')
param environment string = 'dev'

@description('Enable Always On (ignored on Consumption)')
param alwaysOn bool = false

@description('Minimum elastic instance count for Premium plans (0 = scale to zero)')
param minimumElasticInstanceCount int = 0

@description('Maximum burst for Premium plans')
param maximumElasticWorkerCount int = 10

@description('Arbitrary additional app settings')
param customAppSettings object = {}

@description('Additional CORS allowed origins for HTTP endpoints')
param corsAllowedOrigins array = []

var planSku = planSkuTier == 'Dynamic'
  ? {
      name: planSkuName
      tier: planSkuTier
    }
  : {
      name: planSkuName
      tier: planSkuTier
      capacity: planSkuCapacity
    }

resource plan 'Microsoft.Web/serverfarms@2022-09-01' = {
  name: planName
  location: location
  kind: 'functionapp'
  sku: planSku
  properties: {
    reserved: true // Linux
    maximumElasticWorkerCount: planSkuTier == 'ElasticPremium' ? maximumElasticWorkerCount : null
  }
}

var customSettings = [for setting in items(customAppSettings): {
  name: setting.key
  value: string(setting.value)
}]

var baseSettings = [
  { name: 'FUNCTIONS_WORKER_RUNTIME', value: 'node' }
  { name: 'FUNCTIONS_EXTENSION_VERSION', value: '~4' }
  { name: 'WEBSITE_RUN_FROM_PACKAGE', value: '1' }
  { name: 'APPINSIGHTS_INSTRUMENTATIONKEY', value: appInsightsInstrumentationKey }
  { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: 'InstrumentationKey=${appInsightsInstrumentationKey}' }
  { name: 'APP_ENV', value: environment }
  { name: 'NODE_ENV', value: environment }
]

var storageSettings = [
  { name: 'AzureWebJobsStorage', value: storageConn }
  { name: 'STORAGE_CONN', value: storageConn }
  { name: 'STORAGE_ACCOUNT', value: storageAccountName }
  { name: 'STORAGE_KEY', value: storageAccountKey }
  { name: 'MOCKUP_CONTAINER', value: mockupsContainerName }
  { name: 'MOCKUP_ASSETS_CONTAINER', value: mockupAssetsContainerName }
  { name: 'LOCAL_MOCKUP_ASSET_CONTAINER', value: mockupAssetsContainerName }
]

var queueSettings = [
  { name: 'LOCAL_MOCKUP_QUEUE', value: localMockupQueueName }
  { name: 'MOCKUP_NOTIFY_QUEUE', value: mockupNotifyQueueName }
]

var cosmosSettings = [
  { name: 'COSMOS_DB_ID', value: cosmosDbName }
  { name: 'COSMOS_CONN_STRING', value: cosmosConnectionString }
]

resource func 'Microsoft.Web/sites@2022-09-01' = {
  name: name
  location: location
  kind: 'functionapp,linux'
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: union({
        linuxFxVersion: 'Node|22'
        appSettings: concat(
          baseSettings,
          storageSettings,
          queueSettings,
          cosmosSettings,
          customSettings
        )
        ftpsState: 'Disabled'
        alwaysOn: alwaysOn
        minimumElasticInstanceCount: planSkuTier == 'ElasticPremium' ? minimumElasticInstanceCount : null
      },
      empty(corsAllowedOrigins) ? {} : {
        cors: {
          allowedOrigins: corsAllowedOrigins
          supportCredentials: false
        }
      }
    )
  }
}

output name string = func.name
output defaultHostName string = func.properties.defaultHostName
output principalId string = func.identity.principalId
