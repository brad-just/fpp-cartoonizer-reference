import { CosmosClient } from '@azure/cosmos';
const conn = process.env.COSMOS_CONN_STRING!;
const dbId = process.env.COSMOS_DB_ID!;
let client: CosmosClient | null = null;
export async function getCosmos() {
  if (!client) client = new CosmosClient(conn);
  const database = client.database(dbId);
  return { client, database };
}
