import type { CabinetType } from '../types';

export type SlotThemeCategory =
  | 'western_stampede'
  | 'asian_prosperity'
  | 'classic_stepper'
  | 'egyptian_mythology'
  | 'high_limit_lounge'
  | 'movie_tie_in';

export interface SlotThemeEntry {
  readonly id: string;
  readonly name: string;
  readonly category: SlotThemeCategory;
  readonly cabinetTypes: readonly CabinetType[];
  readonly movieTieIn?: string;
  readonly subgenre?: string;
}

export const SLOT_THEME_CATALOG: readonly SlotThemeEntry[] = [
  // Western / Animal / Stampede (5)
  { id: 'bison_charge', name: 'Bison Charge', category: 'western_stampede', cabinetTypes: ['video'] },
  { id: 'thunder_canyon', name: 'Thunder Canyon', category: 'western_stampede', cabinetTypes: ['video'] },
  { id: 'gold_rush_mustang', name: 'Gold Rush Mustang', category: 'western_stampede', cabinetTypes: ['video'] },
  { id: 'silver_wolf', name: 'Silver Wolf', category: 'western_stampede', cabinetTypes: ['video'] },
  { id: 'timberline_express', name: 'Timberline Express', category: 'western_stampede', cabinetTypes: ['video'] },

  // Asian / Prosperity / Dragon (5)
  { id: 'imperial_jade', name: 'Imperial Jade', category: 'asian_prosperity', cabinetTypes: ['video'] },
  { id: '88_golden_lanterns', name: '88 Golden Lanterns', category: 'asian_prosperity', cabinetTypes: ['video'] },
  { id: 'crimson_koi', name: 'Crimson Koi', category: 'asian_prosperity', cabinetTypes: ['video'] },
  { id: 'dynasty_gong', name: 'Dynasty Gong', category: 'asian_prosperity', cabinetTypes: ['video'] },
  { id: 'lotus_fortune', name: 'Lotus Fortune', category: 'asian_prosperity', cabinetTypes: ['video'] },

  // Classic 3-Reel Stepper / Retro (5)
  { id: 'triple_blazing_7s', name: 'Triple Blazing 7s', category: 'classic_stepper', cabinetTypes: ['reel'] },
  { id: 'double_diamond_deluxe', name: 'Double Diamond Deluxe', category: 'classic_stepper', cabinetTypes: ['reel'] },
  { id: 'red_white_sevens', name: 'Red White & Sevens', category: 'classic_stepper', cabinetTypes: ['reel'] },
  { id: 'cherry_bar_classic', name: 'Cherry Bar Classic', category: 'classic_stepper', cabinetTypes: ['reel'] },
  { id: 'jackpot_junction', name: 'Jackpot Junction', category: 'classic_stepper', cabinetTypes: ['reel'] },

  // Egyptian / Mythology / Adventure (5)
  { id: 'pharaohs_vault', name: "Pharaoh's Vault", category: 'egyptian_mythology', cabinetTypes: ['video'] },
  { id: 'sun_of_luxor', name: 'Sun of Luxor', category: 'egyptian_mythology', cabinetTypes: ['video'] },
  { id: 'valkyries_ascent', name: "Valkyrie's Ascent", category: 'egyptian_mythology', cabinetTypes: ['video'] },
  { id: 'krakens_deep', name: "Kraken's Deep", category: 'egyptian_mythology', cabinetTypes: ['video'] },
  { id: 'emerald_idol', name: 'Emerald Idol', category: 'egyptian_mythology', cabinetTypes: ['video'] },

  // High-Limit / Lounge (5)
  { id: 'black_velvet_7s', name: 'Black Velvet 7s', category: 'high_limit_lounge', cabinetTypes: ['reel', 'video'] },
  { id: 'crown_reserve', name: 'Crown Reserve', category: 'high_limit_lounge', cabinetTypes: ['reel', 'video'] },
  { id: 'pinball_gold', name: 'Pinball Gold', category: 'high_limit_lounge', cabinetTypes: ['reel', 'video'] },
  { id: 'top_dollar_deluxe', name: 'Top Dollar Deluxe', category: 'high_limit_lounge', cabinetTypes: ['reel', 'video'] },
  { id: 'midnight_sovereign', name: 'Midnight Sovereign', category: 'high_limit_lounge', cabinetTypes: ['reel', 'video'] },

  // Targeted Movie Tie-In Entries (5)
  {
    id: 'orbital_horizon_hyperdrive',
    name: 'Orbital Horizon: Hyperdrive',
    category: 'movie_tie_in',
    cabinetTypes: ['video'],
    movieTieIn: 'Orbital Horizon',
    subgenre: 'Sci-Fi Blockbuster',
  },
  {
    id: 'iron_convoy_nitro_reels',
    name: 'Iron Convoy: Nitro Reels',
    category: 'movie_tie_in',
    cabinetTypes: ['video'],
    movieTieIn: 'Iron Convoy 4',
    subgenre: 'Action Sequel',
  },
  {
    id: 'neon_arcade_high_score',
    name: 'Neon Arcade: High Score',
    category: 'movie_tie_in',
    cabinetTypes: ['video'],
    movieTieIn: 'Neon Arcade',
    subgenre: '80s Nostalgia Reboot',
  },
  {
    id: 'trench_titan_rampage',
    name: 'Trench Titan: Rampage',
    category: 'movie_tie_in',
    cabinetTypes: ['video'],
    movieTieIn: 'Trench Titan',
    subgenre: 'Monster / Kaiju',
  },
  {
    id: 'the_mint_job_vault_breaker',
    name: 'The Mint Job: Vault Breaker',
    category: 'movie_tie_in',
    cabinetTypes: ['video'],
    movieTieIn: 'The Mint Job',
    subgenre: 'Heist Comedy',
  },
];

export const MOVIE_TIE_IN_THEMES: readonly SlotThemeEntry[] = SLOT_THEME_CATALOG.filter(
  (t) => t.category === 'movie_tie_in',
);

export function getThemesByCategory(category: SlotThemeCategory): readonly SlotThemeEntry[] {
  return SLOT_THEME_CATALOG.filter((t) => t.category === category);
}

export function getThemeEntryByName(name: string): SlotThemeEntry | undefined {
  return SLOT_THEME_CATALOG.find((t) => t.name === name);
}
