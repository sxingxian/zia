import { P } from '../paths';
import { Banner } from '../parts';
import { Button } from '../ui';
import { family, useFamily } from './store';

// The first start on this phone needs the internet once: only our server knows the families
export function NoLine() {
  const f = useFamily();
  if (!f.error || f.ready) return null;
  return <><Banner icon={P.off}>Zia can’t reach its server. It tries again by itself.</Banner><Button ghost title="Try now" onPress={() => void family.refresh()} /></>;
}
