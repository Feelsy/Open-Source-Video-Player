import { notifyToast } from '../components/ToastProvider';

export interface UndoableActionOptions {
  id?: string;
  title: string;
  description?: string;
  durationMs?: number;
  /** Runs immediately to update UI / temporary state before permanent commit */
  onApply: () => void;
  /** Runs if the user clicks Undo before the timer expires */
  onUndo: () => void;
  /** Runs once the undo window finishes (or on page unload) to commit permanently */
  onCommit?: () => void;
}

interface PendingCommit {
  timerId: number;
  commit: () => void;
}

const pendingCommits = new Map<string, PendingCommit>();
let unloadListenerAttached = false;

function ensureUnloadFlush(): void {
  if (unloadListenerAttached || typeof window === 'undefined') return;
  unloadListenerAttached = true;
  window.addEventListener('beforeunload', () => {
    for (const [id, entry] of pendingCommits.entries()) {
      window.clearTimeout(entry.timerId);
      pendingCommits.delete(id);
      try {
        entry.commit();
      } catch {
        // Ignore commit errors during page teardown
      }
    }
  });
}

/**
 * Applies a destructive change optimistically and shows a 6-second bottom-right toast
 * with an Undo action. If the user does not undo, `onCommit` runs when the window ends
 * or when the page unloads.
 */
export function runWithUndo(options: UndoableActionOptions): void {
  ensureUnloadFlush();
  const durationMs = options.durationMs ?? 6000;
  const actionId =
    options.id || `undo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  // If the same action key is already pending, finalize the previous one cleanly
  const existing = pendingCommits.get(actionId);
  if (existing) {
    window.clearTimeout(existing.timerId);
    pendingCommits.delete(actionId);
    try {
      existing.commit();
    } catch {
      // Ignore stale commit error
    }
  }

  options.onApply();

  let undone = false;

  if (options.onCommit) {
    const commitFn = options.onCommit;
    const timerId = window.setTimeout(() => {
      pendingCommits.delete(actionId);
      if (!undone) {
        commitFn();
      }
    }, durationMs);
    pendingCommits.set(actionId, { timerId, commit: commitFn });
  }

  notifyToast({
    id: actionId,
    kind: 'warning',
    title: options.title,
    description: options.description,
    durationMs,
    action: {
      label: 'Undo',
      onClick: () => {
        undone = true;
        const pending = pendingCommits.get(actionId);
        if (pending) {
          window.clearTimeout(pending.timerId);
          pendingCommits.delete(actionId);
        }
        options.onUndo();
        notifyToast({
          kind: 'info',
          title: 'Change undone',
          durationMs: 2500,
        });
      },
    },
  });
}
