import {startLanguage,registerTranslations} from './language.mjs?v=2.15.0'
import {normalizeSource} from './core.mjs?v=2.3.0'
import {i18nDict} from './i18n-dict.mjs?v=2.15.0'

registerTranslations(i18nDict)

const sourceKey='arena.source'
const rawSource=new URLSearchParams(location.search).get('utm_source')
if(rawSource!==null){
  try{sessionStorage.setItem(sourceKey,normalizeSource(rawSource))}catch{}
}
for(const el of document.querySelectorAll('[data-cta="guide"]')){
  el.addEventListener('click',()=>{
    try{
      if(!sessionStorage.getItem(sourceKey))sessionStorage.setItem(sourceKey,'guide')
    }catch{}
  })
}

startLanguage(()=>{})
