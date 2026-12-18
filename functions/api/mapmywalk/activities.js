import { activities } from '../../_lib/mapmywalkOAuth.js';
export const onRequest = ({ request, env }) => activities(request, env);
