import { DurableObject } from 'cloudflare:workers';
import { MapMyWalkCoordinatorCore } from '../functions/_lib/MapMyWalkCoordinator.js';
export class MapMyWalkCoordinator extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.core = new MapMyWalkCoordinatorCore(ctx); }
  createState(...a){return this.core.createState(...a)} consumeState(...a){return this.core.consumeState(...a)} saveToken(...a){return this.core.saveToken(...a)} getToken(...a){return this.core.getToken(...a)} deleteToken(...a){return this.core.deleteToken(...a)} beginRefresh(...a){return this.core.beginRefresh(...a)} finishRefresh(...a){return this.core.finishRefresh(...a)}
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/healthz') return new Response('ok', { headers: { 'cache-control': 'no-store' } });
    return new Response('not found', { status: 404 });
  }
};
