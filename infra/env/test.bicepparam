using '../main.bicep'

param projectName = 'petapp'
param environment = 'test'
param location    = 'westus3'
param staticWebAppLocation = 'westus2'

param createFunctionApp = true
param staticWebAppSku = 'Free'
param functionPlanSkuName = 'Y1'
param functionPlanSkuTier = 'Dynamic'
param functionPlanSkuCapacity = 1
param functionAlwaysOn = false

// Dedicated mockup rendering Function App (Consumption Y1 - scales to zero)
param createMockupFunctionApp = true
param mockupFunctionPlanSkuName = 'Y1'
param mockupFunctionPlanSkuTier = 'Dynamic'
param mockupFunctionAlwaysOn = false
param functionCorsAllowedOrigins = [
  'https://yellow-ocean-0cf77e21e.1.azurestaticapps.net'
]
param enableCosmosFreeTier = false
param storageSku = 'Standard_LRS'
param enableKeyVault = true
param enablePurgeProtection = true
param kvAdminObjectId = '33333333-3333-3333-3333-333333333333'
param functionAppPrincipalId = ''
param cosmosDbName = 'petapp'
param exposeSensitiveOutputs = false
param useKvRefs = true

param enablePrivateLink = false
param enableStoragePrivateLink = false
param enableCosmosPrivateLink = false
param enableKeyVaultPrivateLink = false
param createNewVnet = true
param vnetName = 'vnet-pe-test'
param vnetAddressPrefix = '10.21.0.0/16'
param workloadSubnetPrefix = '10.21.0.0/24'
param peSubnetPrefix = '10.21.1.0/24'
param existingVnetId = ''
param peSubnetResourceId = ''

param uploadsContainerName = 'pet-images'
param assetsContainerName = 'pet-assets'
param returnsContainerName = 'pet-returns'
param mockupsContainerName = 'mockups'
param mockupAssetsContainerName = 'mockup-assets'
param commentsImagesContainerName = 'comment-images'
param articlesImagesContainerName = 'article-images'
param extraBlobContainers = []
param blobCorsAllowedOrigins = [
  'https://yellow-ocean-0cf77e21e.1.azurestaticapps.net'
]

param cartoonizeQueueName = 'cartoonize'
param mockupQueueName = 'printful-mockups'
param localMockupQueueName = 'local-mockups'
param storeMockupInitQueueName = 'store-mockup-init'
param mockupNotifyQueueName = 'mockup-ready-notifications'
param extraStorageQueues = []
param printfulStoreId = '17335559'

param functionAppSettings = {
  SHARE_APP_BASE: 'https://yellow-ocean-0cf77e21e.1.azurestaticapps.net'
  SHARE_BRAND: 'Furrywise'
}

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
