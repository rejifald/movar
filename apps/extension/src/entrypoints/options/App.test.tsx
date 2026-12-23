import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fakeBrowser } from 'wxt/testing';
import { browser } from 'wxt/browser';
import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';
import { messagesEn, messagesUk } from '@movar/i18n';
import type { SettingsChange } from '../../lib/messaging';
import { updateSettings } from '../../lib/settings-bootstrap';
import { App } from './App';

const SETTINGS_KEY = 'settings';

beforeEach(() => {
  fakeBrowser.reset();
  // The I18nProvider resolves 'auto' via browser.i18n.getUILanguage(), which the
  // fake browser leaves unimplemented (it throws). App's *initial* state is the
  // defaults (uiLanguage: 'auto'), so the very first render reaches it before the
  // load effect swaps in stored settings — stub it to a deterministic value.
  vi.spyOn(browser.i18n, 'getUILanguage').mockReturnValue('en-US');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function seed(settings: Partial<MovarSettings>): Promise<void> {
  await fakeBrowser.storage.sync.set({ [SETTINGS_KEY]: { ...defaultSettings, ...settings } });
}

describe('options App', () => {
  it('mounts the visible option sections', async () => {
    await seed({});
    render(<App />);
    // Each section renders its heading; waitFor lets the async load settle.
    await waitFor(() => {
      expect(screen.getByText(messagesEn.options.priority.title)).toBeTruthy();
    });
    expect(screen.getByText(messagesEn.options.pageContent.title)).toBeTruthy();
    // The exempt-site (allowlist) editor is now part of the options page (#90).
    expect(screen.getByText(messagesEn.options.allowlist.title)).toBeTruthy();
  });

  it('mounts the exempt-site editor with its stored entries', async () => {
    await seed({ allowlist: ['example.com'] });
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(messagesEn.options.priority.title)).toBeTruthy();
    });

    // Exempt-site editor is mounted: its heading + a remove control for the
    // stored entry are both present.
    expect(screen.getByText(messagesEn.options.allowlist.title)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: messagesEn.options.allowlist.remove('example.com') }),
    ).toBeTruthy();
  });

  it('adds an exempt domain from the options form, persisting the canonical value', async () => {
    await seed({ allowlist: [] });
    render(<App />);
    const input = await screen.findByLabelText(messagesEn.options.allowlist.inputLabel);
    // A pasted URL with scheme/www/path is normalised to the bare domain both by
    // the form and again at the settings boundary — one canonical entry lands.
    await userEvent.type(input, 'https://www.Example.com/path');
    await userEvent.click(
      screen.getByRole('button', { name: messagesEn.options.allowlist.addButton }),
    );
    await waitFor(async () => {
      const stored = (await fakeBrowser.storage.sync.get(SETTINGS_KEY))[
        SETTINGS_KEY
      ] as MovarSettings;
      expect(stored.allowlist).toEqual(['example.com']);
    });
  });

  it('removes a stored exempt domain from the options form', async () => {
    await seed({ allowlist: ['example.com', 'keep.org'] });
    render(<App />);
    const removeBtn = await screen.findByRole('button', {
      name: messagesEn.options.allowlist.remove('example.com'),
    });
    await userEvent.click(removeBtn);
    await waitFor(async () => {
      const stored = (await fakeBrowser.storage.sync.get(SETTINGS_KEY))[
        SETTINGS_KEY
      ] as MovarSettings;
      expect(stored.allowlist).toEqual(['keep.org']);
    });
  });

  it('renders the loaded priority order', async () => {
    await seed({ priority: ['en', 'uk'], allowlist: ['example.com'] });
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(messagesEn.options.priority.title)).toBeTruthy();
    });

    // Priority list reflects the stored order: English first, Ukrainian second.
    const [priorityList] = screen.getAllByRole('list');
    const rowText = within(priorityList!)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(rowText[0]).toContain('English');
    expect(rowText[1]).toContain('Ukrainian');
  });

  it('renders the contentModification toggle as checked when stored on', async () => {
    await seed({ contentModification: true });
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>('switch').checked).toBe(true);
    });
  });

  it('changes the UI language from the footer picker, persisting uiLanguage', async () => {
    await seed({ uiLanguage: 'en' });
    render(<App />);
    // The footer language picker is labelled from the catalogue.
    const picker = await screen.findByRole('combobox', {
      name: messagesEn.languageSelector.label,
    });
    await userEvent.selectOptions(picker, 'uk');
    await waitFor(async () => {
      const stored = (await fakeBrowser.storage.sync.get(SETTINGS_KEY))[
        SETTINGS_KEY
      ] as MovarSettings;
      expect(stored.uiLanguage).toBe('uk');
    });
    // The page now renders in Ukrainian — the priority heading flips catalogue.
    expect(screen.getByText(messagesUk.options.priority.title)).toBeTruthy();
  });
});

async function storedSettings(): Promise<MovarSettings> {
  return (await fakeBrowser.storage.sync.get(SETTINGS_KEY))[SETTINGS_KEY] as MovarSettings;
}

/** Change one stored setting the way another device or page would. */
async function changeElsewhere(change: Partial<MovarSettings>): Promise<void> {
  const next = { ...(await storedSettings()), ...change };
  await act(async () => {
    await fakeBrowser.storage.sync.set({ [SETTINGS_KEY]: next });
  });
}

describe('settings changed elsewhere while the options page is open (#629)', () => {
  it('a toggle keeps another setting that changed since the page opened', async () => {
    await seed({ allowlist: ['keep.org'] });
    render(<App />);
    await screen.findByText('keep.org');

    await changeElsewhere({ enabled: false, priority: ['en'] });
    await userEvent.click(screen.getByRole('switch'));

    await waitFor(async () => {
      expect((await storedSettings()).contentModification).toBe(true);
    });
    expect(await storedSettings()).toMatchObject({ enabled: false, priority: ['en'] });
  });

  it('a toggle made before the first settings read changes only its own setting', async () => {
    await seed({ priority: ['en'], allowlist: ['keep.org'], uiLanguage: 'en' });
    render(<App />);
    // Synchronous on purpose: the mount read has not resolved yet.
    fireEvent.click(screen.getByRole('switch'));

    await waitFor(async () => {
      expect((await storedSettings()).contentModification).toBe(true);
    });
    expect(await storedSettings()).toMatchObject({
      priority: ['en'],
      allowlist: ['keep.org'],
      uiLanguage: 'en',
    });
    await screen.findByText('keep.org');
    expect(screen.getByRole<HTMLInputElement>('switch').checked).toBe(true);
  });

  it('adding or removing an exempt site keeps an entry added elsewhere', async () => {
    await seed({ allowlist: ['old.org'] });
    render(<App />);
    const removeOld = await screen.findByRole('button', {
      name: messagesEn.options.allowlist.remove('old.org'),
    });

    // Both clicks land in the tick of the outside change, before it re-renders.
    void fakeBrowser.storage.sync.set({
      [SETTINGS_KEY]: { ...defaultSettings, allowlist: ['old.org', 'elsewhere.org'] },
    });
    fireEvent.click(removeOld);
    await waitFor(async () => {
      expect((await storedSettings()).allowlist).toEqual(['elsewhere.org']);
    });

    await userEvent.type(
      screen.getByLabelText(messagesEn.options.allowlist.inputLabel),
      'mine.org',
    );
    void fakeBrowser.storage.sync.set({
      [SETTINGS_KEY]: { ...defaultSettings, allowlist: ['elsewhere.org', 'second.org'] },
    });
    fireEvent.click(screen.getByRole('button', { name: messagesEn.options.allowlist.addButton }));
    await waitFor(async () => {
      expect((await storedSettings()).allowlist).toEqual([
        'elsewhere.org',
        'second.org',
        'mine.org',
      ]);
    });
  });

  it('shows a change made elsewhere and keeps the text being typed', async () => {
    await seed({ allowlist: ['keep.org'] });
    const { unmount } = render(<App />);
    await screen.findByText('keep.org');
    const input = screen.getByLabelText<HTMLInputElement>(messagesEn.options.allowlist.inputLabel);
    await userEvent.type(input, 'half-typed.exa');

    await changeElsewhere({ allowlist: ['keep.org', 'elsewhere.org'], contentModification: true });

    expect(screen.getByText('elsewhere.org')).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>('switch').checked).toBe(true);
    expect(input.isConnected).toBe(true);
    expect(input.value).toBe('half-typed.exa');

    unmount();
    expect(fakeBrowser.storage.onChanged.hasListeners()).toBe(false);
  });

  it('stores two quick changes, and the event for the first keeps the second on screen', async () => {
    await seed({ uiLanguage: 'en' });
    render(<App />);
    const picker = await screen.findByRole<HTMLSelectElement>('combobox', {
      name: messagesEn.languageSelector.label,
    });
    // A worker that stores each change only when the test lets it.
    const store: (() => Promise<void>)[] = [];
    const answer = async (message: { change: SettingsChange }): Promise<unknown> => {
      const reply = await new Promise((resolve) => {
        store.push(async () => {
          await updateSettings(message.change);
          resolve({ ok: true });
        });
      });
      return reply;
    };
    vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(answer as never);

    const toggle = screen.getByRole<HTMLInputElement>('switch');
    fireEvent.click(toggle);
    fireEvent.change(picker, { target: { value: 'uk' } });
    expect(store).toHaveLength(2);

    // The first is stored; its event still carries the old language.
    await act(store[0]!);
    expect((await storedSettings()).uiLanguage).toBe('en');
    expect(screen.getByText(messagesUk.options.priority.title)).toBeTruthy();
    expect(toggle.checked).toBe(true);

    await act(store[1]!);
    expect(await storedSettings()).toMatchObject({ contentModification: true, uiLanguage: 'uk' });
    expect(screen.getByText(messagesUk.options.priority.title)).toBeTruthy();
    expect(toggle.checked).toBe(true);
  });
});
