export class MapMyWalkCoordinator {
  constructor(state){this.state=state}
  async createState(k,sessionHash,ttl){await this.state.storage.put(`state:${k}`,{sessionHash},{expirationTtl:ttl})}
  async consumeState(k,sessionHash){return this.state.storage.transaction(async tx=>{const v=await tx.get(`state:${k}`);if(!v||v.sessionHash!==sessionHash)return null;await tx.delete(`state:${k}`);return v})}
  async saveToken(k,v,ttl){await this.state.storage.put(`token:${k}`,v,{expirationTtl:ttl})}
  async getToken(k){return this.state.storage.get(`token:${k}`)}
  async deleteToken(k){await this.state.storage.delete(`token:${k}`)}
  async beginRefresh(k){return this.state.storage.transaction(async tx=>{if(await tx.get(`refresh:${k}`))return false;await tx.put(`refresh:${k}`,true,{expirationTtl:120});return true})}
  async finishRefresh(k){await this.state.storage.delete(`refresh:${k}`)}
}
