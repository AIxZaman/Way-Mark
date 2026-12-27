import {
  AlertTriangle,
  CarFront,
  CloudRain,
  Construction,
  DropletOff,
  GlassWater,
  ShieldAlert,
  TrafficCone,
  Waves,
} from 'lucide-react';
import type { IssueType, WaterIssueType } from './types';

export interface IssueMeta {
  type: IssueType;
  label: string;
  shortLabel: string;
  description: string;
  pinBg: string;
  dotColor: string;
  badgeBg: string;
  badgeText: string;
  borderAccent: string;
  ringColor: string;
  actionFixedLabel: string;
  actionConfirmLabel: string;
  Icon: typeof CloudRain;
}

export const PRIMARY_WATER_TYPES: WaterIssueType[] = [
  'Shortage',
  'Leakage',
  'Flooding',
  'WaterAccess',
];

export const ISSUE_META: Record<IssueType, IssueMeta> = {
  Shortage: {
    type: 'Shortage',
    label: 'Water Shortage',
    shortLabel: 'Shortage',
    description: 'Low pressure, dry taps, or delayed supply',
    pinBg: 'bg-amber-600',
    dotColor: '#D97706',
    badgeBg: 'bg-amber-50 dark:bg-amber-950/60',
    badgeText: 'text-amber-700 dark:text-amber-300',
    borderAccent: 'border-amber-200 dark:border-amber-900/60',
    ringColor: 'ring-amber-500',
    actionFixedLabel: 'Supply back',
    actionConfirmLabel: 'Still no water',
    Icon: DropletOff,
  },
  Leakage: {
    type: 'Leakage',
    label: 'Pipeline Leakage',
    shortLabel: 'Leakage',
    description: 'Broken line, valve leak, or wasted water',
    pinBg: 'bg-[#0284C7]',
    dotColor: '#0284C7',
    badgeBg: 'bg-sky-50 dark:bg-sky-950/60',
    badgeText: 'text-[#0369A1] dark:text-sky-300',
    borderAccent: 'border-sky-200 dark:border-sky-900/60',
    ringColor: 'ring-sky-500',
    actionFixedLabel: 'Fixed',
    actionConfirmLabel: 'Still leaking',
    Icon: Waves,
  },
  Flooding: {
    type: 'Flooding',
    label: 'Rain Flooding',
    shortLabel: 'Flooding',
    description: 'Standing rainwater or flooded street',
    pinBg: 'bg-[#DC2626]',
    dotColor: '#DC2626',
    badgeBg: 'bg-red-50 dark:bg-red-950/60',
    badgeText: 'text-[#B91C1C] dark:text-red-300',
    borderAccent: 'border-red-200 dark:border-red-900/60',
    ringColor: 'ring-red-500',
    actionFixedLabel: 'Cleared',
    actionConfirmLabel: 'Still flooded',
    Icon: CloudRain,
  },
  WaterAccess: {
    type: 'WaterAccess',
    label: 'Clean Water Point',
    shortLabel: 'Water Point',
    description: 'Working RO plant, tanker, or public tap',
    pinBg: 'bg-emerald-600',
    dotColor: '#059669',
    badgeBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    badgeText: 'text-emerald-700 dark:text-emerald-300',
    borderAccent: 'border-emerald-200 dark:border-emerald-900/60',
    ringColor: 'ring-emerald-500',
    actionFixedLabel: 'Closed',
    actionConfirmLabel: 'Available now',
    Icon: GlassWater,
  },
  // Legacy road-hazard records kept visually coherent if any exist in Firestore
  Blocked: {
    type: 'Blocked',
    label: 'Blocked Street',
    shortLabel: 'Blocked',
    description: 'Legacy blocked road alert',
    pinBg: 'bg-[#DC2626]',
    dotColor: '#DC2626',
    badgeBg: 'bg-red-50 dark:bg-red-950/60',
    badgeText: 'text-[#B91C1C] dark:text-red-300',
    borderAccent: 'border-red-200 dark:border-red-900/60',
    ringColor: 'ring-red-500',
    actionFixedLabel: 'Cleared',
    actionConfirmLabel: 'Still blocked',
    Icon: ShieldAlert,
  },
  Signal: {
    type: 'Signal',
    label: 'Signal Issue',
    shortLabel: 'Signal',
    description: 'Legacy signal issue',
    pinBg: 'bg-amber-600',
    dotColor: '#D97706',
    badgeBg: 'bg-amber-50 dark:bg-amber-950/60',
    badgeText: 'text-amber-700 dark:text-amber-300',
    borderAccent: 'border-amber-200 dark:border-amber-900/60',
    ringColor: 'ring-amber-500',
    actionFixedLabel: 'Fixed',
    actionConfirmLabel: 'Still active',
    Icon: TrafficCone,
  },
  Pothole: {
    type: 'Pothole',
    label: 'Road Damage',
    shortLabel: 'Damage',
    description: 'Legacy road damage report',
    pinBg: 'bg-orange-600',
    dotColor: '#EA580C',
    badgeBg: 'bg-orange-50 dark:bg-orange-950/60',
    badgeText: 'text-orange-700 dark:text-orange-300',
    borderAccent: 'border-orange-200 dark:border-orange-900/60',
    ringColor: 'ring-orange-500',
    actionFixedLabel: 'Fixed',
    actionConfirmLabel: 'Still active',
    Icon: Construction,
  },
  StoppedCar: {
    type: 'StoppedCar',
    label: 'Obstruction',
    shortLabel: 'Obstruction',
    description: 'Legacy stopped vehicle report',
    pinBg: 'bg-slate-600',
    dotColor: '#475569',
    badgeBg: 'bg-slate-100 dark:bg-slate-800',
    badgeText: 'text-slate-700 dark:text-slate-300',
    borderAccent: 'border-slate-200 dark:border-slate-700',
    ringColor: 'ring-slate-500',
    actionFixedLabel: 'Cleared',
    actionConfirmLabel: 'Still active',
    Icon: CarFront,
  },
  Hazard: {
    type: 'Hazard',
    label: 'General Alert',
    shortLabel: 'Alert',
    description: 'Community safety alert',
    pinBg: 'bg-amber-600',
    dotColor: '#D97706',
    badgeBg: 'bg-amber-50 dark:bg-amber-950/60',
    badgeText: 'text-amber-700 dark:text-amber-300',
    borderAccent: 'border-amber-200 dark:border-amber-900/60',
    ringColor: 'ring-amber-500',
    actionFixedLabel: 'Resolved',
    actionConfirmLabel: 'Still active',
    Icon: AlertTriangle,
  },
};

export function getIssueMeta(type: IssueType): IssueMeta {
  return ISSUE_META[type] ?? ISSUE_META.Hazard;
}

export function isWaterCategory(type: IssueType): type is WaterIssueType {
  return type === 'Shortage' || type === 'Leakage' || type === 'Flooding' || type === 'WaterAccess';
}
