export type GameId =
  | 'metro_runner'
  | 'football_pro'
  | 'ring_boxing'
  | 'fury_fighters'
  | 'ball_shooter';

export type GamePhase = 'lobby' | 'playing' | 'paused' | 'gameover';

export type PowerUpType = 'magnet' | 'shield' | 'multiplier' | 'jetpack';

export type SkinId = 'cyber_pioneer' | 'temple_guardian' | 'neon_striker' | 'golden_sovereign';

export type HoverboardId = 'none' | 'pi_vector' | 'solar_surf' | 'void_glider';

export interface SkinDefinition {
  id: SkinId;
  name: string;
  subtitle: string;
  coinPrice: number;
  piTestnetPrice: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  visorColor: string;
  metalness: number;
  roughness: number;
}

export interface HoverboardDefinition {
  id: HoverboardId;
  name: string;
  subtitle: string;
  coinPrice: number;
  piTestnetPrice: number;
  bodyColor: string;
  trimColor: string;
  glowColor: string;
}

export interface ArcadeShopItem {
  id: string;
  gameId: GameId;
  category: string;
  name: string;
  subtitle: string;
  coinPrice: number;
  piTestnetPrice: number;
  accentColor: string;
  piExclusive?: boolean;
  isConsumable?: boolean;
  consumableKey?: keyof ConsumableCounts;
  consumableAmount?: number;
}

export interface ConsumableCounts {
  runnerRevives: number;
  runnerScoreBoosters: number;
  boxingStaminaBoosts: number;
  shooterExtraTime: number;
}

export interface UpgradeLevels {
  magnet: number;
  shield: number;
  multiplier: number;
  jetpack: number;
}

export interface SecurityAuditEvent {
  id: string;
  timestamp: string;
  category: 'integrity' | 'payment' | 'leaderboard' | 'auth';
  status: 'verified' | 'warning' | 'blocked';
  message: string;
}

export interface RunRecord {
  id: string;
  gameId: GameId;
  score: number;
  coins: number;
  metricLabel: string;
  date: string;
  synced: boolean;
  durationMs: number;
  nonce: string;
  gameplayHash: string;
  tournamentEntry?: boolean;
}

export interface LeaderboardEntry {
  id: string;
  gameId: GameId;
  username: string;
  score: number;
  metricLabel: string;
  date: string;
  isPiVerified: boolean;
  tournamentEntry?: boolean;
}

export interface PiUser {
  uid: string;
  username: string;
  accessToken?: string;
  mode: 'pi' | 'guest';
}

export interface PlayerSaveData {
  highScores: Record<GameId, number>;
  totalCoins: number;
  totalRuns: number;
  consumables: ConsumableCounts;
  unlockedItems: Record<GameId, string[]>;
  equippedItems: Record<GameId, Record<string, string>>;
  enteredTournaments: Partial<Record<GameId, string>>;
  unlockedSkins: SkinId[];
  equippedSkin: SkinId;
  unlockedHoverboards: HoverboardId[];
  equippedHoverboard: HoverboardId;
  upgrades: UpgradeLevels;
  localRuns: RunRecord[];
  pendingSyncRuns: RunRecord[];
  securityLogs: SecurityAuditEvent[];
  piUser: PiUser | null;
  muted: boolean;
  hapticsEnabled: boolean;
  hasSeenSwipeHint: boolean;
}

export interface ActivePowerUpTimers {
  magnet: number;
  magnetMax: number;
  shield: boolean;
  shieldTimer: number;
  shieldMax: number;
  multiplier: number;
  multiplierMax: number;
  jetpack: number;
  jetpackMax: number;
}

export interface ActiveRunHUDState {
  score: number;
  coins: number;
  distance: number;
  speedMultiplier: number;
  multiplierValue: number;
  powerUps: ActivePowerUpTimers;
  hasHoverboardProtection: boolean;
  trickBanner?: string | null;
}

export interface FootballHUDState {
  mode: 'match' | 'freekick' | 'shootout';
  score: number;
  goals: number;
  shotsTaken: number;
  maxShots: number;
  timeLeft: number;
  windX: number;
  streak: number;
  coinsEarned: number;
  lastOutcome: string | null;
}

export interface BoxingHUDState {
  round: number;
  maxRounds: number;
  roundTime: number;
  playerHp: number;
  playerStamina: number;
  opponentHp: number;
  opponentStamina: number;
  opponentStunned: boolean;
  playerScore: number;
  opponentScore: number;
  comboCount: number;
  statusBanner: string | null;
}

export interface FighterHUDState {
  round: number;
  playerRoundsWon: number;
  opponentRoundsWon: number;
  roundTime: number;
  playerHp: number;
  opponentHp: number;
  furyMeter: number;
  comboCount: number;
  slowMoActive: boolean;
  statusBanner: string | null;
}

export interface BallShooterHUDState {
  score: number;
  timeLeft: number;
  targetsRemaining: number;
  wave: number;
  combo: number;
  coinsEarned: number;
  cannonShots: number;
  laserSightLevel: number;
  multiBallActive: boolean;
  cameraMode: 'shoulder' | 'first_person';
}
