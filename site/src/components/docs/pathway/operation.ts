// One unsigned, four-bit ADD instruction. Bit 0 is the least significant bit.
export function add(a: number, b: number) {
  let carry = 0;
  let value = 0;
  const lanes = Array.from({ length: 4 }, (_, i) => {
    const x = (a >> i) & 1,
      y = (b >> i) & 1,
      cin = carry;
    const p = x ^ y,
      g = x & y;
    const sum = p ^ cin;
    carry = g | (p & cin);
    value |= sum << i;
    return { x, y, cin, p, g, sum, carry };
  });
  return { a, b, lanes, value, carry };
}
export const binary = (value: number) => value.toString(2).padStart(4, '0');
export type Operation = ReturnType<typeof add>;
export type Snapshot = Operation & { step: number; bit: number; stored: number; captured: boolean };

export const stops = [
  {
    short: 'Die',
    title: 'Locate the core',
    body: 'Start at the edge of a chip. Gold pads connect it to the package. The violet SRAM holds instructions and data. The highlighted core is where this processor will add two numbers.',
    detail:
      'We’ll trace ADD R3, R1, R2 in a teaching processor. R1 and R2 hold unsigned four-bit numbers. R3 will receive the low four bits of their sum. The floorplan shows one possible arrangement. As you zoom, the map switches from physical regions to functional schematics.',
  },
  {
    short: 'Decode',
    title: 'Decode the instruction',
    body: 'The program counter selects an instruction from memory. The decoder reads its opcode and chooses ADD. Two source fields select R1 and R2. The destination field selects R3.',
    detail:
      'The decoder sets the arithmetic logic unit (ALU) to add, selects the two register read ports and enables a later write to R3. The operand values come from the registers. The instruction only needs to specify which registers to use.',
  },
  {
    short: 'Registers',
    title: 'Read two operands',
    body: 'Two read ports select register rows at the same time. The four bits of R1 travel on bus A and the four bits of R2 on bus B. Change any bit in R1 or R2 to try a different pair.',
    detail:
      'Each storage position holds one bit. A read port selects the requested row without erasing it. On this panel the weights run from 8 to 1, left to right. Toggling a bit adds or removes its weight. The destination keeps its previous value until a clock edge writes it.',
  },
  {
    short: 'ALU',
    title: 'Split the addition',
    body: 'The ALU routes each pair of input bits to a full adder. This diagram starts with the ones place on the left so you can follow the carry toward the most significant bit on the right.',
    detail:
      'Four lanes compute one result bit each. The first has carry-in zero. Each subsequent lane needs the carry from the lane before it. The per-lane operations can begin in parallel even while carry inputs are still settling. Select a lane to inspect its gates.',
  },
  {
    short: 'Full adder',
    title: 'Combine three bits',
    body: 'Two XOR gates compute the sum bit. A carry leaves this lane if both operands are high, or if exactly one operand is high and the incoming carry is high.',
    detail:
      'P means propagate. It equals A XOR B. G means generate. It equals A AND B. The sum bit is P XOR Cin and the carry out is G OR (P AND Cin). The highlighted AND gate produces G. Follow it down one level to see a possible implementation.',
  },
  {
    short: 'AND gate',
    title: 'Build an AND gate',
    body: 'This cell combines a NAND gate and an inverter. NAND produces zero only when both inputs are one. The inverter flips that intermediate result to produce the generate bit.',
    detail:
      'A gate symbol specifies a function. A library cell implements it using transistors. This example uses a four-transistor CMOS NAND followed by a two-transistor inverter. The small circle on a gate output denotes inversion. A synthesizer can also choose other equivalent cells.',
  },
  {
    short: 'CMOS',
    title: 'Switch the transistors',
    body: 'The upper PMOS pair connects the output to the supply in parallel. The lower NMOS pair connects it to ground in series. Toggle the selected bits to open and close each switch.',
    detail:
      'A PMOS conducts for a low input and an NMOS conducts for a high input. Both inputs high form a path to ground. Otherwise at least one PMOS pulls the NAND output high. The diagram shows stable ideal switches. The moving dots illustrate how logic levels propagate. The circuit draws no sustained current through an ideal settled gate.',
  },
  {
    short: 'Carry',
    title: 'Follow the carry',
    body: 'Each stage passes its carry to the next. Read the sum from bit 3 back to bit 0. A final carry of one means the unsigned answer needs a fifth bit.',
    detail:
      'Try 1111 plus 0001. The first stage generates a carry and the next three propagate it, giving 0000 with carry out 1. The exact answer is 16. This dependency can limit speed. The drawing slows it down for clarity. It does not predict physical timing.',
  },
  {
    short: 'Writeback',
    title: 'Capture the result',
    body: 'The four sum bits return to the register file. With write enable asserted, a rising clock edge copies them into R3. Change the inputs and clock again to watch the stored result update.',
    detail:
      'The sum is combinational. It can change as soon as the operands change. The register is sequential. It samples at an active edge and holds that value between edges. In hardware the input must be stable for setup and hold intervals around that edge. Carry out is displayed separately from R3.',
  },
];
export const pathwayGuide = {
  slug: 'pathway',
  group: 'Pathway',
  title: 'How a chip adds',
  summary: 'Follow one instruction from a processor core to the transistor switches and back.',
  topics: stops.map((s) => ({ title: s.title, body: s.body + ' ' + s.detail })),
};
