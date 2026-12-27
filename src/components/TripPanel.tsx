import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Bell,
  BellRing,
  Bike,
  Bookmark,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Footprints,
  LocateFixed,
  LogOut,
  MapPin,
  Maximize2,
  Moon,
  Navigation,
  RefreshCw,
  ShieldAlert,
  Sun,
  ThumbsUp,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { WaymarkLogo } from './WaymarkLogo';
import { PlaceAutocompleteInput } from './PlaceAutocompleteInput';
import type { RouteComputationResult } from './MapCanvas';
import {
  formatReportAge,
  getFreshnessLabel,
  reportBlocksVehicle,
} from '../lib/routingEngine';
import { formatDistance, formatDuration } from '../lib/validation';
import type { NearbyLandmark } from '../lib/geocoding';
import type {
  LatLngPoint,
  ModeEtaMap,
  PlaceSelection,
  RoadReport,
  SavedTrip,
  VehicleMode,
  WeatherSnapshot,
} from '../lib/types';

type ReportFilter = 'all' | 'Flooding' | 'Blocked' | 'Signal' | 'Hazard';

function formatArrivalClock(durationMillis: number): string {
  const arrival = new Date(Date.now() + Math.max(0, durationMillis));
  return arrival.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function shortModeLabel(mode: VehicleMode): string {
  return mode === 'Motorcycle' ? 'Bike' : mode;
}

export type PanelTab = 'route' | 'reports' | 'saved';

interface TripPanelProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  user: User | null;
  isAdmin: boolean;
  onOpenAuth: () => void;
  onLogout: () => Promise<void>;
  origin: PlaceSelection | null;
  destination: PlaceSelection | null;
  onOriginChange: (p: PlaceSelection | null) => void;
  onDestinationChange: (p: PlaceSelection | null) => void;
  onSwap: () => void;
  vehicle: VehicleMode;
  onVehicleChange: (v: VehicleMode) => void;
  biasCenter: LatLngPoint;
  locating: boolean;
  locationError?: string | null;
  userAccuracyLabel?: string;
  nearbyLandmarks?: NearbyLandmark[];
  onSelectNearbyLandmark?: (landmark: NearbyLandmark) => void;
  onUseCurrentLocation: () => void;
  onPickOriginOnMap: () => void;
  onPickDestinationOnMap: () => void;
  routeResult: RouteComputationResult;
  modeEtas: ModeEtaMap;
  onRefreshRoute: () => void;
  onStartNavigation: () => void;
  onSaveTrip: () => Promise<void>;
  savingTrip: boolean;
  savedTrips: SavedTrip[];
  onLoadTrip: (trip: SavedTrip) => void;
  onDeleteTrip: (id: string) => Promise<void>;
  reports: RoadReport[];
  reportsLoading: boolean;
  reportsError: string | null;
  onRetryReports?: () => void;
  onFocusReport: (report: RoadReport) => void;
  onFitAllReports: () => void;
  alertsEnabled: boolean;
  onToggleAlerts: () => void;
  onReconfirmReport: (id: string) => Promise<void>;
  onResolveReport: (id: string) => Promise<void>;
  onDeleteReport: (id: string) => Promise<void>;
  onOpenReportModal: () => void;
  weather: WeatherSnapshot | null;
  onAskWhyChanged: () => void;
  activeTab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileSheetOpen: boolean;
  onCloseMobileSheet: () => void;
}

export function TripPanel({
  theme,
  onToggleTheme,
  user,
  isAdmin,
  onOpenAuth,
  onLogout,
  origin,
  destination,
  onOriginChange,
  onDestinationChange,
  onSwap,
  vehicle,
  onVehicleChange,
  biasCenter,
  locating,
  locationError,
  userAccuracyLabel,
  nearbyLandmarks = [],
  onSelectNearbyLandmark,
  onUseCurrentLocation,
  onPickOriginOnMap,
  onPickDestinationOnMap,
  routeResult,
  modeEtas,
  onRefreshRoute,
  onStartNavigation,
  onSaveTrip,
  savingTrip,
  savedTrips,
  onLoadTrip,
  onDeleteTrip,
  reports,
  reportsLoading,
  reportsError,
  onRetryReports,
  onFocusReport,
  onFitAllReports,
  alertsEnabled,
  onToggleAlerts,
  onReconfirmReport,
  onResolveReport,
  onDeleteReport,
  onOpenReportModal,
  weather,
  onAskWhyChanged,
  activeTab,
  onTabChange,
  collapsed,
  onToggleCollapse,
  mobileSheetOpen,
  onCloseMobileSheet,
}: TripPanelProps) {
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [reportFilter, setReportFilter] = useState<ReportFilter>('all');

  const activeEval = routeResult.evaluations[routeResult.selectedIndex] ?? null;
  const bypassedEval =
    routeResult.evaluations.find((ev) => ev.isBypassedRoute) ?? null;

  const activeReports = useMemo(
    () => reports.filter((r) => r.roadStatus !== 'Resolved'),
    [reports]
  );
  const activeReportsCount = activeReports.length;

  const categoryCounts = useMemo(() => {
    let flooding = 0;
    let blocked = 0;
    let signal = 0;
    let hazard = 0;
    for (const r of activeReports) {
      if (r.issueType === 'Flooding') flooding++;
      else if (r.issueType === 'Blocked') blocked++;
      else if (r.issueType === 'Signal') signal++;
      else hazard++;
    }
    return { flooding, blocked, signal, hazard };
  }, [activeReports]);

  const filteredReports = useMemo(() => {
    if (reportFilter === 'all') return reports;
    if (reportFilter === 'Hazard') {
      return reports.filter(
        (r) => r.issueType === 'Hazard' || r.issueType === 'Pothole' || r.issueType === 'StoppedCar'
      );
    }
    return reports.filter((r) => r.issueType === reportFilter);
  }, [reports, reportFilter]);

  const canShowRouteReady =
    activeEval &&
    (routeResult.status === 'route_found' ||
      routeResult.status === 'rerouted' ||
      routeResult.status === 'no_safe_route');

  const handleReportAction = async (id: string, fn: (rid: string) => Promise<void>) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setBusyReportId(id);
    try {
      await fn(id);
    } finally {
      setBusyReportId(null);
    }
  };

  const panelBody = (
    <>
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <WaymarkLogo subtitle="Flood & hazard-aware navigation" />

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {user ? (
            <div className="flex items-center gap-1">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'User'}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 object-cover"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center">
                  <UserIcon className="w-3.5 h-3.5" />
                </div>
              )}
              <button
                type="button"
                onClick={() => void onLogout()}
                aria-label="Sign out"
                title="Sign out"
                className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="h-9 px-3 rounded-lg bg-slate-900 dark:bg-[#1570D1] hover:bg-slate-800 dark:hover:bg-[#125fb2] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Sign in
            </button>
          )}

          {/* Desktop collapse */}
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Collapse panel"
            className="hidden md:flex w-9 h-9 rounded-full items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          {/* Mobile close sheet */}
          <button
            type="button"
            onClick={onCloseMobileSheet}
            aria-label="Close panel"
            className="flex md:hidden w-9 h-9 rounded-full items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Travel Mode Switcher (Walk / Motorcycle / Car) */}
      <div className="px-4 pt-3 shrink-0">
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
          {(
            [
              { mode: 'Walk', label: 'Walk', Icon: Footprints },
              { mode: 'Motorcycle', label: 'Bike', Icon: Bike },
              { mode: 'Car', label: 'Car', Icon: Car },
            ] as const
          ).map(({ mode, label, Icon }) => {
            const active = vehicle === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onVehicleChange(mode)}
                className={`h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Route Search Inputs */}
      {activeTab !== 'reports' && (
        <div className="px-4 pt-3 pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0 space-y-2">
              <PlaceAutocompleteInput
                id="waymark-origin"
                label="Start location"
                placeholder="Start (search or use GPS)"
                value={origin}
                onChange={onOriginChange}
                biasLat={biasCenter.lat}
                biasLng={biasCenter.lng}
                dotColor="#1570D1"
                allowCurrentLocation
                onUseCurrentLocation={onUseCurrentLocation}
                onPickOnMap={onPickOriginOnMap}
                locating={locating}
              />
              <PlaceAutocompleteInput
                id="waymark-destination"
                label="Destination"
                placeholder="Destination (any place or street)"
                value={destination}
                onChange={onDestinationChange}
                biasLat={biasCenter.lat}
                biasLng={biasCenter.lng}
                dotColor="#D92D20"
                onPickOnMap={onPickDestinationOnMap}
              />
            </div>
            <button
              type="button"
              onClick={onSwap}
              aria-label="Swap start and destination"
              className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0 cursor-pointer"
            >
              <ArrowUpDown className="w-4 h-4" />
            </button>
          </div>

          {userAccuracyLabel && origin?.name && (
            <div className="mt-2 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                <LocateFixed className="w-3 h-3 shrink-0" />
                <span className="truncate">GPS accuracy: {userAccuracyLabel}</span>
              </div>
              {origin.address && (
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate pl-4">
                  {origin.address}
                </div>
              )}
            </div>
          )}

          {nearbyLandmarks.length > 0 && onSelectNearbyLandmark && (
            <div className="mt-2 space-y-1">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Nearby places — pick your exact spot:
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {nearbyLandmarks.map((lm) => {
                  const selected = origin?.name.toLowerCase().startsWith(lm.name.toLowerCase());
                  return (
                    <button
                      key={lm.id}
                      type="button"
                      onClick={() => onSelectNearbyLandmark(lm)}
                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors shrink-0 ${
                        selected
                          ? 'bg-[#1570D1] border-[#1570D1] text-white'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {lm.name} · {lm.distanceMeters} m
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {locationError && (
            <div className="mt-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-[11px] text-amber-950 dark:text-amber-100 space-y-1.5">
              <div>{locationError}</div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onUseCurrentLocation}
                  className="font-semibold text-[#1570D1] dark:text-sky-400 underline cursor-pointer"
                >
                  Retry GPS
                </button>
                <button
                  type="button"
                  onClick={onPickOriginOnMap}
                  className="font-semibold text-slate-800 dark:text-slate-200 underline cursor-pointer"
                >
                  Pick on map
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Panel Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-100 dark:border-slate-800 shrink-0 text-xs font-semibold">
        {(
          [
            { id: 'route', label: 'Route' },
            { id: 'reports', label: `Reports (${activeReportsCount})` },
            { id: 'saved', label: `Saved (${savedTrips.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onTabChange(t.id)}
            className={`h-11 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === t.id
                ? 'border-[#1570D1] text-[#1570D1] dark:text-sky-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto panel-scroll p-4 space-y-3.5">
        {activeTab === 'route' && (
          <>
            {routeResult.status === 'idle' && (
              <div className="space-y-4 py-1">
                <div className="space-y-1.5">
                  <h2 className="text-[15px] font-bold text-slate-900 dark:text-white leading-snug">
                    Avoid flooded &amp; blocked roads before you leave.
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Waymark combines live commuter hazard alerts with Google Maps routing to find the safest open path for <strong>Walk</strong>, <strong>Bike</strong>, and <strong>Car</strong>.
                  </p>
                </div>

                {/* Clear visual explanation of map colors & core flow */}
                <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 text-xs">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1.5 w-4 h-1 rounded-full bg-[#1570D1] shrink-0" aria-hidden="true" />
                    <div className="text-slate-700 dark:text-slate-200 leading-snug">
                      <strong className="text-slate-900 dark:text-white">Safe detour route:</strong> Blue line automatically routes around active hazards.
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1 w-3.5 h-3.5 rounded-full bg-[#D92D20] border-2 border-white dark:border-slate-900 shrink-0" aria-hidden="true" />
                    <div className="text-slate-700 dark:text-slate-200 leading-snug">
                      <strong className="text-slate-900 dark:text-white">Live hazard pins:</strong> Red &amp; amber pins mark flooding, closures, or broken signals.
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1.5 w-4 h-0 border-t-2 border-dashed border-[#D92D20] shrink-0" aria-hidden="true" />
                    <div className="text-slate-700 dark:text-slate-200 leading-snug">
                      <strong className="text-slate-900 dark:text-white">Avoided road:</strong> Dashed red line shows blocked roads skipped for your safety.
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={onUseCurrentLocation}
                    className="h-10 px-3 rounded-xl bg-[#1570D1] hover:bg-[#125fb2] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                    {locating ? 'Locating…' : 'Use my GPS'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenReportModal}
                    className="h-10 px-3 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-[#D92D20] shrink-0" />
                    Report hazard
                  </button>
                </div>

                {activeReportsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onTabChange('reports')}
                    className="w-full h-10 px-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs font-semibold text-[#D92D20] dark:text-red-300 flex items-center justify-between cursor-pointer"
                  >
                    <span>{activeReportsCount} live hazard report{activeReportsCount === 1 ? '' : 's'} right now</span>
                    <span className="underline">View</span>
                  </button>
                )}
              </div>
            )}

            {routeResult.status === 'loading' && (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2.5">
                <RefreshCw className="w-4 h-4 animate-spin text-[#1570D1] dark:text-sky-400" />
                Finding the safest route for {vehicle}…
              </div>
            )}

            {routeResult.status === 'error' && (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-200 space-y-2">
                <div className="font-semibold">Route unavailable</div>
                <p>{routeResult.errorMessage}</p>
                <button
                  type="button"
                  onClick={onRefreshRoute}
                  className="font-semibold underline cursor-pointer"
                >
                  Retry calculation
                </button>
              </div>
            )}

            {routeResult.status === 'no_safe_route' && activeEval && (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-900 dark:text-red-200 space-y-2">
                <div className="flex items-center gap-2 font-bold text-[#D92D20] dark:text-red-400">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  No fully clear detour found
                </div>
                <p className="leading-relaxed">
                  All available roads cross reported hazards for{' '}
                  <strong>{vehicle}</strong> ({activeEval.blockingReports.map((r) => r.roadName).join(', ')}).
                </p>
                <button
                  type="button"
                  onClick={onAskWhyChanged}
                  className="font-semibold text-[#D92D20] dark:text-red-400 underline cursor-pointer"
                >
                  Ask Waymark for advice
                </button>
              </div>
            )}

            {routeResult.status === 'rerouted' && bypassedEval && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-950 dark:text-amber-100 space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  Safe detour active
                </div>
                <p className="leading-relaxed">
                  Avoided{' '}
                  <strong>
                    {bypassedEval.blockingReports.map((r) => r.roadName).join(', ')}
                  </strong>{' '}
                  (dashed red). Follow the highlighted blue route for {vehicle}.
                </p>
                <button
                  type="button"
                  onClick={onAskWhyChanged}
                  className="font-semibold text-[#1570D1] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Ask “Route kyun badla?”
                </button>
              </div>
            )}

            {canShowRouteReady && activeEval && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-none">
                      {formatDuration(activeEval.durationMillis)}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums truncate">
                      Arrive {formatArrivalClock(activeEval.durationMillis)} · {formatDistance(activeEval.distanceMeters)} · {shortModeLabel(vehicle)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onRefreshRoute}
                    aria-label="Recalculate route"
                    className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>

                {/* Real Multi-Mode Live ETA Comparison */}
                <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-700">
                  {(
                    [
                      { mode: 'Walk', label: 'Walk', Icon: Footprints },
                      { mode: 'Motorcycle', label: 'Bike', Icon: Bike },
                      { mode: 'Car', label: 'Car', Icon: Car },
                    ] as const
                  ).map(({ mode, label, Icon }) => {
                    const active = vehicle === mode;
                    const dur = active ? activeEval.durationMillis : modeEtas[mode];
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onVehicleChange(mode)}
                        className={`rounded-lg px-2 py-2 border text-center transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-50 dark:bg-sky-950/60 border-[#1570D1] text-[#1570D1] dark:text-sky-300'
                            : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1 text-[10px] font-semibold">
                          <Icon className="w-3 h-3 shrink-0" />
                          <span>{label}</span>
                        </div>
                        <div className="text-xs font-bold tabular-nums mt-0.5 whitespace-nowrap">
                          {dur ? formatDuration(dur) : '—'}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {activeEval.warningReports.length > 0 && (
                  <div className="text-xs text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-100 dark:border-slate-700">
                    Alerts nearby: {activeEval.warningReports.map((r) => r.roadName).join(', ')}
                  </div>
                )}

                {/* Primary Start Navigation Button */}
                <button
                  type="button"
                  onClick={onStartNavigation}
                  className={`w-full h-12 px-4 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.99] cursor-pointer ${
                    routeResult.status === 'no_safe_route'
                      ? 'bg-[#D92D20] hover:bg-[#b92418]'
                      : 'bg-[#1570D1] hover:bg-[#125fb2]'
                  }`}
                >
                  <Navigation className="w-4 h-4" />
                  {routeResult.status === 'no_safe_route' ? 'Start with caution' : 'Start'}
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onSaveTrip()}
                    disabled={savingTrip}
                    className="flex-1 h-10 px-3 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 disabled:opacity-60 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                    {savingTrip ? 'Saving…' : 'Save trip'}
                  </button>
                  <button
                    type="button"
                    onClick={onAskWhyChanged}
                    className="flex-1 h-10 px-3 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Explain route
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === 'reports' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  Live global hazards
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  Real community alerts · tap any card to locate
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onToggleAlerts}
                  title={alertsEnabled ? 'Hazard notifications on' : 'Enable hazard alerts'}
                  aria-label={alertsEnabled ? 'Disable hazard alerts' : 'Enable hazard alerts'}
                  className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                    alertsEnabled
                      ? 'bg-blue-50 dark:bg-sky-950/60 border-[#1570D1] text-[#1570D1] dark:text-sky-300'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {alertsEnabled ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                </button>
                {reports.length > 0 && (
                  <button
                    type="button"
                    onClick={onFitAllReports}
                    title="Show all reports on map"
                    aria-label="Show all reports on map"
                    className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Maximize2 className="w-3 h-3" />
                    Fit all
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenReportModal}
                  className="h-8 px-2.5 rounded-lg bg-[#D92D20] hover:bg-[#b92418] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  + Report
                </button>
              </div>
            </div>

            {/* Category filter bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'all', label: `All (${reports.length})` },
                  { id: 'Flooding', label: `Flood (${categoryCounts.flooding})` },
                  { id: 'Blocked', label: `Blocked (${categoryCounts.blocked})` },
                  { id: 'Signal', label: `Signal (${categoryCounts.signal})` },
                  { id: 'Hazard', label: `Other (${categoryCounts.hazard})` },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setReportFilter(chip.id)}
                  className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    reportFilter === chip.id
                      ? 'bg-slate-900 dark:bg-[#1570D1] border-slate-900 dark:border-[#1570D1] text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {reportsError ? (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-200 space-y-2">
                <div>{reportsError}</div>
                {onRetryReports && (
                  <button
                    type="button"
                    onClick={onRetryReports}
                    className="font-semibold underline cursor-pointer"
                  >
                    Retry
                  </button>
                )}
              </div>
            ) : reportsLoading && reports.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                Loading live reports…
              </div>
            ) : filteredReports.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center leading-relaxed">
                {reports.length === 0
                  ? 'No active community hazard reports yet. Tap + Report to publish the first real-time alert.'
                  : 'No reports match this category right now.'}
              </div>
            ) : (
              filteredReports.map((r) => {
                const freshness = getFreshnessLabel(r);
                const blocks = reportBlocksVehicle(r, vehicle);
                const isResolved = r.roadStatus === 'Resolved';
                const canDelete = Boolean(user && (r.createdBy === user.uid || isAdmin));
                const busy = busyReportId === r.id;

                return (
                  <div
                    key={r.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 space-y-2"
                  >
                    <button
                      type="button"
                      onClick={() => onFocusReport(r)}
                      className="w-full text-left cursor-pointer space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                          {r.roadName}
                        </span>
                        <span
                          className={`text-[11px] font-semibold whitespace-nowrap ${
                            isResolved
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : blocks
                              ? 'text-[#D92D20] dark:text-red-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {r.roadStatus}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {r.issueType} · {r.areaName} · {freshness} · {formatReportAge(r)}
                      </div>
                      <div className="text-xs text-slate-700 dark:text-slate-200 line-clamp-2 leading-relaxed">
                        {r.description}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap items-center justify-between gap-x-2">
                        <span>
                          Affects:{' '}
                          <strong className="text-slate-700 dark:text-slate-200">
                            {r.affectedVehicles.length > 0
                              ? r.affectedVehicles.map(shortModeLabel).join(', ')
                              : 'Info only'}
                          </strong>
                        </span>
                        <span>By {r.reporterName}</span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500 tabular-nums">
                        {r.lat.toFixed(5)}, {r.lng.toFixed(5)}
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-700/80">
                      <button
                        type="button"
                        onClick={() => onFocusReport(r)}
                        className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <MapPin className="w-3 h-3 text-[#1570D1] dark:text-sky-400" />
                        View
                      </button>

                      {!isResolved && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReportAction(r.id, onReconfirmReport)}
                            className="h-8 px-2.5 rounded-lg bg-blue-50 dark:bg-sky-950/60 hover:bg-blue-100 dark:hover:bg-sky-900/60 text-[#1570D1] dark:text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <ThumbsUp className="w-3 h-3" />
                            {r.confirmCount}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReportAction(r.id, onResolveReport)}
                            className="h-8 px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Cleared
                          </button>
                        </>
                      )}

                      {canDelete && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReportAction(r.id, onDeleteReport)}
                          aria-label={`Delete ${r.roadName}`}
                          className="ml-auto h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-600 dark:hover:text-red-400 cursor-pointer disabled:opacity-50"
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
        )}

        {activeTab === 'saved' && (
          <div className="space-y-2.5">
            {!user ? (
              <div className="text-xs text-slate-600 dark:text-slate-300 p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-3">
                <p>Sign in with Google to save your frequent routes and check them in one tap.</p>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="h-10 px-4 rounded-lg bg-slate-900 dark:bg-[#1570D1] text-white font-semibold cursor-pointer"
                >
                  Sign in with Google
                </button>
              </div>
            ) : savedTrips.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center leading-relaxed">
                No saved trips yet. Plan a route and tap <strong>Save trip</strong> to keep it here.
              </div>
            ) : (
              savedTrips.map((trip) => (
                <div
                  key={trip.id}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 flex items-start justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onLoadTrip(trip);
                      onTabChange('route');
                    }}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#1570D1] dark:text-sky-400 shrink-0" />
                      {trip.label}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {trip.vehicle} · {formatDistance(trip.lastDistanceMeters)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteTrip(trip.id)}
                    aria-label={`Delete ${trip.label}`}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-600 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Live Weather Footer Strip */}
      <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900/90 border-t border-slate-100 dark:border-slate-800 shrink-0">
        {weather && weather.source !== 'unavailable' ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {weather.isRaining ? (
                <CloudRain className="w-4 h-4 text-[#1570D1] dark:text-sky-400 shrink-0" />
              ) : (
                <Sun className="w-4 h-4 text-amber-500 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {weather.conditionLabel} ·{' '}
                  <span className="tabular-nums">
                    {weather.temperatureC != null ? `${Math.round(weather.temperatureC)}°C` : '—'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                  Rain {weather.rainProbabilityPct ?? 0}% · {weather.precipitationMm ?? 0} mm
                </div>
              </div>
            </div>
            {weather.alerts && weather.alerts.length > 0 && (
              <span className="text-[11px] font-semibold text-[#D92D20] dark:text-red-400 whitespace-nowrap">
                Rain alert
              </span>
            )}
          </div>
        ) : (
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Weather unavailable for current view
          </div>
        )}
      </div>
    </>
  );

  return (
    <>
      {/* Desktop Floating Sidebar */}
      {collapsed ? (
        <div className="hidden md:flex fixed top-4 left-4 z-30 items-center gap-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="h-12 px-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Open trip planner"
          >
            <WaymarkLogo compact />
            <ChevronRight className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          </button>
        </div>
      ) : (
        <aside
          className="hidden md:flex fixed top-3 left-3 bottom-3 z-30 w-[372px] bg-white/97 dark:bg-slate-900/97 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl flex-col overflow-hidden"
          aria-label="Waymark Trip Planner"
        >
          {panelBody}
        </aside>
      )}

      {/* Mobile Bottom Sheet Drawer */}
      {mobileSheetOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 flex items-end bg-slate-950/35"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseMobileSheet();
          }}
        >
          <aside
            className="animate-sheet-up w-full max-h-[82vh] bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 rounded-t-3xl shadow-2xl flex flex-col overflow-hidden"
            aria-label="Waymark Trip Planner"
          >
            <div className="pt-2.5 flex justify-center shrink-0">
              <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>
            {panelBody}
          </aside>
        </div>
      )}
    </>
  );
}
