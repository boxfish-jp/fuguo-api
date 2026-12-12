export type ManagedSubscription = {
  readonly stopped: boolean;
  stop: () => void;
};

export const startManagedSubscription = (
  subscribe: () => () => void,
): ManagedSubscription => {
  let stopped = false;
  let unsubscribe: (() => void) | undefined;
  try {
    unsubscribe = subscribe();
  } catch (error) {
    stopped = true;
    throw error;
  }
  return {
    get stopped() {
      return stopped;
    },
    stop: () => {
      if (stopped) {
        return;
      }
      stopped = true;
      unsubscribe?.();
    },
  };
};
