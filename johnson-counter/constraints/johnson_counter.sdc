# 100 MHz clock, as in the testbench (always #5 clk = ~clk).
create_clock -name clk -period 10 [get_ports clk]
set_input_delay 2 -clock clk [get_ports rst]
set_output_delay 2 -clock clk [get_ports q]
