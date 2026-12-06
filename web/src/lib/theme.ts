export function getCssToken(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

export function getChartThemeTokens() {
  return {
    bgBase: getCssToken("--bg-base", "#0b1416"),
    bgSurface: getCssToken("--bg-surface", "#0f1a1c"),
    bgElevated: getCssToken("--bg-elevated", "#121d20"),
    bgHover: getCssToken("--bg-hover", "#162629"),
    borderSubtle: getCssToken("--border-subtle", "#1e2f33"),
    borderHandle: getCssToken("--border-handle", "#334f55"),
    textPrimary: getCssToken("--text-primary", "#e6f1f2"),
    textMuted: getCssToken("--text-muted", "#7d9296"),
    colorLong: getCssToken("--color-long", "#50d2c1"),
    colorShort: getCssToken("--color-short", "#ed7088"),
    colorWarning: getCssToken("--color-warning", "#f59e0b"),
  };
}
