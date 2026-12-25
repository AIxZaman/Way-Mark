import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CloudRain, Droplets } from 'lucide-react';
import { getIssueMeta, PRIMARY_WATER_TYPES } from '../lib/issueMeta';
import type { WaterIssueType, WeatherSnapshot } from '../lib/types';

interface LiveInsightsCardProps {
  theme: 'light' | 'dark';
  weather: WeatherSnapshot | null;
  metricCounts: Record<WaterIssueType, number>;
  activeTotal: number;
  onSelectCategory?: (type: WaterIssueType) => void;
}

export function LiveInsightsCard({
  theme,
  weather,
  metricCounts,
  activeTotal,
  onSelectCategory,
}: LiveInsightsCardProps) {
  const isDark = theme === 'dark';
  const axisColor = isDark ? '#94a3b8' : '#64748b';
  const gridColor = isDark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.08)';
  const tooltipBg = isDark ? '#0B1C2E' : '#FFFFFF';
  const tooltipBorder = isDark ? 'rgba(34,211,238,0.28)' : 'rgba(15,23,42,0.12)';
  const tooltipText = isDark ? '#F1F5F9' : '#0B2545';

  const hourlyData = weather?.hourlyForecast ?? [];

  const categoryData = useMemo(
    () =>
      PRIMARY_WATER_TYPES.map((type) => {
        const meta = getIssueMeta(type);
        return {
          type,
          label: meta.shortLabel,
          count: metricCounts[type] ?? 0,
          color: meta.dotColor,
        };
      }),
    [metricCounts]
  );

  const peakRainProb = useMemo(() => {
    if (hourlyData.length === 0) return 0;
    return Math.max(...hourlyData.map((d) => d.rainProbabilityPct));
  }, [hourlyData]);

  return (
    <section
      aria-label="Live rain forecast and active issue breakdown"
      className="rounded-2xl bg-white dark:bg-[#0B1C2E] border border-slate-200/90 dark:border-cyan-900/40 shadow-sm overflow-hidden grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-slate-100 dark:divide-slate-800/80"
    >
      {/* Left half: Real 12-hour Open-Meteo Rain Probability Chart */}
      <div className="p-4 sm:p-5 flex flex-col gap-3 min-w-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#0B2545] dark:text-white flex items-center gap-1.5">
              <CloudRain className="w-4 h-4 text-[#0284C7] dark:text-cyan-400 shrink-0" />
              12-Hour Rain Forecast
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {hourlyData.length > 0
                ? `Live Open-Meteo · Peak chance ${peakRainProb}%`
                : 'Fetching live forecast for map center…'}
            </p>
          </div>
          {weather && weather.source !== 'unavailable' && weather.temperatureC != null && (
            <span className="text-xs font-bold text-[#0B2545] dark:text-cyan-300 tabular-nums shrink-0">
              {Math.round(weather.temperatureC)}°C
            </span>
          )}
        </div>

        <div className="h-[156px] w-full min-w-0">
          {hourlyData.length === 0 ? (
            <div className="h-full rounded-xl bg-[#F6FAFC] dark:bg-[#0F243A]/60 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 px-4 text-center">
              Live hourly precipitation forecast will appear once weather connects.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={hourlyData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="waymarkRainGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0284C7" stopOpacity={0.38} />
                    <stop offset="95%" stopColor="#0284C7" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="timeLabel"
                  tick={{ fill: axisColor, fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  interval={2}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fill: axisColor, fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  ticks={[0, 50, 100]}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    border: `1px solid ${tooltipBorder}`,
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: tooltipText,
                    boxShadow: '0 8px 24px rgba(11,37,69,0.16)',
                  }}
                  formatter={(value) => [`${Number(value ?? 0)}%`, 'Rain chance']}
                />
                <Area
                  type="monotone"
                  dataKey="rainProbabilityPct"
                  stroke="#0284C7"
                  strokeWidth={2.2}
                  fill="url(#waymarkRainGrad)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Right half: Real Live Firestore Active Reports Breakdown */}
      <div className="p-4 sm:p-5 flex flex-col gap-3 min-w-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#0B2545] dark:text-white flex items-center gap-1.5">
              <Droplets className="w-4 h-4 text-[#0E7490] dark:text-cyan-400 shrink-0" />
              Active Issue Mix
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {activeTotal} live verified report{activeTotal === 1 ? '' : 's'} · Tap a bar to filter
            </p>
          </div>
        </div>

        <div className="h-[156px] w-full min-w-0">
          {activeTotal === 0 ? (
            <div className="h-full rounded-xl bg-[#F6FAFC] dark:bg-[#0F243A]/60 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 px-4 text-center">
              No active issues logged yet. Category bars update live as reports arrive.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryData}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 10, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fill: axisColor, fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={76}
                  tick={{ fill: isDark ? '#e2e8f0' : '#334155', fontSize: 11, fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(11,37,69,0.04)' }}
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    border: `1px solid ${tooltipBorder}`,
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: tooltipText,
                    boxShadow: '0 8px 24px rgba(11,37,69,0.16)',
                  }}
                  formatter={(value) => [`${Number(value ?? 0)} active`, 'Reports']}
                />
                <Bar
                  dataKey="count"
                  radius={[0, 6, 6, 0]}
                  barSize={18}
                  isAnimationActive={false}
                  onClick={(entry) => {
                    const type = (entry as { type?: WaterIssueType })?.type;
                    if (type && onSelectCategory) onSelectCategory(type);
                  }}
                  className={onSelectCategory ? 'cursor-pointer' : ''}
                >
                  {categoryData.map((entry) => (
                    <Cell key={entry.type} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </section>
  );
}
