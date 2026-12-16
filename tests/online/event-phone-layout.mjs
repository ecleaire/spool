import assert from 'node:assert/strict';

// Standard logical viewports. Models that share the same dimensions and pixel ratio
// exercise the same layout. Android values also vary with the display-size setting.
const apple = [
  [375,667,2],  // SE (2nd and 3rd generation)
  [375,812,3],  // X, XS, 11 Pro, 12/13 mini
  [360,780,3],  // compact / scaled mini viewport
  [414,896,2], [414,896,3], // XR, 11 / XS Max, 11 Pro Max
  [390,844,3],  // 12/12 Pro, 13/13 Pro, 14, 16e and 17e
  [428,926,3],  // 12/13 Pro Max, 14 Plus
  [393,852,3], [430,932,3], // 14 Pro/Max, 15 series, 16/16 Plus
  [402,874,3], [440,956,3], // 16 Pro/Max, 17/17 Pro/Max
  [420,912,3],  // Air
];
const android = [
  // Galaxy A/S, Pixel/a/Pro/XL, AQUOS, OPPO Reno, Xiaomi/Redmi and moto layouts.
  [320,568,2], [360,640,2], [360,740,3], [360,760,3], [360,780,2],
  [360,800,3], [375,812,2], [384,824,2.8125], [384,832,2.8125],
  [384,854,2.8125], [393,851,2.75], [393,873,2.75], [400,889,2.7],
  [411,731,2.625], [411,891,2.625], [412,869,3.5], [412,892,2.625],
  [412,915,2.625], [432,960,2.5], [448,998,3], [480,960,2.25],
  // Xperia 21:9, Galaxy Z Flip, Fold and Pixel Fold closed/open, split screen.
  [360,840,3], [384,896,2.8125], [412,1004,2.625], [280,653,3],
  [320,720,2.625], [344,882,2.625], [360,880,2.625], [393,895,2.75],
  [600,960,2], [673,841,2.625], [690,829,2.625], [768,896,2.5], [884,1104,2],
];

export const mobileProfiles=[...apple,...android];

async function measure(page) {
  return page.evaluate(()=>{
    const rect=selector=>document.querySelector(selector).getBoundingClientRect().toJSON();
    const select=document.querySelector('#sort-by');
    const style=getComputedStyle(select);
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.font=style.fontSize+' '+style.fontFamily;
    return {
      viewport:document.documentElement.clientWidth, content:document.documentElement.scrollWidth,
      panel:rect('.gallery-controls'), search:rect('#work-search'), sort:rect('#sort-by'),
      direction:rect('#sort-direction'), refresh:rect('#gallery-refresh'), card:rect('.work-card'),
      totals:rect('.work-card .reaction-summary'),
      overflowing:[...document.querySelectorAll('.prototype-header,.ornament-poster,.event-section-nav,#eventAwards,#eventOverview,.event-facts,#works,.prototype-footer')]
        .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.id||el.className),
      columns:getComputedStyle(document.querySelector('#gallery')).gridTemplateColumns.split(' ').length,
      // Reserve space for horizontal padding and the native select arrow.
      optionWidth:Math.max(...Array.from(select.options,o=>ctx.measureText(o.text).width))
        +parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+18,
    };
  });
}

export async function checkPhoneGalleryLayouts(browser,origin) {
  const byRatio=Map.groupBy([...apple,...android],profile=>profile[2]);
  for(const [ratio,profiles] of byRatio){
    const page=await browser.newPage({viewport:{width:375,height:667},isMobile:true,hasTouch:true,deviceScaleFactor:ratio});
    try{
      await page.goto(origin+'/spool/event/index.html#works');
      await page.locator('.work-card').first().waitFor();
      await page.locator('#eventOverview summary').click();
      await page.locator('#sort-by').selectOption('reactions');
      for(const [short,long] of profiles){
        for(const [width,height] of [[short,long],[long,short]]){
          await page.setViewportSize({width,height});
          const m=await measure(page);
          const label=width+'×'+height+' @'+ratio;
          assert.deepEqual(m.overflowing,[],label+' event sections');
          assert.equal(m.viewport,width,label+' viewport');
          assert.ok(m.content<=width+1,label+' page overflow');
          for(const box of [m.search,m.sort,m.direction,m.refresh]){
            assert.ok(box.x>=m.panel.x && box.right<=m.panel.right+1,label+' outside toolbar');
            assert.ok(box.width>=44 && box.height>=44,label+' touch area');
          }
          assert.ok(m.sort.width>=m.optionWidth,label+' truncated sort option');
          assert.ok(m.sort.right<=m.direction.x && m.direction.right<=m.refresh.x,label+' overlapping actions');
          assert.ok(Math.abs(m.direction.y+m.direction.height/2-m.sort.y-m.sort.height/2)<=1,label+' alignment');
          const stacked=m.search.bottom<=m.sort.y;
          assert.ok(stacked || m.search.right<=m.sort.x,label+' overlapping fields');
          if(stacked)assert.ok(Math.abs(m.search.right-m.refresh.right)<=1,label+' uneven rows');
          if(width<=480)assert.ok(stacked,label+' narrow layout');
          if(width>=640)assert.ok(!stacked,label+' wide layout');
          assert.ok(m.totals.y>=m.card.y && m.totals.bottom<=m.card.bottom && m.totals.right<=m.card.right,label+' reaction totals inside card');
          assert.ok(m.columns>=2 && m.card.x>=0 && m.card.right<=width,label+' gallery cards');
        }
      }
    }finally{await page.close();}
  }
  console.log('PASS gallery controls and cards at '+(apple.length+android.length)+' phone screen profiles in both orientations.');
}

// These screens share the same CSS across pixel densities, so exercise each distinct
// viewport once per orientation using the already-open form or work in the flow.
export async function checkEventPanel(page,root,body,close) {
  const original=page.viewportSize();
  const sizes=new Map([...apple,...android].map(([width,height])=>[width+'x'+height,[width,height]]));
  const failures=new Map();
  for(const [short,long] of sizes.values()){
    for(const [width,height] of [[short,long],[long,short]]){
      await page.setViewportSize({width,height});
      const issues=await page.evaluate(async({root,body,close})=>{
        await new Promise(requestAnimationFrame);
        const panel=document.querySelector(root);
        const content=panel.querySelector(body);
        const button=panel.querySelector(close).getBoundingClientRect();
        const issues=[];
        if(button.left<0 || button.right>innerWidth+1 || button.top<0 || button.bottom>innerHeight+1)issues.push('close offscreen');
        if(content.clientHeight<65)issues.push('no reading space');
        if(content.scrollWidth>content.clientWidth+1){
          const right=content.getBoundingClientRect().right;
          const over=[...content.querySelectorAll('*')].find(el=>el.getBoundingClientRect().right>right+1);
          issues.push('content overflow '+(over?.id||over?.className||over?.tagName||''));
        }
        return issues;
      },{root,body,close});
      for(const issue of issues)if(!failures.has(issue))failures.set(issue,width+'×'+height);
    }
  }
  await page.setViewportSize(original);
  assert.deepEqual([...failures],[],root+' across phone layouts');
}
