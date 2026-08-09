import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildPlan, executePlan, scanDirectory, undoPlan } from './core.js';

const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const demoFiles = [
  { name: '2026_사업계획서_final.pdf', category: 'Documents', size: 2480000, duplicate: false },
  { name: 'Screenshot 2026-08-04 093011.png', category: 'Screenshots', size: 1840000, duplicate: false },
  { name: 'chrome_installer.exe', category: 'Installers', size: 1120000, duplicate: false },
  { name: '강의배너.webp', category: 'Images', size: 860000, duplicate: false },
  { name: '2026_사업계획서_final (1).pdf', category: 'Documents', size: 2480000, duplicate: true },
  { name: 'notes.txt', category: 'Documents', size: 12400, duplicate: false },
];

function json(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(value));
}

function isTrustedLocal(request) {
  const address = request.socket.remoteAddress;
  const loopback = address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
  return loopback && !request.headers['x-forwarded-for'] && !request.headers['cf-ray'];
}

function hasRemoteToken(request, expectedToken) {
  if (!expectedToken) return false;
  const authorization = request.headers.authorization;
  if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(authorization.slice(7), 'utf8');
  const expected = Buffer.from(expectedToken, 'utf8');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function readJson(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 65_536) throw new Error('Request body is too large.');
  }
  return body ? JSON.parse(body) : {};
}

function samePath(a, b) {
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function demoPayload(settings = {}) {
  const root = 'C:\\Users\\you\\Downloads';
  const hydrated = demoFiles.map((file, index) => ({
    ...file,
    path: `${root}\\${file.name}`,
    hash: `demo${String(index).padStart(4, '0')}`,
    modifiedAt: new Date(Date.now() - index * 86_400_000).toISOString(),
  }));
  return { mode: 'preview', files: hydrated, plan: buildPlan(root, hydrated, settings), scanId: null };
}

export function createServer(options = {}) {
  const allowedRoot = path.resolve(options.allowedRoot || process.env.DOWNDOC_ALLOWED_ROOT || path.join(process.env.USERPROFILE || process.env.HOME, 'Downloads'));
  const remoteToken = options.remoteToken || process.env.DOWNDOC_REMOTE_TOKEN || '';
  const scans = new Map();
  let lastManifest = null;

  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      const mode = isTrustedLocal(request) ? 'local' : hasRemoteToken(request, remoteToken) ? 'remote' : 'preview';
      const trusted = mode !== 'preview';

      if (url.pathname === '/api/status' && request.method === 'GET') {
        return json(response, 200, { mode, defaultPath: trusted ? allowedRoot : null, canApply: trusted });
      }
      if (url.pathname === '/api/demo-scan' && request.method === 'POST') {
        return json(response, 200, demoPayload((await readJson(request)).settings));
      }
      if (url.pathname.startsWith('/api/') && !trusted) {
        return json(response, 403, { error: '공개 미리보기에서는 로컬 파일 작업이 차단됩니다.' });
      }
      if (url.pathname === '/api/scan' && request.method === 'POST') {
        const body = await readJson(request);
        const requestedRoot = path.resolve(body.path || allowedRoot);
        if (!samePath(requestedRoot, allowedRoot)) return json(response, 403, { error: '허용된 다운로드 폴더만 스캔할 수 있습니다.' });
        const files = await scanDirectory(requestedRoot);
        const plan = buildPlan(requestedRoot, files, body.settings || {});
        const scanId = randomUUID();
        scans.clear();
        scans.set(scanId, { root: requestedRoot, plan });
        return json(response, 200, { mode, files, plan, scanId });
      }
      if (url.pathname === '/api/apply' && request.method === 'POST') {
        const { scanId } = await readJson(request);
        const scan = scans.get(scanId);
        if (!scan) return json(response, 409, { error: '스캔이 만료되었습니다. 다시 스캔해 주세요.' });
        lastManifest = await executePlan(scan.root, scan.plan);
        scans.clear();
        return json(response, 200, { moved: lastManifest.moves.length, canUndo: true });
      }
      if (url.pathname === '/api/undo' && request.method === 'POST') {
        if (!lastManifest) return json(response, 409, { error: '실행 취소할 작업이 없습니다.' });
        await undoPlan(allowedRoot, lastManifest);
        const restored = lastManifest.moves.length;
        lastManifest = null;
        return json(response, 200, { restored });
      }

      const requested = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const filePath = path.resolve(publicDir, requested);
      if (!filePath.startsWith(publicDir + path.sep) && filePath !== path.join(publicDir, 'index.html')) {
        response.writeHead(404); return response.end('Not found');
      }
      const content = await readFile(filePath);
      const extension = path.extname(filePath);
      const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
      response.writeHead(200, { 'content-type': types[extension] || 'application/octet-stream', 'x-content-type-options': 'nosniff' });
      response.end(content);
    } catch (error) {
      const status = error?.code === 'ENOENT' ? 404 : 500;
      if (request.url?.startsWith('/api/')) return json(response, status, { error: status === 404 ? '파일을 찾을 수 없습니다.' : error.message });
      response.writeHead(status); response.end(status === 404 ? 'Not found' : 'Server error');
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createServer().listen(port, '127.0.0.1', () => console.log(`DownDoc ready at http://127.0.0.1:${port}`));
}
