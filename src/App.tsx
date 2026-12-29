import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Columns2, Gauge, Globe, History, Layers, MoreHorizontal, Settings, ShieldCheck, X } from 'lucide-react';
import {
  AppTab,
  CloudSyncStatus,
  InjectorConfig,
  OfflineVideoRecord,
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
import { DEFAULT_VELOX_SETTINGS, loadVeloxSettings, saveVeloxSettings } from './utils/appSettings';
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
  fetchUserSyncSnapshot,
  mergeHistoryLists,
  mergeQueueLists,
  saveUserCustomizationProfile,
  saveUserHistoryDoc,
  saveUserPreferencesDoc,
  saveUserPresetsDoc,
  saveUserQueueDoc,
} from './utils/userCloudSync';
import {
  OFFLINE_QUEUE_STORAGE_KEY,
  clearAllOfflineVideos,
  listOfflineVideos,
} from './utils/offlineVault';
import {
  InjectorConfigSchema,
  loadValidatedStorage,
  OfflineQueueSchema,
  SiteRulesArraySchema,
  SpeedPresetsArraySchema,
  WatchHistoryEntrySchema,
} from './utils/runtimeValidation';
import {
  applyVeloxTheme,
  VELOX_EYE_COMFORT_KEY,
  VELOX_THEME_STORAGE_KEY,
  VELOX_THEMES,
} from './utils/themes';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { OfflineBanner } from './components/OfflineBanner';
import { SpeedLab } from './components/SpeedLab';
import { ActionableErrorBanner, TabErrorBoundary } from './components/StateViews';
import { TabContentSkeleton } from './components/CyberSkeletons';
import { AccountAvatar, AccountCloudCard } from './components/AccountCloudCard';
import { AdminAccessGate } from './components/admin/AdminAccessGate';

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
import { useVeloxAdminAuth } from './hooks/useVeloxAdminAuth';
import { isStaffRole } from './utils/adminService';
import {
  formatFriendlyFirestoreError,
  reauthenticateWithVeloxGoogle,
} from './utils/firebaseClient';
import { isEditableEventTarget } from './utils/keyboardShortcuts';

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
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    try {
      if (window.location.hash.toLowerCase() === '#admin') return 'admin';
      const initialSettings = loadVeloxSettings();
      return initialSettings.defaultLandingTab || 'studio';
    } catch {
      return 'studio';
    }
  });
  const [mobileMoreOpen, setMobileMoreOpen] = useState<boolean>(false);

  useEffect(() => {
    if (!mobileMoreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMoreOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMoreOpen]);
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

  useEffect(() => {
    applyVeloxTheme(themeId, eyeComfortDim);
    try {
      localStorage.setItem(VELOX_THEME_STORAGE_KEY, themeId);
      localStorage.setItem(VELOX_EYE_COMFORT_KEY, String(eyeComfortDim));
    } catch {
      // Ignore storage quota errors
    }
  }, [themeId, eyeComfortDim]);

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
  const cloudHydratedUidRef = useRef<string | null>(null);
  const suppressSyncRef = useRef<boolean>(false);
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
    });
  }, [
    appSettings.uiFontScale,
    appSettings.uiDensity,
    appSettings.uiCornerStyle,
    appSettings.uiBackdropStyle,
    appSettings.uiReducedMotion,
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

  const hydrateAndMergeCloudData = useCallback(async (uid: string) => {
    setSyncStatus('loading');
    try {
      const snap = await fetchUserSyncSnapshot(uid);
      const local = latestLocalStateRef.current;
      suppressSyncRef.current = true;

      if (snap.preferences) {
        setAppSettings((prev) => ({
          ...DEFAULT_VELOX_SETTINGS,
          ...prev,
          ...snap.preferences?.settings,
        }));
        setThemeId(snap.preferences.themeId);
        setEyeComfortDim(snap.preferences.eyeComfortDim);
      } else {
        await saveUserPreferencesDoc(uid, local.appSettings, local.themeId, local.eyeComfortDim);
      }

      if (snap.presets && snap.presets.items.length > 0) {
        setPresets(snap.presets.items);
      } else {
        await saveUserPresetsDoc(uid, local.presets);
      }

      if (snap.history) {
        const mergedHistory = mergeHistoryLists(local.appHistory, snap.history.items);
        setAppHistory(mergedHistory);
        if (mergedHistory.length !== snap.history.items.length) {
          await saveUserHistoryDoc(uid, mergedHistory);
        }
      } else if (local.appHistory.length > 0) {
        await saveUserHistoryDoc(uid, local.appHistory);
      }

      const localQueue = local.syncedQueueSnapshot || [];
      if (snap.queue) {
        const mergedQueue = mergeQueueLists(localQueue, snap.queue.items);
        setSyncedQueueSnapshot(mergedQueue);
        setCloudQueuePayload({ items: mergedQueue, nonce: Date.now() });
        if (mergedQueue.length !== snap.queue.items.length) {
          await saveUserQueueDoc(uid, mergedQueue);
        }
      } else if (localQueue.length > 0) {
        await saveUserQueueDoc(uid, localQueue);
      }

      cloudHydratedUidRef.current = uid;
      setSyncStatus('synced');
      setLastSyncedAt(Date.now());
      window.setTimeout(() => {
        suppressSyncRef.current = false;
      }, 300);
    } catch {
      suppressSyncRef.current = false;
      setSyncStatus('error');
    }
  }, []);

  // Trigger initial cloud sync once a verified user signs in
  useEffect(() => {
    if (!adminUser) {
      cloudHydratedUidRef.current = null;
      setSyncStatus('signed-out');
      setLastSyncedAt(null);
      return;
    }
    if (!adminUser.emailVerified) {
      cloudHydratedUidRef.current = null;
      setSyncStatus('unverified');
      return;
    }
    if (cloudHydratedUidRef.current === adminUser.uid) return;
    void hydrateAndMergeCloudData(adminUser.uid);
  }, [adminUser, hydrateAndMergeCloudData]);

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
    const uid = adminUser.uid;
    const timer = window.setTimeout(async () => {
      setSyncStatus('syncing');
      try {
        await saveUserPreferencesDoc(uid, appSettings, themeId, eyeComfortDim);
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
      } catch {
        setSyncStatus('error');
      }
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [adminUser, appSettings, themeId, eyeComfortDim]);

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
    const uid = adminUser.uid;
    const timer = window.setTimeout(async () => {
      setSyncStatus('syncing');
      try {
        await saveUserPresetsDoc(uid, presets);
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
      } catch {
        setSyncStatus('error');
      }
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [adminUser, presets]);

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
    const uid = adminUser.uid;
    const timer = window.setTimeout(async () => {
      setSyncStatus('syncing');
      try {
        await saveUserHistoryDoc(uid, appHistory);
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
      } catch {
        setSyncStatus('error');
      }
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [adminUser, appHistory]);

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
    const uid = adminUser.uid;
    const timer = window.setTimeout(async () => {
      setSyncStatus('syncing');
      try {
        await saveUserQueueDoc(uid, syncedQueueSnapshot);
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
      } catch {
        setSyncStatus('error');
      }
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [adminUser, syncedQueueSnapshot]);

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

  const profileSyncTimerRef = useRef<number | null>(null);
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
      if (payload.themeId && VELOX_THEMES.some((t) => t.id === payload.themeId)) {
        setThemeId(payload.themeId);
      }
      if (typeof payload.eyeComfortDim === 'boolean') {
        setEyeComfortDim(payload.eyeComfortDim);
      }
      if (payload.settings) {
        setAppSettings((prev) => ({
          ...DEFAULT_VELOX_SETTINGS,
          ...prev,
          ...payload.settings,
        }));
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
  }, [queueProfileCustomizationSync]);

  const handleSyncNow = useCallback(async () => {
    if (!adminUser || !adminUser.emailVerified) return;
    await hydrateAndMergeCloudData(adminUser.uid);
  }, [adminUser, hydrateAndMergeCloudData]);

  const handleQueueSnapshotFromPlayer = useCallback((items: QueueItem[]) => {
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
      await handleVeloxSignOut();
      await handleVeloxSignIn();
    } catch (err) {
      setAdminGateError(
        formatFriendlyFirestoreError(err, 'Unable to switch Google accounts right now.')
      );
    }
  }, [handleVeloxSignOut, handleVeloxSignIn]);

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
    };
    const onWindowError = (event: ErrorEvent) => {
      const msg = event.message || '';
      if (!msg || msg.toLowerCase().includes('resizeobserver')) return;
      if (event.filename && !event.filename.includes(window.location.origin)) return;
      setRuntimeError(msg.slice(0, 220));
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
  }, [refreshOfflineRecords]);

  useEffect(() => {
    saveVeloxSettings(appSettings);
  }, [appSettings]);

  useEffect(() => {
    try {
      localStorage.setItem('velox_auto_next', String(autoNext));
    } catch {
      // Ignore storage errors
    }
  }, [autoNext]);

  useEffect(() => {
    try {
      localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(offlineQueue));
    } catch {
      // Ignore storage errors
    }
  }, [offlineQueue]);

  const handleClearOfflineDownloads = useCallback(async () => {
    await clearAllOfflineVideos();
    setOfflineRecords([]);
    setOfflineQueue([]);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('velox_presets', JSON.stringify(presets));
    } catch {
      // Ignore storage quota errors
    }
  }, [presets]);

  useEffect(() => {
    try {
      localStorage.setItem('velox_rules', JSON.stringify(rules));
    } catch {
      // Ignore storage quota errors
    }
  }, [rules]);

  useEffect(() => {
    try {
      localStorage.setItem('velox_injector_config', JSON.stringify(injectorConfig));
    } catch {
      // Ignore storage quota errors
    }
  }, [injectorConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(APP_WATCH_HISTORY_STORAGE_KEY, JSON.stringify(appHistory));
    } catch {
      // Ignore storage quota errors
    }
  }, [appHistory]);

  useEffect(() => {
    try {
      localStorage.setItem(APP_WATCH_HISTORY_RECORDING_KEY, String(recordAppHistory));
    } catch {
      // Ignore storage quota errors
    }
  }, [recordAppHistory]);

  const handleUpdateInjectorConfig = (next: InjectorConfig) => {
    if (next.autoPictureInPicture !== injectorConfig.autoPictureInPicture) {
      try {
        localStorage.setItem('velox_auto_pip_user_set', '1');
      } catch {
        // Ignore storage errors
      }
    }
    setInjectorConfig(next);
  };

  const handleToggleAutoPictureInPicture = () => {
    try {
      localStorage.setItem('velox_auto_pip_user_set', '1');
    } catch {
      // Ignore storage errors
    }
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
    setPresets((prev) => prev.filter((p) => p.id !== id));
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
    setRules((prev) => prev.filter((r) => r.id !== id));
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
    <div className="vx-app-shell min-h-dvh bg-[#07080D] text-[#E6F1FF] flex flex-col">
      {/* Top Bar: Strictly 3 balanced zones */}
      <header
        className={`vx-header-glass sticky top-0 z-30 h-12 ${
          appSettings.compactHeaderEnabled ? 'md:h-12' : 'md:h-16'
        } bg-[#07080D]/88 backdrop-blur-md border-b border-[#202C45] transition-[height] duration-150`}
      >
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 lg:gap-8">
          <a
            href="#studio"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('studio');
            }}
            className="inline-flex items-center gap-2 font-display text-lg md:text-xl font-bold tracking-[0.14em] uppercase whitespace-nowrap shrink-0"
          >
            <span aria-hidden="true" className="vx-glow-magenta text-base font-bold tracking-tighter">
              //
            </span>
            <span className="vx-glow-cyan">Velox</span>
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
                  onClick={() => setActiveTab(item.id)}
                  className={`min-h-[44px] px-2 font-display text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    isActive
                      ? 'vx-nav-active text-[#00F0FF] border-[#00F0FF]'
                      : 'text-[#8A9BB8] border-transparent hover:text-[#E6F1FF]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeSwitcher
              themeId={themeId}
              eyeComfortDim={eyeComfortDim}
              onSelectTheme={setThemeId}
              onToggleEyeComfort={() => setEyeComfortDim((prev) => !prev)}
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
            />
          </TabErrorBoundary>
        </div>

        {activeTab === 'history' && (
          <div className="vx-view-enter">
          <TabErrorBoundary
            sectionName="Watch History"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
            <Suspense fallback={<TabContentSkeleton variant="history" label="Loading watch history" />}>
              <AppWatchHistoryPanel
                entries={appHistory}
                isRecording={recordAppHistory}
                animatedThumbnails={appSettings.animatedThumbnails && !appSettings.dataSaverEnabled}
                activeHistoryId={activeHistoryId}
                onToggleRecording={() => setRecordAppHistory((prev) => !prev)}
                onPlayEntry={(entry, resumeFromSaved) => {
                  setHistoryPlayRequest({ entry, resumeFromSaved, nonce: Date.now() });
                  setActiveTab('studio');
                }}
                onAddEntryToQueue={(entry) => {
                  setHistoryQueueRequest({ entry, nonce: Date.now() });
                }}
                onPickLocalFile={(file) => {
                  setHistoryFileRequest({ file, nonce: Date.now() });
                  setActiveTab('studio');
                }}
                onOpenSpeedLab={() => setActiveTab('studio')}
                onDeleteEntry={(id) => {
                  setAppHistory((prev) => prev.filter((item) => item.id !== id));
                  if (activeHistoryId === id) setActiveHistoryId(null);
                }}
                onClearHistory={() => {
                  setAppHistory([]);
                  setActiveHistoryId(null);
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
              <MultiVideoSyncView />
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
              <SetupGuideView />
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
                onClearOfflineDownloads={() => void handleClearOfflineDownloads()}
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
                accountSlot={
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
                    onSignOut={() => void handleVeloxSignOut()}
                    onOpenAdmin={() => setActiveTab('admin')}
                  />
                }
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
                onSignOut={() => void handleVeloxSignOut()}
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
                onSignOut={() => void handleVeloxSignOut()}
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
                onSignOut={() => void handleVeloxSignOut()}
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
                onSignOut={() => void handleVeloxSignOut()}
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

      {/* Mobile "More" Drawer Sheet */}
      {mobileMoreOpen && (
        <div
          className="vx-backdrop-enter md:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            role="dialog"
            aria-label="More navigation views"
            onClick={(e) => e.stopPropagation()}
            className="vx-sheet-enter rounded-t-2xl w-full bg-[#0A0E17] border-t border-[#23304C] px-4 pt-4 pb-6 pb-safe space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-[#E6F1FF]">
                More Tools
              </h2>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Close menu"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#8A9BB8] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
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
          </div>
        </div>
      )}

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
    </div>
  );
}
