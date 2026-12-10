// Work out which operating system the browser runs on, so the Downloads page can offer
// the right installer first. This is a best guess from what the browser tells us. The page
// always lists every installer too, in case the guess is wrong.

export const OS_LABELS = {
  windows: "Windows",
  linux: "Linux",
  android: "Android",
  macos: "macOS",
  ios: "iPhone or iPad",
  chromeos: "ChromeOS",
  unknown: "Unknown system",
};

/**
 * @returns {{os: string, debLike: boolean, arm: boolean}}
 *   os       one of the keys of OS_LABELS
 *   debLike  true when the browser says it runs on Ubuntu, Debian or a close relative
 *   arm      true when the browser says the CPU is ARM (the desktop app is built for x86_64)
 */
export function detectPlatform(nav = window.navigator) {
  const ua = nav.userAgent || "";
  // userAgentData is the newer API (Chrome, Edge). Firefox and Safari do not have it.
  const hint = (nav.userAgentData?.platform || "").toLowerCase();

  let os = "unknown";
  // Order matters: Android browsers also say "Linux", and iPads can say "Macintosh".
  if (/android/i.test(ua) || hint === "android") {
    os = "android";
  } else if (
    /iphone|ipad|ipod/i.test(ua) ||
    (/macintosh/i.test(ua) && nav.maxTouchPoints > 1)
  ) {
    os = "ios";
  } else if (/\bCrOS\b/.test(ua) || hint.includes("chrome os")) {
    os = "chromeos";
  } else if (/windows/i.test(ua) || hint === "windows") {
    os = "windows";
  } else if (/macintosh|mac os x/i.test(ua) || hint === "macos") {
    os = "macos";
  } else if (/linux|x11/i.test(ua) || hint === "linux") {
    os = "linux";
  }

  return {
    os,
    debLike: /ubuntu|debian|linux mint|pop!?_os|elementary/i.test(ua),
    arm: /aarch64|arm64|armv\d/i.test(ua),
  };
}

/**
 * Chrome and Edge hide the CPU type from the user agent text. They give it on request.
 * Resolves to true (ARM), false (not ARM) or null (the browser does not say).
 */
export async function detectArm(nav = window.navigator) {
  try {
    const data = await nav.userAgentData?.getHighEntropyValues?.(["architecture"]);
    if (!data?.architecture) return null;
    return data.architecture.toLowerCase().startsWith("arm");
  } catch {
    return null;
  }
}

/** 3672754 -> "3.5 MB" */
export function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
