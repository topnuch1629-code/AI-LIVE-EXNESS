// Publish just the pinned, self-contained browser module with its MIT notice.
import {readFile,writeFile} from 'node:fs/promises'
const root=new URL('../node_modules/gotrue-js/',import.meta.url)
const read=name=>readFile(new URL(name,root),'utf8')
const source='/*\n'+await read('LICENSE')+'\n*/\n'+await read('lib/index.js')
await writeFile(new URL('../public/js/gotrue.mjs',import.meta.url),source)
