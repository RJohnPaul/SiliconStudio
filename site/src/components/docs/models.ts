export const models = [
  {
    slug: '',
    title: 'Inside a chip',
    name: 'Floorplan',
    action: 'Lift blocks',
    intro:
      'Rotate the die and tap a numbered part to see how logic, memory and connections fit together.',
    parts: [
      {
        name: 'Logic cells',
        color: '#47e3bc',
        body: 'The small tiles represent standard cells. Synthesis maps operations to gates and registers, then placement arranges those cells in rows.',
      },
      {
        name: 'SRAM banks',
        color: '#a99aff',
        body: 'These dense arrays represent memory macros. Their size and pin locations limit where other cells and wires can go.',
      },
      {
        name: 'Signal buses',
        color: '#6cbaff',
        body: 'Groups of wires carry related bits between blocks. A narrow gap between two banks can force a bus to detour, increasing delay.',
      },
      {
        name: 'I/O pads',
        color: '#ffb873',
        body: 'These contacts connect the die to its package. Pin placement affects how far signals travel before reaching the logic.',
      },
    ],
  },
  {
    slug: 'metal-stack',
    title: 'Metal layers & vias',
    name: 'Metal stack',
    action: 'Collapse stack',
    intro:
      'Look between three metal layers. Trace a conductor through its vertical connections and see which crossings stay separate.',
    parts: [
      {
        name: 'Metal 1',
        color: '#47e3bc',
        body: 'The lowest routing layer in this example connects nearby cell pins. Its parallel tracks run along the rows.',
      },
      {
        name: 'Metal 2',
        color: '#a99aff',
        body: 'The middle tracks run across the first layer. Insulation separates the wires wherever they cross without a via.',
      },
      {
        name: 'Metal 3',
        color: '#6cbaff',
        body: 'The upper tracks run parallel to Metal 1 here. A signal can use this layer to cross a crowded region and return to a lower layer.',
      },
      {
        name: 'Vias',
        color: '#ffb873',
        body: 'Each copper post connects two adjacent layers. A connection from Metal 1 to Metal 3 needs a landing on Metal 2. The gaps are exaggerated for visibility.',
      },
    ],
  },
  {
    slug: 'clock-tree',
    title: 'Clock distribution',
    name: 'Clock tree',
    action: 'Add detour',
    intro:
      'Follow one clock to sixteen registers. Compare a symmetric tree with a longer branch to see why arrival times matter.',
    parts: [
      {
        name: 'Root',
        color: '#47e3bc',
        body: 'The clock enters at the central source. A branching network distributes its edges to many registers without asking one driver to charge every load.',
      },
      {
        name: 'Buffers',
        color: '#a99aff',
        body: 'Buffers drive smaller groups of loads. Their delay, drive strength and placement affect when a clock edge reaches each branch.',
      },
      {
        name: 'Branches',
        color: '#6cbaff',
        body: 'The H-shaped routes give every sink the same nominal wire length. Real arrival times also depend on capacitance, resistance and buffer delay.',
      },
      {
        name: 'Sinks',
        color: '#ffb873',
        body: 'Each terminal marks a register clock pin. Skew is the difference between clock arrival times at two sinks. Its effect on setup and hold depends on which register launches the data.',
      },
    ],
  },
];
