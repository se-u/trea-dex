import React from "react";

interface PageContainerProps {
  children: React.ReactNode;
  className?: string;
}

export function PageContainer({ children, className = "" }: PageContainerProps) {
  return (
    <div className="relative min-h-full w-full overflow-x-clip">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[440px] select-none overflow-hidden"
        style={{
          maskImage: "linear-gradient(to bottom, rgba(0,0,0,1) 35%, rgba(0,0,0,0) 100%)",
          WebkitMaskImage: "linear-gradient(to bottom, rgba(0,0,0,1) 35%, rgba(0,0,0,0) 100%)",
        }}
      >
        {/* Subtle neutral ambient mesh (cool slate -> soft white) */}
        <div
          className="absolute -top-32 right-[-10%] h-[380px] w-[62%] rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(226, 232, 240, 0.055) 0%, rgba(148, 163, 184, 0.025) 50%, transparent 80%)",
          }}
        />
        <div
          className="absolute -top-24 left-[-8%] h-[300px] w-[45%] rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(203, 213, 225, 0.045) 0%, transparent 75%)",
          }}
        />

        {/* Subtle Monochrome Silk Waves */}
        <svg
          viewBox="0 0 1440 420"
          preserveAspectRatio="none"
          className="h-full w-full"
          fill="none"
        >
          <defs>
            <linearGradient id="silkWaveFill1" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#e2e8f0" stopOpacity="0.045" />
              <stop offset="55%" stopColor="#94a3b8" stopOpacity="0.02" />
              <stop offset="100%" stopColor="#94a3b8" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="silkWaveFill2" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#f8fafc" stopOpacity="0.035" />
              <stop offset="60%" stopColor="#64748b" stopOpacity="0.015" />
              <stop offset="100%" stopColor="#64748b" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="silkWaveStroke" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#cbd5e1" stopOpacity="0.08" />
              <stop offset="50%" stopColor="#f8fafc" stopOpacity="0.11" />
              <stop offset="100%" stopColor="#94a3b8" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          <path
            d="M-40 190 C 260 95, 520 275, 860 155 C 1120 65, 1300 135, 1480 85 L 1480 0 L -40 0 Z"
            fill="url(#silkWaveFill1)"
          />
          <path
            d="M-40 245 C 310 150, 580 325, 920 205 C 1180 115, 1340 195, 1480 140 L 1480 0 L -40 0 Z"
            fill="url(#silkWaveFill2)"
          />

          <path
            d="M-40 190 C 260 95, 520 275, 860 155 C 1120 65, 1300 135, 1480 85"
            stroke="url(#silkWaveStroke)"
            strokeWidth="1.25"
          />
          <path
            d="M-40 245 C 310 150, 580 325, 920 205 C 1180 115, 1340 195, 1480 140"
            stroke="url(#silkWaveStroke)"
            strokeWidth="1"
            strokeOpacity="0.65"
          />
          <path
            d="M-40 305 C 280 230, 620 365, 970 255 C 1220 175, 1360 235, 1480 195"
            stroke="url(#silkWaveStroke)"
            strokeWidth="0.75"
            strokeOpacity="0.4"
          />
        </svg>
      </div>

      <div
        className={`relative z-10 mx-auto flex w-full max-w-360 flex-col gap-5 px-4 py-6 text-ink sm:px-6 lg:px-8 ${className}`}
      >
        {children}
      </div>
    </div>
  );
}
