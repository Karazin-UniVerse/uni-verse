import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider, useTheme } from './ThemeContext';
import { THEME_COLOR_SCHEME } from '@core/constants/themes';
import { STORAGE_KEYS } from '@core/constants/storage';
import { safeLocalStorage } from '@core/utils/storage';

const ThemeConsumer = () => {
  const { theme, setTheme } = useTheme();

  return (
    <div>
      <span data-testid="theme-value">{theme}</span>
      <button type="button" onClick={() => setTheme('cyberpunk')}>
        Set Cyberpunk
      </button>
      <button type="button" onClick={() => setTheme('light')}>
        Set Light
      </button>
      <button type="button" onClick={() => setTheme('karazinClassic')}>
        Set Karazin Classic
      </button>
      <button type="button" onClick={() => setTheme('crimsonSky')}>
        Set Crimson Sky
      </button>
      <button type="button" onClick={() => setTheme('notionDark')}>
        Set Notion Dark
      </button>
    </div>
  );
};

const mockMatchMedia = (matches: boolean): void => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    onchange: null,
    dispatchEvent: vi.fn(),
  }));
};

describe('ThemeContext', () => {
  beforeEach(() => {
    // Light system theme, so the default is karazinClassic
    mockMatchMedia(false);
  });

  afterEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.colorScheme;
    vi.restoreAllMocks();
  });

  it('should throw error when useTheme is called outside ThemeProvider', () => {
    const Consumer = () => {
      useTheme();

      return null;
    };

    expect(() => render(<Consumer />)).toThrow('useTheme must be used within ThemeProvider');
  });

  it("should provide default theme 'karazinClassic' and apply default dataset attributes", () => {
    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('theme-value')).toHaveTextContent('karazinClassic');
    expect(document.documentElement.dataset.colorScheme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('karazinClassic');
  });

  it('should use karazinGold when system prefers dark and nothing is stored', () => {
    mockMatchMedia(true);

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('theme-value')).toHaveTextContent('karazinGold');
  });

  it('should not crash and use karazinClassic when matchMedia is unavailable', () => {
    // @ts-expect-error simulating an environment without matchMedia
    window.matchMedia = undefined;

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('theme-value')).toHaveTextContent('karazinClassic');
  });

  it('should load initial theme from localStorage if valid theme stored', () => {
    window.localStorage.setItem(STORAGE_KEYS.THEME, 'dark');

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('theme-value')).toHaveTextContent('dark');
    expect(document.documentElement.dataset.colorScheme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('should load and apply the crimsonSky theme with light color scheme', async () => {
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Set Crimson Sky' }));

    expect(screen.getByTestId('theme-value')).toHaveTextContent('crimsonSky');
    expect(window.localStorage.getItem(STORAGE_KEYS.THEME)).toBe('crimsonSky');
    expect(document.documentElement.dataset.theme).toBe('crimsonSky');
    expect(document.documentElement.dataset.colorScheme).toBe('light');
  });

  it('should load and apply the notionDark theme with dark color scheme', async () => {
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Set Notion Dark' }));

    expect(screen.getByTestId('theme-value')).toHaveTextContent('notionDark');
    expect(window.localStorage.getItem(STORAGE_KEYS.THEME)).toBe('notionDark');
    expect(document.documentElement.dataset.theme).toBe('notionDark');
    expect(document.documentElement.dataset.colorScheme).toBe('dark');
  });

  it("should fallback to 'karazinClassic' if stored theme is invalid", () => {
    window.localStorage.setItem(STORAGE_KEYS.THEME, 'nonexistent-theme');

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('theme-value')).toHaveTextContent('karazinClassic');
    expect(document.documentElement.dataset.colorScheme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('karazinClassic');
  });

  it('should change theme via setTheme, updating state, localStorage, and document.documentElement dataset', async () => {
    const user = userEvent.setup();
    const themeChangeListener = vi.fn();

    window.addEventListener('theme-change', themeChangeListener);

    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Set Cyberpunk' }));

    expect(screen.getByTestId('theme-value')).toHaveTextContent('cyberpunk');
    expect(window.localStorage.getItem(STORAGE_KEYS.THEME)).toBe('cyberpunk');
    expect(document.documentElement.dataset.theme).toBe('cyberpunk');
    expect(document.documentElement.dataset.colorScheme).toBe('dark');
    expect(themeChangeListener).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Set Light' }));

    expect(screen.getByTestId('theme-value')).toHaveTextContent('light');
    expect(window.localStorage.getItem(STORAGE_KEYS.THEME)).toBe('light');
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.documentElement.dataset.colorScheme).toBe('light');
    expect(themeChangeListener).toHaveBeenCalledTimes(2);

    window.removeEventListener('theme-change', themeChangeListener);
  });

  it("should synchronize theme across windows/tabs on 'storage' and 'theme-change' events", () => {
    render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('theme-value')).toHaveTextContent('karazinClassic');

    act(() => {
      window.localStorage.setItem(STORAGE_KEYS.THEME, 'universeSpace');
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: STORAGE_KEYS.THEME,
          newValue: 'universeSpace',
        }),
      );
    });

    expect(screen.getByTestId('theme-value')).toHaveTextContent('universeSpace');
    expect(document.documentElement.dataset.theme).toBe('universeSpace');
    expect(document.documentElement.dataset.colorScheme).toBe('dark');

    act(() => {
      window.localStorage.setItem(STORAGE_KEYS.THEME, 'karazinClassic');
      window.dispatchEvent(new Event('theme-change'));
    });

    expect(screen.getByTestId('theme-value')).toHaveTextContent('karazinClassic');
    expect(document.documentElement.dataset.theme).toBe('karazinClassic');
    expect(document.documentElement.dataset.colorScheme).toBe('light');

    act(() => {
      window.localStorage.removeItem(STORAGE_KEYS.THEME);
      window.dispatchEvent(new Event('theme-change'));
    });

    expect(screen.getByTestId('theme-value')).toHaveTextContent('karazinClassic');
    expect(document.documentElement.dataset.theme).toBe('karazinClassic');
    expect(document.documentElement.dataset.colorScheme).toBe('light');
  });

  it('should unsubscribe from storage and theme-change events on unmount', () => {
    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(
      <ThemeProvider>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    unmount();

    expect(removeEventListenerSpy).toHaveBeenCalledWith('storage', expect.any(Function));
    expect(removeEventListenerSpy).toHaveBeenCalledWith('theme-change', expect.any(Function));
  });
});
it('should follow OS preference changes only while no theme is saved', () => {
  let prefersDark = false;
  let mediaListener: (() => void) | undefined;

  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    get matches() {
      return prefersDark;
    },
    media: query,
    addEventListener: vi.fn((_event: string, listener: () => void) => {
      mediaListener = listener;
    }),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    onchange: null,
    dispatchEvent: vi.fn(),
  }));

  render(
    <ThemeProvider>
      <ThemeConsumer />
    </ThemeProvider>,
  );

  expect(screen.getByTestId('theme-value')).toHaveTextContent('karazinClassic');

  // OS switches to dark with no saved theme: the app follows it
  act(() => {
    prefersDark = true;
    mediaListener?.();
  });

  expect(screen.getByTestId('theme-value')).toHaveTextContent('karazinGold');
  expect(document.documentElement.dataset.theme).toBe('karazinGold');
  expect(document.documentElement.dataset.colorScheme).toBe(THEME_COLOR_SCHEME.karazinGold);

  // The user saves a valid theme: it must win over later OS changes
  act(() => {
    window.localStorage.setItem(STORAGE_KEYS.THEME, 'karazinClassic');
    window.dispatchEvent(new Event('theme-change'));
  });

  expect(screen.getByTestId('theme-value')).toHaveTextContent('karazinClassic');

  act(() => {
    prefersDark = true;
    mediaListener?.();
  });

  expect(screen.getByTestId('theme-value')).toHaveTextContent('karazinClassic');
});

it('should keep a selected theme in memory when storage write fails', async () => {
  const localStorageSpy = vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('Quota exceeded', 'QuotaExceededError');
  });
  const user = userEvent.setup();

  render(
    <ThemeProvider>
      <ThemeConsumer />
    </ThemeProvider>,
  );

  await user.click(screen.getByRole('button', { name: 'Set Cyberpunk' }));

  expect(screen.getByTestId('theme-value')).toHaveTextContent('cyberpunk');
  localStorageSpy.mockRestore();
});

it('should accept an external theme update after an earlier write failed', async () => {
  const localStorageSpy = vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('Quota exceeded', 'QuotaExceededError');
  });
  const user = userEvent.setup();

  render(
    <ThemeProvider>
      <ThemeConsumer />
    </ThemeProvider>,
  );

  await user.click(screen.getByRole('button', { name: 'Set Cyberpunk' }));
  localStorageSpy.mockRestore();
  window.localStorage.setItem(STORAGE_KEYS.THEME, 'light');

  act(() => {
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: STORAGE_KEYS.THEME,
        newValue: 'light',
      }),
    );
  });

  expect(screen.getByTestId('theme-value')).toHaveTextContent('light');
});

it('should keep the unsaved theme when storage is readable but writes fail', async () => {
  window.localStorage.setItem(STORAGE_KEYS.THEME, 'light');
  vi.spyOn(safeLocalStorage, 'setItem').mockReturnValue(false);
  const user = userEvent.setup();

  render(
    <ThemeProvider>
      <ThemeConsumer />
    </ThemeProvider>,
  );

  await user.click(screen.getByRole('button', { name: 'Set Cyberpunk' }));

  expect(screen.getByTestId('theme-value')).toHaveTextContent('cyberpunk');
});

it('should clear the unsaved theme when another tab clears localStorage', async () => {
  vi.spyOn(safeLocalStorage, 'setItem').mockReturnValue(false);
  const user = userEvent.setup();

  render(
    <ThemeProvider>
      <ThemeConsumer />
    </ThemeProvider>,
  );

  await user.click(screen.getByRole('button', { name: 'Set Cyberpunk' }));
  window.localStorage.clear();

  act(() => {
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: null,
        newValue: null,
      }),
    );
  });

  expect(window.localStorage.getItem(STORAGE_KEYS.THEME)).toBeNull();
  expect(screen.getByTestId('theme-value')).not.toHaveTextContent('cyberpunk');
});
