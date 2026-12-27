import {setTimeout as wait} from 'node:timers/promises'
import {readFileSync,existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {parseEnv} from 'node:util'

const hosts={'3.1':'api.amazon.com','3.2':'api.amazon.co.uk','3.3':'api.amazon.co.jp'}
const file=join(homedir(),'.maskman','amazon.env')
const local=!process.env.MASKMAN_TEST_DB&&!process.env.MASKMAN_DATABASE_URL&&!process.env.MASKMAN_PG_DIR&&existsSync(file)?parseEnv(readFileSync(file,'utf8')):{}
const config=k=>process.env[k]??local[k]
const failure=message=>Object.assign(new Error(message),{public:true})
export function creators({clientId,secret,version='3.2',request=globalThis.fetch,interval=1050}){
 const ready=Boolean(clientId&&secret&&Object.hasOwn(hosts,version))
 let token,until=0,next=0,tail=Promise.resolve()
 async function post(url,payload,headers={}){
  try{
   const res=await request(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(payload)})
   if(!res.ok){
    if(res.status===401)until=0
    throw failure(res.status===429?'Amazon rate limit reached. Try again later.':
     [401,403].includes(res.status)?'Amazon denied access. Check credentials and India API approval.':'Amazon request failed ('+res.status+'). Check API settings.')
   }
   return await res.json()
  }catch(err){if(err.public)throw err;throw failure('Amazon Creators API unavailable. Retry later.')}
 }
 async function lookup(ids,partnerTag){
  const found=new Map()
  for(let i=0;i<ids.length;i+=10){
   const itemIds=ids.slice(i,i+10)
   if(next>Date.now())await wait(next-Date.now())
   if(Date.now()>=until){
    const auth=await post('https://'+hosts[version]+'/auth/o2/token',{grant_type:'client_credentials',client_id:clientId,client_secret:secret,scope:'creatorsapi::default'})
    if(!auth?.access_token)throw failure('Amazon did not issue an access token.')
    token=auth.access_token
    until=Date.now()+Math.max(0,Number(auth.expires_in||0)-90)*1000
   }
   next=Date.now()+interval
   const marketplace='www.amazon.in'
   const data=await post('https://creatorsapi.amazon/catalog/v1/getItems',
    {itemIds,itemIdType:'ASIN',marketplace,partnerTag,resources:['itemInfo.title']},
    {Authorization:'Bearer '+token,'x-marketplace':marketplace})
   for(const item of data?.itemsResult?.items||[]){
    if(itemIds.includes(item.asin)&&typeof item.detailPageURL==='string')found.set(item.asin,item.detailPageURL)
   }
  }
  return found
 }
 return {ready,resolve(ids,tag){
  if(!ready)throw failure('Amazon Creators API credentials required. See Settings.')
  const result=tail.then(()=>lookup([...new Set(ids)],tag))
  tail=result.catch(()=>{})
  return result
 }}
}
export const amazon=creators({clientId:config('AMAZON_CLIENT_ID'),secret:config('AMAZON_CLIENT_SECRET'),version:config('AMAZON_CREDENTIAL_VERSION')})
