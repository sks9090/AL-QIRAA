// Sanity: great-circle qibla bearing + WMM declination for known cities.
import { createRequire } from 'module';
const { magvar } = createRequire(import.meta.url)('magvar');
const K=[21.4225,39.8262],r=Math.PI/180;
const bearing=([la,lo])=>{const d=(K[1]-lo)*r;return ((Math.atan2(Math.sin(d),Math.cos(la*r)*Math.tan(K[0]*r)-Math.sin(la*r)*Math.cos(d))/r)+360)%360};
const cases=[['Dublin',[53.3498,-6.2603],114.1],['London',[51.5074,-0.1278],119.0],['New York',[40.7128,-74.006],58.5],['Sydney',[-33.8688,151.2093],277.5],['Jakarta',[-6.2088,106.8456],295.2]];
for(const [n,c,exp] of cases){const b=bearing(c);console.log(n,b.toFixed(1),'decl',magvar(c[0],c[1]).toFixed(2));if(Math.abs(b-exp)>0.6)process.exit(1)}
// Facing north in Dublin: Kaaba marker at 114 on dial rotated 0 -> SE (right). Facing 114: dial -114 -> marker at top.
console.log('check:qibla OK');
