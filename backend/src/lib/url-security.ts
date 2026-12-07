export function isSafeHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Meeting links must point at a routable host. Bare single-label names such as
 * `https://gmeet/` are almost always typos, so they are rejected alongside
 * unsafe schemes. IPv4 and bracketed IPv6 literals remain valid.
 */
export function isSafeMeetingUrl(value: string): boolean {
  if (!isSafeHttpUrl(value)) return false;

  try {
    const hostname = new URL(value).hostname.toLowerCase();
    if (!hostname) return false;
    if (hostname.startsWith("[") && hostname.endsWith("]")) return true;
    return hostname.includes(".");
  } catch {
    return false;
  }
}

export function isSafeLinkedInUrl(value: string): boolean {
  if (!isSafeHttpUrl(value)) return false;

  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return (
      hostname === "linkedin.com" ||
      hostname.endsWith(".linkedin.com") ||
      hostname === "lnkd.in"
    );
  } catch {
    return false;
  }
}

export function safeHttpUrl(value?: string | null): string | undefined {
  if (!value || !isSafeHttpUrl(value)) return undefined;
  return value;
}

export function isSafeHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

// Publication PDFs may only be served from the approved asset hosts. Anything
// else must be rejected instead of being turned into a redirect target.
export function isAllowedPublicationPdfHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "res.cloudinary.com" ||
    normalized === "rams.co.id" ||
    normalized.endsWith(".rams.co.id")
  );
}

export function isAllowedPublicationPdfUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" && isAllowedPublicationPdfHost(url.hostname)
    );
  } catch {
    return false;
  }
}

// Site-content images accept HTTPS URLs or a local /assets/ path. This
// deliberately rejects javascript:, data:, protocol-relative, and traversal
// values.
export function isSafeSiteImageUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.startsWith("/assets/")) {
    return (
      !trimmed.includes("..") &&
      !trimmed.includes("\\") &&
      !/[\u0000-\u001f\u007f]/.test(trimmed)
    );
  }
  return isSafeHttpsUrl(trimmed);
}

// Photo values written before the URL-first profile storage still use plain
// image filenames (e.g. `profile-1.jpg`), so those stay valid alongside full
// http(s) URLs. Anything else — javascript:, data:, vbscript:, empty or an
// arbitrary string — is refused.
const LEGACY_PHOTO_FILENAME = /^[a-zA-Z0-9_-]+\.(jpe?g|png|webp)$/;

export function isPhotoValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (isSafeHttpUrl(trimmed)) return true;
  return LEGACY_PHOTO_FILENAME.test(trimmed);
}
