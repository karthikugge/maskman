import {readFileSync,mkdirSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
const sql=name=>readFileSync(new URL(name,import.meta.url),'utf8')
export const cloud=Boolean(process.env.MASKMAN_DATABASE_URL)
let pool,sqlite
const statements=new Map()
if(cloud){
 const {Pool}=await import('pg')
 pool=new Pool({connectionString:process.env.MASKMAN_DATABASE_URL,max:4,connectionTimeoutMillis:8000})
 await pool.query('BEGIN;'+sql('schema.sql')+sql('supabase.sql')+'COMMIT;')
}else{
 const {DatabaseSync}=await import('node:sqlite')
 const folder=join(homedir(),'.maskman')
 mkdirSync(folder,{recursive:true,mode:0o700})
 sqlite=new DatabaseSync(process.env.MASKMAN_TEST_DB||join(folder,'partners.sqlite'))
 sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;'+sql('schema.sql'))
}
export async function query(statement,values=[],db=pool){
 if(sqlite){
  if(!statements.has(statement))statements.set(statement,sqlite.prepare(statement))
  return statements.get(statement).all(...values)
 }
 let n=0
 return (await db.query(statement.replace(/\?/g,()=>'$'+(++n)),values)).rows
}
// Serialize local writers; PostgreSQL also uses a transaction lock across workers.
let tail=Promise.resolve()
export function transact(fn){
 const task=tail.then(async()=>{
  const db=pool?await pool.connect():null
  const exec=s=>db?db.query(s):sqlite.exec(s)
  try{
   await exec(db?'BEGIN':'BEGIN IMMEDIATE')
   if(db)await exec('SELECT pg_advisory_xact_lock(884210)')
   const result=await fn((s,v)=>query(s,v,db))
   await exec('COMMIT')
   return result
  }catch(e){await exec('ROLLBACK');throw e}finally{db?.release()}
 })
 tail=task.catch(()=>{})
 return task
}
