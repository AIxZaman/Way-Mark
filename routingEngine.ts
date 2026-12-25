import type {
  FreshnessLabel,
  LatLngPoint,
  RoadReport,
  VehicleMode,
} from './types';

/**
 * Deterministic Waymark Freshness & Vehicle-Aware Routing Engine
 * Directly implements PRD v2.1 Section 6 (Functional Rules & Freshness Lifecycle)
 * and Section 9 (blocks() logic) over real Google Maps route polylines.
 */

export const RECENT_THRESHOLD_MS = 30 * 60 * 1000; // < 30 min -> Recent
export const STALE_THRESHOLD_MS = 120 * 60 * 1000; // > 2 hours -> Stale (excluded from blocking)
export const HAZARD_CORRIDOR_METERS = 220; // Covers wide arterial roads & intersections/chowrangis

export function getFreshnessLabel(report: RoadReport, nowMs = Date.now()): FreshnessLabel {
  if (report.roadStatus === 'Resolved') return 'Resolved';
  const ageMs = Math.max(0, nowMs - report.lastConfirmedAtMs);
  if (ageMs < RECENT_THRESHOLD_MS) return 'Recent';
  if (ageMs <= STALE_THRESHOLD_MS) return 'Aging';
  return 'Stale';
}

export function isReportStale(report: RoadReport, nowMs = Date.now()): boolean {
  return nowMs - report.lastConfirmedAtMs > STALE_THRESHOLD_MS;
}

export function formatReportAge(report: RoadReport, nowMs = Date.now()): string {
  const ageMin = Math.max(0, Math.floor((nowMs - report.lastConfirmedAtMs) / 60000));
  if (ageMin < 1) return 'Just now';
  if (ageMin < 60) return `${ageMin} min ago`;
  const hrs = Math.floor(ageMin / 60);
  const mins = ageMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m ago` : `${hrs}h ago`;
}

/**
 * Mirrors PRD Section 9 `blocks(report, vehicle, is_stale)` deterministically.
 * - Only Confirmed, non-Resolved, non-Stale reports can block routing.
 * - Informational issues (Signal, Pothole, StoppedCar) never remove routing edges.
 * - Status "Blocked" blocks Walk, Motorcycle, and Car.
 * - Status "Restricted" blocks only travel modes listed in `affectedVehicles`.
 */
export function reportBlocksVehicle(
  report: RoadReport,
  vehicle: VehicleMode,
  nowMs = Date.now()
): boolean {
  if (report.confirmationStatus !== 'Confirmed') return false;
  if (report.roadStatus === 'Resolved') return false;
  if (isReportStale(report, nowMs)) return false;

  if (
    report.issueType === 'Signal' ||
    report.issueType === 'Pothole' ||
    report.issueType === 'WaterAccess' ||
    report.issueType === 'Shortage'
  ) {
    return false;
  }

  if (report.roadStatus === 'Blocked') {
    return true;
  }

  if (report.roadStatus === 'Restricted') {
    return report.affectedVehicles.includes(vehicle);
  }

  return false;
}

export function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

/**
 * Returns minimum distance in meters from point `p` to line segment `a`–`b`
 * using equirectangular local projection (accurate at city scale).
 */
export function pointToSegmentDistanceMeters(
  p: LatLngPoint,
  a: LatLngPoint,
  b: LatLngPoint
): number {
  const cosLat = Math.cos(((a.lat + b.lat + p.lat) / 3) * (Math.PI / 180));
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.max(0.01, cosLat);

  const ax = 0;
  const ay = 0;
  const bx = (b.lng - a.lng) * mPerDegLng;
  const by = (b.lat - a.lat) * mPerDegLat;
  const px = (p.lng - a.lng) * mPerDegLng;
  const py = (p.lat - a.lat) * mPerDegLat;

  const segLenSq = bx * bx + by * by;
  if (segLenSq < 1e-6) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / segLenSq));
  const projX = ax + t * bx;
  const projY = ay + t * by;
  return Math.hypot(px - projX, py - projY);
}

export function getDistanceToPathMeters(
  point: LatLngPoint,
  path: LatLngPoint[]
): number {
  if (path.length === 0) return Infinity;
  if (path.length === 1) return haversineMeters(point, path[0]);
  let minDist = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const d = pointToSegmentDistanceMeters(point, path[i], path[i + 1]);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

export function evaluatePathAgainstReports(
  path: LatLngPoint[],
  reports: RoadReport[],
  vehicle: VehicleMode,
  nowMs = Date.now(),
  corridorMeters = HAZARD_CORRIDOR_METERS
): {
  blockingReports: RoadReport[];
  warningReports: RoadReport[];
} {
  const blockingReports: RoadReport[] = [];
  const warningReports: RoadReport[] = [];

  for (const report of reports) {
    if (report.roadStatus === 'Resolved') continue;
    const dist = getDistanceToPathMeters({ lat: report.lat, lng: report.lng }, path);
    if (dist > corridorMeters) continue;

    if (reportBlocksVehicle(report, vehicle, nowMs)) {
      blockingReports.push(report);
    } else {
      warningReports.push(report);
    }
  }

  return { blockingReports, warningReports };
}

/**
 * Generates perpendicular detour waypoint candidates across multiple radii
 * around a blocking hazard so Waymark reliably finds a real road-snapped bypass route.
 */
export function buildDetourWaypoints(
  origin: LatLngPoint,
  destination: LatLngPoint,
  hazard: LatLngPoint,
  offsetMeters = 1000
): LatLngPoint[] {
  const cosLat = Math.cos(hazard.lat * (Math.PI / 180));
  const dLat = destination.lat - origin.lat;
  const dLng = (destination.lng - origin.lng) * cosLat;
  const mag = Math.hypot(dLat, dLng);
  if (mag < 1e-6) return [];

  // Perpendicular unit vector in local metric plane
  const perpLat = -dLng / mag;
  const perpLng = dLat / mag;

  const degLat = offsetMeters / 111320;
  const degLng = offsetMeters / (111320 * Math.max(0.01, cosLat));

  return [
    { lat: hazard.lat + perpLat * degLat, lng: hazard.lng + perpLng * degLng },
    { lat: hazard.lat - perpLat * degLat, lng: hazard.lng - perpLng * degLng },
  ];
}

export function buildMultiRadiusDetourWaypoints(
  origin: LatLngPoint,
  destination: LatLngPoint,
  hazard: LatLngPoint
): LatLngPoint[] {
  const tripMeters = haversineMeters(origin, destination);
  const radii =
    tripMeters < 3500
      ? [550, 950, 1500]
      : tripMeters < 9000
      ? [850, 1500, 2500]
      : [1200, 2200, 3600];
  const candidates: LatLngPoint[] = [];
  for (const r of radii) {
    candidates.push(...buildDetourWaypoints(origin, destination, hazard, r));
  }
  return candidates;
}

