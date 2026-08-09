import { authorizationHeaders, loadRemoteToken } from './auth.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const state = {
  mode: 'preview', files: [], plan: [], scanId: null, canUndo: false,
  token: loadRemoteToken(window.location, window.history, window.sessionStorage),
};

function settings() {
  return Object.fromEntries([
    ...$$('[data-rule]').map((input) => [input.dataset.rule, input.checked]),
    ['rename', $('#renameToggle').checked],
  ]);
}
function formatSize(bytes) {
  if (bytes < 1024 ** 2) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}
function toast(message) {
  const element = $('#toast'); element.textContent = message; element.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => element.classList.remove('show'), 2600);
}
async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'content-type': 'application/json', ...authorizationHeaders(state.token), ...(options.headers || {}) },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || '요청을 완료하지 못했습니다.');
  return body;
}
function setView(name) {
  ['emptyState', 'loadingState', 'reportContent'].forEach((id) => $(`#${id}`).classList.toggle('hidden', id !== name));
}
function render(payload) {
  state.files = payload.files; state.plan = payload.plan; state.scanId = payload.scanId;
  const totalBytes = state.files.reduce((sum, file) => sum + file.size, 0);
  const duplicates = state.files.filter((file) => file.duplicate).length;
  $('#fileCount').textContent = state.files.length;
  $('#planCount').textContent = state.plan.length;
  $('#duplicateCount').textContent = duplicates;
  $('#totalSize').textContent = (totalBytes / 1024 ** 2).toFixed(totalBytes > 10 * 1024 ** 2 ? 0 : 1);
  $('#scanSummary').textContent = `${new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} · 안전 스캔 완료`;
  $('#readyCount').textContent = `${state.plan.length}개 파일`;
  $('#confirmCount').textContent = `${state.plan.length}개`;
  const score = Math.max(35, 100 - Math.min(45, state.files.length * 2) - duplicates * 10);
  $('#healthScore').textContent = score;
  $('.health-orbit .progress').style.strokeDashoffset = 314 - (314 * score / 100);

  const counts = state.files.reduce((map, file) => ({ ...map, [file.category]: (map[file.category] || 0) + 1 }), {});
  const labels = { Documents: '문서', Images: '이미지', Installers: '설치 파일', Screenshots: '스크린샷', Others: '기타' };
  $('#categoryBars').innerHTML = Object.entries(labels).filter(([key]) => counts[key]).map(([key, label]) => `<div class="bar-row"><span>${label}</span><div class="bar"><i style="width:${counts[key] / state.files.length * 100}%"></i></div><b>${counts[key]}</b></div>`).join('');
  $('#fileList').innerHTML = state.plan.length ? state.plan.map((item) => `<div class="file-row"><span class="from" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span><span class="arrow">→</span><span class="to" title="${escapeHtml(item.category + '/' + item.targetName)}">${escapeHtml(item.category + '/' + item.targetName)}</span><span class="size">${formatSize(item.size)}</span></div>`).join('') : '<div class="file-row"><span class="from">적용할 정리 규칙이 없습니다.</span></div>';
  $('#applyBtn').disabled = state.mode === 'preview' || !state.plan.length;
  $('#applyBtn').title = state.mode === 'preview' ? '인증된 원격 제어 링크 또는 로컬 접속에서만 사용할 수 있습니다.' : '';
  setView('reportContent');
}
function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}
async function scan() {
  setView('loadingState');
  const messages = ['파일 목록 확인 중…', 'SHA-256 중복 비교 중…', '정리 규칙 적용 중…'];
  let index = 0; $('#scanMessage').textContent = messages[0];
  const timer = setInterval(() => $('#scanMessage').textContent = messages[Math.min(++index, messages.length - 1)], 380);
  try {
    const endpoint = state.mode === 'preview' ? '/api/demo-scan' : '/api/scan';
    const payload = await request(endpoint, { method: 'POST', body: JSON.stringify({ path: $('#folderPath').value, settings: settings() }) });
    await new Promise((resolve) => setTimeout(resolve, 650));
    render(payload);
  } catch (error) { setView('emptyState'); toast(error.message); }
  finally { clearInterval(timer); }
}

async function init() {
  try {
    const status = await request('/api/status'); state.mode = status.mode;
    $('#folderPath').value = status.defaultPath || 'C:\\Users\\you\\Downloads (데모)';
    const modeLabels = { local: '● 로컬 제어 모드', remote: '● 인증된 원격 제어', preview: '◉ 안전 미리보기' };
    $('#modeBadge').textContent = modeLabels[status.mode] || '연결 오류';
    $('#agentMode').textContent = status.mode === 'preview' ? '실제 파일 제어 차단됨' : 'Downloads 제어 준비됨';
    if (status.mode === 'remote') {
      $('.privacy-note p').innerHTML = '<b>암호화된 원격 제어</b><br>인증 토큰과 HTTPS 터널로 이 컴퓨터의 Downloads 폴더만 제어합니다.';
    }
    if (status.mode === 'preview') { $('.privacy-note p').innerHTML = '<b>공개 안전 미리보기</b><br>예시 파일만 표시하며 로컬 파일 API는 완전히 차단됩니다.'; $('#scanBtn').childNodes[0].textContent = '데모 스캔 '; }
  } catch { $('#modeBadge').textContent = '연결 오류'; }
}

$('#scanBtn').addEventListener('click', scan); $('#rescanBtn').addEventListener('click', scan);
$$('[data-rule], #renameToggle').forEach((input) => input.addEventListener('change', () => state.files.length && scan()));
$('#allRules').addEventListener('click', () => { $$('[data-rule]').forEach((input) => input.checked = true); if (state.files.length) scan(); });
$('#applyBtn').addEventListener('click', () => $('#confirmDialog').showModal());
$('#confirmDialog').addEventListener('close', async () => {
  if ($('#confirmDialog').returnValue !== 'confirm') return;
  $('#applyBtn').disabled = true; $('#applyBtn').textContent = '정리 중…';
  try { const result = await request('/api/apply', { method: 'POST', body: JSON.stringify({ scanId: state.scanId }) }); state.canUndo = true; $('#undoBtn').classList.remove('hidden'); toast(`${result.moved}개 파일을 안전하게 정리했습니다.`); await scan(); }
  catch (error) { toast(error.message); }
  finally { $('#applyBtn').textContent = '정리 적용하기 →'; }
});
$('#undoBtn').addEventListener('click', async () => {
  try { const result = await request('/api/undo', { method: 'POST', body: '{}' }); $('#undoBtn').classList.add('hidden'); toast(`${result.restored}개 파일을 원래 위치로 복원했습니다.`); await scan(); } catch (error) { toast(error.message); }
});
$('#themeBtn').addEventListener('click', () => document.body.classList.toggle('light'));
init();
