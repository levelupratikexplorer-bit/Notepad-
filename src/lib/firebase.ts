import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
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
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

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

export async function signInWithGoogle(): Promise<User> {
  try {
    const result = await signInWithPopup(auth, googleAuthProvider);
    await result.user.getIdToken(true);
    return result.user;
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: string }).code || '')
        : '';
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Google sign-in popup was blocked by your browser. Please allow popups for this site and try again.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in was cancelled before completing.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'This domain is not yet authorized in Firebase Authentication (Authorized domains).'
      );
    }
    if (code === 'auth/network-request-failed') {
      throw new Error('Network error while connecting to Google. Please check your internet connection.');
    }
    throw err;
  }
}

export async function signOutFromGoogle(): Promise<void> {
  await signOut(auth);
}

export { onAuthStateChanged, type User };
