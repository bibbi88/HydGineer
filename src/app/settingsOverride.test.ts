import { afterEach, describe, expect, it } from 'vitest';
import { getSettings, overrideSettings, resetSettings, updateSettings } from './settings';

describe('settings overridden for one visit (a link asking for the cutaway view)', () => {
  afterEach(() => {
    resetSettings();
    localStorage.clear();
  });

  it('applies the override without keeping it in the browser', () => {
    overrideSettings({ componentView: 'cutaway' });
    expect(getSettings().componentView).toBe('cutaway');
    updateSettings({ showTips: true });
    const kept = JSON.parse(localStorage.getItem('hydgineer.settings') ?? '{}');
    expect(kept.componentView).toBe('symbol');
    expect(getSettings().componentView).toBe('cutaway');
  });

  it('gives way to the setting once the viewer chooses it', () => {
    overrideSettings({ componentView: 'cutaway' });
    updateSettings({ componentView: 'symbol' });
    expect(getSettings().componentView).toBe('symbol');
  });
});
