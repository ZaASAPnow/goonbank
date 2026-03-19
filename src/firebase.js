import { initializeApp } from "firebase/app";
import {
  getDatabase, ref, set, get, update, onValue,
  push, runTransaction, serverTimestamp, remove
} from "firebase/database";

const firebaseConfig = {
  apiKey:            "AIzaSyDqSQEw93442B68ip6B4_cgVePRb9boE0M",
  authDomain:        "goonbank-sim.firebaseapp.com",
  databaseURL:       "https://goonbank-sim-default-rtdb.firebaseio.com/",
  projectId:         "goonbank-sim",
  storageBucket:     "goonbank-sim.firebasestorage.app",
  messagingSenderId: "478816158961",
  appId:             "1:478816158961:web:cbaffa38de4f426e3b5550",
};

const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);

export const dbRef       = (path)         => ref(db, path);
export const dbGet       = async (path)   => { const s = await get(ref(db,path)); return s.exists()?s.val():null; };
export const dbSet       = (path, val)    => set(ref(db, path), val);
export const dbUpdate    = (path, val)    => update(ref(db, path), val);
export const dbRemove    = (path)         => remove(ref(db, path));
export const dbPush      = async (path,v) => { const r=push(ref(db,path)); await set(r,v); return r.key; };
export const dbListen    = (path, cb)     => onValue(ref(db,path), s => cb(s.exists()?s.val():null));
export const dbTx        = (path, fn)     => runTransaction(ref(db,path), fn);
export { serverTimestamp };
