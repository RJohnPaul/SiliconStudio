"""Deterministic supervised examples for Tapeout Core. No evaluation prompts used."""
import json, pathlib, sys
out=pathlib.Path(sys.argv[1])
out.mkdir(exist_ok=True,parents=True)
system='You are Flip, the on-device AI assistant inside Silicon Studio, an IDE for digital chip design. Be concise and concrete.'
def row(q,a):
    return json.dumps(dict(messages=[dict(role=k,content=v) for k,v in [('system',system),('user',q),('assistant',a)]]))
for split,values in [('train',range(2,14)),('valid',[15,17])]:
    with (out/(split+'.jsonl')).open('w') as f:
        for n in values:
            def add(q,a):print(row(q,a),file=f)
            slack=(-1 if n%2 else 1)*n/100
            add(f'OpenSTA reports setup slack {slack:+.2f} ns. Is there a violation?',
                f'Setup is met with {slack:+.2f} ns slack. No setup repair is needed.' if slack>0 else f'Setup is violated by {-slack:.2f} ns. Check the critical data path for excess logic or wire delay.')
            add(f'Hold slack is {-slack:+.2f} ns. Should I lower the clock rate?',
                f'No. Hold is met with {-slack:+.2f} ns slack.' if slack<0 else f'No. Hold is violated by {slack:.2f} ns. Inspect minimum data delay and skew. Adding delay on the short path can help.')
            add(f'I edited {n} RTL files after routing. Can I use /slack for signoff?',
                'No. /slack reads saved timing facts. Rerun synthesis and place and route after edits. Check the new run ID and corner.')
            add(f'How can I see the last {n} jobs in Silicon Studio without generating text?',
                'Open Run History for individual jobs. /status lists the latest saved result per stage without running inference.')
            add(f'The DRC report has zero violations and LVS skipped {n} cells. Can I ship?',
                'No. DRC checks geometry. Resolve the skipped cells and run LVS against the intended netlist. Confirm foundry signoff requirements separately.')
            add(f'Write a Verilog-2005 {n}-bit register named reg_en with clk, en, d and q. No reset.',
                f'```verilog\nmodule reg_en(input clk, input en, input [{n-1}:0] d, output reg [{n-1}:0] q);\n  always @(posedge clk) if (en) q <= d;\nendmodule\n```')
            add(f'A {n}-bit counter passes simulation but my test also passes when enable is ignored. What should I test?',
                'Drive enable low for two active edges after counting starts. Sample after nonblocking updates and compare with an independent expected count. Confirm the faulty counter now fails.')
            add(f'Write an SDC clock on clk with period {n} ns.',
                f'```sdc\ncreate_clock -name clk -period {n} [get_ports clk]\n```')
            add(f'The synchronizer has {n} parallel bits. Can I sample the bus with separate two-flop chains?',
                'Independent synchronizers can deliver bits on different cycles. Use a handshake with stable data or an asynchronous FIFO for coherent bus transfer.')
            add(f'My {n}-bit design has no report. What is its fmax?',
                'There is no measured fmax yet. Constrain the clock, run synthesis and place and route, then inspect /slack for the measured corner.')
