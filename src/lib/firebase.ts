import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GOOGLE_SCOPES = [DRIVE_FILE_SCOPE];

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
GOOGLE_SCOPES.forEach((scope) => googleAuthProvider.addScope(scope));
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

// In-memory-only Google Drive access token cache (never persisted to localStorage/sessionStorage)
let cachedDriveAccessToken: string | null = null;
let cachedDriveTokenUid: string | null = null;
const driveTokenListeners = new Set<(connected: boolean) => void>();

function notifyDriveTokenListeners() {
  const connected = Boolean(cachedDriveAccessToken);
  driveTokenListeners.forEach((cb) => {
    try {
      cb(connected);
    } catch {
      // ignore listener error
    }
  });
}

function setDriveAccessToken(token: string | null, uid: string | null) {
  cachedDriveAccessToken = token || null;
  cachedDriveTokenUid = token ? uid : null;
  notifyDriveTokenListeners();
}

export function clearDriveAccessToken(): void {
  if (cachedDriveAccessToken !== null || cachedDriveTokenUid !== null) {
    setDriveAccessToken(null, null);
  }
}

export function getDriveAccessToken(): string | null {
  if (!cachedDriveAccessToken) return null;
  if (auth.currentUser && cachedDriveTokenUid && auth.currentUser.uid !== cachedDriveTokenUid) {
    clearDriveAccessToken();
    return null;
  }
  return cachedDriveAccessToken;
}

export function hasDriveAccessToken(): boolean {
  return Boolean(getDriveAccessToken());
}

export function onDriveTokenChange(listener: (connected: boolean) => void): () => void {
  driveTokenListeners.add(listener);
  return () => {
    driveTokenListeners.delete(listener);
  };
}

// Always clear in-memory Drive token when the user signs out or switches accounts
onAuthStateChanged(auth, (user) => {
  if (!user) {
    clearDriveAccessToken();
  } else if (cachedDriveTokenUid && cachedDriveTokenUid !== user.uid) {
    clearDriveAccessToken();
  }
});

async function testConnection() {
  if (
    !firebaseConfig?.projectId ||
    !firebaseConfig?.apiKey ||
    !firebaseConfig?.firestoreDatabaseId
  ) {
    console.error('Please check your Firebase configuration.');
    return;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (typeof window !== 'undefined') {
      const handleBackOnline = () => {
        window.removeEventListener('online', handleBackOnline);
        void testConnection();
      };
      window.addEventListener('online', handleBackOnline, { once: true });
    }
    return;
  }

  const probe = async () => {
    await getDocFromServer(doc(db, 'test', 'connection'));
  };

  try {
    await probe();
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
      try {
        await probe();
        return;
      } catch (retryError) {
        if (
          !(retryError instanceof Error && retryError.message.includes('the client is offline'))
        ) {
          return;
        }
      }

      try {
        const res = await fetch(
          `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
            firebaseConfig.projectId
          )}/databases/${encodeURIComponent(
            firebaseConfig.firestoreDatabaseId
          )}/documents/test/connection?key=${encodeURIComponent(firebaseConfig.apiKey)}`
        );
        if (res.status === 200 || res.status === 403) {
          return;
        }
        console.error('Please check your Firebase configuration.');
      } catch {
        // Network itself is unreachable (offline / captive portal)
      }
    }
  }
}
void testConnection();

function mapGooglePopupError(err: unknown): Error {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: string }).code || '')
      : '';
  if (code === 'auth/popup-blocked') {
    return new Error(
      'Google popup was blocked by your browser. Please allow popups for this site and try again.'
    );
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error('Google sign-in was cancelled before completing.');
  }
  if (code === 'auth/unauthorized-domain') {
    return new Error(
      'This domain is not yet authorized in Firebase Authentication (Authorized domains).'
    );
  }
  if (code === 'auth/network-request-failed') {
    return new Error('Network error while connecting to Google. Please check your internet connection.');
  }
  return err instanceof Error ? err : new Error('Unable to connect to Google.');
}

export async function signInWithGoogle(): Promise<User> {
  try {
    const result = await signInWithPopup(auth, googleAuthProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      setDriveAccessToken(credential.accessToken, result.user.uid);
    }
    await result.user.getIdToken(true);
    return result.user;
  } catch (err: unknown) {
    throw mapGooglePopupError(err);
  }
}

/**
 * Reconnects Google Drive access in-place for the currently signed-in user without touching
 * their notes, folders, or encryption state. Keeps access token strictly in memory.
 */
export async function connectGoogleDrive(): Promise<string> {
  try {
    const driveProvider = new GoogleAuthProvider();
    GOOGLE_SCOPES.forEach((scope) => driveProvider.addScope(scope));
    const currentEmail = auth.currentUser?.email;
    driveProvider.setCustomParameters(
      currentEmail ? { login_hint: currentEmail } : { prompt: 'select_account' }
    );

    const result = auth.currentUser
      ? await reauthenticateWithPopup(auth.currentUser, driveProvider)
      : await signInWithPopup(auth, driveProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Google Drive permission was not granted. Please allow Drive access in the popup and try again.'
      );
    }
    setDriveAccessToken(credential.accessToken, result.user.uid);
    return credential.accessToken;
  } catch (err: unknown) {
    throw mapGooglePopupError(err);
  }
}

export async function signOutFromGoogle(): Promise<void> {
  clearDriveAccessToken();
  await signOut(auth);
}

export { onAuthStateChanged, type User };
