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
        case (state)
            S0: state <= x ? S1 : S0;
            S1: state <= x ? S1 : S2;
            S2: begin
                if (x) begin
                    state <= S1;
                    y <= 1'b1;
                end else begin
                    state <= S0;
                end
            end
            default: state <= S0;
        endcase
    end
end

endmodule
