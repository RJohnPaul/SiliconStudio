# Finish / signoff-style reports: 6_route.odb -> 6_final.{odb,def,v,sdc,spef}.
# OpenRCX extraction, then STA on the extracted parasitics: setup/hold, power
# (vectorless, and from simulation activity when ::cfg(vcd) is set), area, and a
# PDNSim IR-drop / EM analysis (::cfg(ir_drop), default on). Adapted from ORFS
# final_report.tcl and report_metrics.tcl (BSD-3-Clause).
source [file join [file dirname [info script]] common.tcl]

# Fill, tap, endcap and diode cells: layout only, left out of the netlist.
proc physical_only_masters {} {
  set names {}
  foreach lib [[ord::get_db] getLibs] {
    foreach master [$lib getMasters] {
      if {[regexp {^(CORE_SPACER|CORE_WELLTAP|CORE_ANTENNACELL|ENDCAP)} [$master getType]]
          || [get_lib_cells -quiet */[$master getName]] eq ""} {
        lappend names [$master getName]
      }
    }
  }
  return $names
}

# Highest clock frequency every constrained clock still meets, in MHz.
proc fmax_mhz {} {
  set fmax ""
  foreach clk [all_clocks] {
    set period [sta::find_clk_min_period $clk 1]
    if {$period <= 0} { continue }
    set f [expr {1e-6 / $period}]
    if {$fmax eq "" || $f < $fmax} { set fmax $f }
  }
  return $fmax
}

proc null_metrics {keys} {
  set pairs {}
  foreach key $keys { lappend pairs $key "" }
  return $pairs
}

# Power from the simulation activity in ::cfg(vcd), read at ::cfg(vcd_scope) (the
# design's instance path in the testbench, e.g. tb/uut; '.' works as '/'), with
# report_power in finish_power_vcd.rpt. After P&R only ports and nets that kept
# their RTL name match; read_vcd propagates their activity to the fanout.
# Nulls when there is no VCD, it cannot be read, or none of its signals match.
proc vcd_power_metrics {} {
  set keys {power_vcd_total_mw power_vcd_internal_mw power_vcd_switching_mw power_vcd_leakage_mw vcd_annotated_pins vcd_annotated_pct}
  set vcd [knob vcd]
  if {$vcd eq ""} { return [null_metrics $keys] }
  set cmd [list read_vcd $vcd]
  if {[knob vcd_scope] ne ""} { set cmd [list read_vcd -scope [string map {. /} $::cfg(vcd_scope)] $vcd] }
  if {[catch {{*}$cmd} err]} {
    puts "\[WARNING FLOW\] simulation-activity power skipped: $err"
    return [null_metrics $keys]
  }
  # One "<origin> <pin count>" line per origin: vcd, unannotated, ...
  tee -quiet -variable annotation report_activity_annotation
  set pins 0
  set all 0
  foreach {- origin count} [regexp -all -inline -line {^\s*(\S+)\s+(\d+)\s*$} $annotation] {
    if {$origin eq "vcd"} { set pins $count }
    incr all $count
  }
  if {$pins == 0} {
    puts "\[WARNING FLOW\] simulation-activity power skipped: no signal of $vcd matches the design (scope '[knob vcd_scope]')"
    return [null_metrics $keys]
  }
  report finish_power_vcd.rpt {{report_activity_annotation -report_annotated} {report_power -digits 4}}
  lassign [sta::design_power [sta::cmd_scene]] internal switching leakage total
  list power_vcd_total_mw [expr {$total * 1e3}] power_vcd_internal_mw [expr {$internal * 1e3}] \
    power_vcd_switching_mw [expr {$switching * 1e3}] power_vcd_leakage_mw [expr {$leakage * 1e3}] \
    vcd_annotated_pins $pins vcd_annotated_pct [expr {100.0 * $pins / $all}]
}

# ::plat(supply_voltage), else the liberty default operating conditions' voltage;
# "" leaves PDNSim its own default.
proc supply_voltage {} {
  if {[info exists ::plat(supply_voltage)]} { return $::plat(supply_voltage) }
  foreach lib [get_libs *] {
    if {![catch {[$lib default_operating_conditions] voltage} v]} { return [format %.4g $v] }
  }
  return ""
}

# One analyze_power_grid run, appended to finish_ir_drop.rpt: a dict of supply (V),
# avg and worst IR drop (mV) and em, the largest grid current (uA); "" when missing.
proc pdnsim {net args} {
  set cmd [list analyze_power_grid -net $net {*}$args]
  if {[catch {tee -variable log $cmd} err]} {
    puts "\[WARNING FLOW\] IR drop of $net skipped: $err"
    set log "skipped: $err"
  }
  set f [open [file join $::cfg(report_dir) finish_ir_drop.rpt] a]
  puts $f "\n==========================================================================\n$cmd\n--------------------------------------------------------------------------\n$log"
  close $f
  set result {}
  foreach {key label scale} {supply {Supply voltage} 1 avg {Average IR drop} 1e3 worst {Worstcase IR drop} 1e3 em {Maximum current} 1e6} {
    set ok [expr {[regexp "$label\\s*:\\s*(\\S+)" $log -> x] && [string is double -strict $x]}]
    dict set result $key [expr {$ok ? $x * $scale : ""}]
  }
  return $result
}

# Static IR drop of the power and ground nets with the activity in effect (the
# VCD's when one was read), plus PDNSim's electromigration current summary.
proc ir_drop_metrics {} {
  set keys {supply_voltage_v ir_drop_vdd_worst_mv ir_drop_vdd_avg_mv ir_drop_vdd_worst_pct ir_drop_vss_worst_mv ir_drop_vss_avg_mv em_vdd_max_current_ua}
  if {![knob ir_drop 1]} { return [null_metrics $keys] }
  file delete [file join $::cfg(report_dir) finish_ir_drop.rpt]
  set v [supply_voltage]
  if {$v ne ""} { set_pdnsim_net_voltage -net $::plat(power_net) -voltage $v }
  set_pdnsim_net_voltage -net $::plat(ground_net) -voltage 0
  set p [pdnsim $::plat(power_net) -enable_em]
  set g [pdnsim $::plat(ground_net)]
  # Power-net IR-drop map on its lowest grid layer (the cell rails), 32 x 32 tiles, only tiles with
  # grid nodes: x0,y0,x1,y1,value (uV). save_image -web has no heat-map option, so this CSV is the picture.
  if {[catch {
    set block [ord::get_db_block]
    set levels {}
    foreach swire [[$block findNet $::plat(power_net)] getSWires] {
      foreach wire [$swire getWires] {
        if {![$wire isVia]} { lappend levels [list [[$wire getTechLayer] getRoutingLevel] [[$wire getTechLayer] getName]] }
      }
    }
    set die [$block getDieArea]
    set tile [expr {max([um [$die dx]], [um [$die dy]]) / 32.0}]
    set layer [lindex [lsort -integer -index 0 $levels] 0 1]
    foreach {key value} [list Net $::plat(power_net) Layer $layer GridX $tile GridY $tile] { gui::set_heatmap IRDrop $key $value }
    gui::dump_heatmap IRDrop [file join $::cfg(report_dir) finish_ir_drop_map.csv]
  } err]} {
    puts "\[WARNING FLOW\] IR-drop map skipped: $err"
  }
  if {$v eq ""} { set v [dict get $p supply] }
  set worst [dict get $p worst]
  list supply_voltage_v $v ir_drop_vdd_worst_mv $worst ir_drop_vdd_avg_mv [dict get $p avg] \
    ir_drop_vdd_worst_pct [expr {$worst ne "" && $v ne "" && $v > 0 ? $worst / ($v * 10.0) : ""}] \
    ir_drop_vss_worst_mv [dict get $g worst] ir_drop_vss_avg_mv [dict get $g avg] \
    em_vdd_max_current_ua [dict get $p em]
}

run_stage finish {
  load_design 6_route.odb
  propagate_clocks
  set out $::cfg(out_dir)

  write_db $out/6_final.odb
  write_def $out/6_final.def
  write_verilog -remove_cells [physical_only_masters] $out/6_final.v
  write_sdc -no_timestamp $out/6_final.sdc

  define_process_corner -ext_model_index 0 X
  set_extraction_rules_file $::plat(rcx_rules)
  extract_parasitics
  # write_spef takes the raw $args list as its file name, so a path with a space breaks: write from out_dir.
  set cwd [pwd]
  cd $out
  try { write_spef 6_final.spef } finally { cd $cwd }
  read_spef $out/6_final.spef

  # Vectorless power (default input activity): internal, switching, leakage, total in W.
  # These reports come before read_vcd replaces the activities.
  lassign [sta::design_power [sta::cmd_scene]] internal switching leakage total
  set metrics [concat [area_metrics] [timing_metrics] [list \
    clock_skew_setup_ns [sta::worst_clock_skew -setup] fmax_mhz [fmax_mhz] \
    power_total_mw [expr {$total * 1e3}] power_internal_mw [expr {$internal * 1e3}] \
    power_switching_mw [expr {$switching * 1e3}] power_leakage_mw [expr {$leakage * 1e3}] \
    max_slew_violations [sta::max_slew_violation_count] \
    max_cap_violations [sta::max_capacitance_violation_count] \
    max_fanout_violations [sta::max_fanout_violation_count]]]
  report finish.rpt [concat [timing_reports] {
    {report_clock_skew -digits 3}
    {report_clock_min_period -include_port_paths}
    {report_power -digits 4}
    report_design_area
    report_cell_usage
  }]
  if {[catch {web_save_report [file join $::cfg(report_dir) 6_final_timing.html]} err]} {
    puts "\[WARNING FLOW\] HTML timing report skipped: $err"
  }
  # Signoff analyses never fail the stage; their metrics are null when they cannot run.
  foreach analysis {vcd_power_metrics ir_drop_metrics} {
    if {[catch {lappend metrics {*}[$analysis]} err]} { puts "\[WARNING FLOW\] $analysis skipped: $err" }
  }
  write_metrics $metrics
  save_images {finish {} finish_placement {{routing false} {special_nets false}}}
}
