import { haversineMeters } from './routingEngine';
import type { LatLngPoint } from './types';

export interface ReverseGeocodedPlace {
  roadName: string;
  areaName: string;
  displayName: string;
  formattedAddress: string;
}

export interface NearbyLandmark {
  id: string;
  name: string;
  address: string;
  location: LatLngPoint;
  distanceMeters: number;
}

function getAddressComponent(
  results: google.maps.GeocoderResult[],
  ...types: string[]
): string {
  for (const result of results) {
    const comps = result.address_components ?? [];
    for (const c of comps) {
      if (types.some((t) => c.types.includes(t)) && c.long_name) {
        return c.long_name.trim();
      }
    }
  }
  return '';
}

function isPlusCode(text: string): boolean {
  // Matches Google Plus Codes like "W2WF+Q9 Karachi"
  return /^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,4}/i.test(text.trim());
}

/**
 * Reverse-geocodes exact GPS coordinates into real human-readable street,
 * neighborhood/society, city, and full address by scanning ALL Geocoder results
 * (not just results[0], which on shared campuses/IT parks can latch onto a single
 * adjacent building name and drop the true road or neighborhood like Naya Nazimabad).
 */
export async function reverseGeocodePoint(
  geocodingLib: google.maps.GeocodingLibrary | null,
  point: LatLngPoint
): Promise<ReverseGeocodedPlace | null> {
  if (!geocodingLib) return null;
  try {
    const geocoder = new geocodingLib.Geocoder();
    const res = await geocoder.geocode({ location: point });
    const results = res.results ?? [];
    if (results.length === 0) return null;

    // Prefer non-Plus-Code formatted address for full context
    const bestFullResult =
      results.find((r) => r.formatted_address && !isPlusCode(r.formatted_address)) ??
      results[0];

    const streetNumber = getAddressComponent(results, 'street_number');
    const route = getAddressComponent(results, 'route');
    const sublocality2 = getAddressComponent(results, 'sublocality_level_2');
    const sublocality1 = getAddressComponent(
      results,
      'sublocality_level_1',
      'sublocality',
      'neighborhood'
    );
    const locality = getAddressComponent(
      results,
      'locality',
      'administrative_area_level_2'
    );
    const admin1 = getAddressComponent(results, 'administrative_area_level_1');
    const country = getAddressComponent(results, 'country');

    const poi = getAddressComponent(results, 'point_of_interest', 'establishment', 'premise');
    const streetLabel = [streetNumber, route].filter(Boolean).join(' ').trim();

    // Build accurate area string (e.g., "Naya Nazimabad, Karachi")
    const areaParts: string[] = [];
    for (const part of [sublocality2, sublocality1, locality || admin1]) {
      const cleaned = part.trim();
      if (cleaned && !isPlusCode(cleaned) && !areaParts.includes(cleaned)) {
        areaParts.push(cleaned);
      }
    }
    const areaName = areaParts.join(', ') || country || 'Reported area';

    // Choose roadName carefully: prefer actual street/route first, then building/premise,
    // then sublocality, never returning a bare Plus Code.
    const fallbackFirst = (bestFullResult.formatted_address?.split(',')[0] ?? '').trim();
    const rawRoad =
      streetLabel ||
      (poi && !isPlusCode(poi) ? poi : '') ||
      sublocality2 ||
      sublocality1 ||
      (!isPlusCode(fallbackFirst) ? fallbackFirst : '') ||
      'Selected road';

    // Keep area visible alongside street/building so shared campuses stay unmistakably located
    const primaryArea = sublocality1 || sublocality2 || locality || '';
    const displayName =
      rawRoad &&
      primaryArea &&
      !rawRoad.toLowerCase().includes(primaryArea.toLowerCase())
        ? `${rawRoad}, ${primaryArea}`
        : rawRoad || areaName;

    return {
      roadName: rawRoad.slice(0, 140),
      areaName: areaName.slice(0, 120),
      displayName: displayName.slice(0, 140),
      formattedAddress: bestFullResult.formatted_address || displayName,
    };
  } catch (err) {
    console.warn('Reverse geocoding failed:', err);
    return null;
  }
}

function toLatLng(raw: unknown): LatLngPoint | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { lat?: (() => number) | number; lng?: (() => number) | number };
  const lat = typeof obj.lat === 'function' ? obj.lat() : obj.lat;
  const lng = typeof obj.lng === 'function' ? obj.lng() : obj.lng;
  if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }
  return null;
}

/**
 * Fetches real nearby Google Maps places/buildings right around a GPS fix
 * so when two campuses/IT parks share a block (e.g., Saylani IT Park next to
 * Zaitoon Ashraf IT Park), users can pick their exact building in one tap.
 */
export async function findNearbyLandmarks(
  placesLib: google.maps.PlacesLibrary | null,
  point: LatLngPoint,
  radiusMeters = 220
): Promise<NearbyLandmark[]> {
  if (!placesLib) return [];
  try {
    const res = await placesLib.Place.searchNearby({
      fields: ['id', 'displayName', 'formattedAddress', 'location'],
      locationRestriction: {
        center: point,
        radius: radiusMeters,
      },
      maxResultCount: 10,
      rankPreference: 'DISTANCE' as google.maps.places.SearchNearbyRankPreference,
    });

    const items: NearbyLandmark[] = [];
    const seenNames = new Set<string>();

    for (const p of res.places ?? []) {
      const name = (p.displayName || '').trim();
      const loc = toLatLng(p.location);
      if (!name || !loc || isPlusCode(name)) continue;
      const key = name.toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);

      items.push({
        id: p.id || `${loc.lat.toFixed(5)},${loc.lng.toFixed(5)}`,
        name,
        address: p.formattedAddress || '',
        location: loc,
        distanceMeters: Math.round(haversineMeters(point, loc)),
      });
    }

    return items.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, 6);
  } catch (err) {
    console.warn('Nearby landmarks lookup failed:', err);
    return [];
  }
}
