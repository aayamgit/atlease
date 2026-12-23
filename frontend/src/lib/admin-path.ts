/**
 * The super admin panel's address. It is kept off every menu and search engine so the panel is not
 * easy to find. Login still needs an OTP on a number in the API's SUPER_ADMIN_PHONES list.
 * Must match the folder names app/pubhhpv4fw and app/api/pubhhpv4fw.
 */
export const ADMIN_PATH = '/pubhhpv4fw';
export const ADMIN_LOGIN_PATH = `${ADMIN_PATH}/login`;
export const ADMIN_API = '/api/pubhhpv4fw';
