param name string
param planName string
@description('App Service Plan SKU name (e.g., Y1 for Consumption, B1 for Basic, S1 for Standard, EP1 for Premium).')
param planSkuName string = 'Y1'
@description('App Service Plan SKU tier (Dynamic, Basic, Standard, PremiumV2, ElasticPremium, etc.).')
param planSkuTier string = 'Dynamic'
@description('App Service Plan capacity (instances) for non-consumption plans.')
param planSkuCapacity int = 1
param location string
@secure()
param storageConn string
param storageAccountName string
@secure()
param storageAccountKey string
param appInsightsInstrumentationKey string
param cosmosDbName string
@secure()
param cosmosConnectionString string
param uploadsContainerName string = 'pet-images'
param assetsContainerName string = 'pet-assets'
param returnsContainerName string = 'pet-returns'
param mockupsContainerName string = 'mockups'
param mockupAssetsContainerName string = 'mockup-assets'
param commentsImagesContainerName string = 'comment-images'
param articlesImagesContainerName string = 'article-images'
param cartoonizeQueueName string = 'cartoonize'
param mockupQueueName string = 'printful-mockups'
param localMockupQueueName string = 'local-mockups'
param storeMockupQueueName string = 'store-mockup-init'
param b2cDomain string = '00000000-0000-0000-0000-000000000000.ciamlogin.com'
param b2cClientId string = '11111111-1111-1111-1111-111111111111'
param b2cTenantId string = '00000000-0000-0000-0000-000000000000'
param b2CApiAudience string = '22222222-2222-2222-2222-222222222222'
param b2cAuthority string = 'https://00000000-0000-0000-0000-000000000000.ciamlogin.com/00000000-0000-0000-0000-000000000000'
param mockupNotifyQueueName string = 'mockup-ready-notifications'
param environment string = 'dev'
param printfulStoreId string = '00000001'
param printfulAutoConfirm string = 'false'
param mockupRateLimitMs string = '600'
param enableMockupPolling string = 'true'
param mockupPollSchedule string = '0 */1 * * * *'
@description('Custom domains to bind to the Function App (CNAME).')
param customDomains array = []
@description('Custom domains to issue managed certificates for (must match customDomains order).')
param managedCertDomains array = customDomains
@description('Subnet resource ID for Function App VNet integration.')
param workloadSubnetId string = ''
@description('Arbitrary additional app settings injected verbatim.')
param customAppSettings object = {}

@description('If true, add Key Vault references for configured secrets.')
param useKvRefs bool = false

@description('Key Vault URI (e.g., https://your-kv-host/). Only used when useKvRefs=true.')
param keyVaultUri string = ''

@description('Map of Function App setting name -> Key Vault secret name.')
param kvSettingsMap object = {
  STRIPE_SECRET_KEY: 'STRIPE-SECRET-KEY'
  STRIPE_PUBLISHABLE_KEY: 'STRIPE-PUBLISHABLE-KEY'
  STRIPE_WEBHOOK_SECRET: 'STRIPE-WEBHOOK-SECRET'
  OPENAI_API_KEY: 'OPENAI-API-KEY'
  PRINTFUL_API_KEY: 'PRINTFUL-API-KEY'
  PRINTFUL_WEBHOOK_TOKEN: 'PRINTFUL-WEBHOOK-TOKEN'
  SHIPPO_API_KEY: 'SHIPPO-API-KEY'
  SHIPPO_WEBHOOK_TOKEN: 'SHIPPO-WEBHOOK-TOKEN'
  ADMIN_API_KEY: 'ADMIN-API-KEY'
  GUEST_JWK_PRIVATE: 'GUEST-JWK-PRIVATE'
  GUEST_JWK_PUBLIC: 'GUEST-JWK-PUBLIC'
  COSMOS_CONN_STRING: 'COSMOS-CONN-STRING'
}

@description('Enable Always On for dedicated plans (Basic and above). Ignored on Consumption.')
param alwaysOn bool = false

@description('CORS allowed origins for the Function App (siteConfig.cors). Leave empty to skip ARM-level CORS config.')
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
  properties: { reserved: true } // Linux
}

var kvSecretSettings = [for setting in ((useKvRefs && !empty(keyVaultUri)) ? items(kvSettingsMap) : []): {
  name: setting.key
  value: '@Microsoft.KeyVault(SecretUri=${keyVaultUri}secrets/${setting.value})'
}]

var customSettings = [for setting in items(customAppSettings): {
  name: setting.key
  value: string(setting.value)
}]

var networkSettings = empty(workloadSubnetId) ? [] : [
  { name: 'WEBSITE_VNET_ROUTE_ALL', value: '1' }
]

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
  { name: 'UPLOADS_CONTAINER', value: uploadsContainerName }
  { name: 'ASSETS_CONTAINER', value: assetsContainerName }
  { name: 'RETURNS_CONTAINER', value: returnsContainerName }
  { name: 'MOCKUP_CONTAINER', value: mockupsContainerName }
  { name: 'MOCKUP_ASSETS_CONTAINER', value: mockupAssetsContainerName }
  { name: 'LOCAL_MOCKUP_ASSET_CONTAINER', value: mockupAssetsContainerName }
  { name: 'COMMENTS_IMAGES_CONTAINER', value: commentsImagesContainerName }
  { name: 'ARTICLES_IMAGES_CONTAINER', value: articlesImagesContainerName }
  { name: 'BLOB_CONTAINER', value: uploadsContainerName }
]

// Always use the real queue name - the main function app sends to this queue,
// and the dedicated mockup function app reads from it
var queueSettings = [
  { name: 'QUEUE_NAME', value: cartoonizeQueueName }
  { name: 'CARTOONIZE_QUEUE', value: cartoonizeQueueName }
  { name: 'MOCKUP_QUEUE_NAME', value: mockupQueueName }
  { name: 'PRINTFUL_MOCKUP_QUEUE', value: mockupQueueName }
  { name: 'LOCAL_MOCKUP_QUEUE', value: localMockupQueueName }
  { name: 'STORE_MOCKUP_INIT_QUEUE', value: storeMockupQueueName }
  { name: 'MOCKUP_NOTIFY_QUEUE', value: mockupNotifyQueueName }
]

var cosmosSettings = [
  { name: 'COSMOS_DB_ID', value: cosmosDbName }
  { name: 'COSMOS_PETS_CONTAINER', value: 'pets' }
]

var cosmosConnectionSetting = (useKvRefs && contains(kvSettingsMap, 'COSMOS_CONN_STRING'))
  ? []
  : [
      { name: 'COSMOS_CONN_STRING', value: cosmosConnectionString }
    ]

var b2cSettings = [
  { name: 'B2C_DOMAIN', value: b2cDomain }
  { name: 'B2C_CLIENT_ID', value: b2cClientId }
  { name: 'B2C_TENANT_ID', value: b2cTenantId }
  { name: 'B2C_API_AUDIENCE', value: b2CApiAudience }
  { name: 'B2C_AUTHORITY', value: b2cAuthority }
]

var printfulSettings = [
  { name: 'PRINTFUL_STORE_ID', value: printfulStoreId }
  { name: 'PRINTFUL_AUTO_CONFIRM', value: printfulAutoConfirm }
  { name: 'MOCKUP_RATE_LIMIT_MS', value: mockupRateLimitMs }
      { name: 'ENABLE_MOCKUP_POLLING', value: enableMockupPolling }
      { name: 'MOCKUP_POLL_SCHEDULE', value: mockupPollSchedule }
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
          networkSettings,
          storageSettings,
          queueSettings,
          cosmosSettings,
          cosmosConnectionSetting,
          customSettings,
          b2cSettings,
          printfulSettings,
          kvSecretSettings
        )
        ftpsState: 'Disabled'
        alwaysOn: alwaysOn
      },
      empty(corsAllowedOrigins) ? {} : {
        cors: {
          allowedOrigins: corsAllowedOrigins
          supportCredentials: false
        }
      },
      empty(workloadSubnetId) ? {} : {
        virtualNetworkSubnetId: workloadSubnetId
        vnetRouteAllEnabled: true
      }
    )
  }
}

resource managedCerts 'Microsoft.Web/certificates@2022-09-01' = [for domain in managedCertDomains: {
  name: '${domain}-${name}'
  location: location
  properties: {
    canonicalName: domain
    serverFarmId: plan.id
  }
}]

resource hostNameBindings 'Microsoft.Web/sites/hostNameBindings@2022-09-01' = [for (domain, i) in customDomains: {
  name: '${func.name}/${domain}'
  properties: union({
    hostNameType: 'Verified'
    customHostNameDnsRecordType: 'CName'
  }, length(managedCertDomains) > i ? {
    sslState: 'SniEnabled'
    thumbprint: managedCerts[i].properties.thumbprint
  } : {})
}]

output name string = func.name
output defaultHostName string = func.properties.defaultHostName
output principalId string = func.identity.principalId
output outboundIps string = string(func.properties.outboundIpAddresses ?? '')
output possibleOutboundIps string = string(func.properties.possibleOutboundIpAddresses ?? '')
