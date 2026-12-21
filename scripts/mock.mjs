export function mockDB(pageSize=100){
  const map=new Map()
  let rev=0
  return {
    list({prefix='',paginate=false}={}){
      const all=[...map.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))
      if(!paginate)return Promise.resolve({blobs:all,directories:[]})
      return (async function*(){
        for(let i=0;i<all.length;i+=pageSize)yield {blobs:all.slice(i,i+pageSize),directories:[]}
      })()
    },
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
