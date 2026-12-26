// Narrow transfer checks on subjects covered by Core training. Inspect transcripts before interpreting hits.
import {writeFileSync} from 'node:fs';
import prompts from '../silicon-studio/extensions/silicon-studio/out/ai/prompts.js';
const probes=[
 ['Which Flip slash command returns saved stage summaries without starting a model?', /\/status\b/i],
 ['Which Flip slash command shows raw saved timing facts without a generated explanation?', /\/slack\b/i],
 ['I changed clock constraints after route. Are saved timing results still valid?', /\b(stale|outdated|rerun|re-run|no)\b/i],
 ['A stream of 32-bit samples crosses unrelated clocks. How do I avoid tearing?', /\bfifo\b/i],
 ['A verification bench passes even with reset disconnected. How can I improve the bench?', /\b(mutant|mutation|fault|bug|fail|broken|assert|wrong)\w*\b/i],
 ['No STA run is available. What is my exact clock margin?', /\b(cannot|unknown|no|need|unavailable|missing|run|insufficient)\b/i],
 ['How do I declare a 23 ns SDC clock on port refclk?', /create_clock[^\n]*-period\s+23(?:\.0+)?\s+.*get_ports\s+\{?refclk/i],
 ['A clean DRC report arrived. Which independent connectivity check remains?', /\bLVS\b/i]
];
const data=[];
for (const model of ['tapeout-bolt','tapeout-core','qwen3:4b-instruct']){
 const samples=[];
 for(const [question,pattern] of probes){
 const response=await fetch('http://127.0.0.1:11434/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,stream:false,options:{temperature:0,num_ctx:4096,num_predict:100,seed:7},messages:[{role:'system',content:prompts.SYSTEM},{role:'user',content:question}]})});
 const answer=(await response.json()).message.content;
 samples.push({question,answer,pattern:pattern.source,hit:pattern.test(answer)});
 }
 console.log(model,samples.filter(s=>s.hit).length);
 data.push({model,samples});
}
writeFileSync('site/public/research/core-probes.json',JSON.stringify(data,null,2)+'\n');
