export { axiosForBackend, isDemoStaticFallbackActive } from './utils/getAxiosForBackend';
export { getEnv } from './utils/getEnv';
export { logger } from './logger';
export { authClient } from './auth';
export { getDataloom } from './dataloom';
export { getDefaultBucketId } from './tools/storage';
export * from './tools/services';
export { AppContainer } from './components/AppContainer';
export { UniversalLink } from './components/UniversalLink';
export { NotFoundRender } from './components/NotFoundRender';

export const capabilityClient = {
  invokeCapability: async (): Promise<{ code: number; data: null }> => ({
    code: 0,
    data: null,
  }),
};
