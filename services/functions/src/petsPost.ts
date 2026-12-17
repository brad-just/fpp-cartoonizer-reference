// services/functions/src/http/petsPost.ts (Azure Functions v4, Node.js model)

import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { createPet, upsertPet } from './db/pets';
import { AccountResolutionError, requireAccountId } from './util/headers';

app.http('petsPost', {
  route: 'pets',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      const body = (await req.json().catch(() => ({}))) as any;

      const accountId = await requireAccountId(req);

      const userId =
        req.headers.get('x-user-id') ||
        undefined;

      // Upsert heuristics (explicit flag OR partial update for an existing id)
      const wantsUpsert =
        body?.__op === 'upsert' ||
        (body?.id &&
          (body?.thumbnailImageUrl !== undefined ||
           body?.generatedAssets !== undefined ||
           body?.name !== undefined ||
           body?.species !== undefined));

      if (wantsUpsert) {
        if (!accountId || !body?.id) {
          return { status: 400, body: 'accountId and id are required for upsert' };
        }

        const result = await upsertPet({
          accountId,
          userId,
          id: String(body.id),
          name: body.name,
          species: body.species,
          thumbnailImageUrl: body.thumbnailImageUrl,
          generatedAssets: Array.isArray(body.generatedAssets) ? body.generatedAssets : undefined,
        });

        // upsertPet always bumps updatedAt and only patches provided fields
        return { status: 200, jsonBody: result };
      }

      // ----- CREATE (unchanged behavior) -----
      // Accepts either petId or id from the client (backward compatible).
      const created = await createPet({
        accountId,
        userId,
        petId: body.petId || body.id, // preserve flexibility already used in the app
        name: body.name,
        species: body.species,
        thumbnailImageUrl: body.thumbnailImageUrl,
        generatedAssets: Array.isArray(body.generatedAssets) ? body.generatedAssets : [],
      });

      return { status: 200, jsonBody: created };
    } catch (err: any) {
      if (err instanceof AccountResolutionError) {
        return { status: 401, jsonBody: { error: 'unauthorized' } };
      }
      context.error('[petsPost] error:', err?.message || String(err));
      return { 
        status: 500, 
        jsonBody: { error: 'Failed to create pet', detail: String(err?.message || err) } };
    }
  },
});
