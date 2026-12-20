import { KeyboardShortcutMap, ShortcutActionId } from '../types';

export interface ShortcutActionMeta {
  id: ShortcutActionId;
  label: string;
  description: string;
}

export const SHORTCUT_ACTION_LIST: ShortcutActionMeta[] = [
  { id: 'playPause', label: 'Play / Pause', description: 'Toggle playback of the current video or stream' },
  { id: 'speedUp', label: 'Speed Up (+0.25x)', description: 'Increase playback velocity up to 20.00x' },
  { id: 'speedDown', label: 'Slow Down (-0.25x)', description: 'Decrease playback velocity down to 0.25x' },
  { id: 'resetSpeed', label: 'Reset Speed (1.00x)', description: 'Jump immediately back to normal 1x speed' },
  { id: 'seekBack', label: 'Skip Back', description: 'Skip backward by your configured step (5s or 10s)' },
  { id: 'seekForward', label: 'Skip Forward', description: 'Skip forward by your configured step (5s or 10s)' },
  { id: 'muteToggle', label: 'Mute / Unmute', description: 'Toggle audio mute on native video & audio' },
  { id: 'pipToggle', label: 'Picture-in-Picture', description: 'Pop video out or return to main player' },
  { id: 'loopToggle', label: 'Toggle Section Loop', description: 'Start or stop A–B section repeat' },
  { id: 'screenshot', label: 'Capture Screenshot', description: 'Save a high-resolution PNG frame' },
  { id: 'nextVideo', label: 'Next Video', description: 'Advance to next item in queue or Up Next' },
  { id: 'prevVideo', label: 'Previous Video', description: 'Return to previous queued video' },
];

export const DEFAULT_KEYBOARD_SHORTCUTS: KeyboardShortcutMap = {
  playPause: 'Space',
  speedUp: ']',
  speedDown: '[',
  resetSpeed: '\\',
  seekBack: 'j',
  seekForward: 'l',
  muteToggle: 'm',
  pipToggle: 'p',
  loopToggle: 'r',
  screenshot: 's',
  nextVideo: 'n',
  prevVideo: 'b',
};

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta']);

export function normalizeKeyboardEventToCombo(e: KeyboardEvent): string | null {
  if (!e.key || MODIFIER_KEYS.has(e.key)) return null;

  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.metaKey) parts.push('Meta');
  if (e.shiftKey && e.key.length > 1) {
    // Include Shift explicitly for named keys like Shift+ArrowRight; printable shifted chars already carry their symbol (e.g. '>')
    parts.push('Shift');
  }

  let keyName = e.key;
  if (keyName === ' ') {
    keyName = 'Space';
  } else if (keyName.length === 1) {
    keyName = keyName.toLowerCase();
  }

  parts.push(keyName);
  return parts.join('+');
}

export function formatShortcutDisplay(combo: string): string {
  if (!combo) return 'Unassigned';
  return combo
    .split('+')
    .map((part) => {
      if (part === 'Space') return 'Space';
      if (part === 'ArrowLeft') return 'Left Arrow';
      if (part === 'ArrowRight') return 'Right Arrow';
      if (part === 'ArrowUp') return 'Up Arrow';
      if (part === 'ArrowDown') return 'Down Arrow';
      if (part.length === 1) return part.toUpperCase();
      return part;
    })
    .join(' + ');
}

export function matchShortcutAction(
  e: KeyboardEvent,
  shortcuts: KeyboardShortcutMap
): ShortcutActionId | null {
  const combo = normalizeKeyboardEventToCombo(e);
  if (!combo) return null;

  for (const action of SHORTCUT_ACTION_LIST) {
    const bound = shortcuts[action.id];
    if (!bound) continue;
    if (bound.toLowerCase() === combo.toLowerCase()) {
      return action.id;
    }
  }
  return null;
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}
