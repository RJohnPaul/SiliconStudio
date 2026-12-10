`timescale 1ns/1ps
module dff_tb;
reg clk, rst, d;
wire q;
dff uut (.clk(clk), .rst(rst), .d(d), .q(q));
always #5 clk = ~clk;
reg [7:0] pattern = 8'b10110010;
integer i;
initial begin
    clk = 0; rst = 1; d = 0;
    #12 rst = 0;
    for (i = 7; i >= 0; i = i - 1) begin
        @(negedge clk) d = pattern[i];
        @(posedge clk) #1 $display("t=%0t d=%b q=%b", $time, d, q);
    end
    $finish;
end
endmodule
