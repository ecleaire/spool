import {PGlite} from '../../online/node_modules/@electric-sql/pglite/dist/index.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const db=new PGlite();
try{
 await db.exec(`create role anon;create role authenticated;
 create function public.get_shared_filaments(uuid) returns jsonb language sql as $$select '[{"id":"stock"}]'::jsonb$$;
 create function public.get_shared_bookings(uuid) returns jsonb language sql as $$select '[{"id":"job"}]'::jsonb$$;`);
 await db.exec(readFileSync(new URL('../../supabase/shared-delta.sql',import.meta.url),'utf8'));
 const read=async known=>{
   const payload=(await db.query("select public.get_shared_delta(null,$1::text[]) as payload",[known])).rows[0].payload;
   assert.equal(payload.version,1);
   return payload.rows;
 };
 const rows=await read([]);
 assert.deepEqual(rows.map(r=>r[2].id),['stock','job']);
 const known=rows.map(r=>r[1]);
 assert.deepEqual(await read(known),rows.map(r=>r.slice(0,2)));
 await db.exec(`create or replace function public.get_shared_bookings(uuid) returns jsonb language sql as $$select '[{"id":"job","updated":true}]'::jsonb$$;`);
 const changed=await read(known);
 assert.equal(changed[0].length,2);
 assert.equal(changed[1][2].updated,true);
 await db.exec("create or replace function public.get_shared_filaments(uuid) returns jsonb language sql as $$select '[]'::jsonb$$;");
 const removed=await read(known);
 assert.equal(removed.length,1);
 assert.equal(removed[0][0],2);
 await db.exec('set role anon');
 await assert.rejects(read([]),/permission denied/);
 console.log('PASS shared delta, changes and anonymous isolation');
}finally{await db.close()}
