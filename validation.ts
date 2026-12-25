import { z } from 'zod';

/**
 * Verbatim validation constants synchronized with firebase-blueprint.json
 * and firestore.rules so client payloads never breach schema constraints.
 */
export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const MAX_ID_LENGTH = 128;
export const MAX_DISPLAY_NAME = 80;
export const MAX_ROAD_NAME = 140;
export const MAX_AREA_NAME = 120;
export const MAX_DESCRIPTION = 300; // PRD Section 8 prompt-injection cap
export const MAX_CHAT_INPUT = 1000;
export const MAX_CHAT_MESSAGE = 4000;
export const MAX_PLACE_NAME = 160;

export const VEHICLE_MODES = ['Motorcycle', 'Car', 'Walk'] as const;
export const ISSUE_TYPES = [
  'Shortage',
  'Leakage',
  'Flooding',
  'WaterAccess',
  'Blocked',
  'Signal',
  'Pothole',
  'StoppedCar',
  'Hazard',
] as const;
export const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'] as const;
export const ROAD_STATUSES = [
  'Open',
  'Restricted',
  'Blocked',
  'Unknown',
  'Resolved',
] as const;
export const REPORT_LANGUAGES = ['English', 'Urdu', 'Roman Urdu'] as const;

export const classifyResponseSchema = z.object({
  issueType: z.enum(ISSUE_TYPES),
  severity: z.enum(SEVERITIES),
  roadStatus: z.enum(['Open', 'Restricted', 'Blocked', 'Unknown']),
  affectedVehicles: z.array(z.enum(VEHICLE_MODES)).max(3),
  roadNameHint: z.string().min(1).max(MAX_ROAD_NAME),
  areaNameHint: z.string().min(1).max(MAX_AREA_NAME),
  language: z.enum(REPORT_LANGUAGES),
  description: z.string().min(1).max(MAX_DESCRIPTION),
  confidence: z.enum(['High', 'Medium', 'Low']),
  reasoning: z.string().min(1).max(240),
});

export function stripControlChars(input: string): string {
  // Remove ASCII control characters (except standard single spaces) and collapse whitespace
  return input
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeText(input: string, maxLength: number): string {
  return stripControlChars(input).slice(0, maxLength);
}

export function makeSafeDocId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '')
      : `${Date.now()}${Math.floor(Math.random() * 1e9)}`;
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'wm';
  return `${cleanPrefix}_${randomPart}`.slice(0, MAX_ID_LENGTH);
}

export function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

export function formatDuration(millis: number): string {
  if (!Number.isFinite(millis) || millis <= 0) return '—';
  const totalMin = Math.max(1, Math.round(millis / 60000));
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

export function safeHttpsUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
