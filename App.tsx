import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import { MotionConfig, motion } from 'framer-motion';
import { Toaster, toast as sonnerToast } from 'sonner';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  ClipboardList,
  CloudRain,
  Crosshair,
  Layers,
  LayoutDashboard,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Maximize2,
  MessageSquareText,
  Moon,
  Plus,
  Route as RouteIcon,
  Sun,
  ThumbsUp,
  TrafficCone,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useFirebaseAuth } from './lib/firebaseAuth';
import { formatFirestoreUserMessage } from './lib/firebase';
import {
  findNearbyLandmarks,
  reverseGeocodePoint,
  type NearbyLandmark,
} from './lib/geocoding';
import { formatAccuracyLabel, getAccurateCurrentLocation } from './lib/geolocation';
import {
  deleteReport,
  deleteUserTrip,
  flagReport,
  reconfirmReport,
  resolveReport,
  saveUserTrip,
  useLiveReports,
  useSavedChats,
  useSavedTrips,
} from './lib/firestoreData';
import { getIssueMeta, PRIMARY_WATER_TYPES } from './lib/issueMeta';
import { formatReportAge, getFreshnessLabel, haversineMeters } from './lib/routingEngine';
import { formatDistance, formatDuration } from './lib/validation';
import {
  MapCanvas,
  type ExploreCategory,
  type RouteComputationResult,
} from './components/MapCanvas';
import { WaterMapDrawer } from './components/WaterMapDrawer';
import { AuthModal } from './components/AuthModal';
import { ProfileModal } from './components/ProfileModal';
import { WaymarkLogo } from './components/WaymarkLogo';
import type {
  LatLngPoint,
  ModeEtaMap,
  PlaceSelection,
  RoadReport,
  SavedTrip,
  VehicleMode,
  WaterIssueType,
  WeatherSnapshot,
} from './lib/types';

// Lazy-load heavy secondary modules so initial mobile bundle stays ultra-light
const LiveInsightsCard = lazy(() =>
  import('./components/LiveInsightsCard').then((m) => ({ default: m.LiveInsightsCard }))
);
const ReportsLogView = lazy(() =>
  import('./components/ReportsLogView').then((m) => ({ default: m.ReportsLogView }))
);
const ReportModal = lazy(() =>
  import('./components/ReportModal').then((m) => ({ default: m.ReportModal }))
);
const AskWaymarkDrawer = lazy(() =>
  import('./components/AskWaymarkDrawer').then((m) => ({ default: m.AskWaymarkDrawer }))
);
const NavigationHUD = lazy(() =>
  import('./components/NavigationHUD').then((m) => ({ default: m.NavigationHUD }))
);

type AppView = 'overview' | 'map' | 'reports';

// Default map center: Karachi (Naya Nazimabad corridor) — works worldwide
const DEFAULT_CENTER: LatLngPoint = { lat: 24.9462, lng: 67.032 };
const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
const THEME_STORAGE_KEY = 'waymark-theme';

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY) || window.localStorage.getItem('paani-alert-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage access issues
  }
  return 'light';
}

function MapsLibsBridge({
  onReady,
}: {
  onReady: (libs: {
    geocoding: google.maps.GeocodingLibrary | null;
    places: google.maps.PlacesLibrary | null;
  }) => void;
}) {
  const geocodingLib = useMapsLibrary('geocoding');
  const placesLib = useMapsLibrary('places');
  useEffect(() => {
    onReady({ geocoding: geocodingLib, places: placesLib });
  }, [geocodingLib, placesLib, onReady]);
  return null;
}

export default function App() {
  const {
    user,
    authReady,
    signingIn,
    error: authError,
    notice: authNotice,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    resetPassword,
    updateProfile,
    logout,
    clearError,
  } = useFirebaseAuth();

  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [view, setView] = useState<AppView>('overview');
  const [overviewFilter, setOverviewFilter] = useState<'all' | WaterIssueType>('all');
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [authReason, setAuthReason] = useState<string | undefined>(undefined);

  const [mapDrawerCollapsed, setMapDrawerCollapsed] = useState(false);
  const [mobileMapDrawerOpen, setMobileMapDrawerOpen] = useState(false);

  const [mapCenter, setMapCenter] = useState<LatLngPoint>(DEFAULT_CENTER);
  const [focusPoint, setFocusPoint] = useState<LatLngPoint | null>(null);
  const [focusZoom, setFocusZoom] = useState<number>(15);
  const [focusSeq, setFocusSeq] = useState<number>(0);
  const [openReportId, setOpenReportId] = useState<string | null>(null);
  const [mapType, setMapType] = useState<'roadmap' | 'satellite'>('roadmap');
  const [showTraffic, setShowTraffic] = useState(false);
  const [exploreCategory, setExploreCategory] = useState<ExploreCategory>(null);
  const [nearbyCount, setNearbyCount] = useState(0);

  const geocodingLibRef = useRef<google.maps.GeocodingLibrary | null>(null);
  const placesLibRef = useRef<google.maps.PlacesLibrary | null>(null);
  const handleMapsLibsReady = useCallback(
    (libs: {
      geocoding: google.maps.GeocodingLibrary | null;
      places: google.maps.PlacesLibrary | null;
    }) => {
      geocodingLibRef.current = libs.geocoding;
      placesLibRef.current = libs.places;
    },
    []
  );

  const [origin, setOrigin] = useState<PlaceSelection | null>(null);
  const [destination, setDestination] = useState<PlaceSelection | null>(null);
  const [vehicle, setVehicle] = useState<VehicleMode>('Motorcycle');
  const [routeRefreshKey, setRouteRefreshKey] = useState(0);
  const [fitReportsKey, setFitReportsKey] = useState(0);
  const [modeEtas, setModeEtas] = useState<ModeEtaMap>({});
  const [routeResult, setRouteResult] = useState<RouteComputationResult>({
    status: 'idle',
    evaluations: [],
    selectedIndex: 0,
  });

  // Live Start Navigation mode state
  const [isNavigating, setIsNavigating] = useState(false);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [userLocation, setUserLocation] = useState<LatLngPoint | null>(null);
  const [userAccuracyMeters, setUserAccuracyMeters] = useState<number | null>(null);
  const [nearbyLandmarks, setNearbyLandmarks] = useState<NearbyLandmark[]>([]);
  const [locationError, setLocationError] = useState<string | null>(null);
  const geoWatchIdRef = useRef<number | null>(null);

  const [locating, setLocating] = useState(false);
  const [savingTrip, setSavingTrip] = useState(false);
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);

  // Real-time incoming alert banner + proactive problem Alert Center + optional browser notifications
  const [liveAlert, setLiveAlert] = useState<RoadReport | null>(null);
  const [alertCenterOpen, setAlertCenterOpen] = useState(false);
  const alertCenterRef = useRef<HTMLDivElement>(null);
  const [dismissedAlertBanner, setDismissedAlertBanner] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() => {
    try {
      return (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        (window.localStorage.getItem('waymark-notifs') === 'on' ||
          window.localStorage.getItem('paani-alert-notifs') === 'on')
      );
    } catch {
      return false;
    }
  });
  const seenReportIdsRef = useRef<Set<string>>(new Set());
  const alertedProximityIdsRef = useRef<Set<string>>(new Set());
  const alertsSeededRef = useRef(false);

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportInitialType, setReportInitialType] = useState<WaterIssueType>('Shortage');
  const [pickingTarget, setPickingTarget] = useState<'report' | 'origin' | 'destination' | null>(null);
  const pickingLocation = pickingTarget !== null;
  const [pickedLocation, setPickedLocation] = useState<LatLngPoint | null>(null);
  const [chatOpen, setChatOpen] = useState(false);

  // Optimistic local state so newly created, resolved, or deleted reports reflect instantly
  const [optimisticReports, setOptimisticReports] = useState<RoadReport[]>([]);
  const [resolvedIds, setResolvedIds] = useState<Set<string>>(() => new Set());
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());

  const {
    reports: liveReports,
    loading: reportsLoading,
    hasLoaded: reportsHasLoaded,
    error: reportsError,
    retry: retryReports,
  } = useLiveReports(authReady);
  const { trips: savedTrips } = useSavedTrips(authReady, user?.uid ?? null);
  const { messages: savedMessages } = useSavedChats(authReady, user?.uid ?? null);

  const reports = useMemo(() => {
    const map = new Map<string, RoadReport>();
    for (const r of liveReports) {
      if (deletedIds.has(r.id)) continue;
      map.set(r.id, resolvedIds.has(r.id) ? { ...r, roadStatus: 'Resolved' } : r);
    }
    for (const opt of optimisticReports) {
      if (deletedIds.has(opt.id)) continue;
      if (!map.has(opt.id)) {
        map.set(opt.id, resolvedIds.has(opt.id) ? { ...opt, roadStatus: 'Resolved' } : opt);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.lastConfirmedAtMs - a.lastConfirmedAtMs);
  }, [liveReports, optimisticReports, resolvedIds, deletedIds]);

  const activeReports = useMemo(
    () => reports.filter((r) => r.roadStatus !== 'Resolved'),
    [reports]
  );

  const metricCounts = useMemo(() => {
    const counts: Record<WaterIssueType, number> = {
      Shortage: 0,
      Leakage: 0,
      Flooding: 0,
      WaterAccess: 0,
    };
    for (const r of activeReports) {
      if (r.issueType in counts) {
        counts[r.issueType as WaterIssueType] += 1;
      } else if (r.issueType === 'Blocked') {
        counts.Flooding += 1;
      }
    }
    return counts;
  }, [activeReports]);

  const overviewFeedReports = useMemo(() => {
    if (overviewFilter === 'all') return activeReports.slice(0, 12);
    return activeReports
      .filter((r) =>
        overviewFilter === 'Flooding'
          ? r.issueType === 'Flooding' || r.issueType === 'Blocked'
          : r.issueType === overviewFilter
      )
      .slice(0, 12);
  }, [activeReports, overviewFilter]);

  // Proactive Problem Alerts: exclude positive Clean Water Points, rank by proximity -> urgency -> recency
  const problemAlerts = useMemo(() => {
    const refPoint = userLocation ?? mapCenter;
    const hasGps = Boolean(userLocation);
    const severityRank: Record<string, number> = {
      Critical: 4,
      High: 3,
      Medium: 2,
      Low: 1,
    };
    return activeReports
      .filter((r) => r.issueType !== 'WaterAccess')
      .map((report) => {
        const distanceMeters = haversineMeters(refPoint, { lat: report.lat, lng: report.lng });
        const isNearby = hasGps && distanceMeters <= 3000;
        const isUrgent = report.severity === 'Critical' || report.severity === 'High';
        return { report, distanceMeters, hasGps, isNearby, isUrgent };
      })
      .sort((a, b) => {
        if (a.isNearby !== b.isNearby) return a.isNearby ? -1 : 1;
        if (a.hasGps && b.hasGps && Math.abs(a.distanceMeters - b.distanceMeters) > 250) {
          return a.distanceMeters - b.distanceMeters;
        }
        const sevDiff = (severityRank[b.report.severity] ?? 0) - (severityRank[a.report.severity] ?? 0);
        if (sevDiff !== 0) return sevDiff;
        return b.report.lastConfirmedAtMs - a.report.lastConfirmedAtMs;
      });
  }, [activeReports, userLocation, mapCenter]);

  const nearbyProblemCount = useMemo(
    () => problemAlerts.filter((p) => p.isNearby).length,
    [problemAlerts]
  );

  useEffect(() => {
    if (optimisticReports.length === 0) return;
    const liveIds = new Set(liveReports.map((r) => r.id));
    if (optimisticReports.some((r) => liveIds.has(r.id))) {
      setOptimisticReports((prev) => prev.filter((r) => !liveIds.has(r.id)));
    }
  }, [liveReports, optimisticReports]);

  const isAdmin = Boolean(
    user?.emailVerified && user.email === 'imzaman2008@gmail.com'
  );

  // Sync Tailwind v4 class-based dark mode on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Fetch live weather around map center (debounced)
  const weatherLatKey = mapCenter.lat.toFixed(1);
  const weatherLngKey = mapCenter.lng.toFixed(1);
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetch(`/api/weather?lat=${weatherLatKey}&lng=${weatherLngKey}`)
        .then((res) => res.json())
        .then((data: WeatherSnapshot) => {
          if (!cancelled && data?.source) setWeather(data);
        })
        .catch(() => {
          if (!cancelled) setWeather(null);
        });
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [weatherLatKey, weatherLngKey]);

  const showToast = useCallback((msg: string) => {
    sonnerToast(msg);
  }, []);

  // Close Alert Center popover on outside click or Escape key
  useEffect(() => {
    if (!alertCenterOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (alertCenterRef.current && !alertCenterRef.current.contains(e.target as Node)) {
        setAlertCenterOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAlertCenterOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [alertCenterOpen]);

  // Notify cleanly on connectivity drops/recovery
  useEffect(() => {
    const onOffline = () => sonnerToast.warning('You are offline — showing last synced alerts.');
    const onOnline = () => sonnerToast.success('Back online — live updates resumed.');
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const triggerWaterAlert = useCallback(
    (report: RoadReport, subtitle?: string) => {
      setLiveAlert(report);
      setDismissedAlertBanner(false);
      const meta = getIssueMeta(report.issueType);
      if (
        alertsEnabled &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(`Waymark Alert: ${meta.label} at ${report.roadName}`, {
            body: subtitle || `${report.areaName} — ${report.description.slice(0, 120)}`,
          });
        } catch {
          // ignore notification API errors in sandboxed iframes
        }
      }
    },
    [alertsEnabled]
  );

  // Detect genuinely NEW reports arriving via real-time Firestore stream
  useEffect(() => {
    if (!reportsHasLoaded) return;
    if (!alertsSeededRef.current) {
      alertsSeededRef.current = true;
      seenReportIdsRef.current = new Set(liveReports.map((r) => r.id));
      return;
    }
    const freshIncoming = liveReports.filter(
      (r) => !seenReportIdsRef.current.has(r.id) && r.roadStatus !== 'Resolved'
    );
    for (const r of liveReports) {
      seenReportIdsRef.current.add(r.id);
    }
    if (freshIncoming.length > 0) {
      triggerWaterAlert(freshIncoming[0]);
    }
  }, [liveReports, reportsHasLoaded, triggerWaterAlert]);

  // Proactively alert user when GPS detects an active problem within 2.5 km
  useEffect(() => {
    if (!userLocation) return;
    const closestUnalerted = problemAlerts.find(
      (item) =>
        item.distanceMeters <= 2500 &&
        !alertedProximityIdsRef.current.has(item.report.id)
    );
    if (!closestUnalerted) return;
    alertedProximityIdsRef.current.add(closestUnalerted.report.id);
    const distLabel = formatDistance(closestUnalerted.distanceMeters);
    triggerWaterAlert(
      closestUnalerted.report,
      `${distLabel} away in ${closestUnalerted.report.areaName} — ${closestUnalerted.report.description.slice(0, 100)}`
    );
  }, [userLocation, problemAlerts, triggerWaterAlert]);

  const handleToggleAlerts = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('In-app live alerts are active.');
      return;
    }
    if (alertsEnabled) {
      setAlertsEnabled(false);
      try {
        window.localStorage.setItem('waymark-notifs', 'off');
      } catch {
        // ignore storage errors
      }
      showToast('Browser alerts muted (in-app alerts stay on).');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        setAlertsEnabled(true);
        try {
          window.localStorage.setItem('waymark-notifs', 'on');
        } catch {
          // ignore storage errors
        }
        showToast('Waymark live browser alerts enabled.');
      } else {
        showToast('Allow notifications in browser settings for pop-up alerts.');
      }
    } catch {
      showToast('In-app live alerts remain active.');
    }
  }, [alertsEnabled, showToast]);

  const openAuthPrompt = useCallback(
    (reason?: string) => {
      clearError();
      setAuthReason(reason);
      setAuthModalOpen(true);
    },
    [clearError]
  );

  useEffect(() => {
    if (user?.emailVerified && authModalOpen) {
      setAuthModalOpen(false);
    }
  }, [user, authModalOpen]);

  const activeEval = routeResult.evaluations[routeResult.selectedIndex] ?? null;
  const bypassedEval = routeResult.evaluations.find((e) => e.isBypassedRoute) ?? null;

  useEffect(() => {
    if (!isNavigating || voiceMuted) return;
    const step = activeEval?.steps?.[activeStepIndex];
    if (!step || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(
        `${step.instruction}${step.distanceMeters > 0 ? ` in ${formatDistance(step.distanceMeters)}` : ''}`
      );
      utter.rate = 1;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore unsupported TTS
    }
  }, [isNavigating, voiceMuted, activeStepIndex, activeEval]);

  useEffect(() => {
    if (!isNavigating) {
      if (geoWatchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(geoWatchIdRef.current);
        geoWatchIdRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      return;
    }

    if (navigator.geolocation) {
      geoWatchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 5000 }
      );
    }

    return () => {
      if (geoWatchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(geoWatchIdRef.current);
        geoWatchIdRef.current = null;
      }
    };
  }, [isNavigating]);

  const panToPoint = useCallback((pt: LatLngPoint, zoom = 15) => {
    setFocusZoom(zoom);
    setFocusPoint({ lat: pt.lat, lng: pt.lng });
    setFocusSeq((s) => s + 1);
  }, []);

  const handleStartNavigation = useCallback(() => {
    if (!activeEval) return;
    setActiveStepIndex(0);
    setView('map');
    setMapDrawerCollapsed(true);
    setMobileMapDrawerOpen(false);
    setChatOpen(false);
    setOpenReportId(null);
    setIsNavigating(true);

    const firstStepStart = activeEval.steps?.[0]?.startLocation ?? origin?.location;
    if (firstStepStart && firstStepStart.lat !== 0) {
      panToPoint(firstStepStart, 16);
    }
    showToast('Flood-safe guidance started.');
  }, [activeEval, origin, panToPoint, showToast]);

  const handleEndNavigation = useCallback(() => {
    setIsNavigating(false);
    setMapDrawerCollapsed(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const handleNavStepChange = useCallback(
    (nextIndex: number) => {
      setActiveStepIndex(nextIndex);
      const step = activeEval?.steps?.[nextIndex];
      if (step && step.startLocation.lat !== 0) {
        panToPoint(step.startLocation, 16);
      }
    },
    [activeEval, panToPoint]
  );

  const handleUseCurrentLocation = useCallback(async () => {
    setLocating(true);
    setLocationError(null);
    try {
      const fix = await getAccurateCurrentLocation((partial) => {
        setUserLocation(partial.point);
        setUserAccuracyMeters(partial.accuracyMeters);
        panToPoint(partial.point, partial.accuracyMeters <= 120 ? 16 : 14);
      });
      setUserLocation(fix.point);
      setUserAccuracyMeters(fix.accuracyMeters);
      panToPoint(fix.point, fix.accuracyMeters <= 120 ? 16 : 14);

      const [geo, landmarks] = await Promise.all([
        reverseGeocodePoint(geocodingLibRef.current, fix.point),
        findNearbyLandmarks(placesLibRef.current, fix.point, 220),
      ]);
      setNearbyLandmarks(landmarks);
      const label = geo?.displayName || `Current GPS (${fix.point.lat.toFixed(4)}, ${fix.point.lng.toFixed(4)})`;
      setOrigin({
        name: label,
        address: geo?.formattedAddress,
        location: fix.point,
      });

      const accText = formatAccuracyLabel(fix.accuracyMeters);
      showToast(
        fix.source === 'gps'
          ? `GPS located: ${label}${accText ? ` (${accText})` : ''}`
          : `Approximate location set (${accText || 'network'}). Pick your exact building.`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not detect your location. Pick your exact spot on the map.';
      setLocationError(msg);
      showToast(msg);
    } finally {
      setLocating(false);
    }
  }, [panToPoint, showToast]);

  const handleSelectNearbyLandmark = useCallback(
    (lm: NearbyLandmark) => {
      setOrigin({
        name: lm.name,
        address: lm.address,
        location: lm.location,
        placeId: lm.id,
      });
      setUserLocation(lm.location);
      panToPoint(lm.location, 17);
      showToast(`Exact spot selected: ${lm.name}`);
    },
    [panToPoint, showToast]
  );

  const handleSaveTrip = useCallback(async () => {
    if (!user) {
      openAuthPrompt('Sign in with Google to save your frequent flood-safe routes.');
      return;
    }
    if (!origin || !destination) return;
    setSavingTrip(true);
    try {
      await saveUserTrip({
        origin,
        destination,
        vehicle,
        distanceMeters: activeEval?.distanceMeters ?? 0,
      });
      showToast('Route saved to your account.');
    } catch {
      showToast('Could not save route. Please try again.');
    } finally {
      setSavingTrip(false);
    }
  }, [user, origin, destination, vehicle, activeEval, openAuthPrompt, showToast]);

  const handleLoadTrip = useCallback((trip: SavedTrip) => {
    setOrigin({
      name: trip.originName,
      location: { lat: trip.originLat, lng: trip.originLng },
    });
    setDestination({
      name: trip.destinationName,
      location: { lat: trip.destinationLat, lng: trip.destinationLng },
    });
    setVehicle(trip.vehicle);
    setView('map');
  }, []);

  const handleFocusReport = useCallback(
    (report: RoadReport) => {
      if (view === 'reports') {
        setView('map');
      }
      setMobileMapDrawerOpen(false);
      setOpenReportId(report.id);
      panToPoint({ lat: report.lat, lng: report.lng }, 16);
    },
    [view, panToPoint]
  );

  const handleOpenReport = useCallback((type: WaterIssueType = 'Shortage') => {
    setReportInitialType(type);
    setPickedLocation(null);
    setMobileMapDrawerOpen(false);
    setReportModalOpen(true);
  }, []);

  const handleMapPickComplete = useCallback(
    async (pt: LatLngPoint) => {
      const target = pickingTarget;
      setPickingTarget(null);
      if (target === 'report') {
        setPickedLocation(pt);
        setReportModalOpen(true);
        showToast('Pin placed at selected spot.');
        return;
      }
      const [geo, landmarks] = await Promise.all([
        reverseGeocodePoint(geocodingLibRef.current, pt),
        target === 'origin'
          ? findNearbyLandmarks(placesLibRef.current, pt, 220)
          : Promise.resolve([]),
      ]);
      const selection: PlaceSelection = {
        name: geo?.displayName || `${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}`,
        address: geo?.formattedAddress,
        location: pt,
      };
      if (target === 'origin') {
        setOrigin(selection);
        setNearbyLandmarks(landmarks);
        setLocationError(null);
      } else if (target === 'destination') {
        setDestination(selection);
      }
      setView('map');
      setMapDrawerCollapsed(false);
      setMobileMapDrawerOpen(true);
      showToast(`${target === 'origin' ? 'Start' : 'Destination'} set: ${selection.name}`);
    },
    [pickingTarget, showToast]
  );

  const handleReconfirmReport = useCallback(
    async (id: string) => {
      if (!user) {
        openAuthPrompt('Sign in with Google to confirm live water reports.');
        return;
      }
      setBusyReportId(id);
      try {
        await reconfirmReport(id);
        showToast('Confirmed — report marked active.');
      } catch (err) {
        showToast(formatFirestoreUserMessage(err));
      } finally {
        setBusyReportId(null);
      }
    },
    [user, openAuthPrompt, showToast]
  );

  const handleResolveReport = useCallback(
    async (id: string) => {
      if (!user) {
        openAuthPrompt('Sign in with Google to update water report status.');
        return;
      }
      setBusyReportId(id);
      try {
        await resolveReport(id);
        setResolvedIds((prev) => new Set(prev).add(id));
        setRouteRefreshKey((k) => k + 1);
        showToast('Status updated to resolved.');
      } catch (err) {
        showToast(formatFirestoreUserMessage(err));
      } finally {
        setBusyReportId(null);
      }
    },
    [user, openAuthPrompt, showToast]
  );

  const handleFlagReport = useCallback(
    async (id: string) => {
      try {
        await flagReport(id);
        showToast('Report flagged for review.');
      } catch (err) {
        showToast(formatFirestoreUserMessage(err));
      }
    },
    [showToast]
  );

  const handleDeleteReport = useCallback(
    async (id: string) => {
      if (!user) {
        openAuthPrompt('Sign in with Google to manage your reports.');
        return;
      }
      setBusyReportId(id);
      try {
        await deleteReport(id);
        setDeletedIds((prev) => new Set(prev).add(id));
        setOptimisticReports((prev) => prev.filter((r) => r.id !== id));
        setOpenReportId(null);
        setRouteRefreshKey((k) => k + 1);
        showToast('Report deleted.');
      } catch (err) {
        showToast(formatFirestoreUserMessage(err));
      } finally {
        setBusyReportId(null);
      }
    },
    [user, openAuthPrompt, showToast]
  );

  const handleDeleteTrip = useCallback(
    async (id: string) => {
      try {
        await deleteUserTrip(id);
        showToast('Saved route removed.');
      } catch (err) {
        showToast(formatFirestoreUserMessage(err));
      }
    },
    [showToast]
  );

  const routeContext = useMemo(
    () => ({
      originName: origin?.name,
      destinationName: destination?.name,
      distanceLabel: activeEval ? formatDistance(activeEval.distanceMeters) : undefined,
      durationLabel: activeEval ? formatDuration(activeEval.durationMillis) : undefined,
      rerouted: routeResult.status === 'rerouted',
      noSafeRoute: routeResult.status === 'no_safe_route',
      blockingNames:
        bypassedEval?.blockingReports.map((r) => r.roadName) ??
        activeEval?.blockingReports.map((r) => r.roadName) ??
        [],
    }),
    [origin?.name, destination?.name, activeEval, bypassedEval, routeResult.status]
  );

  if (!MAPS_API_KEY) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-[#F0F6FA] dark:bg-[#06121F] p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#0B1C2E] border border-slate-200 dark:border-cyan-900/40 rounded-2xl p-6 shadow-sm text-center space-y-2">
          <h1 className="text-lg font-bold text-[#0B2545] dark:text-white">
            Google Maps key unavailable
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Configure <code className="font-mono text-xs">VITE_GOOGLE_MAPS_API_KEY</code> to load the live Waymark map.
          </p>
        </div>
      </div>
    );
  }

  const rainWatch =
    weather &&
    weather.source !== 'unavailable' &&
    (weather.isRaining || (weather.rainProbabilityPct ?? 0) >= 40);

  return (
    <MotionConfig reducedMotion="user">
    <Toaster
      position="bottom-center"
      theme={theme}
      richColors
      offset={84}
      toastOptions={{
        className: 'font-sans text-xs font-semibold',
      }}
    />
    <APIProvider apiKey={MAPS_API_KEY} language="en" libraries={['marker', 'places', 'routes', 'geocoding']}>
      <MapsLibsBridge onReady={handleMapsLibsReady} />
      <div className="min-h-[100dvh] flex flex-col bg-[#F0F6FA] dark:bg-[#06121F] text-[#0B2545] dark:text-slate-100">
        {/* Quota Banner */}
        {quotaExceeded && (
          <div className="bg-amber-50 dark:bg-amber-950 border-b border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100 px-4 py-1.5 text-xs text-center z-50">
            Google Maps Platform quota reached.{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold"
            >
              Update quota
            </a>
          </div>
        )}

        {/* Top Civic Command Bar */}
        {!isNavigating && (
          <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-[#081A2C]/95 backdrop-blur-md border-b border-slate-200/90 dark:border-cyan-900/40 shrink-0">
            <div className="h-full max-w-[1600px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-3">
              {/* Brand */}
              <button
                type="button"
                onClick={() => setView('overview')}
                className="cursor-pointer shrink-0"
              >
                <span className="hidden sm:inline-flex">
                  <WaymarkLogo subtitle="Water & Rain Alerts" />
                </span>
                <span className="inline-flex sm:hidden">
                  <WaymarkLogo compact />
                </span>
              </button>

              {/* Desktop Navigation Tabs with smooth Framer Motion indicator */}
              <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1 bg-[#F0F6FA] dark:bg-[#0B2238] p-1 rounded-xl border border-slate-200/70 dark:border-cyan-900/40">
                {(
                  [
                    { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
                    { id: 'map', label: 'Water Map', Icon: MapIcon },
                    { id: 'reports', label: `Reports (${activeReports.length})`, Icon: ClipboardList },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = view === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setView(id)}
                      className={`relative h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                        active
                          ? 'text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#0B2545] dark:hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="waymark-nav-active"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg bg-[#0B2545] dark:bg-[#0E7490] shadow-sm"
                        />
                      )}
                      <Icon className="w-3.5 h-3.5 shrink-0 relative z-10" />
                      <span className="relative z-10">{label}</span>
                    </button>
                  );
                })}
              </nav>

              {/* Right Utility Controls */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {/* Live Open-Meteo Weather Readout */}
                {weather && weather.source !== 'unavailable' && (
                  <div
                    className={`hidden lg:flex items-center gap-2 h-9 px-3 rounded-xl border text-xs font-semibold whitespace-nowrap ${
                      rainWatch
                        ? 'bg-sky-50 dark:bg-cyan-950/60 border-sky-200 dark:border-cyan-800 text-[#0369A1] dark:text-cyan-300'
                        : 'bg-[#F6FAFC] dark:bg-[#0B2238] border-slate-200/80 dark:border-cyan-900/40 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {rainWatch ? (
                      <CloudRain className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    )}
                    <span className="tabular-nums">
                      {weather.temperatureC != null ? `${Math.round(weather.temperatureC)}°C` : '—'}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="tabular-nums">Rain {weather.rainProbabilityPct ?? 0}%</span>
                  </div>
                )}

                <div ref={alertCenterRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setAlertCenterOpen((o) => !o)}
                    title="Waymark Alerts"
                    aria-label={`Open alerts (${problemAlerts.length + (rainWatch ? 1 : 0)})`}
                    className={`relative w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                      alertCenterOpen || alertsEnabled
                        ? 'bg-cyan-50 dark:bg-cyan-950/60 border-cyan-300 dark:border-cyan-700 text-[#0E7490] dark:text-cyan-300'
                        : 'bg-white dark:bg-[#0B2238] border-slate-200/80 dark:border-cyan-900/40 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#112C45]'
                    }`}
                  >
                    {alertsEnabled || problemAlerts.length > 0 || rainWatch ? (
                      <BellRing className="w-4 h-4" />
                    ) : (
                      <Bell className="w-4 h-4" />
                    )}
                    {problemAlerts.length + (rainWatch ? 1 : 0) > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-bold flex items-center justify-center border-2 border-white dark:border-[#081A2C] tabular-nums">
                        {problemAlerts.length + (rainWatch ? 1 : 0)}
                      </span>
                    )}
                  </button>

                  {alertCenterOpen && (
                    <div
                      role="dialog"
                      aria-label="Waymark Alert Center"
                      className="fixed sm:absolute top-16 sm:top-11 right-3 sm:right-0 left-3 sm:left-auto sm:w-80 rounded-2xl bg-white dark:bg-[#0B1C2E] border border-slate-200 dark:border-cyan-900/45 shadow-2xl overflow-hidden z-50"
                    >
                      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-[#0B2545] text-white">
                        <div>
                          <div className="text-xs font-bold">Waymark Alerts</div>
                          <div className="text-[10px] text-cyan-200/80 tabular-nums">
                            {problemAlerts.length} active problem{problemAlerts.length === 1 ? '' : 's'}
                            {rainWatch ? ' · Rain watch active' : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setAlertCenterOpen(false)}
                          aria-label="Close alerts"
                          className="w-7 h-7 rounded-full flex items-center justify-center text-cyan-100 hover:bg-white/10 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-[#F6FAFC] dark:bg-[#0F243A]">
                        <span className="text-[11px] font-semibold text-[#0B2545] dark:text-slate-200">
                          Browser pop-up alerts
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleToggleAlerts()}
                          className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                            alertsEnabled
                              ? 'bg-[#0E7490] text-white'
                              : 'bg-white dark:bg-[#0B1C2E] border border-slate-200 dark:border-cyan-900/50 text-[#0B2545] dark:text-slate-200'
                          }`}
                        >
                          {alertsEnabled ? 'On' : 'Enable'}
                        </button>
                      </div>

                      <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        {rainWatch && weather && (
                          <div className="p-3 bg-sky-50/70 dark:bg-cyan-950/35 flex items-start gap-2.5">
                            <CloudRain className="w-4 h-4 text-[#0284C7] dark:text-cyan-400 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[#0B2545] dark:text-white">
                                Rain &amp; Flood Watch
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                                {weather.conditionLabel} · {weather.rainProbabilityPct ?? 0}% rain chance · {weather.precipitationMm ?? 0} mm.
                              </div>
                            </div>
                          </div>
                        )}

                        {problemAlerts.length === 0 && !rainWatch ? (
                          <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                            No active problems reported right now. We’ll alert you immediately when a new issue is reported.
                          </div>
                        ) : (
                          problemAlerts.slice(0, 8).map(({ report, distanceMeters, hasGps, isNearby }) => {
                            const meta = getIssueMeta(report.issueType);
                            return (
                              <button
                                key={report.id}
                                type="button"
                                onClick={() => {
                                  setAlertCenterOpen(false);
                                  handleFocusReport(report);
                                }}
                                className="w-full text-left p-3 hover:bg-[#F0F6FA] dark:hover:bg-[#11263D] flex items-start gap-2.5 cursor-pointer transition-colors"
                              >
                                <div className={`w-7 h-7 rounded-lg ${meta.pinBg} text-white flex items-center justify-center shrink-0 mt-0.5`}>
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className={`text-[10px] font-bold uppercase ${meta.badgeText}`}>
                                      {meta.shortLabel}
                                      {isNearby ? ' · Nearby' : ''}
                                    </span>
                                    <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                                      {hasGps ? formatDistance(distanceMeters) : formatReportAge(report)}
                                    </span>
                                  </div>
                                  <div className="text-xs font-bold text-[#0B2545] dark:text-white truncate">
                                    {report.roadName}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    {report.areaName}
                                  </div>
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                  className="w-9 h-9 rounded-xl border bg-white dark:bg-[#0B2238] border-slate-200/80 dark:border-cyan-900/40 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#112C45] flex items-center justify-center transition-colors cursor-pointer"
                >
                  {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>

                {user ? (
                  <button
                    type="button"
                    onClick={() => setProfileModalOpen(true)}
                    title="Edit profile"
                    aria-label={`Edit profile for ${user.displayName || ''}`}
                    className="h-9 pl-1.5 pr-2.5 rounded-xl border border-slate-200/80 dark:border-cyan-900/40 bg-white dark:bg-[#0B2238] hover:bg-slate-50 dark:hover:bg-[#112C45] flex items-center gap-2 cursor-pointer"
                  >
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName || 'User'}
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 rounded-lg object-cover"
                      />
                    ) : (
                      <UserIcon className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                    )}
                    <span className="hidden sm:inline text-xs font-semibold text-[#0B2545] dark:text-slate-100 max-w-[90px] truncate">
                      {(user.displayName || 'Account').split(' ')[0]}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openAuthPrompt()}
                    className="h-9 px-3.5 rounded-xl bg-[#0B2545] dark:bg-[#0E7490] hover:bg-[#0E3158] dark:hover:bg-[#0891B2] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Sign in
                  </button>
                )}
              </div>
            </div>
          </header>
        )}

        {/* MAIN VIEWPORT */}
        <main className="flex-1 flex flex-col relative">
          {/* 1. OVERVIEW — Civic Water & Rain Command Dashboard */}
          {view === 'overview' && !isNavigating && (
            <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 pb-28 md:pb-8 flex-1 grid grid-cols-1 lg:grid-cols-[440px_1fr] gap-5 items-start">
              {/* LEFT COLUMN: Mission + 2x2 Real Counts + Action + Feed */}
              <div className="space-y-4 min-w-0">
                {/* Proactive Problem Alert Card on Overview */}
                {!dismissedAlertBanner && (rainWatch || problemAlerts.length > 0) && (
                  <section
                    role="alert"
                    className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-900/60 shadow-sm space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-[#DC2626] text-white flex items-center justify-center shrink-0 mt-0.5">
                          <AlertTriangle className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-[#991B1B] dark:text-red-200">
                            {nearbyProblemCount > 0
                              ? `${nearbyProblemCount} Active Problem${nearbyProblemCount === 1 ? '' : 's'} Near You`
                              : rainWatch && problemAlerts.length === 0
                              ? 'Rain & Flood Watch Active'
                              : `${problemAlerts.length} Active Problem Alert${problemAlerts.length === 1 ? '' : 's'}`}
                          </div>
                          {problemAlerts[0] ? (
                            <p className="text-[11px] text-red-900/90 dark:text-red-100/85 mt-0.5 leading-snug">
                              <strong>{getIssueMeta(problemAlerts[0].report.issueType).label}</strong> at{' '}
                              <strong>{problemAlerts[0].report.roadName}</strong> ({problemAlerts[0].report.areaName})
                              {problemAlerts[0].hasGps ? ` · ${formatDistance(problemAlerts[0].distanceMeters)} away` : ''}
                            </p>
                          ) : rainWatch && weather ? (
                            <p className="text-[11px] text-red-900/90 dark:text-red-100/85 mt-0.5 leading-snug">
                              {weather.conditionLabel} · {weather.rainProbabilityPct ?? 0}% rain chance — watch for waterlogging.
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDismissedAlertBanner(true)}
                        aria-label="Dismiss problem alert"
                        className="text-red-500 hover:text-red-800 dark:hover:text-red-200 cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pl-10">
                      {problemAlerts[0] && (
                        <button
                          type="button"
                          onClick={() => handleFocusReport(problemAlerts[0].report)}
                          className="h-7 px-2.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-bold cursor-pointer"
                        >
                          View exact pin
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setChatOpen(true)}
                        className="h-7 px-2.5 rounded-lg bg-white dark:bg-red-950 border border-red-200 dark:border-red-800 text-[#991B1B] dark:text-red-200 text-[11px] font-semibold cursor-pointer"
                      >
                        Ask Waymark
                      </button>
                      {!alertsEnabled && (
                        <button
                          type="button"
                          onClick={() => void handleToggleAlerts()}
                          className="text-[11px] font-semibold text-[#991B1B] dark:text-red-300 underline cursor-pointer"
                        >
                          Enable pop-up alerts
                        </button>
                      )}
                    </div>
                  </section>
                )}

                {/* Mission Banner */}
                <section className="p-5 rounded-2xl bg-[#0B2545] text-white shadow-sm space-y-3 relative overflow-hidden">
                  <div className="space-y-1.5 relative">
                    <div className="text-[11px] font-bold uppercase tracking-widest text-cyan-300">
                      Waymark · Water &amp; Rain Alerts
                    </div>
                    <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight leading-tight">
                      Stay alerted to water shortages, leakages &amp; flooding — live.
                    </h1>
                    <p className="text-xs sm:text-[13px] text-cyan-100/85 leading-relaxed">
                      Crowd-verified alerts warn you about dry taps, broken pipelines, rain flooding, and open RO water points near you in real time.
                    </p>
                  </div>

                  {/* Mobile weather strip inside banner */}
                  {weather && weather.source !== 'unavailable' && (
                    <div className="lg:hidden flex items-center gap-2 text-xs text-cyan-100/90 pt-1">
                      {rainWatch ? (
                        <CloudRain className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      ) : (
                        <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      )}
                      <span className="tabular-nums">
                        {weather.conditionLabel} ·{' '}
                        {weather.temperatureC != null ? `${Math.round(weather.temperatureC)}°C` : '—'} · Rain{' '}
                        {weather.rainProbabilityPct ?? 0}%
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1 relative">
                    <button
                      type="button"
                      onClick={() => handleOpenReport('Shortage')}
                      className="flex-1 h-10 px-4 rounded-xl bg-[#0EA5E9] hover:bg-[#0284C7] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      Report Water Issue
                    </button>
                    <button
                      type="button"
                      disabled={locating}
                      onClick={() => void handleUseCurrentLocation()}
                      className="h-10 px-3.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      <LocateFixed className="w-3.5 h-3.5" />
                      {locating ? 'Locating…' : 'My GPS'}
                    </button>
                  </div>
                </section>

                {/* Exact Nearby Building Picker (shown after GPS fix to distinguish Saylani vs Zaitoon etc.) */}
                {(nearbyLandmarks.length > 0 || locationError) && (
                  <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0B1C2E] border border-slate-200/90 dark:border-cyan-900/40 shadow-sm space-y-2">
                    {locationError ? (
                      <div className="text-xs text-amber-800 dark:text-amber-300">
                        {locationError}
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[#0B2545] dark:text-white truncate">
                            Detected: {origin?.name || 'Current GPS'}
                          </span>
                          {userAccuracyMeters != null && (
                            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0 tabular-nums">
                              {formatAccuracyLabel(userAccuracyMeters)}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Tap your exact building if nearby:
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {nearbyLandmarks.slice(0, 5).map((lm) => {
                            const selected = origin?.name
                              .toLowerCase()
                              .startsWith(lm.name.toLowerCase());
                            return (
                              <button
                                key={lm.id}
                                type="button"
                                onClick={() => handleSelectNearbyLandmark(lm)}
                                className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                                  selected
                                    ? 'bg-[#0E7490] border-[#0E7490] text-white'
                                    : 'bg-[#F0F6FA] dark:bg-[#0F243A] border-slate-200 dark:border-cyan-900/40 text-[#0B2545] dark:text-slate-200 hover:bg-sky-100/70'
                                }`}
                              >
                                {lm.name} · {lm.distanceMeters} m
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* 2x2 Real Live Category Metrics (clickable to filter feed) */}
                <section className="grid grid-cols-2 gap-3" aria-label="Live water report counts">
                  {PRIMARY_WATER_TYPES.map((type) => {
                    const meta = getIssueMeta(type);
                    const Icon = meta.Icon;
                    const count = metricCounts[type];
                    const selected = overviewFilter === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() =>
                          setOverviewFilter((prev) => (prev === type ? 'all' : type))
                        }
                        className={`text-left p-3.5 rounded-2xl bg-white dark:bg-[#0B1C2E] border shadow-sm transition-all cursor-pointer flex items-center gap-3 ${
                          selected
                            ? `${meta.borderAccent} ring-2 ${meta.ringColor}/45`
                            : 'border-slate-200/90 dark:border-cyan-900/40 hover:border-cyan-400/60'
                        }`}
                      >
                        <div
                          className={`w-10 h-10 rounded-xl ${meta.pinBg} text-white flex items-center justify-center shrink-0`}
                        >
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-2xl font-extrabold text-[#0B2545] dark:text-white leading-none tabular-nums">
                            {count}
                          </div>
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-1 truncate">
                            {meta.label}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </section>

                {/* Live Incident Feed */}
                <section className="rounded-2xl bg-white dark:bg-[#0B1C2E] border border-slate-200/90 dark:border-cyan-900/40 shadow-sm overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-[#0B2545] dark:text-white truncate">
                        Live Community Feed
                      </h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {overviewFilter === 'all'
                          ? 'Real-time verified updates'
                          : `Filtered: ${getIssueMeta(overviewFilter).label}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {overviewFilter !== 'all' && (
                        <button
                          type="button"
                          onClick={() => setOverviewFilter('all')}
                          className="text-[11px] font-semibold text-[#0E7490] dark:text-cyan-400 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setView('reports')}
                        className="text-[11px] font-semibold text-[#0E7490] dark:text-cyan-400 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        Full log
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[420px] overflow-y-auto panel-scroll">
                    {reportsError ? (
                      <div className="p-4 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
                        <span>{reportsError}</span>
                        <button
                          type="button"
                          onClick={retryReports}
                          className="font-semibold underline cursor-pointer"
                        >
                          Retry
                        </button>
                      </div>
                    ) : reportsLoading && reports.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        Loading live community reports…
                      </div>
                    ) : overviewFeedReports.length === 0 ? (
                      <div className="p-6 text-center space-y-2.5">
                        <div className="text-xs font-bold text-[#0B2545] dark:text-white">
                          No active reports{overviewFilter !== 'all' ? ' in this category' : ' yet'}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
                          Only real citizen reports are shown here. Report a shortage, leak, flooding spot, or clean RO water point to start live tracking.
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenReport(overviewFilter === 'all' ? 'Shortage' : overviewFilter)
                          }
                          className="h-9 px-3.5 rounded-lg bg-[#0E7490] hover:bg-[#0891B2] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Submit Report
                        </button>
                      </div>
                    ) : (
                      overviewFeedReports.map((r) => {
                        const meta = getIssueMeta(r.issueType);
                        const Icon = meta.Icon;
                        const canDelete = Boolean(
                          user && (r.createdBy === user.uid || isAdmin)
                        );
                        const busy = busyReportId === r.id;

                        return (
                          <div key={r.id} className="p-3.5 space-y-2">
                            <button
                              type="button"
                              onClick={() => handleFocusReport(r)}
                              className="w-full text-left flex items-start gap-3 cursor-pointer"
                            >
                              <div
                                className={`w-9 h-9 rounded-lg ${meta.pinBg} text-white flex items-center justify-center shrink-0 mt-0.5`}
                              >
                                <Icon className="w-4 h-4" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <span className={`text-[10px] font-bold uppercase tracking-wide ${meta.badgeText}`}>
                                    {meta.shortLabel}
                                  </span>
                                  <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                                    {getFreshnessLabel(r)} · {formatReportAge(r)}
                                  </span>
                                </div>
                                <div className="text-xs font-bold text-[#0B2545] dark:text-white truncate mt-0.5">
                                  {r.roadName}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {r.areaName} · By {r.reporterName}
                                </div>
                                <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 line-clamp-2 leading-snug">
                                  {r.description}
                                </p>
                              </div>
                            </button>

                            <div className="flex flex-wrap items-center gap-1.5 pl-12">
                              <button
                                type="button"
                                onClick={() => handleFocusReport(r)}
                                className="h-7 px-2 rounded-md bg-[#F0F6FA] dark:bg-[#0F243A] text-[#0B2545] dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <MapPin className="w-3 h-3 text-[#0284C7]" />
                                Pin
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleReconfirmReport(r.id)}
                                className="h-7 px-2 rounded-md bg-sky-50 dark:bg-cyan-950/60 text-[#0E7490] dark:text-cyan-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <ThumbsUp className="w-3 h-3" />
                                {r.confirmCount}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleResolveReport(r.id)}
                                className="h-7 px-2 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                {meta.actionFixedLabel}
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleDeleteReport(r.id)}
                                  aria-label={`Delete ${r.roadName}`}
                                  className="ml-auto h-7 w-7 rounded-md flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>
              </div>

              {/* RIGHT COLUMN: Framed Live Water Radar + Real-Time Insights Charts */}
              <div className="space-y-5 min-w-0 lg:sticky lg:top-20">
              <section className="rounded-2xl bg-white dark:bg-[#0B1C2E] border border-slate-200/90 dark:border-cyan-900/40 shadow-sm overflow-hidden flex flex-col">
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-[#0B2545] dark:text-white flex items-center gap-2">
                      Live Water Radar
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {activeReports.length} active report{activeReports.length === 1 ? '' : 's'} · Clusters auto-group when zoomed out
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {reports.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFitReportsKey((k) => k + 1)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-cyan-900/40 bg-[#F6FAFC] dark:bg-[#0F243A] text-[11px] font-semibold text-[#0B2545] dark:text-slate-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Maximize2 className="w-3 h-3" />
                        Fit all
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setMapType((m) => (m === 'roadmap' ? 'satellite' : 'roadmap'))
                      }
                      className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-cyan-900/40 bg-[#F6FAFC] dark:bg-[#0F243A] text-[11px] font-semibold text-[#0B2545] dark:text-slate-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Layers className="w-3 h-3" />
                      {mapType === 'satellite' ? 'Map' : 'Satellite'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setView('map')}
                      className="h-8 px-2.5 rounded-lg bg-[#0B2545] dark:bg-[#0E7490] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <RouteIcon className="w-3 h-3" />
                      Full Map
                    </button>
                  </div>
                </div>

                {/* Framed Interactive Map */}
                <div className="w-full h-[360px] sm:h-[420px] lg:h-[470px] relative">
                  <MapCanvas
                    embedded
                    theme={theme}
                    center={mapCenter}
                    onCenterChange={setMapCenter}
                    mapType={mapType}
                    showTraffic={showTraffic}
                    origin={origin}
                    destination={destination}
                    vehicle={vehicle}
                    reports={reports}
                    routeRefreshKey={routeRefreshKey}
                    fitReportsKey={fitReportsKey}
                    onRouteResult={setRouteResult}
                    onModeEtasChange={setModeEtas}
                    exploreCategory={exploreCategory}
                    onNearbyCountChange={setNearbyCount}
                    pickingLocation={pickingLocation}
                    pickedLocation={pickedLocation}
                    onPickLocation={(pt) => {
                      void handleMapPickComplete(pt);
                    }}
                    focusPoint={focusPoint}
                    focusZoom={focusZoom}
                    focusSeq={focusSeq}
                    openReportId={openReportId}
                    onOpenReportIdChange={setOpenReportId}
                    isNavigating={isNavigating}
                    userLocation={userLocation}
                    userAccuracyMeters={userAccuracyMeters}
                    currentUserId={user?.uid ?? null}
                    isAdmin={isAdmin}
                    isAuthenticated={Boolean(user)}
                    onRequireAuth={openAuthPrompt}
                    onReconfirmReport={handleReconfirmReport}
                    onResolveReport={handleResolveReport}
                    onFlagReport={handleFlagReport}
                    onDeleteReport={handleDeleteReport}
                    onUsePlaceAsDestination={(place) => {
                      setDestination(place);
                      setView('map');
                    }}
                  />
                </div>

                {/* Compact Category Legend Footer */}
                <div className="px-4 py-2.5 bg-[#F6FAFC] dark:bg-[#08192A] border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  {PRIMARY_WATER_TYPES.map((type) => {
                    const meta = getIssueMeta(type);
                    return (
                      <div key={type} className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: meta.dotColor }}
                        />
                        <span>{meta.label}</span>
                      </div>
                    );
                  })}
                  <div className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#1570D1] ring-2 ring-[#1570D1]/25 shrink-0" />
                    <span>Your GPS</span>
                  </div>
                </div>
              </section>

              <Suspense
                fallback={
                  <div className="h-[220px] rounded-2xl bg-white dark:bg-[#0B1C2E] border border-slate-200/90 dark:border-cyan-900/40 animate-pulse" />
                }
              >
                <LiveInsightsCard
                  theme={theme}
                  weather={weather}
                  metricCounts={metricCounts}
                  activeTotal={activeReports.length}
                  onSelectCategory={(type) =>
                    setOverviewFilter((prev) => (prev === type ? 'all' : type))
                  }
                />
              </Suspense>
              </div>
            </div>
          )}

          {/* 2. WATER MAP — Full Interactive Radar + Location / Flood-Safe Route Drawer */}
          {(view === 'map' || isNavigating) && (
            <div className="relative flex-1 min-h-[calc(100dvh-64px)] w-full">
              <div className="absolute inset-0">
                <MapCanvas
                  theme={theme}
                  center={mapCenter}
                  onCenterChange={setMapCenter}
                  mapType={mapType}
                  showTraffic={showTraffic}
                  origin={origin}
                  destination={destination}
                  vehicle={vehicle}
                  reports={reports}
                  routeRefreshKey={routeRefreshKey}
                  fitReportsKey={fitReportsKey}
                  onRouteResult={setRouteResult}
                  onModeEtasChange={setModeEtas}
                  exploreCategory={exploreCategory}
                  onNearbyCountChange={setNearbyCount}
                  pickingLocation={pickingLocation}
                  pickedLocation={pickedLocation}
                  onPickLocation={(pt) => {
                    void handleMapPickComplete(pt);
                  }}
                  focusPoint={focusPoint}
                  focusZoom={focusZoom}
                  focusSeq={focusSeq}
                  openReportId={openReportId}
                  onOpenReportIdChange={setOpenReportId}
                  isNavigating={isNavigating}
                  userLocation={userLocation}
                  userAccuracyMeters={userAccuracyMeters}
                  currentUserId={user?.uid ?? null}
                  isAdmin={isAdmin}
                  isAuthenticated={Boolean(user)}
                  onRequireAuth={openAuthPrompt}
                  onReconfirmReport={handleReconfirmReport}
                  onResolveReport={handleResolveReport}
                  onFlagReport={handleFlagReport}
                  onDeleteReport={handleDeleteReport}
                  onUsePlaceAsDestination={(place) => {
                    setDestination(place);
                    setMapDrawerCollapsed(false);
                    setMobileMapDrawerOpen(true);
                  }}
                />
              </div>

              {!isNavigating && (
                <>
                  <WaterMapDrawer
                    collapsed={mapDrawerCollapsed}
                    onToggleCollapse={() => setMapDrawerCollapsed((c) => !c)}
                    mobileOpen={mobileMapDrawerOpen}
                    onCloseMobile={() => setMobileMapDrawerOpen(false)}
                    biasCenter={mapCenter}
                    locating={locating}
                    locationError={locationError}
                    userAccuracyLabel={formatAccuracyLabel(userAccuracyMeters)}
                    nearbyLandmarks={nearbyLandmarks}
                    onSelectNearbyLandmark={handleSelectNearbyLandmark}
                    onUseCurrentLocation={() => void handleUseCurrentLocation()}
                    exploreCategory={exploreCategory}
                    onToggleExplore={(cat) =>
                      setExploreCategory((prev) => (prev === cat ? null : cat))
                    }
                    nearbyCount={nearbyCount}
                    origin={origin}
                    destination={destination}
                    onOriginChange={(place) => {
                      setOrigin(place);
                      if (!place || place.placeId) setNearbyLandmarks([]);
                    }}
                    onDestinationChange={setDestination}
                    onSwap={() => {
                      setOrigin(destination);
                      setDestination(origin);
                    }}
                    onPickOriginOnMap={() => {
                      setMobileMapDrawerOpen(false);
                      setPickingTarget('origin');
                    }}
                    onPickDestinationOnMap={() => {
                      setMobileMapDrawerOpen(false);
                      setPickingTarget('destination');
                    }}
                    vehicle={vehicle}
                    onVehicleChange={setVehicle}
                    routeResult={routeResult}
                    modeEtas={modeEtas}
                    onRefreshRoute={() => setRouteRefreshKey((k) => k + 1)}
                    onStartNavigation={handleStartNavigation}
                    onSaveTrip={handleSaveTrip}
                    savingTrip={savingTrip}
                    savedTrips={savedTrips}
                    onLoadTrip={handleLoadTrip}
                    onDeleteTrip={handleDeleteTrip}
                    onAskAi={() => {
                      setMobileMapDrawerOpen(false);
                      setChatOpen(true);
                    }}
                  />

                  {/* Compact Floating Active Problem Alert Pill on Water Map — zero overlap across mobile & collapsed drawer */}
                  {problemAlerts[0] && (
                    <button
                      type="button"
                      onClick={() => handleFocusReport(problemAlerts[0].report)}
                      className={`absolute top-15 sm:top-4 left-3 right-3 sm:right-auto z-10 sm:max-w-[260px] lg:max-w-sm h-9 px-3 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-bold shadow-lg inline-flex items-center gap-1.5 cursor-pointer ${
                        mapDrawerCollapsed ? 'md:left-[152px]' : 'md:left-[388px]'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        Alert: {getIssueMeta(problemAlerts[0].report.issueType).shortLabel} — {problemAlerts[0].report.roadName}
                        {problemAlerts[0].hasGps ? ` (${formatDistance(problemAlerts[0].distanceMeters)})` : ''}
                      </span>
                    </button>
                  )}

                  {/* Top-Right Map Utility Controls */}
                  <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleUseCurrentLocation()}
                      aria-label="Center on my GPS"
                      className="h-9 px-3 rounded-xl bg-white/95 dark:bg-[#0B1C2E]/95 border border-slate-200 dark:border-cyan-900/40 shadow-md text-xs font-semibold text-[#0B2545] dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LocateFixed className="w-3.5 h-3.5 text-[#0E7490] dark:text-cyan-400" />
                      <span className="hidden sm:inline">My GPS</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowTraffic((t) => !t)}
                      className={`h-9 px-3 rounded-xl border shadow-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                        showTraffic
                          ? 'bg-[#0B2545] dark:bg-[#0E7490] border-transparent text-white'
                          : 'bg-white/95 dark:bg-[#0B1C2E]/95 border-slate-200 dark:border-cyan-900/40 text-[#0B2545] dark:text-slate-100'
                      }`}
                    >
                      <TrafficCone className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Traffic</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setMapType((m) => (m === 'roadmap' ? 'satellite' : 'roadmap'))
                      }
                      className="h-9 px-3 rounded-xl bg-white/95 dark:bg-[#0B1C2E]/95 border border-slate-200 dark:border-cyan-900/40 shadow-md text-xs font-semibold text-[#0B2545] dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">
                        {mapType === 'satellite' ? 'Map' : 'Satellite'}
                      </span>
                    </button>
                  </div>

                  {/* Mobile Floating Trigger to open Route & GPS sheet */}
                  {!mobileMapDrawerOpen && (
                    <button
                      type="button"
                      onClick={() => setMobileMapDrawerOpen(true)}
                      className="md:hidden absolute left-4 bottom-24 z-10 h-11 px-4 rounded-xl bg-[#0B2545] dark:bg-[#0E7490] text-white text-xs font-bold shadow-xl inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RouteIcon className="w-4 h-4" />
                      GPS &amp; Safe Route
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {/* 3. REPORTS — Full Filterable Transparency Log + CSV Export */}
          {view === 'reports' && !isNavigating && (
            <Suspense
              fallback={
                <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-40 rounded-2xl bg-white dark:bg-[#0B1C2E] border border-slate-200/90 dark:border-cyan-900/40 animate-pulse"
                    />
                  ))}
                </div>
              }
            >
              <ReportsLogView
                reports={reports}
                loading={reportsLoading}
                error={reportsError}
                onRetry={retryReports}
                currentUserId={user?.uid ?? null}
                isAdmin={isAdmin}
                onOpenReportModal={() => handleOpenReport('Shortage')}
                onFocusReport={handleFocusReport}
                onReconfirmReport={handleReconfirmReport}
                onResolveReport={handleResolveReport}
                onDeleteReport={handleDeleteReport}
              />
            </Suspense>
          )}
        </main>

        {/* Map-Picking Crosshair Banner */}
        {pickingLocation && (
          <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] px-4 py-2.5 rounded-xl bg-[#0B2545] text-white shadow-2xl flex items-center gap-2.5 text-xs font-semibold">
            <Crosshair className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="truncate">
              {pickingTarget === 'origin'
                ? 'Tap exact start building on the map'
                : pickingTarget === 'destination'
                ? 'Tap exact destination on the map'
                : 'Tap the exact water/rain issue spot on the map'}
            </span>
            <button
              type="button"
              onClick={() => {
                const prev = pickingTarget;
                setPickingTarget(null);
                if (prev === 'report') setReportModalOpen(true);
              }}
              aria-label="Cancel pin pick"
              className="ml-1 text-cyan-200 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Real-Time Incoming Alert Banner */}
        {liveAlert && !pickingLocation && !isNavigating && (
          <div
            role="alert"
            className="fixed top-20 right-4 left-4 sm:left-auto z-40 sm:max-w-sm rounded-2xl bg-[#0B2545] text-white border border-cyan-500/45 shadow-2xl p-3.5 flex items-start gap-3"
          >
            <div className={`w-9 h-9 rounded-xl ${getIssueMeta(liveAlert.issueType).pinBg} text-white flex items-center justify-center shrink-0`}>
              <BellRing className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold leading-snug">
                New {getIssueMeta(liveAlert.issueType).label}: {liveAlert.roadName}
              </div>
              <div className="text-[11px] text-cyan-100/80 mt-0.5 leading-snug">
                {liveAlert.areaName} · By {liveAlert.reporterName}
              </div>
              <div className="flex items-center gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => {
                    handleFocusReport(liveAlert);
                    setLiveAlert(null);
                  }}
                  className="text-[11px] font-bold text-cyan-300 hover:underline cursor-pointer"
                >
                  View exact pin
                </button>
                <button
                  type="button"
                  onClick={() => setLiveAlert(null)}
                  className="text-[11px] text-slate-300 hover:text-white cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLiveAlert(null)}
              aria-label="Dismiss live alert"
              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-300 hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Desktop Floating Ask Waymark Button */}
        {!isNavigating && !chatOpen && (
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="hidden md:inline-flex fixed bottom-5 right-5 z-30 h-12 px-4 rounded-2xl bg-[#0B2545] hover:bg-[#0E3158] dark:bg-[#0E7490] dark:hover:bg-[#0891B2] text-white text-xs font-bold shadow-2xl items-center gap-2 border border-cyan-400/30 cursor-pointer transition-transform active:scale-95"
          >
            <MessageSquareText className="w-4 h-4 text-cyan-300 dark:text-white" />
            Ask Waymark
          </button>
        )}

        {/* Mobile Bottom Navigation Bar */}
        {!isNavigating && !pickingLocation && (
          <nav
            aria-label="Mobile navigation"
            className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/97 dark:bg-[#081A2C]/97 backdrop-blur-md border-t border-slate-200 dark:border-cyan-900/40 pb-safe"
          >
            <div className="grid grid-cols-5 h-16 items-center px-1">
              <button
                type="button"
                onClick={() => setView('overview')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer ${
                  view === 'overview'
                    ? 'text-[#0E7490] dark:text-cyan-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <LayoutDashboard className="w-5 h-5" />
                Overview
              </button>

              <button
                type="button"
                onClick={() => setView('map')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer ${
                  view === 'map'
                    ? 'text-[#0E7490] dark:text-cyan-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <MapIcon className="w-5 h-5" />
                Map
              </button>

              <button
                type="button"
                onClick={() => handleOpenReport('Shortage')}
                className="flex flex-col items-center justify-center -mt-4 cursor-pointer"
                aria-label="Report water or rain issue"
              >
                <span className="w-12 h-12 rounded-2xl bg-[#0E7490] text-white shadow-lg flex items-center justify-center border-2 border-white dark:border-[#081A2C]">
                  <Plus className="w-6 h-6" />
                </span>
                <span className="text-[10px] font-semibold text-[#0B2545] dark:text-slate-200 mt-0.5">
                  Report
                </span>
              </button>

              <button
                type="button"
                onClick={() => setView('reports')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer ${
                  view === 'reports'
                    ? 'text-[#0E7490] dark:text-cyan-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <ClipboardList className="w-5 h-5" />
                Reports
              </button>

              <button
                type="button"
                onClick={() => setChatOpen(true)}
                className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400 cursor-pointer whitespace-nowrap"
              >
                <MessageSquareText className="w-5 h-5" />
                Ask AI
              </button>
            </div>
          </nav>
        )}

        {/* Active Turn-by-Turn Navigation HUD */}
        {isNavigating && activeEval && (
          <Suspense fallback={null}>
            <NavigationHUD
              evaluation={activeEval}
              vehicle={vehicle}
              destinationName={destination?.name || 'Destination'}
              reroutedFromNames={bypassedEval?.blockingReports.map((r) => r.roadName) ?? []}
              activeStepIndex={activeStepIndex}
              onStepChange={handleNavStepChange}
              voiceMuted={voiceMuted}
              onToggleVoice={() => setVoiceMuted((m) => !m)}
              onRecenter={() => {
                if (userLocation) panToPoint(userLocation, 16);
                else void handleUseCurrentLocation();
              }}
              onReportHere={() => {
                setIsNavigating(false);
                handleOpenReport('Flooding');
              }}
              onEndNavigation={handleEndNavigation}
            />
          </Suspense>
        )}

        {/* Report Modal */}
        <Suspense fallback={null}>
          <ReportModal
            open={reportModalOpen}
            onClose={() => setReportModalOpen(false)}
            isAuthenticated={Boolean(user)}
            currentUserId={user?.uid ?? null}
            currentUserName={user?.displayName ?? null}
            onRequireAuth={openAuthPrompt}
            pickedLocation={pickedLocation}
            defaultCenter={mapCenter}
            initialType={reportInitialType}
            onStartMapPick={() => {
              setReportModalOpen(false);
              setView('map');
              setPickingTarget('report');
            }}
            onSetPickedLocation={(pt) => {
              setPickedLocation(pt);
              setUserLocation(pt);
              panToPoint(pt, 16);
            }}
            onReportSaved={(saved) => {
              setOptimisticReports((prev) => [
                saved,
                ...prev.filter((r) => r.id !== saved.id),
              ]);
              seenReportIdsRef.current.add(saved.id);
              setRouteRefreshKey((k) => k + 1);
              panToPoint({ lat: saved.lat, lng: saved.lng }, 16);
              setOpenReportId(saved.id);
              showToast(
                `Published: ${getIssueMeta(saved.issueType).label} at ${saved.roadName}`
              );
            }}
          />
        </Suspense>

        {/* Ask Waymark Drawer */}
        <Suspense fallback={null}>
          <AskWaymarkDrawer
            open={chatOpen}
            onClose={() => setChatOpen(false)}
            isAuthenticated={Boolean(user)}
            onRequireAuth={openAuthPrompt}
            savedMessages={savedMessages}
            vehicle={vehicle}
            mapCenter={mapCenter}
            activeReports={activeReports}
            weather={weather}
            routeContext={routeContext}
          />
        </Suspense>

        {/* Auth Modal */}
        <AuthModal
          open={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          onSignIn={signInWithGoogle}
          onEmailSignIn={signInWithEmail}
          onEmailSignUp={signUpWithEmail}
          onPasswordReset={resetPassword}
          onClearFeedback={clearError}
          signingIn={signingIn}
          error={authError}
          notice={authNotice}
          reason={authReason}
        />
        {user && (
          <ProfileModal
            open={profileModalOpen}
            user={user}
            onClose={() => setProfileModalOpen(false)}
            onSave={updateProfile}
            onSignOut={logout}
          />
        )}
      </div>
    </APIProvider>
    </MotionConfig>
  );
}
