`timescale 1ns/1ps
module mux4_tb;
reg [3:0] d;
reg [1:0] sel;
wire y;
mux4 uut (.d(d), .sel(sel), .y(y));
integer i;
initial begin
    d = 4'b1010;
    for (i = 0; i < 4; i = i + 1) begin
        sel = i[1:0];
        #1 $display("d=%b sel=%0d -> y=%b", d, sel, y);
    end
    d = 4'b0110;
    for (i = 0; i < 4; i = i + 1) begin
        sel = i[1:0];
        #1 $display("d=%b sel=%0d -> y=%b", d, sel, y);
    end
    $finish;
end
endmodule
