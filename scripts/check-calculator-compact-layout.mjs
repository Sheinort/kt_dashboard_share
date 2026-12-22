#!/usr/bin/env node
/** Rendered compact-layout checks. Headless by default; --headed requires computer-use visibility. */
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { chromiumLaunchOptions, loadPlaywright } from './playwright-runtime.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
if (args.includes('--help')) { console.log('Usage: node scripts/check-calculator-compact-layout.mjs --output-dir NEW_DIR [--server dev|preview] [--url URL] [--headed]'); process.exit(0); }
const output = option('--output-dir');
if (!output) throw new Error('--output-dir is required');
const out = resolve(output), serverType = option('--server', 'dev'), externalUrl = option('--url');
if (existsSync(out)) throw new Error(`Output already exists: ${out}`);
if (!['dev', 'preview'].includes(serverType)) throw new Error('Invalid --server');
mkdirSync(join(out, 'screenshots'), { recursive: true });
const { chromium } = loadPlaywright();
const sources = ['src/app/calculator-stepper-preference.css', 'src/app/calculator-structure.css', 'src/app/calculator-shell-navigation.css', 'src/app/calculator-form-controls.css', 'src/app/calculator-results.css', 'src/app/calculator-large-screen.css', 'src/app/calculator-typography.css', 'src/app/settings.css', 'src/app/guided-help.css', 'src/app/useDropdownPlacement.ts', 'src/app/GuidedHelpOverlay.tsx', 'src/app/CalculatorWorkspace.tsx'];
const report = { started: new Date().toISOString(), sourceHashes: Object.fromEntries(sources.map(f => [f, createHash('sha256').update(readFileSync(f)).digest('hex')])), samples: [], failures: [], errors: [], cleanup: {}, serverType, externalUrl: externalUrl ?? null };
const save = () => writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
let server, browser, page;
const waitPaint = async () => { await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); await page.waitForTimeout(100); };
const ready = async () => { await page.locator('.calculator-form-stack').waitFor(); await page.waitForFunction(() => document.querySelector('[data-calculation-state]')?.dataset.calculationState === 'complete', null, { timeout: 90000 }); await waitPaint(); };
const reset = async () => { await page.keyboard.press('Escape'); await page.mouse.click(1, 1); await page.evaluate(() => { for (const e of document.querySelectorAll('.calculator-main,.calculator-attacks-zone,.calculator-results-zone')) e.scrollTop = 0; }); await waitPaint(); };
function inspect() {
  const rect = e => { const r = e.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom, width:r.width, height:r.height }; };
  const main = document.querySelector('.calculator-main'), stack = document.querySelector('.calculator-form-stack'), toolbar = document.querySelector('.calculator-compact-toolbar'), zone = document.querySelector('.calculator-attacks-zone');
  const summary = document.querySelector('.calculator-result-summary'), heading = document.querySelector('.calculator-card-heading');
  const bars = [...summary.querySelectorAll('.calculator-result-bar')].map(rect), lastBottom = Math.max(...bars.map(r=>r.bottom));
  const pseudo = getComputedStyle(summary, '::after'), lineTop=rect(summary).bottom-(parseFloat(pseudo.height)||0);
  const controls=[...document.querySelectorAll('.calculator-form-stack input,.calculator-form-stack select,.calculator-form-stack button')].filter(e=>e.getClientRects().length).map(e=>({id:e.id,label:e.getAttribute('aria-label')||e.textContent.trim(),value:e.value,disabled:e.disabled,box:rect(e)}));
  const panelElements=[...document.querySelectorAll('.calculator-profile-panel')];
  const panels=panelElements.map(rect);
  const lastRules=panelElements[0]?.querySelector(':scope > .calculator-rules'),nextTitle=panelElements[1]?.querySelector(':scope > .calculator-profile-title');
  const profileGap=lastRules&&nextTitle?rect(nextTitle).top-rect(lastRules).bottom:null;
  const profileDividerGap=lastRules&&panelElements[1]?rect(panelElements[1]).top-rect(lastRules).bottom:null;
  const rowSpills=panelElements.flatMap(p=>[...p.querySelectorAll('.calculator-mode-stat,.calculator-primary-stat-row,.calculator-damage-control')].filter(e=>e.getClientRects().length).map(e=>({className:e.className,over:Math.max(0,rect(e).right-rect(p).right,rect(p).left-rect(e).left)})).filter(e=>e.over>1));
  const labelCollisions=[...document.querySelectorAll('.calculator-toggle-field-label')].filter(e=>e.getClientRects().length).map(e=>{const range=document.createRange();range.selectNodeContents(e);const text=range.getBoundingClientRect();const editors=[...e.parentElement.querySelectorAll('.calculator-value-combobox')];return {label:e.textContent,overlap:Math.max(0,...editors.map(v=>text.right-v.getBoundingClientRect().left))};}).filter(x=>x.overlap>1);
  const popovers=[...document.querySelectorAll('.app-settings-button,.guided-help-toggle:not(.guided-help-toggle--covered)')].map(rect);
  return { viewport:{width:innerWidth,height:innerHeight}, center:(rect(stack).left+rect(stack).right)/2-innerWidth/2, main:{rect:rect(main),clientWidth:main.clientWidth,offsetWidth:main.offsetWidth,scrollHeight:main.scrollHeight,clientHeight:main.clientHeight,scrollbarWidth:getComputedStyle(main).scrollbarWidth}, toolbar:rect(toolbar), launchers:popovers, rowSpills, divider:{height:parseFloat(pseudo.height)||0,before:lineTop-lastBottom,after:rect(heading).top-lineTop-(parseFloat(pseudo.height)||0)}, panels, profileGap, profileDividerGap, controls, labelCollisions, horizontalOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth, sectionHeights:[...document.querySelectorAll('.calculator-sequence-section')].map(e=>rect(e).height), modeRows:[...document.querySelectorAll('.calculator-profile-panel')].map(p=>[...p.querySelectorAll('.calculator-toggle-field-label,.calculator-fight-strategy-field select')].map(e=>({label:e.getAttribute('aria-label')||e.textContent,rect:rect(e)}))) };
}
try {
  let url=externalUrl;
  if (!url) {
    const net=createServer();net.listen(0,'127.0.0.1');await once(net,'listening');const port=net.address().port;await new Promise(r=>net.close(r));
    const cli=resolve('node_modules/vite/bin/vite.js'); server=spawn(process.execPath,[cli,...(serverType==='preview'?['preview']:[]),'--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'ignore',windowsHide:true});url=`http://127.0.0.1:${port}/calculator.html`;
    for(let i=0;i<150;i++){try{if((await fetch(url)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));if(i===149)throw new Error('Server did not start');}
  }
  if(serverType==='preview'&&!externalUrl){const build='dist/bundle-report.json';if(!existsSync(build))throw new Error('Preview build report missing');report.buildHash=createHash('sha256').update(readFileSync(build)).digest('hex');}
  browser=await chromium.launch(chromiumLaunchOptions({headless:!args.includes('--headed')}));
  const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});
  await context.addInitScript(()=>{window.__compactRequests=0;const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...rest){if(m?.tab&&m?.requestId)window.__compactRequests++;return post.call(this,m,...rest);};});
  page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));await page.goto(url,{waitUntil:'domcontentloaded'});await ready();await page.evaluate(()=>document.fonts.ready);report.browser=browser.version();
  const setPresentation=async view=>{await page.setViewportSize({width:1280,height:900});await reset();await page.getByRole('button',{name:'Settings',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Settings'}),toggle=dialog.getByRole('switch',{name:/Special rules as a list/});await toggle.waitFor();if((await toggle.getAttribute('aria-checked'))!==String(view==='list'))await toggle.click();await page.getByRole('button',{name:'Close settings'}).click();await waitPaint();};
  const setMode=async mode=>{await page.setViewportSize({width:1280,height:900});await reset();const pill=page.locator('.calculator-mode-toggle .calculator-pill-toggle');if((await pill.getAttribute('aria-label')).toLowerCase()!==mode){await pill.click();await ready();}};
  for(const presentation of ['list','buttons']) { await setPresentation(presentation); for(const mode of ['shoot','fight']) {await setMode(mode);for(const [width,height] of [[640,800],[640,360],[480,600],[480,360],[380,800],[380,360],[631,600],[632,600],[900,600],[959,600],[960,600],[1000,700],[1179,700],[1180,700],[1242,800],[1243,800],[1420,900],[1421,900],[1600,900],[1920,900],[2560,900]]) {
    await reset();const before=await page.evaluate(()=>({requests:window.__compactRequests,inputs:JSON.stringify([...document.querySelectorAll('.calculator-form-stack input,.calculator-form-stack select')].map(e=>[e.id,e.value,e.disabled]))}));
    await page.setViewportSize({width,height});await waitPaint();const s=await page.evaluate(inspect);const after=await page.evaluate(()=>({requests:window.__compactRequests,inputs:JSON.stringify([...document.querySelectorAll('.calculator-form-stack input,.calculator-form-stack select')].map(e=>[e.id,e.value,e.disabled]))}));
    s.mode=mode;s.presentation=presentation;s.screenshot=`screenshots/${mode}-${presentation}-${width}x${height}.png`;await page.screenshot({path:join(out,s.screenshot),animations:'disabled'});report.samples.push(s);
    const fail=(check,value)=>report.failures.push({mode,presentation,width,height,check,value});
    if(width<=959){if(Math.abs(s.center)>1)fail('center',s.center);if(s.main.offsetWidth-s.main.clientWidth!==0||s.main.scrollbarWidth!=='none')fail('scrollbar',s.main);if(Math.abs(s.divider.before-12)>1||Math.abs(s.divider.after-12)>1||Math.abs(s.divider.height-1)>.1)fail('divider',s.divider);if(s.launchers.length!==2||s.launchers.some(x=>Math.abs(x.top-s.toolbar.top)>1))fail('top row',s.launchers);if(s.horizontalOverflow>1)fail('horizontal overflow',s.horizontalOverflow);if(s.labelCollisions.length)fail('label collisions',s.labelCollisions);}
    if(width<=631&&s.profileDividerGap!==null&&s.profileDividerGap<11)fail('profile rule to separator spacing',s.profileDividerGap);
    if(width===480){
      const stats=s.controls.find(c=>c.label==='Attack dice');
      const extra=s.controls.find(c=>c.label===(mode==='shoot'?'Piercing':'Fighter strategy'));
      if(!stats||!extra||Math.abs(stats.box.bottom-extra.box.bottom)>4)fail('packed primary row',{stats,extra});
    }
    if((width===640||width>=960)&&s.panels.length>=2&&Math.abs(s.panels[0].top-s.panels[1].top)>1)fail('paired profiles',s.panels);
    if(width>=960&&s.launchers.length!==2)fail('utility launchers',s.launchers);
    if(width>=960&&width<=1179&&s.launchers.some(x=>Math.abs(x.top-s.toolbar.top)>1))fail('intermediate top row',s.launchers);
    if(before.requests!==after.requests||before.inputs!==after.inputs)fail('resize identity',{before,after});
    if(height===360&&[380,480,640].includes(width)){
      await page.locator('.calculator-main').evaluate(el=>{el.scrollTop=300;});await waitPaint();
      const sticky=await page.evaluate(()=>{const main=document.querySelector('.calculator-main'),bar=document.querySelector('.calculator-result-summary'),toolbar=document.querySelector('.calculator-compact-toolbar'),r=bar.getBoundingClientRect(),t=toolbar.getBoundingClientRect(),first=bar.querySelector('.calculator-result-bar'),b=first.getBoundingClientRect(),hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return {scroll:main.scrollTop,top:r.top,bottom:r.bottom,toolbarBottom:t.bottom,position:getComputedStyle(bar).position,divider:getComputedStyle(bar,'::after').height,barHit:!!hit&&first.contains(hit)};});
      if(sticky.scroll<100||Math.abs(sticky.top-sticky.toolbarBottom)>1||sticky.position!=='sticky'||parseFloat(sticky.divider)!==1||!sticky.barHit)fail('pinned summary and divider',sticky);
      if(width===380&&presentation==='list')await page.screenshot({path:join(out,`screenshots/${mode}-pinned-summary-scrolled.png`),animations:'disabled'});
      const input=page.getByRole('combobox',{name:'Attack dice',exact:true}).first();await input.focus();await waitPaint();
      const focus=await input.evaluate(el=>({top:el.getBoundingClientRect().top,summaryBottom:document.querySelector('.calculator-result-summary').getBoundingClientRect().bottom,focused:document.activeElement===el}));
      if(!focus.focused||focus.top<focus.summaryBottom-1)fail('focused input below pinned summary',focus);
      await reset();
    }
    save();
  }
  if(presentation==='list') for(const width of [1000,640,380]) {
    await page.setViewportSize({width,height:360}); await reset();
    const trigger=page.locator('.calculator-profile-panel').last().locator('.calculator-rule-trigger');
    await trigger.scrollIntoViewIfNeeded(); await trigger.click(); await waitPaint();
    const popup=await page.locator('.calculator-rule-menu').evaluate(menu=>{
      const search=menu.querySelector('.calculator-rule-search'); const toolbar=document.querySelector('.calculator-compact-toolbar'),summary=document.querySelector('.calculator-result-summary');
      const r=search?.getBoundingClientRect(), t=toolbar?.getBoundingClientRect(),s=summary?.getBoundingClientRect();
      const hit=r&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return { search:r?{top:r.top,bottom:r.bottom,width:r.width,height:r.height}:null, toolbarBottom:t?.bottom, summaryBottom:s?.bottom, hit:!!search&&(hit===search||search.contains(hit)) };
    });
    if(!popup.search||popup.search.top<(popup.toolbarBottom??0)-1||!popup.hit) report.failures.push({mode,presentation,width,height:360,check:'popup search reachability',value:popup});
    await page.screenshot({path:join(out,`screenshots/${mode}-list-${width}-popup.png`),animations:'disabled'}); await reset();
    await page.getByRole('button',{name:'Help',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Calculator guided help'}); await dialog.waitFor();
    for(let step=0;step<4;step++) {
      await waitPaint();
      const highlight=await dialog.locator('.guided-help-highlight').boundingBox().catch(()=>null);
      const title=await dialog.locator('.guided-help-heading h2').innerText();
      if(!highlight||highlight.width<=0||highlight.height<=0)report.failures.push({mode,presentation,width,height:360,check:'help highlight',value:{step,title,highlight}});
      if(step<3) await dialog.getByRole('button',{name:'Next step'}).click();
    }
    await page.screenshot({path:join(out,`screenshots/${mode}-list-${width}-help-analytics.png`),animations:'disabled'});
    await dialog.getByRole('button',{name:'Close help'}).click(); await reset();
  }
  }}
  for(const presentation of ['list','buttons']) for(const width of [380]) {
    const shoot=report.samples.find(s=>s.mode==='shoot'&&s.presentation===presentation&&s.viewport.width===width&&s.viewport.height===800);
    const fight=report.samples.find(s=>s.mode==='fight'&&s.presentation===presentation&&s.viewport.width===width&&s.viewport.height===800);
    if(shoot?.profileDividerGap==null||fight?.profileDividerGap==null||Math.abs(shoot.profileDividerGap-fight.profileDividerGap)>1)report.failures.push({width,presentation,check:'matching stacked profile divider spacing',value:{shoot:shoot?.profileDividerGap,fight:fight?.profileDividerGap}});
  }
  await setMode('shoot');
  for(const button of await page.locator('.calculator-toggle-field > .calculator-toggle-field-label').all()){await button.click();await ready();}
  const reduce=page.getByRole('button',{name:'Damage reduction mode'});for(let i=0;i<3&&(await reduce.innerText())!=='Reduce-Norm';i++){await reduce.click();await ready();}
  for(const width of [620,624,631,632,640,959,960,1180]) {
    await page.setViewportSize({width,height:800});await reset();const s=await page.evaluate(inspect);
    const panels=s.panels; const fields=s.controls.filter(c=>c.label==='Damage reduction mode'||c.label==='Retained saves');
    const panel=panels[1];const spill=fields.filter(c=>panel&&c.box.right>panel.right+1);
    if(s.labelCollisions.length||spill.length||s.rowSpills.length)report.failures.push({mode:'shoot',width,height:800,check:'active mode containment',value:{collisions:s.labelCollisions,spill,rowSpills:s.rowSpills}});
    await page.screenshot({path:join(out,`screenshots/shoot-active-modes-${width}.png`),animations:'disabled'});
  }
  // Narrow stat steppers and Target toggle and mode rows are checked on
  // real rendered controls, including both sides of the 459/460px boundary.
  await setMode('shoot');
  report.narrowStepperChecks = [];
  for(const width of [459,460,380,320]) {
    await page.setViewportSize({width,height:800});await reset();
    const plus=page.getByRole('button',{name:'Increase Attack dice',exact:true}).first();
    const visible=await plus.isVisible();
    if(visible!==(width<=459))report.failures.push({width,check:'stepper breakpoint',value:{visible}});
    if(width<=459){
      const names=['Attack dice','Weapon skill','Normal damage','Critical damage','Mortal wounds','Health','Save'];
      for(const name of names){
        const input=page.getByRole('combobox',{name,exact:true}).first();const before=await input.inputValue();
        const inc=page.getByRole('button',{name:`Increase ${name}`,exact:true}).first();
        const dec=page.getByRole('button',{name:`Decrease ${name}`,exact:true}).first();
        if(!(await inc.isVisible())||!(await dec.isVisible())){report.failures.push({width,check:'stepper visible',name});continue;}
        const edges=await input.evaluate(el=>{const minus=el.previousElementSibling,plus=el.nextElementSibling,b=el.getBoundingClientRect(),a=minus.getBoundingClientRect(),c=plus.getBoundingClientRect(),ms=getComputedStyle(minus,'::before'),ps=getComputedStyle(plus,'::before');return {minus:a.left+parseFloat(ms.left)+parseFloat(ms.width)/2-b.left,plus:c.right-parseFloat(ps.right)-parseFloat(ps.width)/2-b.right};});
        if(Math.abs(edges.minus)>2.1||Math.abs(edges.plus)>2.1)report.failures.push({width,check:'stepper circle near input border',name,value:edges});
        await inc.scrollIntoViewIfNeeded();await inc.click();await ready();const raised=await input.inputValue();
        await dec.click();await ready();const restored=await input.inputValue();
        if(raised===before||restored!==before)report.failures.push({width,check:'stepper values',name,before,raised,restored});
      }
      const shooterRow=await page.locator('.calculator-shooter-primary-row').first().evaluate(row=>[...row.children].map(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};}));
      if(shooterRow.length!==4||shooterRow.some(r=>Math.abs(r.bottom-shooterRow[0].bottom)>1)||shooterRow.some((r,i)=>i>0&&r.left<shooterRow[i-1].right-1))report.failures.push({width,check:'shooter stats on one nonoverlapping row',value:shooterRow});
      const alignment=await page.locator('.calculator-shooter-profile-panel').first().evaluate(panel=>{const search=panel.querySelector('.calculator-profile-search-row input').getBoundingClientRect(),inputs=[...panel.querySelectorAll('.calculator-shooter-primary-row input')].map(e=>e.getBoundingClientRect());const row=panel.querySelector('.calculator-shooter-primary-row'),r=row.getBoundingClientRect(),style=getComputedStyle(row);return {left:inputs[0].left,searchLeft:panel.querySelector('.calculator-profile-title').getBoundingClientRect().left,right:inputs.at(-1).right,searchRight:search.right,rowLeft:r.left,rowRight:r.right,rowWidth:style.width,maxWidth:style.maxWidth,boxSizing:style.boxSizing,justify:style.justifyContent};});
      if(Math.abs(alignment.left-alignment.searchLeft)>1||Math.abs(alignment.right-alignment.searchRight)>1)report.failures.push({width,check:'shooter input border alignment',value:alignment});
      const visual=await plus.evaluate(button=>{const input=button.previousElementSibling,minus=input.previousElementSibling;const style=getComputedStyle(button),ms=getComputedStyle(minus,'::before'),ps=getComputedStyle(button,'::before'),a=minus.getBoundingClientRect(),b=input.getBoundingClientRect(),c=button.getBoundingClientRect();return {background:style.backgroundColor,border:style.borderTopWidth,fontSize:style.fontSize,minusCenter:a.left+parseFloat(ms.left)+parseFloat(ms.width)/2,inputLeft:b.left,inputRight:b.right,plusCenter:c.right-parseFloat(ps.right)-parseFloat(ps.width)/2};});
      if(visual.background!=='rgba(0, 0, 0, 0)'||parseFloat(visual.border)!==0||visual.minusCenter<visual.inputLeft-1||visual.minusCenter>visual.inputLeft+7||Math.abs(visual.plusCenter-visual.inputRight)>2)report.failures.push({width,check:'unboxed stepper symbols at input edges',value:visual});
      for(const name of ['Decrease Attack dice','Increase Mortal wounds']){const edge=page.getByRole('button',{name,exact:true}).first();const reachable=await edge.evaluate(el=>{const r=el.getBoundingClientRect(),at=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);return at===el||el.contains(at);});if(!reachable)report.failures.push({width,check:'outer stepper symbol visible and reachable',name});}
      const attackInput=page.getByRole('combobox',{name:'Attack dice',exact:true}).first(),beforeKeyboard=await attackInput.inputValue();
      await plus.focus(); if(!(await plus.evaluate(el=>el===document.activeElement)))report.failures.push({width,check:'stepper keyboard focus'});
      await plus.press('Space');await ready();const keyboardValue=await attackInput.inputValue();if(Number(keyboardValue)!==Number(beforeKeyboard)+1)report.failures.push({width,check:'stepper keyboard activation',before:beforeKeyboard,value:keyboardValue});
      await page.getByRole('button',{name:'Decrease Attack dice',exact:true}).first().click();await ready();
      const target=page.locator('.calculator-target-profile-panel').first();
      const targetAlignment=await target.evaluate(panel=>{const search=panel.querySelector('.calculator-profile-search-row input').getBoundingClientRect(),health=panel.querySelector('input[aria-label="Health"]').getBoundingClientRect(),save=panel.querySelector('input[aria-label="Save"]').getBoundingClientRect();return {left:health.left,searchLeft:panel.querySelector('.calculator-profile-title').getBoundingClientRect().left,healthRight:health.right,saveLeft:save.left};});
      if(Math.abs(targetAlignment.left-targetAlignment.searchLeft)>1||targetAlignment.saveLeft-targetAlignment.healthRight<8)report.failures.push({width,check:'target W and S alignment',value:targetAlignment});
      const row=await target.evaluate(panel=>{const box=selector=>{const e=panel.querySelector(selector);const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};};return {cover:box('.calculator-cov-mode-stat'),reduce:box('.calculator-rule-mode-stat'),inv:box('.calculator-target-secondary-toggle'),obscured:box('.calculator-target-primary-toggle'),reduceEditors:[...panel.querySelectorAll('.calculator-rule-mode-stat input')].map(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};})};});
      if(Math.abs(row.cover.top-row.reduce.top)>1||row.cover.right>row.reduce.left+1||row.reduceEditors.some(e=>e.left<row.reduce.left-1||e.right>row.reduce.right+1)||Math.abs(row.inv.top-row.obscured.top)>1||row.obscured.right>row.inv.left+1||row.cover.top<row.obscured.bottom-1)report.failures.push({width,check:'target Obscured/Inv and Cover/Reduce rows',value:row});
      report.narrowStepperChecks.push({width,names,row});
    }
    await reset();await page.screenshot({path:join(out,`screenshots/narrow-stepper-${width}.png`),animations:'disabled'});
  }
  await page.setViewportSize({width:1280,height:900});await reset();await page.locator('.calculator-sequence-section').first().getByRole('button',{name:'Duplicate',exact:true}).click();await ready();
  await page.setViewportSize({width:320,height:800});await waitPaint();
  const laterTarget=page.locator('.calculator-target-profile-panel').nth(1);
  const laterTargetAlignment=await laterTarget.evaluate(panel=>{const save=panel.querySelector('input[aria-label="Save"]').getBoundingClientRect(),search=panel.querySelector('.calculator-profile-search-row input').getBoundingClientRect(),obscured=panel.querySelector('.calculator-target-primary-toggle').getBoundingClientRect(),inv=panel.querySelector('.calculator-target-secondary-toggle').getBoundingClientRect();return {save:save.left,saveRight:save.right,search:panel.querySelector('.calculator-profile-title').getBoundingClientRect().left,obscuredLeft:obscured.left,obscuredRight:obscured.right,obscuredTop:obscured.top,invLeft:inv.left,invTop:inv.top};});
  if(Math.abs(laterTargetAlignment.save-laterTargetAlignment.search)>1||laterTargetAlignment.obscuredLeft<laterTargetAlignment.saveRight||laterTargetAlignment.invLeft<laterTargetAlignment.obscuredRight||Math.abs(laterTargetAlignment.invTop-laterTargetAlignment.obscuredTop)>1)report.failures.push({width:320,check:'later target S and toggles alignment',value:laterTargetAlignment});
  await setMode('fight');
  for(const modeButton of await page.getByRole('button',{name:'Damage reduction mode'}).all()) {
    for(let i=0;i<3&&(await modeButton.innerText())!=='Reduce-Norm';i++){await modeButton.click();await ready();}
  }
  for(const width of [459,380,320]) {
    await page.setViewportSize({width,height:800});await reset();
    for(const panel of await page.locator('.calculator-fight-profile-panel').all()) {
      await panel.locator('.calculator-fight-primary-row').scrollIntoViewIfNeeded();
      const geometry=await panel.evaluate(el=>{const row=el.querySelector('.calculator-fight-primary-row'),items=[...row.children].map(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom};}),inputEls=[...row.querySelectorAll('input')],inputs=inputEls.map(e=>e.getBoundingClientRect()),edges=inputEls.map(el=>{const minus=el.previousElementSibling,plus=el.nextElementSibling,b=el.getBoundingClientRect(),a=minus.getBoundingClientRect(),c=plus.getBoundingClientRect(),ms=getComputedStyle(minus,'::before'),ps=getComputedStyle(plus,'::before');return {minus:a.left+parseFloat(ms.left)+parseFloat(ms.width)/2-b.left,plus:c.right-parseFloat(ps.right)-parseFloat(ps.width)/2-b.right};}),reference=el.querySelector('.calculator-profile-search-row').getBoundingClientRect();return {items,edges,left:inputs[0].left,right:inputs.at(-1).right,refLeft:el.querySelector('.calculator-profile-title').getBoundingClientRect().left,refRight:reference.right};});
      if(geometry.edges.some(e=>Math.abs(e.minus)>2.1||Math.abs(e.plus)>2.1))report.failures.push({mode:'fight',width,check:'stepper circles near input borders',value:geometry.edges});
      if(geometry.items.length!==4||geometry.items.some(r=>Math.abs(r.bottom-geometry.items[0].bottom)>1)||geometry.items.some((r,i)=>i>0&&r.left<geometry.items[i-1].right-1)||Math.abs(geometry.left-geometry.refLeft)>1||Math.abs(geometry.right-geometry.refRight)>1)report.failures.push({mode:'fight',width,check:'fight stats on one aligned row',value:geometry});
      const settings=await panel.evaluate(el=>{const box=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};};const strategy=el.querySelector('.calculator-fight-strategy-row'),reduction=el.querySelector('.calculator-fight-settings-reduction .calculator-rule-mode-stat'),label=reduction.querySelector('.calculator-toggle-field-label'),text=document.createRange();text.selectNodeContents(label);return {strategy:box(strategy),reduction:box(reduction),labelRight:text.getBoundingClientRect().right,editors:[...reduction.querySelectorAll('input')].map(box)};});
      if(Math.abs(settings.strategy.top-settings.reduction.top)>1||settings.strategy.right>settings.reduction.left+1||settings.editors.some(e=>e.left<settings.reduction.left-1||e.right>settings.reduction.right+1)||settings.editors.some(e=>e.left<settings.labelRight-1)||settings.editors.some((e,i)=>i>0&&e.left<settings.editors[i-1].right-1))report.failures.push({mode:'fight',width,check:'strategy and reduction row containment',value:settings});
      const outer=await panel.locator('.calculator-fight-primary-row').evaluate(row=>{const buttons=row.querySelectorAll('.calculator-compact-step');return [buttons[0],buttons[buttons.length-1]].map(el=>{const r=el.getBoundingClientRect(),at=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);return {left:r.left,right:r.right,reachable:at===el||el.contains(at)};});});
      if(outer.some(e=>!e.reachable))report.failures.push({mode:'fight',width,check:'outer fight steppers reachable',value:outer});
    }
    await reset();await page.screenshot({path:join(out,`screenshots/fight-active-reduction-${width}.png`),animations:'disabled'});
  }
  await page.setViewportSize({width:459,height:800});await reset();
  for(const name of ['Fighter Health','Retaliator Health','Attack dice','Weapon skill','Normal damage','Critical damage']) {
    const input=page.getByRole('combobox',{name,exact:true}).first(),before=await input.inputValue();
    const inc=page.getByRole('button',{name:`Increase ${name}`,exact:true}).first(),dec=page.getByRole('button',{name:`Decrease ${name}`,exact:true}).first();
    if(!(await inc.isVisible())||!(await dec.isVisible())){report.failures.push({mode:'fight',width:459,check:'stepper visible',name});continue;}
    await inc.scrollIntoViewIfNeeded();await inc.click();await ready();const raised=await input.inputValue();await dec.click();await ready();const restored=await input.inputValue();
    if(raised===before||restored!==before)report.failures.push({mode:'fight',width:459,check:'stepper values',name,before,raised,restored});
  }
  await page.setViewportSize({width:1280,height:900});await reset();await page.locator('.calculator-sequence-section').first().getByRole('button',{name:'Duplicate',exact:true}).click();await ready();await page.setViewportSize({width:459,height:800});await waitPaint();
  for(const panel of (await page.locator('.calculator-fight-profile-panel').all()).slice(2)) {
    const bottoms=await panel.locator('.calculator-fight-primary-row').evaluate(row=>[...row.children].map(el=>el.getBoundingClientRect().bottom));
    if(bottoms.some(b=>Math.abs(b-bottoms[0])>1))report.failures.push({mode:'fight',width:459,check:'later fight stats on one row',value:bottoms});
  }
  for(const name of ['Fighter Health','Retaliator Health']){
    const later=page.getByRole('button',{name:`Increase ${name}`,exact:true}).nth(1);
    if(await later.count()!==1||!(await later.isDisabled()))report.failures.push({mode:'fight',width:459,check:'later health stepper disabled',name});
  }
  report.narrowStepperChecks.push({width:459,mode:'fight',laterHealthDisabled:true});
  await setPresentation('list');await page.setViewportSize({width:320,height:360});await reset();
  await page.locator('.calculator-main').evaluate(el=>{el.scrollTop=400;});await waitPaint();
  const short=await page.evaluate(()=>{const summary=document.querySelector('.calculator-result-summary'),toolbar=document.querySelector('.calculator-compact-toolbar'),r=summary.getBoundingClientRect();return {top:r.top,bottom:r.bottom,toolbarBottom:toolbar.getBoundingClientRect().bottom};});
  if(Math.abs(short.top-short.toolbarBottom)>1||short.bottom>=360)report.failures.push({mode:'fight',width:320,height:360,check:'short window pinned summary',value:short});
  await page.screenshot({path:join(out,'screenshots/fight-pinned-summary-320x360.png'),animations:'disabled'});
  const shortRule=page.locator('.calculator-profile-panel').first().locator('.calculator-rule-trigger');await shortRule.scrollIntoViewIfNeeded();await shortRule.click();await waitPaint();
  const shortPopup=await page.locator('.calculator-rule-menu .calculator-rule-search').evaluate(el=>{const r=el.getBoundingClientRect(),summary=document.querySelector('.calculator-result-summary').getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {top:r.top,bottom:r.bottom,summaryBottom:summary.bottom,hit:hit===el||el.contains(hit)};});
  if(shortPopup.top<shortPopup.summaryBottom-1||!shortPopup.hit)report.failures.push({mode:'fight',width:320,height:360,check:'popup accessible below pinned summary',value:shortPopup});
  await reset();
  // Exercise the real setting across entry-graph bridge and responsive layouts.
  await setMode('shoot');await page.setViewportSize({width:1420,height:900});await reset();
  report.automaticBaseline1420=(await page.evaluate(inspect)).labelCollisions;
  await page.setViewportSize({width:1280,height:900});await reset();
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  let stepSetting=page.getByRole('switch',{name:/Add increase\/decrease buttons/});await stepSetting.waitFor();
  if(await stepSetting.getAttribute('aria-checked')!=='false')report.failures.push({check:'wide automatic stepper default'});
  await page.setViewportSize({width:380,height:800});await waitPaint();
  if(await stepSetting.getAttribute('aria-checked')!=='true')report.failures.push({check:'narrow automatic stepper default'});
  await stepSetting.click();await page.getByRole('button',{name:'Close settings'}).click();await waitPaint();
  for(const width of [320,380,459,640,1420]) {
    await page.setViewportSize({width,height:800});await reset();
    if(await page.getByRole('button',{name:'Increase Attack dice',exact:true}).first().isVisible())report.failures.push({width,check:'explicit off hides steppers'});
    const off=await page.evaluate(inspect);if(off.horizontalOverflow>1||off.rowSpills.length||width<=459&&off.labelCollisions.length)report.failures.push({width,check:'explicit off containment',value:{overflow:off.horizontalOverflow,labels:off.labelCollisions,spills:off.rowSpills}});
    if(width>459&&off.labelCollisions.length){
      (report.existingOffLayoutIssues??=[]).push({width,labels:off.labelCollisions});
      if(width===1420&&JSON.stringify(off.labelCollisions)!==JSON.stringify(report.automaticBaseline1420))report.failures.push({width,check:'explicit off differs from automatic baseline',value:off.labelCollisions});
    }
    if(width===380)await page.screenshot({path:join(out,'screenshots/shoot-steppers-off-380.png'),animations:'disabled'});
  }
  await page.setViewportSize({width:380,height:800});await page.getByRole('button',{name:'Settings',exact:true}).click();stepSetting=page.getByRole('switch',{name:/Add increase\/decrease buttons/});await stepSetting.click();await page.getByRole('button',{name:'Close settings'}).click();await waitPaint();
  report.explicitStepperChecks=[];
  for(const presentation of ['list','buttons']) {await setPresentation(presentation);for(const mode of ['shoot','fight']){await setMode(mode);for(const width of (presentation==='list'?[320,380,459,460,480,631,632,640,800,959,960,1100,1242,1243,1420,1421,1600,1990,1991,2200,2560]:[460,480,640,1100,1420,1990,1991,2200])){
    await page.setViewportSize({width,height:800});await reset();
    const attack=page.getByRole('combobox',{name:'Attack dice',exact:true}).first(),attackBefore=await attack.inputValue(),increase=page.getByRole('button',{name:'Increase Attack dice',exact:true}).first();
    await increase.scrollIntoViewIfNeeded();await increase.click();await ready();const attackAfter=await attack.inputValue();await page.getByRole('button',{name:'Decrease Attack dice',exact:true}).first().click();await ready();
    if(Number(attackAfter)!==Number(attackBefore)+1||await attack.inputValue()!==attackBefore)report.failures.push({mode,width,check:'explicit stepper interaction',value:{before:attackBefore,after:attackAfter}});
    if([460,1100,1600,2200].includes(width)) for(const name of (mode==='shoot'?['Weapon skill','Normal damage','Critical damage','Mortal wounds','Health','Save']:['Fighter Health','Retaliator Health','Weapon skill','Normal damage','Critical damage'])){
      const input=page.getByRole('combobox',{name,exact:true}).first(),before=await input.inputValue(),inc=page.getByRole('button',{name:`Increase ${name}`,exact:true}).first(),dec=page.getByRole('button',{name:`Decrease ${name}`,exact:true}).first();
      await inc.scrollIntoViewIfNeeded();await inc.click();await ready();const after=await input.inputValue();await dec.click();await ready();
      if(after===before||await input.inputValue()!==before)report.failures.push({mode,width,name,check:'all stat steppers update and restore',value:{before,after}});
    }
    for(const panel of await page.locator('.calculator-profile-panel').all()){
      const modeGeometry=await panel.evaluate(el=>[...el.querySelectorAll('.calculator-rule-mode-stat')].map(box=>{const r=box.getBoundingClientRect(),p=el.getBoundingClientRect(),label=box.querySelector('.calculator-toggle-field-label'),range=document.createRange();range.selectNodeContents(label);return {left:r.left,right:r.right,panelRight:p.right,labelRight:range.getBoundingClientRect().right,editors:[...box.querySelectorAll('input')].map(input=>{const b=input.getBoundingClientRect();return {left:b.left,right:b.right};})};}));
      if(modeGeometry.some(g=>g.right>g.panelRight+1||g.editors.some((e,i)=>e.left<g.left-1||e.right>g.right+1||e.left<g.labelRight-1||(i>0&&e.left<g.editors[i-1].right-1))))(report.enabledModeWarnings??=[]).push({mode,width,presentation,value:modeGeometry});
      const controls=panel.locator('.calculator-value-combobox:has(> .calculator-compact-step)');
      for(const control of await controls.all()){
        await control.scrollIntoViewIfNeeded();
        const detail=await control.evaluate(el=>{const input=el.querySelector('input'),minus=el.querySelector('.calculator-compact-step:first-child'),plus=el.querySelector('input + .calculator-compact-step'),p=el.closest('.calculator-profile-panel').getBoundingClientRect(),a=minus.getBoundingClientRect(),b=input.getBoundingClientRect(),c=plus.getBoundingClientRect(),display=getComputedStyle(plus).display,ms=getComputedStyle(minus,'::before'),ps=getComputedStyle(plus,'::before');return {label:input.getAttribute('aria-label'),display,minus:a.left+parseFloat(ms.left)+parseFloat(ms.width)/2-b.left,plus:c.right-parseFloat(ps.right)-parseFloat(ps.width)/2-b.right,left:b.left,right:b.right,panelLeft:p.left,panelRight:p.right};});
        if(detail.display==='none'||Math.abs(detail.minus)>2||Math.abs(detail.plus)>2||detail.left<detail.panelLeft-1||detail.right>detail.panelRight+1)report.failures.push({mode,width,check:'explicit stepper position and containment',value:detail});
      }
    }
    await reset();
    if ([460,480,631,1991,2200].includes(width)) {
      for (const row of await page.locator(mode==='shoot'?'.calculator-shooter-primary-row':'.calculator-fight-primary-row').all()) {
        const gaps=await row.evaluate(el=>{const boxes=[...el.querySelectorAll('input')].map(input=>input.getBoundingClientRect());return boxes.slice(1).map((box,i)=>box.left-boxes[i].right);});
        if(gaps.some(gap=>gap<13.5))report.failures.push({mode,width,presentation,check:'stat fields leave space for adjacent stepper circles',value:gaps});
      }
    }
    const snapshot=()=>page.evaluate(()=>[...document.querySelectorAll('.calculator-profile-panel, .calculator-profile-panel .calculator-profile-title, .calculator-profile-panel .calculator-profile-search-row, .calculator-profile-panel .calculator-profile-row, .calculator-profile-panel .calculator-fight-settings, .calculator-profile-panel .calculator-rules, .calculator-profile-panel input, .calculator-profile-panel select, .calculator-profile-panel button:not(.calculator-compact-step)')].map(el=>{const r=el.getBoundingClientRect();return {name:el.getAttribute('aria-label')||el.className,box:[r.left,r.top,r.width,r.height]};}));
    const withButtons=await snapshot();
    const spacing=()=>page.evaluate(()=>{const target=document.querySelector('.calculator-target-profile-panel'),w=target?.querySelector('input[aria-label="Health"]'),s=target?.querySelector('input[aria-label="Save"]'),obscured=target?.querySelector('.calculator-target-primary-toggle'),damage=document.querySelector('.calculator-damage-control');const d=damage?[...damage.querySelectorAll('input')].map(el=>el.getBoundingClientRect()):[];const a=w?.getBoundingClientRect(),b=s?.getBoundingClientRect();return {targetGap:a&&b?b.left-a.right:null,obscured:obscured?.getBoundingClientRect().width??null,damageGap:d.length===2?d[1].left-d[0].right:null};});
    const onSpacing=await spacing();
    if(mode==='fight'&&width>=460&&width<=631&&presentation==='list'){
      const later=await page.locator('.calculator-fight-profile-panel').nth(2).evaluate(panel=>{const box=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width};};return {reroll:box(panel.querySelector('.calculator-fight-settings-primary > .calculator-reroll-field')),reduce:box(panel.querySelector('.calculator-fight-settings-reduction > .calculator-rule-mode-stat')),rules:box(panel.querySelector(':scope > .calculator-rules'))};});
      if(later.reroll.width<100||later.reduce.right>later.rules.left+1&&Math.abs(later.reduce.top-later.rules.top)<1)report.failures.push({mode,width,presentation,check:'later fight controls usable and nonoverlapping',value:later});
    }
    await page.locator('.calculator-workspace').evaluate(el=>{el.dataset.stepperPreference='off';});await waitPaint();const withoutButtons=await snapshot();const offSpacing=await spacing();await page.locator('.calculator-workspace').evaluate(el=>{el.dataset.stepperPreference='on';});await waitPaint();
    const changed=withButtons.filter((item,i)=>!withoutButtons[i]||[1,3].some(j=>Math.abs(item.box[j]-withoutButtons[i].box[j])>.5));
    if(changed.length)report.failures.push({mode,width,presentation,check:'row positions unchanged when buttons toggle',value:changed.slice(0,12)});
    if(mode==='shoot'&&(onSpacing.targetGap==null||offSpacing.targetGap==null||onSpacing.obscured==null||offSpacing.obscured==null||onSpacing.targetGap<offSpacing.targetGap+7||onSpacing.obscured>offSpacing.obscured-6))report.failures.push({mode,width,presentation,check:'target symbols gain space from Obscured',value:{on:onSpacing,off:offSpacing}});
    if(onSpacing.damageGap!=null&&offSpacing.damageGap!=null&&onSpacing.damageGap<offSpacing.damageGap-1)report.failures.push({mode,width,presentation,check:'damage symbols retain spacing',value:{on:onSpacing,off:offSpacing}});
    await page.screenshot({path:join(out,`screenshots/${mode}-${presentation}-steppers-enabled-${width}.png`),animations:'disabled'});report.explicitStepperChecks.push({mode,width,presentation});
  }}}
  if(!report.samples.length)throw new Error('No samples');
  report.completed=true;
} catch(error){report.fatal={message:error.message,stack:error.stack};process.exitCode=1;}
finally {if(browser){await browser.close();report.cleanup.browser=true;}if(server&&server.exitCode===null){const exit=once(server,'exit');server.kill();await exit;report.cleanup.server=true;}report.finished=new Date().toISOString();save();console.log(JSON.stringify({out,samples:report.samples.length,failures:report.failures,errors:report.errors,fatal:report.fatal?.message,cleanup:report.cleanup},null,2));if(report.failures.length||report.errors.length)process.exitCode=1;}
