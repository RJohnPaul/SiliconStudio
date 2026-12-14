import { Pathway } from '@/src/components/docs/pathway/pathway';
import { pathwayGuide } from '@/src/components/docs/pathway/operation';

export const metadata = {
  title: 'How a chip adds · Silicon Studio Pathway',
  description: pathwayGuide.summary,
};
export default function Page() {
  return <Pathway />;
}
