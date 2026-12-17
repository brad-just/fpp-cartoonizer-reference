import { CosmosClient } from '@azure/cosmos';

function parseConnString(cs?: string) {
  if (!cs) return null;
  const parts = Object.fromEntries(cs.split(';').filter(Boolean).map(s => {
    const [k, ...r] = s.split('='); return [k, r.join('=')];
  })) as any;
  if (parts.AccountEndpoint && parts.AccountKey) {
    return { endpoint: String(parts.AccountEndpoint), key: String(parts.AccountKey) };
  }
  return null;
}

// Accept multiple env spellings (yours included)
const DB_NAME =
  process.env.COSMOS_DB ||
  process.env.COSMOS_DB_ID ||
  'petapp';

const parsed =
  parseConnString(process.env.COSMOS_CONN) ||
  parseConnString(process.env.COSMOS_CONN_STRING) ||
  parseConnString(process.env.COSMOS_CONNECTION) ||
  parseConnString(process.env.AZURE_COSMOS_CONNECTIONSTRING);

const ENDPOINT = process.env.COSMOS_URL || parsed?.endpoint || '';
const KEY      = process.env.COSMOS_KEY || parsed?.key      || '';

if (!ENDPOINT || !KEY) {
  console.warn('[cosmos] missing credentials (set COSMOS_URL+COSMOS_KEY, or COSMOS_CONN / COSMOS_CONN_STRING).');
}

const client = new CosmosClient({ endpoint: ENDPOINT, key: KEY });
const MOCKUPS_CONTAINER = process.env.COSMOS_MOCKUPS_CONTAINER || process.env.COSMOS_MOCKUPBATCH_CONTAINER || 'mockupBatches';
const COMMENTS_CONTAINER = process.env.COSMOS_COMMENTS_CONTAINER || 'comments';
const ARTICLES_CONTAINER = process.env.COSMOS_ARTICLES_CONTAINER || 'articles';
const SHARELINKS_CONTAINER = process.env.COSMOS_SHARELINKS_CONTAINER || 'shareLinks';

let diagPrinted = false;
export async function getContainers() {
  const database = client.database(DB_NAME);
  const jobs = database.container('jobs');
  const petAssets = database.container('petAssets');
  const pets = database.container('pets');
  const accountLegal = database.container('accountLegal');
  const accounts = database.container('accounts');
  const legalDocuments = database.container('legalDocuments');
  const sessions = database.container('sessions');
  const orders = database.container('orders');
  const catalog = database.container('catalog');
  const moderationLogs = database.container('moderationLogs');
  const mockupBatches = database.container(MOCKUPS_CONTAINER);
  const comments = database.container(COMMENTS_CONTAINER);
  const articles = database.container(ARTICLES_CONTAINER);
  const settings = database.container(process.env.COSMOS_SETTINGS_CONTAINER || 'settings');
  const shareLinks = database.container(SHARELINKS_CONTAINER);

  if (!diagPrinted) {
    diagPrinted = true;
    try {
      const j = await jobs.read();
      const p = await petAssets.read();
      const petsContainer = await pets.read();
      const aLegal = await accountLegal.read();
      const legalDocs = await legalDocuments.read();
      const s = await sessions.read();
      const o = await orders.read();
      const m = await moderationLogs.read();
      const mock = await mockupBatches.read();
      const c = await comments.read();
      const a = await articles.read();
      const sett = await settings.read();
      const share = await shareLinks.read();
      const pk = (c: any) => c.resource?.partitionKey?.paths?.join(',') || '(unknown)';
      console.log('[cosmos] db:', DB_NAME,
        'jobs.pk:', pk(j),
        'petAssets.pk:', pk(p),
        'pets.pk:', pk(petsContainer),
        'accountLegal.pk:', pk(aLegal),
        'legalDocuments.pk:', pk(legalDocs),
        'sessions.pk:', pk(s),
        'orders.pk:', pk(o),
        'moderationLogs.pk:', pk(m),
        'mockupBatches.pk:', pk(mock),
        'comments.pk:', pk(c),
        'articles.pk:', pk(a),
        'settings.pk:', pk(sett),
        'shareLinks.pk:', pk(share),
        'endpoint:', ENDPOINT ? 'set' : 'missing');
    } catch (e) {
      console.warn('[cosmos] diagnostics read failed:', (e as any)?.message || String(e));
    }
  }

  return {
    database,
    jobs,
    petAssets,
    pets,
    accountLegal,
    accounts,
    legalDocuments,
    sessions,
    orders,
    catalog,
    moderationLogs,
    mockupBatches,
    comments,
    articles,
    settings,
    shareLinks,
  };
}
