import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as tick } from 'node:timers/promises';

const html = await readFile(new URL('../extension/popup.html',import.meta.url),'utf8');
class Element {
  constructor(tag, hidden=false) {
    this.tagName=tag;
    this.hidden=hidden;
    this.value='';
    this.attrs={};
    this.children=[];
  }
  setAttribute(k,v) { this.attrs[k]=v; }
  add(el) { this.children.push(el); }
  querySelector(tag) { return this[tag] ??= new Element(tag); }
  replaceChildren(...items) { this.children=items; }
  focus() {}
}

async function fixture(t, {allow=true, ping={ok:true,engine:'google'}, page={isReddit:true,subreddit:'LocalLLaMA'}}={}) {
  const nodes=new Map();
  for (const match of html.matchAll(/<(\w+)\b([^>]*)\bid="([^"]+)"([^>]*)>/g)) {
    nodes.set(match[3],new Element(match[1], /\bhidden\b/.test(match[2]+match[4])));
  }
  const saved={}, calls=[];
  const runtime={
    storage:{local:{get:async()=>saved,set:async patch=>{calls.push('save');Object.assign(saved,patch);}},
      onChanged:{addListener(){}}},
    tabs:{query:async()=>[{id:7}], sendMessage:async(id,msg)=>{
      assert.equal(id,7); assert.equal(msg.type,'getPageContext'); return page;
    }},
    permissions:{request:async({origins})=>{calls.push(origins[0]); return allow;}},
    runtime:{sendMessage:async msg=>{calls.push(msg.type);return ping;}}
  };
  for (const [key,value] of Object.entries({chrome:runtime,document:{getElementById:id=>nodes.get(id),
    createElement:tag=>new Element(tag)},Option:class {constructor(text,value){Object.assign(this,{text,value});}}})) {
    const before=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if(before) Object.defineProperty(globalThis,key,before); else delete globalThis[key];});
  }
  await import(new URL('../extension/popup.js?case='+encodeURIComponent(t.name),import.meta.url));
  await tick();
  return {el:id=>nodes.get(id),saved,calls,submit:{preventDefault(){}}};
}

test('context, independent switches, current subreddit and removable author chips',async t=>{
  const {el,saved,submit}=await fixture(t);
  assert.equal(el('context').textContent,'当前 r/LocalLLaMA');
  await el('english').onclick(); assert.equal(saved.replyLang,'english');
  await el('stripTlOn').onclick(); assert.equal(saved.stripTlOn,false);
  assert.equal(el('blockOn').attrs['aria-pressed'],'true');
  await el('enabled').onclick(); assert.equal(el('readOn').disabled,true);
  await el('enabled').onclick(); assert.equal(el('readOn').disabled,false);
  el('currentSub').onclick(); await tick(); assert.deepEqual(saved.exemptSubs,['localllama']);
  el('add').onclick(); el('entry').value='u/Sama'; await el('addForm').onsubmit(submit);
  assert.deepEqual(saved.exemptAuthors,['sama']);
  await el('entries').children.at(-1).onclick(); assert.deepEqual(saved.exemptAuthors,[]);
});
test('engine drawer, permission rejection leaves stored config intact',async t=>{
  const {el,submit,calls}=await fixture(t,{allow:false,page:{isReddit:false}});
  assert.equal(el('currentSub').disabled,true);
  assert.ok(el('engineForm').hidden); el('drawer').onclick(); assert.ok(el('workspace').hidden);
  el('provider').value='custom'; el('provider').onchange(); el('model').value='llama';
  await el('engineForm').onsubmit(submit);
  assert.deepEqual(calls,['http://localhost:11434/*']);
  assert.match(el('pingStatus').textContent,/未获/);
  el('drawer').onclick(); assert.equal(el('workspace').hidden,false);
});
test('granted custom permission, save then ping; actual engine shown',async t=>{
  const {el,submit,calls,saved}=await fixture(t,{ping:{ok:true,engine:'Ollama'}});
  el('drawer').onclick(); el('provider').value='custom'; el('provider').onchange(); el('model').value='llama';
  await el('engineForm').onsubmit(submit);
  assert.deepEqual(calls,['http://localhost:11434/*','save','ping']);
  assert.equal(saved.customModel,'llama'); assert.match(el('pingStatus').textContent,/Ollama.*ms/);
});
test('empty key clearly reports fallback; failed engine check is visible',async t=>{
  const {el,submit,calls}=await fixture(t,{ping:{ok:false,error:'offline'}});
  el('drawer').onclick(); await el('engineForm').onsubmit(submit);
  assert.deepEqual(calls,['save','ping']);
  assert.match(el('pingStatus').textContent,/Google.*测试失败.*offline/);
});
