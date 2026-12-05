// Close the browser tab in front, the same way you would: Ctrl+W.
// Only used by the focus guard, and only after a fresh check that the same window and the same
// tab title are still in front (so it can never close something else).

import koffi from 'koffi';

let api = null;
function load() {
  if (api) return api;
  const user32 = koffi.load('user32.dll');
  api = {
    GetForegroundWindow: user32.func('void * __stdcall GetForegroundWindow()'),
    keybd_event: user32.func('void __stdcall keybd_event(uint8_t bVk, uint8_t bScan, uint32_t dwFlags, uintptr_t dwExtraInfo)'),
  };
  return api;
}

export function foregroundHwnd() {
  const p = load().GetForegroundWindow();
  return p ? Number(koffi.address(p)) : 0;
}

const VK_CONTROL = 0x11;
const VK_W = 0x57;
const KEYEVENTF_KEYUP = 0x0002;

export function pressCtrlW() {
  const { keybd_event } = load();
  keybd_event(VK_CONTROL, 0, 0, 0);
  keybd_event(VK_W, 0, 0, 0);
  keybd_event(VK_W, 0, KEYEVENTF_KEYUP, 0);
  keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, 0);
}
