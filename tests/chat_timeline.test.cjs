const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
const source=fs.readFileSync('skynet-mascot-extension/content.js','utf8');
test('form appears at its point in the conversation and new messages follow it',()=>{
 const children=[];const messages={appendChild(node){const i=children.indexOf(node);if(i!==-1)children.splice(i,1);children.push(node)}};
 const form={hidden:true,scrollIntoView(){}};const c=vm.createContext({test:form,messages,applyCapturedData(){},saveEntry(){},savePatch(){},crypto:{randomUUID(){return 'id'}}});
 const start=source.indexOf('  function showAddressForm(');const end=source.indexOf('  function prefillFromMessage(',start);
 vm.runInContext(source.slice(start,end),c);const before={id:'before'},after={id:'after'};messages.appendChild(before);c.showAddressForm();messages.appendChild(after);c.showAddressForm();assert.deepEqual(children,[before,form,after]);
});
test('SMS code request is displayed as a separate timeline element',()=>{
 const children=[];const block={hidden:true,scrollIntoView(){}};const prompt={};const c=vm.createContext({smsBlock:block,messages:{appendChild(x){children.push(x)}},message(){children.push(prompt)},saveEntry(){},crypto:{randomUUID(){return 'sms'}}});
 const start=source.indexOf('  function showSmsPrompt('),end=source.indexOf('  function prefillFromMessage(',start);assert.ok(start>=0);vm.runInContext(source.slice(start,end),c);
 const form={},after={};children.push(form);c.showSmsPrompt();children.push(after);assert.deepEqual(children,[form,prompt,block,after]);assert.equal(block.hidden,false);
});


