export type VehicleMode = 'Motorcycle' | 'Car' | 'Walk';

export type ModeEtaMap = Partial<Record<VehicleMode, number>>;

export type WaterIssueType =
  | 'Shortage'
  | 'Leakage'
  | 'Flooding'
  | 'WaterAccess';

export type IssueType =
  | 'Shortage'
  | 'Leakage'
  | 'Flooding'
  | 'WaterAccess'
  | 'Blocked'
  | 'Signal'
  | 'Pothole'
  | 'StoppedCar'
  | 'Hazard';

export type Severity = 'Low' | 'Medium' | 'High' | 'Critical';

export type RoadStatus = 'Open' | 'Restricted' | 'Blocked' | 'Unknown' | 'Resolved';

export type ReportLanguage = 'English' | 'Urdu' | 'Roman Urdu';

export type FreshnessLabel = 'Recent' | 'Aging' | 'Stale' | 'Resolved';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface PlaceSelection {
  name: string;
  address?: string;
  location: LatLngPoint;
  placeId?: string;
}

export interface RoadReport {
  id: string;
  createdBy: string;
  reporterName: string;
  issueType: IssueType;
  severity: Severity;
  roadStatus: RoadStatus;
  affectedVehicles: VehicleMode[];
  confirmationStatus: 'Confirmed';
  roadName: string;
  areaName: string;
  description: string;
  language: ReportLanguage;
  lat: number;
  lng: number;
  confirmCount: number;
  flagCount: number;
  createdAtMs: number;
  lastConfirmedAtMs: number;
  updatedAtMs: number;
}

export interface ClassifiedReportDraft {
  issueType: IssueType;
  severity: Severity;
  roadStatus: Exclude<RoadStatus, 'Resolved'>;
  affectedVehicles: VehicleMode[];
  roadNameHint: string;
  areaNameHint: string;
  language: ReportLanguage;
  description: string;
  confidence: 'High' | 'Medium' | 'Low';
  aiSource: 'gemini' | 'manual_fallback';
  reasoning: string;
}

export interface SavedTrip {
  id: string;
  ownerId: string;
  label: string;
  originName: string;
  originLat: number;
  originLng: number;
  destinationName: string;
  destinationLat: number;
  destinationLng: number;
  vehicle: VehicleMode;
  lastDistanceMeters: number;
  createdAtMs: number;
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAtMs: number;
  sources?: Array<{ title?: string; url: string }>;
}

export interface WeatherSnapshot {
  source: 'google_weather' | 'open_meteo' | 'unavailable';
  temperatureC?: number;
  feelsLikeC?: number;
  humidityPct?: number;
  precipitationMm?: number;
  rainProbabilityPct?: number;
  windKph?: number;
  conditionLabel?: string;
  isRaining?: boolean;
  alerts?: Array<{ title: string; severity?: string }>;
  hourlyForecast?: Array<{
    timeLabel: string;
    rainProbabilityPct: number;
    precipitationMm: number;
  }>;
  updatedAtMs: number;
}

export interface RouteStep {
  instruction: string;
  maneuver?: string;
  distanceMeters: number;
  durationMillis: number;
  startLocation: LatLngPoint;
  endLocation: LatLngPoint;
}

export interface RouteEvaluation {
  index: number;
  summaryLabel: string;
  distanceMeters: number;
  durationMillis: number;
  blockingReports: RoadReport[];
  warningReports: RoadReport[];
  isBlockedForVehicle: boolean;
  isSelectedSafe: boolean;
  isBypassedRoute: boolean;
  path?: LatLngPoint[];
  steps?: RouteStep[];
}
