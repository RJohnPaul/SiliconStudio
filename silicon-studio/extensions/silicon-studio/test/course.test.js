// Run from the extension after compiling. Exercises the installed EDA tools.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

class EventEmitter {
	constructor() { this.listeners = []; this.event = cb => { this.listeners.push(cb); return { dispose() { } }; }; }
	fire(v) { this.listeners.forEach(f => f(v)); }
	dispose() { }
}
const toolsDir = path.join(__dirname, '..', '..', '..', '..', '.tools');
const settings = {
	'tools.openroadPath': process.env.OPENROAD ?? path.join(toolsDir, 'bin', 'openroad'),
	'tools.klayoutPython': process.env.KLAYOUT_PYTHON ?? path.join(toolsDir, 'pyenv', 'bin', 'python'),
};
const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() { } }) };
const vscodeStub = {
	EventEmitter,
	workspace: { getConfiguration: () => ({ get: (k, d) => k in settings ? settings[k] : d }) },
	env: { appName: 'test', remoteName: undefined },
	version: '0.0.0',
	TreeItem: class { }, TreeItemCollapsibleState: {}, ThemeIcon: class { }, ThemeColor: class { }, MarkdownString: class { },
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
	return request === 'vscode' ? 'vscode-stub' : resolve.call(this, request, ...rest);
};
require.cache['vscode-stub'] = { id: 'vscode-stub', filename: 'vscode-stub', loaded: true, exports: vscodeStub };

const ext = path.join(__dirname, '..');
const { Flows, PNR_DIR, orfsSetup } = require(path.join(ext, 'out', 'flows'));
const { Tools, RunStore } = require(path.join(ext, 'out', 'engine'));
const { loadProject, scaffoldProject } = require(path.join(ext, 'out', 'project'));

const tools = new Tools(ext);
const flows = new Flows({ extensionPath: ext, tools, output: { append() { }, appendLine() { } }, publish() { } });
const test = require('node:test');
const {passedLesson} = require('../out/course');
const {coversFile} = require('../out/ai/context');
const {parseSlash} = require('../out/ai/prompts');
test('Flip keeps surrounding context for partial or clipped selections',()=>{
	assert(coversFile(0,40,40,40));
	assert(!coversFile(0,40,40,39));
	assert(!coversFile(1,40,40,40));
	assert(!coversFile(0,30,40,40));
	for(const name of ['status','slack']) assert.equal(parseSlash('/'+name).name,name);
});
test('Reject partial physical runs and missing evidence',()=>{
	for(const [goal,kind] of [['pnr','pnr'],['sim','sim'],['drc','verify']]) {
		assert(!passedLesson(goal,{kind,status:'passed'}));
	}
});
for (const lesson of require('../lessons/catalog.json')) {
	test(lesson.id,async t=>{
		const root=fs.mkdtempSync(path.join(os.tmpdir(),'Silicon Learn '));
		t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
		const src=path.join(ext,'lessons',lesson.id);
		fs.cpSync(src,root,{recursive:true,filter:p=>path.basename(p)!=='solution'});
		const config=require(path.join(root,'silicon.json'));
		config.id=require('crypto').randomUUID();
		fs.writeFileSync(path.join(root,'silicon.json'),JSON.stringify(config));
		const store=new RunStore(loadProject(root),'test');
		const run=(kind,opts)=>flows.run(store,kind,token,opts);
		let result;
		if(lesson.goal==='sim'){
			assert(!passedLesson('sim',await run('sim')));
			fs.copyFileSync(path.join(src,'solution',path.basename(lesson.rtl)),path.join(root,lesson.rtl));
			result=await run('sim');
		}else{
			result=await run('synth');
			if(lesson.goal==='equiv')result=await run('equiv',{basedOn:result});
			if(['pnr','drc'].includes(lesson.goal))result=await run('pnr',{basedOn:result,pnr:{}});
			if(lesson.goal==='drc')result=await run('verify',{basedOn:result});
		}
		assert(passedLesson(lesson.goal,result),result.summary);
	});
}
