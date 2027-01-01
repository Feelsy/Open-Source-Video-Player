import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Columns2, Gauge, Globe, History, Layers, MoreHorizontal, Settings, Shield, ShieldCheck } from 'lucide-react';
import {
  AppTab,
  CloudSyncStatus,
  InjectorConfig,
  OfflineVideoRecord,
  PairedDeviceRecord,
  PlaybackHandoffPayload,
  QueueItem,
  SiteRule,
  SpeedPreset,
  UserCustomization,
  VeloxAppSettings,
  VeloxThemeId,
  WatchHistoryEntry,
} from './types';
import {
  APP_WATCH_HISTORY_RECORDING_KEY,
  APP_WATCH_HISTORY_STORAGE_KEY,
} from './utils/appWatchHistory';
import {
  DEFAULT_VELOX_SETTINGS,
  loadVeloxSettings,
  normalizeVeloxSettings,
  saveVeloxSettings,
} from './utils/appSettings';
import {
  applyUiCustomizationToDocument,
  applyUserAccentColor,
  loadLocalUserCustomization,
  sanitizeAvatarPreset,
  sanitizeDefaultSpeed,
  sanitizeHexColor,
  saveLocalUserCustomization,
} from './utils/userCustomization';
import type { CustomizationBackupPayload } from './components/CustomizationStudioSection';
import {
  createEmptySyncMeta,
  fetchUserSyncSnapshot,
  hasAccountEverSignedInOnBrowser,
  historyKeyOf,
  loadLocalSyncMeta,
  markAccountUsedOnBrowser,
  MAX_SYNC_HISTORY,
  MAX_SYNC_PRESETS,
  MAX_SYNC_QUEUE,
  mergeHistoryLists,
  mergeQueueLists,
  mergeTombstones,
  queueKeyOf,
  sanitizeTombstones,
  saveLocalSyncMeta,
  saveUserCustomizationProfile,
  saveUserHistoryDoc,
  saveUserPreferencesDoc,
  saveUserPresetsDoc,
  saveUserQueueDoc,
  subscribeUserSyncDocs,
  wipeUserLocalStorageOnSignOut,
} from './utils/userCloudSync';
import type { LocalSyncMeta } from './utils/userCloudSync';
import {
  clearPlaybackHandoff,
  getOrCreateLocalDeviceId,
  isHandoffForDevice,
  removePairedDevice,
  renamePairedDevice,
  sendPlaybackHandoff,
  subscribePairedDevices,
  subscribePlaybackHandoff,
  upsertCurrentDevice,
} from './utils/deviceSync';
import {
  OFFLINE_QUEUE_STORAGE_KEY,
  clearAllOfflineVideos,
  listOfflineVideos,
} from './utils/offlineVault';
import {
  InjectorConfigSchema,
  loadValidatedStorage,
  OfflineQueueSchema,
  safeSetStorageItem,
  SiteRulesArraySchema,
  SpeedPresetsArraySchema,
  WatchHistoryArraySchema,
  WatchHistoryEntrySchema,
} from './utils/runtimeValidation';
import {
  applyVeloxTheme,
  resolveSystemTheme,
  VELOX_EYE_COMFORT_KEY,
  VELOX_THEME_STORAGE_KEY,
  VELOX_THEMES,
} from './utils/themes';
import { runSharedElementTransition } from './utils/viewMotion';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { VeloxBrandMark } from './components/VeloxBrandMark';
import { OfflineBanner } from './components/OfflineBanner';
import { ActionableErrorBanner, TabErrorBoundary } from './components/StateViews';
import { TabContentSkeleton } from './components/CyberSkeletons';
import { AccountAvatar, AccountCloudCard } from './components/AccountCloudCard';
import { DeviceSyncPanel } from './components/DeviceSyncPanel';
import { AdminAccessGate } from './components/admin/AdminAccessGate';
import { SafeLinkGuardModal } from './components/SafeLinkGuardModal';
import { lockVaultNow } from './utils/vaultCrypto';
import { subscribeSessionInvalidation } from './utils/staffSecurityClient';

// Lazy-load secondary workspace views to keep initial boot lean and fast
const AppWatchHistoryPanel = lazy(() =>
  import('./components/AppWatchHistoryPanel').then((m) => ({ default: m.AppWatchHistoryPanel }))
);
const CrossBrowserBridge = lazy(() =>
  import('./components/CrossBrowserBridge').then((m) => ({ default: m.CrossBrowserBridge }))
);
const MultiVideoSyncView = lazy(() =>
  import('./components/MultiVideoSyncView').then((m) => ({ default: m.MultiVideoSyncView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const SiteRulesView = lazy(() =>
  import('./components/SiteRulesView').then((m) => ({ default: m.SiteRulesView }))
);
const SetupGuideView = lazy(() =>
  import('./components/SetupGuideView').then((m) => ({ default: m.SetupGuideView }))
);
const AdminPanelView = lazy(() =>
  import('./components/AdminPanelView').then((m) => ({ default: m.AdminPanelView }))
);
const AccountSecurityCenterView = lazy(() =>
  import('./components/AccountSecurityCenterView').then((m) => ({
    default: m.AccountSecurityCenterView,
  }))
);
const SpeedLab = lazy(() =>
  import('./components/SpeedLab').then((m) => ({ default: m.SpeedLab }))
);
import { useVeloxAdminAuth } from './hooks/useVeloxAdminAuth';
import { isStaffRole } from './utils/adminService';
import {
  formatFriendlyFirestoreError,
  reauthenticateWithVeloxGoogle,
} from './utils/firebaseClient';
import { isEditableEventTarget } from './utils/keyboardShortcuts';
import { TooltipProvider } from './components/TooltipProvider';
import { notifyToast, ToastProvider } from './components/ToastProvider';
import { PointerGlowHost } from './components/PointerGlowHost';
import { AppDialog } from './components/AppDialog';
import { WelcomeTourModal } from './components/WelcomeTourModal';
import { captureLookSnapshot, VeloxLookPreset } from './utils/lookPresets';
import {
  hasSeenWelcomeTour,
  markWelcomeTourSeen,
  resetWelcomeTourSeen,
} from './utils/onboarding';
import { SwUpdateBanner } from './components/SwUpdateBanner';
import { addBreadcrumb, setDiagnosticContext } from './utils/reliabilityLog';
import { createRestorePoint } from './utils/restorePoints';
import {
  loadSavedSession,
  saveSessionPatch,
  shouldAutoRestoreSession,
} from './utils/sessionRestore';
import { runWithUndo } from './utils/undoAction';
import { WhatsNewModal } from './components/WhatsNewModal';
import { hasUnseenWhatsNew, markWhatsNewSeen } from './utils/whatsNew';
import { useAutoHideHeader } from './hooks/useAutoHideHeader';
import { useServiceStatus } from './hooks/useServiceStatus';
import { ServiceStatusBadge } from './components/ServiceStatusBadge';
import { notifyPerfScreenChange, startPerfWatch } from './utils/perfWatch';
import { recordFeatureOutcome, reportCrash } from './utils/telemetryClient';

const ADMIN_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const ADMIN_IDLE_WARN_SEC = 60;

const DEFAULT_PRESETS: SpeedPreset[] = [
  { id: 'p-1', label: '1.0x', speed: 1 },
  { id: 'p-2', label: '2.0x', speed: 2 },
  { id: 'p-4', label: '4.0x', speed: 4 },
  { id: 'p-6', label: '6.0x', speed: 6 },
  { id: 'p-8', label: '8.0x', speed: 8 },
  { id: 'p-12', label: '12x', speed: 12 },
  { id: 'p-16', label: '16x', speed: 16 },
  { id: 'p-20', label: '20x', speed: 20 },
];

const DEFAULT_RULES: SiteRule[] = [
  {
    id: 'r-yt',
    domain: 'youtube.com',
    name: 'YouTube Mobile & Web',
    defaultSpeed: 4,
    preservePitch: true,
    antiResetGuard: true,
    hybridFrameBridge: true,
    vocalCompressor: true,
    enabled: true,
  },
  {
    id: 'r-nf',
    domain: 'netflix.com',
    name: 'Netflix Web Player',
    defaultSpeed: 2,
    preservePitch: true,
    antiResetGuard: true,
    hybridFrameBridge: true,
    vocalCompressor: false,
    enabled: true,
  },
  {
    id: 'r-tw',
    domain: 'twitch.tv',
    name: 'Twitch VODs & Clips',
    defaultSpeed: 6,
    preservePitch: true,
    antiResetGuard: true,
    hybridFrameBridge: true,
    vocalCompressor: true,
    enabled: true,
  },
  {
    id: 'r-ud',
    domain: 'udemy.com',
    name: 'Udemy & Courseware',
    defaultSpeed: 3,
    preservePitch: true,
    antiResetGuard: true,
    hybridFrameBridge: true,
    vocalCompressor: true,
    enabled: true,
  },
  {
    id: 'r-vm',
    domain: 'vimeo.com',
    name: 'Vimeo Player',
    defaultSpeed: 4,
    preservePitch: true,
    antiResetGuard: true,
    hybridFrameBridge: true,
    vocalCompressor: true,
    enabled: true,
  },
  {
    id: 'r-ddg',
    domain: 'duckduckgo.com',
    name: 'DuckDuckGo Videos & Duck Player',
    defaultSpeed: 4,
    preservePitch: true,
    antiResetGuard: true,
    hybridFrameBridge: true,
    vocalCompressor: true,
    enabled: true,
  },
  {
    id: 'r-ytn',
    domain: 'youtube-nocookie.com',
    name: 'YouTube Privacy / Duck Player',
    defaultSpeed: 4,
    preservePitch: true,
    antiResetGuard: true,
    hybridFrameBridge: true,
    vocalCompressor: true,
    enabled: true,
  },
  {
    id: 'r-tt',
    domain: 'tiktok.com',
    name: 'TikTok Web',
    defaultSpeed: 4,
    preservePitch: true,
    antiResetGuard: true,
    hybridFrameBridge: true,
    vocalCompressor: false,
    enabled: false,
  },
];

const DEFAULT_APP_PROFILES = [
  { id: 'brave', name: 'Brave Browser', platform: 'iOS · Android · Desktop', launchSpeed: 1 },
  { id: 'duckduckgo', name: 'DuckDuckGo Browser', platform: 'iOS · Android · Mac', launchSpeed: 1 },
  { id: 'safari', name: 'Safari / iOS Share Sheet', platform: 'iPhone · iPad · Mac', launchSpeed: 1 },
  { id: 'chrome-kiwi', name: 'Chrome / Kiwi / Edge', platform: 'Android · Desktop', launchSpeed: 1 },
  { id: 'in-app', name: 'In-App Web Players', platform: 'Reddit · X · Course Apps', launchSpeed: 1 },
];

const DEFAULT_CONFIG: InjectorConfig = {
  maxSpeed: 20,
  defaultSpeed: 1,
  preservePitch: true,
  antiResetGuard: true,
  vocalCompressor: true,
  autoPictureInPicture: true,
  sponsorBlockEnabled: true,
  blockVideoAds: true,
  hudPosition: 'bottom-right',
  selectedTargetId: 'default',
  appLaunchSpeeds: DEFAULT_APP_PROFILES,
};

export default function App() {
  const [appSettings, setAppSettings] = useState<VeloxAppSettings>(() => loadVeloxSettings());
  const savedSessionRef = useRef(shouldAutoRestoreSession() ? loadSavedSession() : null);
  const [initialSessionVideo] = useState(() => savedSessionRef.current?.activeVideo ?? null);
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    try {
      if (window.location.hash.toLowerCase() === '#admin') return 'admin';
      const restoredTab = savedSessionRef.current?.activeTab;
      if (restoredTab && restoredTab !== 'admin') {
        return restoredTab as AppTab;
      }
      const initialSettings = loadVeloxSettings();
      return initialSettings.defaultLandingTab || 'studio';
    } catch {
      return 'studio';
    }
  });
  const suppressCrossTabWriteRef = useRef(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState<boolean>(false);
  const [welcomeTourOpen, setWelcomeTourOpen] = useState<boolean>(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState<boolean>(false);
  const [headerFocusWithin, setHeaderFocusWithin] = useState<boolean>(false);
  const pendingWhatsNewAfterTourRef = useRef(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const headerHiddenOnMobile = useAutoHideHeader(
    mobileMoreOpen || welcomeTourOpen || whatsNewOpen || headerFocusWithin
  );
  const serviceStatus = useServiceStatus();

  useEffect(() => {
    startPerfWatch(activeTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    notifyPerfScreenChange(activeTab);
  }, [activeTab]);

  useEffect(() => {
    const onEvicted = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      notifyToast({
        kind: 'warning',
        title:
          detail?.message ||
          'Browser storage was nearly full. Cleared oldest temporary caches so your save succeeded.',
        durationMs: 6500,
      });
    };
    window.addEventListener('velox:storage-evicted', onEvicted);
    return () => window.removeEventListener('velox:storage-evicted', onEvicted);
  }, []);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const syncHeaderHeight = () => {
      document.documentElement.style.setProperty('--vx-header-height', `${el.offsetHeight}px`);
    };
    syncHeaderHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncHeaderHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [appSettings.compactHeaderEnabled]);

  useEffect(() => {
    if (!hasSeenWelcomeTour()) {
      if (hasUnseenWhatsNew()) {
        pendingWhatsNewAfterTourRef.current = true;
      }
      const timer = window.setTimeout(() => setWelcomeTourOpen(true), 420);
      return () => window.clearTimeout(timer);
    }
    if (hasUnseenWhatsNew()) {
      const timer = window.setTimeout(() => setWhatsNewOpen(true), 480);
      return () => window.clearTimeout(timer);
    }
  }, []);
  const [presets, setPresets] = useState<SpeedPreset[]>(() =>
    loadValidatedStorage('velox_presets', SpeedPresetsArraySchema, DEFAULT_PRESETS)
  );
  const [rules, setRules] = useState<SiteRule[]>(() => {
    const stored = loadValidatedStorage('velox_rules', SiteRulesArraySchema, DEFAULT_RULES);
    const existingDomains = new Set(stored.map((r) => r.domain));
    const missingDefaults = DEFAULT_RULES.filter((d) => !existingDomains.has(d.domain));
    return missingDefaults.length > 0 ? [...missingDefaults, ...stored] : stored;
  });
  const [injectorConfig, setInjectorConfig] = useState<InjectorConfig>(() => {
    const stored = loadValidatedStorage(
      'velox_injector_config',
      InjectorConfigSchema,
      DEFAULT_CONFIG
    );
    const storedProfiles = stored.appLaunchSpeeds || [];
    const existingIds = new Set(storedProfiles.map((p) => p.id));
    const mergedProfiles = [
      ...storedProfiles,
      ...DEFAULT_APP_PROFILES.filter((d) => !existingIds.has(d.id)),
    ];
    const isLegacyConfig = !stored.appLaunchSpeeds;
    let hasExplicitAutoPip = false;
    try {
      hasExplicitAutoPip = localStorage.getItem('velox_auto_pip_user_set') === '1';
    } catch {
      hasExplicitAutoPip = false;
    }
    return {
      ...DEFAULT_CONFIG,
      ...stored,
      defaultSpeed: isLegacyConfig && stored.defaultSpeed === 4 ? 1 : (stored.defaultSpeed ?? 1),
      autoPictureInPicture: hasExplicitAutoPip ? Boolean(stored.autoPictureInPicture) : true,
      sponsorBlockEnabled: stored.sponsorBlockEnabled !== undefined ? Boolean(stored.sponsorBlockEnabled) : true,
      blockVideoAds: stored.blockVideoAds !== undefined ? Boolean(stored.blockVideoAds) : true,
      selectedTargetId: stored.selectedTargetId || 'default',
      appLaunchSpeeds: mergedProfiles,
    };
  });

  const [appHistory, setAppHistory] = useState<WatchHistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(APP_WATCH_HISTORY_STORAGE_KEY);
      if (!raw || raw.length > 4_000_000) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      const valid: WatchHistoryEntry[] = [];
      for (const item of parsed.slice(0, 120)) {
        const res = WatchHistoryEntrySchema.safeParse(item);
        if (res.success) {
          valid.push(res.data);
        } else if (item && typeof item === 'object') {
          // Salvage entry if only thumbnailUrl failed validation
          const { thumbnailUrl: _drop, ...withoutThumb } = item as Record<string, unknown>;
          const retry = WatchHistoryEntrySchema.safeParse(withoutThumb);
          if (retry.success) valid.push(retry.data);
        }
      }
      return valid;
    } catch {
      return [];
    }
  });
  const [recordAppHistory, setRecordAppHistory] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(APP_WATCH_HISTORY_RECORDING_KEY);
      return saved !== null ? saved === 'true' : true;
    } catch {
      return true;
    }
  });
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const [historyPlayRequest, setHistoryPlayRequest] = useState<{
    entry: WatchHistoryEntry;
    resumeFromSaved: boolean;
    nonce: number;
  } | null>(null);
  const [historyQueueRequest, setHistoryQueueRequest] = useState<{
    entry: WatchHistoryEntry;
    nonce: number;
  } | null>(null);
  const [historyPlayNextRequest, setHistoryPlayNextRequest] = useState<{
    entry: WatchHistoryEntry;
    nonce: number;
  } | null>(null);
  const [historyFileRequest, setHistoryFileRequest] = useState<{
    file: File;
    nonce: number;
  } | null>(null);

  const [themeId, setThemeId] = useState<VeloxThemeId>(() => {
    try {
      const saved = localStorage.getItem(VELOX_THEME_STORAGE_KEY) as VeloxThemeId | null;
      if (saved && VELOX_THEMES.some((t) => t.id === saved)) {
        return saved;
      }
      return 'cyber-dark';
    } catch {
      return 'cyber-dark';
    }
  });
  const [eyeComfortDim, setEyeComfortDim] = useState<boolean>(() => {
    try {
      return localStorage.getItem(VELOX_EYE_COMFORT_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const activeResolvedThemeId: VeloxThemeId = useMemo(() => {
    if (appSettings.themeMode !== 'system') return themeId;
    if (typeof window === 'undefined' || !window.matchMedia) return 'cyber-dark';
    return resolveSystemTheme(window.matchMedia('(prefers-color-scheme: dark)').matches);
  }, [appSettings.themeMode, themeId]);

  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    setSystemPrefersDark(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  const effectiveThemeId: VeloxThemeId =
    appSettings.themeMode === 'system'
      ? resolveSystemTheme(systemPrefersDark)
      : activeResolvedThemeId;

  useEffect(() => {
    applyVeloxTheme(effectiveThemeId, eyeComfortDim);
    if (suppressCrossTabWriteRef.current) return;
    safeSetStorageItem(VELOX_THEME_STORAGE_KEY, themeId);
    safeSetStorageItem(VELOX_EYE_COMFORT_KEY, String(eyeComfortDim));
  }, [effectiveThemeId, themeId, eyeComfortDim]);

  const [userCustomization, setUserCustomization] = useState<UserCustomization>(() =>
    loadLocalUserCustomization()
  );
  const [syncedQueueSnapshot, setSyncedQueueSnapshot] = useState<QueueItem[] | null>(null);
  const [cloudQueuePayload, setCloudQueuePayload] = useState<{
    items: QueueItem[];
    nonce: number;
  } | null>(null);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('signed-out');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [signOutNotice, setSignOutNotice] = useState<string>('');
  const [cloudHydratedUid, setCloudHydratedUid] = useState<string | null>(null);
  const [pairedDevices, setPairedDevices] = useState<PairedDeviceRecord[]>([]);
  const [incomingHandoff, setIncomingHandoff] = useState<PlaybackHandoffPayload | null>(null);
  const [pairHighlightActive, setPairHighlightActive] = useState<boolean>(false);
  const localDeviceIdRef = useRef<string>(getOrCreateLocalDeviceId());
  const dismissedHandoffAtRef = useRef<number>(0);
  const remoteSuppressTimerRef = useRef<number | null>(null);
  const cloudHydratedUidRef = useRef<string | null>(null);
  const suppressSyncRef = useRef<boolean>(false);
  const syncMetaRef = useRef<LocalSyncMeta>(loadLocalSyncMeta());
  const dirtyDocsRef = useRef<Set<'preferences' | 'presets' | 'queue' | 'history'>>(new Set());
  const syncTimersRef = useRef<{
    preferences: number | null;
    presets: number | null;
    queue: number | null;
    history: number | null;
  }>({
    preferences: null,
    presets: null,
    queue: null,
    history: null,
  });
  const profileSyncTimerRef = useRef<number | null>(null);
  const prevQueueMapRef = useRef<Map<string, QueueItem>>(new Map());
  const latestLocalStateRef = useRef({
    appSettings,
    themeId,
    eyeComfortDim,
    presets,
    appHistory,
    syncedQueueSnapshot,
  });
  latestLocalStateRef.current = {
    appSettings,
    themeId,
    eyeComfortDim,
    presets,
    appHistory,
    syncedQueueSnapshot,
  };

  useEffect(() => {
    applyUserAccentColor(userCustomization.accentColor);
    saveLocalUserCustomization(userCustomization);
  }, [userCustomization]);

  useEffect(() => {
    applyUiCustomizationToDocument({
      uiFontScale: appSettings.uiFontScale,
      uiDensity: appSettings.uiDensity,
      uiCornerStyle: appSettings.uiCornerStyle,
      uiBackdropStyle: appSettings.uiBackdropStyle,
      uiReducedMotion: appSettings.uiReducedMotion,
      calmModeEnabled: appSettings.calmModeEnabled,
    });
  }, [
    appSettings.uiFontScale,
    appSettings.uiDensity,
    appSettings.uiCornerStyle,
    appSettings.uiBackdropStyle,
    appSettings.uiReducedMotion,
    appSettings.calmModeEnabled,
  ]);

  const {
    authReady,
    user: adminUser,
    profile: adminProfile,
    setProfile: setAdminProfile,
    effectiveRole,
    hasAdminAccess,
    authError,
    setAuthError,
    signingIn,
    globalConfig,
    setGlobalConfig,
    signIn: handleVeloxSignIn,
    signUpWithEmail: handleVeloxSignUpEmail,
    signInWithEmail: handleVeloxSignInEmail,
    resetPassword: handleVeloxResetPassword,
    resendVerification: handleVeloxResendVerification,
    checkVerification: handleVeloxCheckVerification,
    signOut: handleVeloxSignOut,
  } = useVeloxAdminAuth();

  // Pull profile customization whenever signed-in profile loads from Firestore
  useEffect(() => {
    if (!adminProfile) return;
    setUserCustomization((prev) => ({
      displayName: adminProfile.displayName || prev.displayName,
      photoURL: adminProfile.photoURL ?? prev.photoURL ?? '',
      avatarPresetId: sanitizeAvatarPreset(adminProfile.avatarPresetId ?? prev.avatarPresetId),
      accentColor: sanitizeHexColor(adminProfile.accentColor ?? prev.accentColor),
      defaultSpeed: sanitizeDefaultSpeed(adminProfile.defaultSpeed ?? prev.defaultSpeed),
    }));
  }, [adminProfile]);

  const clearSyncTimer = useCallback((docId: 'preferences' | 'presets' | 'queue' | 'history') => {
    const existing = syncTimersRef.current[docId];
    if (existing !== null) {
      window.clearTimeout(existing);
      syncTimersRef.current[docId] = null;
    }
  }, []);

  const clearAllSyncTimers = useCallback(() => {
    clearSyncTimer('preferences');
    clearSyncTimer('presets');
    clearSyncTimer('queue');
    clearSyncTimer('history');
  }, [clearSyncTimer]);

  const flushDirtyDocsForUid = useCallback(
    async (uid: string) => {
      const pending = Array.from(dirtyDocsRef.current);
      if (pending.length === 0) return;
      clearAllSyncTimers();
      dirtyDocsRef.current.clear();

      const local = latestLocalStateRef.current;
      const meta = syncMetaRef.current;
      setSyncStatus('syncing');
      try {
        await Promise.all(
          pending.map(async (docId) => {
            if (docId === 'preferences') {
              await saveUserPreferencesDoc(
                uid,
                local.appSettings,
                local.themeId,
                local.eyeComfortDim,
                meta.docUpdatedAt.preferences || Date.now()
              );
            } else if (docId === 'presets') {
              await saveUserPresetsDoc(
                uid,
                local.presets,
                meta.docUpdatedAt.presets || Date.now()
              );
            } else if (docId === 'history') {
              await saveUserHistoryDoc(
                uid,
                local.appHistory,
                meta.deletedHistory,
                meta.docUpdatedAt.history || Date.now()
              );
            } else if (docId === 'queue' && local.syncedQueueSnapshot) {
              await saveUserQueueDoc(
                uid,
                local.syncedQueueSnapshot,
                meta.deletedQueue,
                meta.docUpdatedAt.queue || Date.now()
              );
            }
          })
        );
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
        recordFeatureOutcome('cloud_sync', true);
      } catch (syncErr) {
        // Re-mark dirty if flush failed so retry happens on next edit or Sync Now
        for (const docId of pending) dirtyDocsRef.current.add(docId);
        setSyncStatus('error');
        recordFeatureOutcome(
          'cloud_sync',
          false,
          syncErr instanceof Error ? syncErr.message : 'Cloud sync failed'
        );
      }
    },
    [clearAllSyncTimers]
  );

  const scheduleDocSave = useCallback(
    (
      uid: string,
      docId: 'preferences' | 'presets' | 'queue' | 'history',
      delayMs: number
    ) => {
      const now = Date.now();
      syncMetaRef.current.docUpdatedAt[docId] = now;
      saveLocalSyncMeta(syncMetaRef.current);
      dirtyDocsRef.current.add(docId);
      clearSyncTimer(docId);

      syncTimersRef.current[docId] = window.setTimeout(async () => {
        syncTimersRef.current[docId] = null;
        if (!dirtyDocsRef.current.has(docId)) return;
        dirtyDocsRef.current.delete(docId);
        const local = latestLocalStateRef.current;
        const meta = syncMetaRef.current;
        setSyncStatus('syncing');
        try {
          if (docId === 'preferences') {
            await saveUserPreferencesDoc(
              uid,
              local.appSettings,
              local.themeId,
              local.eyeComfortDim,
              meta.docUpdatedAt.preferences
            );
          } else if (docId === 'presets') {
            await saveUserPresetsDoc(uid, local.presets, meta.docUpdatedAt.presets);
          } else if (docId === 'history') {
            await saveUserHistoryDoc(
              uid,
              local.appHistory,
              meta.deletedHistory,
              meta.docUpdatedAt.history
            );
          } else if (docId === 'queue' && local.syncedQueueSnapshot) {
            await saveUserQueueDoc(
              uid,
              local.syncedQueueSnapshot,
              meta.deletedQueue,
              meta.docUpdatedAt.queue
            );
          }
          setSyncStatus('synced');
          setLastSyncedAt(Date.now());
        } catch {
          dirtyDocsRef.current.add(docId);
          setSyncStatus('error');
        }
      }, delayMs);
    },
    [clearSyncTimer]
  );

  const hydrateAndMergeCloudData = useCallback(
    async (uid: string, mode: 'signin' | 'refresh' = 'signin') => {
      setSyncStatus('loading');
      setSignOutNotice('');
      try {
        if (mode === 'refresh' && dirtyDocsRef.current.size > 0) {
          await flushDirtyDocsForUid(uid);
        }
        void createRestorePoint('Pre-sync');
        const snap = await fetchUserSyncSnapshot(uid);
        const local = latestLocalStateRef.current;
        const meta = syncMetaRef.current;
        const isFreshGuestMerge =
          mode === 'signin' && !hasAccountEverSignedInOnBrowser();
        const allowMergeLocal = mode === 'refresh' || isFreshGuestMerge;
        suppressSyncRef.current = true;

        // Preferences: compare clientUpdatedAt on refresh/guest-merge; strict replace on account switch
        if (snap.preferences) {
          const localTs = allowMergeLocal ? meta.docUpdatedAt.preferences : 0;
          if (allowMergeLocal && localTs > snap.preferences.clientUpdatedAt) {
            await saveUserPreferencesDoc(
              uid,
              local.appSettings,
              local.themeId,
              local.eyeComfortDim,
              localTs
            );
          } else {
            setAppSettings((prev) =>
              normalizeVeloxSettings(
                snap.preferences?.settings,
                allowMergeLocal ? prev : DEFAULT_VELOX_SETTINGS
              )
            );
            setThemeId(snap.preferences.themeId);
            setEyeComfortDim(snap.preferences.eyeComfortDim);
            meta.docUpdatedAt.preferences = snap.preferences.clientUpdatedAt;
          }
        } else if (allowMergeLocal) {
          const ts = meta.docUpdatedAt.preferences || Date.now();
          await saveUserPreferencesDoc(uid, local.appSettings, local.themeId, local.eyeComfortDim, ts);
          meta.docUpdatedAt.preferences = ts;
        } else {
          // Switched account has no cloud prefs yet: reset to clean defaults instead of leaking previous user
          setAppSettings(DEFAULT_VELOX_SETTINGS);
          setThemeId('cyber-dark');
          setEyeComfortDim(false);
          const ts = Date.now();
          await saveUserPreferencesDoc(uid, DEFAULT_VELOX_SETTINGS, 'cyber-dark', false, ts);
          meta.docUpdatedAt.preferences = ts;
        }

        // Presets: compare clientUpdatedAt on refresh/guest-merge; strict replace on account switch
        if (snap.presets) {
          const localTs = allowMergeLocal ? meta.docUpdatedAt.presets : 0;
          if (allowMergeLocal && localTs > snap.presets.clientUpdatedAt) {
            await saveUserPresetsDoc(uid, local.presets, localTs);
          } else {
            setPresets(snap.presets.items.length > 0 ? snap.presets.items : DEFAULT_PRESETS);
            meta.docUpdatedAt.presets = snap.presets.clientUpdatedAt;
          }
        } else if (allowMergeLocal) {
          const ts = meta.docUpdatedAt.presets || Date.now();
          await saveUserPresetsDoc(uid, local.presets, ts);
          meta.docUpdatedAt.presets = ts;
        } else {
          setPresets(DEFAULT_PRESETS);
          const ts = Date.now();
          await saveUserPresetsDoc(uid, DEFAULT_PRESETS, ts);
          meta.docUpdatedAt.presets = ts;
        }

        // Watch history: merge tombstones + items by watchedAt on refresh/guest-merge; strict replace on account switch
        if (snap.history) {
          const mergedDeletedHistory = allowMergeLocal
            ? mergeTombstones(meta.deletedHistory, snap.history.deletedItems)
            : sanitizeTombstones(snap.history.deletedItems);
          meta.deletedHistory = mergedDeletedHistory;
          const mergedHistory = allowMergeLocal
            ? mergeHistoryLists(local.appHistory, snap.history.items, mergedDeletedHistory)
            : mergeHistoryLists([], snap.history.items, mergedDeletedHistory);
          setAppHistory(mergedHistory);
          const cloudDeletedChanged =
            mergedDeletedHistory.length !== snap.history.deletedItems.length;
          const itemsChanged =
            mergedHistory.length !== snap.history.items.length ||
            mergedHistory.some((item, i) => {
              const other = snap.history?.items[i];
              return !other || other.id !== item.id || other.watchedAt !== item.watchedAt;
            });
          if (allowMergeLocal && (itemsChanged || cloudDeletedChanged)) {
            const ts = Math.max(meta.docUpdatedAt.history, snap.history.clientUpdatedAt, Date.now());
            await saveUserHistoryDoc(uid, mergedHistory, mergedDeletedHistory, ts);
            meta.docUpdatedAt.history = ts;
          } else {
            meta.docUpdatedAt.history = snap.history.clientUpdatedAt;
          }
        } else if (allowMergeLocal && (local.appHistory.length > 0 || meta.deletedHistory.length > 0)) {
          const ts = meta.docUpdatedAt.history || Date.now();
          await saveUserHistoryDoc(uid, local.appHistory, meta.deletedHistory, ts);
          meta.docUpdatedAt.history = ts;
        } else if (!allowMergeLocal) {
          meta.deletedHistory = [];
          setAppHistory([]);
        }

        // Watch queue: merge tombstones + items by addedAt on refresh/guest-merge; strict replace on account switch
        const localQueue = local.syncedQueueSnapshot || [];
        if (snap.queue) {
          const mergedDeletedQueue = allowMergeLocal
            ? mergeTombstones(meta.deletedQueue, snap.queue.deletedItems)
            : sanitizeTombstones(snap.queue.deletedItems);
          meta.deletedQueue = mergedDeletedQueue;
          const mergedQueue = allowMergeLocal
            ? mergeQueueLists(localQueue, snap.queue.items, mergedDeletedQueue)
            : mergeQueueLists([], snap.queue.items, mergedDeletedQueue);
          prevQueueMapRef.current = new Map(mergedQueue.map((item) => [queueKeyOf(item), item]));
          setSyncedQueueSnapshot(mergedQueue);
          setCloudQueuePayload({ items: mergedQueue, nonce: Date.now() });
          const cloudDeletedChanged =
            mergedDeletedQueue.length !== snap.queue.deletedItems.length;
          const itemsChanged =
            mergedQueue.length !== snap.queue.items.length ||
            mergedQueue.some((item, i) => {
              const other = snap.queue?.items[i];
              return !other || other.url !== item.url || other.addedAt !== item.addedAt;
            });
          if (allowMergeLocal && (itemsChanged || cloudDeletedChanged)) {
            const ts = Math.max(meta.docUpdatedAt.queue, snap.queue.clientUpdatedAt, Date.now());
            await saveUserQueueDoc(uid, mergedQueue, mergedDeletedQueue, ts);
            meta.docUpdatedAt.queue = ts;
          } else {
            meta.docUpdatedAt.queue = snap.queue.clientUpdatedAt;
          }
        } else if (allowMergeLocal && (localQueue.length > 0 || meta.deletedQueue.length > 0)) {
          const ts = meta.docUpdatedAt.queue || Date.now();
          await saveUserQueueDoc(uid, localQueue, meta.deletedQueue, ts);
          meta.docUpdatedAt.queue = ts;
        } else if (!allowMergeLocal) {
          meta.deletedQueue = [];
          prevQueueMapRef.current = new Map();
          setSyncedQueueSnapshot([]);
          setCloudQueuePayload({ items: [], nonce: Date.now() });
        }

        dirtyDocsRef.current.clear();
        saveLocalSyncMeta(meta);
        markAccountUsedOnBrowser();
        cloudHydratedUidRef.current = uid;
        setCloudHydratedUid(uid);
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
        window.setTimeout(() => {
          suppressSyncRef.current = false;
        }, 300);
      } catch {
        suppressSyncRef.current = false;
        setSyncStatus('error');
      }
    },
    [flushDirtyDocsForUid]
  );

  const runSuppressedRemoteApply = useCallback((applyFn: () => void) => {
    suppressSyncRef.current = true;
    applyFn();
    if (remoteSuppressTimerRef.current) {
      window.clearTimeout(remoteSuppressTimerRef.current);
    }
    remoteSuppressTimerRef.current = window.setTimeout(() => {
      suppressSyncRef.current = false;
      remoteSuppressTimerRef.current = null;
    }, 350);
  }, []);

  // Open Account & Device Sync directly when launched via QR pairing link (/?pair=sync)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('pair') === 'sync') {
        setActiveTab('settings');
        setPairHighlightActive(true);
        params.delete('pair');
        const nextQuery = params.toString();
        const cleanUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    } catch {
      // Ignore URL API restrictions
    }
  }, []);

  useEffect(() => {
    if (!pairHighlightActive || activeTab !== 'settings') return;
    const timer = window.setTimeout(() => {
      document.getElementById('velox-device-sync-panel')?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [pairHighlightActive, activeTab]);

  // Trigger initial cloud sync once a verified user signs in
  useEffect(() => {
    if (!adminUser) {
      cloudHydratedUidRef.current = null;
      setCloudHydratedUid(null);
      setPairedDevices([]);
      setIncomingHandoff(null);
      setSyncStatus('signed-out');
      setLastSyncedAt(null);
      return;
    }
    if (!adminUser.emailVerified) {
      cloudHydratedUidRef.current = null;
      setCloudHydratedUid(null);
      setPairedDevices([]);
      setIncomingHandoff(null);
      setSyncStatus('unverified');
      return;
    }
    if (cloudHydratedUidRef.current === adminUser.uid) return;
    void hydrateAndMergeCloudData(adminUser.uid, 'signin');
  }, [adminUser, hydrateAndMergeCloudData]);

  // Register this device, subscribe to paired devices & incoming playback handoffs
  useEffect(() => {
    const uid = adminUser?.uid;
    if (!uid || !adminUser?.emailVerified || cloudHydratedUid !== uid) {
      return;
    }
    const localDeviceId = localDeviceIdRef.current;

    void upsertCurrentDevice(uid, { force: true }).catch(() => {});

    const unsubDevices = subscribePairedDevices(
      uid,
      (devices) => setPairedDevices(devices),
      () => {}
    );

    const unsubHandoff = subscribePlaybackHandoff(
      uid,
      localDeviceId,
      (handoff) => {
        if (!handoff) {
          setIncomingHandoff(null);
          return;
        }
        if (isHandoffForDevice(handoff, localDeviceId, Date.now(), dismissedHandoffAtRef.current)) {
          setIncomingHandoff(handoff);
        } else {
          setIncomingHandoff(null);
        }
      },
      () => {}
    );

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void upsertCurrentDevice(uid).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      unsubDevices();
      unsubHandoff();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [adminUser, cloudHydratedUid]);

  // Live real-time sync between mobile and desktop accounts (opt-out via liveDeviceSyncEnabled)
  useEffect(() => {
    const uid = adminUser?.uid;
    if (
      !uid ||
      !adminUser?.emailVerified ||
      cloudHydratedUid !== uid ||
      !appSettings.liveDeviceSyncEnabled
    ) {
      return;
    }

    const unsubLive = subscribeUserSyncDocs(uid, {
      onPreferences: (remote) => {
        if (dirtyDocsRef.current.has('preferences')) return;
        const meta = syncMetaRef.current;
        if (remote.clientUpdatedAt <= meta.docUpdatedAt.preferences) return;
        runSuppressedRemoteApply(() => {
          setAppSettings((prev) => normalizeVeloxSettings(remote.settings, prev));
          setThemeId(remote.themeId);
          setEyeComfortDim(remote.eyeComfortDim);
        });
        meta.docUpdatedAt.preferences = remote.clientUpdatedAt;
        saveLocalSyncMeta(meta);
        setLastSyncedAt(Date.now());
        setSyncStatus('synced');
      },
      onPresets: (remote) => {
        if (dirtyDocsRef.current.has('presets')) return;
        const meta = syncMetaRef.current;
        if (remote.clientUpdatedAt <= meta.docUpdatedAt.presets) return;
        runSuppressedRemoteApply(() => {
          setPresets(remote.items);
        });
        meta.docUpdatedAt.presets = remote.clientUpdatedAt;
        saveLocalSyncMeta(meta);
        setLastSyncedAt(Date.now());
        setSyncStatus('synced');
      },
      onQueue: (remote) => {
        if (dirtyDocsRef.current.has('queue')) return;
        const meta = syncMetaRef.current;
        if (remote.clientUpdatedAt <= meta.docUpdatedAt.queue) return;
        const mergedDeleted = mergeTombstones(meta.deletedQueue, remote.deletedItems);
        const localQueue = latestLocalStateRef.current.syncedQueueSnapshot || [];
        const mergedQueue = mergeQueueLists(localQueue, remote.items, mergedDeleted);
        meta.deletedQueue = mergedDeleted;
        meta.docUpdatedAt.queue = remote.clientUpdatedAt;
        saveLocalSyncMeta(meta);
        runSuppressedRemoteApply(() => {
          prevQueueMapRef.current = new Map(mergedQueue.map((item) => [queueKeyOf(item), item]));
          setSyncedQueueSnapshot(mergedQueue);
          setCloudQueuePayload({ items: mergedQueue, nonce: Date.now() });
        });
        setLastSyncedAt(Date.now());
        setSyncStatus('synced');
      },
      onHistory: (remote) => {
        if (dirtyDocsRef.current.has('history')) return;
        const meta = syncMetaRef.current;
        if (remote.clientUpdatedAt <= meta.docUpdatedAt.history) return;
        const mergedDeleted = mergeTombstones(meta.deletedHistory, remote.deletedItems);
        const localHistory = latestLocalStateRef.current.appHistory;
        const mergedHistory = mergeHistoryLists(localHistory, remote.items, mergedDeleted);
        meta.deletedHistory = mergedDeleted;
        meta.docUpdatedAt.history = remote.clientUpdatedAt;
        saveLocalSyncMeta(meta);
        runSuppressedRemoteApply(() => {
          setAppHistory(mergedHistory);
        });
        setLastSyncedAt(Date.now());
        setSyncStatus('synced');
      },
      onError: () => {
        setSyncStatus('error');
      },
    });

    return () => {
      unsubLive();
    };
  }, [adminUser, cloudHydratedUid, appSettings.liveDeviceSyncEnabled, runSuppressedRemoteApply]);

  // Flush pending cloud writes when the user leaves, backgrounds, or closes the tab
  useEffect(() => {
    const flushNow = () => {
      if (
        !adminUser ||
        !adminUser.emailVerified ||
        cloudHydratedUidRef.current !== adminUser.uid ||
        dirtyDocsRef.current.size === 0
      ) {
        return;
      }
      void flushDirtyDocsForUid(adminUser.uid);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [adminUser, flushDirtyDocsForUid]);

  // Debounced outbound sync: preferences (settings + theme + eye comfort)
  useEffect(() => {
    if (
      !adminUser ||
      !adminUser.emailVerified ||
      cloudHydratedUidRef.current !== adminUser.uid ||
      suppressSyncRef.current
    ) {
      return;
    }
    scheduleDocSave(adminUser.uid, 'preferences', 1600);
  }, [adminUser, appSettings, themeId, eyeComfortDim, scheduleDocSave]);

  // Debounced outbound sync: speed presets
  useEffect(() => {
    if (
      !adminUser ||
      !adminUser.emailVerified ||
      cloudHydratedUidRef.current !== adminUser.uid ||
      suppressSyncRef.current
    ) {
      return;
    }
    scheduleDocSave(adminUser.uid, 'presets', 1600);
  }, [adminUser, presets, scheduleDocSave]);

  // Debounced outbound sync: watch history
  useEffect(() => {
    if (
      !adminUser ||
      !adminUser.emailVerified ||
      cloudHydratedUidRef.current !== adminUser.uid ||
      suppressSyncRef.current
    ) {
      return;
    }
    scheduleDocSave(adminUser.uid, 'history', 2000);
  }, [adminUser, appHistory, scheduleDocSave]);

  // Debounced outbound sync: watch queue
  useEffect(() => {
    if (
      !syncedQueueSnapshot ||
      !adminUser ||
      !adminUser.emailVerified ||
      cloudHydratedUidRef.current !== adminUser.uid ||
      suppressSyncRef.current
    ) {
      return;
    }
    scheduleDocSave(adminUser.uid, 'queue', 1800);
  }, [adminUser, syncedQueueSnapshot, scheduleDocSave]);

  const handleSignOutAndWipe = useCallback(async () => {
    // 1. Flush any dirty cloud writes for the departing user before clearing Firebase auth
    if (
      adminUser &&
      adminUser.emailVerified &&
      cloudHydratedUidRef.current === adminUser.uid &&
      dirtyDocsRef.current.size > 0
    ) {
      await flushDirtyDocsForUid(adminUser.uid);
    }
    clearAllSyncTimers();
    dirtyDocsRef.current.clear();
    if (profileSyncTimerRef.current) {
      window.clearTimeout(profileSyncTimerRef.current);
      profileSyncTimerRef.current = null;
    }

    // 2. Suppress outbound sync while resetting local state & wiping storage
    suppressSyncRef.current = true;
    cloudHydratedUidRef.current = null;
    setCloudHydratedUid(null);
    setPairedDevices([]);
    setIncomingHandoff(null);
    dismissedHandoffAtRef.current = 0;
    await handleVeloxSignOut();

    // 3. Wipe every user-scoped browser storage key for privacy (keeping browser account-used flag)
    wipeUserLocalStorageOnSignOut();
    syncMetaRef.current = createEmptySyncMeta();
    prevQueueMapRef.current = new Map();

    // 4. Reset all in-memory user states to clean guest defaults
    setAppSettings(DEFAULT_VELOX_SETTINGS);
    setPresets(DEFAULT_PRESETS);
    setRules(DEFAULT_RULES);
    setInjectorConfig(DEFAULT_CONFIG);
    setAppHistory([]);
    setRecordAppHistory(true);
    setActiveHistoryId(null);
    setThemeId('cyber-dark');
    setEyeComfortDim(false);
    setUserCustomization({
      displayName: '',
      photoURL: '',
      avatarPresetId: 'none',
      accentColor: '',
      defaultSpeed: 1,
    });
    setAutoNext(true);
    setOfflineQueue([]);
    setSyncedQueueSnapshot([]);
    setCloudQueuePayload({ items: [], nonce: Date.now() });
    setSyncStatus('signed-out');
    setLastSyncedAt(null);
    setSignOutNotice('Signed out and cleared cached history, queue, presets, and settings from this browser.');

    // 5. Notify mounted panels (SpeedLab queue/recent links/collections, timestamp notes) to clear memory
    window.dispatchEvent(new CustomEvent('velox:session-reset'));
    window.setTimeout(() => {
      suppressSyncRef.current = false;
    }, 350);
  }, [adminUser, clearAllSyncTimers, flushDirtyDocsForUid, handleVeloxSignOut]);

  const handleClearAllLocalData = useCallback(async () => {
    await createRestorePoint('Pre-clear all data');
    clearAllSyncTimers();
    dirtyDocsRef.current.clear();
    lockVaultNow();
    await clearAllOfflineVideos();
    wipeUserLocalStorageOnSignOut();
    syncMetaRef.current = createEmptySyncMeta();
    prevQueueMapRef.current = new Map();
    setAppSettings(DEFAULT_VELOX_SETTINGS);
    setPresets(DEFAULT_PRESETS);
    setRules(DEFAULT_RULES);
    setInjectorConfig(DEFAULT_CONFIG);
    setAppHistory([]);
    setRecordAppHistory(true);
    setActiveHistoryId(null);
    setThemeId('cyber-dark');
    setEyeComfortDim(false);
    setOfflineRecords([]);
    setOfflineQueue([]);
    setSyncedQueueSnapshot([]);
    setCloudQueuePayload({ items: [], nonce: Date.now() });
    window.dispatchEvent(new CustomEvent('velox:session-reset'));
  }, [clearAllSyncTimers]);

  // Listen for cross-device "Sign Out Everywhere" signals
  useEffect(() => {
    if (!adminUser || !adminUser.emailVerified) return;
    const sessionMountMs = Date.now();
    return subscribeSessionInvalidation(adminUser.uid, sessionMountMs, () => {
      void handleSignOutAndWipe();
    });
  }, [adminUser, handleSignOutAndWipe]);

  const handleSaveUserCustomization = useCallback(
    async (next: UserCustomization) => {
      setUserCustomization(next);
      if (adminUser && adminUser.emailVerified) {
        const saved = await saveUserCustomizationProfile(adminUser.uid, next);
        setUserCustomization(saved);
        setAdminProfile((prev) =>
          prev
            ? {
                ...prev,
                displayName: saved.displayName,
                photoURL: saved.photoURL || undefined,
                avatarPresetId: saved.avatarPresetId,
                accentColor: saved.accentColor,
                defaultSpeed: saved.defaultSpeed,
              }
            : prev
        );
      }
    },
    [adminUser, setAdminProfile]
  );

  const queueProfileCustomizationSync = useCallback(
    (next: UserCustomization) => {
      if (!adminUser || !adminUser.emailVerified) return;
      if (profileSyncTimerRef.current) {
        window.clearTimeout(profileSyncTimerRef.current);
      }
      profileSyncTimerRef.current = window.setTimeout(() => {
        void handleSaveUserCustomization(next).catch(() => {
          // Local copy is already persisted; ignore transient background errors
        });
      }, 1200);
    },
    [adminUser, handleSaveUserCustomization]
  );

  useEffect(() => {
    return () => {
      if (profileSyncTimerRef.current) {
        window.clearTimeout(profileSyncTimerRef.current);
      }
    };
  }, []);

  const handleChangeAccentColor = useCallback(
    (hex: string) => {
      const clean = sanitizeHexColor(hex);
      setUserCustomization((prev) => {
        const next: UserCustomization = { ...prev, accentColor: clean };
        queueProfileCustomizationSync(next);
        return next;
      });
    },
    [queueProfileCustomizationSync]
  );

  const handleChangeDefaultSpeed = useCallback(
    (speed: number) => {
      const clean = sanitizeDefaultSpeed(speed);
      setUserCustomization((prev) => {
        const next: UserCustomization = { ...prev, defaultSpeed: clean };
        queueProfileCustomizationSync(next);
        return next;
      });
    },
    [queueProfileCustomizationSync]
  );

  const handleImportBackup = useCallback(
    (payload: CustomizationBackupPayload) => {
      void createRestorePoint('Pre-import backup');
      if (payload.themeId && VELOX_THEMES.some((t) => t.id === payload.themeId)) {
        setThemeId(payload.themeId);
      }
      if (typeof payload.eyeComfortDim === 'boolean') {
        setEyeComfortDim(payload.eyeComfortDim);
      }
      if (payload.settings) {
        setAppSettings((prev) => normalizeVeloxSettings(payload.settings, prev));
      }
      if (Array.isArray(payload.presets) && payload.presets.length >= 2) {
        setPresets(payload.presets);
      }
      if (payload.accentColor !== undefined || payload.defaultSpeed !== undefined) {
        setUserCustomization((prev) => {
          const next: UserCustomization = {
            ...prev,
            accentColor:
              payload.accentColor !== undefined ? sanitizeHexColor(payload.accentColor) : prev.accentColor,
            defaultSpeed:
              payload.defaultSpeed !== undefined ? sanitizeDefaultSpeed(payload.defaultSpeed) : prev.defaultSpeed,
          };
          queueProfileCustomizationSync(next);
          return next;
        });
      }
    },
    [queueProfileCustomizationSync]
  );

  const handleResetAllCustomization = useCallback(() => {
    setThemeId('cyber-dark');
    setEyeComfortDim(false);
    setAppSettings((prev) => ({
      ...prev,
      uiFontScale: DEFAULT_VELOX_SETTINGS.uiFontScale,
      uiDensity: DEFAULT_VELOX_SETTINGS.uiDensity,
      uiCornerStyle: DEFAULT_VELOX_SETTINGS.uiCornerStyle,
      uiBackdropStyle: DEFAULT_VELOX_SETTINGS.uiBackdropStyle,
      uiReducedMotion: DEFAULT_VELOX_SETTINGS.uiReducedMotion,
      defaultLandingTab: DEFAULT_VELOX_SETTINGS.defaultLandingTab,
      showMobileNavLabels: DEFAULT_VELOX_SETTINGS.showMobileNavLabels,
      compactHeaderEnabled: DEFAULT_VELOX_SETTINGS.compactHeaderEnabled,
    }));
    setUserCustomization((prev) => {
      const next: UserCustomization = {
        ...prev,
        accentColor: '',
        defaultSpeed: 1,
      };
      queueProfileCustomizationSync(next);
      return next;
    });
    notifyToast({
      kind: 'info',
      title: 'Look reset to default',
      description: 'Theme, corners, density, and accent restored.',
    });
  }, [queueProfileCustomizationSync]);

  const handleApplyLookPreset = useCallback(
    (preset: VeloxLookPreset) => {
      const snapshot = captureLookSnapshot(themeId, userCustomization.accentColor, appSettings);
      setThemeId(preset.themeId);
      setAppSettings((prev) => ({
        ...prev,
        themeMode: preset.themeMode,
        uiCornerStyle: preset.uiCornerStyle,
        uiFontScale: preset.uiFontScale,
        uiDensity: preset.uiDensity,
        uiBackdropStyle: preset.uiBackdropStyle,
        calmModeEnabled: preset.calmModeEnabled,
      }));
      handleChangeAccentColor(preset.accentColor);
      notifyToast({
        kind: 'success',
        title: `Applied "${preset.name}"`,
        description: 'Theme, accent, corners, density, and backdrop updated.',
        action: {
          label: 'Undo',
          onClick: () => {
            setThemeId(snapshot.themeId);
            setAppSettings((prev) => ({
              ...prev,
              themeMode: snapshot.themeMode,
              uiCornerStyle: snapshot.uiCornerStyle,
              uiFontScale: snapshot.uiFontScale,
              uiDensity: snapshot.uiDensity,
              uiBackdropStyle: snapshot.uiBackdropStyle,
              calmModeEnabled: snapshot.calmModeEnabled,
            }));
            handleChangeAccentColor(snapshot.accentColor);
          },
        },
      });
    },
    [appSettings, handleChangeAccentColor, themeId, userCustomization.accentColor]
  );

  const handleSyncNow = useCallback(async () => {
    if (!adminUser || !adminUser.emailVerified) return;
    await hydrateAndMergeCloudData(adminUser.uid, 'refresh');
  }, [adminUser, hydrateAndMergeCloudData]);

  const handleRenameDevice = useCallback(
    async (deviceId: string, label: string) => {
      if (!adminUser || !adminUser.emailVerified) return;
      await renamePairedDevice(adminUser.uid, deviceId, label);
    },
    [adminUser]
  );

  const handleRemoveDevice = useCallback(
    async (deviceId: string) => {
      if (!adminUser || !adminUser.emailVerified) return;
      await removePairedDevice(adminUser.uid, deviceId);
    },
    [adminUser]
  );

  const handleSendToDevice = useCallback(
    async (payload: {
      targetDeviceId: string;
      url: string;
      title: string;
      positionSec: number;
      playbackSpeed: number;
    }) => {
      if (!adminUser || !adminUser.emailVerified) {
        throw new Error('Sign in and verify your email to send videos between devices.');
      }
      await sendPlaybackHandoff(adminUser.uid, payload);
    },
    [adminUser]
  );

  const handleDismissHandoff = useCallback(
    (sentAtMs: number) => {
      dismissedHandoffAtRef.current = Math.max(dismissedHandoffAtRef.current, sentAtMs);
      setIncomingHandoff(null);
      if (adminUser && adminUser.emailVerified) {
        void clearPlaybackHandoff(adminUser.uid).catch(() => {});
      }
    },
    [adminUser]
  );

  const handleQueueSnapshotFromPlayer = useCallback((items: QueueItem[]) => {
    if (!suppressSyncRef.current) {
      const nextMap = new Map<string, QueueItem>();
      for (const item of items) {
        const key = queueKeyOf(item);
        if (key) nextMap.set(key, item);
      }
      const prevMap = prevQueueMapRef.current;
      if (prevMap.size > 0) {
        const now = Date.now();
        const removed = [];
        for (const [key] of prevMap.entries()) {
          if (!nextMap.has(key)) {
            removed.push({ key, deletedAt: now });
          }
        }
        if (removed.length > 0) {
          syncMetaRef.current.deletedQueue = mergeTombstones(
            syncMetaRef.current.deletedQueue,
            removed
          );
          saveLocalSyncMeta(syncMetaRef.current);
        }
      }
      prevQueueMapRef.current = nextMap;
    } else {
      prevQueueMapRef.current = new Map(items.map((item) => [queueKeyOf(item), item]));
    }
    setSyncedQueueSnapshot(items);
  }, []);

  const [adminLocked, setAdminLocked] = useState(false);
  const [adminLockReason, setAdminLockReason] = useState('');
  const [adminUnlockBusy, setAdminUnlockBusy] = useState(false);
  const [adminGateError, setAdminGateError] = useState('');
  const [lastReauthAt, setLastReauthAt] = useState<number | null>(null);
  const adminLastActiveAtRef = useRef<number>(Date.now());
  const [idleSecondsLeft, setIdleSecondsLeft] = useState<number | null>(null);

  // Keep #admin URL hash synced cleanly with active tab
  useEffect(() => {
    const handleHashChange = () => {
      if (window.location.hash.toLowerCase() === '#admin') {
        setActiveTab('admin');
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    try {
      const currentHash = window.location.hash.toLowerCase();
      if (activeTab === 'admin' && currentHash !== '#admin') {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#admin`);
      } else if (activeTab !== 'admin' && currentHash === '#admin') {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      }
    } catch {
      // Ignore history API restrictions
    }
  }, [activeTab]);

  // Global quick access shortcut: Ctrl+Shift+A (or Cmd+Shift+A on macOS)
  useEffect(() => {
    const handleAdminHotkey = (e: KeyboardEvent) => {
      if (isEditableEventTarget(e.target)) return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setAdminGateError('');
        setActiveTab('admin');
      }
    };
    window.addEventListener('keydown', handleAdminHotkey);
    return () => window.removeEventListener('keydown', handleAdminHotkey);
  }, []);

  // Reset in-memory lock & re-auth state when signing out
  useEffect(() => {
    if (!adminUser) {
      setAdminLocked(false);
      setAdminLockReason('');
      setLastReauthAt(null);
      setIdleSecondsLeft(null);
    }
  }, [adminUser]);

  const handleLockAdminNow = useCallback((reason = 'Admin workspace locked manually.') => {
    setAdminLocked(true);
    setAdminLockReason(reason);
    setLastReauthAt(null);
    setIdleSecondsLeft(null);
    setAdminGateError('');
  }, []);

  const handleStayActiveAdmin = useCallback(() => {
    adminLastActiveAtRef.current = Date.now();
    setIdleSecondsLeft(null);
  }, []);

  const handleUnlockAdmin = useCallback(async () => {
    setAdminUnlockBusy(true);
    setAdminGateError('');
    try {
      await reauthenticateWithVeloxGoogle();
      const now = Date.now();
      setLastReauthAt(now);
      adminLastActiveAtRef.current = now;
      setAdminLocked(false);
      setAdminLockReason('');
      setIdleSecondsLeft(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user') && !msg.includes('cancelled-popup-request')) {
        setAdminGateError(
          formatFriendlyFirestoreError(err, 'Google re-verification failed. Try again.')
        );
      }
    } finally {
      setAdminUnlockBusy(false);
    }
  }, []);

  const handleSwitchAdminAccount = useCallback(async () => {
    setAdminGateError('');
    try {
      await handleSignOutAndWipe();
      await handleVeloxSignIn();
    } catch (err) {
      setAdminGateError(
        formatFriendlyFirestoreError(err, 'Unable to switch Google accounts right now.')
      );
    }
  }, [handleSignOutAndWipe, handleVeloxSignIn]);

  // Inactivity auto-lock while viewing unlocked Admin Access Panel
  useEffect(() => {
    if (activeTab !== 'admin' || !hasAdminAccess || !adminUser || adminLocked) {
      setIdleSecondsLeft(null);
      return;
    }
    adminLastActiveAtRef.current = Date.now();
    const bumpActivity = () => {
      adminLastActiveAtRef.current = Date.now();
    };
    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'wheel',
      'touchstart',
    ];
    for (const evt of events) {
      window.addEventListener(evt, bumpActivity, { passive: true });
    }
    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, bumpActivity);
      }
    };
  }, [activeTab, hasAdminAccess, adminUser, adminLocked]);

  useEffect(() => {
    if (activeTab !== 'admin' || !hasAdminAccess || !adminUser || adminLocked) return;
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - adminLastActiveAtRef.current;
      const remainingSec = Math.max(0, Math.ceil((ADMIN_IDLE_TIMEOUT_MS - elapsed) / 1000));
      if (remainingSec <= 0) {
        handleLockAdminNow('Admin session auto-locked after 10 minutes of inactivity.');
      } else if (remainingSec <= ADMIN_IDLE_WARN_SEC) {
        setIdleSecondsLeft(remainingSec);
      } else {
        setIdleSecondsLeft(null);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeTab, hasAdminAccess, adminUser, adminLocked, handleLockAdminNow]);
  const [autoNext, setAutoNext] = useState<boolean>(() => {
    try {
      const unified = localStorage.getItem('velox_auto_next');
      if (unified !== null) return unified === 'true';
      const legacyQueue = localStorage.getItem('velox_queue_auto_advance');
      if (legacyQueue !== null) return JSON.parse(legacyQueue) === true;
      const legacyUpNext = localStorage.getItem('velox_yt_upnext_autoplay');
      if (legacyUpNext !== null) return legacyUpNext === 'true';
      return true;
    } catch {
      return true;
    }
  });
  const [offlineRecords, setOfflineRecords] = useState<OfflineVideoRecord[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<string[]>(() =>
    loadValidatedStorage(OFFLINE_QUEUE_STORAGE_KEY, OfflineQueueSchema, [])
  );
  const [runtimeError, setRuntimeError] = useState<string>('');

  // Catch unexpected asynchronous errors outside React's render lifecycle
  useEffect(() => {
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
            ? reason
            : '';
      // Ignore user-aborted fetches and benign browser media play() promise rejections
      const lower = msg.toLowerCase();
      if (
        !msg ||
        lower.includes('aborterror') ||
        lower.includes('the operation was aborted') ||
        lower.includes('notallowederror') ||
        lower.includes('resizeobserver')
      ) {
        return;
      }
      setRuntimeError(msg.slice(0, 220));
      reportCrash({
        source: 'unhandled-rejection',
        errorText: msg.slice(0, 260),
        stack: reason instanceof Error ? reason.stack : undefined,
      });
    };
    const onWindowError = (event: ErrorEvent) => {
      const msg = event.message || '';
      if (!msg || msg.toLowerCase().includes('resizeobserver')) return;
      if (event.filename && !event.filename.includes(window.location.origin)) return;
      setRuntimeError(msg.slice(0, 220));
      reportCrash({
        source: 'window-error',
        errorText: msg.slice(0, 260),
        stack: event.error instanceof Error ? event.error.stack : undefined,
      });
    };
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    window.addEventListener('error', onWindowError);
    return () => {
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
      window.removeEventListener('error', onWindowError);
    };
  }, []);

  const refreshOfflineRecords = useCallback(async () => {
    const list = await listOfflineVideos();
    setOfflineRecords(list);
  }, []);

  useEffect(() => {
    void refreshOfflineRecords();
    const onVaultChange = () => {
      void refreshOfflineRecords();
    };
    window.addEventListener('velox:vault-lock-change', onVaultChange);
    return () => window.removeEventListener('velox:vault-lock-change', onVaultChange);
  }, [refreshOfflineRecords]);

  useEffect(() => {
    if (suppressCrossTabWriteRef.current) return;
    saveVeloxSettings(appSettings);
  }, [appSettings]);

  useEffect(() => {
    if (suppressCrossTabWriteRef.current) return;
    safeSetStorageItem('velox_auto_next', String(autoNext));
  }, [autoNext]);

  useEffect(() => {
    if (suppressCrossTabWriteRef.current) return;
    safeSetStorageItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(offlineQueue));
  }, [offlineQueue]);

  const handleClearOfflineDownloads = useCallback(() => {
    if (offlineRecords.length === 0 && offlineQueue.length === 0) return;
    const prevRecords = [...offlineRecords];
    const prevQueue = [...offlineQueue];
    void createRestorePoint('Pre-clear vault');
    runWithUndo({
      id: 'clear-offline-vault',
      title: `Cleared ${prevRecords.length} offline video${prevRecords.length === 1 ? '' : 's'}`,
      description: 'Offline files will be deleted in 6 seconds.',
      onApply: () => {
        setOfflineRecords([]);
        setOfflineQueue([]);
      },
      onUndo: () => {
        setOfflineRecords(prevRecords);
        setOfflineQueue(prevQueue);
      },
      onCommit: () => {
        void clearAllOfflineVideos();
      },
    });
  }, [offlineRecords, offlineQueue]);

  useEffect(() => {
    if (suppressCrossTabWriteRef.current) return;
    safeSetStorageItem('velox_presets', JSON.stringify(presets));
  }, [presets]);

  useEffect(() => {
    if (suppressCrossTabWriteRef.current) return;
    safeSetStorageItem('velox_rules', JSON.stringify(rules));
  }, [rules]);

  useEffect(() => {
    if (suppressCrossTabWriteRef.current) return;
    safeSetStorageItem('velox_injector_config', JSON.stringify(injectorConfig));
  }, [injectorConfig]);

  useEffect(() => {
    if (suppressCrossTabWriteRef.current) return;
    safeSetStorageItem(APP_WATCH_HISTORY_STORAGE_KEY, JSON.stringify(appHistory));
  }, [appHistory]);

  useEffect(() => {
    if (suppressCrossTabWriteRef.current) return;
    safeSetStorageItem(APP_WATCH_HISTORY_RECORDING_KEY, String(recordAppHistory));
  }, [recordAppHistory]);

  // Surface storage quota/write errors as a throttled warning toast
  useEffect(() => {
    const onStorageError = (ev: Event) => {
      const detail = (ev as CustomEvent<{ key?: string; reason?: string }>).detail;
      notifyToast({
        kind: 'warning',
        title: 'Unable to save changes locally',
        description: detail?.reason
          ? `${detail.reason}. Check Settings → Storage Health.`
          : 'Browser storage may be full. Check Settings → Storage Health.',
        durationMs: 6000,
      });
    };
    window.addEventListener('velox:storage-write-error', onStorageError);
    return () => window.removeEventListener('velox:storage-write-error', onStorageError);
  }, []);

  // Track active tab for recovery reports & session restore, plus per-tab scroll position
  useEffect(() => {
    setDiagnosticContext({ activeTab });
    addBreadcrumb('nav', `Switched to ${activeTab}`);
    if (activeTab !== 'admin') {
      saveSessionPatch({ activeTab });
    }
    const savedScroll = savedSessionRef.current?.scrollByTab?.[activeTab];
    if (typeof savedScroll === 'number' && savedScroll > 0) {
      const t = window.setTimeout(() => {
        window.scrollTo({ top: savedScroll, behavior: 'auto' });
      }, 60);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [activeTab]);

  useEffect(() => {
    let timerId: number | null = null;
    const persistScroll = () => {
      if (activeTab === 'admin') return;
      const y = Math.round(window.scrollY || 0);
      if (savedSessionRef.current) {
        savedSessionRef.current.scrollByTab = {
          ...savedSessionRef.current.scrollByTab,
          [activeTab]: y,
        };
      }
      saveSessionPatch({ activeTab, scrollTab: activeTab, scrollY: y });
    };
    const onScroll = () => {
      if (timerId !== null) return;
      timerId = window.setTimeout(() => {
        timerId = null;
        persistScroll();
      }, 600);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', persistScroll);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', persistScroll);
    };
  }, [activeTab]);

  // Share state live across open tabs via storage event + reload on restore point rollback
  useEffect(() => {
    const reloadKey = (key: string | null) => {
      suppressCrossTabWriteRef.current = true;
      try {
        if (!key || key === 'velox_app_settings') {
          setAppSettings(loadVeloxSettings());
        }
        if (!key || key === VELOX_THEME_STORAGE_KEY) {
          const saved = localStorage.getItem(VELOX_THEME_STORAGE_KEY) as VeloxThemeId | null;
          if (saved && VELOX_THEMES.some((t) => t.id === saved)) {
            setThemeId(saved);
          }
        }
        if (!key || key === VELOX_EYE_COMFORT_KEY) {
          setEyeComfortDim(localStorage.getItem(VELOX_EYE_COMFORT_KEY) === 'true');
        }
        if (!key || key === 'velox_presets') {
          const nextPresets = loadValidatedStorage('velox_presets', SpeedPresetsArraySchema, []);
          if (nextPresets.length > 0) setPresets(nextPresets);
        }
        if (!key || key === 'velox_rules') {
          setRules(loadValidatedStorage('velox_rules', SiteRulesArraySchema, []));
        }
        if (!key || key === 'velox_injector_config') {
          setInjectorConfig((prev) =>
            loadValidatedStorage('velox_injector_config', InjectorConfigSchema, prev)
          );
        }
        if (!key || key === OFFLINE_QUEUE_STORAGE_KEY) {
          setOfflineQueue(loadValidatedStorage(OFFLINE_QUEUE_STORAGE_KEY, OfflineQueueSchema, []));
        }
        if (!key || key === APP_WATCH_HISTORY_STORAGE_KEY) {
          setAppHistory(loadValidatedStorage(APP_WATCH_HISTORY_STORAGE_KEY, WatchHistoryArraySchema, []));
        }
        if (!key || key === 'velox_auto_next') {
          const raw = localStorage.getItem('velox_auto_next');
          if (raw === 'true' || raw === 'false') setAutoNext(raw === 'true');
        }
      } finally {
        window.setTimeout(() => {
          suppressCrossTabWriteRef.current = false;
        }, 0);
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key) reloadKey(e.key);
    };
    const onSnapshotRestored = () => {
      reloadKey(null);
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('velox:snapshot-restored', onSnapshotRestored);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('velox:snapshot-restored', onSnapshotRestored);
    };
  }, []);

  const handleUpdateInjectorConfig = (next: InjectorConfig) => {
    if (next.autoPictureInPicture !== injectorConfig.autoPictureInPicture) {
      safeSetStorageItem('velox_auto_pip_user_set', '1');
    }
    setInjectorConfig(next);
  };

  const handleToggleAutoPictureInPicture = () => {
    safeSetStorageItem('velox_auto_pip_user_set', '1');
    setInjectorConfig((prev) => ({
      ...prev,
      autoPictureInPicture: !prev.autoPictureInPicture,
    }));
  };

  const handleSavePreset = (speed: number) => {
    const rounded = Math.round(speed * 100) / 100;
    if (presets.some((p) => Math.abs(p.speed - rounded) < 0.01)) return;
    const label = rounded >= 10 ? `${rounded.toFixed(0)}x` : `${rounded.toFixed(1)}x`;
    setPresets((prev) =>
      [...prev, { id: `p-${Date.now()}`, label, speed: rounded }].sort(
        (a, b) => a.speed - b.speed
      )
    );
  };

  const handleDeletePreset = (id: string) => {
    const removed = presets.find((p) => p.id === id);
    setPresets((prev) => prev.filter((p) => p.id !== id));
    if (removed) {
      notifyToast({
        kind: 'info',
        title: `Removed ${removed.label} preset`,
        action: {
          label: 'Undo',
          onClick: () =>
            setPresets((prev) =>
              prev.some((p) => p.id === removed.id)
                ? prev
                : [...prev, removed].sort((a, b) => a.speed - b.speed)
            ),
        },
      });
    }
  };

  const handleRestoreDefaultPresets = () => {
    setPresets(DEFAULT_PRESETS);
  };

  const handleApplyPresetBundle = (bundle: SpeedPreset[]) => {
    setPresets(bundle);
  };

  const handleToggleRule = (id: string) => {
    setRules((prev) =>
      prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
    );
  };

  const handleUpdateRuleSpeed = (id: string, speed: number) => {
    setRules((prev) =>
      prev.map((r) => (r.id === id ? { ...r, defaultSpeed: speed } : r))
    );
  };

  const handleToggleRuleOption = (
    id: string,
    field: 'preservePitch' | 'antiResetGuard' | 'hybridFrameBridge' | 'vocalCompressor'
  ) => {
    setRules((prev) =>
      prev.map((r) => (r.id === id ? { ...r, [field]: !r[field] } : r))
    );
  };

  const handleAddRule = (domain: string, name: string, defaultSpeed: number) => {
    setRules((prev) => [
      {
        id: `r-${Date.now()}`,
        domain,
        name,
        defaultSpeed,
        preservePitch: true,
        antiResetGuard: true,
        hybridFrameBridge: true,
        vocalCompressor: true,
        enabled: true,
      },
      ...prev,
    ]);
  };

  const handleDeleteRule = (id: string) => {
    const removed = rules.find((r) => r.id === id);
    setRules((prev) => prev.filter((r) => r.id !== id));
    if (removed) {
      notifyToast({
        kind: 'info',
        title: `Deleted rule for ${removed.domain}`,
        action: {
          label: 'Undo',
          onClick: () =>
            setRules((prev) => (prev.some((r) => r.id === removed.id) ? prev : [removed, ...prev])),
        },
      });
    }
  };

  const handleRestoreDefaultRules = () => {
    setRules(DEFAULT_RULES);
  };

  const handleMergeGlobalRulesToLocal = (incomingRules: SiteRule[]) => {
    setRules((prev) => {
      const byDomain = new Map(prev.map((r) => [r.domain.toLowerCase(), r]));
      for (const item of incomingRules) {
        byDomain.set(item.domain.toLowerCase(), item);
      }
      return Array.from(byDomain.values());
    });
  };

  const navItems: { id: AppTab; label: string; mobileLabel: string; icon: React.ReactNode }[] = [
    {
      id: 'studio',
      label: 'Speed Lab',
      mobileLabel: 'Speed',
      icon: <Gauge className="w-5 h-5" />,
    },
    ...(globalConfig.multiSyncEnabled || hasAdminAccess
      ? [
          {
            id: 'multisync' as AppTab,
            label: 'Multi-Sync',
            mobileLabel: 'Sync',
            icon: <Columns2 className="w-5 h-5" />,
          },
        ]
      : []),
    {
      id: 'history',
      label: appHistory.length > 0 ? `History (${appHistory.length})` : 'History',
      mobileLabel: 'History',
      icon: <History className="w-5 h-5" />,
    },
    {
      id: 'bridge',
      label: 'Bridge',
      mobileLabel: 'Bridge',
      icon: <Layers className="w-5 h-5" />,
    },
    {
      id: 'sites',
      label: 'Sites',
      mobileLabel: 'Sites',
      icon: <Globe className="w-5 h-5" />,
    },
    {
      id: 'guide',
      label: 'Guide',
      mobileLabel: 'Guide',
      icon: <BookOpen className="w-5 h-5" />,
    },
    {
      id: 'security',
      label: 'Security',
      mobileLabel: 'Security',
      icon: <Shield className="w-5 h-5" />,
    },
    {
      id: 'settings',
      label: 'Settings',
      mobileLabel: 'Settings',
      icon: <Settings className="w-5 h-5" />,
    },
    ...(hasAdminAccess
      ? [
          {
            id: 'admin' as AppTab,
            label: 'Admin',
            mobileLabel: 'Admin',
            icon: <ShieldCheck className="w-5 h-5" />,
          },
        ]
      : []),
  ];

  const mobilePrimaryIds: AppTab[] = ['studio', 'history', 'sites', 'settings'];
  const mobilePrimaryItems = mobilePrimaryIds
    .map((id) => navItems.find((item) => item.id === id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const mobileOverflowItems = navItems.filter((item) => !mobilePrimaryIds.includes(item.id));
  const isOverflowTabActive = mobileOverflowItems.some((item) => item.id === activeTab);

  return (
    <TooltipProvider>
      <ToastProvider>
        <PointerGlowHost
          enabled={appSettings.pointerGlowEnabled}
          reducedMotion={appSettings.uiReducedMotion}
        />
        <div className="vx-app-shell min-h-dvh bg-[#07080D] text-[#E6F1FF] flex flex-col">
          {/* Keyboard skip link visible on first Tab press */}
          <a
            href="#velox-player"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('studio');
              window.requestAnimationFrame(() => {
                window.requestAnimationFrame(() => {
                  const target = document.getElementById('velox-player');
                  if (target) {
                    target.focus({ preventScroll: false });
                    target.scrollIntoView({ block: 'nearest', behavior: 'auto' });
                  }
                });
              });
            }}
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[120] focus:inline-flex focus:items-center focus:min-h-[40px] focus:px-4 focus:rounded-lg focus:bg-[var(--vx-accent)] focus:text-[var(--vx-accent-contrast)] focus:text-xs focus:font-bold focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-white/70"
          >
            Skip to player
          </a>
          {/* Page-wide cinematic color wash (stops cleanly at header bottom border) */}
          <div
            aria-hidden="true"
            className="vx-cinema-wash"
            data-active={
              appSettings.cinematicWashEnabled &&
              effectiveThemeId !== 'high-contrast' &&
              !appSettings.uiReducedMotion
                ? 'true'
                : 'false'
            }
          />
          {/* Top Bar: Strictly 3 balanced zones (auto-hides on scroll down under 768px) */}
          <header
            ref={headerRef}
            onFocusCapture={() => setHeaderFocusWithin(true)}
            onBlurCapture={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setHeaderFocusWithin(false);
              }
            }}
            className={`vx-header-glass vx-header-auto-hide sticky top-0 z-30 h-12 ${
              appSettings.compactHeaderEnabled ? 'md:h-12' : 'md:h-16'
            } ${
              headerHiddenOnMobile ? 'vx-header-hidden-mobile' : ''
            } bg-[#07080D]/88 backdrop-blur-md border-b border-[#202C45]`}
          >
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 lg:gap-8">
          <a
            href="#studio"
            onClick={(e) => {
              e.preventDefault();
              runSharedElementTransition(
                () => setActiveTab('studio'),
                appSettings.uiReducedMotion
              );
            }}
            className="inline-flex items-center whitespace-nowrap shrink-0"
          >
            <VeloxBrandMark size={30} showWordmark wordmarkClassName="text-lg md:text-xl tracking-[0.12em]" />
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-2.5 lg:gap-5 overflow-x-auto"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    runSharedElementTransition(
                      () => setActiveTab(item.id),
                      appSettings.uiReducedMotion
                    )
                  }
                  className={`min-h-[44px] px-2 font-display text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isActive
                      ? 'vx-nav-active text-[var(--vx-accent)] border-[var(--vx-accent)]'
                      : 'text-[var(--vx-text-muted)] border-transparent hover:text-[var(--vx-text)]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ServiceStatusBadge serviceStatus={serviceStatus} />
            <ThemeSwitcher
              themeId={effectiveThemeId}
              themeMode={appSettings.themeMode}
              eyeComfortDim={eyeComfortDim}
              calmModeEnabled={appSettings.calmModeEnabled}
              appSettings={appSettings}
              onSelectTheme={(id) => {
                setThemeId(id);
                if (appSettings.themeMode === 'system') {
                  setAppSettings((prev) => ({ ...prev, themeMode: 'manual' }));
                }
              }}
              onSelectThemeMode={(mode) => {
                setAppSettings((prev) => ({ ...prev, themeMode: mode }));
              }}
              onToggleEyeComfort={() => setEyeComfortDim((prev) => !prev)}
              onToggleCalmMode={() =>
                setAppSettings((prev) => ({
                  ...prev,
                  calmModeEnabled: !prev.calmModeEnabled,
                }))
              }
              onApplyLookPreset={handleApplyLookPreset}
              accentColor={userCustomization.accentColor}
              onChangeAccentColor={handleChangeAccentColor}
            />
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              title={adminUser ? `Account: ${userCustomization.displayName || adminUser.email}` : 'Sign in or create account'}
              aria-label={adminUser ? 'Open account settings' : 'Sign in or create account'}
              className="min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center border border-[#23304C] bg-[#0D111C] hover:border-[#00F0FF]/60 transition overflow-hidden"
            >
              <AccountAvatar
                displayName={userCustomization.displayName || adminUser?.displayName || adminUser?.email || 'V'}
                photoURL={userCustomization.photoURL || adminUser?.photoURL || ''}
                avatarPresetId={userCustomization.avatarPresetId}
                sizeClass="w-8 h-8"
                textClass="text-[11px]"
              />
            </button>
            <PWAInstallButton />
          </div>
        </div>
      </header>

      <OfflineBanner />

      {globalConfig.maintenanceMode && (
        <div
          role="status"
          className="bg-[#1A1604] border-b border-[#FCEE0A]/45 px-4 py-2 text-center text-xs font-medium text-[#FCEE0A]"
        >
          {globalConfig.maintenanceMessage ||
            'Scheduled maintenance is in progress. Playback controls remain available.'}
        </div>
      )}

      {/* Main Content Workspace */}
      <main
        className={`flex-1 w-full mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-24 md:pb-12 transition-[max-width] duration-200 ${
          appSettings.theaterModeEnabled && activeTab === 'studio'
            ? 'max-w-[1720px]'
            : 'max-w-7xl'
        }`}
      >
        {runtimeError && (
          <div className="mb-4">
            <ActionableErrorBanner
              error={runtimeError}
              onDismiss={() => setRuntimeError('')}
              actions={[
                {
                  label: 'Reload App',
                  onClick: () => window.location.reload(),
                  variant: 'primary',
                },
                {
                  label: 'Dismiss',
                  onClick: () => setRuntimeError(''),
                },
              ]}
            />
          </div>
        )}

        <div className={activeTab === 'studio' ? 'block' : 'hidden'}>
          <TabErrorBoundary sectionName="Speed Lab" resetKey={activeTab}>
            <Suspense fallback={<TabContentSkeleton label="Loading player workspace" />}>
              <SpeedLab
                isActiveTab={activeTab === 'studio'}
                presets={presets}
                onSavePreset={handleSavePreset}
                onDeletePreset={handleDeletePreset}
                onRestoreDefaultPresets={handleRestoreDefaultPresets}
                onApplyPresetBundle={handleApplyPresetBundle}
                onOpenBridge={() => setActiveTab('bridge')}
                onOpenSettings={() => setActiveTab('settings')}
                autoPictureInPicture={injectorConfig.autoPictureInPicture}
                onToggleAutoPictureInPicture={handleToggleAutoPictureInPicture}
                autoNext={autoNext}
                onToggleAutoNext={() => setAutoNext((prev) => !prev)}
                appSettings={appSettings}
                onUpdateAppSettings={setAppSettings}
                offlineRecords={offlineRecords}
                offlineQueue={offlineQueue}
                onSetOfflineQueue={setOfflineQueue}
                onRefreshOfflineRecords={refreshOfflineRecords}
                onUpdateAppHistory={setAppHistory}
                appHistory={appHistory}
                recordAppHistory={recordAppHistory}
                activeHistoryId={activeHistoryId}
                onSetActiveHistoryId={setActiveHistoryId}
                historyPlayRequest={historyPlayRequest}
                historyQueueRequest={historyQueueRequest}
                historyPlayNextRequest={historyPlayNextRequest}
                historyFileRequest={historyFileRequest}
                defaultUserSpeed={userCustomization.defaultSpeed}
                onQueueChange={handleQueueSnapshotFromPlayer}
                cloudQueuePayload={cloudQueuePayload}
                authUser={
                  adminUser
                    ? {
                        uid: adminUser.uid,
                        email: adminUser.email,
                        emailVerified: adminUser.emailVerified,
                        displayName: adminUser.displayName,
                      }
                    : null
                }
                senderDisplayName={userCustomization.displayName}
                onSignIn={() => void handleVeloxSignIn()}
                canCrossDeviceSync={Boolean(adminUser?.emailVerified)}
                pairedDevices={pairedDevices}
                localDeviceId={localDeviceIdRef.current}
                incomingHandoff={incomingHandoff}
                onSendToDevice={handleSendToDevice}
                onDismissHandoff={handleDismissHandoff}
                initialSessionVideo={initialSessionVideo}
              />
            </Suspense>
          </TabErrorBoundary>
        </div>

        {activeTab === 'history' && (
          <div className="vx-view-enter vx-content-reveal">
          <TabErrorBoundary
            sectionName="Watch History"
            resetKey={activeTab}
            onGoHome={() =>
              runSharedElementTransition(() => setActiveTab('studio'), appSettings.uiReducedMotion)
            }
          >
            <Suspense fallback={<TabContentSkeleton variant="history" label="Loading watch history" />}>
              <AppWatchHistoryPanel
                entries={appHistory}
                isRecording={recordAppHistory}
                animatedThumbnails={appSettings.animatedThumbnails && !appSettings.dataSaverEnabled}
                activeHistoryId={activeHistoryId}
                onToggleRecording={() => setRecordAppHistory((prev) => !prev)}
                onPlayEntry={(entry, resumeFromSaved) => {
                  runSharedElementTransition(() => {
                    setHistoryPlayRequest({ entry, resumeFromSaved, nonce: Date.now() });
                    setActiveTab('studio');
                  }, appSettings.uiReducedMotion);
                }}
                onAddEntryToQueue={(entry) => {
                  setHistoryQueueRequest({ entry, nonce: Date.now() });
                }}
                onPlayEntryNext={(entry) => {
                  setHistoryPlayNextRequest({ entry, nonce: Date.now() });
                }}
                onPickLocalFile={(file) => {
                  runSharedElementTransition(() => {
                    setHistoryFileRequest({ file, nonce: Date.now() });
                    setActiveTab('studio');
                  }, appSettings.uiReducedMotion);
                }}
                onOpenSpeedLab={() =>
                  runSharedElementTransition(() => setActiveTab('studio'), appSettings.uiReducedMotion)
                }
                onDeleteEntry={(id) => {
                  const target = appHistory.find((item) => item.id === id);
                  if (target) {
                    const key = historyKeyOf(target);
                    if (key) {
                      syncMetaRef.current.deletedHistory = mergeTombstones(
                        syncMetaRef.current.deletedHistory,
                        [{ key, deletedAt: Date.now() }]
                      );
                      saveLocalSyncMeta(syncMetaRef.current);
                    }
                  }
                  setAppHistory((prev) => prev.filter((item) => item.id !== id));
                  if (activeHistoryId === id) setActiveHistoryId(null);
                }}
                onClearHistory={() => {
                  if (appHistory.length === 0) return;
                  const prevEntries = [...appHistory];
                  const prevActiveId = activeHistoryId;
                  const prevTombstones = [...syncMetaRef.current.deletedHistory];
                  const now = Date.now();
                  const tombstones = prevEntries
                    .map((item) => ({ key: historyKeyOf(item), deletedAt: now }))
                    .filter((t) => Boolean(t.key));
                  void createRestorePoint('Pre-clear history');
                  runWithUndo({
                    id: 'clear-watch-history',
                    title: `Cleared ${prevEntries.length} history item${prevEntries.length === 1 ? '' : 's'}`,
                    description: 'Watch history cleared on this device.',
                    onApply: () => {
                      setAppHistory([]);
                      setActiveHistoryId(null);
                    },
                    onUndo: () => {
                      syncMetaRef.current.deletedHistory = prevTombstones;
                      saveLocalSyncMeta(syncMetaRef.current);
                      setAppHistory(prevEntries);
                      setActiveHistoryId(prevActiveId);
                    },
                    onCommit: () => {
                      if (tombstones.length > 0) {
                        syncMetaRef.current.deletedHistory = mergeTombstones(
                          syncMetaRef.current.deletedHistory,
                          tombstones
                        );
                        saveLocalSyncMeta(syncMetaRef.current);
                      }
                    },
                  });
                }}
                onUpdateEntryThumbnail={(id, thumbnailUrl, durationSec) => {
                  setAppHistory((prev) => {
                    let changed = false;
                    const next = prev.map((item) => {
                      if (item.id !== id) return item;
                      const nextThumb = item.thumbnailUrl || thumbnailUrl;
                      const nextDur =
                        item.durationSec > 0
                          ? item.durationSec
                          : durationSec && durationSec > 0
                            ? durationSec
                            : item.durationSec;
                      if (nextThumb === item.thumbnailUrl && nextDur === item.durationSec) {
                        return item;
                      }
                      changed = true;
                      return {
                        ...item,
                        thumbnailUrl: nextThumb,
                        durationSec: nextDur,
                      };
                    });
                    return changed ? next : prev;
                  });
                }}
              />
            </Suspense>
          </TabErrorBoundary>
          </div>
        )}

        {activeTab === 'multisync' && (
          <div className="vx-view-enter">
          <TabErrorBoundary
            sectionName="Multi-Sync"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
            <Suspense fallback={<TabContentSkeleton variant="multisync" label="Loading multi-sync" />}>
              <MultiVideoSyncView
                onOpenWatchRoom={() => {
                  setActiveTab('studio');
                  window.setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('velox:open-watch-room'));
                  }, 60);
                }}
              />
            </Suspense>
          </TabErrorBoundary>
          </div>
        )}

        {activeTab === 'bridge' && (
          <div className="vx-view-enter">
          <TabErrorBoundary
            sectionName="Cross-Browser Bridge"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
            <Suspense fallback={<TabContentSkeleton label="Loading cross-browser bridge" />}>
              <CrossBrowserBridge
                config={injectorConfig}
                onChangeConfig={handleUpdateInjectorConfig}
                rules={rules}
              />
            </Suspense>
          </TabErrorBoundary>
          </div>
        )}

        {activeTab === 'sites' && (
          <div className="vx-view-enter">
          <TabErrorBoundary
            sectionName="Site Rules"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
            <Suspense fallback={<TabContentSkeleton label="Loading site rules" />}>
              <SiteRulesView
                rules={rules}
                onToggleRule={handleToggleRule}
                onUpdateRuleSpeed={handleUpdateRuleSpeed}
                onToggleRuleOption={handleToggleRuleOption}
                onAddRule={handleAddRule}
                onDeleteRule={handleDeleteRule}
                onRestoreDefaults={handleRestoreDefaultRules}
              />
            </Suspense>
          </TabErrorBoundary>
          </div>
        )}

        {activeTab === 'guide' && (
          <div className="vx-view-enter">
          <TabErrorBoundary
            sectionName="Setup Guide"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
            <Suspense fallback={<TabContentSkeleton variant="guide" label="Loading setup guide" />}>
              <SetupGuideView
                onReplayWelcomeTour={() => {
                  resetWelcomeTourSeen();
                  setWelcomeTourOpen(true);
                }}
                onOpenWhatsNew={() => setWhatsNewOpen(true)}
              />
            </Suspense>
          </TabErrorBoundary>
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="vx-view-enter">
          <TabErrorBoundary
            sectionName="Settings"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
            <Suspense fallback={<TabContentSkeleton variant="settings" label="Loading settings" />}>
              <SettingsView
                settings={appSettings}
                onUpdateSettings={setAppSettings}
                injectorConfig={injectorConfig}
                onUpdateInjectorConfig={handleUpdateInjectorConfig}
                autoNext={autoNext}
                onToggleAutoNext={() => setAutoNext((prev) => !prev)}
                recordAppHistory={recordAppHistory}
                onToggleRecordAppHistory={() => setRecordAppHistory((prev) => !prev)}
                themeId={themeId}
                eyeComfortDim={eyeComfortDim}
                onSelectTheme={setThemeId}
                onToggleEyeComfort={() => setEyeComfortDim((prev) => !prev)}
                offlineCount={offlineRecords.length}
                offlineTotalBytes={offlineRecords.reduce((acc, r) => acc + (r.sizeBytes || 0), 0)}
                onClearOfflineDownloads={() => handleClearOfflineDownloads()}
                onNavigateTab={setActiveTab}
                accentColor={userCustomization.accentColor}
                defaultSpeed={userCustomization.defaultSpeed}
                onChangeAccentColor={handleChangeAccentColor}
                onChangeDefaultSpeed={handleChangeDefaultSpeed}
                presets={presets}
                onUpdatePresets={setPresets}
                onRestoreDefaultPresets={handleRestoreDefaultPresets}
                onImportBackup={handleImportBackup}
                onResetAllCustomization={handleResetAllCustomization}
                onApplyLookPreset={handleApplyLookPreset}
                accountSlot={
                  <div className="space-y-4">
                    <AccountCloudCard
                      authReady={authReady}
                      email={adminUser?.email ?? null}
                      emailVerified={Boolean(adminUser?.emailVerified)}
                      displayName={adminUser?.displayName ?? null}
                      photoURL={adminUser?.photoURL ?? null}
                      profile={adminProfile}
                      effectiveRole={effectiveRole}
                      hasAdminAccess={hasAdminAccess}
                      signingIn={signingIn}
                      authError={authError}
                      onClearAuthError={() => setAuthError('')}
                      syncStatus={syncStatus}
                      lastSyncedAt={lastSyncedAt}
                      customization={userCustomization}
                      onSignInGoogle={() => void handleVeloxSignIn()}
                      onSignUpEmail={handleVeloxSignUpEmail}
                      onSignInEmail={handleVeloxSignInEmail}
                      onResetPassword={handleVeloxResetPassword}
                      onResendVerification={handleVeloxResendVerification}
                      onCheckVerification={handleVeloxCheckVerification}
                      onSaveCustomization={handleSaveUserCustomization}
                      onSyncNow={handleSyncNow}
                      onSignOut={() => void handleSignOutAndWipe()}
                      onOpenSecurityCenter={() => setActiveTab('security')}
                      onOpenAdmin={() => setActiveTab('admin')}
                      signOutNotice={signOutNotice}
                      syncCounts={{
                        queue: (syncedQueueSnapshot || []).length,
                        queueLimit: MAX_SYNC_QUEUE,
                        history: appHistory.length,
                        historyLimit: MAX_SYNC_HISTORY,
                        presets: presets.length,
                        presetsLimit: MAX_SYNC_PRESETS,
                      }}
                    />
                    <DeviceSyncPanel
                      isVerifiedSignedIn={Boolean(adminUser?.emailVerified)}
                      email={adminUser?.email ?? null}
                      liveSyncEnabled={appSettings.liveDeviceSyncEnabled}
                      onToggleLiveSync={(enabled) =>
                        setAppSettings((prev) => ({
                          ...prev,
                          liveDeviceSyncEnabled: enabled,
                        }))
                      }
                      pairedDevices={pairedDevices}
                      localDeviceId={localDeviceIdRef.current}
                      onRenameDevice={handleRenameDevice}
                      onRemoveDevice={handleRemoveDevice}
                      onSyncNow={handleSyncNow}
                      highlightPairing={pairHighlightActive}
                    />
                  </div>
                }
              />
            </Suspense>
          </TabErrorBoundary>
          </div>
        )}

        {activeTab === 'security' && (
          <div className="vx-view-enter">
          <TabErrorBoundary
            sectionName="Account Security Center"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
            <Suspense fallback={<TabContentSkeleton variant="settings" label="Loading security center" />}>
              <AccountSecurityCenterView
                userUid={adminUser?.uid ?? null}
                email={adminUser?.email ?? null}
                emailVerified={Boolean(adminUser?.emailVerified)}
                displayName={userCustomization.displayName || adminUser?.displayName || null}
                effectiveRole={effectiveRole}
                onResendVerification={handleVeloxResendVerification}
                onCheckVerification={handleVeloxCheckVerification}
                onSignOutEverywhere={handleSignOutAndWipe}
                onClearAllLocalData={handleClearAllLocalData}
                onOpenAdmin={hasAdminAccess ? () => setActiveTab('admin') : undefined}
                onVaultChanged={() => void refreshOfflineRecords()}
              />
            </Suspense>
          </TabErrorBoundary>
          </div>
        )}

        {activeTab === 'admin' && (
          <div className="vx-view-enter">
          <TabErrorBoundary
            sectionName="Admin Access Panel"
            resetKey={`${activeTab}-${adminLocked ? 'locked' : 'open'}`}
            onGoHome={() => setActiveTab('studio')}
          >
            {!authReady ? (
              <AdminAccessGate
                mode="loading"
                userEmail={null}
                effectiveRole={effectiveRole}
                busy={false}
                errorMsg=""
                onSignIn={() => void handleVeloxSignIn()}
                onUnlock={() => void handleUnlockAdmin()}
                onSwitchAccount={() => void handleSwitchAdminAccount()}
                onSignOut={() => void handleSignOutAndWipe()}
                onReturnToPlayer={() => setActiveTab('studio')}
              />
            ) : !adminUser ? (
              <AdminAccessGate
                mode="signed-out"
                userEmail={null}
                effectiveRole={effectiveRole}
                busy={signingIn}
                errorMsg={adminGateError || authError}
                onSignIn={() => void handleVeloxSignIn()}
                onUnlock={() => void handleUnlockAdmin()}
                onSwitchAccount={() => void handleSwitchAdminAccount()}
                onSignOut={() => void handleSignOutAndWipe()}
                onReturnToPlayer={() => setActiveTab('studio')}
              />
            ) : !hasAdminAccess || !isStaffRole(effectiveRole) ? (
              <AdminAccessGate
                mode="restricted"
                userEmail={adminUser.email || null}
                effectiveRole={effectiveRole}
                busy={signingIn}
                errorMsg={adminGateError || authError}
                onSignIn={() => void handleVeloxSignIn()}
                onUnlock={() => void handleUnlockAdmin()}
                onSwitchAccount={() => void handleSwitchAdminAccount()}
                onSignOut={() => void handleSignOutAndWipe()}
                onReturnToPlayer={() => setActiveTab('studio')}
              />
            ) : adminLocked ? (
              <AdminAccessGate
                mode="locked"
                userEmail={adminUser.email || null}
                effectiveRole={effectiveRole}
                busy={adminUnlockBusy}
                errorMsg={adminGateError}
                lockReason={adminLockReason}
                onSignIn={() => void handleVeloxSignIn()}
                onUnlock={() => void handleUnlockAdmin()}
                onSwitchAccount={() => void handleSwitchAdminAccount()}
                onSignOut={() => void handleSignOutAndWipe()}
                onReturnToPlayer={() => setActiveTab('studio')}
              />
            ) : (
              <Suspense fallback={<TabContentSkeleton variant="admin" label="Loading admin panel" />}>
                <AdminPanelView
                  actorUid={adminUser.uid}
                  actorEmail={(adminUser.email || '').toLowerCase()}
                  actorRole={effectiveRole}
                  globalConfig={globalConfig}
                  lastReauthAt={lastReauthAt}
                  idleSecondsLeft={idleSecondsLeft}
                  onReauthVerified={setLastReauthAt}
                  onStayActive={handleStayActiveAdmin}
                  onLockNow={() => handleLockAdminNow('Admin workspace locked manually.')}
                  onGlobalConfigChange={setGlobalConfig}
                  onMergeGlobalRulesToLocal={handleMergeGlobalRulesToLocal}
                />
              </Suspense>
            )}
          </TabErrorBoundary>
          </div>
        )}
      </main>

      {/* Mobile "More" Drawer Sheet (unified AppDialog frame) */}
      <AppDialog
        open={mobileMoreOpen}
        onClose={() => setMobileMoreOpen(false)}
        size="sm"
        title="More Tools"
      >
        <div className="grid grid-cols-2 gap-2.5">
          {mobileOverflowItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMoreOpen(false);
                }}
                className={`rounded-xl min-h-[52px] px-3.5 flex items-center gap-3 border text-left transition-colors ${
                  isActive
                    ? 'bg-[#00F0FF]/12 border-[#00F0FF]/55 text-[#00F0FF]'
                    : 'bg-[#111624] border-[#22304C] text-[#E6F1FF] hover:border-[#00F0FF]/45'
                }`}
              >
                <span className="shrink-0">{item.icon}</span>
                <span className="text-xs font-semibold truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </AppDialog>

      {/* Mobile Fixed 5-Slot Bottom Thumb Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[#07080D]/95 backdrop-blur-md border-t border-[#00F0FF]/20 pb-safe"
      >
        <div className="grid grid-cols-5 h-full max-w-lg mx-auto">
          {mobilePrimaryItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  setActiveTab(item.id);
                }}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  isActive ? 'vx-mobile-nav-active text-[#00F0FF]' : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                {item.icon}
                {appSettings.showMobileNavLabels && (
                  <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">
                    {item.mobileLabel}
                  </span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMoreOpen((prev) => !prev)}
            aria-expanded={mobileMoreOpen}
            aria-label="More navigation options"
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              mobileMoreOpen || isOverflowTabActive
                ? 'vx-mobile-nav-active text-[#00F0FF]'
                : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            <MoreHorizontal className="w-5 h-5" />
            {appSettings.showMobileNavLabels && (
              <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">
                More
              </span>
            )}
          </button>
        </div>
      </nav>
          <SafeLinkGuardModal />
          <SwUpdateBanner />
          <WelcomeTourModal
            open={welcomeTourOpen}
            onClose={() => {
              markWelcomeTourSeen();
              setWelcomeTourOpen(false);
              if (pendingWhatsNewAfterTourRef.current) {
                pendingWhatsNewAfterTourRef.current = false;
                window.setTimeout(() => setWhatsNewOpen(true), 220);
              }
            }}
          />
          <WhatsNewModal
            open={whatsNewOpen}
            onClose={() => {
              markWhatsNewSeen();
              setWhatsNewOpen(false);
            }}
          />
        </div>
      </ToastProvider>
    </TooltipProvider>
  );
}
