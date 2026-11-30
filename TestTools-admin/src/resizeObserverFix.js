// Imported first in index.js, before any component library captures window.ResizeObserver.
// Arco popups and tables resize inside ResizeObserver callbacks; when that happens in the same frame the browser reports
// "ResizeObserver loop completed with undelivered notifications" (harmless, but the development overlay shows it).
// Running the callbacks on the next animation frame avoids the loop instead of hiding the message.
if (typeof window !== 'undefined' && window.ResizeObserver && !window.ResizeObserver.__deferred) {
  const Native = window.ResizeObserver;
  class DeferredResizeObserver extends Native {
    constructor(callback) {
      super((entries, observer) => {
        window.requestAnimationFrame(() => callback(entries, observer));
      });
    }
  }
  DeferredResizeObserver.__deferred = true;
  window.ResizeObserver = DeferredResizeObserver;
}
