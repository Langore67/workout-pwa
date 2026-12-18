import { start } from '../../../_lib/mapmywalkOAuth.js';
export const onRequest = ({ request, env }) => start(request, env);
