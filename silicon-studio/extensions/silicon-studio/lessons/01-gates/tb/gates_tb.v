`timescale 1ns/1ps
module gates_tb;
reg a, b;
wire y_and, y_or, y_xor, y_nand;
gates uut (.a(a), .b(b), .y_and(y_and), .y_or(y_or), .y_xor(y_xor), .y_nand(y_nand));
integer i;
initial begin
    for (i = 0; i < 4; i = i + 1) begin
        {a, b} = i[1:0];
        #1 $display("a=%b b=%b | and=%b or=%b xor=%b nand=%b", a, b, y_and, y_or, y_xor, y_nand);
    end
    $finish;
end
endmodule
