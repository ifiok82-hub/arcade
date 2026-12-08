import React, { useState } from 'react';
import { Check, Magnet, Rocket, Shield, Sparkles, X } from 'lucide-react';
import {
  ARCADE_SHOP_ITEMS,
  GAME_HUB_LIST,
  HOVERBOARDS,
  SKINS,
  UPGRADE_CATALOG,
  getUpgradeDuration,
  getUpgradeNextCost,
} from '../game/catalog';
import type {
  ArcadeShopItem,
  GameId,
  HoverboardId,
  PlayerSaveData,
  PowerUpType,
  SkinId,
} from '../types/game';

interface ShopModalProps {
  save: PlayerSaveData;
  initialGameId?: GameId;
  isOnline: boolean;
  isPiUser: boolean;
  isEmbedded?: boolean;
  onClose?: () => void;
  onUpgradePowerUp: (type: PowerUpType) => void;
  onUnlockSkinWithCoins: (skinId: SkinId) => void;
  onEquipSkin: (skinId: SkinId) => void;
  onUnlockBoardWithCoins: (boardId: HoverboardId) => void;
  onEquipBoard: (boardId: HoverboardId) => void;
  onBuyArcadeItemWithCoins: (item: ArcadeShopItem) => void;
  onEquipArcadeItem: (item: ArcadeShopItem) => void;
  onPurchaseWithPi: (params: {
    amount: number;
    memo: string;
    gameId: GameId;
    itemId: string;
    skinId?: SkinId;
    boardId?: HoverboardId;
    arcadeItem?: ArcadeShopItem;
  }) => Promise<void>;
}

export const ShopModal: React.FC<ShopModalProps> = ({
  save,
  initialGameId = 'metro_runner',
  isOnline,
  isPiUser,
  isEmbedded = false,
  onClose,
  onUpgradePowerUp,
  onUnlockSkinWithCoins,
  onEquipSkin,
  onUnlockBoardWithCoins,
  onEquipBoard,
  onBuyArcadeItemWithCoins,
  onEquipArcadeItem,
  onPurchaseWithPi,
}) => {
  const [selectedGame, setSelectedGame] = useState<GameId>(initialGameId);
  const [runnerSubTab, setRunnerSubTab] = useState<'gear' | 'upgrades' | 'runners' | 'boards'>('gear');
  const [piStatus, setPiStatus] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const handlePiBuy = async (params: {
    amount: number;
    memo: string;
    gameId: GameId;
    itemId: string;
    skinId?: SkinId;
    boardId?: HoverboardId;
    arcadeItem?: ArcadeShopItem;
  }) => {
    setPiStatus(null);
    setBusyId(params.itemId);
    try {
      await onPurchaseWithPi(params);
      setPiStatus('Pi payment verified and item unlocked!');
    } catch (err) {
      setPiStatus(err instanceof Error ? err.message : 'Pi payment could not be completed.');
    } finally {
      setBusyId(null);
    }
  };

  const getPowerIcon = (id: PowerUpType) => {
    switch (id) {
      case 'magnet':
        return <Magnet className="w-5 h-5 text-rose-400" />;
      case 'shield':
        return <Shield className="w-5 h-5 text-cyan-400" />;
      case 'multiplier':
        return <Sparkles className="w-5 h-5 text-amber-400" />;
      case 'jetpack':
        return <Rocket className="w-5 h-5 text-purple-400" />;
    }
  };

  const gameItems = ARCADE_SHOP_ITEMS.filter((it) => it.gameId === selectedGame);

  const body = (
    <div className="flex h-full flex-col bg-[#140B29]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white">Pi Arcade Store</h2>
          <p className="text-xs text-slate-400">Pi Testnet Only (Not Mainnet) · Official Pi SDK · Zero P2P</p>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-[#1F1240] px-3 py-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 font-serif text-[10px] font-bold text-[#1B0D36]">
              π
            </span>
            <span className="font-mono-num text-sm font-bold text-amber-300">
              {save.totalCoins.toLocaleString()}
            </span>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Shop"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/5 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Game Selector Tabs */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-white/10 bg-[#0E0720] px-3 py-2">
        {GAME_HUB_LIST.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => setSelectedGame(g.id)}
            className={`min-h-[40px] shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              selectedGame === g.id
                ? 'bg-[#4B2E83] text-white border border-amber-400/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {g.title.split(':')[0].replace(' 3D', '')}
          </button>
        ))}
      </div>

      {selectedGame === 'metro_runner' && (
        <div className="grid grid-cols-4 gap-1 border-b border-white/10 bg-[#120928] px-3 py-1.5">
          {(
            [
              ['gear', 'Boosters'],
              ['upgrades', 'Power-Ups'],
              ['runners', 'Runners'],
              ['boards', 'Boards'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRunnerSubTab(id)}
              className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                runnerSubTab === id ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {piStatus && (
        <div className="mx-4 mt-3 rounded-xl border border-cyan-400/30 bg-cyan-950/50 px-3.5 py-2 text-xs text-cyan-200">
          {piStatus}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-3 pb-24">
        {/* Per-Game Shop Items */}
        {(selectedGame !== 'metro_runner' || runnerSubTab === 'gear') &&
          gameItems.map((item) => {
            const isConsumable = Boolean(item.isConsumable && item.consumableKey);
            const ownedCount =
              item.consumableKey ? save.consumables[item.consumableKey] : 0;
            const unlocked = !isConsumable && (save.unlockedItems[item.gameId] || []).includes(item.id);
            const equipped =
              !isConsumable &&
              save.equippedItems[item.gameId]?.[item.category] === item.id;
            const canAfford = save.totalCoins >= item.coinPrice;

            return (
              <div
                key={item.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#1B1038] p-4"
              >
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.accentColor }}
                    />
                    <h3 className="font-display text-sm font-bold text-white truncate">{item.name}</h3>
                    {item.piExclusive && (
                      <span className="text-[11px] font-semibold text-amber-300 shrink-0">
                        Pi Exclusive
                      </span>
                    )}
                    {isConsumable && (
                      <span className="font-mono-num text-xs text-cyan-300 shrink-0">
                        Owned: {ownedCount}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{item.subtitle}</p>
                </div>

                {unlocked ? (
                  <button
                    type="button"
                    onClick={() => onEquipArcadeItem(item)}
                    className={`min-h-[44px] shrink-0 rounded-xl px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                      equipped
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                        : 'bg-[#4B2E83] text-white hover:bg-purple-700'
                    }`}
                  >
                    {equipped && <Check className="w-3.5 h-3.5" />}
                    {equipped ? 'Equipped' : 'Equip'}
                  </button>
                ) : (
                  <div className="flex gap-2 shrink-0">
                    {!item.piExclusive && (
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => onBuyArcadeItemWithCoins(item)}
                        className={`min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                          canAfford
                            ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                            : 'bg-white/10 text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        {item.coinPrice} Coins
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!isOnline || !isPiUser || busyId === item.id}
                      onClick={() =>
                        void handlePiBuy({
                          amount: item.piTestnetPrice,
                          memo: `Pi Arcade: ${item.name}`,
                          gameId: item.gameId,
                          itemId: item.id,
                          arcadeItem: item,
                        })
                      }
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                        isOnline && isPiUser
                          ? 'border-purple-400/50 bg-[#4B2E83] text-white hover:bg-purple-700'
                          : 'border-white/10 bg-white/5 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {busyId === item.id
                        ? '...'
                        : item.piExclusive
                          ? `Unlock ${item.piTestnetPrice} Testnet π`
                          : `${item.piTestnetPrice} Testnet π`}
                    </button>
                  </div>
                )}
              </div>
            );
          })}

        {/* Metro Runner Power-up Upgrades */}
        {selectedGame === 'metro_runner' &&
          runnerSubTab === 'upgrades' &&
          UPGRADE_CATALOG.map((item) => {
            const level = save.upgrades[item.id];
            const duration = getUpgradeDuration(item.id, level);
            const nextCost = getUpgradeNextCost(item.id, level);
            const canAfford = nextCost !== null && save.totalCoins >= nextCost;

            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#1B1038] p-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#291752]">
                    {getPowerIcon(item.id)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-sm font-bold text-white">{item.name}</h3>
                      <span className="font-mono-num text-xs text-cyan-300">
                        Lv {level}/{item.maxLevel}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">{item.description}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex gap-1">
                        {Array.from({ length: item.maxLevel }).map((_, i) => (
                          <span
                            key={i}
                            className={`h-1.5 w-5 rounded-full ${
                              i < level ? 'bg-amber-400' : 'bg-white/15'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="font-mono-num text-[11px] text-slate-300">{duration}s</span>
                    </div>
                  </div>
                </div>

                {nextCost !== null ? (
                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => onUpgradePowerUp(item.id)}
                    className={`min-h-[44px] shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                      canAfford
                        ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                        : 'bg-white/10 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <span className="font-mono-num">{nextCost}</span> Coins
                  </button>
                ) : (
                  <span className="font-display text-xs font-bold text-emerald-400 whitespace-nowrap">
                    MAXED
                  </span>
                )}
              </div>
            );
          })}

        {/* Metro Runner Skins */}
        {selectedGame === 'metro_runner' &&
          runnerSubTab === 'runners' &&
          SKINS.map((skin) => {
            const unlocked = save.unlockedSkins.includes(skin.id);
            const equipped = save.equippedSkin === skin.id;
            const canAfford = save.totalCoins >= skin.coinPrice;

            return (
              <div
                key={skin.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#1B1038] p-4"
              >
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/20"
                    style={{
                      background: `linear-gradient(135deg, ${skin.primaryColor}, ${skin.secondaryColor})`,
                    }}
                  >
                    <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: skin.accentColor }} />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-bold text-white">{skin.name}</h3>
                    <p className="text-xs text-slate-400">{skin.subtitle}</p>
                  </div>
                </div>

                {unlocked ? (
                  <button
                    type="button"
                    onClick={() => onEquipSkin(skin.id)}
                    className={`min-h-[44px] shrink-0 rounded-xl px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                      equipped
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                        : 'bg-[#4B2E83] text-white hover:bg-purple-700'
                    }`}
                  >
                    {equipped && <Check className="w-3.5 h-3.5" />}
                    {equipped ? 'Equipped' : 'Equip'}
                  </button>
                ) : (
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => onUnlockSkinWithCoins(skin.id)}
                      className={`min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                        canAfford
                          ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                          : 'bg-white/10 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      {skin.coinPrice} Coins
                    </button>
                    <button
                      type="button"
                      disabled={!isOnline || !isPiUser || busyId === skin.id}
                      onClick={() =>
                        void handlePiBuy({
                          amount: skin.piTestnetPrice,
                          memo: `Pi Arcade: Unlock ${skin.name}`,
                          gameId: 'metro_runner',
                          itemId: skin.id,
                          skinId: skin.id,
                        })
                      }
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                        isOnline && isPiUser
                          ? 'border-purple-400/50 bg-[#4B2E83] text-white hover:bg-purple-700'
                          : 'border-white/10 bg-white/5 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {busyId === skin.id ? '...' : `${skin.piTestnetPrice} Testnet π`}
                    </button>
                  </div>
                )}
              </div>
            );
          })}

        {/* Metro Runner Hoverboards */}
        {selectedGame === 'metro_runner' &&
          runnerSubTab === 'boards' &&
          HOVERBOARDS.map((board) => {
            const unlocked = save.unlockedHoverboards.includes(board.id);
            const equipped = save.equippedHoverboard === board.id;
            const canAfford = save.totalCoins >= board.coinPrice;

            return (
              <div
                key={board.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#1B1038] p-4"
              >
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/20"
                    style={{ background: `linear-gradient(135deg, ${board.bodyColor}, #120826)` }}
                  >
                    <span className="h-2.5 w-6 rounded-full" style={{ backgroundColor: board.glowColor }} />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-bold text-white">{board.name}</h3>
                    <p className="text-xs text-slate-400">{board.subtitle}</p>
                  </div>
                </div>

                {unlocked ? (
                  <button
                    type="button"
                    onClick={() => onEquipBoard(board.id)}
                    className={`min-h-[44px] shrink-0 rounded-xl px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                      equipped
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                        : 'bg-[#4B2E83] text-white hover:bg-purple-700'
                    }`}
                  >
                    {equipped && <Check className="w-3.5 h-3.5" />}
                    {equipped ? 'Equipped' : 'Equip'}
                  </button>
                ) : (
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => onUnlockBoardWithCoins(board.id)}
                      className={`min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                        canAfford
                          ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                          : 'bg-white/10 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      {board.coinPrice} Coins
                    </button>
                    <button
                      type="button"
                      disabled={!isOnline || !isPiUser || busyId === board.id}
                      onClick={() =>
                        void handlePiBuy({
                          amount: board.piTestnetPrice,
                          memo: `Pi Arcade: Unlock ${board.name}`,
                          gameId: 'metro_runner',
                          itemId: board.id,
                          boardId: board.id,
                        })
                      }
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                        isOnline && isPiUser
                          ? 'border-purple-400/50 bg-[#4B2E83] text-white hover:bg-purple-700'
                          : 'border-white/10 bg-white/5 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {busyId === board.id ? '...' : `${board.piTestnetPrice} Testnet π`}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );

  if (isEmbedded) {
    return <div className="h-full w-full overflow-hidden">{body}</div>;
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4">
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-purple-400/25 bg-[#140B29] shadow-2xl">
        {body}
      </div>
    </div>
  );
};
