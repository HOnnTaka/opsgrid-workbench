export type RuntimeEnv = 'DEV' | 'PROD' | 'BOE' | string;

export function getEnv(): RuntimeEnv {
  if (typeof import.meta !== 'undefined' && import.meta.env?.PROD) {
    return 'PROD';
  }
  return 'DEV';
}
