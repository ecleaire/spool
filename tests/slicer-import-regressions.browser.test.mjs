import assert from 'node:assert/strict';
import {test,after} from 'node:test';
import {chromium} from '../online/node_modules/playwright-core/index.mjs';
import {zip} from './print-zip-fixture.mjs';
import {packageModelFiles,resolveModelFile} from '../online/event/release/model-package.js';

const browser=await chromium.launch({executablePath:process.env.SPOOL_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
after(()=>browser.close());
const page=await browser.newPage();
await page.addScriptTag({path:'public/print-metadata.js'});
const parse=text=>page.evaluate(value=>parseGcodeMetadata(value),text);
async function plates(files){
  return page.evaluate(async bytes=>extractPrintMetadata(new File([new Uint8Array(bytes)],'test.3mf')),Array.from(zip(files)));
}
const xml=contents=>({'Metadata/slice_info.config':'<config><plate><metadata key="index" value="1"/>'+contents+'</plate></config>'});
const project={'Metadata/project_settings.config':'{"filament_colour":["#FF0000","#0000FF"]}'};
test('negative durations remain unknown',async()=>assert.equal(await page.evaluate(()=>slicerSeconds('-1h')),null));
test('clock estimates retain hours, minutes and seconds',async()=>assert.equal(await page.evaluate(()=>slicerSeconds('01:02:03')),3723));
test('milliseconds are not minutes',async()=>assert.equal(await page.evaluate(()=>slicerSeconds('200ms')),0.2));
test('prefer normal-mode estimate over silent-mode estimate',async()=>{
 const result=await parse('; estimated printing time (silent mode) = 20m\n; estimated printing time (normal mode) = 10m');
 assert.equal(result.seconds,600);
});
test('indented comments retain the print estimate',async()=>assert.equal((await parse('  ;TIME:90')).seconds,90));
test('Cura layer height is imported',async()=>assert.equal((await parse(';Layer height: 0.2')).layerHeight,0.2));
test('weight and length on separate Cura lines are both retained',async()=>{
 const {filamentUsage:u}=await parse(';Filament used: 2m\n;Filament used: 5g');assert.equal(u.grams,5);assert.equal(u.millimeters,2000);
});
test('plate total expressed in meters is converted',async()=>assert.equal((await parse(';total filament used [m] = 1.2')).filamentUsage?.millimeters,1200));
test('invalid weight is not converted to a decimal mass',async()=>assert.equal((await parse(';filament used [g] = 0x10')).filamentUsage,null));
test('whole file preserves comment crossing 512 KiB',async()=>{
 assert.equal(await page.evaluate(async()=>{
  const file=new File([' '.repeat(512*1024-8)+'\n;TIME:123\n'],'test.gcode');
  return (await extractPrintMetadata(file))[0].seconds;
 }),123);
});
test('32 plates may have both JSON and G-code',async()=>{
 const files={...project};for(let i=1;i<=32;i++){files['Metadata/plate_'+i+'.json']='{}';files['Metadata/plate_'+i+'.gcode']=';TIME:12';}
 assert.equal((await plates(files)).length,32);
});
test('oversized optional uppercase G-code still permits reading plate config',async()=>{
 assert.equal((await plates({...xml('<metadata key="prediction" value="180"/>'),'Metadata/plate_1.GCODE':' '.repeat(16*1024*1024+1)}))[0].seconds,180);
});
test('rounded zero mass retains filament with positive extrusion length',async()=>{
 assert.equal((await plates(xml('<filament id="1" color="#00FF00" used_g="0" used_mm="10"/>')))[0].filamentUsage?.millimeters,10);
});
test('plate G-code colors take precedence over the project palette',async()=>{
 const [row]=await plates({...project,'Metadata/plate_1.gcode':';filament_colour = #0000FF'});
 assert.deepEqual(row.filaments.map(f=>f.color),['#0000FF']);
});
test('JSON color is independent of XML print time',async()=>{
 const [row]=await plates({...project,...xml('<metadata key="prediction" value="100"/>'),'Metadata/plate_1.json':'{"filament_colors":["#00FF00"]}'});
 assert.deepEqual(row.filaments.map(f=>f.color),['#00FF00']);
});
test('numeric plate order is independent of archive order',async()=>{
 const rows=await plates({'Metadata/plate_10.json':'{}','Metadata/plate_2.json':'{}'});assert.deepEqual(rows.map(p=>p.plate),['2','10']);
});
test('skipped object with numeric XML flag is excluded from progress',async()=>{
 const [row]=await plates(xml('<object name="print"/><object name="skip" skipped="1"/>'));assert.deepEqual(row.objects.map(o=>o.name),['print']);
});
test('incomplete color breakdown cannot be displayed as the full length',async()=>{
 const usage=await page.evaluate(()=>{
  const rows=[1,2].map((n)=>({file:{name:'a.3mf'},attachmentId:'a',plate:String(n),filaments:[],filamentUsage:{grams:null,millimeters:10,filaments:n===1?[{color:'#FFFFFF',type:'PLA',grams:null,millimeters:10}]:[]}}));
  return aggregatePrintMetadata(rows).filamentUsage;
 });assert.equal(usage.millimeters,20);assert.equal(usage.filaments[0].millimeters,null);
});
test('glTF internal dot segment resolves the correct same-named texture',()=>{
 const files=['dir/a/t.png','dir/b/t.png'].map(name=>({name}));
 assert.equal(resolveModelFile({root:'dir/model.gltf',files},'b/./t.png'),files[1]);
});
test('selected second STL remains active after conversion',async()=>{
 const stl='solid test\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid test';
 const model=await packageModelFiles(['first.stl','second.stl'].map(name=>new File([stl],name)),'second.stl');
 assert.equal(model.root,'second.glb');
});
