module dff (
    input  wire clk,
    input  wire rst,
    input  wire d,
    output reg  q
);

always @(posedge clk or posedge rst) begin
    // TODO: reset to 0, otherwise capture d
end

endmodule
