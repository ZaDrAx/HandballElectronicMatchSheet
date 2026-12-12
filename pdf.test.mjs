import { startedMatch } from './_env.mjs';
import test from 'node:test'; import assert from 'node:assert/strict';
import { generatePDFReport } from '../js/pdf-report.js';

const { api } = await startedMatch();
const calls = []; let pages = 1;
class MockPDF {
  constructor() { this.internal = { pageSize: { width: 210, height: 297 }, getNumberOfPages: () => pages }; this.lastAutoTable = { finalY: 120 }; }
  getImageProperties() { return { width: 700, height: 202 }; }
  addImage(...a) { calls.push(['addImage', ...a]); } addPage() { pages++; } setPage(i) { calls.push(['setPage', i]); }
  text(...a) { calls.push(['text', ...a]); } splitTextToSize(s) { return [String(s)]; }
  autoTable(o) { calls.push(['autoTable', o]); this.lastAutoTable = { finalY: 150 }; pages = Math.max(pages, 2); } save(n) { calls.push(['save', n]); }
}
for (const m of ['setFillColor', 'rect', 'roundedRect', 'setTextColor', 'setFontSize', 'setFont', 'line', 'setDrawColor', 'setLineWidth']) MockPDF.prototype[m] = function () {};
globalThis.window.jspdf = { jsPDF: MockPDF };
globalThis.Image = class { set src(v) { setTimeout(() => this.onload && this.onload(), 0); } get width() { return 300; } get height() { return 100; } };
globalThis.document.createElement = () => ({ getContext: () => ({ drawImage() {}, fillRect() {}, set globalCompositeOperation(v) {}, set fillStyle(v) {} }), toDataURL: () => 'data:image/png;base64,NOIR', set width(v) {}, set height(v) {} });

test('le PDF est généré avec tableaux, officiels d\'équipe, signature recolorée et pagination', async () => {
  api.matchInfo.signatures.arb1 = 'data:image/png;base64,AAA';
  api.teams.home.staff[0].stats.sanctions.push('YELLOW');
  await generatePDFReport({ computeTableStats: api.computeTableStats, logs: api.logs, matchData: api.matchData, matchInfo: api.matchInfo, teams: api.teams });
  const tables = calls.filter(c => c[0] === 'autoTable').map(c => c[1]);
  assert.ok(calls.some(c => c[0] === 'save'));
  assert.ok(tables.every(o => o.margin && o.margin.top === 35), 'marge sous le bandeau');
  assert.ok(tables.some(o => o.head[0][1] === "Officiel d'équipe"), 'staff');
  assert.ok(calls.some(c => c[0] === 'addImage' && c[1] === 'data:image/png;base64,NOIR'), 'signature en noir');
  assert.deepEqual(calls.filter(c => c[0] === 'setPage').map(c => c[1]), Array.from({ length: pages }, (_, i) => i + 1));
  assert.ok(calls.some(c => c[0] === 'text' && c[1] === `Page ${pages} / ${pages}`));
});
