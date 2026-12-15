import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { PLATFORM_CSRF_COOKIE, PLATFORM_CSRF_HEADER } from '@/utils/platform-csrf-cookie';

// Axios 在同源传输时读取平台 Cookie，覆盖 SDK 从页面启动时注入的请求头。
axiosForBackend.defaults.xsrfCookieName = PLATFORM_CSRF_COOKIE;
axiosForBackend.defaults.xsrfHeaderName = PLATFORM_CSRF_HEADER;
