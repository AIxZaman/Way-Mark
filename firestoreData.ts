import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  makeSafeDocId,
  MAX_AREA_NAME,
  MAX_CHAT_MESSAGE,
  MAX_DESCRIPTION,
  MAX_DISPLAY_NAME,
  MAX_PLACE_NAME,
  MAX_ROAD_NAME,
  sanitizeText,
} from './validation';
import type {
  ChatMessageItem,
  IssueType,
  PlaceSelection,
  ReportLanguage,
  RoadReport,
  RoadStatus,
  SavedTrip,
  Severity,
  VehicleMode,
} from './types';

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return Date.now();
}

const REPORTS_CACHE_KEY = 'waymark-reports-cache-v1';
const REPORTS_CACHE_TTL_MS = 3 * 60_000;

function readReportsCache(): RoadReport[] {
  try {
    const raw = window.sessionStorage.getItem(REPORTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { savedAtMs?: number; items?: RoadReport[] };
    if (
      typeof parsed?.savedAtMs !== 'number' ||
      Date.now() - parsed.savedAtMs > REPORTS_CACHE_TTL_MS ||
      !Array.isArray(parsed.items)
    ) {
      return [];
    }
    return parsed.items;
  } catch {
    return [];
  }
}

function writeReportsCache(items: RoadReport[]) {
  try {
    window.sessionStorage.setItem(
      REPORTS_CACHE_KEY,
      JSON.stringify({ savedAtMs: Date.now(), items: items.slice(0, 100) })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function useLiveReports(authReady: boolean) {
  const [reports, setReports] = useState<RoadReport[]>(() => readReportsCache());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!authReady) {
      return;
    }

    setLoading(true);
    setError(null);
    const reportsRef = collection(db, 'reports');
    const q = query(
      reportsRef,
      where('confirmationStatus', '==', 'Confirmed'),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: RoadReport[] = snapshot.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              id: String(d.id || docSnap.id),
              createdBy: String(d.createdBy || ''),
              reporterName: String(d.reporterName || 'Commuter'),
              issueType: (d.issueType as IssueType) || 'Flooding',
              severity: (d.severity as Severity) || 'Medium',
              roadStatus: (d.roadStatus as RoadStatus) || 'Unknown',
              affectedVehicles: Array.isArray(d.affectedVehicles)
                ? (d.affectedVehicles.slice(0, 3) as VehicleMode[])
                : [],
              confirmationStatus: 'Confirmed' as const,
              roadName: String(d.roadName || 'Unnamed road'),
              areaName: String(d.areaName || 'Reported area'),
              description: String(d.description || ''),
              language: (d.language as ReportLanguage) || 'English',
              lat: Number(d.lat ?? 0),
              lng: Number(d.lng ?? 0),
              confirmCount: Number(d.confirmCount ?? 1),
              flagCount: Number(d.flagCount ?? 0),
              createdAtMs: toMillis(d.createdAt),
              lastConfirmedAtMs: toMillis(d.lastConfirmedAt),
              updatedAtMs: toMillis(d.updatedAt),
            };
          })
          .sort((a, b) => b.lastConfirmedAtMs - a.lastConfirmedAtMs);
        setReports(list);
        writeReportsCache(list);
        setLoading(false);
        setHasLoaded(true);
        setError(null);
      },
      (err) => {
        console.error('Reports listener error:', err);
        setLoading(false);
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('permission-denied')) {
          setError('Live report read access is temporarily blocked. Tap Retry or sign in to continue.');
        } else if (msg.includes('resource-exhausted') || msg.toLowerCase().includes('quota')) {
          setError('Daily database quota reached. Showing cached live reports until quota resets.');
        } else {
          setError('Unable to sync live community reports right now. Tap Retry to reconnect.');
        }
      }
    );

    return unsubscribe;
  }, [authReady, retryKey]);

  return {
    reports,
    loading,
    hasLoaded,
    error,
    retry: () => setRetryKey((k) => k + 1),
  };
}

export function useSavedTrips(authReady: boolean, userId: string | null) {
  const [trips, setTrips] = useState<SavedTrip[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!authReady || !userId) {
      setTrips([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const tripsPath = `users/${userId}/trips`;
    const q = query(
      collection(db, tripsPath),
      where('ownerId', '==', userId),
      limit(25)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setTrips(
          snapshot.docs
            .map((docSnap) => {
              const d = docSnap.data();
              return {
                id: String(d.id || docSnap.id),
                ownerId: String(d.ownerId || userId),
                label: String(d.label || 'Saved trip'),
                originName: String(d.originName || ''),
                originLat: Number(d.originLat ?? 0),
                originLng: Number(d.originLng ?? 0),
                destinationName: String(d.destinationName || ''),
                destinationLat: Number(d.destinationLat ?? 0),
                destinationLng: Number(d.destinationLng ?? 0),
                vehicle: (d.vehicle === 'Walk'
                  ? 'Walk'
                  : d.vehicle === 'Car'
                  ? 'Car'
                  : 'Motorcycle') as VehicleMode,
                lastDistanceMeters: Number(d.lastDistanceMeters ?? 0),
                createdAtMs: toMillis(d.createdAt),
              };
            })
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
        setLoading(false);
      },
      (err) => {
        console.error('Trips listener error:', err);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [authReady, userId]);

  return { trips, loading };
}

export function useSavedChats(authReady: boolean, userId: string | null) {
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);

  useEffect(() => {
    if (!authReady || !userId) {
      setMessages([]);
      return;
    }

    const chatsPath = `users/${userId}/chats`;
    const q = query(
      collection(db, chatsPath),
      where('ownerId', '==', userId),
      limit(40)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setMessages(
          snapshot.docs
            .map((docSnap) => {
              const d = docSnap.data();
              return {
                id: String(d.id || docSnap.id),
                role: (d.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
                content: String(d.content || ''),
                createdAtMs: toMillis(d.createdAt),
              };
            })
            .sort((a, b) => a.createdAtMs - b.createdAtMs)
        );
      },
      (err) => {
        console.error('Chats listener error:', err);
      }
    );

    return unsubscribe;
  }, [authReady, userId]);

  return { messages };
}

export interface CreateReportInput {
  issueType: IssueType;
  severity: Severity;
  roadStatus: Exclude<RoadStatus, 'Resolved'>;
  affectedVehicles: VehicleMode[];
  roadName: string;
  areaName: string;
  description: string;
  language: ReportLanguage;
  lat: number;
  lng: number;
}

export async function createConfirmedReport(input: CreateReportInput): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Please sign in with a verified Google account to submit a report.');
  }

  const reportId = makeSafeDocId('rpt');
  const docPath = `reports/${reportId}`;

  const payload = {
    id: reportId,
    createdBy: user.uid,
    reporterName: sanitizeText(user.displayName || 'Commuter', MAX_DISPLAY_NAME) || 'Commuter',
    issueType: input.issueType,
    severity: input.severity,
    roadStatus: input.roadStatus,
    affectedVehicles: Array.from(new Set(input.affectedVehicles)).slice(0, 3),
    confirmationStatus: 'Confirmed' as const,
    roadName: sanitizeText(input.roadName, MAX_ROAD_NAME) || 'Reported road',
    areaName: sanitizeText(input.areaName, MAX_AREA_NAME) || 'Reported area',
    description: sanitizeText(input.description, MAX_DESCRIPTION) || `${input.issueType} reported on road.`,
    language: input.language,
    lat: Math.max(-90, Math.min(90, input.lat)),
    lng: Math.max(-180, Math.min(180, input.lng)),
    confirmCount: 1,
    flagCount: 0,
    createdAt: serverTimestamp(),
    lastConfirmedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'reports', reportId), payload);
    return reportId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, docPath);
  }
}

export async function reconfirmReport(reportId: string): Promise<void> {
  const docPath = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      confirmCount: increment(1),
      lastConfirmedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function resolveReport(reportId: string): Promise<void> {
  const docPath = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      roadStatus: 'Resolved',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function flagReport(reportId: string): Promise<void> {
  const docPath = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      flagCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, docPath);
  }
}

export async function deleteReport(reportId: string): Promise<void> {
  const docPath = `reports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'reports', reportId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function saveUserTrip(params: {
  origin: PlaceSelection;
  destination: PlaceSelection;
  vehicle: VehicleMode;
  distanceMeters: number;
  label?: string;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with Google to save routes.');
  }

  const tripId = makeSafeDocId('trip');
  const label = sanitizeText(
    params.label || `${params.origin.name.split(',')[0]} to ${params.destination.name.split(',')[0]}`,
    80
  );

  try {
    await setDoc(doc(db, 'users', user.uid, 'trips', tripId), {
      id: tripId,
      ownerId: user.uid,
      label: label || 'Saved commute',
      originName: sanitizeText(params.origin.name, MAX_PLACE_NAME) || 'Start',
      originLat: params.origin.location.lat,
      originLng: params.origin.location.lng,
      destinationName: sanitizeText(params.destination.name, MAX_PLACE_NAME) || 'Destination',
      destinationLat: params.destination.location.lat,
      destinationLng: params.destination.location.lng,
      vehicle: params.vehicle,
      lastDistanceMeters: Math.max(0, Math.min(20000000, params.distanceMeters)),
      createdAt: serverTimestamp(),
    });
    return tripId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/trips/${tripId}`);
  }
}

export async function deleteUserTrip(tripId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'trips', tripId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/trips/${tripId}`);
  }
}

export async function saveChatTurn(role: 'user' | 'assistant', content: string): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return '';
  const msgId = makeSafeDocId('msg');
  const cleanContent = content.trim().slice(0, MAX_CHAT_MESSAGE);
  if (!cleanContent) return '';
  try {
    await setDoc(doc(db, 'users', user.uid, 'chats', msgId), {
      id: msgId,
      ownerId: user.uid,
      role,
      content: cleanContent,
      createdAt: serverTimestamp(),
    });
    return msgId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/chats/${msgId}`);
  }
}

export async function clearChatHistory(messageIds: string[]): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await Promise.all(
      messageIds.slice(0, 40).map((id) => deleteDoc(doc(db, 'users', user.uid, 'chats', id)))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/chats`);
  }
}
