// Write one Hugeicons free icon as a standalone SVG (the icon set the app uses).
//   node hugeicon_svg.mjs <package dir> <IconName> <out.svg> [stroke colour]
import { writeFileSync } from 'node:fs';
import path from 'node:path';
const [, , pkg, name, out, colour = '#1f2937'] = process.argv;
const mod = await import(path.join(pkg, 'dist/esm/index.js'));
const icon = mod[name];
const attrs = (o) => Object.entries(o).filter(([k]) => k !== 'key')
  .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${v}"`).join(' ');
const body = icon.map(([tag, a]) => `<${tag} ${attrs(a)} />`).join('');
writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="${colour}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>\n`);
