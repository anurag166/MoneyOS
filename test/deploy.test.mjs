import test from 'node:test';
import assert from 'node:assert/strict';
import {access,readFile} from 'node:fs/promises';
import {join} from 'node:path';

test('build emits the Vercel app and keeps the private source archive out of static assets',async()=>{
  const root=join(process.cwd(),'dist','public');
  const html=await readFile(join(root,'index.html'),'utf8');
  const config=await readFile(join(root,'config.mjs'),'utf8');
  assert.match(html,/src="\/app\.mjs"/);
  assert.match(config,/export const apiBaseUrl=/);
  await access(join(root,'app.mjs'));
  await access(join(root,'qr.js'));
  await assert.rejects(access(join(root,'source.tar.gz')));
});
