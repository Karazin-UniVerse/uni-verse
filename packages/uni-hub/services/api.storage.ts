import { isBrowser } from '@uni-hub/utils/browser';
import { trimTrailingSlashes } from '@uni-hub/utils/url';

const SERVER_API_BASE_URL = trimTrailingSlashes(
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001',
);

export const API_BASE_URL = isBrowser ? '/api' : SERVER_API_BASE_URL;
