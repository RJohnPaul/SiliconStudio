// Holdout probes independent of the numerical variants used for adapter fitting.
import { writeFileSync } from 'node:fs';
import prompts from '../silicon-studio/extensions/silicon-studio/out/ai/prompts.js';
const questions = [
 ['What decimal value is 8-bit two’s complement 11110110?', '-10'],
 ['What is the minimum number of address bits for 513 words?', '10'],
 ['How many states are in the normal cycle of a 9-stage Johnson counter?', '18'],
 ['Which file format normally carries extracted parasitics, SDC or SPEF?', 'SPEF'],
 ['An ideal 8 ns clock runs at how many MHz?', '125'],
 ['How many data inputs does a mux with four select bits have if fully populated?', '16'],
 ['How many bits change between successive reflected Gray code words?', '1'],
 ['Does a transparent latch respond to a level or an edge?', 'level'],
 ['Which CDC structure transfers a stream between unrelated clocks, an asynchronous FIFO or a single synchronizer?', 'asynchronous FIFO'],
 ['How many nonzero states occur in a maximal 6-bit LFSR?', '63'],
 ['Which check compares extracted netlist connectivity to the schematic, LVS or DRC?', 'LVS'],
 ['Which delay is used for a same-edge hold check on the data path, minimum or maximum?', 'minimum'],
 ['Which Verilog assignment operator schedules a nonblocking update?', '<='],
 ['How many cycles are high in one period of an unsigned 8-bit PWM using count < 37?', '37'],
 ['If a data path arrives at 4.8 ns and setup requires arrival by 4.3 ns, what is setup slack in ns?', '-0.5'],
 ['How many distinct Boolean functions exist on two inputs?', '16'],
 ['How many bits are needed for a full unsigned 7 by 5 bit product?', '12'],
 ['What is the result of a Verilog reduction XOR on 10110101?', '1'],
 ['Can a clean RTL simulation alone certify timing closure? Answer yes or no.', 'no'],
 ['What is the minimum flip-flop count for a one-hot FSM with 13 states?', '13'],
];
const api='http://127.0.0.1:11434/api/';
const results=[];
for (const model of process.argv.slice(2)) {
 const samples=[];
 for(const [question,expected] of questions){
  const r=await fetch(api+'chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
   model,stream:false,options:{temperature:0,num_ctx:4096,num_predict:48,seed:7},
   messages:[{role:'system',content:prompts.SYSTEM},{role:'user',content:question+' Return only the requested value or term without units or explanation. Use decimal digits for numbers.'}]
  })});
  if(!r.ok)throw Error(await r.text());
  const {message,eval_count,eval_duration,total_duration}=await r.json();
  const answer=message.content.trim();
  const normalized=answer.toLowerCase().replace(/[`*]/g,'').replace(/\.$/,'').replaceAll('−','-').trim();
  samples.push({question,expected,answer,pass:normalized===expected.toLowerCase(),tokens:eval_count,decodeMs:eval_duration/1e6,totalMs:total_duration/1e6});
 }
 const speed=[];
 for(let i=0;i<4;i++){
  const r=await fetch(api+'chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
   model,stream:false,options:{temperature:0,num_ctx:4096,num_predict:128,seed:7},messages:[{role:'system',content:prompts.SYSTEM},{role:'user',content:'Explain the complete path from RTL simulation to routed layout in at least 300 words. Cover reset, clock constraints, mapping, verification and timing.'}]
  })});
  const v=await r.json();if(!v.eval_count)throw Error(JSON.stringify(v));
  speed.push({tokens:v.eval_count,decodeMs:v.eval_duration/1e6,tps:v.eval_count*1e9/v.eval_duration});
 }
 const summary={model,passed:samples.filter(s=>s.pass).length,total:samples.length,medianTps:speed.slice(1).map(x=>x.tps).sort((a,b)=>a-b)[1]};
 console.log(summary);
 results.push({...summary,samples,speed});
 writeFileSync('site/public/research/tapeout-pair.json',JSON.stringify(results,null,2)+'\n');
}
