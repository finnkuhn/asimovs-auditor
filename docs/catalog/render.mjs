// Renders art.html into icon.png, tile.png, fallback.png and featuring.mp4. Needs macOS with Chrome and Xcode's Swift.
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const temp = mkdtempSync(path.join(tmpdir(), 'catalog-'));
mkdirSync(path.join(temp, 'frames'));
const server = http.createServer(async (req, res) => {
  if (req.method === 'GET') return res.setHeader('content-type', 'text/html').end(readFileSync(path.join(here, 'art.html')));
  const parts = [];
  for await (const part of req) parts.push(part);
  res.end();
  if (req.url === '/done') return finish();
  const name = req.url.slice(1);
  if (/^frames\/\d+\.jpg$/.test(name)) writeFileSync(path.join(temp, name), Buffer.concat(parts));
  else if (/^\w+\.png$/.test(name)) writeFileSync(path.join(here, name), Buffer.concat(parts));
});
let chrome;
server.listen(0, '127.0.0.1', () => {
  chrome = execFile('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--hide-scrollbars', `--user-data-dir=${temp}/chrome`, `http://127.0.0.1:${server.address().port}/?render`,
  ], () => {});
});
function finish() {
  chrome.kill();
  server.close();
  execFile('swift', [path.join(here, 'video.swift'), path.join(temp, 'frames'), path.join(temp, 'featuring.mp4')], (error, out, err) => {
    console.log(error ? err : out.trim());
    if (!error) copyFileSync(path.join(temp, 'featuring.mp4'), path.join(here, 'featuring.mp4'));
    rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
    process.exit(error ? 1 : 0);
  });
}
