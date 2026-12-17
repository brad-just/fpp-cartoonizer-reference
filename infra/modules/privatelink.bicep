param location string

param createNewVnet bool = true
param vnetName string = 'vnet-pe'
param vnetAddressPrefix string = '10.20.0.0/16'
param workloadSubnetPrefix string = '10.20.0.0/24'
param peSubnetPrefix string = '10.20.1.0/24'

param storageAccountId string
param cosmosAccountId string
param keyVaultId string = ''
param enableStoragePrivateLink bool = false
param enableCosmosPrivateLink bool = false
param enableKeyVaultPrivateLink bool = false
param enablePrivateLink bool = true
@description('Existing VNet resource ID when reusing an existing network.')
param existingVnetId string = ''
@description('Private endpoint subnet resource ID when createNewVnet=false.')
param peSubnetResourceId string = ''
@description('Workload subnet resource ID when createNewVnet=false.')
param workloadSubnetResourceId string = ''

resource vnet 'Microsoft.Network/virtualNetworks@2023-09-01' = if (enablePrivateLink && createNewVnet) {
  name: vnetName
  location: location
  properties: {
    addressSpace: { addressPrefixes: [ vnetAddressPrefix ] }
    subnets: [
      {
        name: 'workload'
        properties: {
          addressPrefix: workloadSubnetPrefix
          delegations: [
            {
              name: 'delegation-functions'
              properties: {
                serviceName: 'Microsoft.Web/serverFarms'
              }
            }
          ]
        }
      }
      {
        name: 'privatelink'
        properties: {
          addressPrefix: peSubnetPrefix
          privateEndpointNetworkPolicies: 'Disabled'
        }
      }
    ]
  }
}

var workloadSubnetId = !enablePrivateLink ? '' : (createNewVnet ? resourceId('Microsoft.Network/virtualNetworks/subnets', vnetName, 'workload') : workloadSubnetResourceId)
var effectiveVnetId = !enablePrivateLink ? '' : (createNewVnet ? vnet.id : existingVnetId)
var peSubnetId = !enablePrivateLink ? '' : (createNewVnet ? resourceId('Microsoft.Network/virtualNetworks/subnets', vnetName, 'privatelink') : peSubnetResourceId)
var storageSuffix = environment().suffixes.storage
var blobZoneName = 'privatelink.blob.${storageSuffix}'
var queueZoneName = 'privatelink.queue.${storageSuffix}'
var cosmosZoneName = 'privatelink.documents.azure.com'
var keyVaultZoneName = 'privatelink.vaultcore.azure.net'

/* Private DNS zones */
resource dzBlob  'Microsoft.Network/privateDnsZones@2020-06-01' = if (enablePrivateLink && enableStoragePrivateLink) { name: blobZoneName,  location: 'global' }
resource dzQueue 'Microsoft.Network/privateDnsZones@2020-06-01' = if (enablePrivateLink && enableStoragePrivateLink) { name: queueZoneName, location: 'global' }
resource dzCosmos'Microsoft.Network/privateDnsZones@2020-06-01' = if (enablePrivateLink && enableCosmosPrivateLink) { name: cosmosZoneName,   location: 'global' }
resource dzVault 'Microsoft.Network/privateDnsZones@2020-06-01' = if (enablePrivateLink && enableKeyVaultPrivateLink && !empty(keyVaultId)) { name: keyVaultZoneName, location: 'global' }

/* Link zones to VNet */
resource linkBlob  'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = if (enablePrivateLink && enableStoragePrivateLink) {
  name: 'link-vnet'
  location: 'global'
  parent: dzBlob
  properties: { registrationEnabled: false, virtualNetwork: { id: effectiveVnetId } }
}
resource linkQueue 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = if (enablePrivateLink && enableStoragePrivateLink) {
  name: 'link-vnet'
  location: 'global'
  parent: dzQueue
  properties: { registrationEnabled: false, virtualNetwork: { id: effectiveVnetId } }
}
resource linkCosmos'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = if (enablePrivateLink && enableCosmosPrivateLink) {
  name: 'link-vnet'
  location: 'global'
  parent: dzCosmos
  properties: { registrationEnabled: false, virtualNetwork: { id: effectiveVnetId } }
}
resource linkVault 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = if (enablePrivateLink && enableKeyVaultPrivateLink && !empty(keyVaultId)) {
  name: 'link-vnet'
  location: 'global'
  parent: dzVault
  properties: { registrationEnabled: false, virtualNetwork: { id: effectiveVnetId } }
}

/* Private Endpoints + DNS Zone groups */
resource peBlob 'Microsoft.Network/privateEndpoints@2023-05-01' = if (enablePrivateLink && enableStoragePrivateLink) {
  name: 'pe-blob'
  location: location
  properties: {
    subnet: { id: peSubnetId }
    privateLinkServiceConnections: [{ name: 'blob-conn', properties: { privateLinkServiceId: storageAccountId, groupIds: [ 'blob' ] } }]
  }
}
resource peBlobDz 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2020-05-01' = if (enablePrivateLink && enableStoragePrivateLink) {
  name: 'blob-dns'
  location: location
  parent: peBlob
  properties: { privateDnsZoneConfigs: [ { name: 'blob', properties: { privateDnsZoneId: dzBlob.id } } ] }
}

resource peQueue 'Microsoft.Network/privateEndpoints@2023-05-01' = if (enablePrivateLink && enableStoragePrivateLink) {
  name: 'pe-queue'
  location: location
  properties: {
    subnet: { id: peSubnetId }
    privateLinkServiceConnections: [{ name: 'queue-conn', properties: { privateLinkServiceId: storageAccountId, groupIds: [ 'queue' ] } }]
  }
}
resource peQueueDz 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2020-05-01' = if (enablePrivateLink && enableStoragePrivateLink) {
  name: 'queue-dns'
  location: location
  parent: peQueue
  properties: { privateDnsZoneConfigs: [ { name: 'queue', properties: { privateDnsZoneId: dzQueue.id } } ] }
}

resource peCosmos 'Microsoft.Network/privateEndpoints@2023-05-01' = if (enablePrivateLink && enableCosmosPrivateLink) {
  name: 'pe-cosmos'
  location: location
  properties: {
    subnet: { id: peSubnetId }
    privateLinkServiceConnections: [{ name: 'cosmos-conn', properties: { privateLinkServiceId: cosmosAccountId, groupIds: [ 'Sql' ] } }]
  }
}
resource peCosmosDz 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2020-05-01' = if (enablePrivateLink && enableCosmosPrivateLink) {
  name: 'cosmos-dns'
  location: location
  parent: peCosmos
  properties: { privateDnsZoneConfigs: [ { name: 'documents', properties: { privateDnsZoneId: dzCosmos.id } } ] }
}

resource peKv 'Microsoft.Network/privateEndpoints@2023-05-01' = if (enablePrivateLink && enableKeyVaultPrivateLink && !empty(keyVaultId)) {
  name: 'pe-kv'
  location: location
  properties: {
    subnet: { id: peSubnetId }
    privateLinkServiceConnections: [{ name: 'kv-conn', properties: { privateLinkServiceId: keyVaultId, groupIds: [ 'vault' ] } }]
  }
}
resource peKvDz 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2020-05-01' = if (enablePrivateLink && enableKeyVaultPrivateLink && !empty(keyVaultId)) {
  name: 'kv-dns'
  location: location
  parent: peKv
  properties: { privateDnsZoneConfigs: [ { name: 'vault', properties: { privateDnsZoneId: dzVault.id } } ] }
}

output vnetId string = effectiveVnetId
output peSubnetOut string = peSubnetId
output workloadSubnetOut string = workloadSubnetId
