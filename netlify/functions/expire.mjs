import {purge,getDB} from './partner.mjs'
export default async function expire(){await purge(getDB(),Date.now())}
export const config={schedule:'19 3 * * *'}
