import { useEffect } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Bike,
  Bookmark,
  Car,
  ChevronLeft,
  ChevronRight,
  Footprints,
  Fuel,
  Hospital,
  LocateFixed,
  Navigation,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { PlaceAutocompleteInput } from './PlaceAutocompleteInput';
import type { ExploreCategory, RouteComputationResult } from './MapCanvas';
import { formatDistance, formatDuration } from '../lib/validation';
import type { NearbyLandmark } from '../lib/geocoding';
import type {
  LatLngPoint,
  ModeEtaMap,
  PlaceSelection,
  SavedTrip,
  VehicleMode,
} from '../lib/types';

function formatArrivalClock(durationMillis: number): string {
  const arrival = new Date(Date.now() + Math.max(0, durationMillis));
  return arrival.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

interface WaterMapDrawerProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  biasCenter: LatLngPoint;
  locating: boolean;
  locationError: string | null;
  userAccuracyLabel: string;
  nearbyLandmarks: NearbyLandmark[];
  onSelectNearbyLandmark: (lm: NearbyLandmark) => void;
  onUseCurrentLocation: () => void;
  exploreCategory: ExploreCategory;
  onToggleExplore: (cat: Exclude<ExploreCategory, null>) => void;
  nearbyCount: number;
  origin: PlaceSelection | null;
  destination: PlaceSelection | null;
  onOriginChange: (p: PlaceSelection | null) => void;
  onDestinationChange: (p: PlaceSelection | null) => void;
  onSwap: () => void;
  onPickOriginOnMap: () => void;
  onPickDestinationOnMap: () => void;
  vehicle: VehicleMode;
  onVehicleChange: (v: VehicleMode) => void;
  routeResult: RouteComputationResult;
  modeEtas: ModeEtaMap;
  onRefreshRoute: () => void;
  onStartNavigation: () => void;
  onSaveTrip: () => Promise<void>;
  savingTrip: boolean;
  savedTrips: SavedTrip[];
  onLoadTrip: (trip: SavedTrip) => void;
  onDeleteTrip: (id: string) => Promise<void>;
  onAskAi: () => void;
}

export function WaterMapDrawer({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  biasCenter,
  locating,
  locationError,
  userAccuracyLabel,
  nearbyLandmarks,
  onSelectNearbyLandmark,
  onUseCurrentLocation,
  exploreCategory,
  onToggleExplore,
  nearbyCount,
  origin,
  destination,
  onOriginChange,
  onDestinationChange,
  onSwap,
  onPickOriginOnMap,
  onPickDestinationOnMap,
  vehicle,
  onVehicleChange,
  routeResult,
  modeEtas,
  onRefreshRoute,
  onStartNavigation,
  onSaveTrip,
  savingTrip,
  savedTrips,
  onLoadTrip,
  onDeleteTrip,
  onAskAi,
}: WaterMapDrawerProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen, onCloseMobile]);

  const activeEval = routeResult.evaluations[routeResult.selectedIndex] ?? null;
  const bypassedEval = routeResult.evaluations.find((e) => e.isBypassedRoute) ?? null;

  const canShowRouteReady =
    activeEval &&
    (routeResult.status === 'route_found' ||
      routeResult.status === 'rerouted' ||
      routeResult.status === 'no_safe_route');

  const body = (
    <>
      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-sm font-bold text-[#0B2545] dark:text-white truncate">
            Location &amp; Flood-Safe Route
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            Verify exact GPS &amp; check detours around flooding
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label="Collapse drawer"
          className="hidden md:flex w-8 h-8 rounded-full items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close drawer"
          className="flex md:hidden w-8 h-8 rounded-full items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto panel-scroll p-4 space-y-4">
        {/* Exact GPS + Nearby Building Picker */}
        <div className="p-3 rounded-xl bg-[#F0F6FA] dark:bg-[#0F243A] border border-slate-200/80 dark:border-cyan-900/40 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#0B2545] dark:text-white">
              Your Exact Location
            </span>
            <button
              type="button"
              disabled={locating}
              onClick={onUseCurrentLocation}
              className="h-8 px-2.5 rounded-lg bg-[#0E7490] hover:bg-[#0891B2] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <LocateFixed className="w-3 h-3" />
              {locating ? 'Locating…' : 'Detect GPS'}
            </button>
          </div>
          {userAccuracyLabel && origin?.name && (
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium leading-snug">
              {origin.name} ({userAccuracyLabel})
            </div>
          )}
          {locationError && (
            <div className="text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
              {locationError}
            </div>
          )}
          {nearbyLandmarks.length > 0 && (
            <div className="space-y-1 pt-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Select exact building nearby:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {nearbyLandmarks.slice(0, 5).map((lm) => {
                  const selected = origin?.name.toLowerCase().startsWith(lm.name.toLowerCase());
                  return (
                    <button
                      key={lm.id}
                      type="button"
                      onClick={() => onSelectNearbyLandmark(lm)}
                      className={`h-7 px-2 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#0E7490] border-[#0E7490] text-white'
                          : 'bg-white dark:bg-[#0B1C2E] border-slate-200 dark:border-cyan-900/50 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {lm.name} · {lm.distanceMeters} m
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Nearby Emergency Services */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#0B2545] dark:text-white">
              Nearby Essentials
            </span>
            {exploreCategory && nearbyCount > 0 && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {nearbyCount} found
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onToggleExplore('hospital')}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                exploreCategory === 'hospital'
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-white dark:bg-[#0F243A] border-slate-200 dark:border-cyan-900/40 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
              }`}
            >
              <Hospital className="w-3.5 h-3.5" />
              Hospitals
            </button>
            <button
              type="button"
              onClick={() => onToggleExplore('fuel')}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                exploreCategory === 'fuel'
                  ? 'bg-[#0B2545] dark:bg-[#0E7490] border-transparent text-white'
                  : 'bg-white dark:bg-[#0F243A] border-slate-200 dark:border-cyan-900/40 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
              }`}
            >
              <Fuel className="w-3.5 h-3.5" />
              Fuel Stations
            </button>
          </div>
        </div>

        {/* Flood-Safe Route Check */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="text-xs font-bold text-[#0B2545] dark:text-white">
            Flood-Safe Route Check
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 bg-[#F0F6FA] dark:bg-[#071525] rounded-xl">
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
                  className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#0E7490] text-[#0B2545] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#0B2545] dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex-1 min-w-0 space-y-2">
              <PlaceAutocompleteInput
                id="paani-origin"
                label="Start location"
                placeholder="Start (or use GPS)"
                value={origin}
                onChange={onOriginChange}
                biasLat={biasCenter.lat}
                biasLng={biasCenter.lng}
                dotColor="#0E7490"
                allowCurrentLocation
                onUseCurrentLocation={onUseCurrentLocation}
                onPickOnMap={onPickOriginOnMap}
                locating={locating}
              />
              <PlaceAutocompleteInput
                id="paani-destination"
                label="Destination"
                placeholder="Where to?"
                value={destination}
                onChange={onDestinationChange}
                biasLat={biasCenter.lat}
                biasLng={biasCenter.lng}
                dotColor="#DC2626"
                onPickOnMap={onPickDestinationOnMap}
              />
            </div>
            <button
              type="button"
              onClick={onSwap}
              aria-label="Swap start and destination"
              className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
            >
              <ArrowUpDown className="w-4 h-4" />
            </button>
          </div>

          {routeResult.status === 'loading' && (
            <div className="p-3 rounded-xl bg-[#F0F6FA] dark:bg-[#0F243A] text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#0284C7]" />
              Checking active flood pins &amp; safe routes…
            </div>
          )}

          {routeResult.status === 'error' && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-200">
              {routeResult.errorMessage}
            </div>
          )}

          {routeResult.status === 'no_safe_route' && activeEval && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-900 dark:text-red-200 space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-[#DC2626] dark:text-red-400">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Flooding on all routes
              </div>
              <p>
                Every route crosses: {activeEval.blockingReports.map((r) => r.roadName).join(', ')}.
              </p>
            </div>
          )}

          {routeResult.status === 'rerouted' && bypassedEval && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-950 dark:text-amber-100 space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                Flood-safe detour active
              </div>
              <p>
                Avoided {bypassedEval.blockingReports.map((r) => r.roadName).join(', ')}.
              </p>
            </div>
          )}

          {canShowRouteReady && activeEval && (
            <div className="p-3.5 rounded-xl bg-[#F0F6FA] dark:bg-[#0F243A] border border-slate-200/80 dark:border-cyan-900/40 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <div className="text-xl font-extrabold text-[#0B2545] dark:text-white tabular-nums leading-none">
                    {formatDuration(activeEval.durationMillis)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    Arrive {formatArrivalClock(activeEval.durationMillis)} · {formatDistance(activeEval.distanceMeters)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRefreshRoute}
                  aria-label="Recalculate route"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-white dark:hover:bg-[#132E4A] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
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
                      className={`rounded-lg px-1.5 py-1.5 border text-center cursor-pointer transition-colors ${
                        active
                          ? 'bg-white dark:bg-[#0E7490] border-[#0284C7] dark:border-[#0E7490] text-[#0B2545] dark:text-white'
                          : 'bg-white/70 dark:bg-[#0B1C2E] border-slate-200 dark:border-cyan-900/40 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-center gap-1 text-[10px] font-semibold">
                        <Icon className="w-3 h-3" />
                        <span>{label}</span>
                      </div>
                      <div className="text-[11px] font-bold tabular-nums mt-0.5">
                        {dur ? formatDuration(dur) : '—'}
                      </div>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={onStartNavigation}
                className={`w-full h-11 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer ${
                  routeResult.status === 'no_safe_route'
                    ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                    : 'bg-[#0E7490] hover:bg-[#0891B2]'
                }`}
              >
                <Navigation className="w-4 h-4" />
                Start Route
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onSaveTrip()}
                  disabled={savingTrip}
                  className="flex-1 h-9 rounded-lg bg-white dark:bg-[#0B1C2E] border border-slate-200 dark:border-cyan-900/40 text-xs font-semibold text-[#0B2545] dark:text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  {savingTrip ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={onAskAi}
                  className="flex-1 h-9 rounded-lg bg-white dark:bg-[#0B1C2E] border border-slate-200 dark:border-cyan-900/40 text-xs font-semibold text-[#0E7490] dark:text-cyan-300 cursor-pointer"
                >
                  Ask Waymark
                </button>
              </div>
            </div>
          )}

          {savedTrips.length > 0 && (
            <div className="pt-2 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Saved routes
              </div>
              {savedTrips.map((trip) => (
                <div
                  key={trip.id}
                  className="p-2.5 rounded-lg bg-[#F6FAFC] dark:bg-[#0F243A] border border-slate-200/70 dark:border-cyan-900/35 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => onLoadTrip(trip)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#0B2545] dark:text-white truncate">
                      {trip.label}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {trip.vehicle === 'Motorcycle' ? 'Bike' : trip.vehicle} · {formatDistance(trip.lastDistanceMeters)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteTrip(trip.id)}
                    aria-label={`Delete ${trip.label}`}
                    className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );

  return (
    <>
      {collapsed ? (
        <button
          type="button"
          onClick={onToggleCollapse}
          className="hidden md:flex fixed top-20 left-4 z-20 h-10 px-3 rounded-xl bg-white dark:bg-[#0B1C2E] border border-slate-200 dark:border-cyan-900/40 shadow-lg items-center gap-1.5 text-xs font-semibold text-[#0B2545] dark:text-white cursor-pointer"
        >
          <span>Route &amp; GPS</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      ) : (
        <aside className="hidden md:flex absolute top-4 left-4 bottom-4 z-20 w-[356px] bg-white/97 dark:bg-[#0B1C2E]/97 backdrop-blur-md border border-slate-200 dark:border-cyan-900/40 rounded-2xl shadow-xl flex-col overflow-hidden">
          {body}
        </aside>
      )}

      {mobileOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 flex items-end bg-[#06121F]/45"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          <aside className="animate-sheet-up w-full max-h-[82dvh] bg-white dark:bg-[#0B1C2E] border-t border-slate-200 dark:border-cyan-900/40 rounded-t-3xl shadow-2xl flex flex-col overflow-hidden">
            <div className="pt-2.5 flex justify-center shrink-0">
              <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>
            {body}
          </aside>
        </div>
      )}
    </>
  );
}
