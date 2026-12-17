@description('Key Vault resource ID.')
param keyVaultId string

@description('Principal ID to grant Key Vault Secrets User (Function App MI).')
param principalId string

// Reference the existing Key Vault by ID (same RG in this template)
resource kv 'Microsoft.KeyVault/vaults@2023-07-01' existing = {
  name: last(split(keyVaultId, '/'))
}

var roleSecretsUserId = subscriptionResourceId(
  'Microsoft.Authorization/roleDefinitions',
  '4633458b-17de-408a-b874-0445c86b69e6' // Key Vault Secrets User
)

resource raFunc 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(kv.id, principalId, 'kv-secrets-user')
  scope: kv
  properties: {
    roleDefinitionId: roleSecretsUserId
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}
