export const VELOX_WELCOME_TOUR_KEY = 'velox_welcome_tour_seen_v1';

export function hasSeenWelcomeTour(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    return localStorage.getItem(VELOX_WELCOME_TOUR_KEY) === '1';
  } catch {
    return true;
  }
}

export function markWelcomeTourSeen(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(VELOX_WELCOME_TOUR_KEY, '1');
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

export function resetWelcomeTourSeen(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(VELOX_WELCOME_TOUR_KEY);
  } catch {
    // Ignore storage failures
  }
}
