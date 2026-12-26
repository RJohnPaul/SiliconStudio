`timescale 1ns/1ps
module counter_tb;
reg clk, rst, en;
wire [3:0] q;
counter uut (.clk(clk), .rst(rst), .en(en), .q(q));
always #5 clk = ~clk;
integer i;
initial begin
    clk = 0; rst = 1; en = 0;
    #12 rst = 0; en = 1;
    for (i = 0; i < 18; i = i + 1) begin
        if (i == 6) en = 0;
        if (i == 9) en = 1;
        @(posedge clk) #1 $display("cycle %0d en=%b q=%0d", i, en, q);
    end
    $finish;
end
endmodule
