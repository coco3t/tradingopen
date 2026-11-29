type Listener = { owner: unknown; callback: (...args: any[]) => void; once: boolean };

export function createChartSubscription() {
  const listeners: Listener[] = [];
  return {
    subscribe(owner: unknown, callback: Listener['callback'], once = false) {
      if (!listeners.some(listener => listener.owner === owner && listener.callback === callback)) {
        listeners.push({ owner, callback, once });
      }
    },
    unsubscribe(owner: unknown, callback: Listener['callback']) {
      const index = listeners.findIndex(listener => listener.owner === owner && listener.callback === callback);
      if (index >= 0) listeners.splice(index, 1);
    },
    unsubscribeAll(owner: unknown) {
      for (let index = listeners.length - 1; index >= 0; index--) {
        if (listeners[index].owner === owner) listeners.splice(index, 1);
      }
    },
    emit(...args: any[]) {
      for (const listener of [...listeners]) {
        if (!listeners.includes(listener)) continue;
        if (listener.once) this.unsubscribe(listener.owner, listener.callback);
        try {
          listener.callback.apply(listener.owner, args);
        } catch (error) {
          console.error('Chart event listener failed', error);
        }
      }
    },
    clear() { listeners.length = 0; },
    hasListeners: () => listeners.length > 0,
  };
}
