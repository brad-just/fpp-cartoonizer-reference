import { runModeration } from '../../src/util/moderation';

jest.mock('../../src/db/moderationLogs', () => ({
  logModeration: jest.fn(),
}));

const { logModeration } = jest.requireMock('../../src/db/moderationLogs') as {
  logModeration: jest.Mock;
};

describe('util/moderation runModeration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('calls OpenAI moderation API and logs results', async () => {
    const openai = {
      moderations: {
        create: jest.fn().mockResolvedValue({
          id: 'mod-1',
          model: 'omni',
          results: [
            {
              flagged: true,
              categories: { violence: true, hate: false },
              category_scores: { violence: 0.9 },
            },
          ],
        }),
      },
    };

    const outcome = await runModeration({
      openai: openai as any,
      accountId: 'acct-1',
      jobId: 'job-1',
      petId: 'pet-1',
      sourceBlobName: 'blob.png',
      type: 'image',
      context: 'upload',
      input: [
        { type: 'text', text: 'hello' },
        { type: 'image_url', image_url: { url: 'https://cdn/image.png' } },
      ],
    });

    expect(openai.moderations.create).toHaveBeenCalledWith({
      model: process.env.OPENAI_MODERATION_MODEL || 'omni-moderation-latest',
      input: expect.any(Array),
    });
    expect(logModeration).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'acct-1',
        model: 'omni',
        flagged: true,
        categories: { violence: true, hate: false },
        categoryScores: { violence: 0.9 },
      })
    );
    expect(outcome).toMatchObject({
      flagged: true,
      categories: ['violence'],
      summary: expect.objectContaining({ id: 'mod-1', model: 'omni' }),
    });
  });
});
