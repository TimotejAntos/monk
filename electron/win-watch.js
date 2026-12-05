// Listens to Windows for "the window in front changed" and "its title changed".
// The 15 s tick alone misses quick switches (Rize has that problem), so this
// wakes the tracker right away. Uses SetWinEventHook through koffi (no native build).
// If the hook cannot be set, it falls back to a light 1 s check.

import koffi from 'koffi';

const EVENT_SYSTEM_FOREGROUND = 0x0003;
const EVENT_OBJECT_NAMECHANGE = 0x800c;
const WINEVENT_OUTOFCONTEXT = 0x0000;
const WINEVENT_SKIPOWNPROCESS = 0x0002;
const OBJID_WINDOW = 0;

export function watchWindowChanges(onChange, { fallbackPoll } = {}) {
  try {
    const user32 = koffi.load('user32.dll');
    const WinEventProc = koffi.proto(
      'void __stdcall WinEventProc(void *hook, uint32_t event, void *hwnd, long idObject, long idChild, uint32_t thread, uint32_t time)',
    );
    const SetWinEventHook = user32.func(
      'void * __stdcall SetWinEventHook(uint32_t eventMin, uint32_t eventMax, void *hmod, WinEventProc *proc, uint32_t idProcess, uint32_t idThread, uint32_t flags)',
    );
    const UnhookWinEvent = user32.func('bool __stdcall UnhookWinEvent(void *hook)');
    const GetForegroundWindow = user32.func('void * __stdcall GetForegroundWindow()');

    const cb = koffi.register((hook, event, hwnd, idObject) => {
      if (event === EVENT_SYSTEM_FOREGROUND) return onChange('foreground');
      // Title changes come from every object; keep only the front window's own title.
      if (idObject === OBJID_WINDOW && hwnd && hwnd === GetForegroundWindow()) onChange('title');
    }, koffi.pointer(WinEventProc));

    const flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
    const h1 = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, null, cb, 0, 0, flags);
    const h2 = SetWinEventHook(EVENT_OBJECT_NAMECHANGE, EVENT_OBJECT_NAMECHANGE, null, cb, 0, 0, flags);
    if (!h1) throw new Error('SetWinEventHook returned null');

    return {
      mode: 'hook',
      stop() {
        if (h1) UnhookWinEvent(h1);
        if (h2) UnhookWinEvent(h2);
        koffi.unregister(cb);
      },
    };
  } catch (err) {
    const t = setInterval(() => fallbackPoll?.(), 1000);
    return { mode: `poll (${err.message})`, stop: () => clearInterval(t) };
  }
}
