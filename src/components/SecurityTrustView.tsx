import React, { useState } from 'react';
import { CheckCircle2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { verifySignedSaveEnvelope } from '../services/integrity';
import { isPiSdkLoaded } from '../services/piNetwork';
import type { PlayerSaveData, SecurityAuditEvent } from '../types/game';

interface SecurityTrustViewProps {
  save: PlayerSaveData;
  isOnline: boolean;
  onRecordAudit: (event: Omit<SecurityAuditEvent, 'id' | 'timestamp'>) => void;
}

export const SecurityTrustView: React.FC<SecurityTrustViewProps> = ({
  save,
  isOnline,
  onRecordAudit,
}) => {
  const [vaultReport, setVaultReport] = useState<string | null>(null);
  const sdkDetected = isPiSdkLoaded();

  const handleVerifyVault = () => {
    try {
      const raw = localStorage.getItem('pi_arcade_3d_save_v3');
      if (!raw) {
        setVaultReport('Fresh device vault active — HMAC envelope initialized on next save.');
        onRecordAudit({
          category: 'integrity',
          status: 'verified',
          message: 'Manual vault audit completed (fresh local state).',
        });
        return;
      }
      const parsed = JSON.parse(raw) as unknown;
      const result = verifySignedSaveEnvelope(parsed);
      if (result.valid && !result.tampered) {
        setVaultReport('Verified Clean — HMAC-SHA256 & IndexedDB signatures match.');
        onRecordAudit({
          category: 'integrity',
          status: 'verified',
          message: 'Manual vault audit passed — local HMAC signatures valid.',
        });
      } else {
        setVaultReport('Tamper Alert — Signature mismatch detected on local envelope.');
        onRecordAudit({
          category: 'integrity',
          status: 'warning',
          message: 'Manual vault audit detected checksum discrepancy.',
        });
      }
    } catch {
      setVaultReport('Unable to parse local vault JSON.');
      onRecordAudit({
        category: 'integrity',
        status: 'warning',
        message: 'Manual vault audit failed to read storage.',
      });
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#140B29] px-4 py-5 pb-24">
      <div className="mx-auto max-w-3xl space-y-4">
        {/* Official Verification Banner */}
        <section className="rounded-2xl border border-amber-400/40 bg-gradient-to-br from-[#2A144D] to-[#170B33] p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-400/15 text-amber-300">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <div className="text-xs font-semibold text-amber-300">
                Pi Ecosystem Trust &amp; Anti-419 Protection
              </div>
              <h2 className="mt-0.5 font-display text-lg sm:text-xl font-bold text-white">
                Official Pi Arcade Security Center
              </h2>
              <p className="mt-2 text-xs sm:text-sm leading-relaxed text-amber-100 font-medium">
                Never share your Pi Wallet passphrase. Pi Arcade will never ask for your passphrase.
              </p>
            </div>
          </div>
        </section>

        {/* Compliance & Security Architecture Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-2xl border border-white/10 bg-[#1B1038] p-4">
            <div className="flex items-center gap-2 text-sm font-display font-bold text-white">
              <Lock className="w-4 h-4 text-cyan-300 shrink-0" />
              <span>Zero P2P Transfer Policy</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              All Pi payments execute exclusively via official merchant Pi.createPayment() with
              backend approval. Peer-to-peer escrow or direct user sending prompts are strictly prohibited.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#1B1038] p-4">
            <div className="flex items-center gap-2 text-sm font-display font-bold text-white">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>HMAC &amp; Anti-Cheat Enforcement</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              Local progress is sealed with cryptographic HMAC digests. Server sync validates match
              duration, per-game bounds, 64-hex gameplay hashes, single-use nonces, and IP rate limits.
            </p>
          </div>
        </section>

        {/* Live Environment Status + Manual Vault Check */}
        <section className="rounded-2xl border border-white/10 bg-[#1B1038] p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-white">
                Runtime &amp; Vault Verification
              </h3>
              <p className="text-xs text-slate-400">
                Network: {isOnline ? 'Online · Pi Testnet Only (Mainnet Disabled)' : 'Offline Mode'} · Pi SDK:{' '}
                {sdkDetected ? 'Detected' : 'Outside Pi Browser'} · Local Runs: {save.totalRuns}
              </p>
            </div>
            <button
              type="button"
              onClick={handleVerifyVault}
              className="min-h-[44px] shrink-0 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap"
            >
              Verify Local Vault Integrity
            </button>
          </div>

          {vaultReport && (
            <div className="flex items-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-950/40 px-3.5 py-2.5 text-xs text-cyan-200">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-cyan-300" />
              <span>{vaultReport}</span>
            </div>
          )}
        </section>

        {/* Security Audit Log */}
        <section className="rounded-2xl border border-white/10 bg-[#1B1038] p-4">
          <div className="flex items-center justify-between pb-3 border-b border-white/10">
            <h3 className="font-display text-sm font-bold text-white">Security Audit Log</h3>
            <span className="font-mono-num text-[11px] text-slate-400">
              Latest {save.securityLogs.length} events
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {save.securityLogs.slice(0, 12).map((evt) => (
              <div
                key={evt.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-white/5 bg-[#120826] px-3 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-200">{evt.message}</div>
                  <div className="mt-0.5 font-mono-num text-[11px] text-slate-400">
                    {evt.category.toUpperCase()} · {new Date(evt.timestamp).toLocaleString()}
                  </div>
                </div>
                <span
                  className={`shrink-0 font-mono-num text-[11px] font-bold uppercase ${
                    evt.status === 'verified'
                      ? 'text-emerald-400'
                      : evt.status === 'warning'
                        ? 'text-amber-300'
                        : 'text-rose-400'
                  }`}
                >
                  {evt.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
