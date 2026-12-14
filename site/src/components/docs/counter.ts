export const widths = [3, 4, 6, 8];
export const clocks = [50, 100, 200, 250];

// State immediately after reset, followed by one complete Johnson sequence.
export function trace(bits: number, fault: boolean) {
  const mask = (1 << bits) - 1;
  let value = 0;
  return Array.from({ length: 2 * bits + 1 }, () => {
    const state = value.toString(2).padStart(bits, '0');
    const msb = value >> (bits - 1);
    value = ((value << 1) & mask) | (fault ? msb : 1 - msb);
    return state;
  });
}

export function project(bits: number, mhz: number, fault: boolean) {
  const period = 1000 / mhz;
  const top = 'johnson_counter';
  const config = {
    name: top,
    top,
    sources: ['rtl'],
    testbench: { sources: ['tb'], top: top + '_tb', timeoutSeconds: 60 },
    constraints: ['constraints/clock.sdc'],
    physical: { platform: 'nangate45', utilization: 30, coreMargin: 2 },
  };
  const rtl = `module johnson_counter (
    input wire clk, rst,
    output reg [${bits - 1}:0] q
);
    always @(posedge clk or posedge rst) begin
        if (rst) q <= ${bits}'b0;
        else q <= {q[${bits - 2}:0], ${fault ? '' : '~'}q[${bits - 1}]};
    end
endmodule
`;
  // A reference table independent of the shift logic. First fill from the right, then shift zeros in.
  const vectors = Array.from({ length: 2 * bits }, (_, i) => {
    const n = i + 1;
    const expected =
      n <= bits ? '1'.repeat(n).padStart(bits, '0') : '0'.repeat(n - bits).padStart(bits, '1');
    return `        check(${bits}'b${expected});`;
  });
  const tb = `\`timescale 1ns/1ps
module johnson_counter_tb;
    reg clk = 0, rst = 1;
    wire [${bits - 1}:0] q;
    integer cycle = 0;
    johnson_counter dut (.clk(clk), .rst(rst), .q(q));
    always #${period / 2} clk = ~clk;

    task check;
        input [${bits - 1}:0] expected;
        begin
            @(posedge clk);
            #0.001;
            cycle = cycle + 1;
            $display("cycle %0d q=%b", cycle, q);
            if (q !== expected)
                $fatal(1, "FAIL cycle %0d expected %b got %b", cycle, expected, q);
        end
    endtask

    initial begin
        $dumpfile("johnson_counter.vcd");
        $dumpvars(0, johnson_counter_tb);
        @(negedge clk);
        if (q !== ${bits}'b0) $fatal(1, "FAIL reset");
        rst = 0;
${vectors.join('\n')}
        $display("PASS");
        $finish;
    end
endmodule
`;
  return {
    'rtl/johnson_counter.v': rtl,
    'tb/johnson_counter_tb.v': tb,
    'constraints/clock.sdc': `create_clock -name clk -period ${period} [get_ports clk]
set_input_delay ${period / 5} -clock clk [get_ports rst]
set_output_delay ${period / 5} -clock clk [get_ports q]
`,
    'silicon.json': JSON.stringify(config, null, 2) + '\n',
  };
}
