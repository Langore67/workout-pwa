export class MapMyWalkCoordinatorCore {
  constructor(state){this.state=state}
  async createState(k,sessionHash,ttl){await this.state.storage.put(`state:${k}`,{sessionHash,expiresAt:Date.now()+ttl*1000})}
  async consumeState(k,sessionHash){return this.state.storage.transaction(async tx=>{const v=await tx.get(`state:${k}`);if(!v||v.sessionHash!==sessionHash||v.expiresAt<=Date.now()){await tx.delete(`state:${k}`);return null}await tx.delete(`state:${k}`);return v})}
  async saveToken(k,v,ttl){await this.state.storage.put(`token:${k}`,{value:v,expiresAt:Date.now()+ttl*1000})}
  async getToken(k){const v=await this.state.storage.get(`token:${k}`);if(!v)return null;if(v.expiresAt<=Date.now()){await this.state.storage.delete(`token:${k}`);return null}return v.value}
  async deleteToken(k){await this.state.storage.delete(`token:${k}`)}
  async beginRefresh(k){return this.state.storage.transaction(async tx=>{const v=await tx.get(`refresh:${k}`);if(v&&v.expiresAt>Date.now())return false;await tx.put(`refresh:${k}`,{expiresAt:Date.now()+120000});return true})}
  async finishRefresh(k){await this.state.storage.delete(`refresh:${k}`)}
}
