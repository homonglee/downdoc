export default function statusHandler(_request, response) {
  response.setHeader('cache-control', 'no-store');
  return response.status(200).json({
    mode: 'preview',
    defaultPath: null,
    canApply: false,
    deployment: 'vercel',
  });
}
