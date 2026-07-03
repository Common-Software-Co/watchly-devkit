/**
 * Serialized origin for the legacy on-device kiosk parent shell (no path; not `http://ui/`).
 * Production cloud App Shell parent is `https://watchly.ai` — include it in
 * `NEXT_PUBLIC_ALLOWED_PARENT_ORIGINS` for partner builds that run inside the cloud Shell.
 * Local Sail / device-shell dev uses `http://localhost`.
 */
export const DEFAULT_ALLOWED_PARENT_ORIGIN = "http://ui";

/**
 * Parses `NEXT_PUBLIC_ALLOWED_PARENT_ORIGINS` (comma-separated origins).
 * When unset or empty/whitespace-only, returns `[DEFAULT_ALLOWED_PARENT_ORIGIN]`.
 * Partner production builds should include `https://watchly.ai` (cloud App Shell) alongside
 * `http://ui` (legacy on-device parent) and any local-dev origins.
 */
export function parseAllowedParentOrigins(
  envValue: string | undefined,
): string[] {
  const trimmed = envValue?.trim();
  if (!trimmed) {
    return [DEFAULT_ALLOWED_PARENT_ORIGIN];
  }
  return trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
