import type {
  ArcadeShopItem,
  GameId,
  HoverboardDefinition,
  PowerUpType,
  SkinDefinition,
} from '../types/game';

export interface GameHubMeta {
  id: GameId;
  title: string;
  tagline: string;
  genre: string;
  accentColor: string;
  controlsHint: string;
  rulesHint: string;
}

export const TOURNAMENT_ENTRY_PI_COST = 0.1;

export const GAME_HUB_LIST: GameHubMeta[] = [
  {
    id: 'metro_runner',
    title: 'Metro Runner 3D: Cyber City',
    tagline: 'Day/night cyber skyline runner with patrol drones & 360° aerial tricks',
    genre: 'Endless Runner',
    accentColor: '#FBB03B',
    controlsHint: 'Swipe Left/Right to steer · Up to jump · Tap Up mid-air for 360° trick · Down to slide',
    rulesHint: 'Speed ramps up through day & night cycles. Dodge patrol drones and activate Jetpacks or Shields.',
  },
  {
    id: 'football_pro',
    title: 'Pi Football Pro: Striker Arena',
    tagline: '1v1 Arena, Free-Kicks & Penalties with animated stadium crowd & wind curve',
    genre: '3D Stadium Soccer',
    accentColor: '#22D3EE',
    controlsHint: 'Swipe toward goal to aim · Curve swipe bends the ball around the moving wall',
    rulesHint: 'Switch between 1v1 Arena, Free-Kick wall shots, and 5-Shot Penalty Shootouts. Hit corners for 2x!',
  },
  {
    id: 'ring_boxing',
    title: 'Apex Boxing 3D: Ring Championship',
    tagline: 'Over-the-shoulder championship ring with stun counters & sweat sheen',
    genre: '3D Boxing',
    accentColor: '#F43F5E',
    controlsHint: 'Tap Left/Right Jab or Hook · Swipe Up for Uppercut · Dual Dodge Left/Right or Block',
    rulesHint: 'Stun opponents off counter-dodges to unleash high-damage combos across 3 championship rounds.',
  },
  {
    id: 'fury_fighters',
    title: 'Shadow Arena 3D: Fighting Championship',
    tagline: 'Tactical parry shockwaves, martial combos & slow-motion Pi Fury finishers',
    genre: '3D Arena Fighter',
    accentColor: '#A855F7',
    controlsHint: 'Move Left/Right · Strike/Kick combos · Time Parry to stagger rival · Tap Fury at 100%',
    rulesHint: 'Best-of-3 rounds. Time your Parry against incoming swings to fill Pi Fury +28% and stun.',
  },
  {
    id: 'ball_shooter',
    title: 'Ball Shooter 3D: Tactical Target Blaster',
    tagline: 'Switchable 1st/3rd person ballistics with explosive crystal chain reactions',
    genre: '3D Physics Blaster',
    accentColor: '#10B981',
    controlsHint: 'Tap or drag in arena to blast spheres · Toggle 1st/3rd Person camera anytime',
    rulesHint: 'Detonate crystal towers for shockwave chain reactions and clear waves before time expires.',
  },
];

export const SKINS: SkinDefinition[] = [
  {
    id: 'cyber_pioneer',
    name: 'Cyber Pioneer',
    subtitle: 'Standard-issue sculpted Pi exo-suit',
    coinPrice: 0,
    piTestnetPrice: 0,
    primaryColor: '#4B2E83',
    secondaryColor: '#1E1035',
    accentColor: '#06B6D4',
    visorColor: '#38BDF8',
    metalness: 0.55,
    roughness: 0.32,
  },
  {
    id: 'temple_guardian',
    name: 'Temple Guardian',
    subtitle: 'Obsidian carved armor with gold trim',
    coinPrice: 250,
    piTestnetPrice: 0.25,
    primaryColor: '#2E1A47',
    secondaryColor: '#160B29',
    accentColor: '#FBB03B',
    visorColor: '#FDE047',
    metalness: 0.7,
    roughness: 0.28,
  },
  {
    id: 'neon_striker',
    name: 'Neon Striker',
    subtitle: 'High-velocity titanium chassis',
    coinPrice: 600,
    piTestnetPrice: 0.5,
    primaryColor: '#0E7490',
    secondaryColor: '#0F172A',
    accentColor: '#22D3EE',
    visorColor: '#F472B6',
    metalness: 0.78,
    roughness: 0.22,
  },
  {
    id: 'golden_sovereign',
    name: 'Golden Sovereign',
    subtitle: 'Brushed 24k Pi-alloy prestige edition',
    coinPrice: 1400,
    piTestnetPrice: 1.0,
    primaryColor: '#D97706',
    secondaryColor: '#3B1D6A',
    accentColor: '#FDE047',
    visorColor: '#06B6D4',
    metalness: 0.92,
    roughness: 0.16,
  },
];

export const HOVERBOARDS: HoverboardDefinition[] = [
  {
    id: 'none',
    name: 'Sprint Boots',
    subtitle: 'Classic zero-board runner stance',
    coinPrice: 0,
    piTestnetPrice: 0,
    bodyColor: '#4B2E83',
    trimColor: '#06B6D4',
    glowColor: '#06B6D4',
  },
  {
    id: 'pi_vector',
    name: 'Pi Vector',
    subtitle: 'Absorbs 1 early crash per run',
    coinPrice: 300,
    piTestnetPrice: 0.3,
    bodyColor: '#4C1D95',
    trimColor: '#FBB03B',
    glowColor: '#06B6D4',
  },
  {
    id: 'solar_surf',
    name: 'Solar Surf',
    subtitle: 'Gold-plated twin-ion glide deck',
    coinPrice: 750,
    piTestnetPrice: 0.6,
    bodyColor: '#B45309',
    trimColor: '#FDE047',
    glowColor: '#FBB03B',
  },
  {
    id: 'void_glider',
    name: 'Void Glider',
    subtitle: 'Stealth carbon frame with plasma rails',
    coinPrice: 1200,
    piTestnetPrice: 1.0,
    bodyColor: '#0F172A',
    trimColor: '#22D3EE',
    glowColor: '#A855F7',
  },
];

export const ARCADE_SHOP_ITEMS: ArcadeShopItem[] = [
  // Metro Runner 3D consumables
  {
    id: 'runner_revive_3pk',
    gameId: 'metro_runner',
    category: 'Consumable',
    name: '3x Mid-Run Revives',
    subtitle: 'Continue immediately after any collision',
    coinPrice: 150,
    piTestnetPrice: 0.2,
    accentColor: '#06B6D4',
    isConsumable: true,
    consumableKey: 'runnerRevives',
    consumableAmount: 3,
  },
  {
    id: 'runner_score_2x',
    gameId: 'metro_runner',
    category: 'Booster',
    name: '3x Score Boosters',
    subtitle: 'Start your run with 2x Score Multiplier active',
    coinPrice: 120,
    piTestnetPrice: 0.15,
    accentColor: '#FBB03B',
    isConsumable: true,
    consumableKey: 'runnerScoreBoosters',
    consumableAmount: 3,
  },

  // Pi Football Pro 3D
  {
    id: 'stadium_floodlight',
    gameId: 'football_pro',
    category: 'stadium',
    name: 'Champions Floodlight',
    subtitle: 'Electric night stadium with crisp cyan floodlights',
    coinPrice: 300,
    piTestnetPrice: 0.35,
    accentColor: '#22D3EE',
  },
  {
    id: 'stadium_gold_dome',
    gameId: 'football_pro',
    category: 'stadium',
    name: 'Royal Gold Dome',
    subtitle: 'Championship gold-trimmed arena & warm spotlights',
    coinPrice: 700,
    piTestnetPrice: 0.75,
    accentColor: '#FBB03B',
  },
  {
    id: 'jersey_cyan',
    gameId: 'football_pro',
    category: 'jersey',
    name: 'Electric Cyan Kit',
    subtitle: 'Striker match kit with neon cyan accents',
    coinPrice: 200,
    piTestnetPrice: 0.2,
    accentColor: '#06B6D4',
  },
  {
    id: 'jersey_gold',
    gameId: 'football_pro',
    category: 'jersey',
    name: 'Imperial Gold Kit',
    subtitle: 'Championship brushed-gold match uniform',
    coinPrice: 450,
    piTestnetPrice: 0.45,
    accentColor: '#FBB03B',
  },
  {
    id: 'jersey_elite_striker',
    gameId: 'football_pro',
    category: 'jersey',
    name: 'Elite Striker Championship Kit',
    subtitle: 'Official Pi-verified stadium jersey with gold crest trim',
    coinPrice: 0,
    piTestnetPrice: 0.4,
    accentColor: '#22D3EE',
    piExclusive: true,
  },
  {
    id: 'ball_golden_curve',
    gameId: 'football_pro',
    category: 'ball',
    name: 'Golden Curve Ball',
    subtitle: '24k metallic match sphere with +25% curve spin & bonus coins',
    coinPrice: 500,
    piTestnetPrice: 0.5,
    accentColor: '#FBB03B',
  },

  // Ring King Boxing 3D
  {
    id: 'gloves_crimson',
    gameId: 'ring_boxing',
    category: 'gloves',
    name: 'Crimson Inferno Gloves',
    subtitle: 'Heavyweight crimson leather with +12% punch power',
    coinPrice: 260,
    piTestnetPrice: 0.3,
    accentColor: '#F43F5E',
  },
  {
    id: 'gloves_gold_champ',
    gameId: 'ring_boxing',
    category: 'gloves',
    name: 'Championship Gold Gloves',
    subtitle: '24k metallic championship gloves with +22% KO power',
    coinPrice: 650,
    piTestnetPrice: 0.65,
    accentColor: '#FBB03B',
  },
  {
    id: 'boxer_pro_titan',
    gameId: 'ring_boxing',
    category: 'boxer',
    name: 'Titan Pro Contender',
    subtitle: 'Cyber-athletic heavyweight skin & extra max stamina',
    coinPrice: 500,
    piTestnetPrice: 0.5,
    accentColor: '#06B6D4',
  },
  {
    id: 'boxing_stamina_boost',
    gameId: 'ring_boxing',
    category: 'Consumable',
    name: '3x Stamina Boosts',
    subtitle: 'Instant mid-fight stamina & HP recovery charge',
    coinPrice: 140,
    piTestnetPrice: 0.15,
    accentColor: '#10B981',
    isConsumable: true,
    consumableKey: 'boxingStaminaBoosts',
    consumableAmount: 3,
  },
  {
    id: 'apex_belt_challenge_pass',
    gameId: 'ring_boxing',
    category: 'championship',
    name: 'Apex Belt Challenge Pass',
    subtitle: 'Official Pi SDK championship belt frame & +2x stamina boost pack',
    coinPrice: 0,
    piTestnetPrice: 0.25,
    accentColor: '#F43F5E',
    piExclusive: true,
    isConsumable: true,
    consumableKey: 'boxingStaminaBoosts',
    consumableAmount: 2,
  },

  // Fury Fighters 3D
  {
    id: 'fighter_valkyrie',
    gameId: 'fury_fighters',
    category: 'fighter',
    name: 'Valkyrie Nova',
    subtitle: 'High-speed cyber martial artist with agile kicks',
    coinPrice: 400,
    piTestnetPrice: 0.4,
    accentColor: '#22D3EE',
  },
  {
    id: 'fighter_grandmaster',
    gameId: 'fury_fighters',
    category: 'fighter',
    name: 'Pi Grandmaster',
    subtitle: 'Master of the golden dragon stance (+15% Fury gain)',
    coinPrice: 850,
    piTestnetPrice: 0.85,
    accentColor: '#FBB03B',
  },
  {
    id: 'weapon_plasma_blades',
    gameId: 'fury_fighters',
    category: 'weapon',
    name: 'Twin Plasma Gauntlets',
    subtitle: 'Glowing cyan energy blades mounted on forearms',
    coinPrice: 350,
    piTestnetPrice: 0.35,
    accentColor: '#06B6D4',
  },
  {
    id: 'aura_solar_flare',
    gameId: 'fury_fighters',
    category: 'aura',
    name: 'Solar Fury Aura',
    subtitle: 'Golden particle trail & blazing special impact wave',
    coinPrice: 300,
    piTestnetPrice: 0.3,
    accentColor: '#FBB03B',
  },
  {
    id: 'aura_finishing_plasma',
    gameId: 'fury_fighters',
    category: 'aura',
    name: 'Finishing Plasma Aura',
    subtitle: 'High-voltage violet finisher trails exclusive to Pi SDK Pioneers',
    coinPrice: 0,
    piTestnetPrice: 0.5,
    accentColor: '#A855F7',
    piExclusive: true,
  },

  // Ball Shooter 3D
  {
    id: 'cannon_multi_ball',
    gameId: 'ball_shooter',
    category: 'cannon',
    name: 'Tri-Burst Multi-Cannon',
    subtitle: 'Fires a 3-sphere energy spread to clear structures fast',
    coinPrice: 550,
    piTestnetPrice: 0.55,
    accentColor: '#10B981',
  },
  {
    id: 'sight_laser_holo',
    gameId: 'ball_shooter',
    category: 'sight',
    name: 'Precision Laser Sight',
    subtitle: 'Projects real-time 3D trajectory arc & target reticle',
    coinPrice: 320,
    piTestnetPrice: 0.35,
    accentColor: '#22D3EE',
  },
  {
    id: 'shooter_extra_time',
    gameId: 'ball_shooter',
    category: 'Consumable',
    name: '3x Chrono Time Boosts',
    subtitle: 'Adds +15 seconds to the shot clock mid-round',
    coinPrice: 130,
    piTestnetPrice: 0.15,
    accentColor: '#FBB03B',
    isConsumable: true,
    consumableKey: 'shooterExtraTime',
    consumableAmount: 3,
  },
];

export interface UpgradeInfo {
  id: PowerUpType;
  name: string;
  description: string;
  baseDuration: number;
  perLevelBonus: number;
  maxLevel: number;
  baseCost: number;
}

export const UPGRADE_CATALOG: UpgradeInfo[] = [
  {
    id: 'magnet',
    name: 'Coin Magnet',
    description: 'Pulls Pi Coins across all 3 lanes automatically',
    baseDuration: 10,
    perLevelBonus: 2.5,
    maxLevel: 5,
    baseCost: 120,
  },
  {
    id: 'shield',
    name: 'Energy Shield',
    description: 'Protects against 1 obstacle impact & extends duration',
    baseDuration: 12,
    perLevelBonus: 3,
    maxLevel: 5,
    baseCost: 140,
  },
  {
    id: 'multiplier',
    name: '2x Multiplier',
    description: 'Doubles distance and coin score points',
    baseDuration: 15,
    perLevelBonus: 3,
    maxLevel: 5,
    baseCost: 150,
  },
  {
    id: 'jetpack',
    name: 'Pi Jetpack',
    description: 'Soars above obstacles while spawning bonus coin arcs',
    baseDuration: 7,
    perLevelBonus: 1.5,
    maxLevel: 5,
    baseCost: 180,
  },
];

export function getUpgradeDuration(type: PowerUpType, level: number): number {
  const item = UPGRADE_CATALOG.find((u) => u.id === type);
  if (!item) return 10;
  return item.baseDuration + Math.max(0, level - 1) * item.perLevelBonus;
}

export function getUpgradeNextCost(type: PowerUpType, currentLevel: number): number | null {
  const item = UPGRADE_CATALOG.find((u) => u.id === type);
  if (!item || currentLevel >= item.maxLevel) return null;
  return Math.round(item.baseCost * Math.pow(1.65, currentLevel - 1));
}

export const REVIVE_SHIELD_COIN_COST = 50;
export const REVIVE_SHIELD_PI_COST = 0.1;

export interface AuthoritativePiOffer {
  gameId: GameId;
  itemId: string;
  amount: number;
  memo: string;
  entitlementType: 'skin' | 'hoverboard' | 'arcade_item' | 'revive' | 'tournament';
  consumableKey?: 'runnerRevives' | 'runnerScoreBoosters' | 'boxingStaminaBoosts' | 'shooterExtraTime';
  consumableAmount?: number;
  category?: string;
}

const VALID_GAME_IDS_SET = new Set<GameId>([
  'metro_runner',
  'football_pro',
  'ring_boxing',
  'fury_fighters',
  'ball_shooter',
]);

export function resolveAuthoritativePiOffer(
  gameId: string,
  itemId: string,
): AuthoritativePiOffer | null {
  if (!VALID_GAME_IDS_SET.has(gameId as GameId) || typeof itemId !== 'string') {
    return null;
  }
  const typedGameId = gameId as GameId;

  if (typedGameId === 'metro_runner' && itemId === 'mid_run_revive') {
    return {
      gameId: typedGameId,
      itemId,
      amount: REVIVE_SHIELD_PI_COST,
      memo: 'Metro Runner 3D: Instant Mid-Run Revive',
      entitlementType: 'revive',
      consumableKey: 'runnerRevives',
      consumableAmount: 1,
    };
  }

  if (/^tournament_\d{4}-\d{2}-\d{2}$/.test(itemId)) {
    const meta = GAME_HUB_LIST.find((g) => g.id === typedGameId);
    return {
      gameId: typedGameId,
      itemId,
      amount: TOURNAMENT_ENTRY_PI_COST,
      memo: `Pi Arcade Tournament Pass: ${meta?.title || typedGameId}`,
      entitlementType: 'tournament',
    };
  }

  if (typedGameId === 'metro_runner') {
    const skin = SKINS.find((s) => s.id === itemId && s.piTestnetPrice > 0);
    if (skin) {
      return {
        gameId: typedGameId,
        itemId: skin.id,
        amount: skin.piTestnetPrice,
        memo: `Pi Arcade: Unlock ${skin.name}`,
        entitlementType: 'skin',
      };
    }

    const board = HOVERBOARDS.find((b) => b.id === itemId && b.piTestnetPrice > 0);
    if (board) {
      return {
        gameId: typedGameId,
        itemId: board.id,
        amount: board.piTestnetPrice,
        memo: `Pi Arcade: Unlock ${board.name}`,
        entitlementType: 'hoverboard',
      };
    }
  }

  const arcadeItem = ARCADE_SHOP_ITEMS.find(
    (it) => it.gameId === typedGameId && it.id === itemId && it.piTestnetPrice > 0,
  );
  if (arcadeItem) {
    return {
      gameId: typedGameId,
      itemId: arcadeItem.id,
      amount: arcadeItem.piTestnetPrice,
      memo: `Pi Arcade: ${arcadeItem.name}`,
      entitlementType: 'arcade_item',
      consumableKey: arcadeItem.consumableKey,
      consumableAmount: arcadeItem.consumableAmount,
      category: arcadeItem.category,
    };
  }

  return null;
}

