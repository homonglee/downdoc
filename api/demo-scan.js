import { buildPlan } from '../src/core.js';

const ROOT = 'C:\\Users\\you\\Downloads';
const DEMO_FILES = [
  ['2026_사업계획서_final.pdf', 'Documents', 2480000, false],
  ['Screenshot 2026-08-04 093011.png', 'Screenshots', 1840000, false],
  ['chrome_installer.exe', 'Installers', 1120000, false],
  ['강의배너.webp', 'Images', 860000, false],
  ['2026_사업계획서_final (1).pdf', 'Documents', 2480000, true],
  ['notes.txt', 'Documents', 12400, false],
].map(([name, category, size, duplicate], index) => ({
  name,
  category,
  size,
  duplicate,
  path: `${ROOT}\\${name}`,
  hash: `demo${String(index).padStart(60, '0')}`,
  modifiedAt: `2026-08-0${5 - Math.min(index, 4)}T09:00:00.000Z`,
}));

export default function demoScanHandler(request, response) {
  response.setHeader('cache-control', 'no-store');
  if (request.method !== 'POST') return response.status(405).json({ error: 'Method not allowed' });
  const settings = request.body?.settings || {};
  return response.status(200).json({
    mode: 'preview',
    files: DEMO_FILES,
    plan: buildPlan(ROOT, DEMO_FILES, settings),
    scanId: null,
  });
}
