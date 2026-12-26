import {PALETTE} from './tokens';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface AppTheme {
  isDark: boolean;
  highContrast: boolean;
  colors: {
    background: string;
    surface: string;
    surfaceElevated: string;
    text: string;
    textSecondary: string;
    border: string;
    accent: string;
    accentOnAccent: string;
    accentTint: string;
    accentText: string;
    graphite: string;
    danger: string;
    warning: string;
    success: string;
    tabBarBg: string;
    tabBarActive: string;
    tabBarInactive: string;
  };
}

export function createAppTheme(
  isDark: boolean,
  highContrast = false,
): AppTheme {
  if (isDark) {
    return {
      isDark: true,
      highContrast,
      colors: {
        background: PALETTE.obsidianBlack,
        surface: PALETTE.obsidianElevated,
        surfaceElevated: PALETTE.obsidianSurface,
        text: highContrast ? '#FFFFFF' : PALETTE.softWhite,
        textSecondary: highContrast ? '#E0E2E8' : PALETTE.textMutedDark,
        border: highContrast ? PALETTE.borderHighContrastDark : PALETTE.borderDark,
        accent: PALETTE.signatureMint,
        accentOnAccent: PALETTE.obsidianBlack,
        accentTint: PALETTE.signatureMintTintDark,
        accentText: PALETTE.signatureMint,
        graphite: PALETTE.graphite,
        danger: PALETTE.dangerDark,
        warning: PALETTE.warningDark,
        success: PALETTE.successDark,
        tabBarBg: PALETTE.obsidianBlack,
        tabBarActive: PALETTE.signatureMint,
        tabBarInactive: highContrast ? '#D4D6DC' : PALETTE.textMutedDark,
      },
    };
  }

  return {
    isDark: false,
    highContrast,
    colors: {
      background: PALETTE.softWhite,
      surface: PALETTE.softWhiteSurface,
      surfaceElevated: PALETTE.softWhiteMuted,
      text: highContrast ? '#000000' : PALETTE.obsidianBlack,
      textSecondary: highContrast ? '#1D1E22' : PALETTE.textMutedLight,
      border: highContrast ? PALETTE.borderHighContrastLight : PALETTE.borderLight,
      accent: PALETTE.obsidianBlack,
      accentOnAccent: PALETTE.signatureMint,
      accentTint: PALETTE.signatureMintTintLight,
      accentText: PALETTE.signatureMintDeep,
      graphite: PALETTE.graphite,
      danger: PALETTE.dangerLight,
      warning: PALETTE.warningLight,
      success: PALETTE.successLight,
      tabBarBg: PALETTE.softWhite,
      tabBarActive: PALETTE.obsidianBlack,
      tabBarInactive: highContrast ? '#2A2C32' : PALETTE.textMutedLight,
    },
  };
}
