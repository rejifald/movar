import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultSettings } from '@movar/settings';
import type { MovarSettings } from '@movar/settings';
import type { SettingsChange } from './messaging';
import {
  applySettingsChange,
  createSettingsWriter,
  getSettings,
  onSettingsChange,
} from './settings';

export interface LiveSettings {
  /** The stored settings, kept current while the page is open, plus the clicks
   *  this page has made that are not stored yet. */
  settings: MovarSettings;
  /** Show a change at once and store it. Resolves to whether it was stored; if
   *  not, the page goes back to showing what storage holds. */
  change: (change: SettingsChange) => Promise<boolean>;
}

/** Settings for the popup and the options page: read on mount, refreshed by every
 *  change made elsewhere, and changed one field at a time (#629). */
export function useSettings(): LiveSettings {
  const [settings, setSettings] = useState<MovarSettings>(defaultSettings);
  const [writer] = useState(createSettingsWriter);
  const eventCount = useRef(0);

  const refresh = useCallback(async () => {
    const before = eventCount.current;
    const stored = await getSettings();
    // A change event that arrived during the read is at least as new as it.
    if (eventCount.current === before) setSettings(writer.withPending(stored));
  }, [writer]);

  useEffect(() => {
    // Subscribe before reading, so nothing can land unseen in between.
    const unsubscribe = onSettingsChange((stored) => {
      eventCount.current += 1;
      setSettings(writer.withPending(stored));
    });
    void refresh();
    return unsubscribe;
  }, [refresh, writer]);

  const change = async (next: SettingsChange): Promise<boolean> => {
    setSettings((shown) => applySettingsChange(shown, next));
    try {
      await writer.change(next);
      return true;
    } catch {
      await refresh();
      return false;
    }
  };

  return { settings, change };
}
