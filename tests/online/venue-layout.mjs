import assert from 'node:assert/strict';
import {mobileProfiles} from './event-phone-layout.mjs';
const profiles=[...mobileProfiles,[320,640,2],[360,720,2],[412,883,3],[540,720,2],[600,1024,2],[744,1133,2],[768,1024,2],[800,1280,2],[820,1180,2],[834,1194,2],[1024,1366,2],[1280,720,1],[1366,768,1],[1920,1080,1]];
export async function checkVenue(browser,url){
 const errors=[];
 const jobs=profiles.map(([w,h,dpr])=>({w,h,dpr}));
 async function run(){
  while(jobs.length){
   const {w,h,dpr}=jobs.shift();
   const tag=[w,h,dpr].join('x');
   const page=await browser.newPage({viewport:{width:w,height:h},deviceScaleFactor:dpr,hasTouch:dpr>1,isMobile:dpr>1,reducedMotion:'reduce'});
   page.setDefaultTimeout(12000);
   let stage='gallery';
   try{
    async function check(name,locator){
     stage=name;
     for(const [width,height] of [[w,h],[h,w]]){
      await page.setViewportSize({width,height});
      await locator.waitFor({state:'visible'});
      const result=await locator.evaluate(async el=>{
       await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
       const b=el.getBoundingClientRect(),root=document.documentElement;
       const panel=el.closest('dialog')||root;
       return [Math.round(b.left),Math.round(b.right),root.clientWidth,panel.scrollWidth-panel.clientWidth,b.height];
      });
      const [left,right,screen,overflow,size]=result;
      if(left< -1||right>screen+1||overflow>2||size<1)errors.push({tag,width,name,result});
     }
    }
    await page.goto(url+'/event/venue-test.html');
    await check('gallery',page.locator('#lottery-entry'));
    for(const [i,title] of ['星のオーナメント','雪の結晶作品'].entries()){
     await page.locator('.work-card').filter({hasText:title}).first().click();
     const tap=page.locator('#detail-reactions button[data-reaction-work]').first();
     if(!i)await check('detail',tap);
     await tap.evaluate(el=>{for(let i=0;i<5;i++)el.click()});
     if(!i){
      await page.waitForFunction(()=>document.querySelector('#lottery-entry').textContent.includes('5/10回'));
      await page.click('#close-detail');
     }
    }
    const wheel=page.frameLocator('#venue-wheel iframe');
    const spin=wheel.locator('#spin:enabled');
    await check('wheel',spin);
    await spin.click();
    await wheel.getByText('テスト当選',{exact:true}).waitFor();
    await check('winner',wheel.locator('#close'));
    await wheel.locator('#close').click();
    await check('claim',wheel.locator('#proceed'));
    await wheel.locator('#proceed').click();
    await page.locator('#venue-wheel').waitFor({state:'hidden'});
   }catch(e){errors.push({tag,stage,error:e.message.slice(0,140)})}
   finally{await page.close()}
  }
 }
 await Promise.all([run(),run(),run()]);
 console.log('Venue matrix',profiles.length,'profiles, both orientations, 5 stages',errors.length,'failures',errors.slice(0,6));
 assert.equal(errors.length,0);
}
