import { disconnect } from '../../../_lib/mapmywalkOAuth.js';
export const onRequest = ({ request, env }) => disconnect(request, env);
