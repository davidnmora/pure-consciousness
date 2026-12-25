/** A path within the site, wherever it is served from. */
export const site = (path: string) => import.meta.env.BASE_URL + path.replace(/^\//, '');
