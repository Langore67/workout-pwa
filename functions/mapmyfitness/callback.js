import { callback } from '../_lib/mapmywalkOAuth.js';
export const onRequest = ({ request, env }) => callback(request, env);
