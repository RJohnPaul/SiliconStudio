import RevealAnimation from '@/src/components/animation/reveal-animation';

const groups = [
  {
    name: 'Front end',
    tools: [
      ['Verilator', 'lint'],
      ['Icarus Verilog', 'simulation'],
      ['Yosys', 'synthesis, formal, equivalence'],
      ['ABC', 'technology mapping'],
    ],
  },
  {
    name: 'Back end',
    tools: [
      ['OpenROAD', 'floorplan to routing'],
      ['OpenSTA', 'static timing'],
      ['OpenRCX', 'parasitic extraction'],
    ],
  },
  {
    name: 'Signoff',
    tools: [
      ['KLayout', 'GDSII, DRC and LVS decks'],
      ['Magic', 'DRC and extraction'],
      ['Netgen', 'LVS'],
    ],
  },
];

export function Tools() {
  return (
    <section id="tools" className="py-16 md:py-24 lg:py-32">
      <div className="main-container">
        <div className="bg-background-5 border border-white/8 grid grid-cols-1 gap-12 rounded-[20px] p-8 md:p-12 lg:grid-cols-12 lg:p-16">
          <div className="space-y-4 lg:col-span-4">
            <RevealAnimation delay={0.1}>
              <span className="border-accent/25 bg-accent/10 text-tagline-4 text-accent inline-flex rounded-[4px] border px-1.5 py-0.5">Open tools</span>
            </RevealAnimation>
            <RevealAnimation delay={0.2}>
              <h2 className="font-manrope text-manrope-heading-4 md:text-manrope-heading-3 font-medium text-white/90">
                Open tools underneath.{' '}
                <span className="font-instrument-serif text-white/50 italic">Nothing hidden.</span>
              </h2>
            </RevealAnimation>
            <RevealAnimation delay={0.3}>
              <p className="text-tagline-2 text-white/55">
                Each step calls a real open-source engine and keeps its log, so you can rerun any of
                it from a terminal. Windows uses KLayout for verification. Magic and Netgen are optional macOS tools.
              </p>
            </RevealAnimation>
          </div>

          <div className="grid grid-cols-1 gap-10 sm:grid-cols-3 lg:col-span-8">
            {groups.map((group, i) => (
              <RevealAnimation key={group.name} delay={0.2 + i * 0.1}>
                <div className="space-y-5 border-t border-white/10 pt-5">
                  <p className="font-ibm-plex-mono text-tagline-4 tracking-[1.2px] text-white/40">
                    {group.name}
                  </p>
                  <ul className="space-y-4">
                    {group.tools.map(([name, role]) => (
                      <li key={name}>
                        <p className="font-manrope text-tagline-1 font-medium text-white/90">{name}</p>
                        <p className="text-tagline-3 text-white/45">{role}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              </RevealAnimation>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
