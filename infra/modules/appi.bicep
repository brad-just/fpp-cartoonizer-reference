param name string
param location string

resource appi 'Microsoft.Insights/components@2020-02-02' = {
  name: name
  location: location
  kind: 'web'
  properties: {
    Application_Type: 'web'
    IngestionMode: 'ApplicationInsights'
  }
}

output name string = appi.name
output instrumentationKey string = appi.properties.InstrumentationKey
