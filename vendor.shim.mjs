// Remplace js/vendor.js (bibliothèques chargées depuis internet) par des simulations pour les tests
export const { createApp, ref, reactive, computed, onMounted, watch, onUnmounted, nextTick, initializeApp, getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, setDoc, getDoc, collection, addDoc, getDocs } = globalThis.__shim;
