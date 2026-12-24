import Image from 'next/image';

const columns = [
  {
    title: 'Product',
    links: [
      { href: '#flow', label: 'The flow' },
      { href: '#pricing', label: 'License costs' },
      { href: '#screens', label: 'Screens' },
      { href: '/docs/research', label: 'Research library' },
      { href: '#library', label: 'Guide index' },
      { href: '#tools', label: 'Open tools' },
    ],
  },
  {
    title: 'The model',
    links: [
      { href: '#model', label: 'Tapeout' },
      { href: '#training', label: 'Training data' },
      { href: '#eval', label: 'Eval bar' },
    ],
  },
  {
    title: 'Start',
    links: [
      { href: '/docs', label: 'Docs & counter lab' },
      { href: '#flip', label: 'Meet Flip' },
      { href: '#gamify', label: 'Gamify Studio' },
      { href: '#get', label: 'Download' },
    ],
  },
];

const SiteFooter = () => (
  <footer className="bg-background-6 pt-8 pb-3 md:pb-4">
    <div className="mx-auto max-w-[1440px] px-3 md:px-4">
      <div className="@container relative isolate flex min-h-[420px] flex-col overflow-hidden rounded-[28px] border border-white/8 bg-[#07080b] md:min-h-[520px]">

        <div className="grid grid-cols-1 gap-12 px-6 pt-12 md:px-12 md:pt-16 lg:grid-cols-12 lg:gap-8">
          <div className="space-y-5 lg:col-span-5">
            <a href="#top" className="flex w-max items-center gap-3">
              <Image src="/images/silicon/icon.png" alt="" width={36} height={36} className="size-9 rounded-full" />
              <span className="font-manrope text-tagline-1 font-semibold text-white">Silicon Studio</span>
            </a>
            <p className="text-tagline-1 max-w-[22rem] text-white/60">
              Verilog to GDSII on Mac and Windows, with an assistant that reads the reports.
            </p>
          </div>

          <nav aria-label="Footer" className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-7">
            {columns.map((col) => (
              <div key={col.title} className="space-y-4">
                <p className="font-ibm-plex-mono text-tagline-4 tracking-[1.2px] text-white/35 uppercase">{col.title}</p>
                <ul className="space-y-2.5">
                  {col.links.map((link) => (
                    <li key={link.href}>
                      <a
                        href={link.href}
                        className="font-manrope text-tagline-2 group/fl relative inline-block text-white/75 transition-colors duration-300 hover:text-white"
                      >
                        {link.label}
                        <span
                          aria-hidden
                          className="bg-accent absolute -bottom-0.5 left-0 h-px w-full origin-left scale-x-0 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/fl:scale-x-100"
                        />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="text-tagline-3 mt-12 flex flex-col gap-2 px-6 text-white/45 sm:flex-row sm:justify-between md:mt-16 md:px-12">
          <p>© 2026 Silicon Studio</p>
          <p>Built on VS Code (MIT) and open EDA tools.</p>
        </div>

        <p
          aria-hidden
          className="font-manrope pointer-events-none mt-auto translate-y-[22%] text-center text-[16.7cqw] leading-[0.8] font-semibold tracking-[-0.055em] whitespace-nowrap text-white/95 select-none"
        >
          Silicon Studio
        </p>
      </div>
    </div>
  </footer>
);

export default SiteFooter;
