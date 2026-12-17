param projectName string
param environment string
param location string
param enablePurgeProtection bool = false
@secure()
param kvAdminObjectId string = ''
@description('Optional list of CIDR/IP ranges allowed via Key Vault firewall.')
param allowedIpRanges array = []
@description('Allow access from public Azure datacenters (Azure services bypass).')
param allowAzureDatacenters bool = true
// KV names: 3–24 chars, alphanumeric only (e.g., kvpetapptest). Strip hyphens and trim to fit limit.
var sanitizedPrefix = 'kv${replace(projectName, '-', '')}${replace(environment, '-', '')}'
var kvName = toLower(substring(sanitizedPrefix, 0, min(length(sanitizedPrefix), 24)))

var ipRules = [for ip in allowedIpRanges: {
  value: string(ip)
}]

resource kv 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: kvName
  location: location
  properties: {
    tenantId: tenant().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enabledForTemplateDeployment: true
    enabledForDeployment: true
    enabledForDiskEncryption: false
    publicNetworkAccess: 'Enabled'
    networkAcls: {
      defaultAction: empty(ipRules) ? 'Allow' : 'Deny'
      bypass: allowAzureDatacenters ? 'AzureServices' : 'None'
      ipRules: ipRules
    }
    softDeleteRetentionInDays: 7
    enablePurgeProtection: enablePurgeProtection
  }
  tags: { project: projectName, env: environment }
}

// Grant "Key Vault Secrets Officer" to your admin principal, if provided
var roleSecretsOfficerId = subscriptionResourceId(
  'Microsoft.Authorization/roleDefinitions',
  'b86a8fe4-44ce-4948-aee5-eccb2c155cd7'
)

resource raOfficer 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(kvAdminObjectId)) {
  name: guid(kv.id, kvAdminObjectId, 'kv-secrets-officer')
  scope: kv
  properties: {
    roleDefinitionId: roleSecretsOfficerId
    principalId: kvAdminObjectId
    principalType: 'User' // or 'ServicePrincipal' for CI
  }
}

output keyVaultName string = kv.name
output keyVaultUri  string = kv.properties.vaultUri
output keyVaultId   string = kv.id
