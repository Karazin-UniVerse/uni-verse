'use client';

import React, { useSyncExternalStore } from 'react';
import {
  Sun,
  Moon,
  Zap,
  GraduationCap,
  Orbit,
  Crown,
  FileText, 
  Sunset,
  TreePalm,
  ChevronDown,
} from 'lucide-react';
import clsx from 'clsx';
import { Dropdown, DropdownOption, type PopoverPlacement } from '@una';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import type { TranslationKey } from '@uni-hub/i18n/translations';
import { APP_THEMES, type AppTheme } from '@core/constants/themes';
import { useTheme } from './ThemeContext';
import styles from './ThemeSwitcher.module.scss';

const THEME_ICONS: Record<AppTheme, React.ReactNode> = {
  light: <Sun size={18} />,
  dark: <Moon size={18} />,
  cyberpunk: <Zap size={18} />,
  karazinClassic: <GraduationCap size={18} />,
  universeSpace: <Orbit size={18} />,
  karazinGold: <Crown size={18} />,
  crimsonSky: <Sunset size={18} />,
  notionDark: <FileText size={18} />,
  viceCityDark: <TreePalm size={18} />,
};

const subscribe = (): (() => void) => () => {};
const getClientSnapshot = (): boolean => true;
const getServerSnapshot = (): boolean => false;

const THEME_KEYS: Record<AppTheme, TranslationKey> = {
  light: 'theme.light',
  dark: 'theme.dark',
  cyberpunk: 'theme.cyberpunk',
  karazinClassic: 'theme.karazinClassic',
  universeSpace: 'theme.universeSpace',
  karazinGold: 'theme.karazinGold',
  crimsonSky: 'theme.crimsonSky',
  notionDark: 'theme.notionDark',
  viceCityDark: 'theme.viceCityDark',
};

const THEME_TOOLTIP_KEYS: Partial<Record<AppTheme, TranslationKey>> = {
  viceCityDark: 'theme.viceCityDarkTooltip',
};

type ThemeSwitcherProps = {
  compact?: boolean;
  showLabel?: boolean;
  isFullWidth?: boolean;
  placement?: PopoverPlacement;
  className?: string;
  panelClassName?: string;
};

export const ThemeSwitcher: React.FC<Readonly<ThemeSwitcherProps>> = ({
  className,
  panelClassName,
  compact = false,
  showLabel = true,
  isFullWidth = false,
  placement = 'bottom-end',
}) => {
  const { theme, setTheme } = useTheme();
  const { formatMessage } = useLanguage();
  const mounted = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  const currentThemeLabel = formatMessage(THEME_KEYS[theme]);

  if (compact) {
    return (
      <Dropdown
        isPadded
        isFullWidth={isFullWidth}
        panelClassName={panelClassName}
        placement={placement}
        renderTrigger={(triggerProps, isOpen) => (
          <button
            {...triggerProps}
            type="button"
            className={clsx(styles.compactBtn, isFullWidth && styles.fullWidthBtn, className)}
            aria-label={
              mounted
                ? `${formatMessage('theme.select')}: ${currentThemeLabel}`
                : formatMessage('theme.select')
            }
            title={mounted ? currentThemeLabel : undefined}
          >
            <span
              className={styles.iconSlot}
              style={{ visibility: mounted ? 'visible' : 'hidden' }}
              aria-hidden
            >
              {THEME_ICONS[theme]}
            </span>
            {showLabel && (
              <>
                <span
                  className={styles.compactLabel}
                  data-theme-label
                  style={{ visibility: mounted ? 'visible' : 'hidden' }}
                >
                  {currentThemeLabel}
                </span>
                <ChevronDown
                  size={14}
                  className={clsx(styles.chevron, isOpen && styles.chevronOpen)}
                  data-theme-chevron
                  aria-hidden
                />
              </>
            )}
          </button>
        )}
      >
        {(close) => (
          <div className={styles.menuScroll}>
            {APP_THEMES.map((themeOption) => {
              const tooltipKey = THEME_TOOLTIP_KEYS[themeOption];

              return (
                <DropdownOption
                  key={themeOption}
                  icon={THEME_ICONS[themeOption]}
                  isSelected={theme === themeOption}
                  tooltip={tooltipKey ? formatMessage(tooltipKey) : undefined}
                  onSelect={() => {
                    setTheme(themeOption);
                    close();
                  }}
                >
                  {formatMessage(THEME_KEYS[themeOption])}
                </DropdownOption>
              );
            })}
          </div>
        )}
      </Dropdown>
    );
  }

  return (
    <fieldset
      className={clsx(styles.switcher, className)}
      aria-label={formatMessage('theme.select')}
    >
      {APP_THEMES.map((themeOption) => {
        const isSelectedTheme = theme === themeOption;
        const optionLabel = formatMessage(THEME_KEYS[themeOption]);

        return (
          <button
            key={themeOption}
            type="button"
            className={clsx(styles.option, isSelectedTheme && styles.active)}
            onClick={() => setTheme(themeOption)}
            aria-pressed={isSelectedTheme}
            // intentional: suppressHydrationWarning – isSelectedTheme (aria-pressed) derived from client-side theme state
            suppressHydrationWarning
          >
            {THEME_ICONS[themeOption]}
            <span>{optionLabel}</span>
          </button>
        );
      })}
    </fieldset>
  );
};
