`timescale 1ns/1ps
module half_adder_tb;
reg a, b;
wire sum, carry;
half_adder uut (.a(a), .b(b), .sum(sum), .carry(carry));
integer i;
initial begin
    for (i = 0; i < 4; i = i + 1) begin
        {a, b} = i[1:0];
        #1 $display("%b + %b = carry %b, sum %b", a, b, carry, sum);
    end
    $finish;
end
endmodule
