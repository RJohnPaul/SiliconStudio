# Post-synthesis STA: the synthesized netlist with the platform liberty and the SDC, ideal clocks
# and no wire parasitics (nothing is placed yet). Writes report_dir/timing_paths.json,
# sta.metrics.json and sta.rpt so the cockpit's Timing tab has numbers before place and route.
#   SILICON_CONFIG=<config.tcl> openroad -no_init -no_splash -exit sta_synth.tcl
source [file join [file dirname [info script]] common.tcl]

run_stage sta {
  load_design
  # As in finish.tcl: without the JSON the Timing tab has no paths, but the metrics below still count.
  if {[catch {write_timing_json timing_paths.json} err]} {
    puts "\[WARNING FLOW\] timing_paths.json skipped: $err"
  }
  report sta.rpt [lrange [timing_reports] 0 5]
  write_metrics [concat [timing_metrics] [list fmax_mhz [fmax_mhz]]]
}
