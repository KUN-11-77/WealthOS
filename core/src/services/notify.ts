import { execFile } from 'node:child_process';

/** Best-effort local notification (macOS). Never throws into the scheduler. */
export function notify(title: string, message: string) {
  if (process.platform !== 'darwin') return;
  const script = `display notification ${JSON.stringify(message)} with title ${JSON.stringify(title)}`;
  try {
    execFile('osascript', ['-e', script], { timeout: 5000 }, () => undefined);
  } catch {
    // notifications are optional
  }
}
