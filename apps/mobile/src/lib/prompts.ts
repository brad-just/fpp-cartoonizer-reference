// apps/mobile/src/lib/prompts.ts
export type CartoonizerPromptMode = 'photo' | 'cartoon';

type BuildPromptOptions = {
  mode: CartoonizerPromptMode;
  petName?: string | null;
  species?: string | null;
  styleHint?: string | null;
};

/**
 * Keep this wording aligned with services/functions/src/workerCartoonize.ts
 * so the brand voice stays consistent across client and worker generations.
 */
export function buildCartoonizerBasePrompt(options: BuildPromptOptions): string {
  const name = (options.petName || '').trim();
  const subject = name || 'the pet';
  const possessive = name
    ? name.endsWith('s')
      ? `${name}'`
      : `${name}'s`
    : "the pet's";

  const species = normalizeSpecies(options.species);
  const speciesLinePhoto = species
    ? `${subject} is a ${species}. Emphasize authentic ${species} features, coat patterns, and body shape.`
    : undefined;
  const speciesLineCartoon = species
    ? `Keep the character unmistakably a ${species}, retaining real ${species} anatomy and traits.`
    : undefined;

  const brandLookLine =
    'Keep the FPP Cartoonizer brand look: clean bold outlines, bright playful colors, soft gradient shading, and a transparent background.';
  const lines = options.mode === 'photo'
    ? [
        brandLookLine,
        `Turn this real photo of ${subject} into an FPP Cartoonizer illustration.`,
        speciesLinePhoto,
        `Preserve ${possessive} species, colors, markings, and pose.`,
        'Make the character irresistibly cute and polished.',
      ]
    : [
        brandLookLine,
        `Refresh this existing FPP Cartoonizer illustration of ${subject} without changing the species or anatomy.`,
        speciesLineCartoon,
        'Maintain the original silhouette, body proportions, facial features, and any accessories so the pet stays recognizable.',
        'Apply gentle enhancements for clarity and cuteness without redesigning the character.',
        'Make sure uncommon species (like bats, walruses, elephants, etc.) remain accurate to their real-world traits.',
      ];

  if (options.styleHint) lines.push(`Style hint: ${options.styleHint}`);
  return lines.filter(Boolean).join(' ');
}

function normalizeSpecies(species?: string | null): string | undefined {
  if (!species) return undefined;
  const trimmed = species.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (['other', 'unknown', 'misc', 'n/a', 'na', 'none', 'pet', 'animal'].includes(lower)) {
    return undefined;
  }
  return trimmed;
}
