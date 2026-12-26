/**
 * Design tokens for UNFOLD.
 * Visual identity: Obsidian black (#101114), Soft white (#F5F5F0),
 * Signature mint (#B7FFEB), Graphite (#35363A).
 */

export const PALETTE = {
  obsidianBlack: '#101114',
  obsidianElevated: '#181A1F',
  obsidianSurface: '#1F2127',
  softWhite: '#F5F5F0',
  softWhiteSurface: '#FFFFFF',
  softWhiteMuted: '#EAEAE3',
  signatureMint: '#B7FFEB',
  signatureMintDeep: '#0D6E59',
  signatureMintTintDark: 'rgba(183, 255, 235, 0.14)',
  signatureMintTintLight: 'rgba(13, 110, 89, 0.10)',
  graphite: '#35363A',
  graphiteMuted: '#585A60',
  borderLight: '#DFDFD7',
  borderDark: '#2A2C32',
  borderHighContrastLight: '#101114',
  borderHighContrastDark: '#F5F5F0',
  textMutedLight: '#585A60',
  textMutedDark: '#A1A4AE',
  dangerLight: '#B42318',
  dangerDark: '#F97066',
  warningLight: '#9A6700',
  warningDark: '#FDB022',
  successLight: '#067647',
  successDark: '#47CD89',
  sepiaBg: '#F4ECD8',
  sepiaText: '#3B2E1E',
  sepiaMuted: '#735F46',
} as const;

export const SPACING = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const RADIUS = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export const TOUCH_TARGET = {
  min: 48,
  compact: 44,
} as const;

export const TYPOGRAPHY = {
  display: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700' as const,
    letterSpacing: -0.6,
  },
  h1: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '600' as const,
    letterSpacing: -0.4,
  },
  h2: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '600' as const,
    letterSpacing: -0.2,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400' as const,
    letterSpacing: 0,
  },
  bodyStrong: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600' as const,
    letterSpacing: 0,
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400' as const,
    letterSpacing: 0.1,
  },
  mono: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500' as const,
    letterSpacing: 0,
  },
  micro: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600' as const,
    letterSpacing: 0.6,
  },
} as const;
