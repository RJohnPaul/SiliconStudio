import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const { createDesign } = createRequire(import.meta.url)(
  "../silicon-studio/extensions/silicon-studio/out/designs.js",
);
const dir = mkdtempSync(join(tmpdir(), "Studio labs "));
const files = [];
function lab(name, signals, body) {
  const project = join(dir, name);
  createDesign(project, name, name, 4, 10, "nangate45");
  const rtl = name + ".v",
    bench = name + "_lab.sv";
  execFileSync("cp", [join(project, "rtl", rtl), join(dir, rtl)]);
  writeFileSync(
    join(dir, bench),
    `\`timescale 1ns/1ps
module lab;
  reg clk=0, rst=1;
  always #5 clk=~clk;
  integer i,j,k;
  ${signals}
  ${name} dut(.*);
  initial begin
    repeat(2) @(negedge clk);
    rst=0;
    ${body}
    $display("PASS ${name}");
    $finish;
  end
endmodule
`,
  );
  files.push(rtl, bench);
}
lab(
  "alu",
  "reg [3:0] a,b; reg [1:0] op; wire [3:0] result; wire carry; integer refval,flags;",
  `for(k=0;k<4;k=k+1) begin
      flags=0;
      for(i=0;i<16;i=i+1) for(j=0;j<16;j=j+1) begin
        a=i; b=j; op=k;
        case(k)
          0: refval=i+j;
          1: refval=i-j;
          2: refval=i^j;
          3: refval=i<j;
        endcase
        @(negedge clk);
        if(result!==refval[3:0] || carry!==(refval<0 || refval>15)) $fatal(1,"op=%d a=%d b=%d",k,i,j);
        flags=flags+carry;
      end
      $display("op=%0d flags=%0d / 256",k,flags);
    end`,
);
lab(
  "arbiter",
  "reg [3:0] request; wire [3:0] grant; integer wins[0:3]; integer winner;",
  `for(j=0;j<4;j=j+1) wins[j]=0;
    for(i=0;i<16;i=i+1) begin
      request=i; winner=-1;
      for(j=3;j>=0;j=j-1) if(request[j]) winner=j;
      @(negedge clk);
      if(grant!==(winner<0 ? 0 : (1<<winner))) $fatal(1,"request=%d",i);
      if(winner>=0) wins[winner]=wins[winner]+1;
    end
    for(j=0;j<4;j=j+1) $display("lane=%0d wins=%0d",j,wins[j]);`,
);
lab(
  "fifo",
  "reg push=0,pop=0; reg [3:0] din; wire [3:0] dout; wire full,empty; integer expected;",
  `for(i=0;i<=4;i=i+1) for(j=0;j<4;j=j+1) begin
      rst=1; @(negedge clk); rst=0; pop=0; push=1;
      for(k=0;k<i;k=k+1) begin din=k+1; @(negedge clk); end
      {push,pop}=j; din=9;
      expected=i+(push && i<4)-(pop && i>0);
      @(negedge clk);
      if(full!==(expected==4) || empty!==(expected==0)) $fatal(1,"flags");
      $display("before=%0d push=%b pop=%b after=%0d",i,push,pop,expected);
      push=0; pop=1;
      for(k=0;k<expected;k=k+1) begin
        if(empty!==0 || dout!==((k+j[0]<i)?k+j[0]+1:9)) $fatal(1,"order");
        @(negedge clk);
      end
      if(empty!==1) $fatal(1,"length");
    end`,
);
lab(
  "serializer",
  "reg load=0; reg [3:0] din; wire busy,bit_out; integer ones;",
  `ones=0;
    for(i=0;i<16;i=i+1) begin
      din=i; load=1;
      for(j=0;j<4;j=j+1) begin
        @(negedge clk);
        if(busy!==1 || bit_out!==i[j]) $fatal(1,"word=%d bit=%d",i,j);
        ones=ones+bit_out;
        din=~i;
      end
      @(negedge clk);
      if(busy!==0) $fatal(1,"unexpected reload");
    end
    $display("ones=%0d / 64",ones);`,
);
const script = `#!/bin/sh
set -eu
for design in alu arbiter fifo serializer; do
  iverilog -g2012 -s lab -o "$design.vvp" "$design.v" "${"${design}"}_lab.sv"
  vvp "$design.vvp"
done
`;
writeFileSync(join(dir, "run.sh"), script);
const log = execFileSync("sh", ["run.sh"], { cwd: dir, encoding: "utf8" });
console.log(log);
writeFileSync(join(dir, "results.txt"), log);
writeFileSync(
  join(dir, "README.txt"),
  "Four independent four-bit experiments from Silicon Studio 1.141.6. Extract all files and run sh run.sh with Icarus Verilog and VVP on PATH (macOS or WSL). Compare with results.txt. Each bench defines lab, so compile only one pair at a time.\n",
);
execFileSync(
  "zip",
  [
    "-q",
    join(dir, "rtl-labs.zip"),
    ...files,
    "run.sh",
    "results.txt",
    "README.txt",
  ],
  { cwd: dir },
);
execFileSync("cp", [
  join(dir, "rtl-labs.zip"),
  "site/public/research/rtl-labs.zip",
]);
rmSync(dir, { recursive: true, force: true });
