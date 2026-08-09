export default function blockedControlHandler(_request, response) {
  response.setHeader('cache-control', 'no-store');
  return response.status(403).json({
    error: 'Vercel 데모에서는 로컬 파일 제어가 차단됩니다. DownDoc Local Agent를 사용해 주세요.',
  });
}
