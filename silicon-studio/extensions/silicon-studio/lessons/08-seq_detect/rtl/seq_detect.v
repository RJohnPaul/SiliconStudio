module seq_detect (
    input  wire clk,
    input  wire rst,
    input  wire x,
    output reg  y
);

localparam S0 = 2'd0, S1 = 2'd1, S2 = 2'd2;
reg [1:0] state;

always @(posedge clk or posedge rst) begin
    if (rst) begin
        state <= S0;
        y <= 1'b0;
    end else begin
        y <= 1'b0;
        // TODO: next state (and y) for each state
        state <= S0;
    end
end

endmodule
