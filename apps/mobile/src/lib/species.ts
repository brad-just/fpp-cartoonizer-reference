export type SpeciesOption = {
  key: string;
  label: string;
  emoji: string;
};

export const SPECIES_OPTIONS: SpeciesOption[] = [
  { key: 'Dog', label: 'Dog', emoji: '🐶' },
  { key: 'Cat', label: 'Cat', emoji: '🐱' },
  { key: 'Elephant', label: 'Elephant', emoji: '🐘' },
  { key: 'Bird', label: 'Bird', emoji: '🐦' },
  { key: 'Fish', label: 'Fish', emoji: '🐟' },
  { key: 'Bat', label: 'Bat', emoji: '🦇' },
  { key: 'Rabbit', label: 'Rabbit', emoji: '🐰' },
  { key: 'GuineaPig', label: 'Guinea Pig', emoji: '🐹' },
  { key: 'Hamster', label: 'Hamster', emoji: '🐹' },
  { key: 'Mouse', label: 'Mouse', emoji: '🐭' },
  { key: 'Rat', label: 'Rat', emoji: '🐀' },
  { key: 'Gerbil', label: 'Gerbil', emoji: '🐹' },
  { key: 'Chinchilla', label: 'Chinchilla', emoji: '🦫' },
  { key: 'Hedgehog', label: 'Hedgehog', emoji: '🦔' },
  { key: 'Ferret', label: 'Ferret', emoji: '🦦' },
  { key: 'SugarGlider', label: 'Sugar Glider', emoji: '🪽' },
  { key: 'MiniPig', label: 'Mini Pig', emoji: '🐷' },
  { key: 'Goat', label: 'Goat', emoji: '🐐' },
  { key: 'Sheep', label: 'Sheep', emoji: '🐑' },
  { key: 'Cow', label: 'Cow', emoji: '🐄' },
  { key: 'Horse', label: 'Horse', emoji: '🐴' },
  { key: 'MiniHorse', label: 'Mini Horse', emoji: '🐎' },
  { key: 'Donkey', label: 'Donkey', emoji: '🐴' },
  { key: 'Alpaca', label: 'Alpaca', emoji: '🦙' },
  { key: 'Llama', label: 'Llama', emoji: '🦙' },
  { key: 'Chicken', label: 'Chicken', emoji: '🐔' },
  { key: 'Duck', label: 'Duck', emoji: '🦆' },
  { key: 'Goose', label: 'Goose', emoji: '🪿' },
  { key: 'Turkey', label: 'Turkey', emoji: '🦃' },
  { key: 'Quail', label: 'Quail', emoji: '🐤' },
  { key: 'Parakeet', label: 'Parakeet', emoji: '🦜' },
  { key: 'Cockatiel', label: 'Cockatiel', emoji: '🦜' },
  { key: 'Parrot', label: 'Parrot', emoji: '🦜' },
  { key: 'Lovebird', label: 'Lovebird', emoji: '💞' },
  { key: 'Canary', label: 'Canary', emoji: '🐤' },
  { key: 'Finch', label: 'Finch', emoji: '🐥' },
  { key: 'Dove', label: 'Dove', emoji: '🕊️' },
  { key: 'Pigeon', label: 'Pigeon', emoji: '🕊️' },
  { key: 'Turtle', label: 'Turtle', emoji: '🐢' },
  { key: 'Tortoise', label: 'Tortoise', emoji: '🐢' },
  { key: 'BallPython', label: 'Ball Python', emoji: '🐍' },
  { key: 'CornSnake', label: 'Corn Snake', emoji: '🐍' },
  { key: 'BeardedDragon', label: 'Bearded Dragon', emoji: '🦎' },
  { key: 'LeopardGecko', label: 'Leopard Gecko', emoji: '🦎' },
  { key: 'CrestedGecko', label: 'Crested Gecko', emoji: '🦎' },
  { key: 'GreenIguana', label: 'Green Iguana', emoji: '🦎' },
  { key: 'Uromastyx', label: 'Uromastyx', emoji: '🦎' },
  { key: 'TreeFrog', label: 'Tree Frog', emoji: '🐸' },
  { key: 'Axolotl', label: 'Axolotl', emoji: '🦎' },
  { key: 'Salamander', label: 'Salamander', emoji: '🦎' },
  { key: 'BettaFish', label: 'Betta Fish', emoji: '🐠' },
  { key: 'Goldfish', label: 'Goldfish', emoji: '🐟' },
  { key: 'Koi', label: 'Koi', emoji: '🎏' },
  { key: 'HermitCrab', label: 'Hermit Crab', emoji: '🦀' },
];

export const OTHER_SPECIES_OPTION: SpeciesOption = { key: 'Other', label: 'Other', emoji: '🦄' };

export const DEFAULT_SPECIES_KEY = SPECIES_OPTIONS[0]?.key ?? OTHER_SPECIES_OPTION.key;

export const ALL_SPECIES_OPTIONS: SpeciesOption[] = [...SPECIES_OPTIONS, OTHER_SPECIES_OPTION];

export function resolveSpeciesKey(value?: string | null): string {
  if (value == null) return OTHER_SPECIES_OPTION.key;
  const trimmed = String(value).trim();
  if (!trimmed) return OTHER_SPECIES_OPTION.key;
  const lower = trimmed.toLowerCase();
  const candidates = ALL_SPECIES_OPTIONS;
  const match = candidates.find(
    (opt) => opt.key.toLowerCase() === lower || opt.label.toLowerCase() === lower
  );
  return match ? match.key : OTHER_SPECIES_OPTION.key;
}
