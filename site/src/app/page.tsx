import { EvalBar } from '../components/silicon/eval-bar';
import { Example } from '../components/silicon/example';
import { Faq } from '../components/silicon/faq';
import { Flip } from '../components/silicon/flip';
import { Flow } from '../components/silicon/flow';
import { Gamify } from '../components/silicon/gamify';
import { Get } from '../components/silicon/get';
import { Hero } from '../components/silicon/hero';
import { Model } from '../components/silicon/model';
import { Screens } from '../components/silicon/screens';
import { Tools } from '../components/silicon/tools';
import { Training } from '../components/silicon/training';

const Page = () => (
  <>
    <Hero />
    <Flow />
    <Model />
    <Training />
    <Example />
    <EvalBar />
    <Flip />
    <Gamify />
    <Screens />
    <Tools />
    <Faq />
    <Get />
  </>
);

export default Page;
