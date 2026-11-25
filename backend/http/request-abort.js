'use strict';

// Aborts only when the client closes the HTTP connection before response completion.
module.exports = function createRequestAbortSignal(req, res) {
  const controller = new AbortController();
  const canListen = Boolean(res && typeof res.on === 'function');
  const onClose = () => {
    if (!res.writableEnded) {
      controller.abort(new Error('CLIENT_DISCONNECTED'));
    }
  };
  if (canListen) res.on('close', onClose);
  return {
    signal: controller.signal,
    withTimeout(timeoutMs) {
      const clamped = Math.max(0, Number(timeoutMs) || 0);
      return AbortSignal.any([controller.signal, AbortSignal.timeout(clamped)]);
    },
    dispose() {
      if (!canListen) return;
      if (typeof res.off === 'function') res.off('close', onClose);
      else if (typeof res.removeListener === 'function') res.removeListener('close', onClose);
    }
  };
};
