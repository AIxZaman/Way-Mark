import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ExternalLink,
  MessageSquareText,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { getAuthHeaders } from '../lib/firebaseAuth';
import { clearChatHistory, saveChatTurn } from '../lib/firestoreData';
import { formatReportAge, getFreshnessLabel } from '../lib/routingEngine';
import { MAX_CHAT_INPUT, safeHttpsUrl, stripControlChars } from '../lib/validation';
import type {
  ChatMessageItem,
  LatLngPoint,
  RoadReport,
  VehicleMode,
  WeatherSnapshot,
} from '../lib/types';

interface AskWaymarkDrawerProps {
  open: boolean;
  onClose: () => void;
  isAuthenticated: boolean;
  onRequireAuth: (reason: string) => void;
  savedMessages: ChatMessageItem[];
  vehicle: VehicleMode;
  mapCenter: LatLngPoint;
  activeReports: RoadReport[];
  weather: WeatherSnapshot | null;
  routeContext: {
    originName?: string;
    destinationName?: string;
    distanceLabel?: string;
    durationLabel?: string;
    rerouted?: boolean;
    noSafeRoute?: boolean;
    blockingNames?: string[];
  };
}

const SUGGESTIONS = [
  'Mere area me water shortage ya leakage kahan hai?',
  'Closest clean water / RO plant & hospital',
  'Is it going to rain & flood in Karachi today?',
  'How to purify tap water safely at home?',
];

export function AskWaymarkDrawer({
  open,
  onClose,
  isAuthenticated,
  onRequireAuth,
  savedMessages,
  vehicle,
  mapCenter,
  activeReports,
  weather,
  routeContext,
}: AskWaymarkDrawerProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [localMessages, setLocalMessages] = useState<ChatMessageItem[]>([]);
  const [localExtras, setLocalExtras] = useState<
    Record<string, Array<{ title?: string; url: string }>>
  >({});
  const scrollEndRef = useRef<HTMLDivElement>(null);

  // Merge Firestore saved messages with immediate local turns so replies always appear instantly
  // even if Firestore chat persistence is temporarily slow or unavailable.
  const displayMessages = useMemo(() => {
    const byId = new Map<string, ChatMessageItem>();
    for (const m of savedMessages) byId.set(m.id, m);
    for (const lm of localMessages) {
      if (!byId.has(lm.id)) byId.set(lm.id, lm);
    }
    return Array.from(byId.values()).sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [savedMessages, localMessages]);

  // Drop local copies once Firestore echoes back the same persisted message IDs
  useEffect(() => {
    if (localMessages.length === 0 || savedMessages.length === 0) return;
    const savedIds = new Set(savedMessages.map((m) => m.id));
    if (localMessages.some((m) => savedIds.has(m.id))) {
      setLocalMessages((prev) => prev.filter((m) => !savedIds.has(m.id)));
    }
  }, [savedMessages, localMessages]);

  // Reset local buffer on sign out
  useEffect(() => {
    if (!isAuthenticated) {
      setLocalMessages([]);
      setLocalExtras({});
      setError(null);
      setLastFailedPrompt(null);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [displayMessages.length, sending, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const sendPrompt = async (rawText: string) => {
    if (!isAuthenticated) {
      onRequireAuth('Sign in with Google to ask Waymark about shortages, leakages, flooding, or clean water alerts.');
      return;
    }
    const cleanText = stripControlChars(rawText).slice(0, MAX_CHAT_INPUT);
    if (!cleanText || sending) return;

    setInput('');
    setError(null);
    setLastFailedPrompt(null);
    setSending(true);

    // Show user message immediately in UI
    const tempUserId = `local_u_${Date.now()}`;
    const userTurn: ChatMessageItem = {
      id: tempUserId,
      role: 'user',
      content: cleanText,
      createdAtMs: Date.now(),
    };
    setLocalMessages((prev) => [...prev, userTurn]);

    // Build clean history from prior turns (exclude empty messages and the turn we're sending now)
    const history = displayMessages
      .filter((m) => m.content.trim().length > 0)
      .slice(-6)
      .map((m) => ({
        role: m.role,
        content: m.content.trim().slice(0, 1500),
      }));

    // Persist user turn in Firestore independently (never block AI reply on a persistence hiccup)
    void saveChatTurn('user', cleanText)
      .then((savedUserId) => {
        if (savedUserId) {
          setLocalMessages((prev) =>
            prev.map((m) => (m.id === tempUserId ? { ...m, id: savedUserId } : m))
          );
        }
      })
      .catch((err) => {
        console.warn('Could not persist user chat turn:', err);
      });

    try {
      const reportSummaries = activeReports
        .filter((r) => r.roadStatus !== 'Resolved')
        .slice(0, 20)
        .map((r) => ({
          roadName: stripControlChars(r.roadName || 'Unnamed road').slice(0, 180) || 'Unnamed road',
          areaName: stripControlChars(r.areaName || 'Reported area').slice(0, 140) || 'Reported area',
          issueType: String(r.issueType || 'Hazard').slice(0, 40),
          severity: String(r.severity || 'Medium').slice(0, 20),
          roadStatus: String(r.roadStatus || 'Unknown').slice(0, 20),
          affectedVehicles: Array.isArray(r.affectedVehicles)
            ? r.affectedVehicles.slice(0, 3).map((v) => String(v).slice(0, 20))
            : [],
          freshness: getFreshnessLabel(r),
          ageLabel: formatReportAge(r),
          confirmCount: Math.max(0, Math.round(Number(r.confirmCount) || 0)),
          description: stripControlChars(r.description || '').slice(0, 320),
        }));

      const safeRouteContext = {
        originName: routeContext.originName?.slice(0, 180),
        destinationName: routeContext.destinationName?.slice(0, 180),
        distanceLabel: routeContext.distanceLabel?.slice(0, 60),
        durationLabel: routeContext.durationLabel?.slice(0, 60),
        rerouted: Boolean(routeContext.rerouted),
        noSafeRoute: Boolean(routeContext.noSafeRoute),
        blockingNames: (routeContext.blockingNames ?? []).slice(0, 10).map((s) => s.slice(0, 180)),
      };

      const safeWeather =
        weather && weather.source !== 'unavailable'
          ? {
              conditionLabel: weather.conditionLabel?.slice(0, 80),
              temperatureC:
                typeof weather.temperatureC === 'number' && Number.isFinite(weather.temperatureC)
                  ? weather.temperatureC
                  : undefined,
              rainProbabilityPct:
                typeof weather.rainProbabilityPct === 'number' &&
                Number.isFinite(weather.rainProbabilityPct)
                  ? weather.rainProbabilityPct
                  : undefined,
              precipitationMm:
                typeof weather.precipitationMm === 'number' &&
                Number.isFinite(weather.precipitationMm)
                  ? weather.precipitationMm
                  : undefined,
              isRaining: Boolean(weather.isRaining),
            }
          : undefined;

      const headers = await getAuthHeaders();
      const resp = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: cleanText,
          history,
          vehicle,
          userLat: Number.isFinite(mapCenter.lat) ? mapCenter.lat : 24.9462,
          userLng: Number.isFinite(mapCenter.lng) ? mapCenter.lng : 67.032,
          routeContext: safeRouteContext,
          activeReports: reportSummaries,
          weather: safeWeather,
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        reply?: string;
        sources?: Array<{ title?: string; url: string }>;
        error?: string;
      };

      if (!resp.ok || !data.reply) {
        if (resp.status === 401) {
          onRequireAuth(data.error || 'Please sign in again to continue.');
          return;
        }
        setLastFailedPrompt(cleanText);
        setError(data.error || 'Ask Waymark could not respond right now.');
        return;
      }

      // Immediately render the AI reply so users always receive their answer
      const tempAssistantId = `local_a_${Date.now()}`;
      const validSources = Array.isArray(data.sources) ? data.sources : [];
      setLocalMessages((prev) => [
        ...prev,
        {
          id: tempAssistantId,
          role: 'assistant',
          content: data.reply!,
          createdAtMs: Date.now(),
          sources: validSources,
        },
      ]);
      if (validSources.length > 0) {
        setLocalExtras((prev) => ({ ...prev, [tempAssistantId]: validSources }));
      }

      // Persist assistant turn in Firestore without breaking the visible reply if offline
      void saveChatTurn('assistant', data.reply)
        .then((savedId) => {
          if (savedId) {
            setLocalMessages((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...m, id: savedId } : m))
            );
            if (validSources.length > 0) {
              setLocalExtras((prev) => ({ ...prev, [savedId]: validSources }));
            }
          }
        })
        .catch((err) => {
          console.warn('Could not persist assistant chat turn:', err);
        });
    } catch {
      setLastFailedPrompt(cleanText);
      setError('Network issue reaching Ask Waymark. Please check your connection and retry.');
    } finally {
      setSending(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="ask-waymark-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 sm:inset-auto sm:top-0 sm:right-0 sm:bottom-0 flex items-end sm:block bg-slate-950/35 sm:bg-transparent"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.aside
            initial={{ y: 28, x: 0, opacity: 0.96 }}
            animate={{ y: 0, x: 0, opacity: 1 }}
            exit={{ y: 28, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="w-full h-[85dvh] sm:h-full sm:w-[400px] rounded-t-3xl sm:rounded-none bg-white dark:bg-[#0B1C2E] border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-cyan-900/40 shadow-2xl flex flex-col overflow-hidden"
            aria-label="Ask Waymark assistant"
          >
        {/* Mobile drag handle */}
        <div className="sm:hidden pt-2.5 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-[#0B2545] text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center shrink-0">
              <MessageSquareText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">
                Ask Waymark
              </h2>
              <p className="text-[11px] text-cyan-200/80 truncate">
                Shortages · Leakages · Rain &amp; Problem Alerts
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {isAuthenticated && displayMessages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  void clearChatHistory(savedMessages.map((m) => m.id));
                  setLocalMessages([]);
                  setLocalExtras({});
                  setError(null);
                  setLastFailedPrompt(null);
                }}
                aria-label="Clear chat history"
                className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Ask Waymark"
              className="w-9 h-9 rounded-full flex items-center justify-center text-cyan-100/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto panel-scroll p-4 space-y-4">
          {!isAuthenticated ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-4">
              <div className="w-12 h-12 rounded-2xl bg-cyan-50 dark:bg-cyan-950/60 text-[#0284C7] dark:text-cyan-400 flex items-center justify-center mb-3">
                <MessageSquareText className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-[#0B2545] dark:text-white">
                Karachi Water &amp; Rain Assistant
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed max-w-xs">
                Ask about active water shortages, pipe leakages, clean RO water points, rain flooding, or safe water purification in English, Roman Urdu, or Urdu.
              </p>
              <button
                type="button"
                onClick={() =>
                  onRequireAuth('Sign in with Google to chat with Ask Waymark and save your history.')
                }
                className="mt-5 h-11 px-5 rounded-xl bg-[#0B2545] dark:bg-[#0E7490] hover:bg-[#0E3158] dark:hover:bg-[#0891B2] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Sign in with Google
              </button>
            </div>
          ) : displayMessages.length === 0 ? (
            <div className="space-y-4 pt-2">
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Ask in <strong>English, Roman Urdu, or Urdu</strong>. I have live context on Karachi’s water reports, rainfall weather, and flood-safe routes.
              </p>
              <div className="grid gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void sendPrompt(s)}
                    className="text-left min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-cyan-900/40 bg-[#F0F6FA] dark:bg-[#0F243A] hover:bg-white dark:hover:bg-[#132E4A] hover:border-[#0284C7] text-xs font-medium text-[#0B2545] dark:text-slate-100 transition-colors cursor-pointer"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            displayMessages.map((msg) => {
              const sources = localExtras[msg.id] || msg.sources || [];
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      isUser
                        ? 'bg-[#0E7490] text-white'
                        : 'bg-[#F0F6FA] dark:bg-[#11263D] text-[#0B2545] dark:text-slate-100'
                    }`}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <div className="prose prose-sm dark:prose-invert max-w-none prose-p:my-1 prose-ul:my-1 prose-li:my-0.5">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          urlTransform={(url) => safeHttpsUrl(url) ?? ''}
                          components={{
                            a: ({ href, children }) => {
                              const safe = href ? safeHttpsUrl(href) : null;
                              if (!safe) return <span>{children}</span>;
                              return (
                                <a
                                  href={safe}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#1570D1] dark:text-sky-400 underline"
                                >
                                  {children}
                                </a>
                              );
                            },
                          }}
                        >
                          {msg.content}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>

                  {!isUser && sources.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5 max-w-[90%]">
                      {sources.map((src) => {
                        const validUrl = safeHttpsUrl(src.url);
                        if (!validUrl) return null;
                        return (
                          <a
                            key={validUrl}
                            href={validUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1570D1] dark:text-sky-400 hover:underline bg-blue-50 dark:bg-sky-950/60 px-2 py-0.5 rounded-md"
                          >
                            <span className="truncate max-w-[180px]">
                              {src.title || 'Source'}
                            </span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex items-start">
              <div className="bg-[#F0F6FA] dark:bg-[#11263D] text-slate-600 dark:text-slate-300 rounded-2xl px-3.5 py-2.5 text-xs flex items-center gap-2">
                <span className="inline-flex gap-1" aria-hidden="true">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0284C7] animate-bounce [animation-delay:-0.2s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0284C7] animate-bounce [animation-delay:-0.1s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0284C7] animate-bounce" />
                </span>
                Checking live water reports &amp; rainfall data…
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-200 space-y-2"
            >
              <div>{error}</div>
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() => void sendPrompt(lastFailedPrompt)}
                  className="inline-flex items-center gap-1.5 font-semibold text-red-900 dark:text-red-100 underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Retry
                </button>
              )}
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt(input);
          }}
          className="p-4 pb-safe border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0"
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={1}
              maxLength={MAX_CHAT_INPUT}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendPrompt(input);
                }
              }}
              placeholder={
                isAuthenticated
                  ? 'Ask Waymark in English, Roman Urdu, or Urdu…'
                  : 'Sign in to ask Waymark…'
              }
              className="flex-1 min-w-0 max-h-28 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-cyan-900/50 bg-[#F0F6FA] dark:bg-[#0F243A] focus:bg-white dark:focus:bg-[#112942] text-sm text-[#0B2545] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#0284C7] resize-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="w-11 h-11 rounded-xl bg-[#0E7490] hover:bg-[#0891B2] disabled:opacity-45 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </form>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
