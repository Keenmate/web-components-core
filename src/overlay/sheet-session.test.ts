import { afterEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let backHandler: (() => void) | undefined;
vi.mock('./scroll-lock.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./scroll-lock.js')>()), // resetPageState() imports __resetScrollLock
  lockBodyScroll: () => (calls.push('lock'), () => calls.push('unlock')),
}));
vi.mock('./keyboard-inset.js', () => ({ fitToVisibleViewport: () => (calls.push('inset'), () => calls.push('uninset')) }));
vi.mock('./back-entry.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./back-entry.js')>()), // resetPageState() imports __resetBackEntry
  claimBackEntry: (onBack: () => void) => {
    backHandler = onBack;
    calls.push('claim');
    return () => calls.push('release');
  },
}));

import { startSheetSession } from './sheet-session.js';
import { createSheetHeader } from './sheet-chrome.js';
import { captureConsole, cleanup, resetPageState } from '../testing/index.js';

afterEach(() => {
  cleanup();
  resetPageState();
  calls.length = 0;
  backHandler = undefined;
});

describe('startSheetSession', () => {
  it('locks scroll, observes the keyboard, claims Back; end() undoes all once, in reverse', () => {
    const panel = document.createElement('div');
    document.body.append(panel);
    const session = startSheetSession(panel, { backCallback: () => {} });
    expect(calls).toEqual(['lock', 'inset', 'claim']);
    session.end();
    session.end();
    expect(calls).toEqual(['lock', 'inset', 'claim', 'release', 'uninset', 'unlock']);
    expect(session.isEnded).toBe(true);
  });

  it('no backCallback → no Back entry; options switch the pieces off', () => {
    const panel = document.createElement('div');
    startSheetSession(panel, { shouldLockScroll: false, shouldFitToVisibleViewport: false }).end();
    expect(calls).toEqual([]);
  });

  it('rearmBack() from inside backCallback claims the entry again (one level up)', () => {
    const panel = document.createElement('div');
    let level = 1;
    const session = startSheetSession(panel, {
      backCallback: () => {
        if (level-- > 0) session.rearmBack();
      },
    });
    backHandler!();
    expect(calls.filter((c) => c === 'claim')).toHaveLength(2);
    session.end();
    session.rearmBack(); // after end: no-op
    expect(calls.filter((c) => c === 'claim')).toHaveLength(2);
  });

  it('warns once when an ancestor traps the fixed panel', () => {
    const warn = captureConsole(['warn']);
    const trap = document.createElement('section');
    trap.id = 'trap';
    trap.style.transform = 'scale(1)';
    const panel = document.createElement('div');
    trap.append(panel);
    document.body.append(trap);
    startSheetSession(panel).end();
    expect(warn.records).toHaveLength(1);
    expect(warn.records[0]!.args.join(' ')).toContain('<section#trap>');
  });
});

describe('createSheetHeader content', () => {
  it('puts your controls between the title and the close button', () => {
    const search = document.createElement('input');
    const { header, close } = createSheetHeader({ title: null, closeLabel: 'Close', closeCallback: () => {}, content: search });
    expect([...header.children]).toEqual([search, close]);
  });
});
