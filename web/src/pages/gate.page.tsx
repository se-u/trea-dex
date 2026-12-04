import React, { useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { BaseWalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { MetalFx } from "metal-fx";

const WALLET_BUTTON_LABELS = {
  "change-wallet": "Change wallet",
  connecting: "Connecting ...",
  "copy-address": "Copy address",
  copied: "Copied",
  disconnect: "Disconnect",
  "has-wallet": "Connect",
  "no-wallet": "Connect Wallet",
} as const;
import { DistortionWave, DistortionWaveHandle } from "distortion-waves";
import { CloseIcon, GoogleIcon, LogOutIcon, MailIcon, TextWithArrows, TokenBadge } from "../components/ui/Icons";
import { HeroCursorRipple } from "../components/gate/HeroCursorRipple";
import type { PollarAuthContextValue } from "../components/layout/PollarAuthBridge";

interface HeroGateViewProps {
  pollarAuth: PollarAuthContextValue;
}

const DEMO_SCENARIOS = [
  {
    prompt: "swap 5 SOL to dUSDC and short BTC 2x with $25",
    reply:
      "Both orders are ready. Your SOL swap executes via Raydium, and the 2x BTC short opens on Pacifica with a $25 margin cap.",
    actions: [
      {
        symbol: "sol",
        title: "Swap SOL -> dUSDC",
        meta: "5 SOL · Raydium",
      },
      {
        symbol: "btc",
        title: "Short BTC 2x",
        meta: "$25 margin · Pacifica",
      },
    ],
  },
  {
    prompt: "swap $50 SOL to dRAY and long SOL 2x with $15",
    reply:
      "Prepared both orders safely. Your $50 SOL swap executes via Raydium, while the 2x SOL long opens on Pacifica with $15.",
    actions: [
      {
        symbol: "dray",
        title: "Swap SOL -> dRAY",
        meta: "$50 value · Raydium",
      },
      {
        symbol: "sol",
        title: "Long SOL 2x",
        meta: "$15 margin · Pacifica",
      },
    ],
  },
] as const;

const ROTATING_ACTIONS = [
  { word: "trade", tone: "teal" },
  { word: "swap", tone: "sky" },
  { word: "long", tone: "emerald" },
  { word: "buy", tone: "amber" },
  { word: "short", tone: "coral" },
  { word: "perp", tone: "teal" },
] as const;

const ROTATING_TONE_CLASS: Record<(typeof ROTATING_ACTIONS)[number]["tone"], string> = {
  teal: "text-mint",
  sky: "text-sky-400",
  emerald: "text-emerald-400",
  amber: "text-amber-400",
  coral: "text-red",
};

export function HeroGateView({ pollarAuth }: HeroGateViewProps) {
  const { connecting, disconnect } = useWallet();
  const waveRef = useRef<DistortionWaveHandle>(null);
  const gateContainerRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [introWaveDone, setIntroWaveDone] = useState(false);
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [actionWordIdx, setActionWordIdx] = useState(0);

  useEffect(() => {
    if (!connecting) return;
    const timeout = window.setTimeout(() => {
      try {
        localStorage.removeItem("walletName");
      } catch {}
      disconnect().catch(() => {});
    }, 6000);
    return () => window.clearTimeout(timeout);
  }, [connecting, disconnect]);

  useEffect(() => {
    const rotTimer = window.setInterval(() => {
      setActionWordIdx((i) => (i + 1) % ROTATING_ACTIONS.length);
    }, 2200);
    return () => window.clearInterval(rotTimer);
  }, []);

  useEffect(() => {
    let active = true;

    const startWave = async () => {
      if (!active || !waveRef.current) return;
      await waveRef.current.prepare().catch(() => {});
      if (!active || !waveRef.current) return;
      waveRef.current.play();
    };

    const initTimer = window.setTimeout(startWave, 150);

    return () => {
      active = false;
      window.clearTimeout(initTimer);
    };
  }, []);

  const handleWaveFinish = () => {
    setIntroWaveDone(true);
  };

  const isAuthBusy =
    pollarAuth.pollarEnabled &&
    pollarAuth.authStep !== "idle" &&
    pollarAuth.authStep !== "authenticated" &&
    pollarAuth.authStep !== "error" &&
    pollarAuth.authStep !== "disabled";

  const waitingForSolanaWallet = pollarAuth.isAuthenticated && !pollarAuth.solanaAddress;
  const scenario = DEMO_SCENARIOS[scenarioIdx % DEMO_SCENARIOS.length];
  const currentAction = ROTATING_ACTIONS[actionWordIdx];

  return (
    <div ref={gateContainerRef} className="relative min-h-screen w-full overflow-x-hidden bg-surface text-ink">
      <DistortionWave
        ref={waveRef}
        type="center"
        source={cardRef}
        palette="colorful"
        reducedMotion="never"
        live="animations"
        prewarm
        waveStyle={{
          travel: 3.1,
          linger: 0.3,
          anticipation: 0.2,
          rimFade: 0.85,
          strength: 0.72,
          amplitude: 22,
          aberration: 1.4,
        }}
        onFinish={handleWaveFinish}
        className="relative min-h-screen w-full"
        overlay={
          <div className="relative z-10 mx-auto flex min-h-screen max-w-6xl items-center px-6 py-12">
            <div className="grid w-full grid-cols-1 items-center gap-10 lg:grid-cols-12">
              <div className="flex flex-col gap-6 lg:col-span-7">
                <div className="flex flex-col gap-3">
                  <h1 className="text-4xl font-bold tracking-tight text-ink sm:text-5xl">
                    Ask Treasol for any{" "}
                    <span className="inline-block align-baseline">
                      <span
                        key={currentAction.word}
                        className={`inline-block transition-all duration-300 ${ROTATING_TONE_CLASS[currentAction.tone]}`}
                      >
                        {currentAction.word}
                      </span>
                    </span>
                  </h1>
                  <p className="max-w-xl text-[15px] leading-relaxed text-muted">
                    Tell Treasol what to swap, long, or short in plain words. Automate your Solana trades with built-in budget caps you control anytime.
                  </p>
                </div>

                <div className="flex flex-col gap-3.5 rounded-2xl border border-border bg-panel/90 p-4 backdrop-blur-md">
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-border bg-card px-3.5 py-2 text-[13px] text-ink">
                      {scenario.prompt}
                    </div>
                  </div>

                  <p className="text-[13px] leading-relaxed text-muted">{scenario.reply}</p>

                  <div className="overflow-hidden rounded-xl border border-border bg-card">
                    <div className="divide-y divide-border">
                      {scenario.actions.map((act) => (
                        <div key={act.title} className="flex items-center gap-3 px-3.5 py-2.5">
                          <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-border bg-panel">
                            <TokenBadge symbol={act.symbol} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] font-medium text-ink">
                              <TextWithArrows text={act.title} />
                            </div>
                            <div className="text-[11px] text-muted">{act.meta}</div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-between border-t border-border bg-panel/70 px-3.5 py-2">
                      <span className="font-mono text-[11px] text-muted">
                        Review {scenario.actions.length} actions
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-card text-muted transition-colors hover:bg-hover hover:text-ink"
                          onClick={() => setScenarioIdx((i) => (i + 1) % DEMO_SCENARIOS.length)}
                          title="Preview another trade example"
                          aria-label="Switch trade preview"
                        >
                          <CloseIcon size={12} />
                        </button>
                        <button
                          type="button"
                          className="rounded-lg bg-mint px-3 py-1 text-[12px] font-semibold text-surface transition-opacity hover:opacity-90"
                          onClick={() => setScenarioIdx((i) => (i + 1) % DEMO_SCENARIOS.length)}
                        >
                          Confirm all
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface/80 px-3.5 py-2.5">
                    <span className="truncate text-[12px] text-muted">
                      Ask Treasol, or type a trading strategy...
                    </span>
                    <span className="shrink-0 rounded-md border border-mint/30 bg-mint/10 px-2 py-0.5 font-mono text-[11px] text-mint">
                      Approvals on
                    </span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5">
                <div
                  ref={cardRef}
                  className="flex flex-col gap-4 rounded-2xl border border-border bg-panel/95 p-6 shadow-2xl backdrop-blur-xl"
                >
                  <h2 className="text-[20px] font-semibold tracking-tight text-ink">
                    Trade Solana in Plain Words
                  </h2>
                  <p className="text-[13px] leading-relaxed text-muted">
                    Turn natural language into automated swaps and perps — simulated safely with revocable on-chain limits.
                  </p>

                  <div className="flex justify-center">
                    <MetalFx
                      preset="chromatic"
                      theme="dark"
                      strength={0.95}
                      borderRadius={9999}
                      className="inline-block w-full"
                    >
                      <BaseWalletMultiButton
                        className="!w-full !justify-center !rounded-full !bg-mint !px-5 !py-2.5 !text-[14px] !font-semibold !text-surface"
                        labels={WALLET_BUTTON_LABELS}
                      />
                    </MetalFx>
                  </div>
                  {connecting && (
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          localStorage.removeItem("walletName");
                        } catch {}
                        disconnect().catch(() => {});
                      }}
                      className="self-center cursor-pointer text-[11.5px] font-medium text-muted underline hover:text-ink"
                    >
                      Stuck connecting? Cancel &amp; reset wallet
                    </button>
                  )}

                  {waitingForSolanaWallet ? (
                    <div className="flex flex-col gap-2 rounded-xl border border-mint/30 bg-mint/10 p-3 text-[12px] text-ink">
                      <span>Signed in via Pollar. Waiting for Solana wallet address...</span>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 self-start text-[12px] font-medium text-mint hover:underline"
                        onClick={pollarAuth.logout}
                      >
                        <LogOutIcon size={13} />
                        <span>Sign out</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-3">
                        <span className="h-px flex-1 bg-border" />
                        <span className="text-[12px] text-muted">or sign in with Pollar</span>
                        <span className="h-px flex-1 bg-border" />
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <button
                          type="button"
                          className={`inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-[13px] font-medium text-ink transition-colors hover:border-mint/40 hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50 ${
                            !pollarAuth.pollarEnabled ? "opacity-70" : ""
                          }`}
                          onClick={pollarAuth.loginWithGoogle}
                          disabled={isAuthBusy}
                          title={
                            pollarAuth.pollarEnabled
                              ? "Continue with Google via Pollar"
                              : "Set VITE_POLLAR_PUBLISHABLE_KEY in web/.env to enable Google login"
                          }
                        >
                          <GoogleIcon size={16} />
                          <span>{isAuthBusy ? "Connecting..." : "Continue with Google"}</span>
                        </button>

                        <button
                          type="button"
                          className={`inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-[13px] font-medium text-ink transition-colors hover:border-mint/40 hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50 ${
                            !pollarAuth.pollarEnabled ? "opacity-70" : ""
                          }`}
                          onClick={pollarAuth.openEmailLogin}
                          disabled={isAuthBusy}
                          title={
                            pollarAuth.pollarEnabled
                              ? "Sign in with Email OTP via Pollar"
                              : "Set VITE_POLLAR_PUBLISHABLE_KEY in web/.env to enable Email login"
                          }
                        >
                          <MailIcon size={16} />
                          <span>Email Login</span>
                        </button>
                      </div>

                      {!pollarAuth.pollarEnabled && !pollarAuth.authError && (
                        <p className="text-[11px] leading-relaxed text-muted">
                          Set <code>VITE_POLLAR_PUBLISHABLE_KEY</code> in <code>web/.env</code> for Google/Email login, or use Wallet Adapter above.
                        </p>
                      )}
                    </>
                  )}

                  {pollarAuth.authError && (
                    <div
                      className="flex items-center justify-between gap-2 rounded-xl border border-red/30 bg-red/10 px-3 py-2 text-[12px] text-red"
                      role="status"
                    >
                      <span>{pollarAuth.authError}</span>
                      <button
                        type="button"
                        className="shrink-0 text-[11px] font-semibold text-ink hover:underline"
                        onClick={pollarAuth.clearError}
                        aria-label="Dismiss message"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        }
      >
        <div className="pointer-events-none fixed inset-0 overflow-hidden bg-surface">
          <img src="/hero-bg.webp" alt="" className="h-full w-full object-cover opacity-35" />
          <HeroCursorRipple
            containerRef={gateContainerRef}
            imageSrc="/hero-bg.webp"
            enabled={introWaveDone}
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-surface/50 via-transparent to-surface" />
        </div>
      </DistortionWave>
    </div>
  );
}
