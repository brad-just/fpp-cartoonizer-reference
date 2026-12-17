using '../main.bicep'

param projectName = 'petapp'
param environment = 'dev'
param location    = 'westus3'
param staticWebAppLocation = 'westus2'

param createFunctionApp = true
param staticWebAppSku = 'Free'
param functionPlanSkuName = 'Y1'
param functionPlanSkuTier = 'Dynamic'
param functionPlanSkuCapacity = 1
param functionAlwaysOn = false

// Dedicated mockup rendering Function App (Consumption Y1 - scales to zero, auto-scales under load)
param createMockupFunctionApp = true
param mockupFunctionPlanSkuName = 'Y1'
param mockupFunctionPlanSkuTier = 'Dynamic'
param mockupFunctionAlwaysOn = false
param functionCorsAllowedOrigins = [
  'http://localhost:8081'
  'http://localhost:3000'
  'http://localhost:19006'
  'http://127.0.0.1:8081'
  'http://127.0.0.1:3000'
  'http://127.0.0.1:19006'
  'https://white-ocean-06916a71e.3.azurestaticapps.net'
]
param enableCosmosFreeTier = true
param storageSku = 'Standard_LRS'
param enableKeyVault = true
param enablePurgeProtection = true
param kvAdminObjectId = '33333333-3333-3333-3333-333333333333'
param functionAppPrincipalId = ''
param cosmosDbName = 'petapp'
param exposeSensitiveOutputs = true
param useKvRefs = true
param enablePrivateLink = false
param enableStoragePrivateLink = false
param enableCosmosPrivateLink = false
param enableKeyVaultPrivateLink = false
param createNewVnet = true
param vnetName = 'vnet-pe'
param vnetAddressPrefix = '10.20.0.0/16'
param workloadSubnetPrefix = '10.20.0.0/24'
param peSubnetPrefix = '10.20.1.0/24'
param existingVnetId = ''
param peSubnetResourceId = ''

// Storage containers & queues that match services/functions env defaults
param uploadsContainerName = 'pet-images'
param assetsContainerName = 'pet-assets'
param returnsContainerName = 'pet-returns'
param mockupsContainerName = 'mockups'
param mockupAssetsContainerName = 'mockup-assets'
param commentsImagesContainerName = 'comment-images'
param articlesImagesContainerName = 'article-images'
param extraBlobContainers = []

param cartoonizeQueueName = 'cartoonize'
param mockupQueueName = 'printful-mockups'
param localMockupQueueName = 'local-mockups'
param storeMockupInitQueueName = 'store-mockup-init'
param mockupNotifyQueueName = 'mockup-ready-notifications'
param extraStorageQueues = []
param printfulStoreId = '00000001'

// Enable web dev CORS only in dev
param blobCorsAllowedOrigins = [
  'http://localhost:8081'
  'http://localhost:3000'
  'http://localhost:19006'
  'http://127.0.0.1:8081'
  'https://white-ocean-06916a71e.3.azurestaticapps.net'
]

// App settings: keep empty object for dev defaults; override per-env as needed
param functionAppSettings = {
  SHARE_APP_BASE: 'https://white-ocean-06916a71e.3.azurestaticapps.net'
  SHARE_BRAND: 'Furrywise'
}

// Key Vault secret map mirrors infra/modules/functionapp.bicep defaults
param kvSettingsMap = {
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
