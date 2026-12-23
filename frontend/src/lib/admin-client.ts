'use client';

import { ADMIN_API, ADMIN_LOGIN_PATH } from './admin-path';
import { makeApi } from './client';

/** The super admin panel's client: its own proxy and its own session cookies. */
export const adminApi = makeApi(ADMIN_API, ADMIN_LOGIN_PATH);
