import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Coins,
  Crosshair,
  Flame,
  Gamepad2,
  Play,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Swords,
  Trophy,
  User,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { InGameStoreModal } from './components/InGameStoreModal';
import { LeaderboardModal } from './components/LeaderboardModal';
import { PiAccountModal } from './components/PiAccountModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SecurityTrustView } from './components/SecurityTrustView';
import { ShopModal } from './components/ShopModal';
import { BallShooterView } from './components/games/BallShooterView';
import { BoxingView } from './components/games/BoxingView';
import { FightersView } from './components/games/FightersView';
import { FootballView } from './components/games/FootballView';
import { MetroRunnerView } from './components/games/MetroRunnerView';
import { soundSynth } from './game/audio';
import {
  ARCADE_SHOP_ITEMS,
  GAME_HUB_LIST,
  HOVERBOARDS,
  REVIVE_SHIELD_COIN_COST,
  SKINS,
  getUpgradeNextCost,
} from './game/catalog';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { appendSecurityAudit } from './services/integrity';
import {
  PiNotRealBrowserError,
  detectPiBrowser,
  getVerifiedPiUser,
  initPiOnPageLoad,
  isPiSdkLoaded,
  logoutPiSession,
  payMetroRunnerChallenge,
  setOnChallengeRecovered,
  signInWithPi,
  syncRunsToServer,
} from './services/piNetwork';
import {
  getTodayTournamentKey,
  hasActiveTournamentPass,
  loadSaveData,
  persistSaveData,
  readFromIDB,
  recordGameResultInSave,
} from './services/storage';
import type {
  ArcadeShopItem,
  GameId,
  HoverboardId,
  PlayerSaveData,
  PowerUpType,
  SecurityAuditEvent,
  SkinId,
} from './types/game';

type HubTab = 'games' | 'leaderboard' | 'shop' | 'security' | 'profile';
type PiAuthStatus = 'idle' | 'signing_in' | 'error' | 'not_pi_browser';

declare global {
  interface Window {
    __piSignIn?: (e?: Event) => void;
    __piPayChallenge?: (e?: Event) => void;
  }
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [save, setSave] = useState<PlayerSaveData>(() => loadSaveData());
  const saveRef = useRef(save);
  saveRef.current = save;

  const [hubTab, setHubTab] = useState<HubTab>('games');
  const [selectedCarouselGame, setSelectedCarouselGame] = useState<GameId>('metro_runner');
  const [activeGame, setActiveGame] = useState<GameId | null>(null);
  const [inGameStoreFor, setInGameStoreFor] = useState<GameId | null>(null);
  const [busyTournamentGame, setBusyTournamentGame] = useState<GameId | null>(null);

  // Pi SDK & Auth states: Pi.init once on page load, tap-only synchronous Pi.authenticate
  const [piSdkStatus, setPiSdkStatus] = useState<'checking' | 'ready' | 'missing'>('checking');
  const [piSessionVerified, setPiSessionVerified] = useState<boolean>(() => Boolean(getVerifiedPiUser()));
  const [piAuthStatus, setPiAuthStatus] = useState<PiAuthStatus>('idle');
  const [piAuthError, setPiAuthError] = useState<string | null>(null);
  const [piAuthInfo, setPiAuthInfo] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const authCallSeqRef = useRef(0);
  const headerSigninBtnRef = useRef<HTMLButtonElement | null>(null);
  const cardSigninBtnRef = useRef<HTMLButtonElement | null>(null);
  const payChallengeBtnRef = useRef<HTMLButtonElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4500);
  }, []);

  const handleRetryPiSdk = useCallback(async () => {
    setPiSdkStatus('checking');
    const detected = detectPiBrowser();
    console.log('[PiAuth] Retry SDK check:', detected);
    if (detected.hasWindowPi) {
      const status = await initPiOnPageLoad();
      setPiSdkStatus(status);
      setPiAuthError(null);
      setPiAuthInfo(status === 'ready' ? 'Ready - Tap Sign in with Pi' : 'Pi SDK missing');
      return;
    }
    setPiSdkStatus('missing');
    showToast('Pi SDK missing - open https://arcade-rho-two.vercel.app/ inside the REAL Pi Browser app');
  }, [showToast]);

  useEffect(() => {
    soundSynth.setMuted(saveRef.current.muted);
    soundSynth.setHapticsEnabled(saveRef.current.hapticsEnabled);

    setOnChallengeRecovered(() => {
      const todayKey = getTodayTournamentKey();
      setSave((prev) => {
        const next: PlayerSaveData = {
          ...prev,
          enteredTournaments: {
            ...prev.enteredTournaments,
            metro_runner: todayKey,
          },
          securityLogs: appendSecurityAudit(prev.securityLogs, {
            category: 'payment',
            status: 'verified',
            message: 'Resumed & completed open Metro Runner 3D Challenge (0.1 Testnet π).',
          }),
        };
        persistSaveData(next);
        return next;
      });
      showToast('Resumed Metro Runner 3D Challenge (0.1 Testnet π)!');
    });

    // Call Pi.init({ version: "2.0", sandbox: true }) ONCE on page load — NEVER call Pi.authenticate on load
    let cancelled = false;
    const initSdkOnLoad = async () => {
      for (let i = 0; i < 15; i++) {
        if (cancelled) return;
        if (isPiSdkLoaded()) {
          const status = await initPiOnPageLoad();
          if (!cancelled) {
            setPiSdkStatus(status);
            setPiAuthInfo(status === 'ready' ? 'Ready - Tap Sign in with Pi' : 'Pi SDK missing');
          }
          return;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      if (!cancelled) {
        setPiSdkStatus('missing');
      }
    };
    void initSdkOnLoad();

    void readFromIDB().then((idbData) => {
      if (idbData && idbData.totalRuns > saveRef.current.totalRuns) {
        setSave(idbData);
        persistSaveData(idbData);
      }
    });

    return () => {
      cancelled = true;
      setOnChallengeRecovered(null);
    };
  }, [showToast]);

  const updateSave = useCallback((updater: (prev: PlayerSaveData) => PlayerSaveData) => {
    setSave((prev) => {
      const next = updater(prev);
      persistSaveData(next);
      return next;
    });
  }, []);

  const recordAudit = useCallback(
    (event: Omit<SecurityAuditEvent, 'id' | 'timestamp'>) => {
      updateSave((prev) => ({
        ...prev,
        securityLogs: appendSecurityAudit(prev.securityLogs, event),
      }));
    },
    [updateSave],
  );

  const syncPendingRuns = useCallback(async (currentSave?: PlayerSaveData) => {
    const target = currentSave || saveRef.current;
    if (!navigator.onLine || target.pendingSyncRuns.length === 0) return;
    const syncedIds = await syncRunsToServer(target.pendingSyncRuns, target.piUser);
    if (syncedIds.length > 0) {
      setSave((prev) => {
        const syncedSet = new Set(syncedIds);
        const next: PlayerSaveData = {
          ...prev,
          pendingSyncRuns: prev.pendingSyncRuns.filter((r) => !syncedSet.has(r.id)),
          localRuns: prev.localRuns.map((r) => (syncedSet.has(r.id) ? { ...r, synced: true } : r)),
          securityLogs: appendSecurityAudit(prev.securityLogs, {
            category: 'leaderboard',
            status: 'verified',
            message: `Synced ${syncedIds.length} anti-cheat signed run(s) to Pi Pioneers server.`,
          }),
        };
        persistSaveData(next);
        return next;
      });
    }
  }, []);

  useEffect(() => {
    if (isOnline && save.pendingSyncRuns.length > 0) {
      void syncPendingRuns();
    }
  }, [isOnline, save.pendingSyncRuns.length, syncPendingRuns]);

  const handleFinishGame = useCallback(
    (
      gameId: GameId,
      result: { score: number; coins: number; metricLabel: string; durationMs?: number },
    ) => {
      const { updated, isNewBest } = recordGameResultInSave(saveRef.current, {
        gameId,
        score: result.score,
        coins: result.coins,
        metricLabel: result.metricLabel,
        durationMs: result.durationMs,
      });
      setSave(updated);
      if (navigator.onLine) {
        void syncPendingRuns(updated);
      }
      return { isNewBest };
    },
    [syncPendingRuns],
  );

  const handlePiLogin = () => {
    const seq = ++authCallSeqRef.current;

    // Call signInWithPi FIRST so Pi.authenticate(['username'], onIncompletePaymentFound) runs synchronously on EVERY tap
    const authPromise = signInWithPi();
    setPiAuthStatus('signing_in');
    setPiAuthError(null);
    setPiAuthInfo('Waiting for Pi popup - approve in Pi Browser...');

    return authPromise
      .then((user) => {
        setPiSdkStatus('ready');
        setPiSessionVerified(true);
        setPiAuthStatus('idle');
        setPiAuthError(null);
        setPiAuthInfo(`Signed in as @${user.username}`);
        soundSynth.playUnlock();
        updateSave((prev) => ({
          ...prev,
          piUser: user,
          securityLogs: appendSecurityAudit(prev.securityLogs, {
            category: 'auth',
            status: 'verified',
            message: `Authenticated @${user.username} via Pi App Studio server verification.`,
          }),
        }));
        showToast(`Connected as @${user.username}`);
        void syncPendingRuns();
      })
      .catch((err) => {
        if (seq !== authCallSeqRef.current) return;
        const message = err instanceof Error ? err.message : 'Unable to sign in with Pi.';
        setPiSessionVerified(false);
        setPiAuthStatus(err instanceof PiNotRealBrowserError ? 'not_pi_browser' : 'error');
        setPiAuthInfo(null);
        setPiAuthError(message);
        if (cardSigninBtnRef.current) {
          cardSigninBtnRef.current.textContent = 'Sign in with Pi';
          cardSigninBtnRef.current.disabled = false;
        }
        if (headerSigninBtnRef.current) {
          headerSigninBtnRef.current.disabled = false;
        }
        throw err;
      });
  };

  const handleEnterTournament = (gameId: GameId): Promise<void> => {
    if (hasActiveTournamentPass(save, gameId)) {
      soundSynth.playClick();
      setActiveGame(gameId);
      return Promise.resolve();
    }
    if (gameId !== 'metro_runner') {
      showToast('0.1 Testnet π Challenge is active exclusively for Metro Runner 3D.');
      return Promise.resolve();
    }
    if (!isOnline) {
      showToast('Reconnect online inside Pi Browser to enter Metro Runner 3D Challenge.');
      return Promise.resolve();
    }
    if (piSdkStatus === 'missing') {
      showToast('Pi SDK missing, reload');
      return Promise.resolve();
    }
    const verified = getVerifiedPiUser();
    if (!piSessionVerified || !verified) {
      showToast('Sign in first');
      return Promise.resolve();
    }

    // Call payMetroRunnerChallenge SYNCHRONOUSLY as first SDK call
    const payPromise = payMetroRunnerChallenge((statusMsg) => showToast(statusMsg));
    setBusyTournamentGame(gameId);

    return payPromise
      .then(() => {
        const todayKey = getTodayTournamentKey();
        soundSynth.playUnlock();
        updateSave((prev) => ({
          ...prev,
          piUser: { uid: verified.uid, username: verified.username, mode: 'pi' },
          enteredTournaments: { ...prev.enteredTournaments, metro_runner: todayKey },
          securityLogs: appendSecurityAudit(prev.securityLogs, {
            category: 'payment',
            status: 'verified',
            message: 'Completed verified 0.1 Testnet π payment for Metro Runner 3D Challenge.',
          }),
        }));
        showToast('Payment verified, Challenge unlocked');
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Payment cancelled');
      })
      .finally(() => {
        setBusyTournamentGame(null);
      });
  };

  // Shop Actions
  const handleUpgradePowerUp = (type: PowerUpType) => {
    const cost = getUpgradeNextCost(type, save.upgrades[type]);
    if (cost === null || save.totalCoins < cost) return;
    soundSynth.playUnlock();
    updateSave((prev) => ({
      ...prev,
      totalCoins: prev.totalCoins - cost,
      upgrades: { ...prev.upgrades, [type]: prev.upgrades[type] + 1 },
    }));
  };

  const handleUnlockSkinWithCoins = (skinId: SkinId) => {
    const skin = SKINS.find((s) => s.id === skinId);
    if (!skin || save.totalCoins < skin.coinPrice || save.unlockedSkins.includes(skinId)) return;
    soundSynth.playUnlock();
    updateSave((prev) => ({
      ...prev,
      totalCoins: prev.totalCoins - skin.coinPrice,
      unlockedSkins: [...prev.unlockedSkins, skinId],
      equippedSkin: skinId,
    }));
  };

  const handleEquipSkin = (skinId: SkinId) => {
    soundSynth.playClick();
    updateSave((prev) => ({ ...prev, equippedSkin: skinId }));
  };

  const handleUnlockBoardWithCoins = (boardId: HoverboardId) => {
    const board = HOVERBOARDS.find((b) => b.id === boardId);
    if (!board || save.totalCoins < board.coinPrice || save.unlockedHoverboards.includes(boardId)) return;
    soundSynth.playUnlock();
    updateSave((prev) => ({
      ...prev,
      totalCoins: prev.totalCoins - board.coinPrice,
      unlockedHoverboards: [...prev.unlockedHoverboards, boardId],
      equippedHoverboard: boardId,
    }));
  };

  const handleEquipBoard = (boardId: HoverboardId) => {
    soundSynth.playClick();
    updateSave((prev) => ({ ...prev, equippedHoverboard: boardId }));
  };

  const applyArcadeItemUnlock = useCallback(
    (item: ArcadeShopItem, deductCoins: boolean) => {
      soundSynth.playUnlock();
      updateSave((prev) => {
        const nextCoins = deductCoins ? prev.totalCoins - item.coinPrice : prev.totalCoins;
        if (item.isConsumable && item.consumableKey) {
          return {
            ...prev,
            totalCoins: nextCoins,
            consumables: {
              ...prev.consumables,
              [item.consumableKey]: prev.consumables[item.consumableKey] + (item.consumableAmount || 1),
            },
          };
        }
        const currUnlocked = prev.unlockedItems[item.gameId] || [];
        return {
          ...prev,
          totalCoins: nextCoins,
          unlockedItems: {
            ...prev.unlockedItems,
            [item.gameId]: currUnlocked.includes(item.id) ? currUnlocked : [...currUnlocked, item.id],
          },
          equippedItems: {
            ...prev.equippedItems,
            [item.gameId]: {
              ...(prev.equippedItems[item.gameId] || {}),
              [item.category]: item.id,
            },
          },
        };
      });
    },
    [updateSave],
  );

  const handleBuyArcadeItemWithCoins = (item: ArcadeShopItem) => {
    if (item.piExclusive || save.totalCoins < item.coinPrice) return;
    applyArcadeItemUnlock(item, true);
    showToast(`${item.name} unlocked!`);
  };

  const handleEquipArcadeItem = (item: ArcadeShopItem) => {
    soundSynth.playClick();
    updateSave((prev) => ({
      ...prev,
      equippedItems: {
        ...prev.equippedItems,
        [item.gameId]: {
          ...(prev.equippedItems[item.gameId] || {}),
          [item.category]: item.id,
        },
      },
    }));
  };

  const handlePurchaseWithPi = async (_params: {
    amount: number;
    memo: string;
    gameId: GameId;
    itemId: string;
    skinId?: SkinId;
    boardId?: HoverboardId;
    arcadeItem?: ArcadeShopItem;
  }) => {
    throw new Error(
      'Pi Testnet payment is active exclusively for Metro Runner 3D Challenge (0.1 Testnet π). Use Training Coins in Store.',
    );
  };

  const handleGuestMode = () => {
    soundSynth.playClick();
    setPiSessionVerified(false);
    setPiAuthStatus('idle');
    setPiAuthError(null);
    setPiAuthInfo(null);
    void logoutPiSession();
    updateSave((prev) => ({
      ...prev,
      piUser: { uid: 'guest-local', username: 'Guest', mode: 'guest' },
      securityLogs: appendSecurityAudit(prev.securityLogs, {
        category: 'auth',
        status: 'verified',
        message: 'Switched to Offline Practice Mode (non-transferable Training Coins).',
      }),
    }));
  };

  const handleToggleMute = () => {
    const nextMuted = !save.muted;
    soundSynth.setMuted(nextMuted);
    if (!nextMuted) soundSynth.playClick();
    updateSave((prev) => ({ ...prev, muted: nextMuted }));
  };

  const handleToggleHaptics = () => {
    const nextHaptics = !save.hapticsEnabled;
    soundSynth.setHapticsEnabled(nextHaptics);
    if (nextHaptics) soundSynth.vibrate(25);
    updateSave((prev) => ({ ...prev, hapticsEnabled: nextHaptics }));
  };

  const getGameIcon = (id: GameId) => {
    switch (id) {
      case 'metro_runner':
        return <Zap className="w-5 h-5 text-amber-400" />;
      case 'football_pro':
        return <Gamepad2 className="w-5 h-5 text-cyan-300" />;
      case 'ring_boxing':
        return <Flame className="w-5 h-5 text-rose-400" />;
      case 'fury_fighters':
        return <Swords className="w-5 h-5 text-purple-300" />;
      case 'ball_shooter':
        return <Crosshair className="w-5 h-5 text-emerald-400" />;
    }
  };

  const verifiedMemoryUser = getVerifiedPiUser();
  const isVerifiedPiUser = piSessionVerified && Boolean(verifiedMemoryUser);
  const displayName = isVerifiedPiUser && verifiedMemoryUser ? `@${verifiedMemoryUser.username}` : 'Guest';
  const featuredGame = GAME_HUB_LIST.find((g) => g.id === selectedCarouselGame) || GAME_HUB_LIST[0];
  const featuredTournamentActive = hasActiveTournamentPass(save, featuredGame.id);
  const piSdkReady = piSdkStatus === 'ready' || isVerifiedPiUser;

  // NEVER lock button text to "Signing in..." or set disabled=true
  const cardAuthButtonText = isVerifiedPiUser ? 'Signed in' : 'Sign in with Pi';
  const headerAuthButtonText = isVerifiedPiUser ? displayName : 'Sign in with Pi';

  const latestPiSignInRef = useRef<(e?: Event) => void>(() => {});
  latestPiSignInRef.current = (e?: Event) => {
    if (e) {
      const ev = e as Event & { __piHandled?: boolean };
      if (ev.__piHandled) return;
      ev.__piHandled = true;
      ev.preventDefault();
    }
    void handlePiLogin().catch(() => {});
  };

  const latestPiPayRef = useRef<(e?: Event) => void>(() => {});
  latestPiPayRef.current = (e?: Event) => {
    if (e) {
      const ev = e as Event & { __piHandled?: boolean };
      if (ev.__piHandled) return;
      ev.__piHandled = true;
      ev.preventDefault();
    }
    void handleEnterTournament('metro_runner');
  };

  useEffect(() => {
    const win = window as Window & {
      __piSignIn?: (e?: Event) => void;
      __piPayChallenge?: (e?: Event) => void;
    };
    const onSignIn = (e?: Event) => latestPiSignInRef.current(e);
    const onPay = (e?: Event) => latestPiPayRef.current(e);
    win.__piSignIn = onSignIn;
    win.__piPayChallenge = onPay;

    const headerBtn = headerSigninBtnRef.current;
    const cardBtn = cardSigninBtnRef.current;
    const payBtn = payChallengeBtnRef.current;

    if (headerBtn) {
      headerBtn.setAttribute('onclick', 'window.__piSignIn && window.__piSignIn(event)');
      headerBtn.disabled = false;
      headerBtn.addEventListener('click', onSignIn);
    }
    if (cardBtn) {
      cardBtn.setAttribute('onclick', 'window.__piSignIn && window.__piSignIn(event)');
      cardBtn.disabled = false;
      cardBtn.addEventListener('click', onSignIn);
    }
    if (payBtn) {
      payBtn.setAttribute('onclick', 'window.__piPayChallenge && window.__piPayChallenge(event)');
      payBtn.disabled = false;
      payBtn.addEventListener('click', onPay);
    }

    return () => {
      if (headerBtn) headerBtn.removeEventListener('click', onSignIn);
      if (cardBtn) cardBtn.removeEventListener('click', onSignIn);
      if (payBtn) payBtn.removeEventListener('click', onPay);
    };
  }, [hubTab, activeGame, piSdkStatus, isVerifiedPiUser, isOnline, featuredGame.id]);

  // ACTIVE GAME VIEWPORT
  if (activeGame) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-[#0d061a]">
        {activeGame === 'metro_runner' && (
          <MetroRunnerView
            save={save}
            isOnline={isOnline}
            isPiUser={isVerifiedPiUser}
            onUseReviveShield={() => {
              if (save.consumables.runnerRevives <= 0) return false;
              updateSave((prev) => ({
                ...prev,
                consumables: { ...prev.consumables, runnerRevives: prev.consumables.runnerRevives - 1 },
              }));
              return true;
            }}
            onUseReviveCoins={() => {
              if (save.totalCoins < REVIVE_SHIELD_COIN_COST) return false;
              updateSave((prev) => ({ ...prev, totalCoins: prev.totalCoins - REVIVE_SHIELD_COIN_COST }));
              return true;
            }}
            onReviveWithPi={async () => {
              throw new Error(
                'Use Training Coins or a Revive shield. Pi Testnet payment is active exclusively for Metro Runner 3D Challenge (0.1 Testnet π).',
              );
            }}
            onConsumeScoreBooster={() => {
              if (save.consumables.runnerScoreBoosters <= 0) return false;
              updateSave((prev) => ({
                ...prev,
                consumables: {
                  ...prev.consumables,
                  runnerScoreBoosters: prev.consumables.runnerScoreBoosters - 1,
                },
              }));
              return true;
            }}
            onToggleMute={handleToggleMute}
            onOpenStore={() => setInGameStoreFor('metro_runner')}
            onFinishGame={(res) => handleFinishGame('metro_runner', res)}
            onExitToHub={() => setActiveGame(null)}
            onToast={showToast}
          />
        )}

        {activeGame === 'football_pro' && (
          <FootballView
            save={save}
            onOpenStore={() => setInGameStoreFor('football_pro')}
            onFinishGame={(res) => void handleFinishGame('football_pro', res)}
            onExitToHub={() => setActiveGame(null)}
          />
        )}

        {activeGame === 'ring_boxing' && (
          <BoxingView
            save={save}
            onUseStaminaBoost={() => {
              if (save.consumables.boxingStaminaBoosts <= 0) return false;
              updateSave((prev) => ({
                ...prev,
                consumables: {
                  ...prev.consumables,
                  boxingStaminaBoosts: prev.consumables.boxingStaminaBoosts - 1,
                },
              }));
              return true;
            }}
            onOpenStore={() => setInGameStoreFor('ring_boxing')}
            onFinishGame={(res) => void handleFinishGame('ring_boxing', res)}
            onExitToHub={() => setActiveGame(null)}
          />
        )}

        {activeGame === 'fury_fighters' && (
          <FightersView
            save={save}
            onOpenStore={() => setInGameStoreFor('fury_fighters')}
            onFinishGame={(res) => void handleFinishGame('fury_fighters', res)}
            onExitToHub={() => setActiveGame(null)}
          />
        )}

        {activeGame === 'ball_shooter' && (
          <BallShooterView
            save={save}
            onUseExtraTime={() => {
              if (save.consumables.shooterExtraTime <= 0) return false;
              updateSave((prev) => ({
                ...prev,
                consumables: {
                  ...prev.consumables,
                  shooterExtraTime: prev.consumables.shooterExtraTime - 1,
                },
              }));
              return true;
            }}
            onOpenStore={() => setInGameStoreFor('ball_shooter')}
            onFinishGame={(res) => void handleFinishGame('ball_shooter', res)}
            onExitToHub={() => setActiveGame(null)}
          />
        )}

        {inGameStoreFor && (
          <InGameStoreModal
            gameId={inGameStoreFor}
            save={save}
            isOnline={isOnline}
            isPiUser={isVerifiedPiUser}
            onClose={() => setInGameStoreFor(null)}
            onBuyWithCoins={handleBuyArcadeItemWithCoins}
            onEquipItem={handleEquipArcadeItem}
            onBuyWithPi={async (item) => {
              await handlePurchaseWithPi({
                amount: item.piTestnetPrice,
                memo: `Pi Arcade: ${item.name}`,
                gameId: item.gameId,
                itemId: item.id,
                arcadeItem: item,
              });
            }}
          />
        )}

        {toast && (
          <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 w-max max-w-[92vw] -translate-x-1/2 rounded-xl border border-cyan-400/40 bg-[#140B29] px-4 py-2 text-center text-xs font-semibold leading-snug text-cyan-200 shadow-xl break-words">
            {toast}
          </div>
        )}
      </div>
    );
  }

  // HUB LOBBY VIEWPORT
  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#0d061a] text-slate-50">
      {/* Top Bar */}
      <header className="shrink-0 border-b border-purple-500/20 bg-[#140B29] px-4 py-2.5 pt-safe">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/aistudio/1796678261272_6683b273.jpg"
              alt="Pi Arcade Global Logo"
              referrerPolicy="no-referrer"
              className="h-10 w-10 shrink-0 rounded-xl border border-amber-400/40 object-cover shadow-md"
            />
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-white truncate">
                Pi Arcade <span className="text-amber-400">Global</span>
              </h1>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                {isOnline ? (
                  <>
                    <Wifi className="w-3 h-3 text-cyan-400 shrink-0" />
                    <span className="truncate">
                      {piSdkReady ? 'Online · Pi Testnet Only' : 'Online · Practice Mode'}
                    </span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3 h-3 text-amber-400 shrink-0" />
                    <span className="truncate">Offline Mode</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />

            <div
              title="Non-transferable in-game Training Coins earned in play"
              className="flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-[#1F1240] px-2.5 py-1.5"
            >
              <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="font-mono-num text-xs sm:text-sm font-bold text-amber-300">
                {save.totalCoins.toLocaleString()}
              </span>
            </div>

            <button
              ref={headerSigninBtnRef}
              id="headerSigninBtn"
              type="button"
              onClick={(e) => window.__piSignIn?.(e.nativeEvent)}
              className={`pointer-events-auto relative z-[9999] cursor-pointer min-h-[40px] flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                isVerifiedPiUser
                  ? 'border-purple-400/30 bg-[#1F1240] text-white'
                  : 'border-amber-400/50 bg-amber-400 text-slate-950 hover:bg-amber-300'
              }`}
            >
              <User
                className={`w-3.5 h-3.5 shrink-0 ${
                  isVerifiedPiUser ? 'text-amber-400' : 'text-slate-950'
                }`}
              />
              <span className="max-w-[140px] truncate">{headerAuthButtonText}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={save.muted ? 'Unmute Sound' : 'Mute Sound'}
              className="min-h-[40px] min-w-[40px] hidden sm:flex items-center justify-center rounded-xl border border-white/15 bg-[#1F1240] text-slate-200"
            >
              {save.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-cyan-300" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 overflow-hidden">
        {hubTab === 'games' && (
          <div className="h-full overflow-y-auto px-4 py-4 pb-24">
            <div className="mx-auto max-w-6xl space-y-5">
              {isOnline && piSdkStatus === 'missing' && !isVerifiedPiUser && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border border-rose-400/40 bg-rose-950/35 px-4 py-3">
                  <div className="text-xs text-rose-100 break-words">
                    <div>
                      Pi SDK missing - open{' '}
                      <span className="font-mono-num font-semibold text-amber-300">
                        https://arcade-rho-two.vercel.app/
                      </span>{' '}
                      inside the REAL Pi Browser app.
                    </div>
                    {piAuthError && (
                      <div className="mt-1 text-rose-200 break-words">{piAuthError}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRetryPiSdk()}
                    className="min-h-[38px] shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-300/40 bg-rose-900/60 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-800/70 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                </div>
              )}

              {isOnline && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border border-amber-400/40 bg-[#1B1038] px-4 py-3">
                  <div className="text-xs text-slate-200 min-w-0">
                    <div>
                      <span className="font-semibold text-amber-300">
                        {isVerifiedPiUser ? `Signed in: ${displayName} ` : 'Tap Sign in with Pi: '}
                      </span>
                      Unlock Metro Runner 3D Challenge (0.1 Testnet π).
                    </div>
                    {piAuthInfo && (
                      <div className="mt-1 text-cyan-300 break-words">{piAuthInfo}</div>
                    )}
                    {piAuthError && (
                      <div className="mt-1 text-amber-200 break-words">{piAuthError}</div>
                    )}
                  </div>
                  <button
                    ref={cardSigninBtnRef}
                    id="signinBtn"
                    type="button"
                    onClick={(e) => window.__piSignIn?.(e.nativeEvent)}
                    className="pointer-events-auto relative z-[9999] cursor-pointer min-h-[40px] shrink-0 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 whitespace-nowrap"
                  >
                    {cardAuthButtonText}
                  </button>
                </div>
              )}

              {/* Featured Selected 3D Game Hero Showcase */}
              <section className="relative overflow-hidden rounded-3xl border border-purple-400/25 bg-gradient-to-br from-[#27144E] via-[#170C33] to-[#0D061A] p-5 sm:p-7 shadow-2xl">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
                  <div className="flex items-start gap-4 min-w-0">
                    <img
                      src="/assets/aistudio/1796678261272_6683b273.jpg"
                      alt="Pi Arcade Emblem"
                      referrerPolicy="no-referrer"
                      className="hidden sm:block h-20 w-20 shrink-0 rounded-2xl border border-amber-400/40 object-cover shadow-lg"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300 flex-wrap">
                        {getGameIcon(featuredGame.id)}
                        <span>{featuredGame.genre}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num text-amber-300">
                          Best: {(save.highScores[featuredGame.id] || 0).toLocaleString()}
                        </span>
                        {featuredTournamentActive && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-300">0.1 π Challenge Active</span>
                          </>
                        )}
                      </div>
                      <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-white text-balance">
                        {featuredGame.title}
                      </h2>
                      <p className="mt-1 text-sm text-slate-300 max-w-xl">{featuredGame.tagline}</p>
                      <p className="mt-2 text-xs text-slate-400">{featuredGame.controlsHint}</p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        soundSynth.playClick();
                        setActiveGame(featuredGame.id);
                      }}
                      className="min-h-[52px] flex items-center justify-center gap-2 rounded-2xl bg-amber-400 px-6 py-3 font-display text-base font-bold text-slate-950 shadow-[0_0_24px_rgba(251,176,59,0.4)] hover:bg-amber-300 active:scale-[0.98] transition-all whitespace-nowrap"
                    >
                      <Play className="w-5 h-5 fill-slate-950" />
                      <span>PLAY 3D NOW</span>
                    </button>
                    {featuredGame.id === 'metro_runner' && (
                      <button
                        ref={payChallengeBtnRef}
                        id="payChallengeBtn"
                        type="button"
                        onClick={(e) => window.__piPayChallenge?.(e.nativeEvent)}
                        className={`pointer-events-auto relative z-[9999] cursor-pointer min-h-[52px] flex items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold whitespace-nowrap transition-colors ${
                          featuredTournamentActive
                            ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                            : 'border-amber-400/40 bg-[#1B1038] text-amber-200 hover:bg-[#271750]'
                        }`}
                      >
                        <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>
                          {busyTournamentGame === featuredGame.id
                            ? 'Approving...'
                            : featuredTournamentActive
                              ? 'Tournament Active'
                              : '0.1 Testnet π Challenge'}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        soundSynth.playClick();
                        setInGameStoreFor(featuredGame.id);
                      }}
                      className="min-h-[52px] flex items-center justify-center gap-2 rounded-2xl border border-purple-400/35 bg-[#1B1038] px-4 py-3 text-sm font-semibold text-white hover:bg-[#271750] whitespace-nowrap"
                    >
                      <ShoppingBag className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>Store</span>
                    </button>
                  </div>
                </div>
              </section>

              {/* Smooth Horizontal Sliding 3D Showcase Carousel */}
              <section>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="font-display text-base sm:text-lg font-bold text-white">
                    5 Realistic 3D Arenas
                  </h3>
                  <span className="text-xs text-slate-400">
                    Swipe horizontally · Offline Practice &amp; 0.1 π Tournaments
                  </span>
                </div>

                <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-2">
                  {GAME_HUB_LIST.map((game) => {
                    const isSelected = game.id === selectedCarouselGame;
                    const best = save.highScores[game.id] || 0;
                    const tourneyActive = hasActiveTournamentPass(save, game.id);

                    return (
                      <div
                        key={game.id}
                        onClick={() => {
                          soundSynth.playClick();
                          setSelectedCarouselGame(game.id);
                        }}
                        className={`w-[84vw] sm:w-[320px] shrink-0 snap-start cursor-pointer rounded-2xl border p-4 transition-all ${
                          isSelected
                            ? 'border-amber-400/70 bg-[#221247] shadow-lg'
                            : 'border-white/10 bg-[#150B2E] hover:border-purple-400/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#120826]">
                              {getGameIcon(game.id)}
                            </div>
                            <div className="min-w-0">
                              <h4 className="font-display text-sm sm:text-base font-bold text-white truncate">
                                {game.title.split(':')[0]}
                              </h4>
                              <div className="text-[11px] text-slate-400">
                                {game.genre} {tourneyActive ? '· π Pass Active' : ''}
                              </div>
                            </div>
                          </div>
                          <span className="font-mono-num text-xs font-bold text-amber-300 shrink-0">
                            {best.toLocaleString()}
                          </span>
                        </div>

                        <p className="mt-2.5 text-xs text-slate-300 line-clamp-2">{game.rulesHint}</p>

                        <div className="mt-3.5 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              soundSynth.playClick();
                              setActiveGame(game.id);
                            }}
                            className="min-h-[42px] flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 py-2 font-display text-xs font-bold text-slate-950 hover:bg-amber-300 whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5 fill-slate-950" />
                            <span>Launch 3D</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              soundSynth.playClick();
                              setInGameStoreFor(game.id);
                            }}
                            aria-label={`Open ${game.title} Store`}
                            className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-white/15 bg-[#1E103D] text-amber-400 hover:bg-[#2A1854]"
                          >
                            <ShoppingBag className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Persistent Anti-419 / Pi Ecosystem Security Footer */}
              <footer className="rounded-2xl border border-amber-400/30 bg-[#140B29] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-xs leading-relaxed text-slate-300">
                    <span className="font-semibold text-amber-300">Verified Pi Testnet Security: </span>
                    Never share your Pi Wallet passphrase. Pi Arcade will never ask for your passphrase.
                    Offline Training Coins are non-transferable; live payments run strictly on Pi Testnet via official merchant Pi.createPayment() (Mainnet disabled).
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    soundSynth.playClick();
                    setHubTab('security');
                  }}
                  className="min-h-[40px] shrink-0 rounded-xl border border-amber-400/40 bg-[#1F1240] px-3.5 py-2 text-xs font-bold text-amber-200 hover:bg-[#2A1956] whitespace-nowrap"
                >
                  Security Audit
                </button>
              </footer>
            </div>
          </div>
        )}

        {hubTab === 'leaderboard' && (
          <LeaderboardModal
            save={save}
            isOnline={isOnline}
            isEmbedded
            onSyncNow={() => syncPendingRuns()}
          />
        )}

        {hubTab === 'shop' && (
          <ShopModal
            save={save}
            initialGameId={selectedCarouselGame}
            isOnline={isOnline}
            isPiUser={isVerifiedPiUser}
            isEmbedded
            onUpgradePowerUp={handleUpgradePowerUp}
            onUnlockSkinWithCoins={handleUnlockSkinWithCoins}
            onEquipSkin={handleEquipSkin}
            onUnlockBoardWithCoins={handleUnlockBoardWithCoins}
            onEquipBoard={handleEquipBoard}
            onBuyArcadeItemWithCoins={handleBuyArcadeItemWithCoins}
            onEquipArcadeItem={handleEquipArcadeItem}
            onPurchaseWithPi={handlePurchaseWithPi}
          />
        )}

        {hubTab === 'security' && (
          <SecurityTrustView
            save={save}
            isOnline={isOnline}
            onRecordAudit={recordAudit}
          />
        )}

        {hubTab === 'profile' && (
          <PiAccountModal
            save={save}
            isOnline={isOnline}
            isPiVerified={isVerifiedPiUser}
            piSdkReady={piSdkReady}
            piAuthStatus={piAuthStatus}
            piAuthError={piAuthError}
            isEmbedded
            onPiLogin={handlePiLogin}
            onRetrySdk={handleRetryPiSdk}
            onGuestMode={handleGuestMode}
            onToggleMute={handleToggleMute}
            onToggleHaptics={handleToggleHaptics}
          />
        )}
      </main>

      {/* Bottom 5-Tab Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-purple-500/25 bg-[#120826]/95 pb-safe">
        <div className="mx-auto grid max-w-2xl grid-cols-5">
          {(
            [
              { id: 'games', label: 'Games', icon: Gamepad2 },
              { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
              { id: 'shop', label: 'Pi Shop', icon: ShoppingBag },
              { id: 'security', label: 'Security', icon: ShieldCheck },
              { id: 'profile', label: 'Profile', icon: User },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = hubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  soundSynth.playClick();
                  setHubTab(tab.id);
                }}
                className={`min-h-[56px] flex flex-col items-center justify-center gap-0.5 transition-colors whitespace-nowrap ${
                  active ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-semibold">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Hub Quick Store Modal (when opened directly from a game card) */}
      {inGameStoreFor && (
        <InGameStoreModal
          gameId={inGameStoreFor}
          save={save}
          isOnline={isOnline}
          isPiUser={isVerifiedPiUser}
          onClose={() => setInGameStoreFor(null)}
          onBuyWithCoins={handleBuyArcadeItemWithCoins}
          onEquipItem={handleEquipArcadeItem}
          onBuyWithPi={async (item) => {
            await handlePurchaseWithPi({
              amount: item.piTestnetPrice,
              memo: `Pi Arcade: ${item.name}`,
              gameId: item.gameId,
              itemId: item.id,
              arcadeItem: item,
            });
          }}
        />
      )}

      {toast && (
        <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 w-max max-w-[92vw] -translate-x-1/2 rounded-xl border border-cyan-400/40 bg-[#140B29] px-4 py-2 text-center text-xs font-semibold leading-snug text-cyan-200 shadow-xl break-words">
          {toast}
        </div>
      )}
    </div>
  );
}
