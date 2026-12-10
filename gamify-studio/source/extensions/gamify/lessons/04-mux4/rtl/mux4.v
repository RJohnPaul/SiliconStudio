module mux4 (
    input  wire [3:0] d,
    input  wire [1:0] sel,
    output reg        y
);

always @(*) begin
    // TODO: choose d[0..3] with sel
    y = 1'b0;
end

endmodule
