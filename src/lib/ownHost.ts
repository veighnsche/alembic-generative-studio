/** True when the page comes from this copy's own server: on this machine, or a self-hosted name (APP_HOSTS). */
export const isOwnHost = () => ['localhost', '127.0.0.1', '[::1]', ...__APP_HOSTS__].includes(location.hostname);
