// Automatisch kopiert aus Designregeln/kit (Version 1.3.1) – nicht hier bearbeiten
// Museion – Öffentliche Exporte (React-Bausteine + Farb-Engine + Darstellung)

export {
  ACCENT_SWATCH_IDS,
  ACCENT_SWATCHES,
  THEME_IDS,
  THEME_PRESETS,
  accentSeed,
  contrastRatio,
  derivePalette,
  fitContrast,
  inkOn,
  isAccentChoice,
  isHexColor,
  isThemeId,
  mix,
  resolveScheme,
  type AccentChoice,
  type AccentSwatchId,
  type ColorScheme,
  type ColorToken,
  type Hex,
  type Palette,
  type ThemeId,
  type ThemePreset,
  type ThemeSeed,
} from '../theme/palette.ts';

export {
  APPEARANCE_LABELS,
  FONT_STACKS,
  applyAppearance,
  defaultAppearance,
  loadAppearance,
  prefersDark,
  sanitizeAppearance,
  saveAppearance,
  systemDarkQuery,
  watchSystemScheme,
  type Appearance,
  type ApplyOptions,
  type Corners,
  type Density,
  type FontId,
  type SchemeSetting,
  type TextSize,
} from '../theme/appearance.ts';

export { Icon, type IconName, type IconProps } from './Icon.tsx';
export { ICON_NAMES } from './iconPaths.ts';

export {
  back,
  canGoBack,
  linkProps,
  match,
  navigate,
  usePath,
  useRoute,
  type LinkProps,
  type NavigateOptions,
  type RouteState,
} from './router.ts';

export {
  AppShell,
  type AppShellProps,
  type BrandConfig,
  type DesktopNavMode,
  type NavItem,
  type SidebarGroup,
} from './AppShell.tsx';

export { Page, type PageProps, type PageWidth } from './Page.tsx';
export { PageHeader, type PageHeaderProps } from './PageHeader.tsx';

export {
  Button,
  IconButton,
  type ButtonProps,
  type ButtonSize,
  type ButtonVariant,
  type IconButtonProps,
} from './Button.tsx';

export { Seg, type SegOption, type SegProps } from './Seg.tsx';
export { Switch, type SwitchProps } from './Switch.tsx';
export { Dialog, type DialogProps } from './Dialog.tsx';

export {
  Menu,
  type MenuActionItem,
  type MenuEntry,
  type MenuHeading,
  type MenuProps,
  type MenuSeparator,
  type MenuTriggerProps,
} from './Menu.tsx';

export {
  clearToasts,
  dismissToast,
  toast,
  useToasts,
  type ToastAction,
  type ToastItem,
  type ToastOptions,
  type ToastTone,
} from './toast.ts';
export { ToastRegion } from './ToastRegion.tsx';

export {
  EmptyState,
  PageLoading,
  Spinner,
  type EmptyStateProps,
  type PageLoadingProps,
  type SpinnerProps,
} from './EmptyState.tsx';

export {
  SettingRow,
  SettingsGroup,
  SettingsLayout,
  SettingsPage,
  type SettingRowProps,
  type SettingsGroupProps,
  type SettingsLayoutProps,
  type SettingsPageProps,
  type SettingsSection,
} from './Settings.tsx';

export {
  createAppearanceStore,
  type AppearanceStore,
  type AppearanceStoreOptions,
} from './appearanceStore.ts';

export {
  AppearanceSettings,
  type AppearanceSettingsProps,
} from './AppearanceSettings.tsx';

export {
  COMPACT_QUERY,
  DESKTOP_UI_QUERY,
  TOUCH_UI_QUERY,
  isTouchUi,
  useMediaQuery,
  useTouchUi,
} from './layout.ts';

export {
  QuickAccess,
  StatLine,
  type QuickAccessProps,
  type QuickItem,
  type StatLineItem,
} from './QuickAccess.tsx';
