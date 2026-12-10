module gates (
    input  wire a,
    input  wire b,
    output wire y_and,
    output wire y_or,
    output wire y_xor,
    output wire y_nand
);

assign y_and  = a & b;
assign y_or   = a | b;
assign y_xor  = a ^ b;
assign y_nand = ~(a & b);

endmodule
