import { buildCartoonizerBasePrompt } from '@/lib/prompts';

describe('buildCartoonizerBasePrompt', () => {
  it('builds a photo prompt with species info', () => {
    const prompt = buildCartoonizerBasePrompt({
      mode: 'photo',
      petName: 'Luna',
      species: 'cat',
    });
    expect(prompt).toContain('Luna');
    expect(prompt).toContain('cat');
    expect(prompt).toContain('authentic cat features');
  });

  it('builds a cartoon prompt without redundant species', () => {
    const prompt = buildCartoonizerBasePrompt({
      mode: 'cartoon',
      species: 'Other',
    });
    expect(prompt).not.toContain('Other');
    expect(prompt).toContain('Refresh this existing FPP Cartoonizer illustration');
  });

  it('includes style hints when provided', () => {
    const prompt = buildCartoonizerBasePrompt({
      mode: 'photo',
      styleHint: 'retro',
    });
    expect(prompt).toContain('Style hint: retro');
  });
});
