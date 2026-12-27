/** Shared design tokens: white / black / sky-blue, glass depth (matches landing + app theme). */
export const colors = {
  white: "#ffffff", black: "#000000", sky: "#38bdf8", skyDeep: "#0284c7",
} as const;
export const radii = { sm: 12, md: 16, lg: 20, xl: 24, xxl: 28 } as const;
export type ThemeMode = "day" | "night";
export const themeSurfaces: Record<ThemeMode, { menu: string; text: string; accent: string }> = {
  day: { menu: "rgba(255,255,255,0.82)", text: colors.black, accent: colors.skyDeep },
  night: { menu: "rgba(0,0,0,0.82)", text: colors.white, accent: colors.sky },
};
