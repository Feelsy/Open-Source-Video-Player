import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Columns2, Gauge, Globe, History, Layers, Settings, ShieldCheck } from 'lucide-react';
import {
  AppTab,
  InjectorConfig,
  OfflineVideoRecord,
  SiteRule,
  SpeedPreset,
  VeloxAppSettings,
  VeloxThemeId,
  WatchHistoryEntry,
} from './types';
import {
  APP_WATCH_HISTORY_RECORDING_KEY,
  APP_WATCH_HISTORY_STORAGE_KEY,
} from './utils/appWatchHistory';
import { loadVeloxSettings, saveVeloxSettings } from './utils/appSettings';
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
  WatchHistoryArraySchema,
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
import { AppWatchHistoryPanel } from './components/AppWatchHistoryPanel';
import { CrossBrowserBridge } from './components/CrossBrowserBridge';
import { MultiVideoSyncView } from './components/MultiVideoSyncView';
import { SettingsView } from './components/SettingsView';
import { SiteRulesView } from './components/SiteRulesView';
import { SetupGuideView } from './components/SetupGuideView';
import { ActionableErrorBanner, TabErrorBoundary } from './components/StateViews';
import { AccountCloudCard } from './components/AccountCloudCard';
import { AdminPanelView } from './components/AdminPanelView';
import { useVeloxAdminAuth } from './hooks/useVeloxAdminAuth';
import { isStaffRole } from './utils/adminService';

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

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('studio');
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

  const [appHistory, setAppHistory] = useState<WatchHistoryEntry[]>(() =>
    loadValidatedStorage(APP_WATCH_HISTORY_STORAGE_KEY, WatchHistoryArraySchema, [])
  );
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

  const [appSettings, setAppSettings] = useState<VeloxAppSettings>(() => loadVeloxSettings());
  const {
    authReady,
    user: adminUser,
    profile: adminProfile,
    effectiveRole,
    hasAdminAccess,
    authError,
    signingIn,
    globalConfig,
    setGlobalConfig,
    signIn: handleVeloxSignIn,
    signOut: handleVeloxSignOut,
  } = useVeloxAdminAuth();

  useEffect(() => {
    if (authReady && activeTab === 'admin' && !hasAdminAccess) {
      setActiveTab('studio');
    }
  }, [authReady, activeTab, hasAdminAccess]);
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
      label: appHistory.length > 0 ? `History (${appHistory.length})` : 'Watch History',
      mobileLabel: 'History',
      icon: <History className="w-5 h-5" />,
    },
    {
      id: 'bridge',
      label: 'Cross-Browser',
      mobileLabel: 'Bridge',
      icon: <Layers className="w-5 h-5" />,
    },
    {
      id: 'sites',
      label: 'Site Rules',
      mobileLabel: 'Sites',
      icon: <Globe className="w-5 h-5" />,
    },
    {
      id: 'guide',
      label: 'Setup Guide',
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

  const mobileNavGridClass =
    navItems.length >= 8
      ? 'grid-cols-8'
      : navItems.length === 7
        ? 'grid-cols-7'
        : 'grid-cols-6';

  return (
    <div className="vx-app-shell min-h-dvh bg-[#07080D] text-[#E6F1FF] flex flex-col">
      {/* Top Bar: Strictly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 h-11 md:h-16 bg-[#07080D]/88 backdrop-blur-md border-b border-[#202C45]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <a
            href="#studio"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('studio');
            }}
            className="inline-flex items-center gap-2 font-display text-xl font-bold tracking-[0.14em] uppercase whitespace-nowrap shrink-0"
          >
            <span aria-hidden="true" className="vx-glow-magenta text-base font-bold tracking-tighter">
              //
            </span>
            <span className="vx-glow-cyan">Velox</span>
          </a>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-3.5 lg:gap-5">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`min-h-[44px] px-1.5 font-display text-xs font-semibold uppercase tracking-[0.1em] transition-colors whitespace-nowrap shrink-0 border-b-2 ${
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
            />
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
            />
          </TabErrorBoundary>
        </div>

        {activeTab === 'history' && (
          <TabErrorBoundary
            sectionName="Watch History"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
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
            />
          </TabErrorBoundary>
        )}

        {activeTab === 'multisync' && (
          <TabErrorBoundary
            sectionName="Multi-Sync"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
            <MultiVideoSyncView />
          </TabErrorBoundary>
        )}

        {activeTab === 'bridge' && (
          <TabErrorBoundary
            sectionName="Cross-Browser Bridge"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
            <CrossBrowserBridge
              config={injectorConfig}
              onChangeConfig={handleUpdateInjectorConfig}
              rules={rules}
            />
          </TabErrorBoundary>
        )}

        {activeTab === 'sites' && (
          <TabErrorBoundary
            sectionName="Site Rules"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
            <SiteRulesView
              rules={rules}
              onToggleRule={handleToggleRule}
              onUpdateRuleSpeed={handleUpdateRuleSpeed}
              onToggleRuleOption={handleToggleRuleOption}
              onAddRule={handleAddRule}
              onDeleteRule={handleDeleteRule}
              onRestoreDefaults={handleRestoreDefaultRules}
            />
          </TabErrorBoundary>
        )}

        {activeTab === 'guide' && (
          <TabErrorBoundary
            sectionName="Setup Guide"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
            <SetupGuideView />
          </TabErrorBoundary>
        )}

        {activeTab === 'settings' && (
          <TabErrorBoundary
            sectionName="Settings"
            resetKey={activeTab}
            onGoHome={() => setActiveTab('studio')}
          >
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
              accountSlot={
                <AccountCloudCard
                  authReady={authReady}
                  email={adminUser?.email ?? null}
                  displayName={adminUser?.displayName ?? null}
                  photoURL={adminUser?.photoURL ?? null}
                  profile={adminProfile}
                  effectiveRole={effectiveRole}
                  hasAdminAccess={hasAdminAccess}
                  signingIn={signingIn}
                  authError={authError}
                  onSignIn={() => void handleVeloxSignIn()}
                  onSignOut={() => void handleVeloxSignOut()}
                  onOpenAdmin={() => setActiveTab('admin')}
                />
              }
            />
          </TabErrorBoundary>
        )}

        {activeTab === 'admin' &&
          hasAdminAccess &&
          adminUser &&
          isStaffRole(effectiveRole) && (
            <TabErrorBoundary
              sectionName="Admin Access Panel"
              resetKey={activeTab}
              onGoHome={() => setActiveTab('studio')}
            >
              <AdminPanelView
                actorUid={adminUser.uid}
                actorEmail={(adminUser.email || '').toLowerCase()}
                actorRole={effectiveRole}
                globalConfig={globalConfig}
                onGlobalConfigChange={setGlobalConfig}
                onMergeGlobalRulesToLocal={handleMergeGlobalRulesToLocal}
              />
            </TabErrorBoundary>
          )}
      </main>

      {/* Mobile Fixed Bottom Thumb Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[#07080D]/95 backdrop-blur-md border-t border-[#00F0FF]/20 pb-safe"
      >
        <div className={`grid ${mobileNavGridClass} h-full max-w-lg mx-auto`}>
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  isActive ? 'text-[#00F0FF]' : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                {item.icon}
                <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
