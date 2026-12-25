import { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile as updateAuthProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  storage,
} from './firebase';
import { MAX_DISPLAY_NAME, safeHttpsUrl, sanitizeText } from './validation';
import type { VehicleMode } from './types';

const MAX_AVATAR_SIZE = 5 * 1024 * 1024;
const ALLOWED_AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export interface AuthState {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  error: string | null;
  notice: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (displayName: string, email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updateProfile: (displayName: string, avatar: File | null) => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

function authErrorMessage(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String(error.code)
      : '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/weak-password':
      return 'Choose a stronger password (at least 6 characters).';
    case 'auth/email-already-in-use':
      return 'An account already uses this email. Sign in instead.';
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Email or password is incorrect.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a little and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/password sign-in is not enabled for this Firebase project.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in window. Please allow popups for this site.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in was canceled before completing.';
    case 'auth/network-request-failed':
      return 'Network error. Check your connection and try again.';
    default:
      return 'Could not complete that request. Please try again.';
  }
}

async function syncUserProfile(user: User, preferredVehicle: VehicleMode = 'Motorcycle') {
  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'profile');
  const displayName = sanitizeText(user.displayName || 'Waymark Commuter', MAX_DISPLAY_NAME) || 'Waymark Commuter';
  const photoURL = (user.photoURL ? safeHttpsUrl(user.photoURL) || '' : '').slice(0, 500);

  try {
    const existingSnap = await getDoc(userRef);
    if (!existingSnap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName,
        photoURL,
        role: 'member',
        vehicleDefault: preferredVehicle,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        userRef,
        {
          displayName,
          photoURL,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }

  try {
    await setDoc(
      privateRef,
      {
        uid: user.uid,
        email: (user.email || 'user@example.com').slice(0, 160),
        emailVerified: Boolean(user.emailVerified),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/private/profile`);
  }
}

export function useFirebaseAuth(): AuthState {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [, setProfileRevision] = useState(0);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser && currentUser.emailVerified) {
        void syncUserProfile(currentUser).catch((err) => {
          console.error('Profile sync skipped:', err);
        });
      }
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = async () => {
    setSigningIn(true);
    setError(null);
    setNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-closed-by-user') || msg.includes('cancelled-popup-request')) {
        setError('Sign-in was canceled before completing.');
      } else if (msg.includes('popup-blocked')) {
        setError('Your browser blocked the Google sign-in window. Please allow popups for this site.');
      } else {
        setError(authErrorMessage(err));
      }
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    setSigningIn(true);
    setError(null);
    setNotice(null);
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
      await reload(credential.user);
      if (!credential.user.emailVerified) {
        await sendEmailVerification(credential.user);
        await signOut(auth);
        setNotice('Please verify your email using the new link we sent, then sign in again.');
      }
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setSigningIn(false);
    }
  };

  const signUpWithEmail = async (displayName: string, email: string, password: string) => {
    setSigningIn(true);
    setError(null);
    setNotice(null);
    try {
      const name = sanitizeText(displayName, MAX_DISPLAY_NAME);
      if (!name) {
        setError('Enter your name to create an account.');
        return;
      }
      const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateAuthProfile(credential.user, { displayName: name });
      await sendEmailVerification(credential.user);
      await signOut(auth);
      setNotice('Confirmation email sent. Verify your email, then sign in to use Waymark.');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setSigningIn(false);
    }
  };

  const resetPassword = async (email: string) => {
    setSigningIn(true);
    setError(null);
    setNotice(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setNotice('If an account exists for that email, a password reset link has been sent.');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setSigningIn(false);
    }
  };

  const updateProfile = async (displayName: string, avatar: File | null) => {
    const currentUser = auth.currentUser;
    const name = sanitizeText(displayName, MAX_DISPLAY_NAME);
    if (!currentUser || !currentUser.emailVerified) {
      throw new Error('Sign in with a verified account before editing your profile.');
    }
    if (!name) {
      throw new Error('Enter a profile name.');
    }
    if (avatar && !ALLOWED_AVATAR_TYPES.includes(avatar.type)) {
      throw new Error('Choose a JPG, PNG, or WebP image.');
    }
    if (avatar && avatar.size > MAX_AVATAR_SIZE) {
      throw new Error('Profile photos must be 5 MB or smaller.');
    }

    await syncUserProfile(currentUser);
    let photoURL = currentUser.photoURL || '';
    if (avatar) {
      const avatarRef = ref(storage, `users/${currentUser.uid}/avatar`);
      await uploadBytes(avatarRef, avatar, { contentType: avatar.type });
      photoURL = await getDownloadURL(avatarRef);
    }
    photoURL = (photoURL ? safeHttpsUrl(photoURL) || '' : '').slice(0, 500);

    await updateAuthProfile(currentUser, { displayName: name, photoURL });
    try {
      await setDoc(
        doc(db, 'users', currentUser.uid),
        { displayName: name, photoURL, updatedAt: serverTimestamp() },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}`);
    }
    setProfileRevision((revision) => revision + 1);
  };

  const logout = async () => {
    setError(null);
    setNotice(null);
    await signOut(auth);
  };

  return {
    user,
    authReady,
    signingIn,
    error,
    notice,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    resetPassword,
    updateProfile,
    logout,
    clearError: () => {
      setError(null);
      setNotice(null);
    },
  };
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) return { 'Content-Type': 'application/json' };
  const token = await currentUser.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}
