import { resolveSpeciesKey, OTHER_SPECIES_OPTION } from '@/lib/species';

describe('resolveSpeciesKey', () => {
  it('returns fallback when value is empty', () => {
    expect(resolveSpeciesKey('')).toBe(OTHER_SPECIES_OPTION.key);
    expect(resolveSpeciesKey(null)).toBe(OTHER_SPECIES_OPTION.key);
  });

  it('matches by label case-insensitively', () => {
    expect(resolveSpeciesKey('cat')).toBe('Cat');
    expect(resolveSpeciesKey('CAT')).toBe('Cat');
  });

  it('falls back to Other for unknown values', () => {
    expect(resolveSpeciesKey('Dragon')).toBe('Other');
  });
});
