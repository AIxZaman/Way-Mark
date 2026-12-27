import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  LocateFixed,
  Navigation,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { formatDistance, formatDuration } from '../lib/validation';
import type { RouteEvaluation, RouteStep, VehicleMode } from '../lib/types';

interface NavigationHUDProps {
  evaluation: RouteEvaluation;
  vehicle: VehicleMode;
  destinationName: string;
  reroutedFromNames: string[];
  activeStepIndex: number;
  onStepChange: (nextIndex: number) => void;
  voiceMuted: boolean;
  onToggleVoice: () => void;
  onRecenter: () => void;
  onReportHere: () => void;
  onEndNavigation: () => void;
}

function getManeuverIcon(maneuver?: string) {
  const m = (maneuver || '').toUpperCase();
  if (m.includes('LEFT')) return CornerUpLeft;
  if (m.includes('RIGHT')) return CornerUpRight;
  if (m.includes('STRAIGHT') || m.includes('DEPART')) return ArrowUp;
  return Navigation;
}

function formatArrivalTime(remainingMillis: number): string {
  const arrival = new Date(Date.now() + Math.max(0, remainingMillis));
  return arrival.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function NavigationHUD({
  evaluation,
  vehicle,
  destinationName,
  reroutedFromNames,
  activeStepIndex,
  onStepChange,
  voiceMuted,
  onToggleVoice,
  onRecenter,
  onReportHere,
  onEndNavigation,
}: NavigationHUDProps) {
  const steps: RouteStep[] = evaluation.steps ?? [];
  const safeIndex = steps.length > 0 ? Math.max(0, Math.min(steps.length - 1, activeStepIndex)) : 0;
  const currentStep = steps[safeIndex] ?? null;

  const remainingDistance =
    steps.length > 0
      ? steps.slice(safeIndex).reduce((sum, s) => sum + s.distanceMeters, 0)
      : evaluation.distanceMeters;
  const remainingMillis =
    steps.length > 0
      ? steps.slice(safeIndex).reduce((sum, s) => sum + s.durationMillis, 0)
      : evaluation.durationMillis;

  const ManeuverIcon = getManeuverIcon(currentStep?.maneuver);
  const isAtFinalStep = steps.length > 0 && safeIndex === steps.length - 1;
  const hazardBlocked = evaluation.isBlockedForVehicle;

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between p-3 sm:p-4">
      {/* Top Turn-by-Turn Maneuver Banner */}
      <div className="pointer-events-auto w-full max-w-xl mx-auto space-y-2">
        <div
          className={`rounded-2xl shadow-2xl text-white px-4 py-3.5 sm:px-5 sm:py-4 flex items-center gap-3.5 ${
            hazardBlocked ? 'bg-[#B42318]' : 'bg-[#0B2545] dark:bg-[#0E7490]'
          }`}
        >
          <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            {isAtFinalStep ? (
              <Flag className="w-6 h-6" />
            ) : (
              <ManeuverIcon className="w-6 h-6" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="text-lg sm:text-xl font-bold leading-tight tabular-nums">
              {currentStep
                ? formatDistance(currentStep.distanceMeters)
                : formatDistance(evaluation.distanceMeters)}
            </div>
            <div className="text-xs sm:text-sm text-white/95 font-medium leading-snug line-clamp-2 mt-0.5">
              {currentStep
                ? currentStep.instruction
                : `Follow the highlighted safe route to ${destinationName}`}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleVoice}
            aria-label={voiceMuted ? 'Unmute voice guidance' : 'Mute voice guidance'}
            className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            {voiceMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>

        {/* Avoiding Hazard Banner */}
        {reroutedFromNames.length > 0 && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/90 border border-amber-200 dark:border-amber-800 px-3.5 py-2 text-xs text-amber-950 dark:text-amber-100 shadow-lg flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="truncate">
              Avoiding reported hazard: <strong>{reroutedFromNames.join(', ')}</strong>
            </span>
          </div>
        )}
      </div>

      {/* Bottom Live Trip Bar */}
      <div className="pointer-events-auto w-full max-w-xl mx-auto pb-safe space-y-2.5">
        {/* Compact floating nav controls */}
        <div className="flex items-center justify-between gap-2">
          {steps.length > 1 ? (
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-lg">
              <button
                type="button"
                disabled={safeIndex === 0}
                onClick={() => onStepChange(safeIndex - 1)}
                aria-label="Previous step"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                Step {safeIndex + 1}/{steps.length}
              </span>
              <button
                type="button"
                disabled={safeIndex >= steps.length - 1}
                onClick={() => onStepChange(safeIndex + 1)}
                aria-label="Next step"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onReportHere}
              className="h-10 px-3.5 rounded-full bg-[#D92D20] hover:bg-[#b92418] text-white text-xs font-bold shadow-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Report
            </button>
            <button
              type="button"
              onClick={onRecenter}
              aria-label="Re-center on route"
              className="w-10 h-10 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shadow-lg flex items-center justify-center cursor-pointer"
            >
              <LocateFixed className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Bottom ETA Card */}
        <div className="rounded-2xl bg-white/98 dark:bg-slate-900/98 backdrop-blur-md border border-slate-200 dark:border-slate-800 shadow-2xl px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums leading-none">
                {formatDuration(remainingMillis)}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {formatDistance(remainingDistance)}
              </span>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 mt-1 truncate tabular-nums">
              Arrive {formatArrivalTime(remainingMillis)} · {vehicle} · {destinationName}
            </div>
          </div>

          <button
            type="button"
            onClick={onEndNavigation}
            className="h-11 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <X className="w-4 h-4" />
            End
          </button>
        </div>
      </div>
    </div>
  );
}
