// Signatures tactiles (canvas) de la feuille de fin de match
import { ref, reactive } from './vendor.js';

export function createSignaturesState(appCtx) {
            // --- DRAWING CANVAS LOGIC ---
            const drawingState = reactive({ isDrawing: false, ctx: null, lastX: 0, lastY: 0, currentKey: null, moved: false });

            const canvas_arb1 = ref(null);

            const canvas_arb2 = ref(null);

            const canvas_sec = ref(null);

            const canvas_chrono = ref(null);
            
    return { drawingState, canvas_arb1, canvas_arb2, canvas_sec, canvas_chrono };
}

export function getCanvasRef(appCtx, key) {
    const { canvas_arb1, canvas_arb2, canvas_chrono, canvas_sec } = appCtx;
                if(key==='arb1') return canvas_arb1.value;
                if(key==='arb2') return canvas_arb2.value;
                if(key==='sec') return canvas_sec.value;
                if(key==='chrono') return canvas_chrono.value;
                return null;
            
}

export function getPos(appCtx, e, canvas) {
                const rect = canvas.getBoundingClientRect();
                let clientX = e.clientX;
                let clientY = e.clientY;
                if(e.touches && e.touches.length > 0) {
                    clientX = e.touches[0].clientX;
                    clientY = e.touches[0].clientY;
                }
                return {
                    x: clientX - rect.left,
                    y: clientY - rect.top
                };
            
}

export function startDrawing(appCtx, e, key) {
    const { drawingState } = appCtx;
                // CORRECTION : On ne prend pas e.target (qui peut être la div), 
                // mais on va chercher le canvas précis via la Ref Vue.js
                const canvas = getCanvasRef(appCtx, key);
                
                if(!canvas) return;
                
                // Resize internal if needed (Gestion de la taille réelle du pixel)
                if(canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
                    canvas.width = canvas.clientWidth;
                    canvas.height = canvas.clientHeight;
                    redrawSig(appCtx, key);
                }
                
                const ctx = canvas.getContext('2d');
                ctx.strokeStyle = '#ffffff'; 
                ctx.lineWidth = 2;
                ctx.lineCap = 'round';
                
                drawingState.isDrawing = true;
                drawingState.moved = false;
                drawingState.ctx = ctx;
                drawingState.currentKey = key;
                
                // On calcule la position par rapport au canvas récupéré
                const pos = getPos(appCtx, e, canvas);
                drawingState.lastX = pos.x;
                drawingState.lastY = pos.y;
            
}

export function draw(appCtx, e) {
    const { drawingState } = appCtx;
                // On vérifie qu'on a bien un contexte et une clé active
                if(!drawingState.isDrawing || !drawingState.ctx || !drawingState.currentKey) return;
                const canvas = getCanvasRef(appCtx, drawingState.currentKey);
                if(!canvas) return;
                const pos = getPos(appCtx, e, canvas);
                const ctx = drawingState.ctx;
                ctx.beginPath();
                ctx.moveTo(drawingState.lastX, drawingState.lastY);
                ctx.lineTo(pos.x, pos.y);
                ctx.stroke();
                if (Math.abs(pos.x - drawingState.lastX) + Math.abs(pos.y - drawingState.lastY) > 0) drawingState.moved = true;
                drawingState.lastX = pos.x;
                drawingState.lastY = pos.y;
            
}

// La signature est conservée sous forme d'image : elle survit au retour au match, au rechargement et alimente le PDF
export function stopDrawing(appCtx) {
    const { drawingState, matchInfo } = appCtx;
                if (drawingState.isDrawing && drawingState.currentKey && drawingState.moved) {
                    const c = getCanvasRef(appCtx, drawingState.currentKey);
                    try { matchInfo.signatures[drawingState.currentKey] = c.toDataURL('image/png'); }
                    catch (e) { matchInfo.signatures[drawingState.currentKey] = 'signed'; }
                }
                drawingState.isDrawing = false;
                drawingState.ctx = null;
                drawingState.currentKey = null;
                drawingState.moved = false;
            
}

export function clearSig(appCtx, key) {
    const { matchInfo } = appCtx;
                const c = getCanvasRef(appCtx, key);
                if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height);
                matchInfo.signatures[key] = null;
            
}

export function redrawSig(appCtx, key) {
    const { matchInfo } = appCtx;
                const c = getCanvasRef(appCtx, key);
                const data = matchInfo.signatures[key];
                if (!c) return;
                if (typeof data === 'string' && data.startsWith('data:')) {
                    const img = new Image();
                    img.onload = () => c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                    img.src = data;
                } else if (data) {
                    matchInfo.signatures[key] = null; // ancien marqueur « signed » sans image : à refaire
                }
            
}

export function restoreSignatures(appCtx) {
                ['arb1', 'arb2', 'sec', 'chrono'].forEach(key => {
                    const c = getCanvasRef(appCtx, key);
                    if (!c) return;
                    c.width = c.clientWidth; c.height = c.clientHeight;
                    redrawSig(appCtx, key);
                });
            
}
