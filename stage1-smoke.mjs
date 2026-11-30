import { firebaseConfig } from "../config.js";

let firebase = null;
let currentUser = null;
let database = null;
let auth = null;
let readyPromise = null;

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig?.apiKey &&
    !firebaseConfig.apiKey.startsWith("REPLACE_") &&
    firebaseConfig?.projectId &&
    !firebaseConfig.projectId.startsWith("REPLACE_")
  );
}

export async function connectFirebase(onStatus = () => {}) {
  if (!isFirebaseConfigured()) {
    onStatus("LOCAL SAVE");
    return { enabled: false, user: null };
  }
  if (readyPromise) return readyPromise;

  readyPromise = (async () => {
    try {
      const [appSdk, authSdk, storeSdk] = await Promise.all([
        import("https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js"),
        import("https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js"),
        import("https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js")
      ]);
      const app = appSdk.initializeApp(firebaseConfig);
      auth = authSdk.getAuth(app);
      database = storeSdk.getFirestore(app);
      firebase = { ...authSdk, ...storeSdk };

      if (typeof auth.authStateReady === "function") await auth.authStateReady();
      if (!auth.currentUser) {
        await authSdk.signInAnonymously(auth);
      }
      currentUser = auth.currentUser;
      onStatus("CLOUD SAVE ON");
      return { enabled: true, user: currentUser };
    } catch (error) {
      console.warn("Firebase connection failed; continuing with local saves.", error);
      onStatus("LOCAL SAVE · CLOUD UNAVAILABLE");
      return { enabled: false, user: null, error };
    }
  })();
  return readyPromise;
}

export async function loadCloudProfile() {
  if (!database || !currentUser || !firebase) return null;
  try {
    const playerRef = firebase.doc(database, "players", currentUser.uid);
    const snapshot = await firebase.getDoc(playerRef);
    return snapshot.exists() ? snapshot.data() : null;
  } catch (error) {
    console.warn("Could not load cloud profile.", error);
    return null;
  }
}

export async function saveCloudProfile(profile) {
  if (!database || !currentUser || !firebase) return false;
  try {
    const playerRef = firebase.doc(database, "players", currentUser.uid);
    await firebase.setDoc(playerRef, {
      ...profile,
      updatedAt: firebase.serverTimestamp()
    }, { merge: true });
    return true;
  } catch (error) {
    console.warn("Could not save cloud profile.", error);
    return false;
  }
}
