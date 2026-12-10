module johnson_counter (
    input wire clk,
    input wire rst,
    output reg [3:0] q
);

always @(posedge clk or posedge rst) begin
    if (rst)
        q <= 4'b0000;
    else
        q <= {q[2:0], ~q[3]};
end

`ifdef FORMAL
    // Formal properties, proven by "Silicon Studio: Run Formal Verification" (yosys sat, k-induction).
    // Registers start at arbitrary values, as in silicon: the check starts in reset.
    reg past_valid = 1'b0;
    reg [3:0] q_prev;
    reg rst_prev;
    always @(posedge clk) begin
        past_valid <= 1'b1;
        q_prev <= q;
        rst_prev <= rst;
    end
    always @(*) if (!past_valid) assume(rst);

    // Reset clears the counter.
    always @(*) if (rst) assert(q == 4'b0000);

    // After reset the counter only holds one of the 8 Johnson codes.
    always @(*) assert(q == 4'b0000 || q == 4'b0001 || q == 4'b0011 || q == 4'b0111 ||
                       q == 4'b1111 || q == 4'b1110 || q == 4'b1100 || q == 4'b1000);

    // Counting changes exactly one bit per clock.
    wire [3:0] changed = q ^ q_prev;
    always @(*) if (past_valid && !rst && !rst_prev) assert(changed != 4'b0000 && (changed & (changed - 4'b0001)) == 4'b0000);
`endif

endmodule
