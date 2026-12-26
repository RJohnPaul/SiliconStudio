`timescale 1ns/1ps

module johnson_counter_tb;

reg clk;
reg rst;
wire [3:0] q;

// Instantiate the DUT
johnson_counter uut (
    .clk(clk),
    .rst(rst),
    .q(q)
);

// Generate clock with 10 ns period
always #5 clk = ~clk;

initial begin
    $dumpfile("johnson_counter.vcd");
    $dumpvars(0, johnson_counter_tb);

    clk = 0;
    rst = 1;

    // Hold reset for 10 ns
    #10;
    rst = 0;

    // Observe 10 clock cycles
    repeat (10) begin
        @(posedge clk);
        #1;
        $display("Time=%0t | Reset=%b | Q=%b",
                 $time, rst, q);
    end

    $finish;
end

endmodule
