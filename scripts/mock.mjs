export function mockDB(){
  const map=new Map()
  let rev=0
  return {
    async list({prefix=''}={}){return {blobs:[...map.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))}},
    async get(k){return map.get(k)?.data},
    async getWithMetadata(k){return map.get(k)},
    async delete(k){map.delete(k)},
    async setJSON(k,data,opts={}){
      if(opts.onlyIfNew&&map.has(k)||opts.onlyIfMatch&&map.get(k)?.etag!==opts.onlyIfMatch)return {modified:false}
      map.set(k,{data,etag:String(++rev)})
      return {modified:true}
    }
  }
}

// Valid empty ZIP used only by the in-memory download tests.
export const mockArchive=Buffer.concat([Buffer.from([80,75,5,6]),Buffer.alloc(18)]).toString('base64')
