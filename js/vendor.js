// Toutes les dépendances externes passent par ce fichier : pour changer de version ou héberger les bibliothèques
// localement, il suffit de modifier ces lignes (les tests le remplacent par des simulations).
export { createApp, ref, reactive, computed, onMounted, watch, onUnmounted, nextTick } from 'https://unpkg.com/vue@3.5.13/dist/vue.esm-browser.js';
export { initializeApp } from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js';
export { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, setDoc, getDoc, collection, addDoc, getDocs } from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';
import 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/js/bootstrap.bundle.min.js';
