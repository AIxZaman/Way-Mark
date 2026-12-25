import { useEffect, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  Check,
  Crosshair,
  LocateFixed,
  MapPin,
  Sparkles,
  X,
} from 'lucide-react';
import { getAuthHeaders } from '../lib/firebaseAuth';
import { createConfirmedReport } from '../lib/firestoreData';
import { formatFirestoreUserMessage } from '../lib/firebase';
import {
  findNearbyLandmarks,
  reverseGeocodePoint,
  type NearbyLandmark,
} from '../lib/geocoding';
import { formatAccuracyLabel, getAccurateCurrentLocation } from '../lib/geolocation';
import { getIssueMeta, PRIMARY_WATER_TYPES } from '../lib/issueMeta';
import {
  MAX_AREA_NAME,
  MAX_DESCRIPTION,
  MAX_ROAD_NAME,
  sanitizeText,
} from '../lib/validation';
import type {
  ClassifiedReportDraft,
  IssueType,
  LatLngPoint,
  ReportLanguage,
  RoadReport,
  RoadStatus,
  Severity,
  VehicleMode,
  WaterIssueType,
} from '../lib/types';

interface ReportModalProps {
  open: boolean;
  onClose: () => void;
  isAuthenticated: boolean;
  currentUserId: string | null;
  currentUserName: string | null;
  onRequireAuth: (reason: string) => void;
  pickedLocation: LatLngPoint | null;
  defaultCenter: LatLngPoint;
  initialType?: WaterIssueType;
  onStartMapPick: () => void;
  onSetPickedLocation?: (pt: LatLngPoint) => void;
  onReportSaved: (report: RoadReport) => void;
}

const EXAMPLE_PLACEHOLDERS: Record<WaterIssueType, string> = {
  Shortage: 'e.g. "Block A me 2 din se paani nahi aa raha, line pressure zero hai."',
  Leakage: 'e.g. "Main water pipeline toot gayi hai aur bohat paani zaya ho raha hai."',
  Flooding: 'e.g. "Barish ke baad road pe knee-deep paani khara hai, bikes nahi ja rahi."',
  WaterAccess: 'e.g. "Yahan RO filtration plant khula hai aur saaf paani mil raha hai."',
};

export function ReportModal({
  open,
  onClose,
  isAuthenticated,
  currentUserId,
  currentUserName,
  onRequireAuth,
  pickedLocation,
  defaultCenter,
  initialType = 'Shortage',
  onStartMapPick,
  onSetPickedLocation,
  onReportSaved,
}: ReportModalProps) {
  const geocodingLib = useMapsLibrary('geocoding');
  const placesLib = useMapsLibrary('places');
  const [step, setStep] = useState<'compose' | 'confirm'>('compose');
  const [selectedType, setSelectedType] = useState<WaterIssueType>(initialType);
  const [freeText, setFreeText] = useState('');
  const [classifying, setClassifying] = useState(false);
  const [classifyError, setClassifyError] = useState<string | null>(null);

  // Editable confirmation sheet fields (Human-in-the-Loop Gate)
  const [issueType, setIssueType] = useState<IssueType>(initialType);
  const [severity, setSeverity] = useState<Severity>('High');
  const [roadStatus, setRoadStatus] = useState<Exclude<RoadStatus, 'Resolved'>>('Restricted');
  const [affectedVehicles, setAffectedVehicles] = useState<VehicleMode[]>([]);
  const [roadName, setRoadName] = useState('');
  const [areaName, setAreaName] = useState('');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState<ReportLanguage>('Roman Urdu');
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [locatingPin, setLocatingPin] = useState(false);
  const [pinAccuracyM, setPinAccuracyM] = useState<number | null>(null);
  const [resolvedAddress, setResolvedAddress] = useState<string | null>(null);
  const [nearbyPlaces, setNearbyPlaces] = useState<NearbyLandmark[]>([]);

  const activeCoords = pickedLocation ?? defaultCenter;

  useEffect(() => {
    if (open) {
      setSelectedType(initialType);
    }
  }, [open, initialType]);

  useEffect(() => {
    if (!open) {
      setClassifyError(null);
      setSaveError(null);
      return;
    }
    let cancelled = false;
    if (geocodingLib) {
      void reverseGeocodePoint(geocodingLib, activeCoords).then((geo) => {
        if (cancelled || !geo) return;
        setResolvedAddress(geo.displayName);
        setRoadName(geo.roadName);
        setAreaName(geo.areaName);
      });
    }
    if (placesLib) {
      void findNearbyLandmarks(placesLib, activeCoords, 220).then((items) => {
        if (!cancelled) setNearbyPlaces(items);
      });
    }
    return () => {
      cancelled = true;
    };
    // Only re-query when modal opens or selected coordinate shifts meaningfully
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, geocodingLib, placesLib, activeCoords.lat.toFixed(4), activeCoords.lng.toFixed(4)]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleUseGpsForPin = async () => {
    setLocatingPin(true);
    setClassifyError(null);
    try {
      const fix = await getAccurateCurrentLocation();
      setPinAccuracyM(fix.accuracyMeters);
      onSetPickedLocation?.(fix.point);
    } catch (err) {
      setClassifyError(
        err instanceof Error
          ? err.message
          : 'Could not detect GPS position. Tap "Pick on map" instead.'
      );
    } finally {
      setLocatingPin(false);
    }
  };

  const toggleVehicle = (v: VehicleMode) => {
    setAffectedVehicles((prev) =>
      prev.includes(v) ? prev.filter((item) => item !== v) : [...prev, v]
    );
  };

  const applySmartDefaults = (type: WaterIssueType) => {
    if (type === 'WaterAccess') {
      setSeverity('Low');
      setRoadStatus('Open');
      setAffectedVehicles([]);
    } else if (type === 'Shortage') {
      setSeverity('High');
      setRoadStatus('Restricted');
      setAffectedVehicles([]);
    } else if (type === 'Leakage') {
      setSeverity('High');
      setRoadStatus('Restricted');
      setAffectedVehicles([]);
    } else {
      // Flooding
      setSeverity('High');
      setRoadStatus('Blocked');
      setAffectedVehicles(['Walk', 'Motorcycle', 'Car']);
    }
  };

  const openManualConfirmSheet = (note?: string) => {
    const meta = getIssueMeta(selectedType);
    setIssueType(selectedType);
    applySmartDefaults(selectedType);
    setDescription(
      sanitizeText(freeText || `${meta.label} reported at this location.`, MAX_DESCRIPTION)
    );
    setRoadName((prev) => prev || 'Selected location');
    setAreaName((prev) => prev || 'Karachi');
    setLanguage('English');
    setAiNote(note || null);
    setStep('confirm');
  };

  const handleAnalyzeWithAI = async () => {
    if (!isAuthenticated) {
      onRequireAuth('Sign in with Google to verify and submit community water reports.');
      return;
    }
    const cleaned = sanitizeText(freeText, MAX_DESCRIPTION);
    if (cleaned.length < 2) {
      openManualConfirmSheet('Quick category selected. Confirm exact spot and details before publishing.');
      return;
    }

    setClassifying(true);
    setClassifyError(null);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch('/api/reports/classify', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: cleaned,
          quickType: selectedType,
          roadName: roadName || undefined,
          areaName: areaName || undefined,
          lat: activeCoords.lat,
          lng: activeCoords.lng,
        }),
      });
      const data = (await resp.json()) as Partial<ClassifiedReportDraft> & { error?: string };
      if (!resp.ok) {
        if (resp.status === 401) {
          onRequireAuth(data.error || 'Please sign in with Google to continue.');
          return;
        }
        setClassifyError(
          data.error || 'AI helper is unavailable. Confirm details manually.'
        );
        openManualConfirmSheet('AI helper unavailable — review all fields manually.');
        return;
      }

      const resolvedType = (data.issueType || selectedType) as IssueType;
      setIssueType(resolvedType);
      setSeverity(data.severity || 'High');
      setRoadStatus(data.roadStatus || (resolvedType === 'WaterAccess' ? 'Open' : 'Restricted'));
      setAffectedVehicles(
        resolvedType === 'Flooding' && Array.isArray(data.affectedVehicles)
          ? data.affectedVehicles
          : resolvedType === 'WaterAccess' || resolvedType === 'Shortage'
          ? []
          : Array.isArray(data.affectedVehicles)
          ? data.affectedVehicles
          : []
      );
      setRoadName(data.roadNameHint || roadName || 'Selected location');
      setAreaName(data.areaNameHint || areaName || 'Karachi');
      setLanguage(data.language || 'Roman Urdu');
      setDescription(data.description || cleaned);
      setAiNote(data.reasoning || 'Parsed by Waymark AI — review before publishing.');
      setStep('confirm');
    } catch {
      setClassifyError('Network issue reaching AI helper. Opening manual confirmation.');
      openManualConfirmSheet('Offline/network fallback — please review fields manually.');
    } finally {
      setClassifying(false);
    }
  };

  const handleConfirmSave = async () => {
    if (!isAuthenticated) {
      onRequireAuth('Sign in with Google to publish this live Waymark alert.');
      return;
    }
    const cleanRoad = sanitizeText(roadName, MAX_ROAD_NAME);
    const cleanArea = sanitizeText(areaName, MAX_AREA_NAME);
    const cleanDesc = sanitizeText(description, MAX_DESCRIPTION);
    if (!cleanRoad || !cleanArea || !cleanDesc) {
      setSaveError('Please provide location name, area, and a short description.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const reportId = await createConfirmedReport({
        issueType,
        severity,
        roadStatus,
        affectedVehicles,
        roadName: cleanRoad,
        areaName: cleanArea,
        description: cleanDesc,
        language,
        lat: activeCoords.lat,
        lng: activeCoords.lng,
      });
      const now = Date.now();
      const created: RoadReport = {
        id: reportId,
        createdBy: currentUserId || '',
        reporterName: currentUserName || 'Citizen',
        issueType,
        severity,
        roadStatus,
        affectedVehicles,
        confirmationStatus: 'Confirmed',
        roadName: cleanRoad,
        areaName: cleanArea,
        description: cleanDesc,
        language,
        lat: activeCoords.lat,
        lng: activeCoords.lng,
        confirmCount: 1,
        flagCount: 0,
        createdAtMs: now,
        lastConfirmedAtMs: now,
        updatedAtMs: now,
      };
      onReportSaved(created);
      setFreeText('');
      setRoadName('');
      setAreaName('');
      setDescription('');
      setAiNote(null);
      setPinAccuracyM(null);
      setResolvedAddress(null);
      setNearbyPlaces([]);
      setStep('compose');
      onClose();
    } catch (err) {
      setSaveError(formatFirestoreUserMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const currentMeta = getIssueMeta(issueType);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#06121F]/65 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-modal-in w-full max-w-lg bg-white dark:bg-[#0B1C2E] rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-cyan-900/40 shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Grab handle on mobile */}
        <div className="sm:hidden pt-2.5 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-5 sm:px-6 pt-4 pb-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0 bg-[#0B2545] text-white">
          <div className="min-w-0">
            <h2
              id="report-modal-title"
              className="text-lg font-bold tracking-tight"
            >
              {step === 'compose' ? 'Report Water & Rain Issue' : 'Confirm Community Alert'}
            </h2>
            <p className="text-xs text-cyan-200/80 mt-0.5">
              {step === 'compose'
                ? 'Choose a category and pin the exact street or building'
                : 'Review details before sharing live with Karachi citizens'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report modal"
            className="w-10 h-10 rounded-full flex items-center justify-center text-cyan-100/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 sm:p-6 overflow-y-auto panel-scroll space-y-5">
          {step === 'compose' ? (
            <>
              {/* 4 Challenge Track Water & Rain Categories */}
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
                {PRIMARY_WATER_TYPES.map((type) => {
                  const meta = getIssueMeta(type);
                  const Icon = meta.Icon;
                  const active = selectedType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setSelectedType(type)}
                      className={`relative text-left p-3.5 rounded-2xl border-2 transition-all cursor-pointer flex items-start gap-3 ${
                        active
                          ? `${meta.badgeBg} ${meta.borderAccent} ring-2 ${meta.ringColor}/40`
                          : 'bg-[#F6FAFC] dark:bg-[#0F243A] border-slate-200/80 dark:border-cyan-900/35 hover:border-cyan-400/60'
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl ${meta.pinBg} text-white flex items-center justify-center shrink-0 shadow-sm`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0B2545] dark:text-white leading-snug">
                          {meta.label}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                          {meta.description}
                        </div>
                      </div>
                      {active && (
                        <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#0B2545] dark:bg-cyan-400 text-white dark:text-[#0B2545] flex items-center justify-center">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Pin location selector with live reverse-geocoded street & GPS + nearby buildings */}
              <div className="p-3.5 rounded-xl bg-[#F0F6FA] dark:bg-[#0F243A] border border-slate-200 dark:border-cyan-900/40 space-y-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <MapPin className="w-4 h-4 text-[#0284C7] dark:text-cyan-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[#0B2545] dark:text-slate-100 truncate">
                      {resolvedAddress
                        ? resolvedAddress
                        : pickedLocation
                        ? 'Selected map pin'
                        : 'Current map center'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                      {activeCoords.lat.toFixed(5)}, {activeCoords.lng.toFixed(5)}
                      {pinAccuracyM != null ? ` (${formatAccuracyLabel(pinAccuracyM)})` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={locatingPin}
                    onClick={() => void handleUseGpsForPin()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-white dark:bg-[#0B1C2E] border border-slate-200 dark:border-cyan-900/50 text-xs font-semibold text-[#0E7490] dark:text-cyan-300 hover:bg-cyan-50/70 dark:hover:bg-[#132E4A] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                    {locatingPin ? 'Locating…' : 'Use my GPS'}
                  </button>
                  <button
                    type="button"
                    onClick={onStartMapPick}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-white dark:bg-[#0B1C2E] border border-slate-200 dark:border-cyan-900/50 text-xs font-semibold text-[#0B2545] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#132E4A] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    Pick on map
                  </button>
                </div>

                {nearbyPlaces.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Exact building nearby (tap if incorrect):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {nearbyPlaces.slice(0, 5).map((lm) => {
                        const selected = roadName === lm.name;
                        return (
                          <button
                            key={lm.id}
                            type="button"
                            onClick={() => {
                              setRoadName(lm.name);
                              setResolvedAddress(lm.name);
                              onSetPickedLocation?.(lm.location);
                            }}
                            className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap max-w-full truncate ${
                              selected
                                ? 'bg-[#0E7490] border-[#0E7490] text-white'
                                : 'bg-white dark:bg-[#0B1C2E] border-slate-200 dark:border-cyan-900/50 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#132E4A]'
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

              {/* Free-text Roman Urdu / Urdu / English input */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="report-freetext"
                    className="text-xs font-semibold text-[#0B2545] dark:text-slate-200"
                  >
                    Describe in English, Roman Urdu, or Urdu (optional)
                  </label>
                  <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {freeText.length}/{MAX_DESCRIPTION}
                  </span>
                </div>
                <textarea
                  id="report-freetext"
                  rows={3}
                  maxLength={MAX_DESCRIPTION}
                  value={freeText}
                  onChange={(e) => setFreeText(e.target.value)}
                  placeholder={EXAMPLE_PLACEHOLDERS[selectedType]}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-cyan-900/50 bg-white dark:bg-[#0F243A] text-sm text-[#0B2545] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/20 resize-none"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                  Do not include personal phone numbers or private home addresses.
                </p>
              </div>

              {classifyError && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
                  {classifyError}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              {aiNote && (
                <div className="px-3.5 py-2.5 rounded-xl bg-sky-50 dark:bg-cyan-950/50 border border-sky-200 dark:border-cyan-900/60 text-xs text-[#0B2545] dark:text-cyan-100 flex items-start gap-2 leading-relaxed">
                  <Sparkles className="w-4 h-4 text-[#0284C7] dark:text-cyan-400 shrink-0 mt-0.5" />
                  <span>{aiNote}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B2545] dark:text-slate-200 mb-1">
                    Category
                  </label>
                  <select
                    value={issueType}
                    onChange={(e) => {
                      const next = e.target.value as WaterIssueType;
                      setIssueType(next);
                      applySmartDefaults(next);
                    }}
                    className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-cyan-900/50 bg-white dark:bg-[#0F243A] text-sm text-[#0B2545] dark:text-slate-100 focus:outline-none focus:border-[#0284C7]"
                  >
                    {PRIMARY_WATER_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {getIssueMeta(t).label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B2545] dark:text-slate-200 mb-1">
                    Urgency
                  </label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as Severity)}
                    className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-cyan-900/50 bg-white dark:bg-[#0F243A] text-sm text-[#0B2545] dark:text-slate-100 focus:outline-none focus:border-[#0284C7]"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Critical">Critical</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0B2545] dark:text-slate-200 mb-1">
                    Impact status
                  </label>
                  <select
                    value={roadStatus}
                    onChange={(e) =>
                      setRoadStatus(e.target.value as Exclude<RoadStatus, 'Resolved'>)
                    }
                    className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-cyan-900/50 bg-white dark:bg-[#0F243A] text-sm text-[#0B2545] dark:text-slate-100 focus:outline-none focus:border-[#0284C7]"
                  >
                    <option value="Blocked">Severe / Road Blocked</option>
                    <option value="Restricted">Active Issue / Restricted</option>
                    <option value="Open">Available / Info Only</option>
                    <option value="Unknown">Unknown</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0B2545] dark:text-slate-200 mb-1">
                    Language
                  </label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as ReportLanguage)}
                    className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-cyan-900/50 bg-white dark:bg-[#0F243A] text-sm text-[#0B2545] dark:text-slate-100 focus:outline-none focus:border-[#0284C7]"
                  >
                    <option value="English">English</option>
                    <option value="Roman Urdu">Roman Urdu</option>
                    <option value="Urdu">Urdu</option>
                  </select>
                </div>
              </div>

              {(issueType === 'Flooding' || issueType === 'Leakage') && (
                <div>
                  <span className="block text-xs font-semibold text-[#0B2545] dark:text-slate-200 mb-1.5">
                    Does this block foot/road travel? (Optional — triggers flood-safe detour)
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(['Walk', 'Motorcycle', 'Car'] as const).map((v) => {
                      const checked = affectedVehicles.includes(v);
                      return (
                        <button
                          key={v}
                          type="button"
                          onClick={() => toggleVehicle(v)}
                          className={`flex-1 h-10 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                            checked
                              ? 'bg-[#0B2545] dark:bg-[#0E7490] border-[#0B2545] dark:border-[#0E7490] text-white'
                              : 'bg-white dark:bg-[#0F243A] border-slate-200 dark:border-cyan-900/50 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#132E4A]'
                          }`}
                        >
                          {v === 'Motorcycle' ? 'Bike' : v}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="confirm-road"
                    className="block text-xs font-semibold text-[#0B2545] dark:text-slate-200 mb-1"
                  >
                    Landmark / street
                  </label>
                  <input
                    id="confirm-road"
                    type="text"
                    maxLength={MAX_ROAD_NAME}
                    value={roadName}
                    onChange={(e) => setRoadName(e.target.value)}
                    placeholder="e.g. Saylani IT Park / Block A"
                    className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-cyan-900/50 bg-white dark:bg-[#0F243A] text-sm text-[#0B2545] dark:text-slate-100 focus:outline-none focus:border-[#0284C7]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="confirm-area"
                    className="block text-xs font-semibold text-[#0B2545] dark:text-slate-200 mb-1"
                  >
                    Area / neighborhood
                  </label>
                  <input
                    id="confirm-area"
                    type="text"
                    maxLength={MAX_AREA_NAME}
                    value={areaName}
                    onChange={(e) => setAreaName(e.target.value)}
                    placeholder="e.g. Naya Nazimabad, Karachi"
                    className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-cyan-900/50 bg-white dark:bg-[#0F243A] text-sm text-[#0B2545] dark:text-slate-100 focus:outline-none focus:border-[#0284C7]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="confirm-desc"
                    className="text-xs font-semibold text-[#0B2545] dark:text-slate-200"
                  >
                    Public alert summary
                  </label>
                  <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {description.length}/{MAX_DESCRIPTION}
                  </span>
                </div>
                <textarea
                  id="confirm-desc"
                  rows={2}
                  maxLength={MAX_DESCRIPTION}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-cyan-900/50 bg-white dark:bg-[#0F243A] text-sm text-[#0B2545] dark:text-slate-100 focus:outline-none focus:border-[#0284C7] resize-none"
                />
              </div>

              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums flex items-center justify-between">
                <span>
                  Pin: {activeCoords.lat.toFixed(5)}, {activeCoords.lng.toFixed(5)}
                </span>
                <button
                  type="button"
                  onClick={onStartMapPick}
                  className="text-[#0E7490] dark:text-cyan-400 font-sans font-semibold hover:underline cursor-pointer"
                >
                  Adjust pin
                </button>
              </div>

              {saveError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-200">
                  {saveError}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-4 pb-safe bg-[#F0F6FA] dark:bg-[#071525] border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2.5 shrink-0">
          {step === 'compose' ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="h-11 px-4 rounded-xl bg-white dark:bg-[#0F243A] border border-slate-200 dark:border-cyan-900/40 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#132E4A] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openManualConfirmSheet()}
                  className="h-11 px-3.5 rounded-xl bg-white dark:bg-[#0F243A] border border-slate-200 dark:border-cyan-900/40 text-xs sm:text-sm font-semibold text-[#0B2545] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#132E4A] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Manual
                </button>
                <button
                  type="button"
                  onClick={() => void handleAnalyzeWithAI()}
                  disabled={classifying}
                  className="h-11 px-4 sm:px-5 rounded-xl bg-[#0E7490] hover:bg-[#0891B2] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  {classifying ? 'Analyzing…' : 'Review & Post'}
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setStep('compose')}
                disabled={saving}
                className="h-11 px-5 rounded-xl bg-white dark:bg-[#0F243A] border border-slate-200 dark:border-cyan-900/40 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#132E4A] transition-colors cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSave()}
                disabled={saving}
                className={`h-11 px-6 rounded-xl disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  issueType === 'WaterAccess'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : issueType === 'Flooding'
                    ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                    : 'bg-[#0E7490] hover:bg-[#0891B2]'
                }`}
              >
                {saving ? 'Publishing…' : `Publish ${currentMeta.shortLabel}`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
