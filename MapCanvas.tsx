import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  CheckCircle2,
  Flag,
  Fuel,
  Hospital,
  ThumbsUp,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  buildMultiRadiusDetourWaypoints,
  evaluatePathAgainstReports,
  formatReportAge,
  getFreshnessLabel,
  reportBlocksVehicle,
} from '../lib/routingEngine';
import { getIssueMeta } from '../lib/issueMeta';
import type {
  LatLngPoint,
  ModeEtaMap,
  PlaceSelection,
  RoadReport,
  RouteEvaluation,
  RouteStep,
  VehicleMode,
} from '../lib/types';

export type ExploreCategory = 'hospital' | 'fuel' | 'mechanic' | null;

export interface NearbyPlaceItem {
  id: string;
  name: string;
  address: string;
  location: LatLngPoint;
  category: Exclude<ExploreCategory, null>;
  rating?: number;
}

export interface RouteComputationResult {
  status: 'idle' | 'loading' | 'route_found' | 'rerouted' | 'no_safe_route' | 'error';
  evaluations: RouteEvaluation[];
  selectedIndex: number;
  errorMessage?: string;
}

interface MapCanvasProps {
  theme: 'light' | 'dark';
  center: LatLngPoint;
  onCenterChange: (center: LatLngPoint) => void;
  mapType: 'roadmap' | 'satellite';
  showTraffic: boolean;
  origin: PlaceSelection | null;
  destination: PlaceSelection | null;
  vehicle: VehicleMode;
  reports: RoadReport[];
  routeRefreshKey: number;
  fitReportsKey?: number;
  onRouteResult: (result: RouteComputationResult) => void;
  onModeEtasChange?: (updater: ModeEtaMap | ((prev: ModeEtaMap) => ModeEtaMap)) => void;
  exploreCategory: ExploreCategory;
  onNearbyCountChange: (count: number) => void;
  pickingLocation: boolean;
  pickedLocation: LatLngPoint | null;
  onPickLocation: (pt: LatLngPoint) => void;
  focusPoint: LatLngPoint | null;
  focusZoom?: number;
  focusSeq?: number;
  openReportId: string | null;
  onOpenReportIdChange: (id: string | null) => void;
  isNavigating: boolean;
  userLocation: LatLngPoint | null;
  userAccuracyMeters?: number | null;
  currentUserId: string | null;
  isAdmin: boolean;
  isAuthenticated: boolean;
  onRequireAuth: (reason: string) => void;
  onReconfirmReport: (id: string) => Promise<void>;
  onResolveReport: (id: string) => Promise<void>;
  onFlagReport: (id: string) => Promise<void>;
  onDeleteReport: (id: string) => Promise<void>;
  onUsePlaceAsDestination: (place: PlaceSelection) => void;
  embedded?: boolean;
}

function TrafficOverlay({ enabled }: { enabled: boolean }) {
  const map = useMap();
  const layerRef = useRef<google.maps.TrafficLayer | null>(null);

  useEffect(() => {
    if (!map) return;
    if (!layerRef.current) {
      layerRef.current = new google.maps.TrafficLayer();
    }
    layerRef.current.setMap(enabled ? map : null);
    return () => {
      layerRef.current?.setMap(null);
    };
  }, [map, enabled]);

  return null;
}

function HazardCirclesLayer({
  reports,
  vehicle,
}: {
  reports: RoadReport[];
  vehicle: VehicleMode;
}) {
  const map = useMap();
  const circlesRef = useRef<google.maps.Circle[]>([]);

  useEffect(() => {
    circlesRef.current.forEach((c) => c.setMap(null));
    circlesRef.current = [];
    if (!map) return;

    const nowMs = Date.now();
    let drawn = 0;
    for (const r of reports) {
      if (drawn >= 40) break;
      if (r.roadStatus === 'Resolved') continue;
      const blocks = reportBlocksVehicle(r, vehicle, nowMs);
      if (!blocks) continue;
      const isLeak = r.issueType === 'Leakage';
      const strokeColor = isLeak ? '#0284C7' : '#DC2626';
      const circle = new google.maps.Circle({
        map,
        center: { lat: r.lat, lng: r.lng },
        radius: 170,
        strokeColor,
        strokeOpacity: 0.45,
        strokeWeight: 1.5,
        fillColor: strokeColor,
        fillOpacity: 0.12,
        clickable: false,
        zIndex: 0,
      });
      circlesRef.current.push(circle);
      drawn++;
    }

    return () => {
      circlesRef.current.forEach((c) => c.setMap(null));
      circlesRef.current = [];
    };
  }, [map, reports, vehicle]);

  return null;
}

function UserAccuracyCircle({
  center,
  accuracyMeters,
}: {
  center: LatLngPoint | null;
  accuracyMeters?: number | null;
}) {
  const map = useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map || !center || !accuracyMeters || !Number.isFinite(accuracyMeters) || accuracyMeters <= 0) {
      circleRef.current?.setMap(null);
      return;
    }
    const radius = Math.min(Math.max(accuracyMeters, 12), 5000);
    if (!circleRef.current) {
      circleRef.current = new google.maps.Circle({
        map,
        center,
        radius,
        strokeColor: '#1570D1',
        strokeOpacity: 0.4,
        strokeWeight: 1.5,
        fillColor: '#1570D1',
        fillOpacity: 0.12,
        clickable: false,
        zIndex: 2,
      });
    } else {
      circleRef.current.setCenter(center);
      circleRef.current.setRadius(radius);
      circleRef.current.setMap(map);
    }
    return () => {
      circleRef.current?.setMap(null);
    };
  }, [map, center, accuracyMeters]);

  return null;
}

function MapCameraController({
  focusPoint,
  focusZoom = 15,
  focusSeq = 0,
}: {
  focusPoint: LatLngPoint | null;
  focusZoom?: number;
  focusSeq?: number;
}) {
  const map = useMap();
  const lat = focusPoint?.lat ?? null;
  const lng = focusPoint?.lng ?? null;

  useEffect(() => {
    if (!map || lat == null || lng == null) return;
    map.panTo({ lat, lng });
    if ((map.getZoom() ?? 12) < focusZoom) {
      map.setZoom(focusZoom);
    }
  }, [map, lat, lng, focusZoom, focusSeq]);

  return null;
}

function FitReportsController({
  fitReportsKey,
  reports,
}: {
  fitReportsKey: number;
  reports: RoadReport[];
}) {
  const map = useMap();
  const reportsRef = useRef(reports);
  useEffect(() => {
    reportsRef.current = reports;
  });

  useEffect(() => {
    if (!map || fitReportsKey <= 0) return;
    const active = reportsRef.current.filter((r) => r.roadStatus !== 'Resolved');
    const targets = active.length > 0 ? active : reportsRef.current;
    if (targets.length === 0) return;
    if (targets.length === 1) {
      map.panTo({ lat: targets[0].lat, lng: targets[0].lng });
      map.setZoom(15);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    for (const r of targets) {
      bounds.extend({ lat: r.lat, lng: r.lng });
    }
    map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
  }, [map, fitReportsKey]);

  return null;
}

async function computeRoutesForMode(
  routesLib: google.maps.RoutesLibrary,
  baseReq: Omit<google.maps.routes.ComputeRoutesRequest, 'travelMode'>,
  vehicle: VehicleMode
): ReturnType<google.maps.RoutesLibrary['Route']['computeRoutes']> {
  if (vehicle === 'Walk') {
    return routesLib.Route.computeRoutes({
      ...baseReq,
      travelMode: 'WALKING' as google.maps.TravelMode,
    });
  }
  if (vehicle === 'Motorcycle') {
    try {
      const twoWheeler = await routesLib.Route.computeRoutes({
        ...baseReq,
        travelMode: 'TWO_WHEELER' as google.maps.TravelMode,
      });
      if ((twoWheeler.routes?.length ?? 0) > 0) return twoWheeler;
    } catch {
      // TWO_WHEELER is beta/region-limited; fall back to real road network driving route
    }
  }
  return routesLib.Route.computeRoutes({
    ...baseReq,
    travelMode: 'DRIVING' as google.maps.TravelMode,
  });
}

function toLatLngNumber(raw: unknown): LatLngPoint | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as {
    lat?: (() => number) | number;
    lng?: (() => number) | number;
    location?: unknown;
  };
  if (obj.location && obj.lat === undefined && obj.lng === undefined) {
    return toLatLngNumber(obj.location);
  }
  const lat = typeof obj.lat === 'function' ? obj.lat() : obj.lat;
  const lng = typeof obj.lng === 'function' ? obj.lng() : obj.lng;
  if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }
  return null;
}

function pathFromRoute(route: google.maps.routes.Route): LatLngPoint[] {
  const pts: LatLngPoint[] = [];
  if (Array.isArray(route.path) && route.path.length > 0) {
    for (const raw of route.path) {
      const pt = toLatLngNumber(raw);
      if (pt) pts.push(pt);
    }
  }
  return pts;
}

function extractRouteSteps(route: google.maps.routes.Route): RouteStep[] {
  const steps: RouteStep[] = [];
  const rawLegs = (route as unknown as { legs?: Array<{ steps?: Array<Record<string, unknown>> }> }).legs;
  if (!Array.isArray(rawLegs)) return steps;

  for (const leg of rawLegs) {
    if (!Array.isArray(leg.steps)) continue;
    for (const step of leg.steps) {
      const rawInstr =
        typeof step.instructions === 'string' && step.instructions.trim()
          ? step.instructions.trim()
          : typeof step.navigationInstruction === 'object' &&
            step.navigationInstruction &&
            'instructions' in step.navigationInstruction &&
            typeof (step.navigationInstruction as { instructions?: unknown }).instructions === 'string'
          ? String((step.navigationInstruction as { instructions: string }).instructions).trim()
          : 'Continue along route';

      const maneuver =
        typeof step.maneuver === 'string'
          ? step.maneuver
          : typeof step.navigationInstruction === 'object' &&
            step.navigationInstruction &&
            'maneuver' in step.navigationInstruction
          ? String((step.navigationInstruction as { maneuver?: unknown }).maneuver || '')
          : undefined;

      const startLoc = toLatLngNumber(step.startLocation) ?? { lat: 0, lng: 0 };
      const endLoc = toLatLngNumber(step.endLocation) ?? startLoc;
      const dist = Number(step.distanceMeters ?? 0);
      const dur = Number(step.staticDurationMillis ?? step.durationMillis ?? 0);

      // Strip any stray HTML tags defensively to keep instructions strictly plain text
      const cleanInstr = rawInstr.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

      if (cleanInstr) {
        steps.push({
          instruction: cleanInstr,
          maneuver,
          distanceMeters: Number.isFinite(dist) ? dist : 0,
          durationMillis: Number.isFinite(dur) ? dur : 0,
          startLocation: startLoc,
          endLocation: endLoc,
        });
      }
    }
  }
  return steps;
}

function getResponsivePadding(isNavigating: boolean, embedded = false): google.maps.Padding {
  if (embedded) {
    return { top: 44, right: 44, bottom: 44, left: 44 };
  }
  const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
  if (isNavigating) {
    return { top: 120, right: 32, bottom: 170, left: 32 };
  }
  return isDesktop
    ? { top: 64, right: 64, bottom: 64, left: 420 }
    : { top: 64, right: 28, bottom: 140, left: 28 };
}

function RouteLayer({
  origin,
  destination,
  vehicle,
  reports,
  routeRefreshKey,
  isNavigating,
  embedded = false,
  onRouteResult,
  onModeEtasChange,
}: {
  origin: PlaceSelection | null;
  destination: PlaceSelection | null;
  vehicle: VehicleMode;
  reports: RoadReport[];
  routeRefreshKey: number;
  isNavigating: boolean;
  embedded?: boolean;
  onRouteResult: (result: RouteComputationResult) => void;
  onModeEtasChange?: (updater: ModeEtaMap | ((prev: ModeEtaMap) => ModeEtaMap)) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastKeyRef = useRef<string | null>(null);
  const lastEtaKeyRef = useRef<string | null>(null);
  const reportsRef = useRef(reports);
  const onResultRef = useRef(onRouteResult);
  const onModeEtasRef = useRef(onModeEtasChange);
  const isNavigatingRef = useRef(isNavigating);

  useEffect(() => {
    reportsRef.current = reports;
    onResultRef.current = onRouteResult;
    onModeEtasRef.current = onModeEtasChange;
    isNavigatingRef.current = isNavigating;
  });

  const originKey = origin ? `${origin.location.lat.toFixed(5)},${origin.location.lng.toFixed(5)}` : '';
  const destKey = destination ? `${destination.location.lat.toFixed(5)},${destination.location.lng.toFixed(5)}` : '';
  const reportsSig = reports
    .filter((r) => r.roadStatus !== 'Resolved')
    .map((r) => `${r.id}:${r.roadStatus}:${r.issueType}:${r.affectedVehicles.join(',')}:${r.lat.toFixed(4)},${r.lng.toFixed(4)}`)
    .sort()
    .join('|');

  useEffect(() => {
    const clearLines = () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };

    if (!originKey || !destKey) {
      clearLines();
      lastKeyRef.current = null;
      lastEtaKeyRef.current = null;
      onResultRef.current({ status: 'idle', evaluations: [], selectedIndex: 0 });
      onModeEtasRef.current?.({});
      return;
    }

    if (!map || !routesLib || !origin || !destination) return;

    const requestKey = `${originKey}->${destKey}:${vehicle}:${reportsSig}:${routeRefreshKey}`;
    if (lastKeyRef.current === requestKey) return;

    let cancelled = false;
    clearLines();
    onResultRef.current({ status: 'loading', evaluations: [], selectedIndex: 0 });

    const run = async () => {
      try {
        const res = await computeRoutesForMode(
          routesLib,
          {
            origin: origin.location,
            destination: destination.location,
            computeAlternativeRoutes: true,
            fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
          },
          vehicle
        );

        if (cancelled) return;
        lastKeyRef.current = requestKey;

        let candidateRoutes: Array<{
          route: google.maps.routes.Route;
          label: string;
        }> = (res.routes ?? []).map((r, i) => ({
          route: r,
          label: i === 0 ? 'Fastest route' : `Alternative ${i}`,
        }));

        if (candidateRoutes.length === 0) {
          onResultRef.current({
            status: 'error',
            evaluations: [],
            selectedIndex: 0,
            errorMessage: 'No road route was found between these two locations.',
          });
          return;
        }

        const nowMs = Date.now();
        const activeReports = reportsRef.current;

        const scoreCandidates = (items: typeof candidateRoutes): RouteEvaluation[] =>
          items.map((item, idx) => {
            const pts = pathFromRoute(item.route);
            const { blockingReports, warningReports } = evaluatePathAgainstReports(
              pts,
              activeReports,
              vehicle,
              nowMs
            );
            return {
              index: idx,
              summaryLabel: item.label,
              distanceMeters: item.route.distanceMeters ?? 0,
              durationMillis: item.route.durationMillis ?? 0,
              blockingReports,
              warningReports,
              isBlockedForVehicle: blockingReports.length > 0,
              isSelectedSafe: false,
              isBypassedRoute: false,
              path: pts,
              steps: extractRouteSteps(item.route),
            };
          });

        let evals = scoreCandidates(candidateRoutes);
        let safeIdx = evals.findIndex((e) => !e.isBlockedForVehicle);

        // If every default Google route crosses an active blocking hazard,
        // compute multi-radius road-snapped bypass routes on BOTH sides of the hazard.
        if (safeIdx === -1 && evals[0]?.blockingReports[0]) {
          const hazard = evals[0].blockingReports[0];
          const detourOptions = buildMultiRadiusDetourWaypoints(
            origin.location,
            destination.location,
            { lat: hazard.lat, lng: hazard.lng }
          );

          const safeDetours: Array<{
            route: google.maps.routes.Route;
            label: string;
            durationMillis: number;
          }> = [];

          for (const wp of detourOptions) {
            if (cancelled) return;
            try {
              const detourRes = await computeRoutesForMode(
                routesLib,
                {
                  origin: origin.location,
                  destination: destination.location,
                  intermediates: [{ location: wp, via: true }],
                  fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
                },
                vehicle
              );
              const detourRoute = detourRes.routes?.[0];
              if (detourRoute) {
                const detourPts = pathFromRoute(detourRoute);
                const check = evaluatePathAgainstReports(
                  detourPts,
                  activeReports,
                  vehicle,
                  nowMs
                );
                if (check.blockingReports.length === 0) {
                  safeDetours.push({
                    route: detourRoute,
                    label: `Safe bypass around ${hazard.roadName}`,
                    durationMillis: detourRoute.durationMillis ?? Number.MAX_SAFE_INTEGER,
                  });
                  // Stop early once we have two safe options to compare
                  if (safeDetours.length >= 2) break;
                }
              }
            } catch {
              // skip unreachable waypoint (e.g. sea/open ground) and try next
            }
          }

          if (safeDetours.length > 0) {
            safeDetours.sort((a, b) => a.durationMillis - b.durationMillis);
            candidateRoutes = [
              ...candidateRoutes,
              { route: safeDetours[0].route, label: safeDetours[0].label },
            ];
          }

          evals = scoreCandidates(candidateRoutes);
          safeIdx = evals.findIndex((e) => !e.isBlockedForVehicle);
        }

        if (cancelled) return;

        const fastestBlocked = evals[0]?.isBlockedForVehicle ?? false;
        const selectedIndex = safeIdx !== -1 ? safeIdx : 0;

        evals = evals.map((ev, idx) => ({
          ...ev,
          isSelectedSafe: safeIdx !== -1 && idx === safeIdx,
          isBypassedRoute: fastestBlocked && ev.isBlockedForVehicle && idx === 0,
        }));

        // Draw bypassed unsafe route first (dashed red-slate) so user clearly sees what is avoided
        candidateRoutes.forEach((item, idx) => {
          if (idx === selectedIndex) return;
          const isBypassed = evals[idx].isBypassedRoute;
          const lines = item.route.createPolylines();
          lines.forEach((pl) => {
            pl.setOptions({
              strokeColor: isBypassed ? '#D92D20' : '#94A3B8',
              strokeOpacity: isBypassed ? 0.55 : 0.4,
              strokeWeight: isBypassed ? 5 : 4,
              zIndex: 1,
              icons: isBypassed
                ? [
                    {
                      icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, scale: 3 },
                      offset: '0',
                      repeat: '14px',
                    },
                  ]
                : undefined,
            });
            pl.setMap(map);
            polylinesRef.current.push(pl);
          });
        });

        // Draw active recommended route (bold Route Blue #1570D1 when safe; Flood Red when blocked)
        const selectedRoute = candidateRoutes[selectedIndex].route;
        const primaryLines = selectedRoute.createPolylines();
        primaryLines.forEach((pl) => {
          pl.setOptions({
            strokeColor: safeIdx === -1 ? '#D92D20' : '#1570D1',
            strokeOpacity: 0.98,
            strokeWeight: 7,
            zIndex: 6,
          });
          pl.setMap(map);
          polylinesRef.current.push(pl);
        });

        if (selectedRoute.viewport && !isNavigatingRef.current) {
          map.fitBounds(selectedRoute.viewport, getResponsivePadding(false, embedded));
        }

        const status: RouteComputationResult['status'] =
          safeIdx === -1
            ? 'no_safe_route'
            : fastestBlocked && safeIdx > 0
            ? 'rerouted'
            : 'route_found';

        onResultRef.current({ status, evaluations: evals, selectedIndex });

        // Fetch real lightweight ETAs for the other travel modes (Walk, Motorcycle, Car) once per OD pair
        const etaTripKey = `${originKey}->${destKey}:${routeRefreshKey}`;
        const activeDuration = evals[selectedIndex]?.durationMillis ?? 0;
        if (onModeEtasRef.current) {
          if (activeDuration > 0) {
            onModeEtasRef.current((prev) => ({ ...prev, [vehicle]: activeDuration }));
          }

          if (lastEtaKeyRef.current !== etaTripKey) {
            lastEtaKeyRef.current = etaTripKey;
            const otherModes: VehicleMode[] = (['Walk', 'Motorcycle', 'Car'] as const).filter(
              (m) => m !== vehicle
            );
            void Promise.all(
              otherModes.map(async (mode) => {
                try {
                  const r = await computeRoutesForMode(
                    routesLib,
                    {
                      origin: origin.location,
                      destination: destination.location,
                      fields: ['durationMillis'],
                    },
                    mode
                  );
                  const dur = r.routes?.[0]?.durationMillis;
                  return [mode, typeof dur === 'number' && dur > 0 ? dur : undefined] as const;
                } catch {
                  return [mode, undefined] as const;
                }
              })
            ).then((entries) => {
              if (cancelled) return;
              onModeEtasRef.current?.((prev) => {
                const next: ModeEtaMap = { ...prev };
                if (activeDuration > 0) next[vehicle] = activeDuration;
                for (const [m, dur] of entries) {
                  if (dur) next[m] = dur;
                }
                return next;
              });
            });
          }
        }
      } catch (err) {
        if (cancelled) return;
        lastKeyRef.current = requestKey;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onResultRef.current({
          status: 'error',
          evaluations: [],
          selectedIndex: 0,
          errorMessage: 'Unable to compute route right now. Please try again.',
        });
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, originKey, destKey, vehicle, reportsSig, routeRefreshKey, origin, destination, embedded]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

function NearbyPlacesLayer({
  category,
  center,
  onCountChange,
  onUseDestination,
}: {
  category: ExploreCategory;
  center: LatLngPoint;
  onCountChange: (count: number) => void;
  onUseDestination: (place: PlaceSelection) => void;
}) {
  const placesLib = useMapsLibrary('places');
  const [places, setPlaces] = useState<NearbyPlaceItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const lastSearchKeyRef = useRef<string | null>(null);

  const latKey = center.lat.toFixed(2);
  const lngKey = center.lng.toFixed(2);

  useEffect(() => {
    if (!category) {
      setPlaces([]);
      setActiveId(null);
      lastSearchKeyRef.current = null;
      onCountChange(0);
      return;
    }
    if (!placesLib) return;

    const searchKey = `${category}:${latKey},${lngKey}`;
    if (lastSearchKeyRef.current === searchKey) return;
    lastSearchKeyRef.current = searchKey;

    const queryText =
      category === 'hospital'
        ? 'hospital clinic emergency'
        : category === 'fuel'
        ? 'petrol pump gas station'
        : 'car motorcycle mechanic puncture shop';

    let cancelled = false;

    placesLib.Place.searchByText({
      textQuery: queryText,
      fields: ['id', 'displayName', 'formattedAddress', 'location', 'rating'],
      locationBias: {
        center: { lat: Number(latKey), lng: Number(lngKey) },
        radius: 6000,
      },
      maxResultCount: 10,
    })
      .then((res) => {
        if (cancelled) return;
        const items: NearbyPlaceItem[] = (res.places ?? [])
          .filter((p) => p.location)
          .map((p) => {
            const loc = toLatLngNumber(p.location);
            if (!loc) return null;
            return {
              id: p.id || `${loc.lat},${loc.lng}`,
              name: p.displayName || 'Nearby place',
              address: p.formattedAddress || '',
              location: loc,
              category,
              rating: typeof p.rating === 'number' ? p.rating : undefined,
            };
          })
          .filter(Boolean) as NearbyPlaceItem[];
        setPlaces(items);
        onCountChange(items.length);
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setPlaces([]);
        onCountChange(0);
      });

    return () => {
      cancelled = true;
    };
  }, [category, placesLib, latKey, lngKey, onCountChange]);

  return (
    <>
      {places.map((p) => {
        const Icon =
          p.category === 'hospital'
            ? Hospital
            : p.category === 'fuel'
            ? Fuel
            : Wrench;
        const color =
          p.category === 'hospital'
            ? 'bg-emerald-600'
            : p.category === 'fuel'
            ? 'bg-slate-800'
            : 'bg-amber-600';
        return (
          <NearbyPlacePin
            key={p.id}
            place={p}
            color={color}
            Icon={Icon}
            open={activeId === p.id}
            onToggle={() => setActiveId((prev) => (prev === p.id ? null : p.id))}
            onRouteHere={() => {
              setActiveId(null);
              onUseDestination({
                name: p.name,
                address: p.address,
                location: p.location,
                placeId: p.id,
              });
            }}
          />
        );
      })}
    </>
  );
}

const NearbyPlacePin = memo(function NearbyPlacePin({
  place,
  color,
  Icon,
  open,
  onToggle,
  onRouteHere,
}: {
  place: NearbyPlaceItem;
  color: string;
  Icon: typeof Hospital;
  open: boolean;
  onToggle: () => void;
  onRouteHere: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={place.location}
        title={place.name}
        onClick={onToggle}
      >
        <div
          className={`w-9 h-9 rounded-full ${color} text-white border-2 border-white shadow-md flex items-center justify-center hover:scale-110 transition-transform cursor-pointer`}
        >
          <Icon className="w-4 h-4" />
        </div>
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} maxWidth={250} onCloseClick={onToggle}>
          <div className="p-0.5 space-y-1.5 font-sans">
            <div className="text-sm font-bold text-slate-900 dark:text-white">{place.name}</div>
            {place.address && (
              <div className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                {place.address}
              </div>
            )}
            {place.rating != null && (
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Rating: {place.rating.toFixed(1)} / 5
              </div>
            )}
            <button
              type="button"
              onClick={onRouteHere}
              className="mt-1.5 w-full h-9 px-3 rounded-lg bg-[#1570D1] hover:bg-[#125fb2] text-white text-xs font-semibold cursor-pointer"
            >
              Route here
            </button>
          </div>
        </InfoWindow>
      )}
    </>
  );
});

const ReportHazardMarker = memo(function ReportHazardMarker({
  report,
  vehicle,
  isOpen,
  onToggle,
  currentUserId,
  isAdmin,
  isAuthenticated,
  onRequireAuth,
  onReconfirm,
  onResolve,
  onFlag,
  onDelete,
}: {
  report: RoadReport;
  vehicle: VehicleMode;
  isOpen: boolean;
  onToggle: () => void;
  currentUserId: string | null;
  isAdmin: boolean;
  isAuthenticated: boolean;
  onRequireAuth: (reason: string) => void;
  onReconfirm: (id: string) => Promise<void>;
  onResolve: (id: string) => Promise<void>;
  onFlag: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [busy, setBusy] = useState(false);

  const freshness = getFreshnessLabel(report);
  const ageLabel = formatReportAge(report);
  const blocksCurrent = reportBlocksVehicle(report, vehicle);
  const isResolved = report.roadStatus === 'Resolved';
  const canDelete = Boolean(currentUserId && (report.createdBy === currentUserId || isAdmin));
  const meta = getIssueMeta(report.issueType);
  const Icon = meta.Icon;

  const bgClass = isResolved
    ? 'bg-slate-400'
    : freshness === 'Stale'
    ? 'bg-slate-500'
    : meta.pinBg;

  const runAction = async (fn: () => Promise<void>) => {
    if (!isAuthenticated) {
      onRequireAuth('Sign in with Google to confirm or update live water reports.');
      return;
    }
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: report.lat, lng: report.lng }}
        title={`${meta.label} — ${report.roadName}`}
        zIndex={isOpen ? 20 : 10}
        onClick={onToggle}
      >
        <div
          className={`w-10 h-10 rounded-xl ${bgClass} text-white border-[2.5px] border-white shadow-lg flex items-center justify-center hover:scale-110 transition-transform cursor-pointer ${
            isOpen ? 'ring-4 ring-[#0284C7]/45 scale-110' : ''
          }`}
        >
          <Icon className="w-4 h-4" />
        </div>
      </AdvancedMarker>

      {isOpen && marker && (
        <InfoWindow anchor={marker} maxWidth={300} onCloseClick={onToggle}>
          <div className="p-0.5 font-sans space-y-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#0E7490] dark:text-cyan-400">
                {meta.label}
              </div>
              <div className="text-sm font-bold text-[#0B2545] dark:text-white leading-tight mt-0.5">
                {report.roadName}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {report.areaName} · {freshness} · {ageLabel}
              </div>
            </div>

            <div className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
              {report.description}
            </div>

            <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5 border-t border-slate-100 dark:border-slate-800 pt-2">
              <div>
                Status:{' '}
                <strong
                  className={
                    blocksCurrent
                      ? 'text-[#DC2626] dark:text-red-400'
                      : 'text-[#0B2545] dark:text-white'
                  }
                >
                  {isResolved ? 'Resolved' : report.roadStatus}
                </strong>{' '}
                · Severity: <strong>{report.severity}</strong>
              </div>
              {report.affectedVehicles.length > 0 && (
                <div>
                  Road impact: <strong>{report.affectedVehicles.join(', ')}</strong>
                </div>
              )}
              <div className="tabular-nums">
                Confirmations: <strong>{report.confirmCount}</strong> · By{' '}
                {report.reporterName}
              </div>
              <div className="font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                {report.lat.toFixed(5)}, {report.lng.toFixed(5)}
              </div>
            </div>

            {!isResolved && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(() => onReconfirm(report.id))}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[#0E7490] hover:bg-[#0891B2] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  <ThumbsUp className="w-3 h-3" />
                  {meta.actionConfirmLabel}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(() => onResolve(report.id))}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  {meta.actionFixedLabel}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(() => onFlag(report.id))}
                  aria-label="Flag report"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                >
                  <Flag className="w-3 h-3" />
                </button>
              </div>
            )}

            {canDelete && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction(() => onDelete(report.id))}
                className="inline-flex items-center gap-1 text-[11px] text-red-700 dark:text-red-400 hover:underline pt-0.5 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Delete report
              </button>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
});

interface ViewportBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

interface ReportCluster {
  id: string;
  lat: number;
  lng: number;
  reports: RoadReport[];
  bgClass: string;
}

function getClusterBg(items: RoadReport[]): string {
  if (items.some((r) => r.roadStatus !== 'Resolved' && (r.issueType === 'Flooding' || r.issueType === 'Blocked'))) {
    return 'bg-[#DC2626]';
  }
  if (items.some((r) => r.roadStatus !== 'Resolved' && r.issueType === 'Leakage')) {
    return 'bg-[#0284C7]';
  }
  if (items.some((r) => r.roadStatus !== 'Resolved' && r.issueType === 'Shortage')) {
    return 'bg-amber-600';
  }
  if (items.some((r) => r.roadStatus !== 'Resolved' && r.issueType === 'WaterAccess')) {
    return 'bg-emerald-600';
  }
  return 'bg-slate-600';
}

function clusterVisibleReports(
  reports: RoadReport[],
  bounds: ViewportBounds | null,
  zoom: number,
  openReportId: string | null
): { singles: RoadReport[]; clusters: ReportCluster[] } {
  // Viewport bounds culling with generous 30% padding so panning feels seamless
  const filtered = bounds
    ? reports.filter((r) => {
        if (r.id === openReportId) return true;
        const latPad = (bounds.north - bounds.south) * 0.3;
        const lngPad = (bounds.east - bounds.west) * 0.3;
        return (
          r.lat >= bounds.south - latPad &&
          r.lat <= bounds.north + latPad &&
          r.lng >= bounds.west - lngPad &&
          r.lng <= bounds.east + lngPad
        );
      })
    : reports;

  if (zoom >= 14 || filtered.length <= 12) {
    return { singles: filtered, clusters: [] };
  }

  // Fast spatial grid bucketing scaled by zoom level (<1ms for thousands of reports)
  const cellDeg = zoom <= 9 ? 0.14 : zoom <= 11 ? 0.045 : zoom === 12 ? 0.022 : 0.011;
  const buckets = new Map<string, RoadReport[]>();
  const singles: RoadReport[] = [];

  for (const r of filtered) {
    if (r.id === openReportId) {
      singles.push(r);
      continue;
    }
    const key = `${Math.floor(r.lat / cellDeg)}:${Math.floor(r.lng / cellDeg)}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(r);
    else buckets.set(key, [r]);
  }

  const clusters: ReportCluster[] = [];
  for (const [key, items] of buckets) {
    if (items.length === 1) {
      singles.push(items[0]);
      continue;
    }
    let latSum = 0;
    let lngSum = 0;
    for (const item of items) {
      latSum += item.lat;
      lngSum += item.lng;
    }
    clusters.push({
      id: `cl_${key}`,
      lat: latSum / items.length,
      lng: lngSum / items.length,
      reports: items,
      bgClass: getClusterBg(items),
    });
  }

  return { singles, clusters };
}

function MapClusterMarker({
  cluster,
  onExpand,
}: {
  cluster: ReportCluster;
  onExpand: (pt: LatLngPoint) => void;
}) {
  return (
    <AdvancedMarker
      position={{ lat: cluster.lat, lng: cluster.lng }}
      title={`${cluster.reports.length} reports — tap to zoom in`}
      zIndex={11}
      onClick={() => onExpand({ lat: cluster.lat, lng: cluster.lng })}
    >
      <div
        className={`min-w-[38px] h-[38px] px-2 rounded-full ${cluster.bgClass} text-white border-[2.5px] border-white shadow-lg flex items-center justify-center text-xs font-extrabold tabular-nums hover:scale-110 transition-transform cursor-pointer ring-4 ring-white/30`}
      >
        {cluster.reports.length}
      </div>
    </AdvancedMarker>
  );
}

function ClusterZoomBridge({
  zoomTarget,
  onDone,
}: {
  zoomTarget: { point: LatLngPoint; seq: number } | null;
  onDone: () => void;
}) {
  const map = useMap();
  useEffect(() => {
    if (!map || !zoomTarget) return;
    map.panTo(zoomTarget.point);
    const currentZoom = map.getZoom() ?? 12;
    map.setZoom(Math.min(18, currentZoom + 2));
    onDone();
  }, [map, zoomTarget, onDone]);
  return null;
}

export const MapCanvas = memo(function MapCanvas({
  theme,
  center,
  onCenterChange,
  mapType,
  showTraffic,
  origin,
  destination,
  vehicle,
  reports,
  routeRefreshKey,
  fitReportsKey = 0,
  onRouteResult,
  onModeEtasChange,
  exploreCategory,
  onNearbyCountChange,
  pickingLocation,
  pickedLocation,
  onPickLocation,
  focusPoint,
  focusZoom,
  focusSeq = 0,
  openReportId,
  onOpenReportIdChange,
  isNavigating,
  userLocation,
  userAccuracyMeters = null,
  currentUserId,
  isAdmin,
  isAuthenticated,
  onRequireAuth,
  onReconfirmReport,
  onResolveReport,
  onFlagReport,
  onDeleteReport,
  onUsePlaceAsDestination,
  embedded = false,
}: MapCanvasProps) {
  const lastEmittedCenterRef = useRef<LatLngPoint>(center);
  const [zoomLevel, setZoomLevel] = useState(12);
  const [viewportBounds, setViewportBounds] = useState<ViewportBounds | null>(null);
  const [clusterZoomTarget, setClusterZoomTarget] = useState<{
    point: LatLngPoint;
    seq: number;
  } | null>(null);

  const handleClusterExpand = useCallback((point: LatLngPoint) => {
    setClusterZoomTarget({ point, seq: Date.now() });
  }, []);

  const clearClusterTarget = useCallback(() => {
    setClusterZoomTarget(null);
  }, []);

  const { singles, clusters } = useMemo(
    () => clusterVisibleReports(reports, viewportBounds, zoomLevel, openReportId),
    [reports, viewportBounds, zoomLevel, openReportId]
  );

  return (
    <div className={`w-full h-full relative ${pickingLocation ? 'cursor-crosshair' : ''}`}>
      <GoogleMap
        mapId="DEMO_MAP_ID"
        colorScheme={theme === 'dark' ? 'DARK' : 'LIGHT'}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        defaultCenter={center}
        defaultZoom={12}
        mapTypeId={mapType}
        gestureHandling="greedy"
        disableDefaultUI={true}
        zoomControl={!isNavigating}
        streetViewControl={false}
        fullscreenControl={false}
        mapTypeControl={false}
        onClick={(e) => {
          if (pickingLocation && e.detail.latLng) {
            onPickLocation({ lat: e.detail.latLng.lat, lng: e.detail.latLng.lng });
          } else {
            onOpenReportIdChange(null);
          }
        }}
        onIdle={(ev) => {
          const m = ev.map;
          const c = m.getCenter();
          const z = m.getZoom();
          const b = m.getBounds();
          if (typeof z === 'number' && z !== zoomLevel) {
            setZoomLevel(z);
          }
          if (b) {
            const ne = b.getNorthEast();
            const sw = b.getSouthWest();
            setViewportBounds({
              north: ne.lat(),
              east: ne.lng(),
              south: sw.lat(),
              west: sw.lng(),
            });
          }
          if (c) {
            const nextCenter = { lat: c.lat(), lng: c.lng() };
            const prev = lastEmittedCenterRef.current;
            // Only notify parent when settled center shifted > ~80m to eliminate redundant re-renders
            if (Math.abs(nextCenter.lat - prev.lat) > 0.0007 || Math.abs(nextCenter.lng - prev.lng) > 0.0007) {
              lastEmittedCenterRef.current = nextCenter;
              onCenterChange(nextCenter);
            }
          }
        }}
        className="w-full h-full"
      >
        <TrafficOverlay enabled={showTraffic} />
        <HazardCirclesLayer reports={reports} vehicle={vehicle} />
        <UserAccuracyCircle center={userLocation} accuracyMeters={userAccuracyMeters} />
        <MapCameraController focusPoint={focusPoint} focusZoom={focusZoom} focusSeq={focusSeq} />
        <FitReportsController fitReportsKey={fitReportsKey} reports={reports} />
        <ClusterZoomBridge zoomTarget={clusterZoomTarget} onDone={clearClusterTarget} />

        <RouteLayer
          origin={origin}
          destination={destination}
          vehicle={vehicle}
          reports={reports}
          routeRefreshKey={routeRefreshKey}
          isNavigating={isNavigating}
          embedded={embedded}
          onRouteResult={onRouteResult}
          onModeEtasChange={onModeEtasChange}
        />

        <NearbyPlacesLayer
          category={exploreCategory}
          center={center}
          onCountChange={onNearbyCountChange}
          onUseDestination={onUsePlaceAsDestination}
        />

        {/* Origin & Destination Pins */}
        {origin && (
          <AdvancedMarker position={origin.location} title={origin.name} zIndex={12}>
            <div className="w-5 h-5 rounded-full bg-[#1570D1] border-[3px] border-white shadow-md" />
          </AdvancedMarker>
        )}
        {destination && (
          <AdvancedMarker position={destination.location} title={destination.name} zIndex={13}>
            <div className="w-6 h-6 rounded-full bg-[#D92D20] border-[3px] border-white shadow-md flex items-center justify-center">
              <div className="w-2 h-2 rounded-full bg-white" />
            </div>
          </AdvancedMarker>
        )}

        {/* Live GPS puck during Start Navigation */}
        {userLocation && (
          <AdvancedMarker position={userLocation} title="Your location" zIndex={25}>
            <div className="relative flex items-center justify-center">
              <div className="w-9 h-9 rounded-full bg-[#1570D1]/25" />
              <div className="absolute w-4 h-4 rounded-full bg-[#1570D1] border-[3px] border-white shadow-md" />
            </div>
          </AdvancedMarker>
        )}

        {/* Temporary picked pin when reporting */}
        {pickedLocation && (
          <AdvancedMarker position={pickedLocation} title="Selected report pin" zIndex={22}>
            <div className="w-8 h-8 rounded-full bg-[#EA580C] border-[3px] border-white shadow-lg flex items-center justify-center text-white text-sm font-bold">
              +
            </div>
          </AdvancedMarker>
        )}

        {/* Clustered Reports when zoomed out (keeps DOM small at high volume) */}
        {clusters.map((cluster) => (
          <MapClusterMarker
            key={cluster.id}
            cluster={cluster}
            onExpand={handleClusterExpand}
          />
        ))}

        {/* Individual Visible Firestore Hazard Report Markers */}
        {singles.map((report) => (
          <ReportHazardMarker
            key={report.id}
            report={report}
            vehicle={vehicle}
            isOpen={openReportId === report.id}
            onToggle={() =>
              onOpenReportIdChange(openReportId === report.id ? null : report.id)
            }
            currentUserId={currentUserId}
            isAdmin={isAdmin}
            isAuthenticated={isAuthenticated}
            onRequireAuth={onRequireAuth}
            onReconfirm={onReconfirmReport}
            onResolve={onResolveReport}
            onFlag={onFlagReport}
            onDelete={onDeleteReport}
          />
        ))}
      </GoogleMap>
    </div>
  );
});
