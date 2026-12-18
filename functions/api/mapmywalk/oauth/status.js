import { status } from '../../../_lib/mapmywalkOAuth.js';
export const onRequest = ({ request, env }) => status(request, env);
