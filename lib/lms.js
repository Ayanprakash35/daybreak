// Indus LMS via the induslms-agent checkout (read-only). Runs scripts/lms_bridge.py
// with the agent's own virtualenv so its dependencies are available.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './config.js';

export function lmsAgentDir(cfg) {
  return (cfg.lms?.agentDir || '~/induslms-agent').replace(/^~/, os.homedir());
}

export function lmsAvailable(cfg) {
  return fs.existsSync(path.join(lmsAgentDir(cfg), 'lms.py'));
}

export function fetchLms(cfg) {
  const dir = lmsAgentDir(cfg);
  const py = fs.existsSync(path.join(dir, '.venv/bin/python')) ? path.join(dir, '.venv/bin/python') : 'python3';
  return new Promise((resolve, reject) => {
    execFile(py, [path.join(ROOT, 'scripts/lms_bridge.py'), dir], { timeout: 90000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      let r;
      try { r = JSON.parse(stdout); } catch { return reject(new Error((stderr || err?.message || 'LMS bridge failed').trim().slice(-200))); }
      if (!r.ok) return reject(new Error(r.error));
      resolve(r);
    });
  });
}
