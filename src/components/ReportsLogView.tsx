import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Download,
  MapPin,
  Plus,
  Search,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { formatReportAge, getFreshnessLabel } from '../lib/routingEngine';
import { getIssueMeta, PRIMARY_WATER_TYPES } from '../lib/issueMeta';
import type { IssueType, RoadReport } from '../lib/types';

const PAGE_SIZE = 12;

interface ReportsLogViewProps {
  reports: RoadReport[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  currentUserId: string | null;
  isAdmin: boolean;
  onOpenReportModal: () => void;
  onFocusReport: (report: RoadReport) => void;
  onReconfirmReport: (id: string) => Promise<void>;
  onResolveReport: (id: string) => Promise<void>;
  onDeleteReport: (id: string) => Promise<void>;
}

type StatusFilter = 'active' | 'resolved' | 'all';
type CategoryFilter = 'all' | IssueType;

function csvEscape(value: string | number): string {
  const s = String(value ?? '');
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function ReportsLogView({
  reports,
  loading,
  error,
  onRetry,
  currentUserId,
  isAdmin,
  onOpenReportModal,
  onFocusReport,
  onReconfirmReport,
  onResolveReport,
  onDeleteReport,
}: ReportsLogViewProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [busyId, setBusyId] = useState<string | null>(null);

  const counts = useMemo(() => {
    let active = 0;
    let resolved = 0;
    for (const r of reports) {
      if (r.roadStatus === 'Resolved') resolved++;
      else active++;
    }
    return { active, resolved, all: reports.length };
  }, [reports]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter === 'active' && r.roadStatus === 'Resolved') return false;
      if (statusFilter === 'resolved' && r.roadStatus !== 'Resolved') return false;
      if (categoryFilter !== 'all' && r.issueType !== categoryFilter) return false;
      if (q) {
        const hay = `${r.roadName} ${r.areaName} ${r.description} ${r.reporterName} ${r.issueType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, statusFilter, categoryFilter, searchQuery]);

  const handleExportCsv = () => {
    const header = [
      'ID',
      'Category',
      'Status',
      'Urgency',
      'Location',
      'Area',
      'Description',
      'Reporter',
      'Confirmations',
      'Latitude',
      'Longitude',
      'Updated',
    ];
    const rows = filtered.map((r) => [
      csvEscape(r.id),
      csvEscape(getIssueMeta(r.issueType).label),
      csvEscape(r.roadStatus),
      csvEscape(r.severity),
      csvEscape(r.roadName),
      csvEscape(r.areaName),
      csvEscape(r.description),
      csvEscape(r.reporterName),
      csvEscape(r.confirmCount),
      csvEscape(r.lat.toFixed(6)),
      csvEscape(r.lng.toFixed(6)),
      csvEscape(new Date(r.updatedAtMs || r.createdAtMs).toISOString()),
    ]);
    const csv = [header.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `waymark-alerts-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const runAction = async (id: string, fn: (rid: string) => Promise<void>) => {
    setBusyId(id);
    try {
      await fn(id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-28 md:pb-12 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0B2545] dark:text-white tracking-tight">
            Community Water Reports Log
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Transparent real-time record of reported shortages, pipe leakages, rain flooding, and clean water access points.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-10 px-3.5 rounded-xl bg-white dark:bg-[#0B1C2E] border border-slate-200 dark:border-cyan-900/40 text-xs font-semibold text-[#0B2545] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#11263D] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          <button
            type="button"
            onClick={onOpenReportModal}
            className="h-10 px-4 rounded-xl bg-[#0E7490] hover:bg-[#0891B2] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Report Issue
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-[#0B1C2E] border border-slate-200/90 dark:border-cyan-900/40 shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Status tabs */}
          <div className="inline-flex items-center p-1 rounded-xl bg-[#F0F6FA] dark:bg-[#071525] self-start">
            {(
              [
                { id: 'active', label: `Active (${counts.active})` },
                { id: 'resolved', label: `Resolved (${counts.resolved})` },
                { id: 'all', label: `All (${counts.all})` },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setStatusFilter(s.id);
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`h-8 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  statusFilter === s.id
                    ? 'bg-white dark:bg-[#0E7490] text-[#0B2545] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#0B2545] dark:hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative flex-1 md:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Search area, street, or reporter…"
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-cyan-900/50 bg-[#F6FAFC] dark:bg-[#0F243A] text-xs text-[#0B2545] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7]"
            />
          </div>
        </div>

        {/* Category chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => {
              setCategoryFilter('all');
              setVisibleCount(PAGE_SIZE);
            }}
            className={`h-8 px-3 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              categoryFilter === 'all'
                ? 'bg-[#0B2545] dark:bg-cyan-500 border-[#0B2545] dark:border-cyan-500 text-white dark:text-[#06121F]'
                : 'bg-white dark:bg-[#0F243A] border-slate-200 dark:border-cyan-900/40 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#132E4A]'
            }`}
          >
            All Categories
          </button>
          {PRIMARY_WATER_TYPES.map((type) => {
            const meta = getIssueMeta(type);
            const active = categoryFilter === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => {
                  setCategoryFilter(type);
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`h-8 px-3 rounded-lg border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                  active
                    ? `${meta.pinBg} border-transparent text-white`
                    : 'bg-white dark:bg-[#0F243A] border-slate-200 dark:border-cyan-900/40 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#132E4A]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: active ? '#FFFFFF' : meta.dotColor }}
                />
                {meta.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      {error ? (
        <div className="p-5 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-sm text-red-800 dark:text-red-200 flex items-center justify-between gap-4">
          <span>{error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="font-semibold underline cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      ) : loading && reports.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-label="Loading reports">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="p-4 rounded-2xl bg-white dark:bg-[#0B1C2E] border border-slate-200/90 dark:border-cyan-900/40 space-y-3 animate-pulse"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-slate-200 dark:bg-slate-800 shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
                </div>
              </div>
              <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
              <div className="h-8 w-44 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-10 rounded-2xl bg-white dark:bg-[#0B1C2E] border border-slate-200/90 dark:border-cyan-900/40 text-center space-y-3">
          <div className="text-base font-bold text-[#0B2545] dark:text-white">
            {reports.length === 0
              ? 'No community water reports submitted yet'
              : 'No reports match your current filters'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            {reports.length === 0
              ? 'Waymark shows only verified live reports. Publish the first shortage, pipeline leakage, flooding spot, or clean water point to alert your neighborhood.'
              : 'Try switching status to All or clearing the search filter.'}
          </p>
          {reports.length === 0 && (
            <button
              type="button"
              onClick={onOpenReportModal}
              className="h-10 px-4 rounded-xl bg-[#0E7490] hover:bg-[#0891B2] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Submit First Report
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.slice(0, visibleCount).map((r, idx) => {
            const meta = getIssueMeta(r.issueType);
            const Icon = meta.Icon;
            const isResolved = r.roadStatus === 'Resolved';
            const freshness = getFreshnessLabel(r);
            const canDelete = Boolean(currentUserId && (r.createdBy === currentUserId || isAdmin));
            const busy = busyId === r.id;

            return (
              <motion.div
                key={r.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: Math.min(idx % PAGE_SIZE, 6) * 0.025 }}
                className="p-4 rounded-2xl bg-white dark:bg-[#0B1C2E] border border-slate-200/90 dark:border-cyan-900/40 shadow-sm flex flex-col gap-3"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl ${
                      isResolved ? 'bg-slate-400' : meta.pinBg
                    } text-white flex items-center justify-center shrink-0`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className={`text-[11px] font-bold uppercase tracking-wide ${isResolved ? 'text-slate-500 dark:text-slate-400' : meta.badgeText}`}>
                        {meta.label}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {isResolved ? 'Resolved' : freshness} · {formatReportAge(r)}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-[#0B2545] dark:text-white leading-snug mt-0.5 truncate">
                      {r.roadName}
                    </h3>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {r.areaName}
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed line-clamp-3">
                  {r.description}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <span className="font-mono tabular-nums">
                    {r.lat.toFixed(5)}, {r.lng.toFixed(5)}
                  </span>
                  <span>
                    By <strong className="text-[#0B2545] dark:text-slate-200">{r.reporterName}</strong> ·{' '}
                    <span className="tabular-nums">{r.confirmCount} confirmed</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onFocusReport(r)}
                    className="h-9 px-3 rounded-lg bg-[#F0F6FA] dark:bg-[#0F243A] hover:bg-sky-100/70 dark:hover:bg-[#132E4A] text-[#0B2545] dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#0284C7] dark:text-cyan-400" />
                    Show on map
                  </button>

                  {!isResolved && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction(r.id, onReconfirmReport)}
                        className="h-9 px-3 rounded-lg bg-sky-50 dark:bg-cyan-950/60 hover:bg-sky-100 dark:hover:bg-cyan-900/60 text-[#0E7490] dark:text-cyan-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                        {meta.actionConfirmLabel}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction(r.id, onResolveReport)}
                        className="h-9 px-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {meta.actionFixedLabel}
                      </button>
                    </>
                  )}

                  {canDelete && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runAction(r.id, onDeleteReport)}
                      aria-label={`Delete ${r.roadName}`}
                      className="ml-auto h-9 w-9 rounded-lg flex items-center justify-center text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-600 dark:hover:text-red-400 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
        {filtered.length > visibleCount && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              className="h-10 px-5 rounded-xl bg-white dark:bg-[#0B1C2E] border border-slate-200 dark:border-cyan-900/40 hover:border-[#0284C7] text-xs font-semibold text-[#0B2545] dark:text-slate-100 cursor-pointer tabular-nums"
            >
              Load more ({filtered.length - visibleCount} remaining)
            </button>
          </div>
        )}
        </div>
      )}
    </div>
  );
}
