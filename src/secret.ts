// Secrets kept on disk (Outlook passwords and sign-ins, the Airbreed session): encrypted with Windows DPAPI,
// so only this Windows user on this PC can read them back.
import { execFile } from 'node:child_process';

function dpapi(mode: 'protect' | 'unprotect', b64: string): Promise<string> {
  if (process.platform !== 'win32') return Promise.reject(new Error('DPAPI is Windows only'));
  const fn = mode === 'protect' ? 'Protect' : 'Unprotect';
  const ps = `Add-Type -AssemblyName System.Security; $d=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${fn}($d,$null,'CurrentUser'))`;
  return new Promise((resolve, reject) => {
    const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000 }, (err, out) =>
      err ? reject(err) : resolve(String(out).trim()),
    );
    child.stdin?.end(b64);
  });
}

/** base64 of the DPAPI-encrypted text */
export const protect = (plain: string) => dpapi('protect', Buffer.from(plain, 'utf8').toString('base64'));
/** the text back from protect() */
export const unprotect = async (enc: string) => Buffer.from(await dpapi('unprotect', enc), 'base64').toString('utf8');
/** raw DPAPI call on base64 data (the Airbreed session file) */
export const dpapiRaw = dpapi;
