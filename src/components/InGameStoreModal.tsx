import React, { useState } from 'react';
import { Check, Coins, X } from 'lucide-react';
import { ARCADE_SHOP_ITEMS, GAME_HUB_LIST } from '../game/catalog';
import type { ArcadeShopItem, GameId, PlayerSaveData } from '../types/game';

interface InGameStoreModalProps {
  gameId: GameId;
  save: PlayerSaveData;
  isOnline: boolean;
  isPiUser: boolean;
  onClose: () => void;
  onBuyWithCoins: (item: ArcadeShopItem) => void;
  onEquipItem: (item: ArcadeShopItem) => void;
  onBuyWithPi: (item: ArcadeShopItem) => Promise<void>;
}

export const InGameStoreModal: React.FC<InGameStoreModalProps> = ({
  gameId,
  save,
  isOnline,
  isPiUser,
  onClose,
  onBuyWithCoins,
  onEquipItem,
  onBuyWithPi,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const meta = GAME_HUB_LIST.find((g) => g.id === gameId);
  const items = ARCADE_SHOP_ITEMS.filter((it) => it.gameId === gameId);

  const handlePi = async (item: ArcadeShopItem) => {
    setStatusMsg(null);
    setBusyId(item.id);
    try {
      await onBuyWithPi(item);
      setStatusMsg(`${item.name} unlocked via Pi!`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Pi payment cancelled or unavailable.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4">
      <div className="flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-purple-400/35 bg-[#140B29] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {meta?.title.split(':')[0]} Store
            </h3>
            <p className="text-xs text-slate-400">Pi Testnet Only (Not Mainnet) · Training Coins · Zero P2P</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1 rounded-xl border border-amber-400/30 bg-[#1F1240] px-2.5 py-1 text-xs font-bold text-amber-300 font-mono-num">
              <Coins className="w-3.5 h-3.5" />
              {save.totalCoins.toLocaleString()}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close In-Game Store"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="mx-4 mt-3 rounded-xl border border-cyan-400/30 bg-cyan-950/50 px-3 py-2 text-xs text-cyan-200">
            {statusMsg}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 pb-safe">
          {items.map((item) => {
            const isConsumable = Boolean(item.isConsumable && item.consumableKey);
            const ownedCount = item.consumableKey ? save.consumables[item.consumableKey] : 0;
            const unlocked = !isConsumable && (save.unlockedItems[item.gameId] || []).includes(item.id);
            const equipped =
              !isConsumable && save.equippedItems[item.gameId]?.[item.category] === item.id;
            const canAfford = save.totalCoins >= item.coinPrice;

            return (
              <div
                key={item.id}
                className="rounded-2xl border border-white/10 bg-[#1B1038] p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-sm font-bold text-white">{item.name}</span>
                      {item.piExclusive && (
                        <span className="text-[11px] font-semibold text-amber-300">Pi Exclusive</span>
                      )}
                      {isConsumable && (
                        <span className="font-mono-num text-xs text-cyan-300">Owned: {ownedCount}</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">{item.subtitle}</p>
                  </div>
                </div>

                <div className="mt-3 flex gap-2">
                  {unlocked ? (
                    <button
                      type="button"
                      onClick={() => onEquipItem(item)}
                      className={`min-h-[42px] w-full rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${
                        equipped
                          ? 'border border-cyan-400/40 bg-cyan-500/20 text-cyan-200'
                          : 'bg-[#4B2E83] text-white hover:bg-purple-700'
                      }`}
                    >
                      {equipped && <Check className="w-3.5 h-3.5" />}
                      {equipped ? 'Equipped' : 'Equip'}
                    </button>
                  ) : (
                    <>
                      {!item.piExclusive && (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => onBuyWithCoins(item)}
                          className={`min-h-[42px] flex-1 rounded-xl text-xs font-bold ${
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
                        onClick={() => void handlePi(item)}
                        className={`min-h-[42px] flex-1 rounded-xl border text-xs font-bold ${
                          isOnline && isPiUser
                            ? 'border-purple-400/50 bg-[#4B2E83] text-white hover:bg-purple-700'
                            : 'border-white/10 bg-white/5 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {busyId === item.id
                          ? 'Processing...'
                          : item.piExclusive
                            ? `Pay ${item.piTestnetPrice} Testnet π`
                            : `${item.piTestnetPrice} Testnet π`}
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
