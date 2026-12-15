type LogMethod = (...args: unknown[]) => void;

const safeCall = (fn: LogMethod, args: unknown[]): void => {
  fn(...args);
};

export const logger = {
  info: (...args: unknown[]): void => safeCall(console.info.bind(console), args),
  warn: (...args: unknown[]): void => safeCall(console.warn.bind(console), args),
  error: (...args: unknown[]): void => safeCall(console.error.bind(console), args),
  debug: (...args: unknown[]): void => safeCall(console.debug.bind(console), args),
};
