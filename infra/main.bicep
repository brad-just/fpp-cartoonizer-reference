@description('Project short name used in resource names (letters/digits only).')
param projectName string = 'petapp'

@description('Environment tag (dev, test, prod).')
param environment string = 'dev'

@description('Azure region.')
param location string = resourceGroup().location

@description('Create a Linux Function App (Consumption).')
param createFunctionApp bool = false

@description('Function App plan SKU name (Y1 for Consumption by default).')
param functionPlanSkuName string = 'Y1'

@description('Function App plan SKU tier (Dynamic by default).')
param functionPlanSkuTier string = 'Dynamic'

@description('Function App plan capacity (instances) for dedicated tiers.')
param functionPlanSkuCapacity int = 1

@description('Enable Always On for Function App (ignored on Consumption).')
param functionAlwaysOn bool = false

@description('Additional CORS allowed origins for the Function App.')
param functionCorsAllowedOrigins array = []

@description('Create a dedicated Function App for mockup rendering.')
param createMockupFunctionApp bool = false

@description('Region for the Mockup Function App (can differ from main location for Linux Consumption plan support).')
param mockupFunctionLocation string = location

@description('Mockup Function App plan SKU name (Y1 for Consumption by default).')
param mockupFunctionPlanSkuName string = 'Y1'

@description('Mockup Function App plan SKU tier (Dynamic by default).')
param mockupFunctionPlanSkuTier string = 'Dynamic'

@description('Mockup Function App plan capacity (instances) for dedicated tiers.')
param mockupFunctionPlanSkuCapacity int = 1

@description('Enable Always On for Mockup Function App (ignored on Consumption).')
param mockupFunctionAlwaysOn bool = false

@description('Minimum elastic instance count for Mockup Premium plans (0 = scale to zero).')
param mockupMinimumElasticInstanceCount int = 0

@description('Maximum burst for Mockup Premium plans.')
param mockupMaximumElasticWorkerCount int = 10

@description('Create an Azure Static Web App for the web frontend.')
param createStaticWebApp bool = true

@description('Region for the Static Web App (must be supported by staticSites).')
param staticWebAppLocation string = 'westus2'

@description('Static Web App SKU.')
@allowed([
  'Free'
  'Standard'
])
param staticWebAppSku string = 'Free'

@description('Enable Cosmos DB Free Tier (one per subscription).')
param enableCosmosFreeTier bool = true

@description('Storage SKU')
@allowed(['Standard_LRS','Standard_GRS','Standard_RAGRS'])
param storageSku string = 'Standard_LRS'

@description('Create a Key Vault and assign RBAC.')
param enableKeyVault bool = true

@description('Enable Key Vault purge protection.')
param enablePurgeProtection bool = false

@secure()
@description('AAD Object ID to grant Key Vault Secrets Officer (manage secrets). Leave empty to skip.')
param kvAdminObjectId string = ''

@description('Function App managed identity principalId for KV RBAC (used if createFunctionApp=false).')
param functionAppPrincipalId string = ''

@description('Cosmos DB database name.')
param cosmosDbName string = 'petapp'
@description('Optional list of IP CIDRs allowed to access Cosmos (firewall). Empty array leaves Cosmos open.')
param cosmosAllowedIpRanges array = []
@description('Allow Cosmos access from public Azure datacenters.')
param allowCosmosAzureDatacenters bool = true

@description('Optional list of IP CIDRs allowed to access Key Vault (firewall). Empty array leaves Key Vault open).')
param keyVaultAllowedIpRanges array = cosmosAllowedIpRanges
@description('Allow Key Vault access from public Azure datacenters / Azure services bypass.')
param allowKeyVaultAzureDatacenters bool = true


@description('Expose sensitive outputs (connection strings, keys). Turn OFF in non-dev.')
param exposeSensitiveOutputs bool = true

@description('Use Key Vault references in Function App settings for secrets defined in kvSecretMap.')
param useKvRefs bool = false

@description('Enable Private Endpoints and Private DNS for Storage, Cosmos, and Key Vault.')
param enablePrivateLink bool = false

@description('Create Private Endpoint for the Storage account (requires enablePrivateLink=true).')
param enableStoragePrivateLink bool = false

@description('Create Private Endpoint for the Cosmos DB account (requires enablePrivateLink=true).')
param enableCosmosPrivateLink bool = false

@description('Create Private Endpoint for Key Vault (requires enablePrivateLink & enableKeyVault).')
param enableKeyVaultPrivateLink bool = false

@description('Create a new VNet for Private Endpoints (ignored if enablePrivateLink=false).')
param createNewVnet bool = true

@description('Name for the new VNet (if createNewVnet=true).')
param vnetName string = 'vnet-pe'

@description('Address space for new VNet.')
param vnetAddressPrefix string = '10.20.0.0/16'

@description('Subnet prefix for workload subnet.')
param workloadSubnetPrefix string = '10.20.0.0/24'

@description('Subnet prefix for Private Endpoints subnet.')
param peSubnetPrefix string = '10.20.1.0/24'

@description('Existing VNet resource ID when createNewVnet=false.')
param existingVnetId string = ''

@description('Existing subnet resource ID for private endpoints when createNewVnet=false.')
param peSubnetResourceId string = ''

@description('Uploads blob container name (original photos).')
param uploadsContainerName string = 'pet-images'

@description('Cartoon assets blob container.')
param assetsContainerName string = 'pet-assets'

@description('Returns upload blob container.')
param returnsContainerName string = 'pet-returns'

@description('Rendered mockups blob container.')
param mockupsContainerName string = 'mockups'

@description('Static mockup asset container (masks/base images).')
param mockupAssetsContainerName string = 'mockup-assets'

@description('Comment image blob container.')
param commentsImagesContainerName string = 'comment-images'
@description('Article image blob container.')
param articlesImagesContainerName string = 'article-images'

@description('Blob CORS allowed origins (dev web).')
param blobCorsAllowedOrigins array = []

@description('Extra blob containers to create.')
param extraBlobContainers array = []

@description('Queue for cartoonize worker.')
param cartoonizeQueueName string = 'cartoonize'

@description('Queue name for Printful mockup jobs.')
param mockupQueueName string = 'printful-mockups'

@description('Queue for local mockup renderer.')
param localMockupQueueName string = 'local-mockups'

@description('Queue for store mockup initialization.')
param storeMockupInitQueueName string = 'store-mockup-init'

@description('Queue for notifying when mockups are ready.')
param mockupNotifyQueueName string = 'mockup-ready-notifications'

@description('Additional storage queues to create.')
param extraStorageQueues array = []

@description('Printful store ID used by Function App.')
param printfulStoreId string = '00000001'

@description('Set to true to auto-confirm Printful orders when created.')
param printfulAutoConfirm string = 'false'

@description('Custom domains to bind to the Static Web App (requires DNS validation).')
param staticWebAppCustomDomains array = []

@description('Optional Function App settings (non-secret) to merge in.')
param functionAppSettings object = {}

@description('Custom domains to bind to the Function App (CNAME).')
param functionAppCustomDomains array = []

@description('Custom domains to issue managed certificates for (must match functionAppCustomDomains order).')
param functionAppManagedCertDomains array = functionAppCustomDomains

@description('Map of Function App app setting names to Key Vault secret names when useKvRefs=true.')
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
}

/* ---------- Name helpers ---------- */
var suffix   = uniqueString(resourceGroup().id)
var stgName  = substring(toLower(replace('st${projectName}${environment}${suffix}', '-', '')), 0, 24)
var cosmosName = toLower(replace('cos${projectName}${environment}${suffix}', '-', ''))
var appiName = 'appi-${projectName}-${environment}'
var planName = 'asp-${projectName}-${environment}'
var funcName = 'func-${projectName}-${environment}'
var mockupPlanName = 'asp-${projectName}-mockups-${environment}'
var mockupFuncName = 'func-${projectName}-mockups-${environment}'
var staticWebAppName = 'swa-${projectName}-${environment}'
var baseBlobContainers = [
  uploadsContainerName
  assetsContainerName
  returnsContainerName
  mockupsContainerName
  mockupAssetsContainerName
  commentsImagesContainerName
  articlesImagesContainerName
]
var blobContainers = union(baseBlobContainers, extraBlobContainers)
var cartoonizePoisonQueueName = '${cartoonizeQueueName}-poison'
var baseStorageQueues = [
  cartoonizeQueueName
  cartoonizePoisonQueueName
  mockupQueueName
  localMockupQueueName
  storeMockupInitQueueName
  mockupNotifyQueueName
]
var storageQueues = union(baseStorageQueues, extraStorageQueues)
var staticWebOrigin = createStaticWebApp ? 'https://${staticwebapp.outputs.defaultHostname}' : ''
var staticWebCustomOrigins = [for domain in staticWebAppCustomDomains: 'https://${domain}']
var mergedFunctionCorsOrigins = union(
  functionCorsAllowedOrigins,
  empty(staticWebOrigin) ? [] : [staticWebOrigin],
  staticWebCustomOrigins
)
var mergedBlobCorsOrigins = union(
  blobCorsAllowedOrigins,
  empty(staticWebOrigin) ? [] : [staticWebOrigin],
  staticWebCustomOrigins
)

/* ---------- Core modules ---------- */
module storage 'modules/storage.bicep' = {
  name: 'mod-storage'
  params: {
    accountName: stgName
    location: location
    skuName: storageSku
    containers: blobContainers
    queues: storageQueues
    enableBlobCors: length(mergedBlobCorsOrigins) > 0
    blobCorsAllowedOrigins: mergedBlobCorsOrigins
  }
}


module cosmos 'modules/cosmos.bicep' = {
  name: 'mod-cosmos'
  params: {
    name: cosmosName
    location: location
    dbName: cosmosDbName
    enableFreeTier: enableCosmosFreeTier
    allowedIpRanges: cosmosAllowedIpRanges
    allowAzureDatacenters: allowCosmosAzureDatacenters
  }
}

module appi 'modules/appi.bicep' = {
  name: 'mod-appi'
  params: {
    name: appiName
    location: location
  }
}

module staticwebapp 'modules/staticwebapp.bicep' = if (createStaticWebApp) {
  name: 'mod-staticwebapp'
  params: {
    name: staticWebAppName
    location: staticWebAppLocation
    skuName: staticWebAppSku
    tags: {
      project: projectName
      environment: environment
    }
    customDomains: staticWebAppCustomDomains
  }
}

/* ---------- Optional: Key Vault (create first) ---------- */
module keyvault 'modules/keyvault.bicep' = if (enableKeyVault) {
  name: 'mod-keyvault'
  params: {
    projectName: projectName
    environment: environment
    location: location
    enablePurgeProtection: enablePurgeProtection
    kvAdminObjectId: kvAdminObjectId
    allowedIpRanges: keyVaultAllowedIpRanges
    allowAzureDatacenters: allowKeyVaultAzureDatacenters
  }
}

/* ---------- Optional: Function App (can reference KV URI; no RBAC here) ---------- */
/* ---------- Optional: Assign KV RBAC to Function App MI (separate module to avoid cycles) ---------- */
module kvRbac 'modules/kv-rbac.bicep' = if (enableKeyVault && (createFunctionApp || !empty(functionAppPrincipalId))) {
  name: 'mod-kv-rbac'
  params: {
    keyVaultId: keyvault.outputs.keyVaultId
    principalId: createFunctionApp ? functionapp.outputs.principalId : functionAppPrincipalId
  }
}

/* ---------- Optional: Private Endpoints + Private DNS ---------- */
module privatelink 'modules/privatelink.bicep' = {
  name: 'mod-privatelink'
  params: {
    location: location
    createNewVnet: createNewVnet
    vnetName: vnetName
    vnetAddressPrefix: vnetAddressPrefix
    workloadSubnetPrefix: workloadSubnetPrefix
    peSubnetPrefix: peSubnetPrefix
    existingVnetId: existingVnetId
    peSubnetResourceId: peSubnetResourceId
    storageAccountId: storage.outputs.storageAccountId
    cosmosAccountId: cosmos.outputs.accountId
    keyVaultId: enableKeyVault ? keyvault.outputs.keyVaultId : ''
    enableStoragePrivateLink: enableStoragePrivateLink
    enableCosmosPrivateLink: enableCosmosPrivateLink
    enableKeyVaultPrivateLink: enableKeyVaultPrivateLink && enableKeyVault
    enablePrivateLink: enablePrivateLink
    workloadSubnetResourceId: ''
  }
}

var functionSubnetId = enablePrivateLink ? privatelink.outputs.workloadSubnetOut : ''
module functionapp 'modules/functionapp.bicep' = if (createFunctionApp) {
  name: 'mod-functionapp'
  params: {
    name: funcName
    planName: planName
    planSkuName: functionPlanSkuName
    planSkuTier: functionPlanSkuTier
    planSkuCapacity: functionPlanSkuCapacity
    location: location
    storageConn: storage.outputs.connectionString
    storageAccountName: storage.outputs.storageAccountName
    storageAccountKey: storage.outputs.accountPrimaryKey
    appInsightsInstrumentationKey: appi.outputs.instrumentationKey
    cosmosDbName: cosmosDbName
    cosmosConnectionString: cosmos.outputs.connectionString
    uploadsContainerName: uploadsContainerName
    assetsContainerName: assetsContainerName
    returnsContainerName: returnsContainerName
    mockupsContainerName: mockupsContainerName
    mockupAssetsContainerName: mockupAssetsContainerName
    commentsImagesContainerName: commentsImagesContainerName
    articlesImagesContainerName: articlesImagesContainerName
    cartoonizeQueueName: cartoonizeQueueName
    mockupQueueName: mockupQueueName
    localMockupQueueName: localMockupQueueName
    storeMockupQueueName: storeMockupInitQueueName
    mockupNotifyQueueName: mockupNotifyQueueName
    environment: environment
    printfulStoreId: printfulStoreId
    printfulAutoConfirm: printfulAutoConfirm
    customAppSettings: functionAppSettings
    alwaysOn: functionAlwaysOn
    useKvRefs: useKvRefs
    keyVaultUri: enableKeyVault ? keyvault.outputs.keyVaultUri : ''
    kvSettingsMap: kvSettingsMap
    workloadSubnetId: functionSubnetId
    corsAllowedOrigins: mergedFunctionCorsOrigins
    customDomains: functionAppCustomDomains
    managedCertDomains: functionAppManagedCertDomains
  }
}

/* ---------- Optional: Dedicated Mockup Renderer Function App ---------- */
module mockupfunctionapp 'modules/functionapp-mockups.bicep' = if (createMockupFunctionApp) {
  name: 'mod-mockupfunctionapp'
  params: {
    name: mockupFuncName
    planName: mockupPlanName
    planSkuName: mockupFunctionPlanSkuName
    planSkuTier: mockupFunctionPlanSkuTier
    planSkuCapacity: mockupFunctionPlanSkuCapacity
    location: mockupFunctionLocation
    storageConn: storage.outputs.connectionString
    storageAccountName: storage.outputs.storageAccountName
    storageAccountKey: storage.outputs.accountPrimaryKey
    appInsightsInstrumentationKey: appi.outputs.instrumentationKey
    cosmosDbName: cosmosDbName
    cosmosConnectionString: cosmos.outputs.connectionString
    localMockupQueueName: localMockupQueueName
    mockupNotifyQueueName: mockupNotifyQueueName
    mockupsContainerName: mockupsContainerName
    mockupAssetsContainerName: mockupAssetsContainerName
    environment: environment
    alwaysOn: mockupFunctionAlwaysOn
    minimumElasticInstanceCount: mockupMinimumElasticInstanceCount
    maximumElasticWorkerCount: mockupMaximumElasticWorkerCount
    corsAllowedOrigins: union(
      empty(staticWebOrigin) ? [] : [staticWebOrigin],
      staticWebCustomOrigins
    )
  }
}

/* ---------- Outputs (with redaction control) ---------- */
output storageAccountName string = storage.outputs.storageAccountName
output storageAccountId string = storage.outputs.storageAccountId
output storageConnectionString string = exposeSensitiveOutputs ? storage.outputs.connectionString : 'redacted'
output storageAccountKey string = exposeSensitiveOutputs ? storage.outputs.accountPrimaryKey : 'redacted'
output blobContainers array = blobContainers
output storageQueueNames array = storageQueues

output cosmosAccountName string = cosmos.outputs.accountName
output cosmosEndpoint string = cosmos.outputs.endpoint
output cosmosPrimaryKey string = exposeSensitiveOutputs ? cosmos.outputs.primaryKey : 'redacted'
output cosmosConnectionString string = exposeSensitiveOutputs ? cosmos.outputs.connectionString : 'redacted'
output cosmosContainerNames array = cosmos.outputs.containerNames

output appInsightsName string = appi.outputs.name
output appInsightsInstrumentationKey string = appi.outputs.instrumentationKey

output staticWebAppName string = createStaticWebApp ? staticwebapp.outputs.name : 'not-created'
output staticWebAppDefaultHostName string = createStaticWebApp ? staticwebapp.outputs.defaultHostname : 'not-created'

output functionAppName string = createFunctionApp ? functionapp.outputs.name : 'not-created'
output functionAppUrl string = createFunctionApp ? 'https://${functionapp.outputs.defaultHostName}' : 'not-created'
output functionAppPrincipalIdOut string = createFunctionApp ? functionapp.outputs.principalId : (empty(functionAppPrincipalId) ? 'not-set' : functionAppPrincipalId)
output functionAppOutboundIps string = createFunctionApp ? functionapp.outputs.outboundIps : ''
output functionAppPossibleOutboundIps string = createFunctionApp ? functionapp.outputs.possibleOutboundIps : ''

output mockupFunctionAppName string = createMockupFunctionApp ? mockupfunctionapp.outputs.name : 'not-created'
output mockupFunctionAppUrl string = createMockupFunctionApp ? 'https://${mockupfunctionapp.outputs.defaultHostName}' : 'not-created'

output keyVaultName string = enableKeyVault ? keyvault.outputs.keyVaultName : 'not-created'
output keyVaultUri string  = enableKeyVault ? keyvault.outputs.keyVaultUri : 'not-created'
