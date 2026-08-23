"use client";

// Per-device nickname + "show on the /tiktok-adb page" flag — managed from the Device
// Manager page, read by tiktok-adb-client.tsx to decide which live-scanned ADB devices
// actually render as chips there. Same localStorage-per-serial convention as
// device-settings-store.ts (adb-settings:${serial}), just a different key prefix.

export type DeviceRegistryEntry = {
  nickname: string;
  shownOnPost: boolean;
};

// Default shownOnPost is true so a fresh install (nothing configured yet in Device Manager)
// behaves exactly like before this page existed — every connected device still shows up.
const DEFAULT_ENTRY: DeviceRegistryEntry = { nickname: "", shownOnPost: true };

function registryKey(serial: string) {
  return `adb-device:${serial}`;
}

export function readDeviceRegistry(serial: string | null): DeviceRegistryEntry {
  if (!serial || typeof window === "undefined") return DEFAULT_ENTRY;
  try {
    const raw = window.localStorage.getItem(registryKey(serial));
    if (!raw) return DEFAULT_ENTRY;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_ENTRY, ...(parsed && typeof parsed === "object" ? parsed : {}) };
  } catch {
    return DEFAULT_ENTRY;
  }
}

export function writeDeviceRegistry(serial: string | null, patch: Partial<DeviceRegistryEntry>): DeviceRegistryEntry {
  const next = { ...readDeviceRegistry(serial), ...patch };
  if (serial && typeof window !== "undefined") {
    try { window.localStorage.setItem(registryKey(serial), JSON.stringify(next)); } catch { /* storage unavailable */ }
  }
  return next;
}

export function removeDeviceRegistry(serial: string | null) {
  if (!serial || typeof window === "undefined") return;
  try { window.localStorage.removeItem(registryKey(serial)); } catch { /* storage unavailable */ }
}
