const mockReq = jest.fn();

jest.mock('@/lib/api.extra', () => ({
  __esModule: true,
  req: jest.fn((...args: any[]) => mockReq(...args)),
}));

jest.mock('@/lib/api.base', () => ({
  resolveApiBase: () => 'http://api.test',
}));

import { listPets, deletePet, deleteGalleryAssetsByPetId, createPet, upsertPet } from '@/lib/petsApi';

describe('petsApi', () => {
  beforeEach(() => {
    mockReq.mockReset();
  });

  it('normalizes pet listings from array responses', async () => {
    mockReq.mockResolvedValueOnce([
      {
        id: '1',
        petId: 'pet-a',
        name: 'Fido',
        species: 'Dog',
        thumbnailImageUrl: 'https://cdn.example.com/view?blob=thumb.png&container=pets',
      },
    ]);

    const result = await listPets({ limit: 5, cursor: 'next123' });

    expect(mockReq).toHaveBeenCalledWith('/pets/list?limit=5&cursor=next123');
    expect(result).toEqual({
      items: [
        {
          id: '1',
          petId: 'pet-a',
          name: 'Fido',
          species: 'Dog',
          assetUrl: 'http://api.test/images?blob=thumb.png&container=pets',
        },
      ],
      nextCursor: null,
    });
  });

  it('supports object responses with pagination metadata', async () => {
    mockReq.mockResolvedValueOnce({
      items: [
        { id: '2', name: 'Luna', thumbnailImageUrl: 'https://static/pets/thumbs/pet-2.png' },
      ],
      nextCursor: 'cursor-2',
    });

    const result = await listPets();
    expect(mockReq).toHaveBeenCalledWith('/pets/list');
    expect(result.nextCursor).toBe('cursor-2');
    expect(result.items[0]).toMatchObject({
      id: '2',
      name: 'Luna',
      assetUrl: 'http://api.test/images?blob=thumbs%2Fpet-2.png&container=pets',
    });
  });

  it('handles thumbnail URLs without query params', async () => {
    mockReq.mockResolvedValueOnce({
      items: [
        { id: '3', name: 'Bolt', thumbnailImageUrl: 'https://cdn.example.com/pets/thumbs/bolt.png' },
      ],
    });
    const result = await listPets();
    expect(result.items[0]).toMatchObject({
      assetUrl: 'http://api.test/images?blob=thumbs%2Fbolt.png&container=pets',
    });
  });

  it('deletes a pet and cascades gallery cleanup', async () => {
    mockReq.mockResolvedValue(undefined);

    await deletePet('  pet-42 ');

    expect(mockReq).toHaveBeenNthCalledWith(1, '/pets/pet-42', {
      method: 'DELETE',
    });
    expect(mockReq).toHaveBeenNthCalledWith(
      2,
      '/assets/delete',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ petId: 'pet-42' }),
      })
    );
  });

  it('validates pet id before deleting', async () => {
    await expect(deletePet('')).rejects.toThrow('petId required');
  });

  it('enforces petId in deleteGalleryAssetsByPetId', async () => {
    await expect(deleteGalleryAssetsByPetId('  ')).rejects.toThrow('petId required');
  });

  it('creates pets via req helper', async () => {
    mockReq.mockResolvedValueOnce({ id: 'pet-new' });
    const payload = { name: 'Nova', accountId: 'acct', species: 'Dog' } as any;
    const result = await createPet(payload);
    expect(mockReq).toHaveBeenCalledWith('/pets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    expect(result).toEqual({ id: 'pet-new' });
  });

  it('upserts pets with __op flag', async () => {
    mockReq.mockResolvedValueOnce({ id: 'pet-existing' });
    await upsertPet({ id: 'pet-existing', name: 'Renamed' });
    const [, init] = mockReq.mock.calls.slice(-1)[0];
    expect(JSON.parse(String(init?.body)).__op).toBe('upsert');
  });
});
