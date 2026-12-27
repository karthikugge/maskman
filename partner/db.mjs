import {readFileSync,mkdirSync,existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:net'
import {once} from 'node:events'
const sql=name=>readFileSync(new URL(name,import.meta.url),'utf8')
export const cloud=Boolean(process.env.MASKMAN_DATABASE_URL)
const folder=join(homedir(),'.maskman')
const embedded=!cloud&&!process.env.MASKMAN_TEST_DB&&(process.env.MASKMAN_PG_DIR||existsSync(join(folder,'postgres.enabled')))
export const database=cloud?'Supabase PostgreSQL':embedded?'Local PostgreSQL':'Local SQLite'
let pool,sqlite,pg,guard
const statements=new Map()
if(cloud){
 const {Pool}=await import('pg')
 pool=new Pool({connectionString:process.env.MASKMAN_DATABASE_URL,max:4,connectionTimeoutMillis:8000})
 await pool.query('BEGIN;'+sql('schema.sql')+sql('supabase.sql')+'COMMIT;')
}else if(embedded){
 if(!process.env.MASKMAN_PG_DIR){
  guard=createServer(socket=>socket.destroy())
  guard.listen(17870,'127.0.0.1')
  await once(guard,'listening')
  guard.unref()
 }
 const {PGlite}=await import('@electric-sql/pglite')
 pg=new PGlite(process.env.MASKMAN_PG_DIR||join(folder,'partners-pg'))
 await pg.exec(sql('schema.sql'))
}else{
 const {DatabaseSync}=await import('node:sqlite')

 mkdirSync(folder,{recursive:true,mode:0o700})
 sqlite=new DatabaseSync(process.env.MASKMAN_TEST_DB||join(folder,'partners.sqlite'))
 sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;'+sql('schema.sql'))
}
export async function query(statement,values=[],db=pool||pg){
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
  if(pg)return pg.transaction(tx=>fn((s,v)=>query(s,v,tx)))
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

export async function closeDB(){await tail;await pg?.close();await pool?.end();sqlite?.close();guard?.close()}
