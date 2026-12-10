`timescale 1ns/1ps
module seq_detect_tb;
reg clk, rst, x;
wire y;
seq_detect uut (.clk(clk), .rst(rst), .x(x), .y(y));
always #5 clk = ~clk;
reg [15:0] stream = 16'b1011010110010101;
integer i;
initial begin
    clk = 0; rst = 1; x = 0;
    #12 rst = 0;
    for (i = 15; i >= 0; i = i - 1) begin
        @(negedge clk) x = stream[i];
        @(posedge clk) #1 $display("x=%b y=%b", x, y);
    end
    $finish;
end
endmodule
