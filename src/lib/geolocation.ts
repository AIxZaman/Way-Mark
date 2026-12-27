import type { LatLngPoint } from './types';

export interface AccurateLocationResult {
  point: LatLngPoint;
  accuracyMeters: number;
  source: 'gps' | 'network_fallback';
}

export class GeolocationLookupError extends Error {
  code: 'UNSUPPORTED' | 'PERMISSION_DENIED' | 'POSITION_UNAVAILABLE' | 'TIMEOUT';

  constructor(
    code: 'UNSUPPORTED' | 'PERMISSION_DENIED' | 'POSITION_UNAVAILABLE' | 'TIMEOUT',
    message: string
  ) {
    super(message);
    this.code = code;
    this.name = 'GeolocationLookupError';
  }
}

export function formatAccuracyLabel(meters: number | null | undefined): string {
  if (meters == null || !Number.isFinite(meters) || meters <= 0) return '';
  if (meters < 1000) return `±${Math.round(meters)} m`;
  return `±${(meters / 1000).toFixed(1)} km`;
}

/**
 * Two-stage browser geolocation resolver:
 * 1. Opens a high-accuracy GPS watch for up to ~7s and keeps the sharpest fix
 *    (stops immediately once accuracy <= 35m).
 * 2. If high-accuracy times out or fails with POSITION_UNAVAILABLE (common on
 *    laptops/desktops indoors), retries once with network positioning so users
 *    still land in their real city/neighborhood instead of a hardcoded default.
 */
export async function getAccurateCurrentLocation(
  onProgress?: (partial: AccurateLocationResult) => void
): Promise<AccurateLocationResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new GeolocationLookupError(
      'UNSUPPORTED',
      'Location services are not supported in this browser. Search your address manually.'
    );
  }

  // Stage 1: High-accuracy GPS watch picking best reading
  const highAccResult = await new Promise<AccurateLocationResult | GeolocationLookupError>(
    (resolve) => {
      let best: AccurateLocationResult | null = null;
      let settled = false;
      let watchId: number | null = null;
      const startedAt = Date.now();

      const finish = (result: AccurateLocationResult | GeolocationLookupError) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (watchId !== null) {
          try {
            navigator.geolocation.clearWatch(watchId);
          } catch {
            // ignore clearWatch errors
          }
        }
        resolve(result);
      };

      const timer = window.setTimeout(() => {
        if (best) {
          finish(best);
        } else {
          finish(
            new GeolocationLookupError(
              'TIMEOUT',
              'High-accuracy GPS timed out.'
            )
          );
        }
      }, 8500);

      try {
        watchId = navigator.geolocation.watchPosition(
          (pos) => {
            const candidate: AccurateLocationResult = {
              point: { lat: pos.coords.latitude, lng: pos.coords.longitude },
              accuracyMeters: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 9999,
              source: 'gps',
            };
            if (!best || candidate.accuracyMeters < best.accuracyMeters) {
              best = candidate;
              onProgress?.(candidate);
            }
            const elapsed = Date.now() - startedAt;
            // Wait briefly for a sharper building-level fix instead of stopping on the first coarse reading
            if (candidate.accuracyMeters <= 12 || (elapsed >= 2500 && candidate.accuracyMeters <= 30)) {
              finish(best);
            }
          },
          (err) => {
            if (best) {
              finish(best);
              return;
            }
            if (err.code === err.PERMISSION_DENIED) {
              finish(
                new GeolocationLookupError(
                  'PERMISSION_DENIED',
                  'Location permission blocked. Click the lock/location icon in your browser address bar to allow access, or search/pick your location on the map.'
                )
              );
            } else if (err.code === err.POSITION_UNAVAILABLE) {
              finish(
                new GeolocationLookupError(
                  'POSITION_UNAVAILABLE',
                  'Device location is currently unavailable.'
                )
              );
            } else {
              finish(
                new GeolocationLookupError(
                  'TIMEOUT',
                  'Could not acquire a GPS lock in time.'
                )
              );
            }
          },
          {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: 7000,
          }
        );
      } catch {
        finish(
          new GeolocationLookupError(
            'POSITION_UNAVAILABLE',
            'Unable to start location lookup.'
          )
        );
      }
    }
  );

  if (!(highAccResult instanceof GeolocationLookupError)) {
    return highAccResult;
  }

  // Permission denial cannot be bypassed by fallback
  if (highAccResult.code === 'PERMISSION_DENIED') {
    throw highAccResult;
  }

  // Stage 2: Coarse Wi-Fi / network fallback (much more reliable on laptops/desktops)
  return new Promise<AccurateLocationResult>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          point: { lat: pos.coords.latitude, lng: pos.coords.longitude },
          accuracyMeters: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 9999,
          source: 'network_fallback',
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new GeolocationLookupError(
              'PERMISSION_DENIED',
              'Location permission blocked. Allow location access in your browser bar or search/pick your spot on the map.'
            )
          );
          return;
        }
        reject(
          new GeolocationLookupError(
            err.code === err.TIMEOUT ? 'TIMEOUT' : 'POSITION_UNAVAILABLE',
            'Could not detect your exact position right now. Tap "Pick on map" or type your street in the search box.'
          )
        );
      },
      {
        enableHighAccuracy: false,
        maximumAge: 60000,
        timeout: 8000,
      }
    );
  });
}
