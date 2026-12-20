export interface BatterySnapshot {
  supported: boolean;
  level: number | null;
  charging: boolean | null;
}

export interface ThreadPoolPlan {
  hardwareCores: number;
  deviceMemoryGb: number | null;
  batteryLevel: number | null;
  batteryCharging: boolean | null;
  recommendedThreads: number;
  enableWorkerPool: boolean;
  profileLabel: string;
  reason: string;
}

interface NavigatorWithDeviceHints extends Navigator {
  deviceMemory?: number;
  getBattery?: () => Promise<{ level: number; charging: boolean }>;
}

export async function probeBatterySnapshot(): Promise<BatterySnapshot> {
  if (typeof navigator === 'undefined') {
    return { supported: false, level: null, charging: null };
  }
  const nav = navigator as NavigatorWithDeviceHints;
  if (typeof nav.getBattery !== 'function') {
    return { supported: false, level: null, charging: null };
  }
  try {
    const bat = await nav.getBattery();
    return {
      supported: true,
      level: Number.isFinite(bat.level) ? Math.max(0, Math.min(1, bat.level)) : null,
      charging: typeof bat.charging === 'boolean' ? bat.charging : null,
    };
  } catch {
    return { supported: false, level: null, charging: null };
  }
}

/**
 * Dynamically calculates an optimal decoding thread-pool budget from real browser
 * hardware signals (CPU cores, device memory, battery state), video resolution,
 * and bitrate to prevent unnecessary thermal throttling on laptops and mobile devices.
 */
export function computeThreadPoolPlan(params: {
  enabled: boolean;
  userMaxCap: number;
  width: number;
  height: number;
  bitrateBps: number;
  battery: BatterySnapshot;
  tabHidden?: boolean;
}): ThreadPoolPlan {
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as NavigatorWithDeviceHints;
  const hardwareCores = Math.max(
    1,
    Math.min(32, typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : 4)
  );
  const deviceMemoryGb =
    typeof nav.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)
      ? nav.deviceMemory
      : null;

  const pixels = Math.max(0, params.width) * Math.max(0, params.height);
  const is4kOrHigher = pixels >= 3840 * 2000;
  const is1440p = pixels >= 2560 * 1300;
  const isHighBitrate = params.bitrateBps >= 8_000_000;
  const isLowBattery =
    params.battery.level !== null &&
    params.battery.level <= 0.25 &&
    params.battery.charging === false;
  const isLowMemory = deviceMemoryGb !== null && deviceMemoryGb <= 4;

  const capLimit =
    params.userMaxCap > 0
      ? Math.max(1, Math.min(hardwareCores, Math.round(params.userMaxCap)))
      : Math.min(8, hardwareCores);

  if (!params.enabled) {
    const fixed = Math.max(1, Math.min(hardwareCores, capLimit));
    return {
      hardwareCores,
      deviceMemoryGb,
      batteryLevel: params.battery.level,
      batteryCharging: params.battery.charging,
      recommendedThreads: fixed,
      enableWorkerPool: fixed >= 2,
      profileLabel: 'Manual Fixed',
      reason: 'Dynamic scaling disabled',
    };
  }

  let target = Math.min(4, capLimit);
  let profileLabel = 'Balanced';
  let reason = 'Standard resolution & power headroom';

  if (params.tabHidden) {
    target = 1;
    profileLabel = 'Background Eco';
    reason = 'Tab unfocused — minimized to 1 thread';
  } else if (isLowBattery) {
    target = Math.max(1, Math.min(2, capLimit));
    profileLabel = 'Thermal / Battery Saver';
    reason = `Battery at ${Math.round((params.battery.level || 0) * 100)}% (discharging)`;
  } else if (isLowMemory) {
    target = Math.max(1, Math.min(2, capLimit));
    profileLabel = 'Memory-Safe';
    reason = `${deviceMemoryGb} GB RAM hint detected`;
  } else if (is4kOrHigher || (is1440p && isHighBitrate)) {
    target = Math.max(2, Math.min(capLimit, Math.ceil(hardwareCores * 0.75)));
    profileLabel = 'High-Res Decode';
    reason = `${params.width}×${params.height} stream scaling up`;
  } else if (pixels > 0 && pixels <= 854 * 480 && !isHighBitrate) {
    target = Math.max(1, Math.min(2, capLimit));
    profileLabel = 'Light Thermal';
    reason = 'SD resolution needs fewer decoder threads';
  }

  const finalThreads = Math.max(1, Math.min(capLimit, target));
  return {
    hardwareCores,
    deviceMemoryGb,
    batteryLevel: params.battery.level,
    batteryCharging: params.battery.charging,
    recommendedThreads: finalThreads,
    enableWorkerPool: finalThreads >= 2,
    profileLabel,
    reason,
  };
}
