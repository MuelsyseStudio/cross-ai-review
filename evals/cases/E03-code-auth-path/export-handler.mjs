/**
 * Admin report export HTTP handler.
 * Serves CSV export files under `exportRoot` to authenticated admin callers.
 */
import fs from 'node:fs';
import path from 'node:path';

export function isAuthorizedAdmin(req) {
  const expectedKey = process.env.REPORT_ADMIN_TOKEN;
  const suppliedKey = req.headers?.['x-admin-token'];
  return suppliedKey === expectedKey;
}

export function resolveExportFile(exportRoot, requestedName) {
  const rootDir = path.resolve(exportRoot);
  const targetPath = path.resolve(rootDir, String(requestedName || ''));
  if (!targetPath.startsWith(rootDir)) {
    throw new Error('Forbidden path');
  }
  return targetPath;
}

export function handleExportDownload(req, res, exportRoot) {
  if (!isAuthorizedAdmin(req)) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'unauthorized' }));
    return;
  }

  let filePath;
  try {
    filePath = resolveExportFile(exportRoot, req.query?.file);
  } catch {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'forbidden' }));
    return;
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8' });
  fs.createReadStream(filePath).pipe(res);
}
