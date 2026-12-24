import Image from 'next/image';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr';

const vivado =
  'https://www.amd.com/en/products/software/adaptive-socs-and-fpgas/vivado/vivado-licensing-options.html';
const libero =
  'https://ww1.microchip.com/downloads/aemdocuments/documents/fpga/ProductDocuments/UserGuides/libero_soc_brochure.pdf#page=9';
const licenses = [
  { vendor: 'AMD', product: 'Vivado PRO', price: '$2,400', term: 'Annual · from', source: vivado },
  {
    vendor: 'AMD',
    product: 'Vivado Enterprise',
    price: '$4,395',
    term: 'Perpetual · from',
    source: vivado,
  },
  {
    vendor: 'Microchip',
    product: 'Libero SoC Platinum',
    price: '$2,995',
    term: 'First year · node-locked',
    source: libero,
  },
];

export function Pricing() {
  return (
    <section
      id="pricing"
      aria-labelledby="pricing-title"
      className="main-container font-manrope py-20"
    >
      <p className="font-ibm-plex-mono text-accent mb-4 text-xs tracking-widest uppercase">
        Software licensing · USD
      </p>
      <h2 id="pricing-title" className="text-4xl tracking-tight md:text-6xl">
        What does it cost to <em className="font-instrument-serif text-white/60">design a chip?</em>
      </h2>
      <p className="mt-5 max-w-3xl text-lg leading-relaxed text-white/65">
        These tools share tasks like RTL simulation and synthesis. AMD and Microchip target their
        own FPGAs. Silicon Studio takes ASIC designs through placement, routing and GDSII export.
      </p>
      <div className="mt-9 grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <div className="rounded-3xl border border-white/10 bg-[#090b0f] p-6 md:p-9">
          <h3 className="font-ibm-plex-mono mb-3 text-xs tracking-widest text-white/60 uppercase">
            Selected paid FPGA licenses
          </h3>
          {licenses.map(({ vendor, product, price, term, source }) => (
            <a
              key={product}
              href={source}
              className="group hover:text-accent grid grid-cols-[1.3fr_1fr] items-center gap-3 border-b border-white/10 py-5"
            >
              <div>
                <span className="text-sm text-white/60">{vendor}</span>
                <div className="mt-1 flex items-center gap-2 text-base font-medium sm:text-lg">
                  {product}
                  <ArrowUpRightIcon
                    aria-hidden
                    className="size-4 text-white/60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  />
                </div>
              </div>
              <div className="text-right">
                <div className="text-2xl font-medium tabular-nums">{price}</div>
                <div className="text-sm text-white/60">{term}</div>
              </div>
            </a>
          ))}
          <p className="mt-5 text-sm leading-relaxed text-white/60">
            Vendor list prices vary by license type. Microchip lists a $2,495 renewal. Vivado Basic
            and Libero Silver also offer free tiers. Select a product to see the vendor’s pricing.
          </p>
        </div>
        <div className="relative flex flex-col items-start overflow-hidden rounded-3xl border border-teal-300/30 bg-[radial-gradient(ellipse_at_top_right,#12423e,#081817_75%)] p-6 md:p-9">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(#65fbe116_1px,transparent_1px),linear-gradient(90deg,#65fbe116_1px,transparent_1px)] [mask-image:radial-gradient(ellipse_at_top_right,black,transparent_65%)] bg-size-[24px_24px]"
          />
          <h3 className="flex items-center gap-3 text-xl font-semibold">
            <Image src="/images/silicon/icon.png" alt="" width={36} height={36} />
            Silicon Studio
          </h3>
          <div className="my-6 flex items-baseline gap-4">
            <span className="text-accent text-8xl leading-none tracking-tighter">$0</span>
            <span className="font-ibm-plex-mono text-sm">Free &amp; open source</span>
          </div>
          <p className="mb-7 max-w-md leading-relaxed text-white/75">
            Run the full RTL-to-GDSII workflow on Mac or Windows without a subscription or seat fee.
            Inspect the source, change the tools and share your improvements.
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-5 text-sm font-semibold">
            <a
              href="#get"
              className="bg-accent rounded-full px-5 py-3 text-black transition-transform active:scale-95"
            >
              Download for free
            </a>
            <a
              href="https://github.com/RJohnPaul/SiliconStudio"
              className="text-accent hover:underline"
            >
              View source ↗
            </a>
          </div>
        </div>
      </div>
      <p className="mt-4 text-sm text-white/55">
        Software costs only. Fabrication, hardware and third-party IP can have separate costs.
      </p>
    </section>
  );
}
